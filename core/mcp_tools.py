"""
Built-In OmniVoice MCP Tool Catalog & Execution Engine.

Provides strictly tenant-isolated, 100% white-labelled workspace tools and resources
for Claude, Codex, Antigravity, and the owner's Jarvis Personal Agent.
Underlying telephony/voice vendor names are never exposed in schemas or payloads.
"""

from __future__ import annotations

import html
import json
import logging
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from backend.database import DBConnectionContext, init_db
from core.message_safety import should_block
from core.notifications import notification_dispatcher
from core.shared_memory import (
    list_shared_memory,
    normalize_email_key,
    normalize_phone_key,
    normalize_tenant_id,
    query_shared_memory,
    record_shared_interaction,
    upsert_shared_memory,
)

logger = logging.getLogger("OmniVoiceMCPTools")

_VENDOR_REPLACEMENTS = (
    (re.compile(r"\btelnyx\b", re.IGNORECASE), "OmniVoice Telephony"),
    (re.compile(r"\bvapi\b", re.IGNORECASE), "OmniVoice Voice Engine"),
    (re.compile(r"\btwilio\b", re.IGNORECASE), "OmniVoice Messaging"),
    (re.compile(r"\bcartesia\b", re.IGNORECASE), "OmniVoice Studio Voice"),
    (re.compile(r"\bdeepgram\b", re.IGNORECASE), "OmniVoice Speech Engine"),
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def scrub_white_label(value: Any) -> Any:
    """Recursively scrub internal vendor names from user/MCP-facing strings."""
    if isinstance(value, str):
        cleaned = value
        for pattern, replacement in _VENDOR_REPLACEMENTS:
            cleaned = pattern.sub(replacement, cleaned)
        return cleaned
    if isinstance(value, list):
        return [scrub_white_label(item) for item in value]
    if isinstance(value, dict):
        return {k: scrub_white_label(v) for k, v in value.items()}
    return value


def get_tenant_purchased_number(tenant_id: str) -> str:
    """Resolve the business owner's purchased workspace phone number for outbound customer comms."""
    clean_tenant = normalize_tenant_id(tenant_id)
    init_db()
    with DBConnectionContext() as db:
        try:
            db.execute(
                """
                SELECT phone_number
                FROM workspace_telnyx_numbers
                WHERE tenant_id = ?
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (clean_tenant,),
            )
            row = db.fetchone()
            if row and row.get("phone_number"):
                return str(row["phone_number"]).strip()
        except Exception:
            pass

        db.execute(
            "SELECT phone_number FROM tenants WHERE id = ? LIMIT 1",
            (clean_tenant,),
        )
        t_row = db.fetchone()
        if t_row and t_row.get("phone_number"):
            return str(t_row["phone_number"]).strip()
    return "+16175550100"


def _ensure_crm_table(db: DBConnectionContext) -> None:
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS workspace_crm_customers (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            name TEXT NOT NULL,
            phone TEXT NOT NULL DEFAULT '',
            email TEXT NOT NULL DEFAULT '',
            company_or_segment TEXT NOT NULL DEFAULT 'Client',
            status TEXT NOT NULL DEFAULT 'Active',
            tags_json TEXT NOT NULL DEFAULT '[]',
            assigned_member_id TEXT,
            assigned_member_name TEXT NOT NULL DEFAULT '',
            last_interaction TEXT NOT NULL,
            total_interactions INTEGER NOT NULL DEFAULT 1,
            notes_json TEXT NOT NULL DEFAULT '[]',
            activities_json TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )


def get_workspace_overview(tenant_id: str) -> Dict[str, Any]:
    clean_tenant = normalize_tenant_id(tenant_id)
    init_db()
    today_prefix = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    with DBConnectionContext() as db:
        db.execute("SELECT id, name, phone_number, address, currency FROM tenants WHERE id = ? LIMIT 1", (clean_tenant,))
        tenant_row = db.fetchone() or {
            "id": clean_tenant,
            "name": clean_tenant.replace("_", " ").title(),
            "phone_number": "",
            "address": "",
            "currency": "USD",
        }

        db.execute("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?", (clean_tenant,))
        total_bookings = int((db.fetchone() or {}).get("cnt", 0))

        db.execute(
            "SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ? AND start_time LIKE ?",
            (clean_tenant, f"{today_prefix}%"),
        )
        today_bookings = int((db.fetchone() or {}).get("cnt", 0))

        db.execute("SELECT COUNT(*) AS cnt FROM customers WHERE tenant_id = ?", (clean_tenant,))
        customers_count = int((db.fetchone() or {}).get("cnt", 0))

        db.execute("SELECT COUNT(*) AS cnt FROM call_logs WHERE tenant_id = ?", (clean_tenant,))
        calls_count = int((db.fetchone() or {}).get("cnt", 0))

        db.execute("SELECT COUNT(*) AS cnt FROM tenant_shared_memory WHERE tenant_id = ?", (clean_tenant,))
        memories_count = int((db.fetchone() or {}).get("cnt", 0))

        db.execute("SELECT COUNT(*) AS cnt FROM agent_brain_sources WHERE tenant_id = ?", (clean_tenant,))
        sources_count = int((db.fetchone() or {}).get("cnt", 0))

        db.execute(
            "SELECT slug, business_name, published_url, status FROM workspace_websites WHERE tenant_id = ? LIMIT 1",
            (clean_tenant,),
        )
        website_row = db.fetchone()

        db.execute(
            "SELECT phone_number, country, status FROM workspace_telnyx_numbers WHERE tenant_id = ? ORDER BY created_at DESC",
            (clean_tenant,),
        )
        numbers = [
            {
                "phone_number": r["phone_number"],
                "country": r.get("country", "US"),
                "status": "active" if "active" in str(r.get("status", "")).lower() else r.get("status", "active"),
            }
            for r in db.fetchall()
        ]

        db.execute(
            "SELECT squad_name, agent_count, status FROM workspace_voice_squads WHERE tenant_id = ? ORDER BY created_at DESC",
            (clean_tenant,),
        )
        squads = [
            {
                "squad_name": r["squad_name"],
                "agent_count": r.get("agent_count", 1),
                "status": "active",
            }
            for r in db.fetchall()
        ]

        db.execute(
            "SELECT provider, account_email, status, memory_sync_enabled FROM tenant_ai_connections WHERE tenant_id = ?",
            (clean_tenant,),
        )
        ai_connections = db.fetchall()

    website_info = None
    if website_row:
        slug = website_row["slug"]
        website_info = {
            "slug": slug,
            "business_name": website_row.get("business_name", ""),
            "subdomain_url": f"https://{slug}.omnivoice.chat",
            "path_url": f"/sites/{slug}",
            "status": website_row.get("status", "published"),
        }

    return scrub_white_label(
        {
            "tenant_id": clean_tenant,
            "business_name": tenant_row.get("name") or clean_tenant,
            "primary_phone_number": numbers[0]["phone_number"] if numbers else (tenant_row.get("phone_number") or ""),
            "currency": tenant_row.get("currency") or "USD",
            "website": website_info,
            "purchased_numbers": numbers,
            "voice_agent_squads": squads,
            "connected_ai_accounts": ai_connections,
            "counts": {
                "total_bookings": total_bookings,
                "today_bookings": today_bookings,
                "customers": customers_count,
                "call_logs": calls_count,
                "shared_memories": memories_count,
                "brain_sources": sources_count,
            },
        }
    )


def mcp_query_agent_brain(
    tenant_id: str,
    query: str = "",
    scope: Optional[str] = None,
    limit: int = 10,
) -> Dict[str, Any]:
    clean_tenant = normalize_tenant_id(tenant_id)
    mem_result = query_shared_memory(
        tenant_id=clean_tenant,
        query=query,
        scope=scope,
        limit=limit,
    )
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT id, source_type, title, content_summary, created_at
            FROM agent_brain_sources
            WHERE tenant_id = ?
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (clean_tenant, max(1, min(20, int(limit or 10)))),
        )
        sources = db.fetchall()

    return scrub_white_label(
        {
            "tenant_id": clean_tenant,
            "query": query,
            "memories": mem_result.get("entries", []),
            "semantic_matches": mem_result.get("rag_matches", []),
            "sources": sources,
            "summary_text": mem_result.get("summary_text", ""),
            "latency_ms": mem_result.get("latency_ms", 0.0),
        }
    )


def mcp_write_shared_memory(
    tenant_id: str,
    content: str,
    scope: str = "general",
    entity_key: str = "",
    agent_name: str = "mcp_agent",
) -> Dict[str, Any]:
    record = upsert_shared_memory(
        tenant_id=normalize_tenant_id(tenant_id),
        content=content,
        scope=scope,
        entity_key=entity_key,
        updated_by_agent=agent_name,
    )
    return scrub_white_label({"status": "saved", "memory": record})


def search_crm_customers(
    tenant_id: str,
    query: str = "",
    tag: str = "",
    limit: int = 20,
) -> Dict[str, Any]:
    clean_tenant = normalize_tenant_id(tenant_id)
    clean_q = (query or "").strip().lower()
    clean_tag = (tag or "").strip().lower()
    safe_limit = max(1, min(100, int(limit or 20)))
    init_db()

    merged: Dict[str, Dict[str, Any]] = {}
    with DBConnectionContext() as db:
        _ensure_crm_table(db)
        db.execute(
            """
            SELECT id, name, phone, email, company_or_segment, status, tags_json, notes_json, last_interaction, total_interactions
            FROM workspace_crm_customers
            WHERE tenant_id = ?
            ORDER BY updated_at DESC
            LIMIT 200
            """,
            (clean_tenant,),
        )
        for row in db.fetchall():
            try:
                tags = json.loads(row.get("tags_json") or "[]")
            except Exception:
                tags = []
            try:
                notes = json.loads(row.get("notes_json") or "[]")
            except Exception:
                notes = []
            key = normalize_phone_key(row.get("phone")) or normalize_email_key(row.get("email")) or row["id"]
            merged[key] = {
                "customer_id": row["id"],
                "name": row.get("name", ""),
                "phone": row.get("phone", ""),
                "email": row.get("email", ""),
                "segment": row.get("company_or_segment", "Client"),
                "status": row.get("status", "Active"),
                "tags": tags if isinstance(tags, list) else [],
                "insights": notes if isinstance(notes, list) else [],
                "last_interaction": row.get("last_interaction", ""),
                "total_interactions": row.get("total_interactions", 1),
            }

        db.execute(
            "SELECT id, full_name, phone, email, updated_at FROM customers WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 200",
            (clean_tenant,),
        )
        for c_row in db.fetchall():
            key = normalize_phone_key(c_row.get("phone")) or normalize_email_key(c_row.get("email")) or f"cust_{c_row['id']}"
            if key not in merged:
                merged[key] = {
                    "customer_id": str(c_row["id"]),
                    "name": c_row.get("full_name") or "Valued Guest",
                    "phone": c_row.get("phone") or "",
                    "email": c_row.get("email") or "",
                    "segment": "Client",
                    "status": "Active",
                    "tags": [],
                    "insights": [],
                    "last_interaction": c_row.get("updated_at") or "",
                    "total_interactions": 1,
                }

    results = []
    for item in merged.values():
        if clean_tag:
            tags_lower = [str(t).lower() for t in item.get("tags", [])]
            if not any(clean_tag in tl for tl in tags_lower):
                continue
        if clean_q:
            hay = f"{item['name']} {item['phone']} {item['email']} {' '.join(str(t) for t in item['tags'])}".lower()
            if clean_q not in hay:
                continue
        results.append(item)
        if len(results) >= safe_limit:
            break

    return scrub_white_label(
        {
            "tenant_id": clean_tenant,
            "customers": results,
            "count": len(results),
        }
    )


def write_crm_customer_insight(
    tenant_id: str,
    insight: str,
    customer_id: str = "",
    customer_name: str = "",
    phone: str = "",
    email: str = "",
    tags: Optional[List[str]] = None,
    status: str = "",
    agent_name: str = "claude_crm_agent",
) -> Dict[str, Any]:
    clean_tenant = normalize_tenant_id(tenant_id)
    clean_insight = (insight or "").strip()
    if not clean_insight:
        raise ValueError("Customer insight text cannot be empty")

    norm_phone = normalize_phone_key(phone)
    norm_email = normalize_email_key(email)
    clean_name = (customer_name or "").strip()
    now = _now_iso()

    init_db()
    with DBConnectionContext() as db:
        _ensure_crm_table(db)
        existing = None
        if customer_id:
            db.execute(
                "SELECT * FROM workspace_crm_customers WHERE id = ? AND tenant_id = ? LIMIT 1",
                (customer_id.strip(), clean_tenant),
            )
            existing = db.fetchone()
        if not existing and norm_phone:
            db.execute(
                "SELECT * FROM workspace_crm_customers WHERE tenant_id = ? AND phone = ? LIMIT 1",
                (clean_tenant, norm_phone),
            )
            existing = db.fetchone()
        if not existing and norm_email:
            db.execute(
                "SELECT * FROM workspace_crm_customers WHERE tenant_id = ? AND LOWER(email) = ? LIMIT 1",
                (clean_tenant, norm_email),
            )
            existing = db.fetchone()
        if not existing and clean_name:
            db.execute(
                "SELECT * FROM workspace_crm_customers WHERE tenant_id = ? AND LOWER(name) = ? LIMIT 1",
                (clean_tenant, clean_name.lower()),
            )
            existing = db.fetchone()

        note_entry = {
            "id": f"note_{uuid.uuid4().hex[:10]}",
            "text": clean_insight,
            "author": agent_name,
            "created_at": now,
        }

        if existing:
            rec_id = existing["id"]
            try:
                cur_tags = json.loads(existing.get("tags_json") or "[]")
            except Exception:
                cur_tags = []
            if not isinstance(cur_tags, list):
                cur_tags = []
            for t in (tags or []):
                if t and t not in cur_tags:
                    cur_tags.append(t)

            try:
                cur_notes = json.loads(existing.get("notes_json") or "[]")
            except Exception:
                cur_notes = []
            if not isinstance(cur_notes, list):
                cur_notes = []
            cur_notes.insert(0, note_entry)

            final_name = clean_name or existing.get("name") or "Valued Client"
            final_phone = norm_phone or existing.get("phone") or ""
            final_email = norm_email or existing.get("email") or ""
            final_status = status.strip() if status else (existing.get("status") or "Active")
            interactions = int(existing.get("total_interactions") or 1) + 1

            db.execute(
                """
                UPDATE workspace_crm_customers
                SET name = ?, phone = ?, email = ?, status = ?, tags_json = ?, notes_json = ?,
                    last_interaction = ?, total_interactions = ?, updated_at = ?
                WHERE id = ? AND tenant_id = ?
                """,
                (
                    final_name,
                    final_phone,
                    final_email,
                    final_status,
                    json.dumps(cur_tags),
                    json.dumps(cur_notes),
                    now,
                    interactions,
                    now,
                    rec_id,
                    clean_tenant,
                ),
            )
        else:
            rec_id = (customer_id or "").strip() or f"crm_{uuid.uuid4().hex[:12]}"
            cur_tags = [t for t in (tags or []) if t]
            cur_notes = [note_entry]
            final_name = clean_name or "Valued Client"
            final_phone = norm_phone
            final_email = norm_email
            final_status = status.strip() or "Active"
            db.execute(
                """
                INSERT INTO workspace_crm_customers (
                    id, tenant_id, name, phone, email, company_or_segment, status,
                    tags_json, assigned_member_id, assigned_member_name,
                    last_interaction, total_interactions, notes_json, activities_json,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, 'Client', ?, ?, NULL, '', ?, 1, ?, '[]', ?, ?)
                """,
                (
                    rec_id,
                    clean_tenant,
                    final_name,
                    final_phone,
                    final_email,
                    final_status,
                    json.dumps(cur_tags),
                    now,
                    json.dumps(cur_notes),
                    now,
                    now,
                ),
            )

    tag_desc = f" [Tags: {', '.join(cur_tags)}]" if cur_tags else ""
    record_shared_interaction(
        tenant_id=clean_tenant,
        content=f"CRM AI Insight{tag_desc}: {clean_insight}",
        scope="crm_insight",
        updated_by_agent=agent_name,
        customer_name=final_name,
        customer_phone=final_phone,
        customer_email=final_email,
    )

    return scrub_white_label(
        {
            "status": "updated",
            "tenant_id": clean_tenant,
            "customer_id": rec_id,
            "name": final_name,
            "phone": final_phone,
            "email": final_email,
            "tags": cur_tags,
            "latest_insight": note_entry,
        }
    )


def list_call_logs(
    tenant_id: str,
    limit: int = 20,
    phone: str = "",
) -> Dict[str, Any]:
    clean_tenant = normalize_tenant_id(tenant_id)
    safe_limit = max(1, min(100, int(limit or 20)))
    norm_phone = normalize_phone_key(phone)
    init_db()

    with DBConnectionContext() as db:
        if norm_phone:
            db.execute(
                """
                SELECT call_id, caller_name, caller_phone, service_name, duration_seconds,
                       transcript, summary, sentiment, call_outcome, recording_url, created_at
                FROM call_logs
                WHERE tenant_id = ? AND caller_phone = ?
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (clean_tenant, norm_phone, safe_limit),
            )
        else:
            db.execute(
                """
                SELECT call_id, caller_name, caller_phone, service_name, duration_seconds,
                       transcript, summary, sentiment, call_outcome, recording_url, created_at
                FROM call_logs
                WHERE tenant_id = ?
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (clean_tenant, safe_limit),
            )
        rows = db.fetchall()

    calls = [
        {
            "id": r.get("call_id") or "",
            "caller_name": r.get("caller_name") or "",
            "caller_phone": r.get("caller_phone") or "",
            "service_name": r.get("service_name") or "",
            "duration_seconds": int(r.get("duration_seconds") or 0),
            "sentiment": r.get("sentiment") or "neutral",
            "outcome": r.get("call_outcome") or "completed",
            "summary": r.get("summary") or "",
            "transcript": r.get("transcript") or "",
            "recording_url": r.get("recording_url") or "",
            "timestamp": r.get("created_at") or "",
            "created_at": r.get("created_at") or "",
        }
        for r in rows
    ]
    return scrub_white_label(
        {
            "tenant_id": clean_tenant,
            "call_logs": calls,
            "count": len(calls),
        }
    )


def get_bookings_and_sales(
    tenant_id: str,
    period: str = "today",
    date: str = "",
    limit: int = 25,
) -> Dict[str, Any]:
    clean_tenant = normalize_tenant_id(tenant_id)
    clean_period = (period or "today").strip().lower()
    safe_limit = max(1, min(100, int(limit or 25)))
    now_utc = datetime.now(timezone.utc)
    today_str = (date or "").strip() or now_utc.strftime("%Y-%m-%d")

    if clean_period == "today":
        cutoff_date = today_str
    elif clean_period in ("7d", "week"):
        cutoff_date = (now_utc - timedelta(days=7)).strftime("%Y-%m-%d")
    elif clean_period in ("30d", "month"):
        cutoff_date = (now_utc - timedelta(days=30)).strftime("%Y-%m-%d")
    else:
        cutoff_date = ""

    init_db()
    with DBConnectionContext() as db:
        db.execute("SELECT name, price FROM services WHERE tenant_id = ?", (clean_tenant,))
        service_prices: Dict[str, float] = {
            str(r["name"]).strip().lower(): float(r.get("price") or 0.0)
            for r in db.fetchall()
            if r.get("name")
        }

        if clean_period == "today":
            db.execute(
                """
                SELECT id, caller_name, caller_phone, service_name, stylist_name, start_time, status, created_at
                FROM appointments
                WHERE tenant_id = ? AND (start_time LIKE ? OR created_at LIKE ?)
                ORDER BY start_time DESC
                """,
                (clean_tenant, f"{today_str}%", f"{today_str}%"),
            )
        elif cutoff_date:
            db.execute(
                """
                SELECT id, caller_name, caller_phone, service_name, stylist_name, start_time, status, created_at
                FROM appointments
                WHERE tenant_id = ? AND (start_time >= ? OR created_at >= ?)
                ORDER BY start_time DESC
                """,
                (clean_tenant, cutoff_date, cutoff_date),
            )
        else:
            db.execute(
                """
                SELECT id, caller_name, caller_phone, service_name, stylist_name, start_time, status, created_at
                FROM appointments
                WHERE tenant_id = ?
                ORDER BY start_time DESC
                LIMIT 200
                """,
                (clean_tenant,),
            )
        bookings = db.fetchall()

        payment_rows: List[Dict[str, Any]] = []
        try:
            if clean_period == "today":
                db.execute(
                    """
                    SELECT id, customer_name, service_name, amount_cents, status, created_at, paid_at
                    FROM enterprise_payment_links
                    WHERE tenant_id = ? AND (created_at LIKE ? OR paid_at LIKE ?)
                    ORDER BY created_at DESC
                    """,
                    (clean_tenant, f"{today_str}%", f"{today_str}%"),
                )
            elif cutoff_date:
                db.execute(
                    """
                    SELECT id, customer_name, service_name, amount_cents, status, created_at, paid_at
                    FROM enterprise_payment_links
                    WHERE tenant_id = ? AND created_at >= ?
                    ORDER BY created_at DESC
                    """,
                    (clean_tenant, cutoff_date),
                )
            else:
                db.execute(
                    """
                    SELECT id, customer_name, service_name, amount_cents, status, created_at, paid_at
                    FROM enterprise_payment_links
                    WHERE tenant_id = ?
                    ORDER BY created_at DESC
                    LIMIT 200
                    """,
                    (clean_tenant,),
                )
            payment_rows = db.fetchall()
        except Exception:
            payment_rows = []

    confirmed_bookings = [
        b for b in bookings if str(b.get("status") or "CONFIRMED").upper() not in ("CANCELED", "CANCELLED")
    ]
    booking_revenue_cents = 0
    for b in confirmed_bookings:
        svc_key = str(b.get("service_name") or "").strip().lower()
        price_usd = service_prices.get(svc_key, 85.0)
        booking_revenue_cents += int(round(price_usd * 100))

    paid_links = [p for p in payment_rows if str(p.get("status") or "").lower() in ("paid", "succeeded", "completed")]
    collected_payment_cents = sum(int(p.get("amount_cents") or 0) for p in paid_links)
    pending_payment_cents = sum(
        int(p.get("amount_cents") or 0)
        for p in payment_rows
        if str(p.get("status") or "").lower() not in ("paid", "succeeded", "completed", "canceled")
    )

    total_sales_count = len(confirmed_bookings) + len(paid_links)
    total_sales_cents = booking_revenue_cents + collected_payment_cents

    return scrub_white_label(
        {
            "tenant_id": clean_tenant,
            "period": clean_period,
            "reference_date": today_str,
            "sales_count": total_sales_count,
            "confirmed_bookings_count": len(confirmed_bookings),
            "total_bookings_count": len(bookings),
            "paid_payments_count": len(paid_links),
            "booking_revenue_cents": booking_revenue_cents,
            "collected_payment_cents": collected_payment_cents,
            "pending_payment_cents": pending_payment_cents,
            "total_sales_cents": total_sales_cents,
            "total_sales_usd": round(total_sales_cents / 100.0, 2),
            "bookings": bookings[:safe_limit],
            "payments": payment_rows[:safe_limit],
        }
    )


def get_enterprise_financials(tenant_id: str) -> Dict[str, Any]:
    clean_tenant = normalize_tenant_id(tenant_id)
    init_db()
    revenue_cents = 0
    expenses_cents = 0
    paid_invoices = 0
    pending_invoices = 0
    low_stock_count = 0

    with DBConnectionContext() as db:
        try:
            db.execute(
                "SELECT entry_type, amount_cents FROM enterprise_profit_ledger WHERE tenant_id = ?",
                (clean_tenant,),
            )
            for r in db.fetchall():
                amt = int(r.get("amount_cents") or 0)
                if str(r.get("entry_type") or "").lower() in ("revenue", "income", "credit"):
                    revenue_cents += amt
                else:
                    expenses_cents += amt
        except Exception:
            pass

        try:
            db.execute(
                "SELECT amount_cents, status FROM enterprise_payment_links WHERE tenant_id = ?",
                (clean_tenant,),
            )
            for p in db.fetchall():
                st = str(p.get("status") or "").lower()
                if st in ("paid", "succeeded", "completed"):
                    paid_invoices += 1
                    if revenue_cents == 0:
                        revenue_cents += int(p.get("amount_cents") or 0)
                elif st in ("pending", "overdue", "open"):
                    pending_invoices += 1
        except Exception:
            pass

        try:
            db.execute(
                """
                SELECT COUNT(*) AS cnt
                FROM enterprise_inventory_items
                WHERE tenant_id = ? AND quantity_on_hand <= reorder_threshold
                """,
                (clean_tenant,),
            )
            low_stock_count = int((db.fetchone() or {}).get("cnt", 0))
        except Exception:
            low_stock_count = 0

    if revenue_cents == 0:
        sales_fallback = get_bookings_and_sales(clean_tenant, period="30d")
        revenue_cents = int(sales_fallback.get("total_sales_cents") or 0)

    net_profit_cents = revenue_cents - expenses_cents
    net_margin_pct = round((net_profit_cents / revenue_cents) * 100.0, 1) if revenue_cents > 0 else 0.0
    total_inv = paid_invoices + pending_invoices
    collection_rate_pct = round((paid_invoices / total_inv) * 100.0, 1) if total_inv > 0 else 100.0

    return scrub_white_label(
        {
            "tenant_id": clean_tenant,
            "currency": "USD",
            "revenue_cents": revenue_cents,
            "expenses_cents": expenses_cents,
            "net_profit_cents": net_profit_cents,
            "revenue_usd": round(revenue_cents / 100.0, 2),
            "expenses_usd": round(expenses_cents / 100.0, 2),
            "net_profit_usd": round(net_profit_cents / 100.0, 2),
            "net_margin_pct": net_margin_pct,
            "collection_rate_pct": collection_rate_pct,
            "paid_invoices_count": paid_invoices,
            "pending_invoices_count": pending_invoices,
            "low_stock_items_count": low_stock_count,
        }
    )


def send_customer_message(
    tenant_id: str,
    to_phone: str,
    message: str,
    channel: str = "whatsapp",
    customer_name: str = "",
) -> Dict[str, Any]:
    """
    Send an outbound SMS/WhatsApp message to a customer strictly from the business owner's
    purchased workspace phone number (never mixing with owner personal numbers).
    """
    clean_tenant = normalize_tenant_id(tenant_id)
    norm_to = normalize_phone_key(to_phone)
    clean_msg = (message or "").strip()
    clean_channel = (channel or "whatsapp").strip().lower()

    if not norm_to:
        raise ValueError("Valid customer destination phone number (to_phone) is required")
    if not clean_msg:
        raise ValueError("Customer message body cannot be empty")
    if should_block(clean_msg):
        raise ValueError("Message blocked by workspace communication safety policy")

    from_number = get_tenant_purchased_number(clean_tenant)
    now = _now_iso()
    msg_id = f"msg_{uuid.uuid4().hex[:14]}"
    testing_mode = os.getenv("TESTING", "").lower() in ("true", "1", "yes")

    delivery_status = "queued_sandbox"
    if not testing_mode:
        try:
            if clean_channel == "whatsapp":
                res = notification_dispatcher.send_whatsapp(to_phone=norm_to, text=clean_msg)
            else:
                res = notification_dispatcher.send_sms(to_phone=norm_to, text=clean_msg)
            delivery_status = "sent" if res else "queued_sandbox"
        except Exception as exc:
            logger.debug(f"Managed outbound dispatch fallback engaged: {exc}")
            delivery_status = "queued_sandbox"

    # Persist into workspace inbox if table exists so Conversations UI stays in sync
    init_db()
    with DBConnectionContext() as db:
        try:
            thread_id = f"thr_{clean_tenant}_{clean_channel}_{re.sub(r'[^0-9]', '', norm_to)}"
            db.execute(
                """
                INSERT INTO workspace_inbox_messages (
                    id, thread_id, tenant_id, channel, direction, sender_name, sender_handle, body, created_at
                ) VALUES (?, ?, ?, ?, 'outbound', 'Personal Agent', ?, ?, ?)
                """,
                (msg_id, thread_id, clean_tenant, clean_channel, from_number, clean_msg, now),
            )
        except Exception:
            pass

    record_shared_interaction(
        tenant_id=clean_tenant,
        content=f"Sent outbound {clean_channel} message from {from_number} to {norm_to}: {clean_msg[:220]}",
        scope="outbound_message",
        updated_by_agent="personal_agent",
        customer_name=customer_name,
        customer_phone=norm_to,
    )

    return scrub_white_label(
        {
            "status": "sent",
            "message_id": msg_id,
            "tenant_id": clean_tenant,
            "channel": clean_channel,
            "from_number": from_number,
            "to_phone": norm_to,
            "body": clean_msg,
            "delivery_mode": delivery_status,
            "sent_at": now,
        }
    )


def _slugify_site(raw: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (raw or "").lower()).strip("-")
    if slug in ("", "www", "api", "app", "pay"):
        slug = f"site-{uuid.uuid4().hex[:6]}"
    return slug[:120]


def _render_owner_site_html(
    slug: str,
    business_name: str,
    tagline: str,
    hero_headline: str,
    primary_color: str,
    services: List[Any],
) -> str:
    safe_name = html.escape(business_name or "OmniVoice Partner Studio")
    safe_tagline = html.escape(tagline or "24/7 AI Concierge & Instant Online Booking")
    safe_hero = html.escape(hero_headline or f"Welcome to {business_name or 'Our Studio'}")
    safe_color = primary_color if re.match(r"^#[0-9a-fA-F]{3,8}$", primary_color or "") else "#7c3aed"
    safe_slug = html.escape(slug)

    cards_html = []
    for svc in services or []:
        if isinstance(svc, dict):
            s_name = html.escape(str(svc.get("name", "Signature Service")))
            s_price = html.escape(str(svc.get("price", "")))
            cards_html.append(f"<div class='svc-card'><h3>{s_name}</h3><span>{s_price}</span></div>")
        elif isinstance(svc, str):
            cards_html.append(f"<div class='svc-card'><h3>{html.escape(svc)}</h3></div>")
    services_markup = "".join(cards_html) or "<div class='svc-card'><h3>Consultation & Signature Booking</h3></div>"

    return (
        "<!doctype html><html lang='en'><head><meta charset='utf-8'/>"
        "<meta name='viewport' content='width=device-width,initial-scale=1'/>"
        f"<title>{safe_name}</title>"
        "<style>"
        f":root{{--brand:{safe_color};}}"
        "*{box-sizing:border-box;}"
        "body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#09090b;color:#fafafa;line-height:1.5;}"
        ".hero{max-width:1000px;margin:0 auto;padding:64px 24px 48px;}"
        ".topbar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:28px;}"
        ".badge{display:inline-block;padding:6px 14px;border-radius:999px;background:rgba(124,58,237,.18);color:#e9d5ff;font-size:13px;}"
        "h1{font-size:clamp(32px,5vw,48px);line-height:1.12;margin:12px 0;animation:fadeUp .5s ease-out;}"
        ".cta-row{display:flex;flex-wrap:wrap;gap:12px;margin-top:20px;}"
        ".cta{display:inline-flex;align-items:center;justify-content:center;padding:12px 22px;border-radius:10px;background:var(--brand);color:#fff;text-decoration:none;font-weight:600;border:none;cursor:pointer;transition:transform .15s ease,opacity .15s ease;}"
        ".cta.secondary{background:#18181b;border:1px solid #3f3f46;color:#fafafa;}"
        ".cta:hover{transform:translateY(-1px);opacity:.94;}"
        ".panel{margin-top:28px;padding:20px;border-radius:14px;background:#18181b;border:1px solid #27272a;}"
        ".form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-top:12px;}"
        "input,select{width:100%;padding:10px 12px;border-radius:8px;border:1px solid #3f3f46;background:#09090b;color:#fafafa;font-size:14px;}"
        ".grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin-top:32px;}"
        ".svc-card{padding:20px;border-radius:14px;background:#18181b;border:1px solid #27272a;transition:border-color .2s ease;}"
        ".svc-card:hover{border-color:var(--brand);}"
        ".status-msg{margin-top:10px;font-size:13px;color:#a7f3d0;}"
        "@keyframes fadeUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}"
        "</style></head>"
        f"<body data-site-slug='{safe_slug}'><main class='hero'>"
        "<div class='topbar'>"
        f"<span class='badge'>{safe_tagline}</span>"
        "<div id='clerk-visitor-auth' data-clerk-auth='true'>"
        "<button class='cta secondary' type='button' id='visitor-signin-btn'>Sign In / Account</button>"
        "</div></div>"
        f"<h1>{safe_hero}</h1>"
        "<p id='personalized-greeting'>Sign in to view personalized booking recommendations, request an instant AI callback, or reserve online.</p>"
        "<div class='cta-row'>"
        "<a class='cta' href='#call-me' id='call-me-trigger' data-action='call-me'>Call Me Now</a>"
        "<a class='cta secondary' href='#deposit' id='deposit-trigger' data-action='checkout'>Book with Advance Deposit</a>"
        "</div>"
        "<section class='panel' id='call-me'>"
        "<h3>Instant AI Phone Callback</h3>"
        "<div class='form-grid'>"
        "<input id='cb-name' placeholder='Your name'/>"
        "<input id='cb-phone' placeholder='Your phone number (+1...)'/>"
        "<input id='cb-email' placeholder='Email (optional)'/>"
        "<button class='cta' type='button' id='cb-submit'>Request Call Me</button>"
        "</div><div id='cb-status' class='status-msg'></div></section>"
        "<section class='panel' id='deposit'>"
        "<h3>Reserve with Advance Deposit</h3>"
        "<div class='form-grid'>"
        "<input id='dep-name' placeholder='Full name'/>"
        "<input id='dep-email' placeholder='Email address'/>"
        "<input id='dep-phone' placeholder='Phone number'/>"
        "<input id='dep-service' placeholder='Service' value='Consultation &amp; Booking'/>"
        "<button class='cta' type='button' id='dep-submit'>Continue to Deposit Checkout</button>"
        "</div><div id='dep-status' class='status-msg'></div></section>"
        f"<section class='grid'>{services_markup}</section>"
        "<script>"
        "(function(){"
        "var slug=document.body.getAttribute('data-site-slug')||'';"
        "var gEl=document.getElementById('personalized-greeting');"
        "fetch('/api/public/sites/'+encodeURIComponent(slug)+'/visitor-context').then(function(r){return r.ok?r.json():null;}).then(function(ctx){"
        "if(!ctx)return;if(ctx.personalized_greeting&&gEl){gEl.textContent=ctx.personalized_greeting;}"
        "if(ctx.clerk_publishable_key){window.__omnivoice_clerk_pk=ctx.clerk_publishable_key;}"
        "}).catch(function(){});"
        "fetch('/api/public/sites/'+encodeURIComponent(slug)+'/track',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({event_type:'page_view',page_url:window.location.href})}).catch(function(){});"
        "var cbBtn=document.getElementById('cb-submit');if(cbBtn){cbBtn.addEventListener('click',function(){"
        "var name=(document.getElementById('cb-name')||{}).value||'';"
        "var phone=(document.getElementById('cb-phone')||{}).value||'';"
        "var email=(document.getElementById('cb-email')||{}).value||'';"
        "fetch('/api/public/sites/'+encodeURIComponent(slug)+'/track',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({event_type:'call_me_requested',request_callback:true,visitor_name:name,visitor_phone:phone,visitor_email:email})})"
        ".then(function(r){return r.json();}).then(function(d){document.getElementById('cb-status').textContent=d.callback_queued?'Our AI receptionist is calling you now!':'Please enter your phone number for a callback.';}).catch(function(){});"
        "});}"
        "var depBtn=document.getElementById('dep-submit');if(depBtn){depBtn.addEventListener('click',function(){"
        "fetch('/api/public/sites/'+encodeURIComponent(slug)+'/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({"
        "customer_name:(document.getElementById('dep-name')||{}).value||'Website Guest',"
        "customer_email:(document.getElementById('dep-email')||{}).value||'',"
        "customer_phone:(document.getElementById('dep-phone')||{}).value||'',"
        "service_name:(document.getElementById('dep-service')||{}).value||'Advance Deposit',"
        "amount_cents:2500})}).then(function(r){return r.json();}).then(function(d){"
        "if(d.local_checkout_path||d.checkout_url){window.location.href=d.local_checkout_path||d.checkout_url;}"
        "}).catch(function(){});"
        "});}"
        "var siBtn=document.getElementById('visitor-signin-btn');if(siBtn){siBtn.addEventListener('click',function(){window.location.href='/workspace';});}"
        "})();"
        "</script>"
        "</main></body></html>"
    )


def manage_website_config(
    tenant_id: str,
    action: str = "get",
    business_name: Optional[str] = None,
    tagline: Optional[str] = None,
    hero_headline: Optional[str] = None,
    primary_color: Optional[str] = None,
    slug: Optional[str] = None,
    services: Optional[List[Any]] = None,
    status: Optional[str] = None,
) -> Dict[str, Any]:
    clean_tenant = normalize_tenant_id(tenant_id)
    clean_action = (action or "get").strip().lower()
    init_db()
    now = _now_iso()

    with DBConnectionContext() as db:
        db.execute("SELECT * FROM workspace_websites WHERE tenant_id = ? LIMIT 1", (clean_tenant,))
        existing = db.fetchone()

        if clean_action == "get":
            if not existing:
                return {
                    "tenant_id": clean_tenant,
                    "configured": False,
                    "website": None,
                }
            cur_slug = existing["slug"]
            try:
                parsed_services = json.loads(existing.get("services_json") or "[]")
            except Exception:
                parsed_services = []
            return {
                "tenant_id": clean_tenant,
                "configured": True,
                "website": {
                    "slug": cur_slug,
                    "business_name": existing.get("business_name", ""),
                    "tagline": existing.get("tagline", ""),
                    "hero_headline": existing.get("hero_headline", ""),
                    "primary_color": existing.get("primary_color", "#7c3aed"),
                    "services": parsed_services,
                    "subdomain_url": f"https://{cur_slug}.omnivoice.chat",
                    "path_url": f"/sites/{cur_slug}",
                    "status": existing.get("status", "published"),
                    "updated_at": existing.get("updated_at", ""),
                },
            }

        final_name = (
            business_name.strip()
            if business_name is not None and business_name.strip()
            else ((existing or {}).get("business_name") or clean_tenant.replace("_", " ").title())
        )
        final_tagline = (
            tagline.strip()
            if tagline is not None
            else ((existing or {}).get("tagline") or "24/7 AI Reception & Online Booking")
        )
        final_hero = (
            hero_headline.strip()
            if hero_headline is not None
            else ((existing or {}).get("hero_headline") or f"Welcome to {final_name}")
        )
        final_color = (
            primary_color.strip()
            if primary_color is not None and primary_color.strip()
            else ((existing or {}).get("primary_color") or "#7c3aed")
        )
        if services is not None:
            final_services = services
        else:
            try:
                final_services = json.loads((existing or {}).get("services_json") or "[]")
            except Exception:
                final_services = []

        if slug and slug.strip():
            desired_slug = _slugify_site(slug)
        elif existing and existing.get("slug"):
            desired_slug = existing["slug"]
        else:
            desired_slug = _slugify_site(final_name)

        db.execute(
            "SELECT tenant_id FROM workspace_websites WHERE slug = ? AND tenant_id != ? LIMIT 1",
            (desired_slug, clean_tenant),
        )
        if db.fetchone():
            desired_slug = f"{desired_slug}-{clean_tenant[:6].lower()}"

        final_status = (
            "published"
            if clean_action == "publish"
            else (status.strip() if status else ((existing or {}).get("status") or "published"))
        )
        published_url = f"https://{desired_slug}.omnivoice.chat"
        rendered_html = _render_owner_site_html(
            slug=desired_slug,
            business_name=final_name,
            tagline=final_tagline,
            hero_headline=final_hero,
            primary_color=final_color,
            services=final_services,
        )

        if existing:
            db.execute(
                """
                UPDATE workspace_websites
                SET slug = ?, business_name = ?, tagline = ?, hero_headline = ?,
                    services_json = ?, primary_color = ?, published_url = ?,
                    html_content = ?, status = ?, updated_at = ?
                WHERE tenant_id = ?
                """,
                (
                    desired_slug,
                    final_name,
                    final_tagline,
                    final_hero,
                    json.dumps(final_services),
                    final_color,
                    published_url,
                    rendered_html,
                    final_status,
                    now,
                    clean_tenant,
                ),
            )
        else:
            db.execute(
                """
                INSERT INTO workspace_websites (
                    tenant_id, slug, business_name, tagline, hero_headline,
                    services_json, primary_color, published_url, html_content, status, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    clean_tenant,
                    desired_slug,
                    final_name,
                    final_tagline,
                    final_hero,
                    json.dumps(final_services),
                    final_color,
                    published_url,
                    rendered_html,
                    final_status,
                    now,
                ),
            )

    return {
        "status": "updated",
        "tenant_id": clean_tenant,
        "website": {
            "slug": desired_slug,
            "business_name": final_name,
            "tagline": final_tagline,
            "hero_headline": final_hero,
            "primary_color": final_color,
            "services": final_services,
            "subdomain_url": published_url,
            "path_url": f"/sites/{desired_slug}",
            "status": final_status,
            "updated_at": now,
        },
    }


def list_omnichannel_conversations(
    tenant_id: str,
    *,
    channel: str = "",
    limit: int = 20,
) -> Dict[str, Any]:
    """List tenant-isolated unified inbox threads across Facebook, Instagram, WhatsApp, LinkedIn, X, and SMS."""
    clean_tenant = normalize_tenant_id(tenant_id)
    capped = max(1, min(int(limit or 20), 100))
    init_db()
    with DBConnectionContext() as db:
        try:
            if channel.strip():
                db.execute(
                    """SELECT * FROM workspace_inbox_threads
                       WHERE tenant_id = ? AND LOWER(channel) = ?
                       ORDER BY updated_at DESC LIMIT ?""",
                    (clean_tenant, channel.strip().lower(), capped),
                )
            else:
                db.execute(
                    """SELECT * FROM workspace_inbox_threads
                       WHERE tenant_id = ?
                       ORDER BY updated_at DESC LIMIT ?""",
                    (clean_tenant, capped),
                )
            threads = db.fetchall()
        except Exception:
            threads = []
    return scrub_white_label(
        {
            "tenant_id": clean_tenant,
            "count": len(threads),
            "conversations": [dict(t) for t in threads],
        }
    )


def reply_omnichannel_conversation(
    tenant_id: str,
    *,
    thread_id: str,
    message: str,
    agent_name: str = "Personal Agent",
) -> Dict[str, Any]:
    """Append an AI reply to an omnichannel conversation thread and update shared memory."""
    clean_tenant = normalize_tenant_id(tenant_id)
    clean_tid = (thread_id or "").strip()
    clean_msg = (message or "").strip()
    if not clean_tid or not clean_msg:
        raise ValueError("thread_id and message are required")
    init_db()
    now = _now_iso()
    msg_id = f"fmsg_{uuid.uuid4().hex[:10]}"
    with DBConnectionContext() as db:
        row = db.execute(
            "SELECT * FROM workspace_inbox_threads WHERE id = ? AND tenant_id = ?",
            (clean_tid, clean_tenant),
        ).fetchone()
        if not row:
            raise ValueError(f"Conversation thread '{clean_tid}' not found for tenant")
        db.execute(
            """INSERT INTO workspace_inbox_messages
               (id, thread_id, tenant_id, sender, time_label, text, created_at)
               VALUES (?, ?, ?, ?, 'Just now', ?, ?)""",
            (msg_id, clean_tid, clean_tenant, agent_name.strip() or "Personal Agent", clean_msg, now),
        )
        db.execute(
            "UPDATE workspace_inbox_threads SET last_updated = 'Just now', unread = 0, updated_at = ? WHERE id = ? AND tenant_id = ?",
            (now, clean_tid, clean_tenant),
        )
    record_shared_interaction(
        tenant_id=clean_tenant,
        content=f"[{dict(row).get('channel', 'Social')}] Replied in thread {clean_tid}: {clean_msg[:300]}",
        scope="social_interaction",
        entity_key=dict(row).get("handle") or clean_tid,
        updated_by_agent=agent_name.strip() or "mcp_agent",
        customer_name=dict(row).get("customer_name") or "",
    )
    return scrub_white_label(
        {
            "status": "sent",
            "tenant_id": clean_tenant,
            "thread_id": clean_tid,
            "message_id": msg_id,
            "from_number": get_tenant_purchased_number(clean_tenant),
        }
    )


MCP_TOOL_DEFINITIONS: List[Dict[str, Any]] = [
    {
        "name": "get_workspace_overview",
        "description": "Retrieve tenant-scoped OmniVoice workspace metrics, website status, purchased numbers, voice agent squads, and connected AI accounts.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "query_agent_brain",
        "description": "Search the workspace Agent Brain knowledge base, uploaded PDFs, synced sources, and persistent shared memory.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Natural language search query"},
                "scope": {"type": "string", "description": "Optional memory scope filter"},
                "limit": {"type": "integer", "description": "Max entries to return (1-50)"},
            },
        },
    },
    {
        "name": "write_shared_memory",
        "description": "Save a persistent skill, business policy, or customer note into real-time tenant shared memory across Voice, Claude, Codex, and Antigravity.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "content": {"type": "string", "description": "Fact, skill, or instruction to persist"},
                "scope": {"type": "string", "description": "Memory scope (skill, business_policy, customer_insight, general)"},
                "entity_key": {"type": "string", "description": "Optional phone, email, or topic key"},
                "agent_name": {"type": "string", "description": "Identifier of writing AI agent"},
            },
            "required": ["content"],
        },
    },
    {
        "name": "search_crm_customers",
        "description": "Search tenant CRM customer profiles, tags (Potential, Discount-Eligible, Difficult, Future Opportunity), and AI insights.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Name, phone, email, or tag substring"},
                "tag": {"type": "string", "description": "Filter by CRM classification tag"},
                "limit": {"type": "integer", "description": "Max customers to return"},
            },
        },
    },
    {
        "name": "write_crm_customer_insight",
        "description": "Write an AI customer analysis insight and classification tags into the workspace CRM and real-time shared memory.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "customer_id": {"type": "string"},
                "customer_name": {"type": "string"},
                "phone": {"type": "string"},
                "email": {"type": "string"},
                "insight": {"type": "string", "description": "Structured customer analysis or opportunity note"},
                "tags": {"type": "array", "items": {"type": "string"}},
                "status": {"type": "string"},
                "agent_name": {"type": "string"},
            },
            "required": ["insight"],
        },
    },
    {
        "name": "list_call_logs",
        "description": "List recent AI voice receptionist call logs, transcripts, outcomes, and sentiment for the workspace.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "limit": {"type": "integer"},
                "phone": {"type": "string", "description": "Optional caller phone filter"},
            },
        },
    },
    {
        "name": "get_bookings_and_sales",
        "description": "Get bookings count, sales count, and revenue totals for today, 7d, 30d, or all time.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "period": {"type": "string", "enum": ["today", "7d", "30d", "all"]},
                "date": {"type": "string", "description": "Optional YYYY-MM-DD date"},
                "limit": {"type": "integer"},
            },
        },
    },
    {
        "name": "get_enterprise_financials",
        "description": "Retrieve revenue, expenses, net profit, margin %, collection rate %, and low-stock ERP alerts.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "send_customer_message",
        "description": "Send an outbound WhatsApp or SMS update to a customer from the business owner's purchased workspace phone number.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "to_phone": {"type": "string", "description": "Customer E.164 phone number"},
                "message": {"type": "string", "description": "Outbound message content"},
                "channel": {"type": "string", "enum": ["whatsapp", "sms"]},
                "customer_name": {"type": "string"},
            },
            "required": ["to_phone", "message"],
        },
    },
    {
        "name": "manage_website_config",
        "description": "Inspect, update, or publish the business owner's customer-facing website and {slug}.omnivoice.chat subdomain.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["get", "update", "publish"]},
                "business_name": {"type": "string"},
                "tagline": {"type": "string"},
                "hero_headline": {"type": "string"},
                "primary_color": {"type": "string"},
                "slug": {"type": "string"},
                "services": {"type": "array", "items": {"type": "object"}},
                "status": {"type": "string"},
            },
        },
    },
    {
        "name": "list_omnichannel_conversations",
        "description": "List unified omnichannel social inbox conversations (Facebook, Instagram, WhatsApp, LinkedIn, X, SMS) for this tenant.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "channel": {"type": "string", "description": "Optional channel filter"},
                "limit": {"type": "integer", "description": "Max threads to return"},
            },
        },
    },
    {
        "name": "reply_omnichannel_conversation",
        "description": "Send an AI or owner reply inside a tenant omnichannel social conversation thread.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "thread_id": {"type": "string"},
                "message": {"type": "string"},
                "agent_name": {"type": "string"},
            },
            "required": ["thread_id", "message"],
        },
    },
]


