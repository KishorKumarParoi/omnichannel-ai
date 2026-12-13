"""Sentiment-neutral post-service review invitation delivery and deduplication."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import hmac
import json
import os
import re
from typing import Any, Callable, Dict, List, Literal, Optional
import uuid

from backend.database import DBConnectionContext

DeliveryStatus = Literal["queued", "sent", "suppressed", "failed"]
ReviewChannel = Literal["email", "whatsapp"]

SUPPORTED_CHANNELS: tuple[ReviewChannel, ...] = ("email", "whatsapp")
VALID_STATUSES: frozenset[str] = frozenset({"queued", "sent", "suppressed", "failed"})
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_TRUTHY = frozenset({"1", "true", "yes", "on"})


class UnsupportedReviewTriggerError(ValueError):
    """Raised when a non-completion event attempts to trigger a review invite."""


@dataclass(frozen=True)
class AdapterResult:
    ok: bool
    provider: str = ""
    error: Optional[str] = None


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _is_env_enabled(name: str) -> bool:
    return os.getenv(name, "").strip().lower() in _TRUTHY


def _normalize_email(raw: Optional[str]) -> Optional[str]:
    if not isinstance(raw, str):
        return None
    cleaned = raw.strip().lower()
    if not cleaned or not _EMAIL_RE.match(cleaned):
        return None
    return cleaned


def _normalize_phone(raw: Optional[str]) -> Optional[str]:
    if not isinstance(raw, str):
        return None
    digits = "".join(ch for ch in raw if ch.isdigit())
    if len(digits) == 10:
        digits = "1" + digits
    elif len(digits) == 11 and digits.startswith("01"):
        digits = "88" + digits
    if not (10 <= len(digits) <= 15):
        return None
    return f"+{digits}"


def resolve_review_link(tenant_id: str) -> Optional[str]:
    """Resolve the configured HTTP(S) review link for a tenant."""
    raw_map = os.getenv("OMNI_REVIEW_LINKS", "").strip()
    if raw_map:
        try:
            mapping = json.loads(raw_map)
        except json.JSONDecodeError:
            mapping = None
        if isinstance(mapping, dict):
            candidate = mapping.get(tenant_id)
            if isinstance(candidate, str) and candidate.strip().startswith(("http://", "https://")):
                return candidate.strip()

    default_url = os.getenv("OMNI_DEFAULT_REVIEW_URL", "").strip()
    if default_url.startswith(("http://", "https://")):
        return default_url
    return None


def init_review_delivery_table() -> None:
    """Create the review_deliveries table if it does not already exist."""
    with DBConnectionContext() as db:
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS review_deliveries (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                appointment_id TEXT NOT NULL,
                channel TEXT NOT NULL,
                recipient TEXT,
                status TEXT NOT NULL,
                suppression_reason TEXT,
                error_message TEXT,
                review_link TEXT,
                sentiment_observed TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(tenant_id, appointment_id, channel)
            )
            """
        )


def dispatch_review_email(
    *,
    to_email: str,
    customer_name: str,
    review_link: str,
    tenant_id: str,
    appointment_id: str,
) -> AdapterResult:
    """Env-gated email adapter for review invitations."""
    if not _is_env_enabled("OMNI_REVIEW_EMAIL_ENABLED"):
        return AdapterResult(ok=False, provider="email", error="email_adapter_disabled")

    resend_key = os.getenv("RESEND_API_KEY", "").strip()
    smtp_host = os.getenv("SMTP_HOST", "").strip()
    smtp_user = os.getenv("SMTP_USER", "").strip()
    smtp_pass = os.getenv("SMTP_PASSWORD", "").strip()
    if not resend_key and not (smtp_host and smtp_user and smtp_pass):
        return AdapterResult(ok=False, provider="email", error="email_provider_not_configured")

    from core.notifications import notification_dispatcher

    subject = "Thank you for visiting — share your feedback"
    safe_name = customer_name.strip() or "Valued Guest"
    html_content = (
        f"<p>Hi {safe_name},</p>"
        f"<p>Thank you for completing your appointment. We would love your feedback:</p>"
        f'<p><a href="{review_link}">Leave a review</a></p>'
    )
    res = notification_dispatcher.send_email(
        to_email=to_email,
        subject=subject,
        booking_data={
            "caller_name": safe_name,
            "booking_id": appointment_id,
            "tenant_id": tenant_id,
        },
        html_content=html_content,
    )
    if isinstance(res, dict) and res.get("status") == "sent":
        return AdapterResult(ok=True, provider=str(res.get("channel") or "email"))
    reason = res.get("reason") or res.get("error") or res.get("status") if isinstance(res, dict) else "email_send_failed"
    return AdapterResult(ok=False, provider="email", error=str(reason))


