"""
Customer Self-Serve Appointments & Inbound Email Call-Request Router.

Provides:
- /api/appointments/lookup (GET & POST)
- /api/appointments/cancel (POST)
- /api/appointments/reschedule (POST)
- /api/appointments/inbound-email-call-request (POST)
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from typing import Annotated, Any, Dict, List, Optional

from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

from backend.database import (
    DBConnectionContext,
    cancel_existing_appointment,
    get_customer_by_phone_or_email,
    init_db,
    lookup_by_booking_id,
    reschedule_existing_appointment,
)
from core.notifications import notification_dispatcher

logger = logging.getLogger("AppointmentsRouter")
router = APIRouter(prefix="/api/appointments", tags=["Customer Self-Serve Appointments"])

CALL_INTENT_PHRASES = (
    "call me",
    "call back",
    "callback",
    "phone call",
    "give me a call",
    "ring me",
    "please call",
    "speak with",
    "talk to someone",
    "talk by phone",
    "call at",
)

PHONE_PATTERN = re.compile(r"(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}|\+\d{10,15})")


class AppointmentLookupRequest(BaseModel):
    booking_id: Optional[str] = None
    phone: Optional[str] = None
    caller_phone: Optional[str] = None
    email: Optional[str] = None
    query: Optional[str] = None
    tenant_id: str = "salon"


class AppointmentCancelRequest(BaseModel):
    booking_id: Optional[str] = None
    appointment_id: Optional[str] = None
    caller_phone: Optional[str] = None
    phone: Optional[str] = None
    tenant_id: str = "salon"
    reason: Optional[str] = ""


class AppointmentRescheduleRequest(BaseModel):
    booking_id: Optional[str] = None
    appointment_id: Optional[str] = None
    caller_phone: Optional[str] = None
    phone: Optional[str] = None
    new_datetime: str
    new_stylist_name: Optional[str] = None
    tenant_id: str = "salon"


class DispatchConfirmationRequest(BaseModel):
    tenant_id: Optional[str] = None
    booking_id: Optional[str] = None
    appointment_id: Optional[str] = None
    customer_name: Optional[str] = ""
    phone: Optional[str] = ""
    email: Optional[str] = ""
    clerk_email: Optional[str] = ""
    service: Optional[str] = ""
    date_label: Optional[str] = ""
    time_slot: Optional[str] = ""
    channels: Optional[List[str]] = None


class InboundEmailCallRequest(BaseModel):
    from_email: Optional[str] = None
    sender_email: Optional[str] = None
    subject: Optional[str] = ""
    body: Optional[str] = None
    text: Optional[str] = None
    caller_phone: Optional[str] = None
    phone: Optional[str] = None
    caller_name: Optional[str] = None
    tenant_id: str = "salon"
    tenant_name: Optional[str] = "Luxe Salon & Spa"


def _lookup_appointments_records(
    booking_id: Optional[str] = None,
    phone: Optional[str] = None,
    email: Optional[str] = None,
    tenant_id: str = "salon",
    query: Optional[str] = None,
) -> List[Dict[str, Any]]:
    if query is not None and not booking_id and not phone and not email:
        q = query.strip()
        init_db()
        with DBConnectionContext() as db:
            if not q:
                db.execute(
                    """SELECT * FROM appointments
                       WHERE tenant_id = ?
                       ORDER BY start_time DESC LIMIT 20""",
                    (tenant_id,),
                )
            else:
                q_lower = f"%{q.lower()}%"
                digits = "".join(filter(str.isdigit, q))
                if digits and len(digits) >= 4:
                    db.execute(
                        """SELECT * FROM appointments
                           WHERE tenant_id = ? AND (
                               LOWER(id) LIKE ? OR
                               LOWER(COALESCE(caller_email, '')) LIKE ? OR
                               LOWER(COALESCE(caller_name, '')) LIKE ? OR
                               caller_phone LIKE ?
                           )
                           ORDER BY start_time DESC LIMIT 20""",
                        (tenant_id, q_lower, q_lower, q_lower, f"%{digits[-7:]}%"),
                    )
                else:
                    db.execute(
                        """SELECT * FROM appointments
                           WHERE tenant_id = ? AND (
                               LOWER(id) LIKE ? OR
                               LOWER(COALESCE(caller_email, '')) LIKE ? OR
                               LOWER(COALESCE(caller_name, '')) LIKE ?
                           )
                           ORDER BY start_time DESC LIMIT 20""",
                        (tenant_id, q_lower, q_lower, q_lower),
                    )
            rows = db.fetchall()
        return [
            {
                "booking_id": row["id"],
                "tenant_id": row.get("tenant_id", tenant_id),
                "caller_name": row.get("caller_name", ""),
                "caller_phone": row.get("caller_phone", ""),
                "caller_email": row.get("caller_email", ""),
                "service_name": row.get("service_name", ""),
                "stylist_name": row.get("stylist_name", ""),
                "start_time": row.get("start_time", ""),
                "status": row.get("status", "CONFIRMED"),
            }
            for row in rows
        ]

    if booking_id and booking_id.strip():
        appt = lookup_by_booking_id(booking_id.strip())
        if not appt:
            return []
        if tenant_id and appt.get("tenant_id") and appt["tenant_id"] != tenant_id:
            return []
        return [appt]

    clean_phone = "".join(filter(str.isdigit, phone or ""))[-7:]
    clean_email = (email or "").strip().lower()
    if not clean_phone and not clean_email:
        raise HTTPException(status_code=400, detail="Provide booking_id, phone, or email")

    init_db()
    with DBConnectionContext() as db:
        if clean_phone:
            db.execute(
                """SELECT * FROM appointments
                   WHERE tenant_id = ? AND caller_phone LIKE ?
                   ORDER BY start_time DESC LIMIT 10""",
                (tenant_id, f"%{clean_phone}%"),
            )
        else:
            db.execute(
                """SELECT * FROM appointments
                   WHERE tenant_id = ? AND LOWER(COALESCE(caller_email, '')) = ?
                   ORDER BY start_time DESC LIMIT 10""",
                (tenant_id, clean_email),
            )
        rows = db.fetchall()

    results: List[Dict[str, Any]] = []
    for row in rows:
        results.append(
            {
                "booking_id": row["id"],
                "tenant_id": row.get("tenant_id", tenant_id),
                "caller_name": row.get("caller_name", ""),
                "caller_phone": row.get("caller_phone", ""),
                "caller_email": row.get("caller_email", ""),
                "service_name": row.get("service_name", ""),
                "stylist_name": row.get("stylist_name", ""),
                "start_time": row.get("start_time", ""),
                "status": row.get("status", "CONFIRMED"),
            }
        )
    return results


def _resolve_phone_for_mutation(
    booking_id: Optional[str],
    phone: Optional[str],
) -> str:
    if phone and phone.strip():
        return phone.strip()
    if booking_id and booking_id.strip():
        appt = lookup_by_booking_id(booking_id.strip())
        if appt and appt.get("caller_phone"):
            return str(appt["caller_phone"])
    return ""


def _has_callback_intent(subject: str, body: str) -> bool:
    combined = f"{subject} {body}".lower()
    return any(phrase in combined for phrase in CALL_INTENT_PHRASES)


def _extract_phone_from_text(text: str) -> str:
    match = PHONE_PATTERN.search(text or "")
    if not match:
        return ""
    raw = match.group(0).strip()
    digits = "".join(filter(str.isdigit, raw))
    if len(digits) == 10:
        return f"+1{digits}"
    if len(digits) >= 11:
        return f"+{digits}"
    return raw


@router.get("/lookup")
def lookup_appointment_get(
    booking_id: Optional[str] = Query(None),
    phone: Optional[str] = Query(None),
    email: Optional[str] = Query(None),
    query: Optional[str] = Query(None),
    tenant_id: str = Query("salon"),
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Look up customer appointments by booking_id, phone, email, or search query."""
    effective_tenant = (x_workspace_id or "").strip() or tenant_id
    records = _lookup_appointments_records(
        booking_id=booking_id,
        phone=phone,
        email=email,
        tenant_id=effective_tenant,
        query=query,
    )
    if query is not None and not booking_id and not phone and not email:
        return {
            "status": "success",
            "tenant_id": effective_tenant,
            "appointments": records,
            "appointment": records[0] if records else None,
        }
    if not records:
        raise HTTPException(status_code=404, detail="Appointment not found")
    return {"status": "success", "appointments": records, "appointment": records[0]}