def execute_mcp_tool(tenant_id: str, tool_name: str, arguments: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Execute a white-labelled MCP tool strictly isolated to the authenticated tenant_id."""
    clean_tenant = normalize_tenant_id(tenant_id)
    args = dict(arguments or {})
    # Enforce strict tenant isolation regardless of any caller-supplied tenant_id argument
    args.pop("tenant_id", None)

    if tool_name == "get_workspace_overview":
        return get_workspace_overview(clean_tenant)
    if tool_name == "query_agent_brain":
        return mcp_query_agent_brain(
            tenant_id=clean_tenant,
            query=str(args.get("query") or ""),
            scope=args.get("scope"),
            limit=int(args.get("limit") or 10),
        )
    if tool_name == "write_shared_memory":
        return mcp_write_shared_memory(
            tenant_id=clean_tenant,
            content=str(args.get("content") or ""),
            scope=str(args.get("scope") or "general"),
            entity_key=str(args.get("entity_key") or ""),
            agent_name=str(args.get("agent_name") or "mcp_agent"),
        )
    if tool_name == "search_crm_customers":
        return search_crm_customers(
            tenant_id=clean_tenant,
            query=str(args.get("query") or ""),
            tag=str(args.get("tag") or ""),
            limit=int(args.get("limit") or 20),
        )
    if tool_name == "write_crm_customer_insight":
        return write_crm_customer_insight(
            tenant_id=clean_tenant,
            insight=str(args.get("insight") or ""),
            customer_id=str(args.get("customer_id") or ""),
            customer_name=str(args.get("customer_name") or ""),
            phone=str(args.get("phone") or ""),
            email=str(args.get("email") or ""),
            tags=args.get("tags") if isinstance(args.get("tags"), list) else None,
            status=str(args.get("status") or ""),
            agent_name=str(args.get("agent_name") or "claude_crm_agent"),
        )
    if tool_name == "list_call_logs":
        return list_call_logs(
            tenant_id=clean_tenant,
            limit=int(args.get("limit") or 20),
            phone=str(args.get("phone") or ""),
        )
    if tool_name == "get_bookings_and_sales":
        return get_bookings_and_sales(
            tenant_id=clean_tenant,
            period=str(args.get("period") or "today"),
            date=str(args.get("date") or ""),
            limit=int(args.get("limit") or 25),
        )
    if tool_name == "get_enterprise_financials":
        return get_enterprise_financials(clean_tenant)
    if tool_name == "send_customer_message":
        return send_customer_message(
            tenant_id=clean_tenant,
            to_phone=str(args.get("to_phone") or ""),
            message=str(args.get("message") or ""),
            channel=str(args.get("channel") or "whatsapp"),
            customer_name=str(args.get("customer_name") or ""),
        )
    if tool_name == "manage_website_config":
        return manage_website_config(
            tenant_id=clean_tenant,
            action=str(args.get("action") or "get"),
            business_name=args.get("business_name"),
            tagline=args.get("tagline"),
            hero_headline=args.get("hero_headline"),
            primary_color=args.get("primary_color"),
            slug=args.get("slug"),
            services=args.get("services") if isinstance(args.get("services"), list) else None,
            status=args.get("status"),
        )
    if tool_name == "list_omnichannel_conversations":
        return list_omnichannel_conversations(
            tenant_id=clean_tenant,
            channel=str(args.get("channel") or ""),
            limit=int(args.get("limit") or 20),
        )
    if tool_name == "reply_omnichannel_conversation":
        return reply_omnichannel_conversation(
            tenant_id=clean_tenant,
            thread_id=str(args.get("thread_id") or ""),
            message=str(args.get("message") or ""),
            agent_name=str(args.get("agent_name") or "Personal Agent"),
        )
    raise KeyError(f"Unknown MCP tool: {tool_name}")


def list_mcp_resources(tenant_id: str) -> List[Dict[str, Any]]:
    clean_tenant = normalize_tenant_id(tenant_id)
    return [
        {
            "uri": "omnivoice://workspace/overview",
            "name": f"Workspace Overview ({clean_tenant})",
            "description": "Live tenant overview, website subdomain, purchased numbers, voice squads, and metrics.",
            "mimeType": "application/json",
        },
        {
            "uri": "omnivoice://workspace/shared-memory",
            "name": "Real-Time Tenant Shared Memory",
            "description": "Unified persistent skills, policies, and customer interactions shared across all workspace agents.",
            "mimeType": "application/json",
        },
        {
            "uri": "omnivoice://workspace/bookings-and-sales",
            "name": "Today's Bookings & Sales Snapshot",
            "description": "Live today bookings, sales counts, and collected revenue.",
            "mimeType": "application/json",
        },
        {
            "uri": "omnivoice://workspace/website",
            "name": "Customer-Facing Website Configuration",
            "description": "Published customer website configuration and subdomain status.",
            "mimeType": "application/json",
        },
    ]


def read_mcp_resource(tenant_id: str, uri: str) -> Dict[str, Any]:
    clean_tenant = normalize_tenant_id(tenant_id)
    if uri == "omnivoice://workspace/overview":
        return get_workspace_overview(clean_tenant)
    if uri == "omnivoice://workspace/shared-memory":
        return {
            "tenant_id": clean_tenant,
            "entries": scrub_white_label(list_shared_memory(clean_tenant, limit=50)),
        }
    if uri == "omnivoice://workspace/bookings-and-sales":
        return get_bookings_and_sales(clean_tenant, period="today")
    if uri == "omnivoice://workspace/website":
        return manage_website_config(clean_tenant, action="get")
    raise KeyError(f"Unknown MCP resource URI: {uri}")