def dispatch_review_whatsapp(
    *,
    to_phone: str,
    customer_name: str,
    review_link: str,
    tenant_id: str,
    appointment_id: str,
) -> AdapterResult:
    """Env-gated WhatsApp adapter for review invitations."""
    if not _is_env_enabled("OMNI_REVIEW_WHATSAPP_ENABLED"):
        return AdapterResult(ok=False, provider="whatsapp", error="whatsapp_adapter_disabled")

    from core.notifications import notification_dispatcher

    telnyx_configured = bool(os.getenv("TELNYX_API_KEY", "").strip())
    meta_configured = bool(
        notification_dispatcher.whatsapp_phone_number_id and notification_dispatcher.is_meta_configured()
    )
    twilio_configured = notification_dispatcher.is_twilio_configured()
    if not (meta_configured or telnyx_configured or twilio_configured):
        return AdapterResult(ok=False, provider="whatsapp", error="whatsapp_provider_not_configured")

    safe_name = customer_name.strip() or "Valued Guest"
    res = notification_dispatcher.send_post_call_review_whatsapp(
        to_phone=to_phone,
        customer_name=safe_name,
        review_url=review_link,
    )
    if isinstance(res, dict) and res.get("status") == "sent":
        return AdapterResult(ok=True, provider=str(res.get("channel") or "whatsapp"))
    reason = res.get("reason") or res.get("error") or res.get("status") if isinstance(res, dict) else "whatsapp_send_failed"
    return AdapterResult(ok=False, provider="whatsapp", error=str(reason))


def get_review_delivery(tenant_id: str, appointment_id: str, channel: str) -> Optional[Dict[str, Any]]:
    """Fetch a single persisted review delivery record."""
    init_review_delivery_table()
    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT * FROM review_deliveries
            WHERE tenant_id = ? AND appointment_id = ? AND channel = ?
            """,
            (tenant_id, appointment_id, channel),
        )
        return db.fetchone()


def list_review_deliveries(
    tenant_id: str,
    *,
    appointment_id: Optional[str] = None,
    status: Optional[str] = None,
    limit: int = 50,
) -> List[Dict[str, Any]]:
    """List tenant-scoped review delivery records."""
    init_review_delivery_table()
    clauses = ["tenant_id = ?"]
    params: List[Any] = [tenant_id]
    if appointment_id:
        clauses.append("appointment_id = ?")
        params.append(appointment_id)
    if status:
        if status not in VALID_STATUSES:
            raise ValueError(f"Unsupported delivery status: {status}")
        clauses.append("status = ?")
        params.append(status)
    params.append(limit)
    where_sql = " AND ".join(clauses)
    with DBConnectionContext() as db:
        db.execute(
            f"""
            SELECT * FROM review_deliveries
            WHERE {where_sql}
            ORDER BY created_at DESC, id DESC
            LIMIT ?
            """,
            tuple(params),
        )
        return db.fetchall()


def _claim_delivery_slot(
    *,
    tenant_id: str,
    appointment_id: str,
    channel: ReviewChannel,
    recipient: Optional[str],
    initial_status: DeliveryStatus,
    suppression_reason: Optional[str],
    review_link: Optional[str],
    sentiment_observed: Optional[str],
) -> tuple[bool, Dict[str, Any]]:
    """Atomically claim a (tenant_id, appointment_id, channel) delivery slot."""
    now = _utc_now_iso()
    record_id = f"rev-{uuid.uuid4().hex}"
    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO review_deliveries (
                id, tenant_id, appointment_id, channel, recipient, status,
                suppression_reason, error_message, review_link, sentiment_observed,
                created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
            ON CONFLICT(tenant_id, appointment_id, channel) DO NOTHING
            """,
            (
                record_id,
                tenant_id,
                appointment_id,
                channel,
                recipient,
                initial_status,
                suppression_reason,
                review_link,
                sentiment_observed,
                now,
                now,
            ),
        )
        claimed = db.rowcount == 1
        db.execute(
            """
            SELECT * FROM review_deliveries
            WHERE tenant_id = ? AND appointment_id = ? AND channel = ?
            """,
            (tenant_id, appointment_id, channel),
        )
        row = db.fetchone()
    assert row is not None
    return claimed, row


def _finalize_delivery_status(
    *,
    record_id: str,
    status: DeliveryStatus,
    error_message: Optional[str] = None,
) -> Dict[str, Any]:
    """Update a claimed queued delivery to sent or failed."""
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """
            UPDATE review_deliveries
            SET status = ?, error_message = ?, updated_at = ?
            WHERE id = ?
            """,
            (status, error_message, now, record_id),
        )
        db.execute("SELECT * FROM review_deliveries WHERE id = ?", (record_id,))
        row = db.fetchone()
    assert row is not None
    return row


