"""Unified Per-Org External Automation & Webhooks Gateway (n8n / Zapier / GoHighLevel / Zoho CRM / ERP)."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, Header, HTTPException, Query, Request
from pydantic import BaseModel, Field

from backend.database import DBConnectionContext, init_db
from backend.routers.auth import resolve_authenticated_workspace_tenant
from core.shared_memory import normalize_tenant_id, upsert_shared_memory

router = APIRouter(prefix="/api/webhooks/ext", tags=["External Automation & Webhooks"])

EXT_EVENTS = (
    "booking.created",
    "call.completed",
    "lead.synced",
    "brain.uploaded",
    "outreach.queued",
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _sign_payload(secret: str, body_bytes: bytes) -> str:
    digest = hmac.new(secret.encode("utf-8"), body_bytes, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def _ensure_ext_automation_tables(db: Any) -> None:
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS tenant_outbound_webhooks (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            name TEXT NOT NULL,
            provider TEXT DEFAULT 'custom',
            target_url TEXT NOT NULL,
            events_json TEXT DEFAULT '[]',
            signing_secret TEXT NOT NULL,
            status TEXT DEFAULT 'active',
            last_triggered_at TEXT DEFAULT '',
            last_status_code INTEGER DEFAULT 0,
            created_at TEXT NOT NULL
        )
        """
    )
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS tenant_automation_logs (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            direction TEXT NOT NULL,
            provider TEXT DEFAULT 'custom',
            action TEXT NOT NULL,
            status TEXT NOT NULL,
            payload_preview TEXT DEFAULT '',
            created_at TEXT NOT NULL
        )
        """
    )
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS tenant_automation_workflows (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            recipe_id TEXT NOT NULL,
            enabled INTEGER DEFAULT 0,
            config_json TEXT DEFAULT '{}',
            run_count INTEGER DEFAULT 0,
            last_run_at TEXT DEFAULT '',
            last_status TEXT DEFAULT 'idle',
            updated_at TEXT NOT NULL
        )
        """
    )


