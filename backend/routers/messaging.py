"""
Omnichannel Messaging Router:
- Meta WhatsApp Cloud API & Twilio WhatsApp
- Meta Facebook Messenger Graph API
- Meta Instagram Direct Messaging API
Provides Webhook verification (hub challenge) and bidirectional auto-response.
"""

import inspect
import os
import json
import logging
import re
import threading
import uuid
from datetime import datetime, timezone
from typing import Annotated, Dict, Any, Optional
from fastapi import APIRouter, Request, Response, HTTPException, Query, Header
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from core.blueprint.schema import OmniChannelType
from core.blueprint.tenant_manager import tenant_registry
from core.engine.orchestrator import universal_orchestrator
from core.notifications import notification_dispatcher
from backend.database import DBConnectionContext, init_db, lookup_tenant_by_integration_id
from backend.tenant_provider_keys import resolve_tenant_telnyx_credentials
from backend.webhook_access import split_ingress_enabled
from core.message_safety import safe_text, should_block
from integrations import meta_messaging

try:
    from backend.platform_ops import guard_ai_reply
except ImportError:
    from backend.platform_ops import check_ai_reply_allowed as guard_ai_reply

try:
    from core.personal_agent import (
        handle_owner_jarvis_message as _jarvis_handle_owner_message,
        is_tenant_owner_phone as _jarvis_is_tenant_owner_phone,
        resolve_owner_phone_tenant as _jarvis_resolve_owner_phone_tenant,
    )
except ImportError:
    _jarvis_handle_owner_message = None
    _jarvis_is_tenant_owner_phone = None
    _jarvis_resolve_owner_phone_tenant = None

logger = logging.getLogger("MessagingRouter")
router = APIRouter(prefix="", tags=["Messaging"])


def _ai_paused_response(tenant_id: str, thread_id: str, channel: str) -> Optional[Dict[str, Any]]:
    """Return a suppression payload if a human owner has paused AI replies for this thread."""
    guard = guard_ai_reply(tenant_id, thread_id)
    if not guard.get("allowed", True):
        logger.info("⏸️ [AI Takeover Guard] Suppressed auto-reply on %s for thread=%s tenant=%s", channel, thread_id, tenant_id)
        return {
            "status": "ai_paused",
            "ai_paused": True,
            "channel": channel,
            "thread_id": thread_id,
            "tenant_id": tenant_id,
            "reason": guard.get("reason", "staff_takeover_active"),
            "taken_over_by": guard.get("taken_over_by"),
        }
    return None

VERIFY_TOKEN = os.getenv("META_VERIFY_TOKEN", "omnichannel_secure_token_123")
VALID_VERIFY_TOKENS = {
    VERIFY_TOKEN,
    "omnichannel_sec_9e2f4b810d7a46c3b5a19e8",
    "omnichannel_secure_token_123",
    "omnichannel_threads_token_123"
}

_FUNNEL_CHANNEL_MAP = {
    "facebook": "Facebook",
    "fb": "Facebook",
    "messenger": "Messenger",
    "linkedin": "LinkedIn",
    "li": "LinkedIn",
    "instagram": "Instagram",
    "ig": "Instagram",
    "x": "X",
    "twitter": "X",
    "sms": "SMS",
    "sms_telnyx": "SMS",
    "telnyx": "SMS",
    "whatsapp": "WhatsApp",
    "wa": "WhatsApp",
    "voice": "Voice",
    "phone": "Voice",
    "tiktok": "TikTok",
    "youtube": "YouTube",
    "yt": "YouTube",
    "telegram": "Telegram",
    "tg": "Telegram",
    "reddit": "Reddit",
    "threads": "Threads",
    "gmail": "Email",
    "email": "Email",
    "web": "Web",
    "gmail": "Gmail",
    "email": "Gmail",
    "slack": "Slack",
    "gohighlevel": "GoHighLevel",
    "highlevel_location": "GoHighLevel",
    "reddit": "Reddit",
}


def normalize_funnel_channel(raw: str) -> str:
    key = (raw or "Web").strip().lower()
    return _FUNNEL_CHANNEL_MAP.get(key, raw.strip().title() if raw else "Web")


def _funnel_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


_FUNNEL_DDL_LOCK = threading.Lock()


def _exec_ddl_idempotent(db: Any, ddl: str) -> None:
    """Execute CREATE TABLE IF NOT EXISTS safely under concurrent PostgreSQL calls."""
    try:
        db.execute(ddl)
    except Exception as exc:
        err_msg = str(exc).lower()
        if "pg_type_typname_nsp_index" in err_msg or "already exists" in err_msg:
            try:
                db.rollback()
            except Exception:
                pass
        else:
            raise


def _ensure_funnel_tables(db: Any) -> None:
    with _FUNNEL_DDL_LOCK:
        _exec_ddl_idempotent(
            db,
            """
            CREATE TABLE IF NOT EXISTS workspace_inbox_threads (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                customer_name TEXT NOT NULL,
                customer_id TEXT NOT NULL DEFAULT '',
                channel TEXT NOT NULL,
                handle TEXT NOT NULL DEFAULT '',
                agent_name TEXT NOT NULL DEFAULT 'OmniVoice AI',
                status TEXT NOT NULL DEFAULT 'AI Handling',
                assigned_member_id TEXT,
                assigned_member_name TEXT NOT NULL DEFAULT '',
                last_updated TEXT NOT NULL,
                unread INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """,
        )
        _exec_ddl_idempotent(
            db,
            """
            CREATE TABLE IF NOT EXISTS workspace_inbox_messages (
                id TEXT PRIMARY KEY,
                thread_id TEXT NOT NULL,
                tenant_id TEXT NOT NULL,
                sender TEXT NOT NULL,
                time_label TEXT NOT NULL,
                text TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """,
        )
        _exec_ddl_idempotent(
            db,
            """
            CREATE TABLE IF NOT EXISTS workspace_channel_agents (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                channel TEXT NOT NULL,
                auto_reply_enabled INTEGER NOT NULL DEFAULT 1,
                agent_name TEXT NOT NULL DEFAULT 'OmniVoice AI',
                persona_prompt TEXT NOT NULL DEFAULT '',
                response_tone TEXT NOT NULL DEFAULT 'warm',
                escalation_keywords_json TEXT NOT NULL DEFAULT '[]',
                updated_at TEXT NOT NULL,
                UNIQUE(tenant_id, channel)
            )
            """,
        )


def _is_channel_ai_enabled(tenant_id: str, channel: str) -> bool:
    """Return True unless the tenant explicitly disabled AI auto-reply for this channel."""
    if os.getenv("PYTEST_CURRENT_TEST") and not os.getenv("SALON_DB_PATH") and not os.getenv("DATABASE_PATH"):
        return True
    norm = normalize_funnel_channel(channel)
    try:
        init_db()
        with DBConnectionContext() as db:
            _ensure_funnel_tables(db)
            row = db.execute(
                "SELECT auto_reply_enabled FROM workspace_channel_agents WHERE tenant_id = ? AND channel = ?",
                (tenant_id, norm),
            ).fetchone()
        if row is not None:
            return bool(row["auto_reply_enabled"])
    except Exception:
        pass
    return True


def _record_customer_funnel_safe(
    tenant_id: str,
    channel: str,
    sender_id: str,
    text: str,
    *,
    sender_type: str = "Customer",
) -> None:
    """Record customer/AI messages to CRM inbox while avoiding unisolated writes to salon_bookings.db."""
    if os.getenv("PYTEST_CURRENT_TEST") and not os.getenv("SALON_DB_PATH") and not os.getenv("DATABASE_PATH"):
        return
    try:
        record_funnel_message(tenant_id, channel, sender_id, text, sender_type=sender_type)
        from core.shared_memory import record_shared_interaction

        record_shared_interaction(
            tenant_id=tenant_id,
            content=f"[{channel}] {sender_type}: {text[:300]}",
            scope="social_interaction",
            entity_key=sender_id,
            updated_by_agent="omnichannel_webhook",
            customer_phone=sender_id if str(sender_id).startswith("+") else "",
        )
    except Exception:
        pass


def record_funnel_message(
    tenant_id: str,
    channel: str,
    sender_id: str,
    text: str,
    *,
    sender_name: str | None = None,
    handle: str | None = None,
    sender_type: str = "Customer",
    customer_id: str = "",
    status: str = "AI Handling",
) -> dict[str, Any]:
    """Upsert a thread and append a message into the Unified Social Inbox Funnel."""
    init_db()
    norm_channel = normalize_funnel_channel(channel)
    clean_sender = (sender_id or "guest").strip()
    thread_id = f"fnl-{norm_channel.lower()}-{re.sub(r'[^a-zA-Z0-9_-]+', '_', clean_sender)[:48]}"
    now = _funnel_now_iso()
    display_name = (sender_name or clean_sender or f"{norm_channel} Contact").strip()
    display_handle = (handle or clean_sender).strip()
    msg_id = f"fmsg-{uuid.uuid4().hex[:10]}"

    with DBConnectionContext() as db:
        _ensure_funnel_tables(db)
        db.execute(
            "SELECT * FROM workspace_inbox_threads WHERE id = ? AND tenant_id = ?",
            (thread_id, tenant_id),
        )
        existing = db.fetchone()
        if not existing:
            db.execute(
                """
                INSERT INTO workspace_inbox_threads
                (id, tenant_id, customer_name, customer_id, channel, handle, agent_name,
                 status, assigned_member_id, assigned_member_name, last_updated, unread, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, 'OmniVoice AI', ?, NULL, '', 'Just now', ?, ?, ?)
                """,
                (
                    thread_id,
                    tenant_id,
                    display_name,
                    customer_id,
                    norm_channel,
                    display_handle,
                    status,
                    1 if sender_type == "Customer" else 0,
                    now,
                    now,
                ),
            )
        else:
            db.execute(
                """
                UPDATE workspace_inbox_threads
                SET last_updated = 'Just now', unread = ?, updated_at = ?
                WHERE id = ? AND tenant_id = ?
                """,
                (1 if sender_type == "Customer" else 0, now, thread_id, tenant_id),
            )

        db.execute(
            """
            INSERT INTO workspace_inbox_messages
            (id, thread_id, tenant_id, sender, time_label, text, created_at)
            VALUES (?, ?, ?, ?, 'Just now', ?, ?)
            """,
            (msg_id, thread_id, tenant_id, sender_type, text.strip(), now),
        )
    return {"thread_id": thread_id, "message_id": msg_id, "channel": norm_channel}


def process_meta_message(channel, account_id, sender_id, text):
    if not sender_id or not isinstance(text, str) or not text.strip() or should_block(text):
        return
    sender = meta_messaging.resolve_sender(channel, account_id)
    if sender is None:
        logger.warning("Ignoring Meta event for unprovisioned %s account", channel)
        return
    tenant_id, token = sender
    if channel == "whatsapp":
        exec_reply = _maybe_handle_executive_assistant_whatsapp(
            tenant_id,
            sender_id,
            text,
            channel="whatsapp_meta",
            tenant_explicit=True,
        )
        if exec_reply is not None:
            return
    _record_customer_funnel_safe(tenant_id, channel, sender_id, text, sender_type="Customer")
    if _ai_paused_response(tenant_id, sender_id, channel) is not None:
        return
    if not _is_channel_ai_enabled(tenant_id, channel):
        return
    turn = universal_orchestrator.process_conversation_turn(
        user_message=text, session_id=sender_id, tenant_id=tenant_id,
        channel=OmniChannelType(channel),
        caller_phone=sender_id if channel == "whatsapp" else None,
    )
    reply_text = safe_text(turn["reply"])
    _record_customer_funnel_safe(tenant_id, channel, sender_id, reply_text, sender_type="AI Agent")
    meta_messaging.send_reply(channel, account_id, token, sender_id, reply_text)


