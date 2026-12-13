"""
Jarvis-Style Personal Agent & Strict Owner-vs-Customer WhatsApp Routing.

Distinguishes a business owner's verified personal phone number (routed to their
tenant-isolated Jarvis Personal Agent powered by OmniVoice MCP tools + Shared Memory)
from customer phone numbers (strictly routed to customer-facing agents and CRM inbox).
"""

from __future__ import annotations

import logging
import os
import re
from typing import Any, Dict, Optional, Tuple

from backend.database import DBConnectionContext, init_db
from core.mcp_tools import (
    get_bookings_and_sales,
    get_enterprise_financials,
    get_tenant_purchased_number,
    get_workspace_overview,
    list_call_logs,
    mcp_query_agent_brain,
    mcp_write_shared_memory,
    scrub_white_label,
    search_crm_customers,
    send_customer_message,
)
from core.shared_memory import normalize_phone_key, normalize_tenant_id

logger = logging.getLogger("JarvisPersonalAgent")


def _strip_channel_prefix(raw_phone: Optional[str]) -> str:
    if not raw_phone:
        return ""
    cleaned = str(raw_phone).strip()
    if ":" in cleaned:
        prefix, _, rest = cleaned.partition(":")
        if prefix.lower() in ("whatsapp", "sms", "tel"):
            cleaned = rest.strip()
    return cleaned


def _digits_only(phone: Optional[str]) -> str:
    return re.sub(r"\D", "", _strip_channel_prefix(phone))


def _phones_match(phone_a: Optional[str], phone_b: Optional[str]) -> bool:
    norm_a = normalize_phone_key(_strip_channel_prefix(phone_a))
    norm_b = normalize_phone_key(_strip_channel_prefix(phone_b))
    if not norm_a or not norm_b:
        return False
    if norm_a == norm_b:
        return True
    digits_a = _digits_only(norm_a)
    digits_b = _digits_only(norm_b)
    if len(digits_a) >= 10 and len(digits_b) >= 10 and digits_a[-10:] == digits_b[-10:]:
        return True
    return False


def resolve_owner_phone_tenant(
    from_phone: Optional[str],
    expected_tenant_id: Optional[str] = None,
) -> Optional[str]:
    """
    Resolve which tenant workspace owns `from_phone` as a verified owner personal number.

    Order of resolution:
    1. Active rows in `tenant_owner_phones` (`active = 1`), preferring `expected_tenant_id` if matched.
    2. `SALON_OWNER_PHONE` environment fallback -> `"default"` (or `expected_tenant_id` when default/salon).
    3. Returns `None` for all customer/unregistered phone numbers.
    """
    clean_raw = _strip_channel_prefix(from_phone)
    norm_from = normalize_phone_key(clean_raw)
    if not norm_from:
        return None

    init_db()
    matched_tenants = []
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT tenant_id, owner_phone_e164
            FROM tenant_owner_phones
            WHERE active = 1
            ORDER BY created_at DESC
            """
        )
        for row in db.fetchall():
            if _phones_match(norm_from, row.get("owner_phone_e164")):
                matched_tenants.append(str(row["tenant_id"]).strip())

    if matched_tenants:
        if expected_tenant_id:
            clean_exp = expected_tenant_id.strip()
            if clean_exp in matched_tenants:
                return clean_exp
        return matched_tenants[0]

    env_owner_phone = os.getenv("SALON_OWNER_PHONE", "").strip()
    if env_owner_phone and _phones_match(norm_from, env_owner_phone):
        if expected_tenant_id and expected_tenant_id.strip() in ("default", "salon", "default_salon"):
            return expected_tenant_id.strip()
        if expected_tenant_id:
            return None
        return "default"

    return None


def is_owner_phone_for_tenant(from_phone: Optional[str], tenant_id: Optional[str] = None) -> bool:
    """Return True strictly if `from_phone` is a verified owner personal phone (for `tenant_id` if given)."""
    resolved = resolve_owner_phone_tenant(from_phone, expected_tenant_id=tenant_id)
    if resolved is None:
        return False
    if not tenant_id:
        return True
    clean_target = tenant_id.strip()
    if resolved == clean_target:
        return True
    if resolved == "default" and clean_target in ("default", "salon", "default_salon"):
        return True
    return False


# Alias for peer imports
is_tenant_owner_phone = is_owner_phone_for_tenant


def classify_whatsapp_sender(
    from_phone: Optional[str],
    tenant_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Classify an inbound sender strictly into `owner` (-> Jarvis) vs `customer` (-> CRM/customer agent)."""
    resolved_tenant = resolve_owner_phone_tenant(from_phone, expected_tenant_id=tenant_id)
    if resolved_tenant is not None and (
        not tenant_id
        or resolved_tenant == tenant_id.strip()
        or (resolved_tenant == "default" and tenant_id.strip() in ("default", "salon", "default_salon"))
    ):
        return {
            "is_owner": True,
            "sender_role": "owner",
            "tenant_id": resolved_tenant,
            "route_to": "personal_agent",
        }
    return {
        "is_owner": False,
        "sender_role": "customer",
        "tenant_id": normalize_tenant_id(tenant_id),
        "route_to": "customer_agent_and_crm",
    }