def _evaluate_channel_eligibility(
    *,
    channel: ReviewChannel,
    canceled: bool,
    customer_opted_out: bool,
    opted_in: bool,
    raw_contact: Optional[str],
    review_link: Optional[str],
) -> tuple[Optional[str], Optional[str]]:
    """
    Determine recipient and suppression reason for a channel.

    Policy is strictly sentiment-neutral: customer sentiment never gates or
    suppresses review invitations.
    """
    if canceled:
        return None, "appointment_canceled"
    if customer_opted_out:
        return None, "customer_opted_out"
    if not opted_in:
        return None, "channel_not_opted_in"

    recipient = _normalize_email(raw_contact) if channel == "email" else _normalize_phone(raw_contact)
    if not recipient:
        return None, f"invalid_{channel}_contact"
    if not review_link:
        return None, "review_link_not_configured"
    return recipient, None


def process_appointment_completed_event(
    *,
    event_type: str,
    tenant_id: str,
    appointment_id: str,
    appointment_status: str = "completed",
    canceled: bool = False,
    customer_name: str = "Valued Guest",
    customer_email: Optional[str] = None,
    customer_phone: Optional[str] = None,
    email_opted_in: bool = False,
    whatsapp_opted_in: bool = False,
    customer_opted_out: bool = False,
    sentiment: Optional[str] = None,
    email_sender: Optional[Callable[..., AdapterResult]] = None,
    whatsapp_sender: Optional[Callable[..., AdapterResult]] = None,
) -> Dict[str, Any]:
    """
    Process a confirmed service-completion event and dispatch review invitations.

    - Triggers only on ``event_type == "appointment_completed"``.
    - Sentiment-neutral: ``sentiment`` is recorded for auditability only and
      never influences eligibility.
    - Enforces persistent deduplication per ``(tenant_id, appointment_id, channel)``.
    """
    if event_type != "appointment_completed":
        raise UnsupportedReviewTriggerError(
            f"Unsupported review trigger event_type={event_type!r}; expected 'appointment_completed'"
        )

    init_review_delivery_table()

    is_canceled = canceled or appointment_status.strip().lower() in {"canceled", "cancelled"}
    review_link = resolve_review_link(tenant_id)
    email_fn = email_sender or dispatch_review_email
    whatsapp_fn = whatsapp_sender or dispatch_review_whatsapp

    channel_inputs: Dict[ReviewChannel, tuple[bool, Optional[str], Callable[..., AdapterResult]]] = {
        "email": (email_opted_in, customer_email, email_fn),
        "whatsapp": (whatsapp_opted_in, customer_phone, whatsapp_fn),
    }

    deliveries: List[Dict[str, Any]] = []
    for channel in SUPPORTED_CHANNELS:
        opted_in, raw_contact, sender_fn = channel_inputs[channel]
        recipient, suppression_reason = _evaluate_channel_eligibility(
            channel=channel,
            canceled=is_canceled,
            customer_opted_out=customer_opted_out,
            opted_in=opted_in,
            raw_contact=raw_contact,
            review_link=review_link,
        )
        initial_status: DeliveryStatus = "suppressed" if suppression_reason else "queued"
        claimed, row = _claim_delivery_slot(
            tenant_id=tenant_id,
            appointment_id=appointment_id,
            channel=channel,
            recipient=recipient,
            initial_status=initial_status,
            suppression_reason=suppression_reason,
            review_link=review_link if not suppression_reason else None,
            sentiment_observed=sentiment,
        )
        if not claimed:
            deliveries.append(row | {"deduplicated": True})
            continue

        if initial_status == "suppressed":
            deliveries.append(row | {"deduplicated": False})
            continue

        assert recipient is not None and review_link is not None
        try:
            if channel == "email":
                result = sender_fn(
                    to_email=recipient,
                    customer_name=customer_name,
                    review_link=review_link,
                    tenant_id=tenant_id,
                    appointment_id=appointment_id,
                )
            else:
                result = sender_fn(
                    to_phone=recipient,
                    customer_name=customer_name,
                    review_link=review_link,
                    tenant_id=tenant_id,
                    appointment_id=appointment_id,
                )
        except Exception as exc:
            result = AdapterResult(ok=False, provider=channel, error=str(exc))

        final_status: DeliveryStatus = "sent" if result.ok else "failed"
        updated = _finalize_delivery_status(
            record_id=row["id"],
            status=final_status,
            error_message=None if result.ok else (result.error or f"{channel}_dispatch_failed"),
        )
        deliveries.append(updated | {"deduplicated": False})

    return {
        "event_type": event_type,
        "tenant_id": tenant_id,
        "appointment_id": appointment_id,
        "sentiment_neutral_policy": True,
        "deliveries": deliveries,
    }


def verify_review_event_secret(supplied_secret: Optional[str]) -> bool:
    """Constant-time check for optional OMNI_REVIEW_EVENT_SECRET."""
    expected = os.getenv("OMNI_REVIEW_EVENT_SECRET", "").strip()
    if not expected or not supplied_secret:
        return False
    return hmac.compare_digest(expected.encode(), supplied_secret.encode())