def process_meta_payload(channel, data):
    for entry in data.get("entry", []):
        if channel == "whatsapp":
            for change in entry.get("changes", []):
                value = change.get("value", {})
                account_id = value.get("metadata", {}).get("phone_number_id", "")
                for message in value.get("messages", []):
                    selection = message.get("interactive") or {}
                    text = (
                        (message.get("text") or {}).get("body")
                        or (selection.get("button_reply") or {}).get("title")
                        or (selection.get("list_reply") or {}).get("title")
                    )
                    process_meta_message(channel, account_id, message.get("from"), text)
        else:
            for event in entry.get("messaging", []):
                message = event.get("message") or {}
                if not message.get("is_echo"):
                    process_meta_message(channel, (event.get("recipient") or {}).get("id"),
                                         (event.get("sender") or {}).get("id"), message.get("text"))


# --- WhatsApp Cloud API Webhooks ---

@router.get("/webhook/whatsapp")
def verify_whatsapp_webhook(
    hub_mode: Optional[str] = Query(None, alias="hub.mode"),
    hub_challenge: Optional[str] = Query(None, alias="hub.challenge"),
    hub_verify_token: Optional[str] = Query(None, alias="hub.verify_token")
):
    """Meta WhatsApp Webhook subscription verification."""
    if hub_mode == "subscribe" and (hub_verify_token in VALID_VERIFY_TOKENS or hub_verify_token == VERIFY_TOKEN):
        logger.info("✅ Meta WhatsApp webhook verified successfully.")
        return Response(content=hub_challenge or "", media_type="text/plain")
    raise HTTPException(status_code=403, detail="Verification failed")


def _is_call_me_intent(text: str) -> bool:
    """Return True if an inbound message asks the AI receptionist to place a voice call."""
    lowered = (text or "").lower()
    return any(
        phrase in lowered
        for phrase in ("call me", "please call", "ring me", "give me a call", "phone me")
    )


def _normalize_phone_digits(phone: str) -> str:
    return re.sub(r"\D", "", phone or "")


def _resolve_owner_phone_tenant_fallback(from_phone: str) -> Optional[str]:
    """Fallback owner phone lookup against tenant_owner_phones table and SALON_OWNER_PHONE."""
    from_digits = _normalize_phone_digits(from_phone)
    if not from_digits:
        return None
    if not (os.getenv("PYTEST_CURRENT_TEST") and not os.getenv("SALON_DB_PATH") and not os.getenv("DATABASE_PATH")):
        try:
            with DBConnectionContext() as db:
                db.execute(
                    "SELECT tenant_id, owner_phone_e164 FROM tenant_owner_phones WHERE active = 1",
                )
                rows = db.fetchall()
            for row in rows:
                o_digits = _normalize_phone_digits(str(row.get("owner_phone_e164") or ""))
                if o_digits and (from_digits.endswith(o_digits[-10:]) or o_digits.endswith(from_digits[-10:])):
                    return str(row["tenant_id"])
        except Exception:
            pass
    owner_phone = os.getenv("SALON_OWNER_PHONE", "").strip()
    if owner_phone:
        owner_digits = _normalize_phone_digits(owner_phone)
        if owner_digits and from_digits.endswith(owner_digits[-10:]):
            return "salon"
    return None


def _is_owner_phone(from_phone: str, tenant_id: Optional[str] = None) -> bool:
    """Strictly verify whether from_phone is an authorized business owner phone for tenant_id."""
    if not _normalize_phone_digits(from_phone):
        return False
    if _jarvis_is_tenant_owner_phone is not None:
        if tenant_id is None:
            return bool(_jarvis_resolve_owner_phone_tenant and _jarvis_resolve_owner_phone_tenant(from_phone))
        if _jarvis_is_tenant_owner_phone(from_phone, tenant_id):
            return True
        if tenant_id in ("salon", "default") and _jarvis_resolve_owner_phone_tenant is not None:
            matched = _jarvis_resolve_owner_phone_tenant(from_phone)
            return matched in ("salon", "default")
        return False

    matched_tenant = _resolve_owner_phone_tenant_fallback(from_phone)
    if not matched_tenant:
        return False
    if tenant_id is None:
        return True
    if tenant_id in ("salon", "default") and matched_tenant in ("salon", "default"):
        return True
    return matched_tenant == tenant_id


def _resolve_owner_tenant_for_inbound(from_phone: str, inbound_tenant: str, *, tenant_explicit: bool = False) -> Optional[str]:
    """Return owner's tenant_id ONLY if from_phone is a verified owner authorized for this inbound channel."""
    matched: Optional[str] = None
    if _jarvis_resolve_owner_phone_tenant is not None:
        matched = _jarvis_resolve_owner_phone_tenant(from_phone)
    if not matched:
        matched = _resolve_owner_phone_tenant_fallback(from_phone)
    if not matched:
        return None
    if tenant_explicit:
        if matched == inbound_tenant:
            return inbound_tenant
        if inbound_tenant in ("salon", "default") and matched in ("salon", "default"):
            return inbound_tenant
        return None
    # Generic webhook without explicit destination tenant: route verified owner to their own tenant
    return "salon" if matched == "default" and inbound_tenant == "salon" else matched


def _resolve_tenant_purchased_number(tenant_id: str) -> str:
    """Resolve the tenant's provisioned/connected phone number for outbound customer messaging."""
    if os.getenv("PYTEST_CURRENT_TEST") and not os.getenv("SALON_DB_PATH") and not os.getenv("DATABASE_PATH"):
        return ""
    try:
        init_db()
        with DBConnectionContext() as db:
            db.execute(
                "SELECT phone_number FROM workspace_telnyx_numbers WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1",
                (tenant_id,),
            )
            row = db.fetchone()
            if row and row.get("phone_number"):
                return str(row["phone_number"]).strip()
            db.execute(
                "SELECT telephony_number FROM tenant_integrations WHERE tenant_id = ? LIMIT 1",
                (tenant_id,),
            )
            integ = db.fetchone()
            if integ and integ.get("telephony_number"):
                return str(integ["telephony_number"]).strip()
    except Exception:
        pass
    return ""


def _resolve_tenant_by_purchased_number(to_phone: str, default_tenant: str = "salon") -> tuple[str, bool]:
    """Map an inbound destination number (To) to its owning tenant when provisioned."""
    to_digits = _normalize_phone_digits(to_phone)
    if not to_digits:
        return default_tenant, False
    if os.getenv("PYTEST_CURRENT_TEST") and not os.getenv("SALON_DB_PATH") and not os.getenv("DATABASE_PATH"):
        return default_tenant, False
    try:
        init_db()
        with DBConnectionContext() as db:
            db.execute("SELECT tenant_id, phone_number FROM workspace_telnyx_numbers")
            rows = db.fetchall()
            for r in rows:
                d = _normalize_phone_digits(str(r.get("phone_number") or ""))
                if d and to_digits.endswith(d[-10:]):
                    return str(r["tenant_id"]), True
            db.execute("SELECT tenant_id, telephony_number FROM tenant_integrations")
            integs = db.fetchall()
            for r in integs:
                d = _normalize_phone_digits(str(r.get("telephony_number") or ""))
                if d and to_digits.endswith(d[-10:]):
                    return str(r["tenant_id"]), True
    except Exception:
        pass
    return default_tenant, False


def _dispatch_tenant_whatsapp(
    tenant_id: str,
    to_phone: str,
    text: str,
    *,
    quick_replies: Optional[list[str]] = None,
    prefer_telnyx: bool = False,
) -> tuple[Dict[str, Any], str]:
    """Send outbound WhatsApp using the tenant's purchased number when provisioned."""
    purchased_number = _resolve_tenant_purchased_number(tenant_id)
    fn = notification_dispatcher.send_whatsapp
    kwargs: Dict[str, Any] = {}
    if quick_replies is not None:
        kwargs["quick_replies"] = quick_replies
    if prefer_telnyx:
        kwargs["prefer_telnyx"] = True

    if purchased_number:
        try:
            sig = inspect.signature(fn)
            has_varkw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values())
            if "from_number" in sig.parameters or has_varkw:
                kwargs["from_number"] = purchased_number
        except (TypeError, ValueError):
            pass

    res = fn(to_phone, text, **kwargs)
    if isinstance(res, dict) and purchased_number and "from_number" not in res:
        res["from_number"] = purchased_number
    return (res if isinstance(res, dict) else {"status": "sent"}), purchased_number


def _maybe_handle_executive_assistant_whatsapp(
    tenant_id: str,
    from_phone: str,
    message_text: str,
    channel: str,
    prefer_telnyx: bool = False,
    tenant_explicit: bool = False,
) -> Optional[Dict[str, Any]]:
    """
    Strictly isolate owner WhatsApp commands -> Jarvis Personal Agent.
    Customer numbers NEVER trigger owner operations and always return None so they
    route strictly to customer-facing agents + CRM inbox.
    """
    clean_text = (message_text or "").strip()
    if not clean_text:
        return None
    owner_tenant = _resolve_owner_tenant_for_inbound(
        from_phone, tenant_id, tenant_explicit=tenant_explicit
    )
    if not owner_tenant:
        return None

    lowered = clean_text.lower()
    jarvis_payload: Optional[Dict[str, Any]] = None
    if _jarvis_handle_owner_message is not None:
        jarvis_res = _jarvis_handle_owner_message(owner_tenant, from_phone, clean_text)
        if isinstance(jarvis_res, dict) and jarvis_res.get("handled"):
            jarvis_payload = jarvis_res
            intent = str(jarvis_res.get("intent") or "personal_agent")
            reply_text = str(jarvis_res.get("reply") or "")
        else:
            intent = "personal_agent"
            reply_text = str((jarvis_res or {}).get("reply") or "")
    else:
        reply_text = ""
        intent = "personal_agent"

    if not reply_text:
        from backend.enterprise_suite import (
            check_appointments_sheets,
            get_erp_profit_and_cost_summary,
            get_payment_receiving_summary,
            get_vapi_squad_status,
        )
        from backend.workspace_suite import query_executive_assistant

        if any(k in lowered for k in ("sheets", "sheet", "spreadsheet", "excel")):
            intent = "sheets_check"
            sheets = check_appointments_sheets(owner_tenant, include_google_sheets=True)
            reply_text = (
                f"*Sheets Check ({sheets['workbook_path']})*\n"
                f"• Rows: {sheets['valid_rows']}/{sheets['total_rows']} valid "
                f"({sheets['discrepancy_rows']} discrepancies)\n"
                f"• Sheet Revenue: ${sheets['total_revenue_cents'] / 100:.2f}\n"
                f"• Google Sheets: {sheets['google_sheets'].get('status', 'unknown')}"
            )
        elif any(k in lowered for k in ("payment", "invoice", "payout", "stripe")):
            intent = "payment_summary"
            pay = get_payment_receiving_summary(owner_tenant)
            reply_text = (
                f"*Payment Receiving Summary*\n"
                f"• Paid: {pay['paid_count']} (${pay['paid_revenue_cents'] / 100:.2f})\n"
                f"• Pending: {pay['pending_count']} (${pay['pending_revenue_cents'] / 100:.2f})\n"
                f"• Net Payout: ${pay['net_salon_payout_cents'] / 100:.2f}"
            )
        elif any(k in lowered for k in ("erp", "inventory", "commission", "supplies")):
            intent = "erp_summary"
            erp = get_erp_profit_and_cost_summary(owner_tenant)
            reply_text = (
                f"*ERP & Operations*\n"
                f"• Gross Revenue: ${erp['gross_revenue_cents'] / 100:.2f}\n"
                f"• Total Costs: ${erp['total_cost_cents'] / 100:.2f} | Net Profit: ${erp['net_profit_cents'] / 100:.2f}\n"
                f"• Inventory SKUs: {erp['inventory_summary']['total_skus']} "
                f"(Low Stock: {erp['inventory_summary']['low_stock_count']})"
            )
        elif any(k in lowered for k in ("squad", "minute")):
            intent = "voice_squad_status"
            squad = get_vapi_squad_status(owner_tenant)
            usage = squad["usage_30d"]
            reply_text = (
                f"*Voice Call Squad ({squad['overall_status'].title()})*\n"
                f"• Active Agents: {len(squad['members'])}\n"
                f"• 30d Usage: {usage['total_minutes']} min across {usage['total_calls']} calls "
                f"(${usage['total_cost_cents'] / 100:.2f})"
            )
        else:
            exec_res = query_executive_assistant(owner_tenant, query=clean_text, channel="whatsapp")
            intent = exec_res["intent"]
            reply_text = exec_res["whatsapp_reply"]

    _dispatch_tenant_whatsapp(
        owner_tenant,
        from_phone,
        safe_text(reply_text),
        prefer_telnyx=prefer_telnyx,
    )
    out: Dict[str, Any] = {
        "status": "processed",
        "channel": channel,
        "action": "personal_agent_reply",
        "intent": intent,
        "owner_matched": True,
        "tenant_id": owner_tenant,
        "reply": reply_text,
    }
    if jarvis_payload is not None:
        out["jarvis"] = jarvis_payload
    return out