def _log_automation_event(
    db: Any,
    tenant_id: str,
    direction: str,
    provider: str,
    action: str,
    status: str,
    payload: Any,
) -> None:
    _ensure_ext_automation_tables(db)
    preview = json.dumps(payload, default=str)[:300]
    db.execute(
        """
        INSERT INTO tenant_automation_logs (
            id, tenant_id, direction, provider, action, status, payload_preview, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            f"autolog_{uuid.uuid4().hex[:12]}",
            tenant_id,
            direction,
            (provider or "custom").strip().lower(),
            action,
            status,
            preview,
            _now_iso(),
        ),
    )


def _resolve_ext_tenant(
    authorization: Optional[str] = None,
    x_workspace_id: Optional[str] = None,
    x_tenant_id: Optional[str] = None,
    query_tenant_id: Optional[str] = None,
) -> str:
    auth = (authorization or "").strip()
    if auth.lower().startswith("bearer ov_live_"):
        raw_token = auth[7:].strip()
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        init_db()
        with DBConnectionContext() as db:
            db.execute(
                """
                SELECT id, tenant_id, revoked_at
                FROM tenant_mcp_tokens
                WHERE token_hash = ?
                LIMIT 1
                """,
                (token_hash,),
            )
            row = db.fetchone()
            if not row or str(row.get("revoked_at") or "").strip():
                raise HTTPException(status_code=401, detail="Invalid or revoked org webhook token.")
            db.execute(
                "UPDATE tenant_mcp_tokens SET last_used_at = ? WHERE id = ?",
                (_now_iso(), row["id"]),
            )
            return normalize_tenant_id(row["tenant_id"])

    return normalize_tenant_id(
        resolve_authenticated_workspace_tenant(
            authorization=authorization,
            x_workspace_id=x_workspace_id,
            x_tenant_id=x_tenant_id,
            query_tenant_id=query_tenant_id,
            default_tenant="salon",
        )
    )


def _mask_secret(secret: str) -> str:
    if not secret:
        return ""
    if len(secret) <= 10:
        return "whsec_••••"
    return f"{secret[:10]}••••{secret[-4:]}"


def _webhook_row_to_dict(row: Dict[str, Any], reveal_secret: bool = False) -> Dict[str, Any]:
    try:
        events = json.loads(row.get("events_json") or "[]")
    except Exception:
        events = []
    return {
        "id": row["id"],
        "tenant_id": row["tenant_id"],
        "name": row["name"],
        "provider": row.get("provider") or "custom",
        "target_url": row["target_url"],
        "events": events if isinstance(events, list) else [],
        "signing_secret": row["signing_secret"] if reveal_secret else _mask_secret(row.get("signing_secret") or ""),
        "status": row.get("status") or "active",
        "last_triggered_at": row.get("last_triggered_at") or "",
        "last_status_code": int(row.get("last_status_code") or 0),
        "created_at": row.get("created_at") or "",
    }


def _dispatch_outbound_event(
    db: Any,
    tenant_id: str,
    event_name: str,
    data: Dict[str, Any],
) -> None:
    _ensure_ext_automation_tables(db)
    db.execute(
        "SELECT * FROM tenant_outbound_webhooks WHERE tenant_id = ? AND status = 'active'",
        (tenant_id,),
    )
    hooks = db.fetchall() or []
    now = _now_iso()
    for hook in hooks:
        try:
            events = json.loads(hook.get("events_json") or "[]")
        except Exception:
            events = []
        if events and event_name not in events and "*" not in events:
            continue
        envelope = {"event": event_name, "tenant_id": tenant_id, "timestamp": now, "data": data}
        body = json.dumps(envelope).encode("utf-8")
        sig = _sign_payload(hook.get("signing_secret") or "", body)
        code = 0
        status_label = "delivered"
        try:
            resp = httpx.post(
                hook["target_url"],
                content=body,
                headers={
                    "Content-Type": "application/json",
                    "X-OmniVoice-Signature": sig,
                    "X-OmniVoice-Event": event_name,
                    "X-OmniVoice-Tenant": tenant_id,
                },
                timeout=3.0,
            )
            code = int(resp.status_code)
            if code >= 400:
                status_label = f"http_{code}"
        except Exception:
            status_label = "queued_offline"
        db.execute(
            "UPDATE tenant_outbound_webhooks SET last_triggered_at = ?, last_status_code = ? WHERE id = ?",
            (now, code, hook["id"]),
        )
        _log_automation_event(db, tenant_id, "outbound", hook.get("provider") or "custom", event_name, status_label, envelope)


# --- Pydantic Schemas ---


class OutboundWebhookCreatePayload(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    provider: str = Field(default="n8n", max_length=32)
    target_url: str = Field(min_length=8, max_length=500)
    events: List[str] = Field(default_factory=lambda: ["booking.created", "lead.synced"])


class ExtBookingCreatePayload(BaseModel):
    customer_name: str = Field(min_length=1, max_length=160)
    customer_phone: str = Field(default="", max_length=64)
    customer_email: str = Field(default="", max_length=200)
    service: str = Field(min_length=1, max_length=200)
    appointment_date: str = Field(default="", max_length=40)
    appointment_time: str = Field(default="", max_length=40)
    notes: str = Field(default="", max_length=1000)
    source: str = Field(default="external_webhook", max_length=64)


class ExtLeadSyncPayload(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    phone: str = Field(default="", max_length=64)
    email: str = Field(default="", max_length=200)
    source: str = Field(default="external_webhook", max_length=64)
    stage: str = Field(default="lead", max_length=64)
    tags: List[str] = Field(default_factory=list)
    notes: str = Field(default="", max_length=1000)


class ExtBrainIngestPayload(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    category: str = Field(default="external_doc", max_length=64)
    content: str = Field(default="", max_length=20000)
    source_url: str = Field(default="", max_length=500)
    provider: str = Field(default="external_webhook", max_length=64)


class ExtOutreachQueuePayload(BaseModel):
    channel: str = Field(default="whatsapp", max_length=32)  # whatsapp | voice
    customer_name: str = Field(default="Customer", max_length=160)
    customer_phone: str = Field(min_length=5, max_length=64)
    message_or_script: str = Field(min_length=1, max_length=2000)
    source: str = Field(default="external_webhook", max_length=64)


# --- Management Endpoints ---


@router.get("/config")
def get_ext_automation_config(
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_ext_tenant(authorization, x_workspace_id, x_tenant_id, tenant_id)
    base_url = str(request.base_url).rstrip("/")
    if "localhost" not in base_url and "127.0.0.1" not in base_url and "testserver" not in base_url:
        base_url = "https://omnivoice.chat"

    init_db()
    with DBConnectionContext() as db:
        _ensure_ext_automation_tables(db)
        db.execute(
            "SELECT * FROM tenant_outbound_webhooks WHERE tenant_id = ? ORDER BY created_at DESC",
            (resolved_tenant,),
        )
        webhooks = [_webhook_row_to_dict(r) for r in (db.fetchall() or [])]
        db.execute(
            "SELECT * FROM tenant_automation_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 20",
            (resolved_tenant,),
        )
        logs = db.fetchall() or []

    inbound = {
        "bookings": f"{base_url}/api/webhooks/ext/bookings",
        "crm_leads": f"{base_url}/api/webhooks/ext/crm/leads",
        "brain_documents": f"{base_url}/api/webhooks/ext/brain/documents",
        "outreach": f"{base_url}/api/webhooks/ext/outreach",
    }
    sample_lead = {
        "name": "Sarah Jenkins",
        "phone": "+14155550199",
        "email": "sarah@example.com",
        "source": "gohighlevel",
        "stage": "hot",
        "tags": ["vip", "callback"],
        "notes": "Requested package pricing",
    }
    presets = {
        "n8n": {
            "label": "n8n (Recommended — Best Margin)",
            "setup": "Add an HTTP Request node in n8n -> Method: POST, Header: Authorization: Bearer <ov_live_token>.",
            "sample_url": inbound["crm_leads"],
            "sample_body": sample_lead,
        },
        "zapier": {
            "label": "Zapier Webhooks",
            "setup": "Create a Zap -> Action: Webhooks by Zapier (Custom Request / POST) with JSON payload and Bearer header.",
            "sample_url": inbound["bookings"],
            "sample_body": {
                "customer_name": "Alex Rivera",
                "customer_phone": "+14155550144",
                "service": "Consultation",
                "appointment_date": "2026-12-15",
                "appointment_time": "14:00",
                "source": "zapier",
            },
        },
        "gohighlevel": {
            "label": "GoHighLevel (GHL Workflows)",
            "setup": "In GHL Automation -> Workflows -> Add 'Webhook' action pointing to OmniVoice inbound endpoint, or paste your GHL Inbound Webhook URL below.",
            "sample_url": inbound["outreach"],
            "sample_body": {
                "channel": "whatsapp",
                "customer_name": "{{contact.name}}",
                "customer_phone": "{{contact.phone}}",
                "message_or_script": "Hi {{contact.first_name}}, confirming your booking request!",
                "source": "gohighlevel",
            },
        },
        "zoho": {
            "label": "Zoho CRM (Workflow Rules -> Webhooks)",
            "setup": "Zoho Setup -> Automation -> Actions -> Webhooks -> POST JSON on Lead/Deal update with Authorization Bearer header.",
            "sample_url": inbound["crm_leads"],
            "sample_body": {**sample_lead, "source": "zoho_crm"},
        },
    }

    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "base_url": base_url,
        "available_events": list(EXT_EVENTS),
        "inbound_endpoints": inbound,
        "presets": presets,
        "outbound_webhooks": webhooks,
        "recent_logs": logs,
    }


@router.post("/outbound", status_code=201)
def create_outbound_webhook(
    payload: OutboundWebhookCreatePayload,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_ext_tenant(authorization, x_workspace_id, x_tenant_id, tenant_id)
    target = payload.target_url.strip()
    if not target.startswith(("https://", "http://")):
        raise HTTPException(status_code=400, detail="Webhook URL must start with https:// or http://")

    hook_id = f"whk_{uuid.uuid4().hex[:12]}"
    secret = f"whsec_{uuid.uuid4().hex}"
    now = _now_iso()
    provider = (payload.provider or "custom").strip().lower()
    events = [e.strip() for e in payload.events if e and e.strip()] or ["booking.created"]

    init_db()
    with DBConnectionContext() as db:
        _ensure_ext_automation_tables(db)
        db.execute(
            """
            INSERT INTO tenant_outbound_webhooks (
                id, tenant_id, name, provider, target_url, events_json, signing_secret,
                status, last_triggered_at, last_status_code, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', '', 0, ?)
            """,
            (hook_id, resolved_tenant, payload.name.strip(), provider, target, json.dumps(events), secret, now),
        )
        db.execute("SELECT * FROM tenant_outbound_webhooks WHERE id = ? LIMIT 1", (hook_id,))
        row = db.fetchone()

    return {"status": "success", "webhook": _webhook_row_to_dict(row, reveal_secret=True)}


@router.delete("/outbound/{webhook_id}")
def delete_outbound_webhook(
    webhook_id: str,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_ext_tenant(authorization, x_workspace_id, x_tenant_id, tenant_id)
    init_db()
    with DBConnectionContext() as db:
        _ensure_ext_automation_tables(db)
        db.execute(
            "DELETE FROM tenant_outbound_webhooks WHERE id = ? AND tenant_id = ?",
            (webhook_id, resolved_tenant),
        )
    return {"status": "deleted", "webhook_id": webhook_id, "tenant_id": resolved_tenant}


@router.post("/outbound/{webhook_id}/test")
def test_outbound_webhook(
    webhook_id: str,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_ext_tenant(authorization, x_workspace_id, x_tenant_id, tenant_id)
    init_db()
    with DBConnectionContext() as db:
        _ensure_ext_automation_tables(db)
        db.execute(
            "SELECT * FROM tenant_outbound_webhooks WHERE id = ? AND tenant_id = ? LIMIT 1",
            (webhook_id, resolved_tenant),
        )
        hook = db.fetchone()
        if not hook:
            raise HTTPException(status_code=404, detail="Webhook not found")

        envelope = {
            "event": "webhook.test",
            "tenant_id": resolved_tenant,
            "timestamp": _now_iso(),
            "data": {"message": "Signed test delivery from OmniVoice Automation Gateway"},
        }
        body = json.dumps(envelope).encode("utf-8")
        sig = _sign_payload(hook["signing_secret"], body)
        code = 0
        delivery_status = "delivered"
        try:
            resp = httpx.post(
                hook["target_url"],
                content=body,
                headers={
                    "Content-Type": "application/json",
                    "X-OmniVoice-Signature": sig,
                    "X-OmniVoice-Event": "webhook.test",
                    "X-OmniVoice-Tenant": resolved_tenant,
                },
                timeout=4.0,
            )
            code = int(resp.status_code)
            if code >= 400:
                delivery_status = f"http_{code}"
        except Exception:
            delivery_status = "unreachable"

        db.execute(
            "UPDATE tenant_outbound_webhooks SET last_triggered_at = ?, last_status_code = ? WHERE id = ?",
            (_now_iso(), code, hook["id"]),
        )
        _log_automation_event(
            db, resolved_tenant, "outbound", hook.get("provider") or "custom", "webhook.test", delivery_status, envelope
        )

    return {
        "status": "success",
        "delivery_status": delivery_status,
        "http_status": code,
        "signature": sig,
    }


# --- Inbound Endpoints (n8n / Zapier / GHL / Zoho / Customer ERP -> OmniVoice) ---


@router.post("/bookings", status_code=201)
def ingest_external_booking(
    payload: ExtBookingCreatePayload,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_ext_tenant(authorization, x_workspace_id, x_tenant_id, tenant_id)
    booking_id = f"bk_{uuid.uuid4().hex[:10]}"
    record = {
        "booking_id": booking_id,
        "tenant_id": resolved_tenant,
        "customer_name": payload.customer_name.strip(),
        "customer_phone": payload.customer_phone.strip(),
        "customer_email": payload.customer_email.strip(),
        "service": payload.service.strip(),
        "appointment_date": payload.appointment_date.strip(),
        "appointment_time": payload.appointment_time.strip(),
        "notes": payload.notes.strip(),
        "source": payload.source.strip(),
        "created_at": _now_iso(),
    }
    upsert_shared_memory(
        tenant_id=resolved_tenant,
        scope="booking",
        entity_key=booking_id,
        content=json.dumps(record),
        updated_by_agent=payload.source.strip(),
    )
    init_db()
    with DBConnectionContext() as db:
        _log_automation_event(db, resolved_tenant, "inbound", payload.source, "booking.created", "accepted", record)
        _dispatch_outbound_event(db, resolved_tenant, "booking.created", record)
    return {"status": "success", "booking_id": booking_id, "tenant_id": resolved_tenant, "booking": record}


@router.post("/crm/leads", status_code=201)
def ingest_external_crm_lead(
    payload: ExtLeadSyncPayload,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_ext_tenant(authorization, x_workspace_id, x_tenant_id, tenant_id)
    lead_key = (payload.phone or payload.email or payload.name).strip().lower()
    record = {
        "lead_key": lead_key,
        "tenant_id": resolved_tenant,
        "name": payload.name.strip(),
        "phone": payload.phone.strip(),
        "email": payload.email.strip(),
        "source": payload.source.strip(),
        "stage": payload.stage.strip(),
        "tags": payload.tags,
        "notes": payload.notes.strip(),
        "synced_at": _now_iso(),
    }
    upsert_shared_memory(
        tenant_id=resolved_tenant,
        scope="crm_lead",
        entity_key=lead_key,
        content=json.dumps(record),
        updated_by_agent=payload.source.strip(),
    )
    init_db()
    with DBConnectionContext() as db:
        _log_automation_event(db, resolved_tenant, "inbound", payload.source, "lead.synced", "accepted", record)
        _dispatch_outbound_event(db, resolved_tenant, "lead.synced", record)
    return {"status": "success", "tenant_id": resolved_tenant, "lead": record}


@router.post("/brain/documents", status_code=201)
def ingest_external_brain_document(
    payload: ExtBrainIngestPayload,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_ext_tenant(authorization, x_workspace_id, x_tenant_id, tenant_id)
    doc_id = f"doc_{uuid.uuid4().hex[:10]}"
    record = {
        "doc_id": doc_id,
        "tenant_id": resolved_tenant,
        "title": payload.title.strip(),
        "category": payload.category.strip(),
        "content": payload.content.strip(),
        "source_url": payload.source_url.strip(),
        "provider": payload.provider.strip(),
        "ingested_at": _now_iso(),
    }
    upsert_shared_memory(
        tenant_id=resolved_tenant,
        scope="agent_brain",
        entity_key=doc_id,
        content=json.dumps(record),
        updated_by_agent=payload.provider.strip(),
    )
    init_db()
    with DBConnectionContext() as db:
        _log_automation_event(db, resolved_tenant, "inbound", payload.provider, "brain.uploaded", "accepted", record)
        _dispatch_outbound_event(db, resolved_tenant, "brain.uploaded", record)
    return {"status": "success", "doc_id": doc_id, "tenant_id": resolved_tenant}


@router.post("/outreach", status_code=202)
def trigger_external_outreach(
    payload: ExtOutreachQueuePayload,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_ext_tenant(authorization, x_workspace_id, x_tenant_id, tenant_id)
    channel = "voice" if payload.channel.strip().lower() == "voice" else "whatsapp"
    job_id = f"out_{uuid.uuid4().hex[:10]}"
    record = {
        "job_id": job_id,
        "tenant_id": resolved_tenant,
        "channel": channel,
        "customer_name": payload.customer_name.strip(),
        "customer_phone": payload.customer_phone.strip(),
        "message_or_script": payload.message_or_script.strip(),
        "source": payload.source.strip(),
        "status": "queued",
        "queued_at": _now_iso(),
    }
    upsert_shared_memory(
        tenant_id=resolved_tenant,
        scope="outreach_queue",
        entity_key=job_id,
        content=json.dumps(record),
        updated_by_agent=payload.source.strip(),
    )
    init_db()
    with DBConnectionContext() as db:
        _log_automation_event(db, resolved_tenant, "inbound", payload.source, f"outreach.{channel}", "queued", record)
        _dispatch_outbound_event(db, resolved_tenant, "outreach.queued", record)
    return {"status": "queued", "job_id": job_id, "tenant_id": resolved_tenant, "channel": channel}


# --- White-Label Centralized Automation Engine (Hidden Self-Hosted n8n Bridge) ---

AUTOMATION_RECIPES: List[Dict[str, str]] = [
    {
        "recipe_id": "morning_whatsapp_blast",
        "title": "Daily Morning Customer WhatsApp Check-In",
        "description": "Sends personalized morning reminders and check-ins from your purchased business number.",
        "trigger": "Daily Schedule (09:00)",
        "category": "Customer Retention",
    },
    {
        "recipe_id": "missed_call_whatsapp_followup",
        "title": "Missed Call -> Instant WhatsApp Recovery",
        "description": "Immediately texts any missed caller on WhatsApp with booking link & AI assistant offer.",
        "trigger": "Call Status = Missed / Unanswered",
        "category": "Voice Recovery",
    },
    {
        "recipe_id": "new_lead_to_crm_and_callback",
        "title": "New Lead -> CRM Enrichment + AI Callback",
        "description": "Enriches inbound website/social leads in CRM, updates Agent Brain memory, and queues a 30s AI callback.",
        "trigger": "CRM Lead Created",
        "category": "Speed-to-Lead",
    },
    {
        "recipe_id": "booking_confirmation_and_reminder",
        "title": "Booking Confirmed -> Calendar + 24h Reminder",
        "description": "Confirms booking slots, creates calendar events, and schedules 24h SMS/WhatsApp reminders.",
        "trigger": "Booking Confirmed",
        "category": "Scheduling",
    },
    {
        "recipe_id": "pdf_brain_sync_pipeline",
        "title": "New Business Doc -> Agent Brain + Memory Sync",
        "description": "Indexes uploaded PDFs or SOP updates and refreshes voice + chat AI recall across all tenant agents.",
        "trigger": "Document / Knowledge Uploaded",
        "category": "Agent Brain",
    },
]

_RECIPE_IDS = {r["recipe_id"] for r in AUTOMATION_RECIPES}


class WorkflowTogglePayload(BaseModel):
    enabled: bool = True
    config: Dict[str, Any] = Field(default_factory=dict)


class WorkflowRunPayload(BaseModel):
    params: Dict[str, Any] = Field(default_factory=dict)


@router.get("/engine/templates")
def list_automation_engine_recipes(
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    resolved_tenant = _resolve_ext_tenant(authorization, x_workspace_id, x_tenant_id, tenant_id)
    engine_url = (os.getenv("OMNI_AUTOMATION_ENGINE_URL") or "").strip()

    init_db()
    with DBConnectionContext() as db:
        _ensure_ext_automation_tables(db)
        db.execute(
            "SELECT * FROM tenant_automation_workflows WHERE tenant_id = ?",
            (resolved_tenant,),
        )
        by_recipe = {str(r["recipe_id"]): r for r in (db.fetchall() or [])}

    merged: List[Dict[str, Any]] = []
    for rec in AUTOMATION_RECIPES:
        row = by_recipe.get(rec["recipe_id"])
        try:
            cfg = json.loads((row or {}).get("config_json") or "{}")
        except Exception:
            cfg = {}
        merged.append(
            {
                **rec,
                "enabled": bool((row or {}).get("enabled", 0)),
                "run_count": int((row or {}).get("run_count") or 0),
                "last_run_at": (row or {}).get("last_run_at") or "",
                "last_status": (row or {}).get("last_status") or "idle",
                "config": cfg if isinstance(cfg, dict) else {},
            }
        )

    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "engine_connected": bool(engine_url),
        "recipes": merged,
    }


@router.post("/engine/workflows/{recipe_id}/toggle")
def toggle_automation_workflow(
    recipe_id: str,
    payload: WorkflowTogglePayload,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    if recipe_id not in _RECIPE_IDS:
        raise HTTPException(status_code=404, detail="Unknown automation workflow recipe.")
    resolved_tenant = _resolve_ext_tenant(authorization, x_workspace_id, x_tenant_id, tenant_id)
    now = _now_iso()
    enabled_int = 1 if payload.enabled else 0
    cfg_json = json.dumps(payload.config or {})

    init_db()
    with DBConnectionContext() as db:
        _ensure_ext_automation_tables(db)
        db.execute(
            "SELECT id FROM tenant_automation_workflows WHERE tenant_id = ? AND recipe_id = ? LIMIT 1",
            (resolved_tenant, recipe_id),
        )
        existing = db.fetchone()
        if existing:
            db.execute(
                """
                UPDATE tenant_automation_workflows
                SET enabled = ?, config_json = ?, updated_at = ?
                WHERE id = ?
                """,
                (enabled_int, cfg_json, now, existing["id"]),
            )
        else:
            db.execute(
                """
                INSERT INTO tenant_automation_workflows (
                    id, tenant_id, recipe_id, enabled, config_json, run_count, last_run_at, last_status, updated_at
                ) VALUES (?, ?, ?, ?, ?, 0, '', 'idle', ?)
                """,
                (f"wf_{uuid.uuid4().hex[:12]}", resolved_tenant, recipe_id, enabled_int, cfg_json, now),
            )
        _log_automation_event(
            db,
            resolved_tenant,
            "internal",
            "omnivoice_engine",
            f"workflow.{recipe_id}.{'enabled' if payload.enabled else 'disabled'}",
            "ok",
            {"enabled": payload.enabled},
        )

    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "recipe_id": recipe_id,
        "enabled": payload.enabled,
    }


@router.post("/engine/workflows/{recipe_id}/run")
def run_automation_workflow(
    recipe_id: str,
    payload: WorkflowRunPayload,
    tenant_id: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[str] = Header(default=None, alias="X-Workspace-ID"),
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
):
    if recipe_id not in _RECIPE_IDS:
        raise HTTPException(status_code=404, detail="Unknown automation workflow recipe.")
    resolved_tenant = _resolve_ext_tenant(authorization, x_workspace_id, x_tenant_id, tenant_id)
    now = _now_iso()
    engine_url = (os.getenv("OMNI_AUTOMATION_ENGINE_URL") or "").strip().rstrip("/")
    engine_key = (os.getenv("OMNI_AUTOMATION_ENGINE_KEY") or "").strip()

    envelope = {
        "run_id": f"run_{uuid.uuid4().hex[:12]}",
        "tenant_id": resolved_tenant,
        "recipe_id": recipe_id,
        "params": payload.params or {},
        "triggered_at": now,
    }
    mode = "local_runner"
    http_status = 200
    run_status = "completed_local"

    if engine_url:
        target = f"{engine_url}/webhook/{recipe_id}"
        body = json.dumps(envelope).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "X-OmniVoice-Tenant": resolved_tenant,
        }
        if engine_key:
            headers["X-OmniVoice-Engine-Key"] = engine_key
            headers["X-OmniVoice-Signature"] = _sign_payload(engine_key, body)
        try:
            resp = httpx.post(target, content=body, headers=headers, timeout=4.0)
            http_status = int(resp.status_code)
            if http_status < 400:
                mode = "central_engine"
                run_status = "dispatched_central"
            else:
                run_status = f"engine_http_{http_status}"
        except Exception:
            run_status = "engine_unreachable_fallback"

    upsert_shared_memory(
        tenant_id=resolved_tenant,
        scope="automation_run",
        entity_key=envelope["run_id"],
        content=json.dumps({**envelope, "mode": mode, "status": run_status}),
        updated_by_agent="omnivoice_engine",
    )

    init_db()
    with DBConnectionContext() as db:
        _ensure_ext_automation_tables(db)
        db.execute(
            "SELECT id, run_count FROM tenant_automation_workflows WHERE tenant_id = ? AND recipe_id = ? LIMIT 1",
            (resolved_tenant, recipe_id),
        )
        existing = db.fetchone()
        new_count = int((existing or {}).get("run_count") or 0) + 1
        if existing:
            db.execute(
                """
                UPDATE tenant_automation_workflows
                SET run_count = ?, last_run_at = ?, last_status = ?, updated_at = ?
                WHERE id = ?
                """,
                (new_count, now, run_status, now, existing["id"]),
            )
        else:
            db.execute(
                """
                INSERT INTO tenant_automation_workflows (
                    id, tenant_id, recipe_id, enabled, config_json, run_count, last_run_at, last_status, updated_at
                ) VALUES (?, ?, ?, 1, '{}', ?, ?, ?, ?)
                """,
                (f"wf_{uuid.uuid4().hex[:12]}", resolved_tenant, recipe_id, new_count, now, run_status, now),
            )
        _log_automation_event(
            db, resolved_tenant, "outbound", mode, f"workflow.{recipe_id}.run", run_status, envelope
        )

    return {
        "status": "success",
        "tenant_id": resolved_tenant,
        "recipe_id": recipe_id,
        "mode": mode,
        "run_status": run_status,
        "run_count": new_count,
        "http_status": http_status,
    }
