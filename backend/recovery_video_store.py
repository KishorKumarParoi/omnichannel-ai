"""Tenant-scoped customer recovery cases and private personalized video storage (Issue #39)."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlencode

from fastapi import HTTPException

from backend.call_report_store import (
    find_verified_call_report,
    list_verified_call_reports,
    list_workspace_call_reports,
)
from backend.database import DBConnectionContext, get_sqlite_path, init_db, is_postgres, is_serverless
from core.notifications import notification_dispatcher


ALLOWED_VIDEO_MIMES: dict[str, set[str]] = {
    "video/mp4": {".mp4", ".m4v"},
    "video/webm": {".webm"},
    "video/quicktime": {".mov"},
}

VALID_CLASSIFICATIONS = {"dissatisfied", "needs_review", "resolved", "false_positive"}
VALID_ORIGINS = {"explicit", "ai_inference"}
VALID_DELIVERY_STATES = {"draft", "queued", "failed", "delivered"}

_ISO_BMFF_BRANDS = {b"ftyp", b"moov", b"mdat", b"wide", b"free", b"skip", b"pnot"}
_WEBM_EBML_MAGIC = b"\x1a\x45\xdf\xa3"

_INITIALIZED_TARGETS: set[str] = set()

# Test-injectable hooks so automated tests never touch live S3/R2 or SMTP/Resend networks
EmailDispatchFn = Callable[[dict[str, Any]], dict[str, Any]]
_EMAIL_DISPATCH_OVERRIDE: EmailDispatchFn | None = None
_S3_CLIENT_FACTORY: Callable[[], Any] | None = None


def set_recovery_email_adapter_for_testing(adapter: EmailDispatchFn | None) -> None:
    global _EMAIL_DISPATCH_OVERRIDE
    _EMAIL_DISPATCH_OVERRIDE = adapter


def set_s3_client_factory_for_testing(factory: Callable[[], Any] | None) -> None:
    global _S3_CLIENT_FACTORY
    _S3_CLIENT_FACTORY = factory


def _repo_root() -> Path:
    return Path(__file__).resolve().parent.parent


def _forbidden_public_roots() -> tuple[Path, ...]:
    root = _repo_root()
    return (
        (root / "web").resolve(),
        (root / "public").resolve(),
        (root / "workspace-ui").resolve(),
        (root / "company-landing-page").resolve(),
        (root / "omnivoice-launch").resolve(),
    )


def _private_video_dir() -> Path:
    configured = os.getenv("OMNI_RECOVERY_VIDEO_PRIVATE_DIR", "").strip()
    if configured:
        target = Path(configured).expanduser().resolve()
    elif is_serverless():
        target = Path("/tmp/omni_private_recovery_videos").resolve()
    else:
        target = (_repo_root() / ".private_storage" / "recovery_videos").resolve()

    for pub_root in _forbidden_public_roots():
        if target == pub_root or pub_root in target.parents:
            raise HTTPException(
                status_code=503,
                detail="Recovery video storage directory must not reside inside a public or static root",
            )
    target.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        os.chmod(target, 0o700)
    except OSError:
        pass
    return target


def _signing_key() -> bytes:
    raw = os.getenv("OMNI_RECOVERY_VIDEO_SIGNING_KEY", "").encode("utf-8")
    if len(raw) < 32:
        raise HTTPException(503, "Recovery video signing key is not configured (minimum 32 bytes)")
    return raw


def _max_video_bytes() -> int:
    raw = os.getenv("OMNI_RECOVERY_VIDEO_MAX_BYTES", "").strip()
    if not raw:
        return 25 * 1024 * 1024  # 25 MiB default
    try:
        val = int(raw)
    except ValueError:
        raise HTTPException(503, "Invalid OMNI_RECOVERY_VIDEO_MAX_BYTES configuration") from None
    if val < 1 or val > 200 * 1024 * 1024:
        raise HTTPException(503, "OMNI_RECOVERY_VIDEO_MAX_BYTES out of allowed bounds")
    return val


def _retention_seconds() -> int:
    raw = os.getenv("OMNI_RECOVERY_VIDEO_RETENTION_SECONDS", "").strip()
    if not raw:
        return 7 * 86400  # 7 days default
    try:
        val = int(raw)
    except ValueError:
        raise HTTPException(503, "Invalid OMNI_RECOVERY_VIDEO_RETENTION_SECONDS configuration") from None
    if val < 60 or val > 90 * 86400:
        raise HTTPException(503, "OMNI_RECOVERY_VIDEO_RETENTION_SECONDS must be between 60s and 90 days")
    return val


def _max_link_ttl_seconds() -> int:
    raw = os.getenv("OMNI_RECOVERY_VIDEO_LINK_MAX_TTL_SECONDS", "").strip()
    if not raw:
        return 72 * 3600  # 72 hours default
    try:
        val = int(raw)
    except ValueError:
        return 72 * 3600
    return max(60, min(val, 30 * 86400))


def _target_cache_key() -> str:
    if is_postgres():
        from backend.database import get_database_url
        return f"pg:{get_database_url()}"
    return f"sqlite:{os.path.abspath(get_sqlite_path())}"


def ensure_recovery_schema() -> None:
    target_key = _target_cache_key()
    if not is_postgres():
        sqlite_path = get_sqlite_path()
        if sqlite_path != ":memory:" and not os.path.exists(sqlite_path):
            _INITIALIZED_TARGETS.discard(target_key)
    if target_key in _INITIALIZED_TARGETS:
        return

    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS recovery_report_overrides (
                tenant_id TEXT NOT NULL,
                call_id TEXT NOT NULL,
                dissatisfaction_origin TEXT NOT NULL,
                classification TEXT NOT NULL,
                override_reason TEXT NOT NULL DEFAULT '',
                overridden_by TEXT NOT NULL DEFAULT '',
                takeover_active INTEGER NOT NULL DEFAULT 0,
                takeover_owner TEXT NOT NULL DEFAULT '',
                takeover_notes TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL,
                PRIMARY KEY (tenant_id, call_id)
            )
            """
        )
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS recovery_cases (
                case_id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                call_id TEXT NOT NULL,
                customer_name TEXT NOT NULL,
                customer_email TEXT NOT NULL DEFAULT '',
                customer_phone TEXT NOT NULL DEFAULT '',
                service_name TEXT NOT NULL DEFAULT '',
                appointment_id TEXT NOT NULL DEFAULT '',
                appointment_at TEXT NOT NULL DEFAULT '',
                feedback TEXT NOT NULL DEFAULT '',
                dissatisfaction_origin TEXT NOT NULL,
                classification TEXT NOT NULL,
                classification_source TEXT NOT NULL DEFAULT 'provider_analysis',
                override_reason TEXT NOT NULL DEFAULT '',
                overridden_by TEXT NOT NULL DEFAULT '',
                takeover_active INTEGER NOT NULL DEFAULT 0,
                takeover_owner TEXT NOT NULL DEFAULT '',
                takeover_notes TEXT NOT NULL DEFAULT '',
                automated_outreach_paused INTEGER NOT NULL DEFAULT 0,
                delivery_state TEXT NOT NULL DEFAULT 'draft',
                delivery_error TEXT NOT NULL DEFAULT '',
                provider_message_id TEXT NOT NULL DEFAULT '',
                active_video_id TEXT,
                queued_at TEXT,
                delivered_at TEXT,
                failed_at TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE (tenant_id, call_id)
            )
            """
        )
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS recovery_videos (
                video_id TEXT PRIMARY KEY,
                case_id TEXT NOT NULL,
                tenant_id TEXT NOT NULL,
                original_filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                extension TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                sha256_hex TEXT NOT NULL,
                storage_backend TEXT NOT NULL,
                storage_key TEXT NOT NULL,
                token_version INTEGER NOT NULL DEFAULT 1,
                retention_expires_at TEXT NOT NULL,
                revoked_at TEXT,
                revoked_by TEXT,
                purged_at TEXT,
                created_by TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
    _INITIALIZED_TARGETS.add(target_key)


def classify_call_report(report: dict[str, Any], override: dict[str, Any] | None = None) -> dict[str, Any]:
    """Distinguish explicit customer dissatisfaction from AI inference, honoring staff overrides."""
    structured = report.get("structured_data") if isinstance(report.get("structured_data"), dict) else {}
    sentiment = str(report.get("sentiment") or "unknown").strip()
    outcome = str(report.get("call_outcome") or "unknown").strip()

    explicit_markers = (
        structured.get("dissatisfaction_origin") == "explicit"
        or structured.get("dissatisfaction_source") == "explicit"
        or structured.get("sentiment_source") == "customer_explicit"
        or structured.get("explicit_complaint") is True
        or structured.get("complaint_reported") is True
        or bool(isinstance(structured.get("customer_complaint"), str) and structured.get("customer_complaint").strip())
        or outcome.casefold() in {"complaint", "refund_requested"}
    )

    ai_markers = (
        sentiment.casefold() in {"negative", "frustrated", "angry", "upset", "dissatisfied"}
        or outcome.casefold() in {"escalated", "disputed"}
        or structured.get("escalation_needed") is True
        or structured.get("dissatisfaction_origin") == "ai_inference"
        or structured.get("dissatisfaction_source") == "ai_inference"
    )

    if explicit_markers:
        origin = "explicit"
        sentiment_source = "customer_explicit"
        classification = "dissatisfied"
    elif ai_markers:
        origin = "ai_inference"
        sentiment_source = "ai_inference"
        classification = "needs_review"
    else:
        origin = "ai_inference"
        sentiment_source = "provider_analysis"
        classification = "resolved"

    feedback = (
        (structured.get("customer_complaint") if isinstance(structured.get("customer_complaint"), str) else "")
        or (structured.get("customer_feedback") if isinstance(structured.get("customer_feedback"), str) else "")
        or str(report.get("summary") or "").strip()
    )

    takeover_active = False
    takeover_owner = ""
    override_reason = ""
    overridden_by = ""

    if override:
        if override.get("dissatisfaction_origin") in VALID_ORIGINS:
            origin = override["dissatisfaction_origin"]
        if override.get("classification") in VALID_CLASSIFICATIONS:
            classification = override["classification"]
            sentiment_source = "staff_override"
        override_reason = str(override.get("override_reason") or "")
        overridden_by = str(override.get("overridden_by") or "")
        takeover_active = bool(override.get("takeover_active"))
        takeover_owner = str(override.get("takeover_owner") or "")

    is_dissatisfied = classification in {"dissatisfied", "needs_review"}
    if takeover_active:
        next_action = "staff_assigned_follow_up"
    elif classification == "dissatisfied":
        next_action = "immediate_owner_recovery"
    elif classification == "needs_review":
        next_action = "verify_ai_inference_and_follow_up"
    else:
        next_action = "none"

    return {
        "dissatisfaction_origin": origin,
        "sentiment_source": sentiment_source,
        "classification": classification,
        "is_dissatisfied": is_dissatisfied,
        "feedback": feedback,
        "recommended_next_action": next_action,
        "takeover_active": takeover_active,
        "takeover_owner": takeover_owner,
        "override_reason": override_reason,
        "overridden_by": overridden_by,
    }


def _resolve_customer_and_appointment(tenant_id: str, report: dict[str, Any]) -> dict[str, str]:
    structured = report.get("structured_data") if isinstance(report.get("structured_data"), dict) else {}
    email = str(report.get("caller_email") or structured.get("caller_email") or "").strip().lower()
    phone = str(report.get("caller_phone") or structured.get("caller_phone") or "").strip()
    name = str(report.get("caller_name") or structured.get("caller_name") or "Guest").strip() or "Guest"
    service = str(report.get("service_name") or structured.get("service_name") or "Unspecified service").strip()
    appt_id = str(structured.get("appointment_id") or "").strip()
    appt_at = str(structured.get("appointment_at") or "").strip()

    digits = "".join(ch for ch in phone if ch.isdigit())
    phone_suffix = digits[-10:] if len(digits) >= 10 else ""

    with DBConnectionContext() as db:
        if appt_id:
            db.execute(
                "SELECT * FROM appointments WHERE tenant_id = ? AND id = ? LIMIT 1",
                (tenant_id, appt_id),
            )
            appt = db.fetchone()
            if appt:
                appt_at = appt_at or str(appt.get("start_time") or "")
                email = email or str(appt.get("caller_email") or "").strip().lower()
                service = service if service != "Unspecified service" else str(appt.get("service_name") or service)
            else:
                appt_id = ""

        if not appt_id and (email or phone_suffix):
            if email:
                db.execute(
                    """
                    SELECT * FROM appointments
                    WHERE tenant_id = ? AND LOWER(COALESCE(caller_email, '')) = ?
                    ORDER BY start_time DESC LIMIT 1
                    """,
                    (tenant_id, email),
                )
                appt = db.fetchone()
            else:
                appt = None
            if not appt and phone_suffix:
                db.execute(
                    """
                    SELECT * FROM appointments
                    WHERE tenant_id = ? AND caller_phone LIKE ?
                    ORDER BY start_time DESC LIMIT 1
                    """,
                    (tenant_id, f"%{phone_suffix}%"),
                )
                appt = db.fetchone()
            if appt:
                appt_id = str(appt.get("id") or "")
                appt_at = appt_at or str(appt.get("start_time") or "")
                email = email or str(appt.get("caller_email") or "").strip().lower()

        if not email and phone_suffix:
            db.execute(
                """
                SELECT email, full_name FROM customers
                WHERE tenant_id = ? AND phone LIKE ? AND email IS NOT NULL AND email != ''
                LIMIT 1
                """,
                (tenant_id, f"%{phone_suffix}%"),
            )
            cust = db.fetchone()
            if cust:
                email = str(cust.get("email") or "").strip().lower()
                if name == "Guest" and cust.get("full_name"):
                    name = str(cust["full_name"])

    return {
        "customer_name": name,
        "customer_email": email,
        "customer_phone": phone,
        "service_name": service,
        "appointment_id": appt_id,
        "appointment_at": appt_at,
    }


def list_enriched_call_reports(tenant_id: str, limit: int = 25) -> list[dict[str, Any]]:
    ensure_recovery_schema()
    if len(os.getenv("OMNI_VAPI_REPORT_STORAGE_KEY", "").encode()) >= 32:
        reports = list_verified_call_reports(tenant_id=tenant_id, limit=limit)
    else:
        reports = list_workspace_call_reports(tenant_id=tenant_id, limit=limit)
    if not reports:
        return []

    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM recovery_report_overrides WHERE tenant_id = ?",
            (tenant_id,),
        )
        overrides = {row["call_id"]: row for row in db.fetchall()}
        db.execute(
            "SELECT call_id, case_id, classification, dissatisfaction_origin, takeover_active, takeover_owner FROM recovery_cases WHERE tenant_id = ?",
            (tenant_id,),
        )
        cases = {row["call_id"]: row for row in db.fetchall()}

    enriched: list[dict[str, Any]] = []
    for row in reports:
        call_id = row["call_id"]
        override = overrides.get(call_id) or cases.get(call_id)
        cls_info = classify_call_report(row, override)
        linked = _resolve_customer_and_appointment(tenant_id, row)
        case_row = cases.get(call_id)
        enriched.append(
            {
                "call_id": call_id,
                "tenant_id": tenant_id,
                "case_id": case_row["case_id"] if case_row else None,
                "caller_name": linked["customer_name"],
                "service_inquired": linked["service_name"],
                "appointment_id": linked["appointment_id"] or None,
                "appointment_at": linked["appointment_at"] or row.get("created_at"),
                "feedback": cls_info["feedback"],
                "source": (
                    "customer_statement"
                    if cls_info["dissatisfaction_origin"] == "explicit"
                    else "provider_transcript_analysis"
                ),
                "sentiment": row.get("sentiment") or "unknown",
                "sentiment_source": cls_info["sentiment_source"],
                "dissatisfaction_origin": cls_info["dissatisfaction_origin"],
                "outcome": row.get("call_outcome") or "unknown",
                "duration_seconds": row.get("duration_seconds"),
                "timestamp": row.get("created_at"),
                "needs_follow_up": cls_info["is_dissatisfied"],
                "staff_classification": cls_info["classification"],
                "recommended_next_action": cls_info["recommended_next_action"],
                "staff_takeover": cls_info["takeover_active"],
                "takeover_owner": cls_info["takeover_owner"] or None,
            }
        )
    return enriched


def _format_case_dict(case_row: dict[str, Any], video_row: dict[str, Any] | None = None) -> dict[str, Any]:
    video_revoked = False
    video_filename = None
    video_mime = None
    video_size_bytes = None
    video_expires_at = None
    video_id = None

    if video_row:
        video_id = video_row["video_id"]
        video_filename = video_row["original_filename"]
        video_mime = video_row["mime_type"]
        video_size_bytes = int(video_row["size_bytes"])
        video_expires_at = video_row["retention_expires_at"]
        video_revoked = bool(video_row.get("revoked_at") or video_row.get("purged_at"))

    return {
        "case_id": case_row["case_id"],
        "tenant_id": case_row["tenant_id"],
        "call_id": case_row["call_id"],
        "customer_name": case_row["customer_name"],
        "customer_email": case_row["customer_email"],
        "service_name": case_row["service_name"],
        "appointment_id": case_row["appointment_id"] or None,
        "appointment_at": case_row["appointment_at"],
        "feedback": case_row["feedback"],
        "dissatisfaction_origin": case_row["dissatisfaction_origin"],
        "classification": case_row["classification"],
        "classification_source": case_row["classification_source"],
        "override_reason": case_row["override_reason"] or None,
        "overridden_by": case_row["overridden_by"] or None,
        "takeover_active": bool(case_row["takeover_active"]),
        "takeover_owner": case_row["takeover_owner"] or None,
        "takeover_notes": case_row["takeover_notes"] or None,
        "automated_outreach_paused": bool(case_row["automated_outreach_paused"]),
        "delivery_state": case_row["delivery_state"],
        "delivery_error": case_row["delivery_error"] or None,
        "provider_message_id": case_row["provider_message_id"] or None,
        "video_id": video_id,
        "video_filename": video_filename,
        "video_mime": video_mime,
        "video_size_bytes": video_size_bytes,
        "video_expires_at": video_expires_at,
        "video_revoked": video_revoked,
        "queued_at": case_row.get("queued_at"),
        "delivered_at": case_row.get("delivered_at"),
        "failed_at": case_row.get("failed_at"),
        "created_at": case_row["created_at"],
        "updated_at": case_row["updated_at"],
    }


def _load_case_with_video(db: DBConnectionContext, tenant_id: str, case_id: str) -> tuple[dict[str, Any], dict[str, Any] | None]:
    db.execute(
        "SELECT * FROM recovery_cases WHERE tenant_id = ? AND case_id = ? LIMIT 1",
        (tenant_id, case_id),
    )
    case_row = db.fetchone()
    if not case_row:
        raise HTTPException(status_code=404, detail="Recovery case not found")
    video_row = None
    if case_row.get("active_video_id"):
        db.execute(
            "SELECT * FROM recovery_videos WHERE tenant_id = ? AND video_id = ? LIMIT 1",
            (tenant_id, case_row["active_video_id"]),
        )
        video_row = db.fetchone()
    return case_row, video_row


def open_recovery_case(
    *,
    tenant_id: str,
    call_id: str,
    classification_override: str | None = None,
    dissatisfaction_origin_override: str | None = None,
    override_reason: str = "",
    actor: str = "owner",
) -> dict[str, Any]:
    ensure_recovery_schema()
    report = find_verified_call_report(tenant_id=tenant_id, call_id=call_id)
    if not report:
        raise HTTPException(status_code=404, detail="Verified call report not found")

    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM recovery_cases WHERE tenant_id = ? AND call_id = ? LIMIT 1",
            (tenant_id, call_id),
        )
        existing = db.fetchone()
        if existing:
            _, video_row = _load_case_with_video(db, tenant_id, existing["case_id"])
            return _format_case_dict(existing, video_row)

        db.execute(
            "SELECT * FROM recovery_report_overrides WHERE tenant_id = ? AND call_id = ? LIMIT 1",
            (tenant_id, call_id),
        )
        stored_override = db.fetchone()

    override_dict = dict(stored_override) if stored_override else {}
    if classification_override:
        if classification_override not in VALID_CLASSIFICATIONS:
            raise HTTPException(status_code=422, detail="Invalid classification value")
        override_dict["classification"] = classification_override
        override_dict["override_reason"] = override_reason
        override_dict["overridden_by"] = actor
    if dissatisfaction_origin_override:
        if dissatisfaction_origin_override not in VALID_ORIGINS:
            raise HTTPException(status_code=422, detail="Invalid dissatisfaction_origin value")
        override_dict["dissatisfaction_origin"] = dissatisfaction_origin_override

    cls_info = classify_call_report(report, override_dict if override_dict else None)
    if not cls_info["is_dissatisfied"]:
        raise HTTPException(
            status_code=422,
            detail="Recovery cases can only be opened for dissatisfied call reports",
        )

    linked = _resolve_customer_and_appointment(tenant_id, report)
    now_iso = datetime.now(timezone.utc).isoformat()
    case_id = f"rcase_{secrets.token_hex(10)}"

    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO recovery_cases (
                case_id, tenant_id, call_id, customer_name, customer_email,
                customer_phone, service_name, appointment_id, appointment_at,
                feedback, dissatisfaction_origin, classification, classification_source,
                override_reason, overridden_by, takeover_active, takeover_owner,
                takeover_notes, automated_outreach_paused, delivery_state,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)
            """,
            (
                case_id,
                tenant_id,
                call_id,
                linked["customer_name"],
                linked["customer_email"],
                linked["customer_phone"],
                linked["service_name"],
                linked["appointment_id"],
                linked["appointment_at"],
                cls_info["feedback"],
                cls_info["dissatisfaction_origin"],
                cls_info["classification"],
                cls_info["sentiment_source"],
                cls_info["override_reason"],
                cls_info["overridden_by"],
                1 if cls_info["takeover_active"] else 0,
                cls_info["takeover_owner"],
                str(override_dict.get("takeover_notes") or ""),
                1 if cls_info["takeover_active"] else 0,
                now_iso,
                now_iso,
            ),
        )
        case_row, video_row = _load_case_with_video(db, tenant_id, case_id)
        return _format_case_dict(case_row, video_row)