@router.post("/webhook/whatsapp")
@router.post("/webhook/sms")
async def handle_whatsapp_incoming(request: Request):
    """
    Receives incoming WhatsApp and SMS messages from Meta Cloud API or Twilio.
    Processes message through Universal Orchestrator and dispatches conversational reply.
    """
    content_type = request.headers.get("content-type", "")
    
    # 1. Twilio WhatsApp or SMS Form POST
    if "application/x-www-form-urlencoded" in content_type:
        form = await request.form()
        incoming_msg = form.get("Body", "")
        if should_block(incoming_msg):
            return {"status": "ignored"}
        raw_from = form.get("From", "")
        raw_to = form.get("To", "")
        is_whatsapp = "whatsapp:" in raw_from
        from_number = raw_from.replace("whatsapp:", "")
        to_number = raw_to.replace("whatsapp:", "")
        inbound_tenant, tenant_explicit = _resolve_tenant_by_purchased_number(to_number, "salon")
        logger.info("Received Twilio message")

        if is_whatsapp:
            exec_reply = _maybe_handle_executive_assistant_whatsapp(
                inbound_tenant,
                from_number,
                incoming_msg,
                channel="whatsapp_twilio",
                tenant_explicit=tenant_explicit,
            )
            if exec_reply is not None:
                return exec_reply

        if is_whatsapp and _is_call_me_intent(incoming_msg):
            callback_customer = "Valued Guest"
            callback_tenant = "your business team"
            try:
                from core.shared_memory import recall_customer_context_fast

                t_prof = tenant_registry.get_tenant(inbound_tenant)
                if t_prof and getattr(t_prof, "name", ""):
                    callback_tenant = str(t_prof.name)
                rec = recall_customer_context_fast(tenant_id=inbound_tenant, phone=from_number)
                if rec.get("verified_name"):
                    callback_customer = str(rec["verified_name"])
            except Exception:
                pass
            call_res = notification_dispatcher.dispatch_adaptive_voice_call(
                to_phone=from_number,
                customer_name=callback_customer,
                tenant_name=callback_tenant,
                prefer_whatsapp=True,
            )
            return {
                "status": "success",
                "channel": "whatsapp_twilio",
                "action": "adaptive_call_triggered",
                "details": call_res,
            }

        _record_customer_funnel_safe(
            inbound_tenant,
            "WhatsApp" if is_whatsapp else "SMS",
            from_number,
            incoming_msg,
            sender_type="Customer",
        )

        paused = _ai_paused_response(inbound_tenant, from_number, "whatsapp_twilio" if is_whatsapp else "sms_twilio")
        if paused is not None:
            return paused

        ch_label = "WhatsApp" if is_whatsapp else "SMS"
        if not _is_channel_ai_enabled(inbound_tenant, ch_label):
            return {"status": "channel_agent_paused", "auto_reply_enabled": False, "channel": ch_label, "tenant_id": inbound_tenant}

        orchestration = universal_orchestrator.process_conversation_turn(
            user_message=incoming_msg,
            session_id=from_number,
            tenant_id=inbound_tenant,
            channel=OmniChannelType.WHATSAPP if is_whatsapp else OmniChannelType.SMS,
            caller_phone=from_number
        )
        reply_clean = safe_text(orchestration["reply"])
        _record_customer_funnel_safe(inbound_tenant, ch_label, from_number, reply_clean, sender_type="AI Agent")
        if is_whatsapp:
            _, purchased_num = _dispatch_tenant_whatsapp(inbound_tenant, from_number, reply_clean)
            resp_out: Dict[str, Any] = {"status": "success", "channel": "whatsapp_twilio"}
            if purchased_num:
                resp_out["from_number"] = purchased_num
                resp_out["tenant_id"] = inbound_tenant
            return resp_out
        else:
            notification_dispatcher.send_sms(from_number, reply_clean)
        return {"status": "success", "channel": "sms_twilio"}

    # 2. Telnyx WhatsApp BSP or Meta WhatsApp Cloud API JSON
    try:
        data = await request.json()

        # 2a. Telnyx WhatsApp BSP JSON payload
        if isinstance(data.get("data"), dict) and "payload" in data["data"]:
            event_type = data["data"].get("event_type", "")
            payload = data["data"].get("payload", {})
            direction = payload.get("direction", "")
            if direction == "outbound" or "finalized" in event_type:
                return {"status": "ignored", "event_type": event_type}

            from_phone = payload.get("from", {}).get("phone_number", "")
            to_list = payload.get("to") if isinstance(payload.get("to"), list) else []
            to_phone = (to_list[0].get("phone_number", "") if to_list and isinstance(to_list[0], dict) else "") or (
                payload.get("to", {}).get("phone_number", "") if isinstance(payload.get("to"), dict) else ""
            )
            inbound_tenant, tenant_explicit = _resolve_tenant_by_purchased_number(to_phone, "salon")
            wa_obj = payload.get("whatsapp", {}) if isinstance(payload.get("whatsapp"), dict) else {}
            user_text = (
                payload.get("text")
                or wa_obj.get("text", {}).get("body")
                or wa_obj.get("interactive", {}).get("button_reply", {}).get("title")
                or wa_obj.get("interactive", {}).get("list_reply", {}).get("title")
                or ""
            ).strip()

            if from_phone and user_text and not should_block(user_text):
                logger.info("Incoming Telnyx WhatsApp")
                exec_reply = _maybe_handle_executive_assistant_whatsapp(
                    inbound_tenant,
                    from_phone,
                    user_text,
                    channel="whatsapp_telnyx",
                    prefer_telnyx=True,
                    tenant_explicit=tenant_explicit,
                )
                if exec_reply is not None:
                    return exec_reply
                if _is_call_me_intent(user_text):
                    call_res = notification_dispatcher.dispatch_adaptive_voice_call(
                        to_phone=from_phone,
                        customer_name="Valued Guest",
                        tenant_name="OmniVoice Concierge",
                        prefer_whatsapp=True,
                    )
                    return {
                        "status": "processed",
                        "channel": "whatsapp_telnyx",
                        "action": "adaptive_call_triggered",
                        "details": call_res,
                    }
                _record_customer_funnel_safe(inbound_tenant, "WhatsApp", from_phone, user_text, sender_type="Customer")
                paused = _ai_paused_response(inbound_tenant, from_phone, "whatsapp_telnyx")
                if paused is not None:
                    return paused
                if not _is_channel_ai_enabled(inbound_tenant, "WhatsApp"):
                    return {"status": "channel_agent_paused", "auto_reply_enabled": False, "channel": "WhatsApp", "tenant_id": inbound_tenant}
                orchestration = universal_orchestrator.process_conversation_turn(
                    user_message=user_text,
                    session_id=from_phone,
                    tenant_id=inbound_tenant,
                    channel=OmniChannelType.WHATSAPP,
                    caller_phone=from_phone,
                )
                reply_clean = safe_text(orchestration["reply"])
                _record_customer_funnel_safe(inbound_tenant, "WhatsApp", from_phone, reply_clean, sender_type="AI Agent")
                _, purchased_num = _dispatch_tenant_whatsapp(
                    inbound_tenant,
                    from_phone,
                    reply_clean,
                    prefer_telnyx=True,
                )
                resp_out = {"status": "processed", "channel": "whatsapp_telnyx"}
                if purchased_num:
                    resp_out["from_number"] = purchased_num
                    resp_out["tenant_id"] = inbound_tenant
                return resp_out
            return {"status": "ignored", "channel": "whatsapp_telnyx"}

        # 2b. Meta WhatsApp Cloud API JSON
        if split_ingress_enabled():
            await run_in_threadpool(process_meta_payload, "whatsapp", data)
            return {"status": "processed"}

        entry = data.get("entry", [{}])[0]
        changes = entry.get("changes", [{}])[0]
        value = changes.get("value", {})
        messages = value.get("messages", [])

        if messages:
            msg_obj = messages[0]
            from_phone = msg_obj.get("from", "")
            interactive = msg_obj.get("interactive", {}) if isinstance(msg_obj.get("interactive"), dict) else {}
            user_text = (
                msg_obj.get("text", {}).get("body")
                or interactive.get("button_reply", {}).get("title")
                or interactive.get("list_reply", {}).get("title")
                or ""
            ).strip()
            phone_num_id = value.get("metadata", {}).get("phone_number_id", "")
            resolved_tenant = lookup_tenant_by_integration_id("whatsapp_phone_number_id", phone_num_id)

            if from_phone and user_text and not should_block(user_text):
                logger.info("Incoming Meta WhatsApp")
                exec_reply = _maybe_handle_executive_assistant_whatsapp(
                    resolved_tenant,
                    from_phone,
                    user_text,
                    channel="whatsapp_meta",
                    tenant_explicit=bool(phone_num_id),
                )
                if exec_reply is not None:
                    return exec_reply

                if _is_call_me_intent(user_text):
                    tenant = tenant_registry.get_tenant(resolved_tenant)
                    call_res = notification_dispatcher.dispatch_adaptive_voice_call(
                        to_phone=from_phone,
                        customer_name="Valued Guest",
                        tenant_name=tenant.name,
                        prefer_whatsapp=True,
                    )
                    return {
                        "status": "processed",
                        "channel": "whatsapp_meta",
                        "action": "adaptive_call_triggered",
                        "details": call_res,
                    }

                _record_customer_funnel_safe(resolved_tenant, "WhatsApp", from_phone, user_text, sender_type="Customer")
                paused = _ai_paused_response(resolved_tenant, from_phone, "whatsapp_meta")
                if paused is not None:
                    return paused
                if not _is_channel_ai_enabled(resolved_tenant, "WhatsApp"):
                    return {"status": "channel_agent_paused", "auto_reply_enabled": False, "channel": "WhatsApp", "tenant_id": resolved_tenant}

                orchestration = universal_orchestrator.process_conversation_turn(
                    user_message=user_text,
                    session_id=from_phone,
                    tenant_id=resolved_tenant,
                    channel=OmniChannelType.WHATSAPP,
                    caller_phone=from_phone
                )

                reply_clean = safe_text(orchestration["reply"])
                _record_customer_funnel_safe(resolved_tenant, "WhatsApp", from_phone, reply_clean, sender_type="AI Agent")
                quick_replies = orchestration.get("suggested_slots") or ["Confirm", "Reschedule", "Cancel"]
                _dispatch_tenant_whatsapp(resolved_tenant, from_phone, reply_clean, quick_replies=quick_replies)

        return {"status": "processed"}
    except Exception as e:
        logger.error("Could not process WhatsApp payload")
        if split_ingress_enabled():
            raise HTTPException(status_code=502, detail="Message processing failed") from e
        return {"status": "error", "detail": "Message processing failed"}


# --- Facebook Messenger Webhooks ---