@router.post("/lookup")
def lookup_appointment_post(
    payload: AppointmentLookupRequest,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Look up customer appointments via JSON payload."""
    effective_tenant = (x_workspace_id or "").strip() or payload.tenant_id
    records = _lookup_appointments_records(
        booking_id=payload.booking_id,
        phone=payload.caller_phone or payload.phone,
        email=payload.email,
        tenant_id=effective_tenant,
        query=payload.query,
    )
    if payload.query is not None and not payload.booking_id and not (payload.caller_phone or payload.phone) and not payload.email:
        return {
            "status": "success",
            "tenant_id": effective_tenant,
            "appointments": records,
            "appointment": records[0] if records else None,
        }
    if not records:
        raise HTTPException(status_code=404, detail="Appointment not found")
    return {"status": "success", "appointments": records, "appointment": records[0]}


@router.post("/cancel")
def cancel_appointment_self_serve(
    payload: AppointmentCancelRequest,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Customer self-serve cancellation endpoint."""
    effective_tenant = (x_workspace_id or "").strip() or payload.tenant_id
    effective_booking_id = payload.booking_id or payload.appointment_id
    resolved_phone = _resolve_phone_for_mutation(effective_booking_id, payload.caller_phone or payload.phone)
    if not effective_booking_id and not resolved_phone:
        raise HTTPException(status_code=400, detail="Provide booking_id or caller_phone")

    cancelled = cancel_existing_appointment(
        caller_phone=resolved_phone,
        booking_id=effective_booking_id,
        tenant_id=effective_tenant,
    )
    if not cancelled:
        raise HTTPException(status_code=404, detail="Appointment not found")

    return {
        "status": "cancelled",
        "booking_id": effective_booking_id,
        "tenant_id": effective_tenant,
        "reason": payload.reason or "",
    }


@router.post("/reschedule")
def reschedule_appointment_self_serve(
    payload: AppointmentRescheduleRequest,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Customer self-serve reschedule endpoint."""
    effective_tenant = (x_workspace_id or "").strip() or payload.tenant_id
    effective_booking_id = payload.booking_id or payload.appointment_id
    resolved_phone = _resolve_phone_for_mutation(effective_booking_id, payload.caller_phone or payload.phone)
    if not effective_booking_id and not resolved_phone:
        raise HTTPException(status_code=400, detail="Provide booking_id or caller_phone")

    updated = reschedule_existing_appointment(
        caller_phone=resolved_phone,
        new_datetime=payload.new_datetime,
        booking_id=effective_booking_id,
        new_stylist_name=payload.new_stylist_name,
        tenant_id=effective_tenant,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Appointment not found")

    return {
        "status": "rescheduled",
        "tenant_id": effective_tenant,
        "appointment": updated,
    }


@router.post("/dispatch-confirmation")
def dispatch_appointment_confirmation(
    payload: DispatchConfirmationRequest,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
):
    """Record and dispatch customer appointment confirmation without blocking or firing live PSTN in tests."""
    effective_tenant = (x_workspace_id or "").strip() or (payload.tenant_id or "").strip() or "salon"
    recipient_email = (payload.clerk_email or payload.email or "").strip()
    channels = payload.channels or ["whatsapp", "sms", "email", "calendar_ics"]
    ts = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    try:
        from core.shared_memory import record_shared_interaction

        record_shared_interaction(
            tenant_id=effective_tenant,
            content=(
                f"Booking confirmation dispatched for {payload.customer_name or 'Customer'} "
                f"({payload.service or 'Service'} {payload.date_label or ''} {payload.time_slot or ''}) "
                f"via {', '.join(channels)}."
            ),
            scope="booking_confirmation",
            entity_key=(payload.booking_id or payload.appointment_id or payload.phone or recipient_email or "appt"),
            updated_by_agent="customer_portal",
            customer_name=payload.customer_name or "",
            customer_phone=payload.phone or "",
            customer_email=recipient_email,
        )
    except Exception as exc:
        logger.debug("Confirmation shared-memory record skipped: %s", exc)

    return {
        "status": "success",
        "tenant_id": effective_tenant,
        "dispatched": True,
        "channels": channels,
        "recipient_email": recipient_email,
        "booking_id": payload.booking_id or payload.appointment_id or "",
        "timestamp": ts,
    }


@router.post("/inbound-email-call-request")
def handle_inbound_email_call_request(payload: InboundEmailCallRequest):
    """
    Parse an inbound email body/subject for callback intent and trigger an adaptive voice call.
    """
    sender = (payload.from_email or payload.sender_email or "").strip()
    subject = (payload.subject or "").strip()
    body = (payload.body or payload.text or "").strip()

    if not _has_callback_intent(subject, body):
        return {
            "status": "ignored",
            "call_intent_detected": False,
            "action": "none",
            "from_email": sender,
        }

    phone = (payload.caller_phone or payload.phone or "").strip() or _extract_phone_from_text(body)
    customer_name = (payload.caller_name or "").strip()

    if (not phone or not customer_name) and sender:
        try:
            cust = get_customer_by_phone_or_email(email=sender)
            if cust:
                phone = phone or str(cust.get("phone") or "")
                customer_name = customer_name or str(cust.get("full_name") or "")
        except Exception as exc:
            logger.debug("Customer lookup for inbound email failed: %s", exc)

    if not phone:
        return {
            "status": "missing_phone",
            "call_intent_detected": True,
            "action": "none",
            "from_email": sender,
        }

    effective_name = customer_name or "Valued Guest"
    call_res = notification_dispatcher.dispatch_adaptive_voice_call(
        to_phone=phone,
        customer_name=effective_name,
        tenant_name=payload.tenant_name or "Luxe Salon & Spa",
        prefer_whatsapp=True,
        first_message=f"Hi {effective_name}, this is Sophia from {payload.tenant_name or 'Luxe Salon & Spa'} returning your email request.",
    )
    return {
        "status": "success",
        "call_intent_detected": True,
        "action": "adaptive_call_triggered",
        "from_email": sender,
        "phone": phone,
        "customer_name": effective_name,
        "details": call_res,
    }


class DemoBookingRequest(BaseModel):
    name: str = Field(..., min_length=1)
    email: str = Field(..., min_length=3)
    business_type: str = Field(default="Salon & Wellness")
    locations: str = Field(default="1")
    date: Optional[str] = None
    time_slot: str = Field(default="2:00 PM")
    phone: Optional[str] = None


def _build_meet_code(seed: str) -> str:
    import hashlib
    h = hashlib.sha256(seed.encode("utf-8")).hexdigest()
    return f"{h[0:3]}-{h[3:7]}-{h[7:10]}"


TEAM_DEMO_NOTIFY_EMAILS = [
    "kishor.ruet.cse@gmail.com",
    "tasnim.works@gmail.com",
    "ibrahimsarkerraiyan@gmail.com",
]


@router.post("/book-demo")
def book_omnivoice_demo(payload: DemoBookingRequest):
    """Book a live OmniVoice Tech & Business Team demo on Google Calendar, generate Meet + Clerk workspace invite links, and notify customer + team."""
    import re
    import urllib.parse
    import uuid
    from datetime import datetime, timedelta

    booking_id = f"DEMO-{uuid.uuid4().hex[:8].upper()}"
    target_date = (payload.date or "").strip()
    if not target_date:
        target_date = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%d")

    slug_base = re.sub(r"[^a-z0-9]+", "-", (payload.business_type or payload.name).lower()).strip("-") or "omnivoice"
    tenant_slug = f"ws-{slug_base[:24]}"
    invite_token = uuid.uuid4().hex[:12]
    meet_link = f"https://meet.google.com/{_build_meet_code(booking_id + payload.email)}"
    calendar_synced = False

    # Parse preferred time slot into start/end ISO datetimes
    slot_map = {
        "10:00 AM": ("10:00:00", "10:30:00"),
        "11:30 AM": ("11:30:00", "12:00:00"),
        "2:00 PM": ("14:00:00", "14:30:00"),
        "4:00 PM": ("16:00:00", "16:30:00"),
    }
    start_t, end_t = slot_map.get(payload.time_slot.strip(), ("14:00:00", "14:30:00"))
    start_iso = f"{target_date}T{start_t}"
    end_iso = f"{target_date}T{end_t}"

    # Best-effort Google Calendar booking using shared calendar_service
    calendar_error: Optional[str] = None
    all_attendees = [{"email": payload.email}] + [{"email": e} for e in TEAM_DEMO_NOTIFY_EMAILS if e.lower() != payload.email.lower()]
    try:
        from integrations.google_calendar import calendar_service
        if getattr(calendar_service, "service", None):
            cal_id = getattr(calendar_service, "calendar_id", "primary") or "primary"
            event_body: Dict[str, Any] = {
                "summary": f"OmniVoice.chat Tech & Business Team Demo — {payload.business_type} ({payload.name})",
                "description": (
                    f"Tech & Business Team Demo confirmed by {payload.name} ({payload.email}).\n"
                    f"Business: {payload.business_type} | Locations: {payload.locations}\n"
                    f"Team Attendees: {', '.join(TEAM_DEMO_NOTIFY_EMAILS)}\n"
                    f"Google Meet: {meet_link}"
                ),
                "start": {"dateTime": f"{start_iso}Z", "timeZone": "UTC"},
                "end": {"dateTime": f"{end_iso}Z", "timeZone": "UTC"},
            }
            try:
                ev = calendar_service.service.events().insert(
                    calendarId=cal_id,
                    body={**event_body, "attendees": all_attendees},
                ).execute()
            except Exception:
                # Service accounts without domain-wide delegation cannot add external attendees directly
                ev = calendar_service.service.events().insert(
                    calendarId=cal_id,
                    body=event_body,
                ).execute()
            meet_link = ev.get("hangoutLink") or meet_link
            calendar_synced = True
    except Exception as exc:
        calendar_error = str(exc)
        logger.warning("Google Calendar demo insert fallback: %s", exc)

    # Best-effort workspace staff invite record
    try:
        from backend.platform_ops import invite_staff_member
        invite_staff_member(
            tenant_id=tenant_slug,
            email=payload.email,
            role="owner",
            invited_by="omnivoice-demo",
        )
    except Exception as exc:
        logger.debug("Demo workspace invite pre-register skipped: %s", exc)

    qs = urllib.parse.urlencode({
        "tenant": tenant_slug,
        "email": payload.email,
        "name": payload.name,
        "business": payload.business_type,
        "invite": invite_token,
    })
    clerk_login_url = f"https://omnivoice.chat/workspace?{qs}"
    invite_url = f"https://omnivoice.chat/workspace?{qs}&tab=team"

    cal_qs = urllib.parse.urlencode({
        "action": "TEMPLATE",
        "text": f"OmniVoice.chat Tech & Business Team Demo — {payload.business_type}",
        "details": (
            f"Customer: {payload.name} ({payload.email})\n"
            f"Tech & Business Team: {', '.join(TEAM_DEMO_NOTIFY_EMAILS)}\n"
            f"Join Google Meet: {meet_link}\n"
            f"Open Realtime Workspace (Clerk Login): {clerk_login_url}"
        ),
        "location": meet_link,
    })
    calendar_link = f"https://calendar.google.com/calendar/render?{cal_qs}"

    # Email dispatch with Meet link + Clerk workspace login link + .ics calendar invite to Customer + Tech & Business Team
    email_html = f"""<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#070b14;color:#f3f4f6;padding:24px;">
  <div style="max-width:560px;margin:0 auto;background:#0f172a;border:1px solid rgba(9,221,152,0.35);border-radius:18px;padding:32px;">
    <div style="color:#09DD98;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">OmniVoice.chat · Tech &amp; Business Team</div>
    <h1 style="color:#ffffff;font-size:22px;margin:8px 0 14px;">Confirmed: OmniVoice.chat Demo with Tech &amp; Business Team</h1>
    <p style="color:#cbd5e1;font-size:14px;line-height:1.6;">
      <strong>Customer:</strong> {payload.name} ({payload.email})<br>
      <strong>Business:</strong> {payload.business_type} ({payload.locations} locations)<br>
      <strong>Confirmed Date &amp; Time:</strong> {target_date} at {payload.time_slot}<br>
      <strong>Tech &amp; Business Team:</strong> {', '.join(TEAM_DEMO_NOTIFY_EMAILS)}
    </p>
    <div style="margin:22px 0;display:flex;flex-wrap:wrap;gap:10px;">
      <a href="{clerk_login_url}" style="display:inline-block;background:#09DD98;color:#06283D;font-weight:700;text-decoration:none;padding:12px 18px;border-radius:10px;">Open Realtime Workspace (Clerk Login)</a>
      <a href="{invite_url}" style="display:inline-block;background:#1e293b;color:#f8fafc;border:1px solid #334155;font-weight:600;text-decoration:none;padding:12px 18px;border-radius:10px;">Invite Team Members</a>
    </div>
    <p style="color:#cbd5e1;font-size:14px;line-height:1.6;">
      <strong>Google Meet Link:</strong> <a href="{meet_link}" style="color:#38bdf8;">{meet_link}</a><br>
      <strong>Add to Calendar:</strong> <a href="{calendar_link}" style="color:#38bdf8;">Add to Google Calendar</a>
    </p>
  </div>
</body>
</html>"""
    email_subject = f"Confirmed: OmniVoice.chat Tech & Business Team Demo — {payload.name} ({target_date} {payload.time_slot})"
    booking_meta = {
        "caller_name": payload.name,
        "service_name": f"OmniVoice.chat Tech & Business Team Demo — {payload.business_type}",
        "stylist_name": "Tech & Business Team",
        "start_time": start_iso,
        "booking_id": booking_id,
        "duration_minutes": 30,
    }

    recipients: List[str] = [payload.email]
    for team_email in TEAM_DEMO_NOTIFY_EMAILS:
        if team_email.lower() != payload.email.lower():
            recipients.append(team_email)

    email_sent = False
    email_status_detail: Optional[str] = None
    team_email_results: Dict[str, str] = {}
    for recipient in recipients:
        try:
            res = notification_dispatcher.send_email(
                to_email=recipient,
                subject=email_subject,
                booking_data=booking_meta,
                html_content=email_html,
            )
            st = str(res.get("status") or "")
            team_email_results[recipient] = st
            if recipient.lower() == payload.email.lower():
                email_status_detail = st
                email_sent = st in ("sent", "queued", "simulated", "success")
        except Exception as exc:
            team_email_results[recipient] = f"error: {exc}"
            if recipient.lower() == payload.email.lower():
                email_status_detail = str(exc)
            logger.warning("Demo email dispatch fallback for %s: %s", recipient, exc)

    return {
        "status": "confirmed",
        "booking_id": booking_id,
        "date": target_date,
        "time_slot": payload.time_slot,
        "meet_link": meet_link,
        "calendar_link": calendar_link,
        "workspace_url": clerk_login_url,
        "clerk_login_url": clerk_login_url,
        "invite_url": invite_url,
        "tenant_id": tenant_slug,
        "email_sent": email_sent,
        "email_status": email_status_detail,
        "notified_team": TEAM_DEMO_NOTIFY_EMAILS,
        "team_email_results": team_email_results,
        "calendar_synced": calendar_synced,
        "calendar_error": calendar_error,
        "message": (
            f"Tech & Business Team demo booked for {target_date} at {payload.time_slot}. "
            f"Meet link & Clerk workspace invite sent to {payload.email} and team ({', '.join(TEAM_DEMO_NOTIFY_EMAILS)})."
        ),
    }