def _extract_outbound_command(text: str) -> Optional[Tuple[str, str]]:
    """
    Parse owner outbound messaging commands such as:
    - 'Send message to +16175551234: Hi Sarah, your table is ready!'
    - 'Text +16175551234 Your appointment is confirmed for 3pm'
    - 'WhatsApp customer +1 (617) 555-1234 that we have an earlier slot today'
    """
    patterns = (
        re.compile(
            r"^(?:please\s+)?(?:send(?:\s+a)?\s+(?:whatsapp|sms|text|message)|message|text|whatsapp|notify)(?:\s+customer)?(?:\s+to)?\s+(\+?\d[\d\s\-()]{8,18}\d)\s*(?::|-|that|\s)\s*(.+)$",
            re.IGNORECASE | re.DOTALL,
        ),
    )
    cleaned = (text or "").strip()
    for pat in patterns:
        m = pat.match(cleaned)
        if m:
            raw_dest = m.group(1).strip()
            body = m.group(2).strip().strip("\"'")
            norm_dest = normalize_phone_key(raw_dest)
            if norm_dest and body:
                return norm_dest, body
    return None


def handle_owner_jarvis_message(
    tenant_id: str,
    from_phone: str = "",
    text: str = "",
) -> Dict[str, Any]:
    """
    Execute a Jarvis Personal Agent query or action for a business owner using
    tenant-scoped OmniVoice MCP tools and real-time shared memory.
    """
    effective_tenant = "salon" if tenant_id in ("default", "default_salon", "") else normalize_tenant_id(tenant_id)
    clean_text = (text or "").strip()
    if not clean_text:
        overview = get_workspace_overview(effective_tenant)
        reply = (
            f"Jarvis ready for {overview['business_name']}. "
            f"Ask me about today's sales, bookings, revenue, call logs, CRM insights, or tell me to message a customer."
        )
        return {
            "status": "success",
            "handled": True,
            "is_owner": True,
            "tenant_id": tenant_id or effective_tenant,
            "effective_tenant_id": effective_tenant,
            "intent": "greeting",
            "reply": reply,
            "response_text": reply,
            "message": reply,
            "outbound_sent": None,
            "data": overview,
        }

    lowered = clean_text.lower()

    # 1. Outbound customer messaging via the owner's purchased workspace number
    outbound_cmd = _extract_outbound_command(clean_text)
    if outbound_cmd:
        dest_phone, msg_body = outbound_cmd
        sent = send_customer_message(
            tenant_id=effective_tenant,
            to_phone=dest_phone,
            message=msg_body,
            channel="whatsapp",
        )
        reply = (
            f"Dispatched WhatsApp update to {sent['to_phone']} from your workspace number "
            f"{sent['from_number']}: \"{msg_body}\""
        )
        return scrub_white_label(
            {
                "status": "success",
                "handled": True,
                "is_owner": True,
                "tenant_id": tenant_id or effective_tenant,
                "effective_tenant_id": effective_tenant,
                "intent": "send_customer_message",
                "reply": reply,
                "response_text": reply,
                "message": reply,
                "outbound_sent": sent,
                "data": sent,
            }
        )

    # 2. Persistent Shared Memory write / teach skill command
    teach_match = re.match(
        r"^(?:remember(?:\s+that)?|save\s+(?:memory|note|policy|skill)\s*:?|train\s+agents\s*:?)\s+(.+)$",
        clean_text,
        re.IGNORECASE,
    )
    if teach_match:
        fact = teach_match.group(1).strip()
        saved = mcp_write_shared_memory(
            tenant_id=effective_tenant,
            content=fact,
            scope="business_policy",
            agent_name="jarvis_personal_agent",
        )
        reply = f"Saved to shared workspace memory across Voice Agents, Claude, Codex, and Antigravity: \"{fact}\""
        return scrub_white_label(
            {
                "status": "success",
                "handled": True,
                "is_owner": True,
                "tenant_id": tenant_id or effective_tenant,
                "effective_tenant_id": effective_tenant,
                "intent": "write_shared_memory",
                "reply": reply,
                "response_text": reply,
                "message": reply,
                "outbound_sent": None,
                "data": saved,
            }
        )

    # 3. Sales, Bookings & Revenue Queries (e.g. "How many sales happened today?")
    if any(
        kw in lowered
        for kw in (
            "sale",
            "booking",
            "appointment",
            "revenue",
            "profit",
            "earn",
            "made today",
            "happened today",
            "financial",
            "money",
            "income",
        )
    ):
        period = "today"
        if "month" in lowered or "30d" in lowered:
            period = "30d"
        elif "week" in lowered or "7d" in lowered:
            period = "7d"

        sales = get_bookings_and_sales(effective_tenant, period=period)
        financials = get_enterprise_financials(effective_tenant)
        period_label = "today" if period == "today" else f"over the last {period}"
        reply = (
            f"Sales & Bookings ({period_label}): {sales['sales_count']} total sales "
            f"({sales['confirmed_bookings_count']} confirmed bookings, {sales['paid_payments_count']} paid checkouts) "
            f"totaling ${sales['total_sales_usd']:,.2f}. "
            f"Workspace net profit: ${financials['net_profit_usd']:,.2f} "
            f"(collection rate: {financials['collection_rate_pct']}%)."
        )
        return scrub_white_label(
            {
                "status": "success",
                "handled": True,
                "is_owner": True,
                "tenant_id": tenant_id or effective_tenant,
                "effective_tenant_id": effective_tenant,
                "intent": "sales_and_bookings",
                "reply": reply,
                "response_text": reply,
                "message": reply,
                "outbound_sent": None,
                "data": {"sales": sales, "financials": financials},
            }
        )

    # 4. Call Logs & Voice Receptionist Activity
    if any(kw in lowered for kw in ("call log", "calls", "recording", "missed call", "voice")):
        calls_data = list_call_logs(effective_tenant, limit=5)
        recent = calls_data.get("call_logs", [])
        if recent:
            top = recent[0]
            reply = (
                f"You have {calls_data['count']} recent voice calls logged. "
                f"Latest call from {top['caller_phone']} ({top['outcome']}, {top['sentiment']}): "
                f"{top['summary'] or 'Completed cleanly'}."
            )
        else:
            reply = "No voice calls logged yet for this period. Your AI Voice Agents are online and ready."
        return scrub_white_label(
            {
                "status": "success",
                "handled": True,
                "is_owner": True,
                "tenant_id": tenant_id or effective_tenant,
                "effective_tenant_id": effective_tenant,
                "intent": "call_logs",
                "reply": reply,
                "response_text": reply,
                "message": reply,
                "outbound_sent": None,
                "data": calls_data,
            }
        )

    # 5. CRM Customers & Leads
    if any(kw in lowered for kw in ("crm", "customer", "client", "lead", "vip")):
        crm_data = search_crm_customers(effective_tenant, limit=5)
        custs = crm_data.get("customers", [])
        names = ", ".join(c["name"] for c in custs[:3] if c.get("name")) or "none yet"
        reply = f"CRM Summary: {crm_data['count']} active customer profiles tracked (recent: {names})."
        return scrub_white_label(
            {
                "status": "success",
                "handled": True,
                "is_owner": True,
                "tenant_id": tenant_id or effective_tenant,
                "effective_tenant_id": effective_tenant,
                "intent": "crm_lookup",
                "reply": reply,
                "response_text": reply,
                "message": reply,
                "outbound_sent": None,
                "data": crm_data,
            }
        )

    # 6. General Agent Brain & Workspace Briefing
    overview = get_workspace_overview(effective_tenant)
    sales_today = get_bookings_and_sales(effective_tenant, period="today")
    brain_res = mcp_query_agent_brain(effective_tenant, query=clean_text, limit=3)
    purchased_num = get_tenant_purchased_number(effective_tenant)
    mem_hint = ""
    if brain_res.get("memories"):
        mem_hint = f" Relevant Brain note: {brain_res['memories'][0]['content'][:180]}"

    reply = (
        f"{overview['business_name']} Briefing (Workspace line: {purchased_num}): "
        f"{sales_today['sales_count']} sales today (${sales_today['total_sales_usd']:,.2f}), "
        f"{overview['counts']['customers']} customers, and "
        f"{overview['counts']['shared_memories']} shared memory entries active.{mem_hint}"
    )
    return scrub_white_label(
        {
            "status": "success",
            "handled": True,
            "is_owner": True,
            "tenant_id": tenant_id or effective_tenant,
            "effective_tenant_id": effective_tenant,
            "intent": "workspace_overview",
            "reply": reply,
            "response_text": reply,
            "message": reply,
            "outbound_sent": None,
            "data": {
                "overview": overview,
                "today_sales": sales_today,
                "brain": brain_res,
            },
        }
    )