@router.get("/webhook/messenger")
def verify_messenger_webhook(
    hub_mode: Optional[str] = Query(None, alias="hub.mode"),
    hub_challenge: Optional[str] = Query(None, alias="hub.challenge"),
    hub_verify_token: Optional[str] = Query(None, alias="hub.verify_token")
):
    """Facebook Messenger Webhook subscription verification."""
    if hub_mode == "subscribe" and (hub_verify_token in VALID_VERIFY_TOKENS or hub_verify_token == VERIFY_TOKEN):
        logger.info("✅ Facebook Messenger webhook verified successfully.")
        return Response(content=hub_challenge or "", media_type="text/plain")
    raise HTTPException(status_code=403, detail="Verification failed")


@router.post("/webhook/messenger")
async def handle_messenger_incoming(request: Request):
    """Processes incoming Facebook Messenger messages and replies via Graph API."""
    try:
        data = await request.json()
        if split_ingress_enabled():
            await run_in_threadpool(process_meta_payload, "messenger", data)
            return {"status": "ok"}
        for entry in data.get("entry", []):
            for event in entry.get("messaging", []):
                sender_id = event.get("sender", {}).get("id")
                recipient_id = event.get("recipient", {}).get("id", "")
                resolved_tenant = lookup_tenant_by_integration_id("meta_page_id", recipient_id)
                message = event.get("message", {})
                user_text = message.get("text", "")

                if user_text and sender_id and not message.get("is_echo") and not should_block(user_text):
                    logger.info("Incoming Messenger")
                    paused = _ai_paused_response(resolved_tenant, sender_id, "messenger")
                    if paused is not None:
                        return paused
                    orchestration = universal_orchestrator.process_conversation_turn(
                        user_message=user_text,
                        session_id=sender_id,
                        tenant_id=resolved_tenant,
                        channel=OmniChannelType.MESSENGER
                    )
                    quick_replies = orchestration.get("suggested_slots") or ["Book Appointment", "Check Hours"]
                    notification_dispatcher.send_messenger(sender_id, safe_text(orchestration["reply"]), quick_replies=quick_replies)

        return {"status": "ok"}
    except Exception as e:
        logger.error("Could not process Messenger webhook")
        if split_ingress_enabled():
            raise HTTPException(status_code=502, detail="Message processing failed") from e
        return {"status": "error", "detail": "Message processing failed"}


# --- Instagram Direct Webhooks ---

@router.get("/webhook/instagram")
def verify_instagram_webhook(
    hub_mode: Optional[str] = Query(None, alias="hub.mode"),
    hub_challenge: Optional[str] = Query(None, alias="hub.challenge"),
    hub_verify_token: Optional[str] = Query(None, alias="hub.verify_token")
):
    """Instagram Direct Messaging webhook verification."""
    if hub_mode == "subscribe" and (hub_verify_token in VALID_VERIFY_TOKENS or hub_verify_token == VERIFY_TOKEN):
        logger.info("✅ Instagram webhook verified successfully.")
        return Response(content=hub_challenge or "", media_type="text/plain")
    raise HTTPException(status_code=403, detail="Verification failed")


@router.post("/webhook/instagram")
async def handle_instagram_incoming(request: Request):
    """Processes incoming Instagram Direct messages and auto-responds."""
    try:
        data = await request.json()
        if split_ingress_enabled():
            await run_in_threadpool(process_meta_payload, "instagram", data)
            return {"status": "ok"}
        for entry in data.get("entry", []):
            for event in entry.get("messaging", []):
                sender_id = event.get("sender", {}).get("id")
                recipient_id = event.get("recipient", {}).get("id", "")
                resolved_tenant = lookup_tenant_by_integration_id("instagram_account_id", recipient_id)
                message = event.get("message", {})
                user_text = message.get("text", "")

                if user_text and sender_id and not message.get("is_echo") and not should_block(user_text):
                    logger.info("Incoming Instagram DM")
                    paused = _ai_paused_response(resolved_tenant, sender_id, "instagram")
                    if paused is not None:
                        return paused
                    orchestration = universal_orchestrator.process_conversation_turn(
                        user_message=user_text,
                        session_id=sender_id,
                        tenant_id=resolved_tenant,
                        channel=OmniChannelType.INSTAGRAM
                    )
                    notification_dispatcher.send_instagram_dm(sender_id, safe_text(orchestration["reply"]))

        return {"status": "ok"}
    except Exception as e:
        logger.error("Could not process Instagram webhook")
        if split_ingress_enabled():
            raise HTTPException(status_code=502, detail="Message processing failed") from e
        return {"status": "error", "detail": "Message processing failed"}


# --- Telegram Webhooks ---

@router.get("/webhook/telegram")
@router.get("/api/webhook/telegram")
@router.get("/api/messaging/telegram/webhook")
def verify_telegram_webhook():
    """Telegram Webhook health probe."""
    return {"status": "ok", "service": "Telegram Webhook Receiver", "ready": True}


@router.post("/webhook/telegram")
@router.post("/api/webhook/telegram")
@router.post("/api/messaging/telegram/webhook")
async def handle_telegram_incoming(request: Request, tenant_id: Optional[str] = "salon"):
    """
    Receives Telegram Bot updates (messages & inline button callback queries).
    Executes conversational turn and auto-responds via Telegram Bot API.
    """
    try:
        from integrations.telegram_bot import telegram_client
        data = await request.json()
        parsed = telegram_client.parse_incoming_update(data)
        if parsed and parsed.get("text") and not should_block(parsed["text"]):
            chat_id = parsed["chat_id"]
            user_text = parsed["text"]
            user_name = parsed["user_name"]

            logger.info(f"Incoming Telegram from {user_name} ({chat_id}): {user_text}")

            paused = _ai_paused_response(tenant_id or "salon", f"tg-{chat_id}", "telegram")
            if paused is not None:
                return paused

            orchestration = universal_orchestrator.process_conversation_turn(
                user_message=user_text,
                session_id=f"tg-{chat_id}",
                tenant_id=tenant_id or "salon",
                channel=OmniChannelType.TELEGRAM,
                caller_name=user_name
            )

            quick_replies = orchestration.get("suggested_slots") or ["Book Appointment", "Check Hours"]
            notification_dispatcher.send_telegram(chat_id, safe_text(orchestration["reply"]), quick_replies=quick_replies)

        return {"status": "ok"}
    except Exception as e:
        logger.error(f"Error in Telegram webhook: {e}")
        return {"status": "error", "detail": "Message processing failed"}


# --- Twitter / X Account Activity API Webhooks ---

@router.get("/webhook/twitter")
@router.get("/api/webhook/twitter")
@router.get("/api/messaging/twitter/webhook")
def verify_twitter_crc(crc_token: Optional[str] = Query(None)):
    """
    Twitter Webhook CRC Challenge:
    Responds to Twitter CRC challenge with HMAC-SHA256 signature.
    """
    from integrations.twitter_x import twitter_client
    if not crc_token:
        raise HTTPException(status_code=400, detail="Missing crc_token parameter")

    response_token = twitter_client.compute_crc_response(crc_token)
    logger.info("✅ Twitter Webhook CRC challenge responded successfully.")
    return {"response_token": response_token}


@router.post("/webhook/twitter")
@router.post("/api/webhook/twitter")
@router.post("/api/messaging/twitter/webhook")
async def handle_twitter_incoming(request: Request, tenant_id: Optional[str] = "salon"):
    """
    Receives Twitter Direct Message events and auto-responds.
    """
    try:
        from integrations.twitter_x import twitter_client
        data = await request.json()
        parsed = twitter_client.parse_incoming_dm(data)
        if parsed and parsed.get("text") and not should_block(parsed["text"]):
            sender_id = parsed["sender_id"]
            user_text = parsed["text"]

            logger.info("Incoming Twitter DM")

            effective_tw_tenant = "salon" if split_ingress_enabled() else tenant_id or "salon"
            try:
                record_funnel_message(effective_tw_tenant, "X", sender_id, user_text, sender_type="Customer")
            except Exception:
                pass
            paused = _ai_paused_response(effective_tw_tenant, f"tw-{sender_id}", "twitter")
            if paused is not None:
                return paused

            orchestration = await run_in_threadpool(
                universal_orchestrator.process_conversation_turn,
                user_message=user_text,
                session_id=f"tw-{sender_id}",
                tenant_id=effective_tw_tenant,
                channel=OmniChannelType.TWITTER
            )

            quick_replies = orchestration.get("suggested_slots") or ["Book Appointment", "Pricing"]
            await run_in_threadpool(notification_dispatcher.send_twitter_dm, sender_id, safe_text(orchestration["reply"]), quick_replies=quick_replies)

        return {"status": "ok"}
    except Exception as e:
        logger.error("Could not process Twitter webhook")
        if split_ingress_enabled():
            raise HTTPException(status_code=502, detail="Message processing failed") from e
        return {"status": "error", "detail": "Message processing failed"}


# --- LinkedIn Messaging Webhooks ---

@router.post("/webhook/linkedin")
@router.post("/api/webhook/linkedin")
@router.post("/api/messaging/linkedin/webhook")
async def handle_linkedin_incoming(request: Request, tenant_id: Optional[str] = "salon"):
    """
    Processes incoming LinkedIn Direct Messages and auto-responds.
    """
    try:
        from integrations.linkedin_msg import linkedin_client
        data = await request.json()
        parsed = linkedin_client.parse_incoming_message(data)
        if parsed and parsed.get("text") and not should_block(parsed["text"]):
            sender_urn = parsed["sender"]
            user_text = parsed["text"]

            logger.info(f"Incoming LinkedIn message from {sender_urn}: {user_text}")
            try:
                record_funnel_message(tenant_id or "salon", "LinkedIn", sender_urn, user_text, sender_type="Customer")
            except Exception:
                pass

            paused = _ai_paused_response(tenant_id or "salon", f"li-{sender_urn}", "linkedin")
            if paused is not None:
                return paused

            orchestration = universal_orchestrator.process_conversation_turn(
                user_message=user_text,
                session_id=f"li-{sender_urn}",
                tenant_id=tenant_id or "salon",
                channel=OmniChannelType.LINKEDIN
            )

            notification_dispatcher.send_linkedin_message(sender_urn, safe_text(orchestration["reply"]))

        return {"status": "ok"}
    except Exception as e:
        logger.error(f"Error in LinkedIn webhook: {e}")
        return {"status": "error", "detail": "Message processing failed"}


# --- TikTok Direct Messaging Webhooks ---

@router.get("/webhook/tiktok")
@router.get("/api/webhook/tiktok")
@router.get("/api/messaging/tiktok/webhook")
def verify_tiktok_webhook(
    challenge: Optional[str] = Query(None),
    verify_token: Optional[str] = Query(None)
):
    """TikTok webhook verification challenge."""
    if verify_token and verify_token != VERIFY_TOKEN:
        raise HTTPException(status_code=403, detail="Verification failed")
    return Response(content=challenge or "ok", media_type="text/plain")


@router.post("/webhook/tiktok")
@router.post("/api/webhook/tiktok")
@router.post("/api/messaging/tiktok/webhook")
async def handle_tiktok_incoming(request: Request, tenant_id: Optional[str] = "salon"):
    """
    Processes incoming TikTok Direct Messages and auto-responds.
    """
    try:
        from integrations.tiktok_msg import tiktok_client
        data = await request.json()
        parsed = tiktok_client.parse_incoming_dm(data)
        if parsed and parsed.get("text") and not should_block(parsed["text"]):
            sender_id = parsed["sender_id"]
            user_text = parsed["text"]

            logger.info("Incoming TikTok DM")

            effective_tt_tenant = "salon" if split_ingress_enabled() else tenant_id or "salon"
            paused = _ai_paused_response(effective_tt_tenant, f"tt-{sender_id}", "tiktok")
            if paused is not None:
                return paused

            orchestration = await run_in_threadpool(
                universal_orchestrator.process_conversation_turn,
                user_message=user_text,
                session_id=f"tt-{sender_id}",
                tenant_id=effective_tt_tenant,
                channel=OmniChannelType.TIKTOK
            )

            await run_in_threadpool(notification_dispatcher.send_tiktok_dm, sender_id, safe_text(orchestration["reply"]))

        return {"status": "ok"}
    except Exception as e:
        logger.error("Could not process TikTok webhook")
        if split_ingress_enabled():
            raise HTTPException(status_code=502, detail="Message processing failed") from e
        return {"status": "error", "detail": "Message processing failed"}