def get_recovery_case(tenant_id: str, case_id: str) -> dict[str, Any]:
    ensure_recovery_schema()
    with DBConnectionContext() as db:
        case_row, video_row = _load_case_with_video(db, tenant_id, case_id)
        return _format_case_dict(case_row, video_row)


def list_recovery_cases(
    tenant_id: str,
    *,
    delivery_state: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    ensure_recovery_schema()
    with DBConnectionContext() as db:
        if delivery_state:
            if delivery_state not in VALID_DELIVERY_STATES:
                raise HTTPException(status_code=422, detail="Invalid delivery_state filter")
            db.execute(
                """
                SELECT * FROM recovery_cases
                WHERE tenant_id = ? AND delivery_state = ?
                ORDER BY updated_at DESC LIMIT ?
                """,
                (tenant_id, delivery_state, limit),
            )
        else:
            db.execute(
                "SELECT * FROM recovery_cases WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT ?",
                (tenant_id, limit),
            )
        cases = db.fetchall()
        video_ids = [c["active_video_id"] for c in cases if c.get("active_video_id")]
        videos_by_id: dict[str, dict[str, Any]] = {}
        for vid in video_ids:
            db.execute(
                "SELECT * FROM recovery_videos WHERE tenant_id = ? AND video_id = ? LIMIT 1",
                (tenant_id, vid),
            )
            vrow = db.fetchone()
            if vrow:
                videos_by_id[vid] = vrow
    return [_format_case_dict(c, videos_by_id.get(c.get("active_video_id") or "")) for c in cases]


def override_case_classification(
    *,
    tenant_id: str,
    case_id: str,
    classification: str,
    dissatisfaction_origin: str | None = None,
    reason: str = "",
    actor: str = "staff",
) -> dict[str, Any]:
    ensure_recovery_schema()
    if classification not in VALID_CLASSIFICATIONS:
        raise HTTPException(status_code=422, detail="Invalid classification")
    if dissatisfaction_origin is not None and dissatisfaction_origin not in VALID_ORIGINS:
        raise HTTPException(status_code=422, detail="Invalid dissatisfaction_origin")

    now_iso = datetime.now(timezone.utc).isoformat()
    with DBConnectionContext() as db:
        case_row, _ = _load_case_with_video(db, tenant_id, case_id)
        new_origin = dissatisfaction_origin or case_row["dissatisfaction_origin"]
        db.execute(
            """
            UPDATE recovery_cases
            SET classification = ?,
                dissatisfaction_origin = ?,
                classification_source = 'staff_override',
                override_reason = ?,
                overridden_by = ?,
                updated_at = ?
            WHERE tenant_id = ? AND case_id = ?
            """,
            (classification, new_origin, reason.strip(), actor.strip(), now_iso, tenant_id, case_id),
        )
        db.execute(
            """
            INSERT INTO recovery_report_overrides (
                tenant_id, call_id, dissatisfaction_origin, classification,
                override_reason, overridden_by, takeover_active, takeover_owner,
                takeover_notes, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (tenant_id, call_id) DO UPDATE SET
                dissatisfaction_origin = excluded.dissatisfaction_origin,
                classification = excluded.classification,
                override_reason = excluded.override_reason,
                overridden_by = excluded.overridden_by,
                updated_at = excluded.updated_at
            """,
            (
                tenant_id,
                case_row["call_id"],
                new_origin,
                classification,
                reason.strip(),
                actor.strip(),
                int(case_row["takeover_active"]),
                case_row["takeover_owner"],
                case_row["takeover_notes"],
                now_iso,
            ),
        )
        updated_case, video_row = _load_case_with_video(db, tenant_id, case_id)
        return _format_case_dict(updated_case, video_row)


def override_report_classification(
    *,
    tenant_id: str,
    call_id: str,
    classification: str,
    dissatisfaction_origin: str | None = None,
    reason: str = "",
    actor: str = "staff",
) -> dict[str, Any]:
    ensure_recovery_schema()
    if classification not in VALID_CLASSIFICATIONS:
        raise HTTPException(status_code=422, detail="Invalid classification")
    if dissatisfaction_origin is not None and dissatisfaction_origin not in VALID_ORIGINS:
        raise HTTPException(status_code=422, detail="Invalid dissatisfaction_origin")

    report = find_verified_call_report(tenant_id=tenant_id, call_id=call_id)
    if not report:
        raise HTTPException(status_code=404, detail="Verified call report not found")

    base_cls = classify_call_report(report)
    new_origin = dissatisfaction_origin or base_cls["dissatisfaction_origin"]
    now_iso = datetime.now(timezone.utc).isoformat()

    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO recovery_report_overrides (
                tenant_id, call_id, dissatisfaction_origin, classification,
                override_reason, overridden_by, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (tenant_id, call_id) DO UPDATE SET
                dissatisfaction_origin = excluded.dissatisfaction_origin,
                classification = excluded.classification,
                override_reason = excluded.override_reason,
                overridden_by = excluded.overridden_by,
                updated_at = excluded.updated_at
            """,
            (tenant_id, call_id, new_origin, classification, reason.strip(), actor.strip(), now_iso),
        )
        db.execute(
            """
            UPDATE recovery_cases
            SET classification = ?,
                dissatisfaction_origin = ?,
                classification_source = 'staff_override',
                override_reason = ?,
                overridden_by = ?,
                updated_at = ?
            WHERE tenant_id = ? AND call_id = ?
            """,
            (classification, new_origin, reason.strip(), actor.strip(), now_iso, tenant_id, call_id),
        )
        db.execute(
            "SELECT * FROM recovery_report_overrides WHERE tenant_id = ? AND call_id = ? LIMIT 1",
            (tenant_id, call_id),
        )
        override_row = db.fetchone()

    return {"call_id": call_id, "tenant_id": tenant_id, **classify_call_report(report, override_row)}


def set_case_takeover(
    *,
    tenant_id: str,
    case_id: str,
    active: bool,
    owner_name: str,
    notes: str = "",
) -> dict[str, Any]:
    ensure_recovery_schema()
    cleaned_owner = owner_name.strip() if active else ""
    if active and not cleaned_owner:
        raise HTTPException(status_code=422, detail="owner_name is required when activating staff takeover")

    now_iso = datetime.now(timezone.utc).isoformat()
    with DBConnectionContext() as db:
        case_row, _ = _load_case_with_video(db, tenant_id, case_id)
        db.execute(
            """
            UPDATE recovery_cases
            SET takeover_active = ?,
                takeover_owner = ?,
                takeover_notes = ?,
                automated_outreach_paused = ?,
                updated_at = ?
            WHERE tenant_id = ? AND case_id = ?
            """,
            (
                1 if active else 0,
                cleaned_owner,
                notes.strip(),
                1 if active else 0,
                now_iso,
                tenant_id,
                case_id,
            ),
        )
        db.execute(
            """
            INSERT INTO recovery_report_overrides (
                tenant_id, call_id, dissatisfaction_origin, classification,
                override_reason, overridden_by, takeover_active, takeover_owner,
                takeover_notes, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (tenant_id, call_id) DO UPDATE SET
                takeover_active = excluded.takeover_active,
                takeover_owner = excluded.takeover_owner,
                takeover_notes = excluded.takeover_notes,
                updated_at = excluded.updated_at
            """,
            (
                tenant_id,
                case_row["call_id"],
                case_row["dissatisfaction_origin"],
                case_row["classification"],
                case_row["override_reason"],
                case_row["overridden_by"],
                1 if active else 0,
                cleaned_owner,
                notes.strip(),
                now_iso,
            ),
        )
        updated_case, video_row = _load_case_with_video(db, tenant_id, case_id)
        return _format_case_dict(updated_case, video_row)


def _validate_video_format_and_magic(filename: str, content_type: str, data: bytes) -> tuple[str, str, str]:
    raw_name = os.path.basename(filename.strip())
    if not raw_name or ".." in filename or "/" in filename or "\\" in filename or "\x00" in filename:
        raise HTTPException(status_code=415, detail="Invalid video filename")

    base_mime = content_type.split(";", 1)[0].strip().lower()
    allowed_exts = ALLOWED_VIDEO_MIMES.get(base_mime)
    if not allowed_exts:
        raise HTTPException(
            status_code=415,
            detail="Unsupported video MIME type; allowed: video/mp4, video/webm, video/quicktime",
        )

    ext = Path(raw_name).suffix.lower()
    if ext not in allowed_exts:
        raise HTTPException(
            status_code=415,
            detail=f"File extension '{ext or '<none>'}' is not permitted for MIME '{base_mime}'",
        )

    if base_mime == "video/webm":
        if len(data) < 4 or data[:4] != _WEBM_EBML_MAGIC:
            raise HTTPException(status_code=415, detail="File header does not match WebM container format")
    else:
        if len(data) < 12 or data[4:8] not in _ISO_BMFF_BRANDS:
            raise HTTPException(
                status_code=415,
                detail="File header does not match ISO BMFF MP4/QuickTime container format",
            )

    safe_display_name = "".join(
        ch for ch in raw_name if ch.isalnum() or ch in "._-"
    )[:96] or f"recovery{ext}"
    return safe_display_name, base_mime, ext


def _get_s3_client_and_bucket(backend_name: str) -> tuple[Any, str]:
    bucket = os.getenv("OMNI_RECOVERY_S3_BUCKET", "").strip()
    if not bucket:
        raise HTTPException(status_code=503, detail=f"Private {backend_name.upper()} bucket is not configured")
    if _S3_CLIENT_FACTORY is not None:
        return _S3_CLIENT_FACTORY(), bucket

    import boto3

    endpoint = os.getenv("OMNI_RECOVERY_S3_ENDPOINT_URL", "").strip() or None
    region = os.getenv("OMNI_RECOVERY_S3_REGION", "auto" if backend_name == "r2" else "us-east-1").strip()
    access_key = os.getenv("OMNI_RECOVERY_S3_ACCESS_KEY_ID", "").strip() or None
    secret_key = os.getenv("OMNI_RECOVERY_S3_SECRET_ACCESS_KEY", "").strip() or None
    client = boto3.client(
        "s3",
        endpoint_url=endpoint,
        region_name=region,
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
    )
    return client, bucket


def _write_private_blob(tenant_id: str, video_id: str, ext: str, mime_type: str, data: bytes) -> tuple[str, str]:
    backend_mode = os.getenv("OMNI_RECOVERY_VIDEO_STORAGE_BACKEND", "local").strip().lower()
    tenant_digest = hashlib.sha256(tenant_id.encode("utf-8")).hexdigest()[:24]

    if backend_mode in {"s3", "r2"}:
        client, bucket = _get_s3_client_and_bucket(backend_mode)
        object_key = f"private/recovery-videos/{tenant_digest}/{video_id}{ext}"
        client.put_object(
            Bucket=bucket,
            Key=object_key,
            Body=data,
            ContentType=mime_type,
        )
        return backend_mode, object_key

    if backend_mode != "local":
        raise HTTPException(status_code=503, detail="Unsupported OMNI_RECOVERY_VIDEO_STORAGE_BACKEND")

    base_dir = _private_video_dir()
    tenant_dir = (base_dir / tenant_digest).resolve()
    if base_dir not in tenant_dir.parents:
        raise HTTPException(status_code=503, detail="Invalid private storage tenant path")
    tenant_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    file_path = (tenant_dir / f"{video_id}{ext}").resolve()
    if tenant_dir not in file_path.parents:
        raise HTTPException(status_code=503, detail="Invalid private storage file path")

    fd = os.open(str(file_path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, data)
    finally:
        os.close(fd)
    return "local_private", f"{tenant_digest}/{video_id}{ext}"


def _read_private_blob(storage_backend: str, storage_key: str) -> bytes:
    if storage_backend in {"s3", "r2"}:
        client, bucket = _get_s3_client_and_bucket(storage_backend)
        try:
            obj = client.get_object(Bucket=bucket, Key=storage_key)
            return obj["Body"].read()
        except Exception as exc:
            raise HTTPException(status_code=410, detail="Recovery video object is no longer available") from exc

    base_dir = _private_video_dir()
    file_path = (base_dir / storage_key).resolve()
    if base_dir not in file_path.parents or not file_path.is_file():
        raise HTTPException(status_code=410, detail="Recovery video object is no longer available")
    return file_path.read_bytes()


def _delete_private_blob(storage_backend: str, storage_key: str) -> None:
    try:
        if storage_backend in {"s3", "r2"}:
            client, bucket = _get_s3_client_and_bucket(storage_backend)
            client.delete_object(Bucket=bucket, Key=storage_key)
            return
        base_dir = _private_video_dir()
        file_path = (base_dir / storage_key).resolve()
        if base_dir in file_path.parents and file_path.exists():
            file_path.unlink(missing_ok=True)
    except Exception:
        pass


def upload_recovery_video(
    *,
    tenant_id: str,
    case_id: str,
    filename: str,
    content_type: str,
    data: bytes,
    actor: str = "owner",
) -> dict[str, Any]:
    ensure_recovery_schema()
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded recovery video cannot be empty")
    max_bytes = _max_video_bytes()
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Recovery video exceeds maximum size limit of {max_bytes} bytes",
        )

    safe_name, base_mime, ext = _validate_video_format_and_magic(filename, content_type, data)
    video_id = f"rvid_{secrets.token_hex(12)}"
    sha256_hex = hashlib.sha256(data).hexdigest()
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    retention_expires_at = (now + timedelta(seconds=_retention_seconds())).isoformat()

    with DBConnectionContext() as db:
        case_row, prev_video = _load_case_with_video(db, tenant_id, case_id)
        if case_row["classification"] not in {"dissatisfied", "needs_review"}:
            raise HTTPException(
                status_code=409,
                detail="Cannot attach a recovery video to a case marked resolved or false_positive",
            )

    storage_backend, storage_key = _write_private_blob(tenant_id, video_id, ext, base_mime, data)

    with DBConnectionContext() as db:
        case_row, prev_video = _load_case_with_video(db, tenant_id, case_id)
        if prev_video and not prev_video.get("revoked_at"):
            db.execute(
                """
                UPDATE recovery_videos
                SET revoked_at = ?, revoked_by = ?, purged_at = ?, token_version = token_version + 1
                WHERE tenant_id = ? AND video_id = ?
                """,
                (now_iso, actor, now_iso, tenant_id, prev_video["video_id"]),
            )
            _delete_private_blob(prev_video["storage_backend"], prev_video["storage_key"])

        db.execute(
            """
            INSERT INTO recovery_videos (
                video_id, case_id, tenant_id, original_filename, mime_type,
                extension, size_bytes, sha256_hex, storage_backend, storage_key,
                token_version, retention_expires_at, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
            """,
            (
                video_id,
                case_id,
                tenant_id,
                safe_name,
                base_mime,
                ext,
                len(data),
                sha256_hex,
                storage_backend,
                storage_key,
                retention_expires_at,
                actor,
                now_iso,
            ),
        )
        db.execute(
            """
            UPDATE recovery_cases
            SET active_video_id = ?,
                delivery_state = 'draft',
                delivery_error = '',
                updated_at = ?
            WHERE tenant_id = ? AND case_id = ?
            """,
            (video_id, now_iso, tenant_id, case_id),
        )
        updated_case, video_row = _load_case_with_video(db, tenant_id, case_id)
        return _format_case_dict(updated_case, video_row)


def _recipient_digest(email: str) -> str:
    return hashlib.sha256(email.strip().casefold().encode("utf-8")).hexdigest()[:32]


def _sign_video_access_params(
    *,
    tenant_id: str,
    case_id: str,
    video_id: str,
    recipient_hash: str,
    token_version: int,
    expires_unix: int,
) -> str:
    payload = (
        f"v1\0{tenant_id}\0{case_id}\0{video_id}\0{recipient_hash}\0{token_version}\0{expires_unix}"
    ).encode("utf-8")
    return hmac.new(_signing_key(), payload, hashlib.sha256).hexdigest()


def create_signed_video_link(
    *,
    tenant_id: str,
    case_id: str,
    expires_in_seconds: int = 3600,
    audience_email: str | None = None,
) -> dict[str, Any]:
    ensure_recovery_schema()
    if expires_in_seconds < 1:
        raise HTTPException(status_code=422, detail="expires_in_seconds must be positive")

    now = datetime.now(timezone.utc)
    with DBConnectionContext() as db:
        case_row, video_row = _load_case_with_video(db, tenant_id, case_id)
        if not video_row:
            raise HTTPException(status_code=409, detail="No recovery video uploaded for this case")
        if video_row.get("revoked_at") or video_row.get("purged_at"):
            raise HTTPException(status_code=410, detail="Recovery video has been revoked")

        retention_dt = datetime.fromisoformat(video_row["retention_expires_at"])
        if retention_dt <= now:
            _delete_private_blob(video_row["storage_backend"], video_row["storage_key"])
            db.execute(
                "UPDATE recovery_videos SET purged_at = ? WHERE tenant_id = ? AND video_id = ?",
                (now.isoformat(), tenant_id, video_row["video_id"]),
            )
            raise HTTPException(status_code=410, detail="Recovery video retention period has expired")

    bound_email = (audience_email or case_row["customer_email"] or f"owner-preview@{tenant_id}").strip().casefold()
    recipient_hash = _recipient_digest(bound_email)

    capped_ttl = min(expires_in_seconds, _max_link_ttl_seconds())
    link_expires_dt = min(now + timedelta(seconds=capped_ttl), retention_dt)
    expires_unix = int(link_expires_dt.timestamp())
    version = int(video_row["token_version"])

    sig = _sign_video_access_params(
        tenant_id=tenant_id,
        case_id=case_id,
        video_id=video_row["video_id"],
        recipient_hash=recipient_hash,
        token_version=version,
        expires_unix=expires_unix,
    )
    query = urlencode(
        {
            "tenant_id": tenant_id,
            "case_id": case_id,
            "rh": recipient_hash,
            "v": version,
            "expires": expires_unix,
            "sig": sig,
        }
    )
    base_url = os.getenv("OMNI_PUBLIC_BASE_URL", "").strip().rstrip("/")
    relative_path = f"/api/recovery/videos/{video_row['video_id']}/access?{query}"
    return {
        "video_id": video_row["video_id"],
        "case_id": case_id,
        "tenant_id": tenant_id,
        "path": relative_path,
        "url": f"{base_url}{relative_path}" if base_url else relative_path,
        "expires_at": datetime.fromtimestamp(expires_unix, tz=timezone.utc).isoformat(),
        "expires_unix": expires_unix,
    }


def verify_and_load_video_stream(
    *,
    video_id: str,
    tenant_id: str,
    case_id: str,
    recipient_hash: str,
    token_version: int,
    expires_unix: int,
    signature: str,
) -> dict[str, Any]:
    ensure_recovery_schema()
    expected_sig = _sign_video_access_params(
        tenant_id=tenant_id,
        case_id=case_id,
        video_id=video_id,
        recipient_hash=recipient_hash,
        token_version=token_version,
        expires_unix=expires_unix,
    )
    if not hmac.compare_digest(expected_sig.encode("ascii"), signature.encode("utf-8", errors="ignore")):
        raise HTTPException(status_code=403, detail="Invalid recovery video signature")

    now = datetime.now(timezone.utc)
    if int(now.timestamp()) >= expires_unix:
        raise HTTPException(status_code=410, detail="Recovery video access link has expired")

    with DBConnectionContext() as db:
        db.execute(
            """
            SELECT * FROM recovery_videos
            WHERE video_id = ? AND case_id = ? AND tenant_id = ?
            LIMIT 1
            """,
            (video_id, case_id, tenant_id),
        )
        video_row = db.fetchone()
        if not video_row:
            raise HTTPException(status_code=404, detail="Recovery video not found")

        db.execute(
            "SELECT customer_email FROM recovery_cases WHERE tenant_id = ? AND case_id = ? LIMIT 1",
            (tenant_id, case_id),
        )
        case_row = db.fetchone()
        if not case_row:
            raise HTTPException(status_code=404, detail="Recovery case not found")

        allowed_hashes = {_recipient_digest(f"owner-preview@{tenant_id}")}
        if case_row.get("customer_email"):
            allowed_hashes.add(_recipient_digest(case_row["customer_email"]))
        if recipient_hash not in allowed_hashes:
            raise HTTPException(status_code=403, detail="Video token recipient mismatch")

        if video_row.get("revoked_at") or int(video_row["token_version"]) != token_version:
            raise HTTPException(status_code=410, detail="Recovery video access link has been revoked")

        retention_dt = datetime.fromisoformat(video_row["retention_expires_at"])
        if video_row.get("purged_at") or retention_dt <= now:
            _delete_private_blob(video_row["storage_backend"], video_row["storage_key"])
            db.execute(
                "UPDATE recovery_videos SET purged_at = ? WHERE tenant_id = ? AND video_id = ?",
                (now.isoformat(), tenant_id, video_id),
            )
            raise HTTPException(status_code=410, detail="Recovery video retention period has expired")

    content = _read_private_blob(video_row["storage_backend"], video_row["storage_key"])
    return {
        "video_id": video_id,
        "mime_type": video_row["mime_type"],
        "extension": video_row["extension"],
        "size_bytes": len(content),
        "content": content,
    }


def revoke_recovery_video(*, tenant_id: str, case_id: str, actor: str = "owner") -> dict[str, Any]:
    ensure_recovery_schema()
    now_iso = datetime.now(timezone.utc).isoformat()
    with DBConnectionContext() as db:
        case_row, video_row = _load_case_with_video(db, tenant_id, case_id)
        if not video_row:
            raise HTTPException(status_code=404, detail="No recovery video attached to this case")
        if not video_row.get("revoked_at"):
            db.execute(
                """
                UPDATE recovery_videos
                SET revoked_at = ?,
                    revoked_by = ?,
                    purged_at = ?,
                    token_version = token_version + 1
                WHERE tenant_id = ? AND video_id = ?
                """,
                (now_iso, actor, now_iso, tenant_id, video_row["video_id"]),
            )
            _delete_private_blob(video_row["storage_backend"], video_row["storage_key"])
            db.execute(
                "UPDATE recovery_cases SET updated_at = ? WHERE tenant_id = ? AND case_id = ?",
                (now_iso, tenant_id, case_id),
            )
        updated_case, updated_video = _load_case_with_video(db, tenant_id, case_id)
        return _format_case_dict(updated_case, updated_video)


def purge_expired_recovery_videos(now: datetime | None = None) -> int:
    ensure_recovery_schema()
    ref_now = now or datetime.now(timezone.utc)
    ref_iso = ref_now.isoformat()
    purged_count = 0

    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM recovery_videos WHERE purged_at IS NULL AND retention_expires_at <= ?",
            (ref_iso,),
        )
        expired_rows = db.fetchall()
        for row in expired_rows:
            _delete_private_blob(row["storage_backend"], row["storage_key"])
            db.execute(
                """
                UPDATE recovery_videos
                SET purged_at = ?, token_version = token_version + 1
                WHERE tenant_id = ? AND video_id = ?
                """,
                (ref_iso, row["tenant_id"], row["video_id"]),
            )
            purged_count += 1
    return purged_count


def _dispatch_recovery_email(payload: dict[str, Any]) -> dict[str, Any]:
    if _EMAIL_DISPATCH_OVERRIDE is not None:
        return _EMAIL_DISPATCH_OVERRIDE(payload)

    enabled = os.getenv("OMNI_RECOVERY_EMAIL_ENABLED", "").strip().lower() in {"1", "true", "yes"}
    if not enabled:
        return {
            "ok": False,
            "error": "Recovery email delivery is disabled (set OMNI_RECOVERY_EMAIL_ENABLED=1)",
        }

    subject = f"A personal message regarding your visit ({payload['service_name']})"
    html_body = (
        f"<p>Hello {payload['customer_name']},</p>"
        f"<p>{payload['message_note']}</p>"
        f"<p><a href=\"{payload['signed_url']}\">Watch your personalized video message</a> "
        f"(link expires at {payload['expires_at']}).</p>"
    )
    sent = notification_dispatcher.send_email(
        to_email=payload["recipient_email"],
        subject=subject,
        body_html=html_body,
    )
    if not sent:
        return {"ok": False, "error": "Configured email provider failed to deliver recovery message"}
    return {"ok": True, "provider_message_id": f"email_{secrets.token_hex(8)}"}


def send_or_queue_recovery_video(
    *,
    tenant_id: str,
    case_id: str,
    recipient_email: str | None = None,
    message_note: str = "We recorded a short personal follow-up for you.",
    expires_in_seconds: int = 72 * 3600,
    mode: str = "send",
    resend: bool = False,
) -> dict[str, Any]:
    ensure_recovery_schema()
    if mode not in {"queue", "send"}:
        raise HTTPException(status_code=422, detail="mode must be 'queue' or 'send'")

    with DBConnectionContext() as db:
        case_row, video_row = _load_case_with_video(db, tenant_id, case_id)

    if case_row["classification"] not in {"dissatisfied", "needs_review"}:
        raise HTTPException(
            status_code=409,
            detail="Cannot send recovery video for a case classified as resolved or false_positive",
        )
    if case_row["delivery_state"] == "delivered" and not resend:
        raise HTTPException(status_code=409, detail="Recovery video has already been delivered")
    if not video_row:
        raise HTTPException(status_code=409, detail="Upload a recovery video before queuing or sending")
    if video_row.get("revoked_at") or video_row.get("purged_at"):
        raise HTTPException(status_code=410, detail="Recovery video has been revoked")

    verified_email = str(case_row.get("customer_email") or "").strip().casefold()
    if not verified_email or "@" not in verified_email:
        raise HTTPException(status_code=422, detail="Customer has no verified email address on file")
    if recipient_email is not None and recipient_email.strip().casefold() != verified_email:
        raise HTTPException(
            status_code=403,
            detail="Recipient email does not match the verified customer identity for this case",
        )

    signed_link = create_signed_video_link(
        tenant_id=tenant_id,
        case_id=case_id,
        expires_in_seconds=expires_in_seconds,
        audience_email=verified_email,
    )

    queued_at = datetime.now(timezone.utc).isoformat()
    with DBConnectionContext() as db:
        db.execute(
            """
            UPDATE recovery_cases
            SET delivery_state = 'queued',
                delivery_error = '',
                queued_at = ?,
                updated_at = ?
            WHERE tenant_id = ? AND case_id = ?
            """,
            (queued_at, queued_at, tenant_id, case_id),
        )
        if mode == "queue":
            updated_case, updated_video = _load_case_with_video(db, tenant_id, case_id)
            return {"case": _format_case_dict(updated_case, updated_video), "signed_link": signed_link}

    # Mode == "send": invoke env-gated email adapter and record distinct delivered vs failed state
    try:
        dispatch_result = _dispatch_recovery_email(
            {
                "tenant_id": tenant_id,
                "case_id": case_id,
                "recipient_email": verified_email,
                "customer_name": case_row["customer_name"],
                "service_name": case_row["service_name"],
                "message_note": message_note.strip() or "We recorded a short personal follow-up for you.",
                "signed_url": signed_link["url"],
                "expires_at": signed_link["expires_at"],
            }
        )
    except Exception as exc:
        dispatch_result = {"ok": False, "error": str(exc) or "Email adapter raised an exception"}

    done_at = datetime.now(timezone.utc).isoformat()
    if dispatch_result.get("ok") is True:
        msg_id = str(dispatch_result.get("provider_message_id") or f"msg_{secrets.token_hex(8)}")
        with DBConnectionContext() as db:
            db.execute(
                """
                UPDATE recovery_cases
                SET delivery_state = 'delivered',
                    delivery_error = '',
                    provider_message_id = ?,
                    delivered_at = ?,
                    updated_at = ?
                WHERE tenant_id = ? AND case_id = ?
                """,
                (msg_id, done_at, done_at, tenant_id, case_id),
            )
            updated_case, updated_video = _load_case_with_video(db, tenant_id, case_id)
            return {"case": _format_case_dict(updated_case, updated_video), "signed_link": signed_link}

    err_msg = str(dispatch_result.get("error") or "Recovery email delivery failed")[:500]
    with DBConnectionContext() as db:
        db.execute(
            """
            UPDATE recovery_cases
            SET delivery_state = 'failed',
                delivery_error = ?,
                failed_at = ?,
                updated_at = ?
            WHERE tenant_id = ? AND case_id = ?
            """,
            (err_msg, done_at, done_at, tenant_id, case_id),
        )
    raise HTTPException(status_code=502, detail=err_msg)