def notify_owner_whatsapp_ops(
    tenant_id: str,
    *,
    event_type: str,
    summary: str,
    dry_run: Optional[bool] = None,
) -> Dict[str, Any]:
    """
    Proactively dispatch a business-operations alert to the owner's verified WhatsApp number(s)
    in `tenant_owner_phones` and persist the event in tenant shared memory.
    Never triggers live PSTN/WhatsApp network delivery during pytest or offline mode.
    """
    clean_tenant = normalize_tenant_id(tenant_id)
    clean_event = (event_type or "ops_update").strip()
    clean_summary = str(scrub_white_label(summary or "")).strip()
    if not clean_summary:
        return {"status": "ignored", "sent": 0, "tenant_id": clean_tenant}

    init_db()
    with DBConnectionContext() as db:
        try:
            rows = db.execute(
                """
                SELECT owner_phone_e164, owner_name
                FROM tenant_owner_phones
                WHERE tenant_id = ? AND active = 1
                ORDER BY created_at DESC
                """,
                (clean_tenant,),
            ).fetchall()
        except Exception:
            rows = []

    recipients = [str(dict(r).get("owner_phone_e164") or "").strip() for r in rows if dict(r).get("owner_phone_e164")]
    is_offline = (
        dry_run is True
        or os.getenv("OFFLINE_AI_ONLY", "").strip().lower() in ("1", "true", "yes")
        or bool(os.getenv("PYTEST_CURRENT_TEST"))
    )

    try:
        mcp_write_shared_memory(
            tenant_id=clean_tenant,
            content=f"[WhatsApp Ops Alert: {clean_event}] {clean_summary}",
            scope="owner_ops_alert",
            entity_key=recipients[0] if recipients else clean_event,
            agent_name="jarvis_personal_agent",
        )
    except Exception as exc:
        logger.debug("Ops alert shared memory write skipped: %s", exc)

    dispatched = []
    for to_phone in recipients:
        if is_offline:
            dispatched.append({"to_phone": to_phone, "mode": "dry_run", "status": "queued"})
        else:
            res = send_customer_message(
                tenant_id=clean_tenant,
                to_phone=to_phone,
                message=f"[OmniVoice Ops • {clean_event}] {clean_summary}",
                channel="whatsapp",
                customer_name="Business Owner",
            )
            dispatched.append({"to_phone": to_phone, "mode": res.get("delivery_mode", "live"), "status": "sent"})

    return scrub_white_label(
        {
            "status": "success",
            "tenant_id": clean_tenant,
            "event_type": clean_event,
            "summary": clean_summary,
            "recipients_count": len(recipients),
            "dispatched": dispatched,
        }
    )


def route_inbound_whatsapp_message(
    from_phone: str,
    text: str,
    fallback_tenant_id: str = "salon",
) -> Optional[Dict[str, Any]]:
    """
    Convenience entry point for `messaging.py`:
    - If `from_phone` is a verified owner personal phone in `tenant_owner_phones` (or `SALON_OWNER_PHONE`),
      routes exclusively to Jarvis Personal Agent for that owner's tenant.
    - If `from_phone` is a customer phone number, returns `None` so customer messages NEVER
      trigger owner operations and flow strictly to customer-facing agents & CRM inbox.
    """
    owner_tenant = resolve_owner_phone_tenant(from_phone)
    if owner_tenant is None:
        return None
    target_tenant = fallback_tenant_id if owner_tenant == "default" else owner_tenant
    return handle_owner_jarvis_message(
        tenant_id=target_tenant,
        from_phone=from_phone,
        text=text,
    )