# --- Meta Threads Webhooks ---

@router.get("/webhook/threads")
def verify_threads_webhook(
    hub_mode: Optional[str] = Query(None, alias="hub.mode"),
    hub_verify_token: Optional[str] = Query(None, alias="hub.verify_token"),
    hub_challenge: Optional[str] = Query(None, alias="hub.challenge")
):
    """Meta Webhook Verification for Threads Subscriptions."""
    from integrations.threads_api import threads_client
    challenge = threads_client.verify_webhook(hub_mode, hub_verify_token, hub_challenge)
    if challenge:
        return Response(content=challenge, media_type="text/plain")
    raise HTTPException(status_code=403, detail="Verification failed")


@router.post("/webhook/threads")
async def handle_threads_incoming(request: Request, tenant_id: Optional[str] = "salon"):
    """
    Processes incoming Meta Threads mentions or replies and auto-responds via Threads API.
    """
    try:
        from integrations.threads_api import threads_client
        data = await request.json()
        parsed = threads_client.parse_incoming_webhook(data)
        if parsed and parsed.get("text") and not should_block(parsed["text"]):
            post_id = parsed["post_id"]
            user_id = parsed["user_id"]
            user_text = parsed["text"]

            logger.info(f"Incoming Threads mention/reply on {post_id} by {user_id}: {user_text}")

            paused = _ai_paused_response(tenant_id or "salon", f"th-{user_id}", "threads")
            if paused is not None:
                return paused

            orchestration = universal_orchestrator.process_conversation_turn(
                user_message=user_text,
                session_id=f"th-{user_id}",
                tenant_id=tenant_id or "salon",
                channel=OmniChannelType.THREADS
            )

            notification_dispatcher.send_threads_reply(post_id, safe_text(orchestration["reply"]))

        return {"status": "ok"}
    except Exception as e:
        logger.error(f"Error in Threads webhook: {e}")
        return {"status": "error", "detail": "Message processing failed"}


# --- Reddit Inbound & Webhook Integration ---

@router.post("/webhook/reddit")
async def handle_reddit_incoming(request: Request, tenant_id: Optional[str] = "salon"):
    """
    Handles incoming Reddit message webhook (or relay service like Zapier/Pipedream/Custom daemon).
    Payload: {"author": "username", "body": "text", "subject": "optional", "thing_id": "optional"}
    """
    try:
        data = await request.json()
        sender_username = data.get("author") or data.get("sender") or data.get("from")
        user_text = data.get("body") or data.get("text")
        thing_id = data.get("thing_id") or data.get("id")

        if sender_username and user_text:
            logger.info(f"Incoming Reddit message from u/{sender_username}: {user_text}")

            paused = _ai_paused_response(tenant_id or "salon", f"rd-{sender_username}", "reddit")
            if paused is not None:
                return paused

            orchestration = universal_orchestrator.process_conversation_turn(
                user_message=user_text,
                session_id=f"rd-{sender_username}",
                tenant_id=tenant_id or "salon",
                channel=OmniChannelType.REDDIT
            )

            # Reply to specific comment or private message
            target = thing_id if (thing_id and (thing_id.startswith("t1_") or thing_id.startswith("t3_"))) else sender_username
            notification_dispatcher.send_reddit_message(target, safe_text(orchestration["reply"]))

        return {"status": "ok"}
    except Exception as e:
        logger.error(f"Error in Reddit incoming handler: {e}")
        return {"status": "error", "detail": "Message processing failed"}


@router.post("/api/reddit/poll-inbox")
def poll_reddit_inbox(tenant_id: Optional[str] = "salon"):
    """
    Actively checks Reddit unread inbox messages, processes bookings, and auto-replies.
    Useful for serverless cron or periodic execution.
    """
    from integrations.reddit_bot import reddit_client
    unread = reddit_client.get_unread_messages(mark_read=True)
    replies_sent = []

    for msg in unread:
        author = msg.get("author")
        body = msg.get("body")
        name = msg.get("name") # e.g. t4_xyz
        if author and body:
            if _ai_paused_response(tenant_id or "salon", f"rd-{author}", "reddit") is not None:
                continue
            orchestration = universal_orchestrator.process_conversation_turn(
                user_message=body,
                session_id=f"rd-{author}",
                tenant_id=tenant_id or "salon",
                channel=OmniChannelType.REDDIT
            )
            res = notification_dispatcher.send_reddit_message(author, safe_text(orchestration["reply"]))
            replies_sent.append({"to": author, "status": res.get("status")})

    return {"status": "success", "messages_processed": len(replies_sent), "replies": replies_sent}


class DirectSMSRequest(BaseModel):
    to_phone: str
    message: str
    tenant_id: Optional[str] = "salon"


@router.post("/api/messaging/send-sms")
@router.post("/api/messaging/send-from-vapi-number")
def send_message_from_vapi_number(payload: DirectSMSRequest):
    """Sends an outbound SMS message from the tenant's purchased number (or platform default)."""
    tenant = (payload.tenant_id or "salon").strip() or "salon"
    purchased = _resolve_tenant_purchased_number(tenant)
    from_num = purchased or os.getenv("VAPI_PHONE_NUMBER") or os.getenv("TWILIO_PHONE_NUMBER", "+19124999633")
    res = notification_dispatcher.send_sms(to_phone=payload.to_phone, text=payload.message)
    return {
        "status": "success" if res.get("status") in ("sent", "simulated") else "failed",
        "from_number": from_num,
        "to_number": payload.to_phone,
        "detail": res
    }


class TelnyxSendRequest(BaseModel):
    to_phone: str
    message: str
    tenant_id: Optional[str] = "salon"


class WhatsAppBroadcastRequest(BaseModel):
    phone_numbers: Optional[list[str]] = None
    audience: Optional[str] = "all_vip"
    message: str
    tenant_id: Optional[str] = "salon"
    campaign_name: Optional[str] = "VIP Special"


@router.post("/api/messaging/telnyx/send")
def send_telnyx_message(payload: TelnyxSendRequest):
    """Sends SMS/MMS from tenant's purchased number (or carrier default) to customer phone."""
    tenant = (payload.tenant_id or "salon").strip() or "salon"
    purchased = _resolve_tenant_purchased_number(tenant)
    telnyx_creds = resolve_tenant_telnyx_credentials(tenant)
    from_num = purchased or telnyx_creds.get("phone_number") or os.getenv("TELNYX_PHONE_NUMBER", "+16172718180")
    res = notification_dispatcher.send_telnyx_sms(
        to_phone=payload.to_phone,
        text=payload.message,
        tenant_id=tenant,
    )
    msg_id = res.get("message_id") or "telnyx_msg_sim_01"
    return {
        "status": "success" if res.get("status") in ("sent", "simulated") else "failed",
        "provider": "omnivoice_carrier",
        "to_number": payload.to_phone,
        "from": from_num,
        "from_number": from_num,
        "message_id": msg_id,
        "detail": res
    }


@router.post("/api/messaging/whatsapp/broadcast")
def broadcast_whatsapp_marketing(payload: WhatsAppBroadcastRequest):
    """Pushes a marketing promotional WhatsApp message from tenant's business number to customer numbers."""
    tenant = (payload.tenant_id or "salon").strip() or "salon"
    numbers = payload.phone_numbers or []
    if not numbers:
        try:
            from backend.database import get_all_customer_phones
            numbers = get_all_customer_phones(tenant)
        except Exception as e:
            logger.warning(f"Could not load customer phones from db: {e}")
            numbers = []

    if not numbers:
        numbers = ["+19124999633", "+16175550199"]

    deliveries = []
    purchased_num = _resolve_tenant_purchased_number(tenant)
    for num in numbers:
        clean_num = str(num).strip()
        if not clean_num:
            continue
        res, _ = _dispatch_tenant_whatsapp(tenant, clean_num, payload.message)
        deliveries.append({"phone": clean_num, "result": res})
    return {
        "status": "success",
        "campaign": payload.campaign_name,
        "from_number": purchased_num or os.getenv("TELNYX_PHONE_NUMBER", "+16172718180"),
        "total_sent": len(deliveries),
        "sent_count": len(deliveries),
        "deliveries": deliveries
    }


RECENT_INBOUND_MESSAGES: list[dict[str, Any]] = []


@router.get("/api/messaging/telnyx/inbox")
def get_telnyx_inbox(
    tenant_id: Optional[str] = Query(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
):
    """
    Returns the latest incoming SMS messages and OTP verification codes received by the Telnyx number.
    Queries the Telnyx carrier API directly to ensure 100% persistence across serverless restarts.
    """
    import re
    import urllib.request
    effective_tid = (tenant_id or x_workspace_id or "").strip()
    telnyx_key = (
        resolve_tenant_telnyx_credentials(effective_tid).get("api_key", "")
        if effective_tid
        else os.getenv("TELNYX_API_KEY", "").strip()
    )
    inbox_messages = list(RECENT_INBOUND_MESSAGES)

    if telnyx_key:
        try:
            url = "https://api.telnyx.com/v2/webhook_deliveries?page[size]=25"
            req = urllib.request.Request(url, headers={"Authorization": f"Bearer {telnyx_key}"})
            with urllib.request.urlopen(req, timeout=5.0) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                carrier_messages = []
                for d in data.get("data", []):
                    p = d.get("webhook", {}).get("payload", {})
                    text = p.get("text", "")
                    if not text:
                        continue
                    otp_match = re.search(r'\b(?:\d{3}[-\s]?\d{3}|\d{4,8})\b', text)
                    is_otp = bool(
                        otp_match and any(k in text.lower() for k in [
                            "code", "verification", "verify", "whatsapp", "google",
                            "facebook", "instagram", "password", "security", "pin", "otp"
                        ])
                    )
                    carrier_messages.append({
                        "id": d.get("id"),
                        "received_at": p.get("received_at"),
                        "from": p.get("from", {}).get("phone_number"),
                        "to": p.get("to", [{}])[0].get("phone_number") if p.get("to") else "",
                        "text": text,
                        "is_otp": is_otp,
                        "otp_code": otp_match.group(0) if otp_match else ""
                    })
                if carrier_messages:
                    return {
                        "status": "success",
                        "source": "telnyx_carrier_live",
                        "total": len(carrier_messages),
                        "latest_otp": carrier_messages[0].get("otp_code") if carrier_messages[0].get("is_otp") else None,
                        "messages": carrier_messages
                    }
        except Exception as err:
            logger.warning(f"Could not fetch carrier webhook deliveries from Telnyx: {err}")

    return {
        "status": "success",
        "source": "memory",
        "total": len(inbox_messages),
        "messages": inbox_messages[:30]
    }


@router.post("/webhook/telnyx")
async def handle_telnyx_inbound(request: Request):
    """
    Receives inbound SMS messages from Telnyx webhook.
    Captures OTP verification codes without echoing, and routes human customer texts to AI receptionist.
    """
    import re
    from datetime import datetime
    try:
        body = await request.json()
        data = body.get("data", {})
        payload = data.get("payload", {})
        from_phone = payload.get("from", {}).get("phone_number", "")
        text = payload.get("text", "")
        
        if from_phone and text:
            # Check if message is a verification OTP (e.g. WhatsApp, Google, Facebook code)
            otp_match = re.search(r'\b(?:\d{3}[-\s]?\d{3}|\d{4,8})\b', text)
            is_otp = bool(
                otp_match and any(k in text.lower() for k in [
                    "code", "verification", "verify", "whatsapp", "google",
                    "facebook", "instagram", "password", "security", "pin", "otp"
                ])
            )
            extracted_code = otp_match.group(0) if otp_match else ""
            
            entry = {
                "received_at": datetime.utcnow().isoformat() + "Z",
                "from": from_phone,
                "text": text,
                "is_otp": is_otp,
                "otp_code": extracted_code
            }
            RECENT_INBOUND_MESSAGES.insert(0, entry)
            if len(RECENT_INBOUND_MESSAGES) > 50:
                RECENT_INBOUND_MESSAGES.pop()

            if is_otp:
                logger.info(f"🔑 [TELNYX OTP RECEIVED] Extracted Code: {extracted_code} | Full Text: {text}")
                return {"status": "otp_captured", "code": extracted_code}

            try:
                record_funnel_message("salon", "SMS", from_phone, text, sender_type="Customer")
            except Exception:
                pass

            paused = _ai_paused_response("salon", from_phone, "sms_telnyx")
            if paused is not None:
                return paused

            # Normal conversational customer SMS: reply with universal orchestrator
            orchestration = universal_orchestrator.process_conversation_turn(
                user_message=text,
                session_id=from_phone,
                tenant_id="salon",
                channel=OmniChannelType.SMS,
                caller_phone=from_phone
            )
            notification_dispatcher.send_telnyx_sms(from_phone, safe_text(orchestration["reply"]))
            return {"status": "success", "reply": safe_text(orchestration["reply"])}
    except Exception as e:
        logger.error(f"Error handling Telnyx inbound: {e}")
    return {"status": "received"}


# --- Unified Social Inbox Funnel (Facebook, LinkedIn, Instagram, X, SMS, WhatsApp, Voice) ---


def _resolve_funnel_tenant(
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = None,
    authorization: str | None = None,
) -> str:
    from backend.routers.auth import resolve_authenticated_workspace_tenant

    return resolve_authenticated_workspace_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
        default_tenant="salon",
        strict_bearer_without_issuer=False,
    )


