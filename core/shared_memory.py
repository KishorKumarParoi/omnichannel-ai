"""
Sub-500ms Real-Time Tenant Shared Memory & Customer Recall Engine.

Provides one unified, tenant-isolated memory layer shared across:
- OmniVoice real-time voice receptionists (/webhook/vapi-tools)
- Owner customer-facing websites (/api/public/sites/{slug}/visitor-context)
- Connected Claude, Codex, and Antigravity accounts via OmniVoice MCP (/api/mcp)
- Owner Jarvis Personal Agent on WhatsApp (core/personal_agent.py)

Guarantees sub-500ms recall via an in-memory thread-safe TTL LRU cache backed by
indexed single-connection SQLite / Neon PostgreSQL lookups with zero external HTTP calls.
"""

from __future__ import annotations

import logging
import re
import threading
import time
import uuid
from collections import OrderedDict
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from backend.database import DBConnectionContext, init_db
from core.engine.qdrant_rag import qdrant_engine

logger = logging.getLogger("SharedMemoryEngine")

_CACHE_LOCK = threading.RLock()
_RECALL_CACHE: "OrderedDict[str, Tuple[float, Dict[str, Any]]]" = OrderedDict()
_DEFAULT_TTL_SECONDS = 60.0
_MAX_CACHE_ENTRIES = 1024


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def normalize_tenant_id(tenant_id: Optional[str]) -> str:
    cleaned = (tenant_id or "").strip()
    if not cleaned:
        return "salon"
    return cleaned


def normalize_phone_key(phone: Optional[str]) -> str:
    if not phone:
        return ""
    raw = str(phone).strip()
    has_plus = raw.startswith("+")
    digits = re.sub(r"\D", "", raw)
    if not digits:
        return ""
    if has_plus:
        return f"+{digits}"
    if len(digits) == 10:
        return f"+1{digits}"
    if len(digits) == 11 and digits.startswith("1"):
        return f"+{digits}"
    return f"+{digits}"


def normalize_email_key(email: Optional[str]) -> str:
    return (email or "").strip().lower()


def _cache_get(key: str) -> Optional[Dict[str, Any]]:
    now = time.monotonic()
    with _CACHE_LOCK:
        item = _RECALL_CACHE.get(key)
        if item is None:
            return None
        expires_at, value = item
        if now >= expires_at:
            _RECALL_CACHE.pop(key, None)
            return None
        _RECALL_CACHE.move_to_end(key)
        return dict(value)


def _cache_set(key: str, value: Dict[str, Any], ttl_seconds: float = _DEFAULT_TTL_SECONDS) -> None:
    expires_at = time.monotonic() + ttl_seconds
    with _CACHE_LOCK:
        if key in _RECALL_CACHE:
            _RECALL_CACHE.move_to_end(key)
        _RECALL_CACHE[key] = (expires_at, dict(value))
        while len(_RECALL_CACHE) > _MAX_CACHE_ENTRIES:
            _RECALL_CACHE.popitem(last=False)


def clear_shared_memory_cache(tenant_id: Optional[str] = None) -> None:
    """Invalidate cached recall entries globally or for a single tenant."""
    with _CACHE_LOCK:
        if not tenant_id:
            _RECALL_CACHE.clear()
            return
        prefix = f"{normalize_tenant_id(tenant_id)}::"
        stale_keys = [k for k in _RECALL_CACHE if k.startswith(prefix)]
        for k in stale_keys:
            _RECALL_CACHE.pop(k, None)