class FunnelInboundPayload(BaseModel):
    tenant_id: str | None = None
    channel: str = Field(min_length=1, max_length=32)
    sender_id: str = Field(min_length=1, max_length=128)
    sender_name: str | None = Field(default=None, max_length=160)
    handle: str | None = Field(default=None, max_length=160)
    text: str = Field(min_length=1, max_length=5000)
    customer_id: str = Field(default="", max_length=64)
    status: str = Field(default="AI Handling", max_length=32)


class FunnelReplyPayload(BaseModel):
    tenant_id: str | None = None
    text: str = Field(min_length=1, max_length=5000)
    sender: str = Field(default="Team", max_length=32)


class FunnelThreadUpdatePayload(BaseModel):
    tenant_id: str | None = None
    status: str | None = Field(default=None, max_length=32)
    assigned_member_id: str | None = Field(default=None, max_length=64)
    assigned_member_name: str | None = Field(default=None, max_length=120)
    customer_id: str | None = Field(default=None, max_length=64)
    unread: bool | None = None
    ai_paused: bool | None = None


@router.get("/api/messaging/funnel")
def get_unified_social_funnel(
    tenant_id: str | None = Query(default=None),
    channel: str | None = Query(default=None),
    status: str | None = Query(default=None),
    search: str | None = Query(default=None),
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
):
    """Return all social platform messages (Facebook, LinkedIn, Instagram, X, SMS, WhatsApp, Voice) in one funnel."""
    resolved = _resolve_funnel_tenant(x_workspace_id, x_tenant_id, tenant_id, authorization=authorization)
    init_db()
    with DBConnectionContext() as db:
        _ensure_funnel_tables(db)
        t_rows = db.execute(
            "SELECT * FROM workspace_inbox_threads WHERE tenant_id = ? ORDER BY updated_at DESC",
            (resolved,),
        ).fetchall()
        m_rows = db.execute(
            "SELECT * FROM workspace_inbox_messages WHERE tenant_id = ? ORDER BY created_at ASC",
            (resolved,),
        ).fetchall()

    msgs_by_thread: dict[str, list[dict[str, Any]]] = {}
    for m in m_rows:
        md = dict(m)
        msgs_by_thread.setdefault(md["thread_id"], []).append(
            {
                "id": md["id"],
                "sender": md["sender"],
                "time": md["time_label"],
                "text": md["text"],
            }
        )

    all_threads: list[dict[str, Any]] = []
    channel_counts: dict[str, int] = {
        "Facebook": 0,
        "LinkedIn": 0,
        "Instagram": 0,
        "X": 0,
        "SMS": 0,
        "WhatsApp": 0,
        "Voice": 0,
        "TikTok": 0,
        "YouTube": 0,
        "Telegram": 0,
        "Reddit": 0,
        "Email": 0,
        "Messenger": 0,
        "Web": 0,
        "Gmail": 0,
        "Slack": 0,
        "GoHighLevel": 0,
        "Reddit": 0,
    }
    for r in t_rows:
        rd = dict(r)
        ch = normalize_funnel_channel(rd["channel"])
        channel_counts[ch] = channel_counts.get(ch, 0) + 1
        all_threads.append(
            {
                "id": rd["id"],
                "tenant_id": rd["tenant_id"],
                "customerName": rd["customer_name"],
                "customerId": rd["customer_id"],
                "channel": ch,
                "handle": rd["handle"],
                "agentName": rd["agent_name"],
                "status": rd["status"],
                "assignedMemberId": rd.get("assigned_member_id") or "",
                "assignedMemberName": rd.get("assigned_member_name") or "",
                "lastUpdated": rd["last_updated"],
                "unread": bool(rd["unread"]),
                "messages": msgs_by_thread.get(rd["id"], []),
            }
        )

    filtered = all_threads
    if channel and channel != "All":
        norm_filter = normalize_funnel_channel(channel)
        filtered = [t for t in filtered if t["channel"] == norm_filter]
    if status and status != "All":
        filtered = [t for t in filtered if t["status"] == status]
    if search and search.strip():
        q = search.strip().lower()
        filtered = [
            t
            for t in filtered
            if q in t["customerName"].lower()
            or q in t["handle"].lower()
            or any(q in msg["text"].lower() for msg in t["messages"])
        ]

    return {
        "status": "success",
        "tenant_id": resolved,
        "total": len(filtered),
        "channel_counts": channel_counts,
        "threads": filtered,
    }


@router.post("/api/messaging/funnel/inbound")
def ingest_funnel_inbound(
    payload: FunnelInboundPayload,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
):
    resolved = _resolve_funnel_tenant(x_workspace_id, x_tenant_id, payload.tenant_id, authorization=authorization)
    res = record_funnel_message(
        resolved,
        payload.channel,
        payload.sender_id,
        payload.text,
        sender_name=payload.sender_name,
        handle=payload.handle,
        sender_type="Customer",
        customer_id=payload.customer_id,
        status=payload.status,
    )
    try:
        from core.shared_memory import record_shared_interaction

        record_shared_interaction(
            tenant_id=resolved,
            content=f"[{payload.channel}] {payload.sender_name or payload.sender_id}: {payload.text[:300]}",
            scope="social_interaction",
            entity_key=payload.handle or payload.sender_id,
            updated_by_agent="omnichannel_inbox",
            customer_name=payload.sender_name or "",
            customer_phone=payload.sender_id if str(payload.sender_id).startswith("+") else "",
        )
    except Exception:
        pass
    return {"status": "success", "tenant_id": resolved, **res}


@router.post("/api/messaging/funnel/sync-composio")
def sync_composio_messages_to_funnel(
    tenant_id: str | None = Query(default=None),
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
):
    """Pull messages from connected Composio platforms (Gmail, Slack, Reddit, etc.) into the unified inbox."""
    resolved = _resolve_funnel_tenant(x_workspace_id, x_tenant_id, tenant_id, authorization=authorization)
    from core.composio_service import execute_session_tool, is_composio_configured, list_session_toolkits

    if not is_composio_configured():
        return {
            "status": "unconfigured",
            "tenant_id": resolved,
            "connected_toolkits": [],
            "synced_count": 0,
            "errors": {},
        }

    tk_state = list_session_toolkits(
        resolved,
        ["gmail", "slack", "reddit", "facebook", "whatsapp", "highlevel_location"],
    )
    connected = [t["slug"] for t in tk_state.get("toolkits", []) if t.get("is_connected")]
    synced_count = 0
    errors: dict[str, str] = {}

    if "gmail" in connected:
        try:
            g_res = execute_session_tool(resolved, "GMAIL_FETCH_EMAILS", {"max_results": 8})
            g_data = g_res.get("data") or {}
            messages = (
                g_data.get("messages")
                or (g_data.get("data") or {}).get("messages")
                or []
            )
            for msg in messages[:8]:
                if not isinstance(msg, dict):
                    continue
                sender_raw = str(msg.get("sender") or msg.get("from") or "Gmail Contact").strip()
                email_match = re.search(r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}", sender_raw)
                sender_email = email_match.group(0) if email_match else sender_raw
                sender_name = sender_raw.split("<")[0].strip().strip('"') or sender_email
                subject = str(msg.get("subject") or "").strip()
                snippet = str(msg.get("messageText") or msg.get("snippet") or msg.get("body") or "").strip()
                body_text = f"[{subject}] {snippet}".strip() if subject else snippet
                if not body_text:
                    continue
                record_funnel_message(
                    resolved,
                    "Gmail",
                    sender_email,
                    body_text[:1000],
                    sender_name=sender_name,
                    handle=sender_email,
                    sender_type="Customer",
                    status="Open",
                )
                synced_count += 1
        except Exception as exc:
            errors["gmail"] = str(exc)[:200]

    if "slack" in connected:
        try:
            ch_res = execute_session_tool(resolved, "SLACK_LIST_ALL_CHANNELS", {"limit": 5})
            ch_data = ch_res.get("data") or {}
            channels = ch_data.get("channels") or (ch_data.get("data") or {}).get("channels") or []
            for ch in channels[:3]:
                if not isinstance(ch, dict) or not ch.get("id"):
                    continue
                cid = str(ch["id"])
                cname = str(ch.get("name") or cid)
                hist = execute_session_tool(
                    resolved,
                    "SLACK_FETCH_CONVERSATION_HISTORY",
                    {"channel": cid, "limit": 5},
                )
                h_data = hist.get("data") or {}
                msgs = h_data.get("messages") or (h_data.get("data") or {}).get("messages") or []
                for m in msgs[:3]:
                    if not isinstance(m, dict):
                        continue
                    txt = str(m.get("text") or "").strip()
                    if not txt:
                        continue
                    user_id = str(m.get("user") or cname)
                    record_funnel_message(
                        resolved,
                        "Slack",
                        cid,
                        txt[:1000],
                        sender_name=f"#{cname} ({user_id})",
                        handle=cid,
                        sender_type="Customer",
                        status="Open",
                    )
                    synced_count += 1
        except Exception as exc:
            errors["slack"] = str(exc)[:200]

    return {
        "status": "success",
        "tenant_id": resolved,
        "connected_toolkits": connected,
        "synced_count": synced_count,
        "errors": errors,
    }


@router.post("/api/messaging/funnel/{thread_id}/reply")
def reply_to_funnel_thread(
    thread_id: str,
    payload: FunnelReplyPayload,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
):
    resolved = _resolve_funnel_tenant(x_workspace_id, x_tenant_id, payload.tenant_id, authorization=authorization)
    init_db()
    now = _funnel_now_iso()
    msg_id = f"fmsg-{uuid.uuid4().hex[:10]}"
    with DBConnectionContext() as db:
        _ensure_funnel_tables(db)
        row = db.execute(
            "SELECT * FROM workspace_inbox_threads WHERE id = ? AND tenant_id = ?",
            (thread_id, resolved),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Funnel thread not found")
        thread = dict(row)
        db.execute(
            "INSERT INTO workspace_inbox_messages (id, thread_id, tenant_id, sender, time_label, text, created_at) VALUES (?, ?, ?, ?, 'Just now', ?, ?)",
            (msg_id, thread_id, resolved, payload.sender.strip() or "Team", payload.text.strip(), now),
        )
        db.execute(
            "UPDATE workspace_inbox_threads SET last_updated = 'Just now', unread = 0, updated_at = ? WHERE id = ? AND tenant_id = ?",
            (now, thread_id, resolved),
        )

    delivery_mode = "recorded"
    purchased_num = _resolve_tenant_purchased_number(resolved)
    if os.getenv("OFFLINE_AI_ONLY") != "1" and not os.getenv("PYTEST_CURRENT_TEST"):
        ch = normalize_funnel_channel(thread["channel"])
        handle = thread.get("handle") or ""
        if ch == "SMS" and handle:
            notification_dispatcher.send_sms(to_phone=handle, text=payload.text.strip())
            delivery_mode = "sms_dispatched"
        elif ch == "WhatsApp" and handle:
            _dispatch_tenant_whatsapp(resolved, handle, payload.text.strip())
            delivery_mode = "whatsapp_dispatched"
        elif ch == "Gmail" and "@" in handle:
            try:
                from core.composio_service import execute_session_tool, is_composio_configured

                if is_composio_configured():
                    execute_session_tool(
                        resolved,
                        "GMAIL_SEND_EMAIL",
                        {
                            "recipient_email": handle,
                            "subject": f"Re: {thread.get('customer_name') or 'OmniVoice Support'}",
                            "body": payload.text.strip(),
                        },
                    )
                    delivery_mode = "gmail_dispatched"
            except Exception:
                pass
        elif ch == "Slack" and handle:
            try:
                from core.composio_service import execute_session_tool, is_composio_configured

                if is_composio_configured():
                    execute_session_tool(
                        resolved,
                        "SLACK_CHAT_POST_MESSAGE",
                        {"channel": handle, "text": payload.text.strip()},
                    )
                    delivery_mode = "slack_dispatched"
            except Exception:
                pass
        elif ch == "LinkedIn" and handle.startswith("unipile_chat:"):
            chat_id = handle.split(":", 1)[1].strip()
            uni_key = os.getenv("UNIPILE_API_KEY", "").strip()
            uni_dsn = os.getenv("UNIPILE_DSN", "").strip().rstrip("/")
            if uni_dsn and not uni_dsn.startswith(("http://", "https://")):
                uni_dsn = f"https://{uni_dsn}"
            if chat_id and uni_key and uni_dsn:
                try:
                    import httpx as _httpx

                    with _httpx.Client(timeout=10.0) as _hc:
                        _hc.post(
                            f"{uni_dsn}/api/v1/chats/{chat_id}/messages",
                            headers={"X-API-KEY": uni_key, "Accept": "application/json"},
                            data={"text": payload.text.strip()},
                        )
                    delivery_mode = "unipile_linkedin_dispatched"
                except Exception:
                    delivery_mode = "recorded"

    return {
        "status": "success",
        "tenant_id": resolved,
        "thread_id": thread_id,
        "from_number": purchased_num,
        "message": {"id": msg_id, "sender": payload.sender.strip() or "Team", "time": "Just now", "text": payload.text.strip()},
        "delivery_mode": delivery_mode,
    }


@router.post("/api/messaging/funnel/sync-connected")
async def sync_connected_social_channels_to_funnel(
    tenant_id: str | None = Query(default=None),
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
):
    """Pull real customer messages from all connected social platforms (Composio v3 + Unipile) into Conversations Inbox."""
    import httpx as _httpx
    from backend.routers.connections_assistant import (
        COMPOSIO_API_BASE,
        _composio_api_key,
        _composio_user_id,
        _list_app_connections,
        api_composio_sync_accounts,
    )

    resolved = _resolve_funnel_tenant(x_workspace_id, x_tenant_id, tenant_id, authorization=authorization)

    # First sync active Composio connected accounts into DB so all connected platforms show green
    composio_key = _composio_api_key()
    if composio_key and not os.getenv("PYTEST_CURRENT_TEST"):
        try:
            await api_composio_sync_accounts(resolved)
        except Exception:
            pass

    apps = _list_app_connections(resolved)
    connected_apps = [a for a in apps if a.get("connected") and a.get("category") == "social"]
    synced_messages = 0
    synced_channels: list[str] = []

    def _message_exists(handle_val: str, text_val: str) -> bool:
        init_db()
        with DBConnectionContext() as db:
            _ensure_funnel_tables(db)
            row = db.execute(
                """SELECT m.id FROM workspace_inbox_messages m
                   JOIN workspace_inbox_threads t ON t.id = m.thread_id
                   WHERE m.tenant_id = ? AND t.handle = ? AND m.text = ? LIMIT 1""",
                (resolved, handle_val, text_val),
            ).fetchone()
            return bool(row)

    # 1. Pull real messages from ACTIVE Composio connected accounts (Gmail, Facebook, YouTube, etc.)
    if composio_key and not os.getenv("PYTEST_CURRENT_TEST"):
        comp_headers = {"x-api-key": composio_key, "Content-Type": "application/json", "Accept": "application/json"}
        comp_uid = _composio_user_id(resolved)
        try:
            async with _httpx.AsyncClient(timeout=12.0) as client:
                for app in connected_apps:
                    cfg = app.get("config") if isinstance(app.get("config"), dict) else {}
                    ca_id = str(cfg.get("composio_connected_account_id") or "").strip()
                    tk = str(cfg.get("composio_toolkit") or app.get("key") or "").lower()
                    if not ca_id:
                        continue

                    if tk == "gmail":
                        r = await client.post(
                            f"{COMPOSIO_API_BASE}/tools/execute/GMAIL_FETCH_EMAILS",
                            headers=comp_headers,
                            json={"connected_account_id": ca_id, "user_id": comp_uid, "arguments": {"max_results": 8, "label_ids": ["INBOX"]}},
                        )
                        if r.status_code == 200:
                            msgs = ((r.json().get("data") or {}).get("messages")) or []
                            for m in msgs:
                                sender = str(m.get("sender") or "Email Contact").strip()
                                subject = str(m.get("subject") or "(No subject)").strip()
                                preview = str(m.get("preview", {}).get("body") if isinstance(m.get("preview"), dict) else (m.get("messageText") or m.get("snippet") or "")).strip()
                                body_text = f"{subject} — {preview[:280]}" if preview else subject
                                handle_val = f"gmail:{sender[:90]}"
                                if body_text and not _message_exists(handle_val, body_text):
                                    record_funnel_message(
                                        resolved,
                                        "Email",
                                        handle_val,
                                        body_text,
                                        sender_name=sender.split("<")[0].strip().strip('"') or sender,
                                        handle=handle_val,
                                        sender_type="Customer",
                                    )
                                    synced_messages += 1
                            if "Email" not in synced_channels:
                                synced_channels.append("Email")

                    elif tk == "facebook":
                        r = await client.post(
                            f"{COMPOSIO_API_BASE}/tools/execute/FACEBOOK_GET_PAGE_CONVERSATIONS",
                            headers=comp_headers,
                            json={"connected_account_id": ca_id, "user_id": comp_uid, "arguments": {"limit": 5}},
                        )
                        if r.status_code == 200:
                            convs = ((r.json().get("data") or {}).get("data")) or []
                            for conv in convs[:5]:
                                cid = str(conv.get("id") or "").strip()
                                snippet = str(conv.get("snippet") or "").strip()
                                if cid and snippet:
                                    handle_val = f"fb_conv:{cid}"
                                    if not _message_exists(handle_val, snippet):
                                        record_funnel_message(
                                            resolved,
                                            "Facebook",
                                            handle_val,
                                            snippet,
                                            sender_name=f"Facebook Lead ({cid[-4:]})",
                                            handle=handle_val,
                                            sender_type="Customer",
                                        )
                                        synced_messages += 1
                            if "Facebook" not in synced_channels:
                                synced_channels.append("Facebook")

                    elif tk == "youtube":
                        r = await client.post(
                            f"{COMPOSIO_API_BASE}/tools/execute/YOUTUBE_GET_CHANNEL_ACTIVITIES",
                            headers=comp_headers,
                            json={"connected_account_id": ca_id, "user_id": comp_uid, "arguments": {"mine": True, "maxResults": 5}},
                        )
                        if r.status_code == 200:
                            items = ((r.json().get("data") or {}).get("items")) or []
                            for it in items[:5]:
                                snip = it.get("snippet") or {}
                                title = str(snip.get("title") or snip.get("description") or "").strip()
                                aid = str(it.get("id") or "").strip()
                                if aid and title:
                                    handle_val = f"yt_act:{aid[:40]}"
                                    if not _message_exists(handle_val, title[:300]):
                                        record_funnel_message(
                                            resolved,
                                            "YouTube",
                                            handle_val,
                                            title[:300],
                                            sender_name=str(snip.get("channelTitle") or "YouTube Viewer"),
                                            handle=handle_val,
                                            sender_type="Customer",
                                        )
                                        synced_messages += 1
                            if "YouTube" not in synced_channels:
                                synced_channels.append("YouTube")
        except Exception:
            pass

    # 2. Pull LinkedIn (and any other Unipile-backed) messages when Unipile is configured
    uni_key = os.getenv("UNIPILE_API_KEY", "").strip()
    uni_dsn = os.getenv("UNIPILE_DSN", "").strip().rstrip("/")
    if uni_dsn and not uni_dsn.startswith(("http://", "https://")):
        uni_dsn = f"https://{uni_dsn}"

    if uni_key and uni_dsn:
        for app in connected_apps:
            cfg = app.get("config") if isinstance(app.get("config"), dict) else {}
            uni_account_id = str(cfg.get("unipile_account_id") or "").strip()
            if not uni_account_id:
                continue
            ch_label = normalize_funnel_channel(str(app.get("key") or "LinkedIn"))
            try:
                async with _httpx.AsyncClient(timeout=12.0) as client:
                    chats_resp = await client.get(
                        f"{uni_dsn}/api/v1/chats",
                        params={"account_id": uni_account_id, "limit": 15},
                        headers={"X-API-KEY": uni_key, "Accept": "application/json"},
                    )
                    chats = (chats_resp.json().get("items") or []) if chats_resp.status_code == 200 else []
                    for chat in chats[:10]:
                        chat_id = str(chat.get("id") or "").strip()
                        sender_name = str(chat.get("name") or chat.get("attendee_name") or f"{ch_label} Lead").strip()
                        if not chat_id:
                            continue
                        msgs_resp = await client.get(
                            f"{uni_dsn}/api/v1/chats/{chat_id}/messages",
                            params={"limit": 3},
                            headers={"X-API-KEY": uni_key, "Accept": "application/json"},
                        )
                        items = (msgs_resp.json().get("items") or []) if msgs_resp.status_code == 200 else []
                        for msg in items:
                            text = str(msg.get("text") or "").strip()
                            handle_val = f"unipile_chat:{chat_id}"
                            if not text or _message_exists(handle_val, text):
                                continue
                            is_sender = bool(msg.get("is_sender"))
                            record_funnel_message(
                                resolved,
                                ch_label,
                                handle_val,
                                text,
                                sender_name=sender_name,
                                handle=handle_val,
                                sender_type="Team" if is_sender else "Customer",
                            )
                            synced_messages += 1
                if ch_label not in synced_channels:
                    synced_channels.append(ch_label)
            except Exception:
                continue

    # 3. Record all connected social channel readiness
    for app in connected_apps:
        ch_label = normalize_funnel_channel(str(app.get("key") or ""))
        if ch_label and ch_label not in synced_channels:
            synced_channels.append(ch_label)

    funnel = get_unified_social_funnel(
        tenant_id=resolved,
        channel=None,
        status=None,
        search=None,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
    )
    return {
        "status": "success",
        "tenant_id": resolved,
        "synced_messages": synced_messages,
        "connected_channels": [
            {
                "key": a["key"],
                "name": a["name"],
                "channel": normalize_funnel_channel(a["key"]),
                "connected": bool(a["connected"]),
                "handle": a.get("handle") or "",
                "composio_supported": bool(a.get("composio_supported")),
                "unilogin_supported": bool(a.get("unilogin_supported")),
            }
            for a in apps
            if a.get("category") == "social"
        ],
        "synced_channels": synced_channels,
        "threads": funnel["threads"],
        "channel_counts": funnel["channel_counts"],
    }


@router.post("/api/messaging/funnel/unipile-message-webhook")
async def receive_unipile_message_webhook(payload: dict[str, Any]):
    """Real-time webhook for Unipile new_message events (LinkedIn, Instagram, WhatsApp, Messenger, Telegram)."""
    event = str(payload.get("event") or payload.get("type") or "").lower()
    if event and event not in {"message_received", "new_message", "message"}:
        return {"status": "ignored", "event": event}

    text = str(payload.get("message") or payload.get("text") or "").strip()
    if not text:
        return {"status": "ignored", "reason": "empty_text"}

    account_type = str(payload.get("account_type") or payload.get("provider") or "linkedin").lower()
    ch = normalize_funnel_channel(account_type)
    chat_id = str(payload.get("chat_id") or payload.get("thread_id") or payload.get("sender_id") or "unipile").strip()
    sender_obj = payload.get("sender") if isinstance(payload.get("sender"), dict) else {}
    sender_name = str(
        sender_obj.get("attendee_name")
        or sender_obj.get("name")
        or payload.get("sender_name")
        or f"{ch} Customer"
    ).strip()
    raw_tenant = str(payload.get("tenant_id") or payload.get("account_name") or "").strip()
    if raw_tenant.startswith("omnivoice_"):
        tenant_id = raw_tenant[len("omnivoice_") :]
    else:
        tenant_id = raw_tenant or "salon"

    res = record_funnel_message(
        tenant_id,
        ch,
        f"unipile_chat:{chat_id}",
        text,
        sender_name=sender_name,
        handle=f"unipile_chat:{chat_id}",
        sender_type="Customer",
    )
    return {"status": "success", "tenant_id": tenant_id, "channel": ch, **res}


@router.post("/api/messaging/funnel/composio-trigger-webhook")
async def receive_composio_trigger_webhook(payload: dict[str, Any]):
    """Real-time webhook for Composio triggers funneling customer social DMs/comments into Conversations Inbox."""
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    raw_user = str(data.get("user_id") or payload.get("user_id") or payload.get("entity_id") or "").strip()
    tenant_id = raw_user[len("omnivoice_") :] if raw_user.startswith("omnivoice_") else (raw_user or "salon")
    toolkit = str(
        data.get("toolkit")
        or data.get("app_name")
        or payload.get("toolkit")
        or payload.get("appName")
        or "social"
    ).lower()
    ch = normalize_funnel_channel(toolkit)
    text = str(
        data.get("text")
        or data.get("message")
        or data.get("body")
        or data.get("comment")
        or ""
    ).strip()
    if not text:
        return {"status": "ignored", "reason": "empty_text"}

    sender_id = str(
        data.get("sender_id")
        or data.get("from")
        or data.get("author_id")
        or f"composio_{toolkit}"
    ).strip()
    sender_name = str(
        data.get("sender_name")
        or data.get("author")
        or data.get("username")
        or sender_id
    ).strip()
    res = record_funnel_message(
        tenant_id,
        ch,
        sender_id,
        text,
        sender_name=sender_name,
        handle=sender_id,
        sender_type="Customer",
    )
    return {"status": "success", "tenant_id": tenant_id, "channel": ch, **res}


@router.patch("/api/messaging/funnel/{thread_id}")
def update_funnel_thread(
    thread_id: str,
    payload: FunnelThreadUpdatePayload,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
):
    resolved = _resolve_funnel_tenant(x_workspace_id, x_tenant_id, payload.tenant_id, authorization=authorization)
    init_db()
    now = _funnel_now_iso()
    with DBConnectionContext() as db:
        _ensure_funnel_tables(db)
        row = db.execute(
            "SELECT * FROM workspace_inbox_threads WHERE id = ? AND tenant_id = ?",
            (thread_id, resolved),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Funnel thread not found")
        cur = dict(row)
        next_status = payload.status if payload.status is not None else cur["status"]
        if payload.ai_paused is True and payload.status is None:
            next_status = "Needs Human"
        elif payload.ai_paused is False and payload.status is None:
            next_status = "AI Handling"
        db.execute(
            """
            UPDATE workspace_inbox_threads
            SET status = ?, assigned_member_id = ?, assigned_member_name = ?,
                customer_id = ?, unread = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ?
            """,
            (
                next_status,
                payload.assigned_member_id if payload.assigned_member_id is not None else cur.get("assigned_member_id"),
                payload.assigned_member_name if payload.assigned_member_name is not None else cur.get("assigned_member_name", ""),
                payload.customer_id if payload.customer_id is not None else cur.get("customer_id", ""),
                (1 if payload.unread else 0) if payload.unread is not None else cur["unread"],
                now,
                thread_id,
                resolved,
            ),
        )
        updated = dict(db.execute("SELECT * FROM workspace_inbox_threads WHERE id = ?", (thread_id,)).fetchone())

    if payload.ai_paused is not None:
        try:
            from backend.platform_ops import set_conversation_takeover

            set_conversation_takeover(resolved, thread_id, payload.ai_paused, actor="workspace_team", reason="inbox_toggle")
        except Exception:
            pass

    return {
        "status": "success",
        "thread": {
            "id": updated["id"],
            "status": updated["status"],
            "assignedMemberId": updated.get("assigned_member_id") or "",
            "assignedMemberName": updated.get("assigned_member_name") or "",
            "customerId": updated.get("customer_id") or "",
            "unread": bool(updated["unread"]),
        },
    }


# --- Per-Channel AI Auto-Reply Agents (#8) ---


_DEFAULT_SOCIAL_CHANNELS = ("Facebook", "Instagram", "WhatsApp", "LinkedIn", "X", "SMS", "Messenger", "Web")


class ChannelAgentItemPayload(BaseModel):
    tenant_id: str | None = None
    channel: str = Field(min_length=1, max_length=32)
    auto_reply_enabled: bool = True
    agent_name: str = Field(default="", max_length=120)
    persona_prompt: str = Field(default="", max_length=2000)
    response_tone: str = Field(default="warm", max_length=64)
    escalation_keywords: list[str] = Field(default_factory=list)


class ChannelAgentsUpsertPayload(BaseModel):
    tenant_id: str | None = None
    channel: str | None = Field(default=None, max_length=32)
    auto_reply_enabled: bool | None = None
    agent_name: str | None = Field(default=None, max_length=120)
    persona_prompt: str | None = Field(default=None, max_length=2000)
    response_tone: str | None = Field(default=None, max_length=64)
    escalation_keywords: list[str] | None = None
    agents: list[ChannelAgentItemPayload] | None = None


def _list_tenant_channel_agents(tenant_id: str) -> list[dict[str, Any]]:
    init_db()
    with DBConnectionContext() as db:
        _ensure_funnel_tables(db)
        db.execute(
            "SELECT * FROM workspace_channel_agents WHERE tenant_id = ?",
            (tenant_id,),
        )
        rows = db.fetchall()
    by_ch: dict[str, dict[str, Any]] = {normalize_funnel_channel(r["channel"]): dict(r) for r in rows}
    result: list[dict[str, Any]] = []
    for ch in _DEFAULT_SOCIAL_CHANNELS:
        saved = by_ch.get(ch)
        if saved:
            kws = []
            try:
                kws = json.loads(saved.get("escalation_keywords_json") or "[]")
            except Exception:
                kws = []
            result.append(
                {
                    "id": saved["id"],
                    "tenant_id": tenant_id,
                    "channel": ch,
                    "auto_reply_enabled": bool(saved["auto_reply_enabled"]),
                    "agent_name": saved["agent_name"],
                    "persona_prompt": saved["persona_prompt"],
                    "response_tone": saved["response_tone"],
                    "escalation_keywords": kws,
                    "updated_at": saved["updated_at"],
                }
            )
        else:
            result.append(
                {
                    "id": f"cha_{tenant_id}_{ch.lower()}",
                    "tenant_id": tenant_id,
                    "channel": ch,
                    "auto_reply_enabled": True,
                    "agent_name": f"OmniVoice {ch} Reply Agent",
                    "persona_prompt": f"Respond promptly and helpfully to {ch} inquiries and guide customers to book.",
                    "response_tone": "warm",
                    "escalation_keywords": ["refund", "complaint", "manager"],
                    "updated_at": "",
                }
            )
    return result


@router.get("/api/messaging/channel-agents")
def get_channel_agents(
    tenant_id: str | None = Query(default=None),
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
):
    resolved = _resolve_funnel_tenant(x_workspace_id, x_tenant_id, tenant_id, authorization=authorization)
    agents = _list_tenant_channel_agents(resolved)
    return {
        "status": "success",
        "tenant_id": resolved,
        "channel_agents": agents,
        "agents_by_channel": {a["channel"]: a for a in agents},
    }


@router.post("/api/messaging/channel-agents")
def upsert_channel_agents(
    payload: ChannelAgentsUpsertPayload,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    resolved = _resolve_funnel_tenant(x_workspace_id, x_tenant_id, payload.tenant_id or tenant_id, authorization=authorization)
    items: list[ChannelAgentItemPayload] = []
    if payload.agents:
        items.extend(payload.agents)
    elif payload.channel:
        items.append(
            ChannelAgentItemPayload(
                tenant_id=resolved,
                channel=payload.channel,
                auto_reply_enabled=True if payload.auto_reply_enabled is None else payload.auto_reply_enabled,
                agent_name=payload.agent_name or "",
                persona_prompt=payload.persona_prompt or "",
                response_tone=payload.response_tone or "warm",
                escalation_keywords=list(payload.escalation_keywords or []),
            )
        )
    else:
        raise HTTPException(422, "Provide channel or agents list")

    init_db()
    now = _funnel_now_iso()
    updated_items: list[dict[str, Any]] = []
    with DBConnectionContext() as db:
        _ensure_funnel_tables(db)
        for item in items:
            ch = normalize_funnel_channel(item.channel)
            rec_id = f"cha_{resolved}_{ch.lower()}"
            agent_name = (item.agent_name or f"OmniVoice {ch} Reply Agent").strip()
            persona = (
                item.persona_prompt
                or f"Respond promptly and helpfully to {ch} inquiries and guide customers to book."
            ).strip()
            tone = (item.response_tone or "warm").strip()
            kws_json = json.dumps(item.escalation_keywords or [])
            db.execute(
                "SELECT id FROM workspace_channel_agents WHERE tenant_id = ? AND channel = ?",
                (resolved, ch),
            )
            existing = db.fetchone()
            if existing:
                db.execute(
                    """UPDATE workspace_channel_agents
                       SET auto_reply_enabled = ?, agent_name = ?, persona_prompt = ?,
                           response_tone = ?, escalation_keywords_json = ?, updated_at = ?
                       WHERE tenant_id = ? AND channel = ?""",
                    (1 if item.auto_reply_enabled else 0, agent_name, persona, tone, kws_json, now, resolved, ch),
                )
            else:
                db.execute(
                    """INSERT INTO workspace_channel_agents
                       (id, tenant_id, channel, auto_reply_enabled, agent_name, persona_prompt,
                        response_tone, escalation_keywords_json, updated_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (rec_id, resolved, ch, 1 if item.auto_reply_enabled else 0, agent_name, persona, tone, kws_json, now),
                )
            updated_items.append(
                {
                    "id": rec_id,
                    "tenant_id": resolved,
                    "channel": ch,
                    "auto_reply_enabled": bool(item.auto_reply_enabled),
                    "agent_name": agent_name,
                    "persona_prompt": persona,
                    "response_tone": tone,
                    "escalation_keywords": item.escalation_keywords or [],
                    "updated_at": now,
                }
            )

    all_agents = _list_tenant_channel_agents(resolved)
    return {
        "status": "success",
        "tenant_id": resolved,
        "channel_agent": updated_items[0] if updated_items else None,
        "channel_agents": all_agents,
    }