def upsert_shared_memory(
    tenant_id: str,
    content: str,
    scope: str = "general",
    entity_key: str = "",
    updated_by_agent: str = "system",
    memory_id: Optional[str] = None,
    dedupe_by_entity: bool = False,
) -> Dict[str, Any]:
    """Create or update a persistent shared memory record and sync in-memory vector recall."""
    clean_tenant = normalize_tenant_id(tenant_id)
    clean_content = (content or "").strip()
    if not clean_content:
        raise ValueError("Shared memory content cannot be empty")

    clean_scope = (scope or "general").strip() or "general"
    clean_entity = (entity_key or "").strip()
    clean_agent = (updated_by_agent or "system").strip() or "system"
    now = _now_iso()

    init_db()
    record_id = (memory_id or "").strip()

    with DBConnectionContext() as db:
        existing = None
        if record_id:
            db.execute(
                "SELECT * FROM tenant_shared_memory WHERE id = ? AND tenant_id = ? LIMIT 1",
                (record_id, clean_tenant),
            )
            existing = db.fetchone()
        elif dedupe_by_entity and clean_entity:
            db.execute(
                "SELECT * FROM tenant_shared_memory WHERE tenant_id = ? AND scope = ? AND entity_key = ? LIMIT 1",
                (clean_tenant, clean_scope, clean_entity),
            )
            existing = db.fetchone()

        if existing:
            record_id = existing["id"]
            db.execute(
                """
                UPDATE tenant_shared_memory
                SET scope = ?, entity_key = ?, content = ?, updated_by_agent = ?, updated_at = ?
                WHERE id = ? AND tenant_id = ?
                """,
                (clean_scope, clean_entity, clean_content, clean_agent, now, record_id, clean_tenant),
            )
        else:
            if not record_id:
                record_id = f"mem_{uuid.uuid4().hex[:16]}"
            db.execute(
                """
                INSERT INTO tenant_shared_memory (
                    id, tenant_id, scope, entity_key, content, updated_by_agent, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (record_id, clean_tenant, clean_scope, clean_entity, clean_content, clean_agent, now),
            )

    if clean_scope in ("general", "skill", "agent_skill", "business_policy", "knowledge", "faq"):
        try:
            qdrant_engine.ingest_document(
                tenant_id=clean_tenant,
                text=clean_content,
                category=f"shared_memory:{clean_scope}",
                metadata={
                    "memory_id": record_id,
                    "entity_key": clean_entity,
                    "updated_by_agent": clean_agent,
                },
            )
        except Exception as exc:
            logger.debug(f"In-memory RAG mirror skipped: {exc}")

    clear_shared_memory_cache(clean_tenant)
    return {
        "id": record_id,
        "tenant_id": clean_tenant,
        "scope": clean_scope,
        "entity_key": clean_entity,
        "content": clean_content,
        "updated_by_agent": clean_agent,
        "updated_at": now,
    }


def record_shared_interaction(
    tenant_id: str,
    content: str,
    entity_key: str = "",
    scope: str = "customer_interaction",
    updated_by_agent: str = "voice_agent",
    customer_name: str = "",
    customer_phone: str = "",
    customer_email: str = "",
) -> Dict[str, Any]:
    """Record a live call, booking, message, or CRM event into real-time tenant shared memory."""
    norm_phone = normalize_phone_key(customer_phone)
    norm_email = normalize_email_key(customer_email)
    resolved_key = (entity_key or norm_phone or norm_email or customer_name.strip().lower()).strip()

    prefix_parts = []
    if customer_name and customer_name.strip().lower() not in ("valued guest", "valued client", "guest"):
        prefix_parts.append(customer_name.strip())
    if norm_phone:
        prefix_parts.append(norm_phone)
    elif norm_email:
        prefix_parts.append(norm_email)

    enriched_content = content.strip()
    if prefix_parts and not any(p in enriched_content for p in prefix_parts):
        enriched_content = f"[{' | '.join(prefix_parts)}] {enriched_content}"

    return upsert_shared_memory(
        tenant_id=tenant_id,
        content=enriched_content,
        scope=scope,
        entity_key=resolved_key,
        updated_by_agent=updated_by_agent,
        dedupe_by_entity=False,
    )


def list_shared_memory(
    tenant_id: str,
    scope: Optional[str] = None,
    entity_key: Optional[str] = None,
    limit: int = 50,
) -> List[Dict[str, Any]]:
    """List tenant-scoped shared memory entries newest first."""
    clean_tenant = normalize_tenant_id(tenant_id)
    safe_limit = max(1, min(200, int(limit or 50)))
    init_db()

    clauses = ["tenant_id = ?"]
    params: List[Any] = [clean_tenant]
    if scope:
        clauses.append("scope = ?")
        params.append(scope.strip())
    if entity_key:
        clauses.append("entity_key = ?")
        params.append(entity_key.strip())
    params.append(safe_limit)

    with DBConnectionContext() as db:
        db.execute(
            f"""
            SELECT id, tenant_id, scope, entity_key, content, updated_by_agent, updated_at
            FROM tenant_shared_memory
            WHERE {" AND ".join(clauses)}
            ORDER BY updated_at DESC
            LIMIT ?
            """,
            tuple(params),
        )
        return db.fetchall()


def delete_shared_memory(tenant_id: str, memory_id: str) -> bool:
    """Delete a shared memory record strictly within the owning tenant."""
    clean_tenant = normalize_tenant_id(tenant_id)
    clean_id = (memory_id or "").strip()
    if not clean_id:
        return False
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            "DELETE FROM tenant_shared_memory WHERE id = ? AND tenant_id = ?",
            (clean_id, clean_tenant),
        )
        deleted = db.rowcount > 0
    if deleted:
        clear_shared_memory_cache(clean_tenant)
    return deleted


def query_shared_memory(
    tenant_id: str,
    query: str = "",
    scope: Optional[str] = None,
    entity_key: Optional[str] = None,
    limit: int = 10,
) -> Dict[str, Any]:
    """Sub-500ms hybrid recall over structured tenant shared memory and in-memory vector chunks."""
    t0 = time.perf_counter()
    clean_tenant = normalize_tenant_id(tenant_id)
    clean_query = (query or "").strip()
    safe_limit = max(1, min(50, int(limit or 10)))

    cache_key = f"{clean_tenant}::q::{scope or '*'}::{entity_key or '*'}::{clean_query.lower()}::{safe_limit}"
    cached = _cache_get(cache_key)
    if cached is not None:
        cached["cache_hit"] = True
        cached["latency_ms"] = round((time.perf_counter() - t0) * 1000, 2)
        return cached

    rows = list_shared_memory(
        tenant_id=clean_tenant,
        scope=scope,
        entity_key=entity_key,
        limit=max(safe_limit * 3, 30),
    )

    if clean_query:
        tokens = [tok for tok in re.split(r"\W+", clean_query.lower()) if len(tok) >= 2]
        scored: List[Tuple[int, int, Dict[str, Any]]] = []
        for idx, row in enumerate(rows):
            haystack = f"{row.get('scope', '')} {row.get('entity_key', '')} {row.get('content', '')}".lower()
            score = sum(3 if tok in haystack else 0 for tok in tokens)
            if clean_query.lower() in haystack:
                score += 10
            scored.append((score, -idx, row))
        scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
        matched_rows = [item[2] for item in scored if item[0] > 0][:safe_limit]
        if not matched_rows:
            matched_rows = rows[: min(3, safe_limit)]
    else:
        matched_rows = rows[:safe_limit]

    rag_matches: List[Dict[str, Any]] = []
    if clean_query:
        try:
            rag = qdrant_engine.retrieve(tenant_id=clean_tenant, query=clean_query, top_k=3)
            rag_matches = [r for r in (rag.get("results") or []) if r.get("score", 0) > 0.15]
        except Exception as exc:
            logger.debug(f"RAG retrieval skipped during shared memory query: {exc}")

    snippets = [r["content"] for r in matched_rows if r.get("content")]
    for rm in rag_matches:
        txt = (rm.get("text") or "").strip()
        if txt and txt not in snippets:
            snippets.append(txt[:280])

    latency_ms = round((time.perf_counter() - t0) * 1000, 2)
    payload = {
        "tenant_id": clean_tenant,
        "query": clean_query,
        "entries": matched_rows,
        "rag_matches": rag_matches,
        "summary_text": "\n".join(f"- {s}" for s in snippets[:safe_limit]),
        "cache_hit": False,
        "latency_ms": latency_ms,
    }
    _cache_set(cache_key, payload)
    return payload


def recall_customer_context_fast(
    tenant_id: str,
    phone: str = "",
    email: str = "",
    name: str = "",
    visitor_id: str = "",
) -> Dict[str, Any]:
    """
    Sub-500ms (typically <5ms DB / <0.2ms cached) customer profile, booking history,
    and shared-memory recall for live mid-call voice receptionists and owner websites.
    """
    t0 = time.perf_counter()
    clean_tenant = normalize_tenant_id(tenant_id)
    norm_phone = normalize_phone_key(phone)
    norm_email = normalize_email_key(email)
    clean_name = (name or "").strip()
    if clean_name.lower() in ("valued guest", "valued client", "guest", "none", "null", "undefined"):
        clean_name = ""
    clean_visitor = (visitor_id or "").strip()

    cache_key = (
        f"{clean_tenant}::recall::{norm_phone}::{norm_email}::"
        f"{clean_name.lower()}::{clean_visitor}"
    )
    cached = _cache_get(cache_key)
    if cached is not None:
        cached["cache_hit"] = True
        cached["latency_ms"] = round((time.perf_counter() - t0) * 1000, 2)
        return cached

    init_db()
    resolved_name = clean_name
    resolved_phone = norm_phone
    resolved_email = norm_email
    crm_tags: List[str] = []
    crm_notes: List[str] = []
    past_bookings: List[Dict[str, Any]] = []
    recent_calls: List[Dict[str, Any]] = []
    recent_memories: List[Dict[str, Any]] = []
    active_skills: List[str] = []

    with DBConnectionContext() as db:
        # 1. Core customers table lookup
        if norm_phone or norm_email:
            if norm_phone and norm_email:
                db.execute(
                    """
                    SELECT full_name, phone, email
                    FROM customers
                    WHERE tenant_id = ? AND (phone = ? OR LOWER(email) = ?)
                    LIMIT 1
                    """,
                    (clean_tenant, norm_phone, norm_email),
                )
            elif norm_phone:
                db.execute(
                    "SELECT full_name, phone, email FROM customers WHERE tenant_id = ? AND phone = ? LIMIT 1",
                    (clean_tenant, norm_phone),
                )
            else:
                db.execute(
                    "SELECT full_name, phone, email FROM customers WHERE tenant_id = ? AND LOWER(email) = ? LIMIT 1",
                    (clean_tenant, norm_email),
                )
            cust_row = db.fetchone()
            if cust_row:
                resolved_name = resolved_name or (cust_row.get("full_name") or "").strip()
                resolved_phone = resolved_phone or normalize_phone_key(cust_row.get("phone"))
                resolved_email = resolved_email or normalize_email_key(cust_row.get("email"))

        # 2. User_database fallback lookup (Clerk / Website visitor sign-ins)
        if not resolved_name and (norm_phone or norm_email):
            try:
                if norm_email:
                    db.execute(
                        'SELECT first_name, last_name, phone_number, gmail FROM "User_database" WHERE tenant_id = ? AND LOWER(gmail) = ? LIMIT 1',
                        (clean_tenant, norm_email),
                    )
                else:
                    db.execute(
                        'SELECT first_name, last_name, phone_number, gmail FROM "User_database" WHERE tenant_id = ? AND phone_number = ? LIMIT 1',
                        (clean_tenant, norm_phone),
                    )
                ud_row = db.fetchone()
                if ud_row:
                    full_ud = f"{ud_row.get('first_name', '')} {ud_row.get('last_name', '')}".strip()
                    resolved_name = resolved_name or full_ud
                    resolved_phone = resolved_phone or normalize_phone_key(ud_row.get("phone_number"))
                    resolved_email = resolved_email or normalize_email_key(ud_row.get("gmail"))
            except Exception:
                pass

        # 3. CRM 360 tags & AI insights (if workspace_crm_customers exists)
        if resolved_phone or resolved_email or resolved_name:
            try:
                if resolved_phone:
                    db.execute(
                        "SELECT name, phone, email, tags_json, notes_json FROM workspace_crm_customers WHERE tenant_id = ? AND phone = ? LIMIT 1",
                        (clean_tenant, resolved_phone),
                    )
                elif resolved_email:
                    db.execute(
                        "SELECT name, phone, email, tags_json, notes_json FROM workspace_crm_customers WHERE tenant_id = ? AND LOWER(email) = ? LIMIT 1",
                        (clean_tenant, resolved_email),
                    )
                else:
                    db.execute(
                        "SELECT name, phone, email, tags_json, notes_json FROM workspace_crm_customers WHERE tenant_id = ? AND LOWER(name) = ? LIMIT 1",
                        (clean_tenant, resolved_name.lower()),
                    )
                crm_row = db.fetchone()
                if crm_row:
                    import json

                    resolved_name = resolved_name or (crm_row.get("name") or "").strip()
                    raw_tags = crm_row.get("tags_json") or "[]"
                    parsed_tags = json.loads(raw_tags) if isinstance(raw_tags, str) else raw_tags
                    if isinstance(parsed_tags, list):
                        crm_tags = [str(t) for t in parsed_tags if t]
                    raw_notes = crm_row.get("notes_json") or "[]"
                    parsed_notes = json.loads(raw_notes) if isinstance(raw_notes, str) else raw_notes
                    if isinstance(parsed_notes, list):
                        for n in parsed_notes[:2]:
                            if isinstance(n, dict) and n.get("text"):
                                crm_notes.append(str(n["text"]))
                            elif isinstance(n, str):
                                crm_notes.append(n)
            except Exception:
                pass

        # 4. Past & upcoming appointments
        if resolved_phone or resolved_email or resolved_name:
            appt_clauses = ["tenant_id = ?"]
            appt_params: List[Any] = [clean_tenant]
            match_or = []
            if resolved_phone:
                match_or.append("caller_phone = ?")
                appt_params.append(resolved_phone)
            if resolved_email:
                match_or.append("LOWER(caller_email) = ?")
                appt_params.append(resolved_email)
            if resolved_name:
                match_or.append("LOWER(caller_name) = ?")
                appt_params.append(resolved_name.lower())
            if match_or:
                appt_clauses.append(f"({' OR '.join(match_or)})")
                db.execute(
                    f"""
                    SELECT id, caller_name, service_name, stylist_name, start_time, status
                    FROM appointments
                    WHERE {" AND ".join(appt_clauses)}
                    ORDER BY start_time DESC
                    LIMIT 5
                    """,
                    tuple(appt_params),
                )
                for row in db.fetchall():
                    if not resolved_name and row.get("caller_name"):
                        cand = str(row["caller_name"]).strip()
                        if cand.lower() not in ("valued guest", "valued client"):
                            resolved_name = cand
                    past_bookings.append(
                        {
                            "booking_id": row.get("id"),
                            "service_name": row.get("service_name", ""),
                            "stylist_name": row.get("stylist_name", ""),
                            "start_time": row.get("start_time", ""),
                            "status": row.get("status", "CONFIRMED"),
                        }
                    )

        # 5. Recent call logs
        if resolved_phone:
            try:
                db.execute(
                    """
                    SELECT call_id, caller_name, summary, sentiment, call_outcome, created_at
                    FROM call_logs
                    WHERE tenant_id = ? AND caller_phone = ?
                    ORDER BY created_at DESC
                    LIMIT 3
                    """,
                    (clean_tenant, resolved_phone),
                )
                recent_calls = db.fetchall()
                if not resolved_name and recent_calls:
                    cand_caller = (recent_calls[0].get("caller_name") or "").strip()
                    if cand_caller and cand_caller.lower() not in ("valued guest", "valued client"):
                        resolved_name = cand_caller
            except Exception:
                pass

        # 6. Shared memory entries (entity-specific + tenant skills/policies)
        entity_candidates = [
            k
            for k in (
                resolved_phone,
                resolved_email,
                resolved_name.lower() if resolved_name else "",
                clean_visitor,
            )
            if k
        ]
        if entity_candidates:
            placeholders = ", ".join("?" for _ in entity_candidates)
            db.execute(
                f"""
                SELECT id, scope, entity_key, content, updated_by_agent, updated_at
                FROM tenant_shared_memory
                WHERE tenant_id = ?
                  AND (entity_key IN ({placeholders}) OR scope IN ('skill', 'agent_skill', 'business_policy'))
                ORDER BY updated_at DESC
                LIMIT 10
                """,
                tuple([clean_tenant] + entity_candidates),
            )
        else:
            db.execute(
                """
                SELECT id, scope, entity_key, content, updated_by_agent, updated_at
                FROM tenant_shared_memory
                WHERE tenant_id = ?
                  AND scope IN ('skill', 'agent_skill', 'business_policy')
                ORDER BY updated_at DESC
                LIMIT 6
                """,
                (clean_tenant,),
            )

        for mem in db.fetchall():
            if mem.get("scope") in ("skill", "agent_skill", "business_policy"):
                active_skills.append(mem["content"])
            else:
                recent_memories.append(mem)

    known_customer = bool(
        resolved_name
        or past_bookings
        or recent_calls
        or recent_memories
        or crm_tags
    )
    display_name = resolved_name or "Valued Guest"

    greeting_parts = []
    if resolved_name:
        greeting_parts.append(f"Welcome back, {resolved_name}!")
    else:
        greeting_parts.append("Welcome! How can I assist you today?")

    if past_bookings:
        latest = past_bookings[0]
        svc = latest.get("service_name") or "appointment"
        dt = str(latest.get("start_time") or "").split("T")[0]
        stylist = latest.get("stylist_name")
        stylist_str = f" with {stylist}" if stylist else ""
        greeting_parts.append(f"I see your recent {svc}{stylist_str} on {dt}.")

    summary_lines = []
    if resolved_name:
        summary_lines.append(f"Customer: {resolved_name}")
    if resolved_phone:
        summary_lines.append(f"Phone: {resolved_phone}")
    if resolved_email:
        summary_lines.append(f"Email: {resolved_email}")
    if crm_tags:
        summary_lines.append(f"CRM Tags: {', '.join(crm_tags)}")
    if past_bookings:
        b_desc = "; ".join(
            f"{b['service_name']} ({b['start_time']}, {b['status']})" for b in past_bookings[:3]
        )
        summary_lines.append(f"Booking History: {b_desc}")
    if crm_notes:
        summary_lines.append(f"CRM Insights: {' | '.join(crm_notes[:2])}")
    if recent_memories:
        m_desc = " | ".join(m["content"] for m in recent_memories[:3])
        summary_lines.append(f"Shared Memory: {m_desc}")
    if active_skills:
        summary_lines.append(f"Trained Skills: {' | '.join(active_skills[:2])}")

    latency_ms = round((time.perf_counter() - t0) * 1000, 2)
    result = {
        "tenant_id": clean_tenant,
        "known_customer": known_customer,
        "customer_name": display_name,
        "verified_name": resolved_name,
        "customer_phone": resolved_phone,
        "customer_email": resolved_email,
        "crm_tags": crm_tags,
        "past_bookings": past_bookings,
        "recent_calls": recent_calls,
        "recent_memories": recent_memories,
        "active_skills": active_skills,
        "personalized_greeting_hint": " ".join(greeting_parts),
        "context_summary": "\n".join(summary_lines) if summary_lines else "New visitor with no prior history.",
        "cache_hit": False,
        "latency_ms": latency_ms,
    }
    _cache_set(cache_key, result)
    return result
