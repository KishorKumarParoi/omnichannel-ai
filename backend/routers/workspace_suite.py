"""Authenticated FastAPI routes for the Workspace Suite (/api/workspace)."""

from __future__ import annotations

import json
import os
import re
import secrets
import uuid
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Annotated, Any
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field

from backend.database import DBConnectionContext, get_tenant, get_user_by_email, init_db
from backend.founder_access import (
    PLATFORM_FOUNDER_ROLE,
    ensure_default_founder_membership,
    filter_countable_members,
    is_default_founder_member,
    is_platform_founder_email,
)
from backend.platform_ops import get_organization_quota
from backend.routers.auth import (
    get_current_user_from_token,
    grant_user_workspace_membership,
    is_internal_session_authorization,
    resolve_authenticated_workspace_tenant,
    revoke_user_workspace_membership,
    update_user_workspace_membership_role,
)
from core.notifications import notification_dispatcher
from backend.workspace_suite import (
    assign_workspace_agent_task,
    bulk_schedule_posts,
    clear_support_chat_messages,
    create_kanban_column,
    create_kanban_task,
    create_meeting_note,
    create_support_ticket,
    create_workspace_agent,
    delete_kanban_column,
    delete_kanban_task,
    delete_meeting_note,
    delete_scheduled_post,
    delete_workspace_agent,
    delete_zapier_trigger,
    deploy_marketplace_agent,
    deploy_marketplace_bundle,
    dispatch_zapier_event,
    generate_marketing_content,
    get_business_settings,
    get_excalidraw_scene,
    get_executive_analytics,
    get_feedback_summary,
    get_founder_agent_brain_policy,
    get_founder_business_overview,
    get_kanban_board,
    get_morning_greeting_automation,
    get_workspace_bootstrap,
    init_workspace_suite_tables,
    list_agent_marketplace_catalog,
    list_cold_email_campaigns,
    list_excalidraw_scenes,
    list_meeting_notes,
    list_scheduled_posts,
    list_support_chat_messages,
    list_support_tickets,
    list_workspace_agents,
    list_zapier_triggers,
    prepare_photoshop_asset,
    prepare_video_edit_spec,
    query_executive_assistant,
    register_zapier_trigger,
    run_cold_email_campaign,
    run_support_ai_chat,
    save_business_settings,
    save_excalidraw_scene,
    test_crm_webhook_dispatch,
    update_founder_agent_brain_policy,
    update_kanban_column,
    update_kanban_task,
    update_meeting_note,
    update_scheduled_post,
    update_workspace_agent,
    upsert_and_run_morning_greeting,
)

router = APIRouter(prefix="/api/workspace", tags=["Workspace Suite"])


class ScheduledPostItem(BaseModel):
    platform: str
    content: str = Field(min_length=1, max_length=5000)
    scheduled_for: str = Field(default="")
    media_url: str = Field(default="", max_length=1024)
    hashtags: list[str] = Field(default_factory=list)
    campaign_name: str = Field(default="", max_length=128)


class BulkSchedulePostsPayload(BaseModel):
    posts: list[ScheduledPostItem] = Field(min_length=1, max_length=100)


class UpdateScheduledPostPayload(BaseModel):
    status: str | None = None
    content: str | None = None
    scheduled_for: str | None = None


class MarketingGeneratePayload(BaseModel):
    kind: str
    topic: str = Field(min_length=1, max_length=300)
    target_audience: str = Field(default="salon clients", max_length=200)
    tone: str = Field(default="warm and authoritative", max_length=100)
    keywords: list[str] = Field(default_factory=list)
    platform: str = Field(default="instagram", max_length=32)


class PhotoshopPrepPayload(BaseModel):
    asset_name: str = Field(min_length=1, max_length=160)
    preset: str = Field(default="ig_post")
    brand_colors: list[str] = Field(default_factory=list)
    headline: str = Field(default="", max_length=240)
    subheadline: str = Field(default="", max_length=240)
    aspect_ratio: str = Field(default="1:1", max_length=16)


class VideoPrepPayload(BaseModel):
    asset_name: str = Field(min_length=1, max_length=160)
    source_duration_seconds: float = Field(gt=0)
    target_format: str = Field(default="reels_9_16")
    captions_enabled: bool = True
    music_mood: str = Field(default="upbeat_luxe", max_length=64)
    cuts: list[dict[str, Any]] = Field(default_factory=list)


class KanbanColumnCreatePayload(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    position: int | None = Field(default=None, ge=0)


class KanbanColumnUpdatePayload(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    position: int | None = Field(default=None, ge=0)


class KanbanTaskCreatePayload(BaseModel):
    column_id: str = Field(min_length=4, max_length=64)
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=4000)
    priority: str = Field(default="medium")
    assignee_member_id: str | None = None
    due_date: str | None = None
    labels: list[str] = Field(default_factory=list)


class KanbanTaskUpdatePayload(BaseModel):
    column_id: str | None = None
    title: str | None = None
    description: str | None = None
    priority: str | None = None
    assignee_member_id: str | None = None
    due_date: str | None = None
    labels: list[str] | None = None


class ExcalidrawScenePayload(BaseModel):
    title: str = Field(default="Untitled Board", max_length=160)
    elements: list[dict[str, Any]] = Field(default_factory=list)
    app_state: dict[str, Any] = Field(default_factory=dict)
    files: dict[str, Any] = Field(default_factory=dict)


class MeetingNoteCreatePayload(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    meeting_date: str = Field(default="")
    attendees: list[str] = Field(default_factory=list)
    summary: str = Field(default="", max_length=8000)
    action_items: list[str] = Field(default_factory=list)


class MeetingNoteUpdatePayload(BaseModel):
    title: str | None = None
    summary: str | None = None
    attendees: list[str] | None = None
    action_items: list[str] | None = None


class ColdEmailCampaignPayload(BaseModel):
    campaign_name: str = Field(min_length=1, max_length=160)
    subject_template: str = Field(min_length=1, max_length=300)
    body_template: str = Field(min_length=1, max_length=8000)
    recipients: list[dict[str, Any]] = Field(min_length=1, max_length=500)
    dry_run: bool = True


class ZapierTriggerPayload(BaseModel):
    event_type: str = Field(min_length=1, max_length=80)
    webhook_url: str = Field(min_length=8, max_length=512)
    secret: str = Field(default="", max_length=128)
    enabled: bool = True


class ZapierDispatchPayload(BaseModel):
    event_type: str = Field(min_length=1, max_length=80)
    payload: dict[str, Any] = Field(default_factory=dict)
    live_dispatch: bool = False


class ExecAssistantQueryPayload(BaseModel):
    query: str = Field(min_length=1, max_length=1000)
    channel: str = Field(default="whatsapp", max_length=32)
    period_days: int = Field(default=30, ge=1, le=365)


# --- Workspace-Scoped Tenant Dependency (Session token, Clerk JWT, or Local/Test SQLite Fallback) ---

_CURRENT_IMPERSONATION_TOKEN: ContextVar[str | None] = ContextVar(
    "omnivoice_impersonation_token", default=None
)


def _extract_caller_email_for_impersonation(authorization: str | None) -> str:
    if not authorization:
        return ""
    if is_internal_session_authorization(authorization):
        user = get_current_user_from_token(authorization)
        return str((user or {}).get("email") or "").strip().lower()
    if os.getenv("OMNI_CLERK_ISSUER"):
        try:
            from backend.routers.customer_care import require_care_tenant
            import jwt as _jwt

            require_care_tenant(authorization)
            raw_token = authorization.partition(" ")[2].strip() if " " in authorization else authorization.strip()
            claims = _jwt.decode(raw_token, options={"verify_signature": False})
            return str(claims.get("email") or claims.get("primary_email_address") or "").strip().lower()
        except Exception:
            return ""
    return ""


def resolve_workspace_tenant(
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    x_omnivoice_impersonation: Annotated[str | None, Header(alias="X-OmniVoice-Impersonation")] = None,
    tenant_id: str | None = Query(default=None),
) -> str:
    """Resolve workspace/tenant ID from a logged-in session token, Clerk JWT, verified Founder impersonation, or headers/query."""
    _CURRENT_IMPERSONATION_TOKEN.set(x_omnivoice_impersonation)
    if x_omnivoice_impersonation:
        from backend.routers.founder_support import verify_impersonation_token

        caller_email = _extract_caller_email_for_impersonation(authorization)
        imp_claims = verify_impersonation_token(
            x_omnivoice_impersonation,
            expected_founder_email=caller_email or None,
        )
        if imp_claims and imp_claims.get("target_tenant_id"):
            return str(imp_claims["target_tenant_id"]).strip()

    return resolve_authenticated_workspace_tenant(
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        x_tenant_id=x_tenant_id,
        query_tenant_id=tenant_id,
        default_tenant="salon",
        strict_bearer_without_issuer=False,
    )


WorkspaceTenant = Annotated[str, Depends(resolve_workspace_tenant)]


# --- Bulk Marketing & Post Scheduler ---


@router.post("/posts/bulk-schedule")
def api_bulk_schedule_posts(payload: BulkSchedulePostsPayload, tenant: WorkspaceTenant):
    posts = bulk_schedule_posts(tenant, [p.model_dump() for p in payload.posts], actor="clerk_admin")
    return {"status": "success", "count": len(posts), "posts": posts}


@router.get("/posts")
def api_list_scheduled_posts(
    tenant: WorkspaceTenant,
    platform: str | None = Query(default=None),
    status: str | None = Query(default=None),
):
    return {"status": "success", "posts": list_scheduled_posts(tenant, platform=platform, status=status)}


@router.patch("/posts/{post_id}")
def api_update_scheduled_post(post_id: str, payload: UpdateScheduledPostPayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "post": update_scheduled_post(
            tenant,
            post_id,
            status=payload.status,
            content=payload.content,
            scheduled_for=payload.scheduled_for,
        ),
    }


@router.delete("/posts/{post_id}")
def api_delete_scheduled_post(post_id: str, tenant: WorkspaceTenant):
    return {"status": "success", **delete_scheduled_post(tenant, post_id)}


@router.post("/marketing/generate")
def api_generate_marketing_content(payload: MarketingGeneratePayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "generated": generate_marketing_content(
            tenant,
            kind=payload.kind,
            topic=payload.topic,
            target_audience=payload.target_audience,
            tone=payload.tone,
            keywords=payload.keywords,
            platform=payload.platform,
        ),
    }


@router.post("/assets/photoshop-prep")
def api_photoshop_prep(payload: PhotoshopPrepPayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "asset": prepare_photoshop_asset(
            tenant,
            asset_name=payload.asset_name,
            preset=payload.preset,
            brand_colors=payload.brand_colors,
            headline=payload.headline,
            subheadline=payload.subheadline,
            aspect_ratio=payload.aspect_ratio,
        ),
    }


@router.post("/assets/video-prep")
def api_video_prep(payload: VideoPrepPayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "asset": prepare_video_edit_spec(
            tenant,
            asset_name=payload.asset_name,
            source_duration_seconds=payload.source_duration_seconds,
            target_format=payload.target_format,
            captions_enabled=payload.captions_enabled,
            music_mood=payload.music_mood,
            cuts=payload.cuts,
        ),
    }


# --- Jira-style Kanban Board ---


@router.get("/kanban/board")
def api_get_kanban_board(tenant: WorkspaceTenant):
    return {"status": "success", "board": get_kanban_board(tenant)}


@router.post("/kanban/columns")
def api_create_kanban_column(payload: KanbanColumnCreatePayload, tenant: WorkspaceTenant):
    return {"status": "success", "column": create_kanban_column(tenant, payload.name, payload.position)}


@router.patch("/kanban/columns/{column_id}")
def api_update_kanban_column(column_id: str, payload: KanbanColumnUpdatePayload, tenant: WorkspaceTenant):
    return {"status": "success", "column": update_kanban_column(tenant, column_id, payload.name, payload.position)}


@router.delete("/kanban/columns/{column_id}")
def api_delete_kanban_column(column_id: str, tenant: WorkspaceTenant):
    return {"status": "success", **delete_kanban_column(tenant, column_id)}


@router.post("/kanban/tasks")
def api_create_kanban_task(payload: KanbanTaskCreatePayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "task": create_kanban_task(
            tenant,
            column_id=payload.column_id,
            title=payload.title,
            description=payload.description,
            priority=payload.priority,
            assignee_member_id=payload.assignee_member_id,
            due_date=payload.due_date,
            labels=payload.labels,
        ),
    }


@router.patch("/kanban/tasks/{task_id}")
def api_update_kanban_task(task_id: str, payload: KanbanTaskUpdatePayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "task": update_kanban_task(
            tenant,
            task_id,
            column_id=payload.column_id,
            title=payload.title,
            description=payload.description,
            priority=payload.priority,
            assignee_member_id=payload.assignee_member_id,
            due_date=payload.due_date,
            labels=payload.labels,
        ),
    }


@router.delete("/kanban/tasks/{task_id}")
def api_delete_kanban_task(task_id: str, tenant: WorkspaceTenant):
    return {"status": "success", **delete_kanban_task(tenant, task_id)}


# --- Collaboration: Excalidraw & Meeting Notes ---


@router.put("/excalidraw/{scene_key}")
def api_save_excalidraw_scene(scene_key: str, payload: ExcalidrawScenePayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "scene": save_excalidraw_scene(
            tenant,
            scene_key=scene_key,
            title=payload.title,
            elements=payload.elements,
            app_state=payload.app_state,
            files=payload.files,
            actor="clerk_admin",
        ),
    }


@router.get("/excalidraw/{scene_key}")
def api_get_excalidraw_scene(scene_key: str, tenant: WorkspaceTenant):
    return {"status": "success", "scene": get_excalidraw_scene(tenant, scene_key)}


@router.get("/excalidraw")
def api_list_excalidraw_scenes(tenant: WorkspaceTenant):
    return {"status": "success", "scenes": list_excalidraw_scenes(tenant)}


@router.post("/meeting-notes")
def api_create_meeting_note(payload: MeetingNoteCreatePayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "note": create_meeting_note(
            tenant,
            title=payload.title,
            meeting_date=payload.meeting_date,
            attendees=payload.attendees,
            summary=payload.summary,
            action_items=payload.action_items,
            actor="clerk_admin",
        ),
    }


@router.get("/meeting-notes")
def api_list_meeting_notes(tenant: WorkspaceTenant):
    return {"status": "success", "notes": list_meeting_notes(tenant)}


@router.patch("/meeting-notes/{note_id}")
def api_update_meeting_note(note_id: str, payload: MeetingNoteUpdatePayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "note": update_meeting_note(
            tenant,
            note_id,
            title=payload.title,
            summary=payload.summary,
            attendees=payload.attendees,
            action_items=payload.action_items,
        ),
    }


@router.delete("/meeting-notes/{note_id}")
def api_delete_meeting_note(note_id: str, tenant: WorkspaceTenant):
    return {"status": "success", **delete_meeting_note(tenant, note_id)}


# --- Cold-Email Campaigns & Zapier Triggers ---


@router.post("/campaigns/cold-email")
def api_run_cold_email_campaign(payload: ColdEmailCampaignPayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "campaign": run_cold_email_campaign(
            tenant,
            campaign_name=payload.campaign_name,
            subject_template=payload.subject_template,
            body_template=payload.body_template,
            recipients=payload.recipients,
            dry_run=payload.dry_run,
            actor="clerk_admin",
        ),
    }


@router.get("/campaigns/cold-email")
def api_list_cold_email_campaigns(tenant: WorkspaceTenant):
    return {"status": "success", "campaigns": list_cold_email_campaigns(tenant)}


@router.post("/zapier/triggers")
def api_register_zapier_trigger(payload: ZapierTriggerPayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "trigger": register_zapier_trigger(
            tenant,
            event_type=payload.event_type,
            webhook_url=payload.webhook_url,
            secret=payload.secret,
            enabled=payload.enabled,
        ),
    }


@router.get("/zapier/triggers")
def api_list_zapier_triggers(tenant: WorkspaceTenant):
    return {"status": "success", "triggers": list_zapier_triggers(tenant)}


@router.delete("/zapier/triggers/{trigger_id}")
def api_delete_zapier_trigger(trigger_id: str, tenant: WorkspaceTenant):
    return {"status": "success", **delete_zapier_trigger(tenant, trigger_id)}


@router.post("/zapier/dispatch")
def api_dispatch_zapier_event(payload: ZapierDispatchPayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "dispatch": dispatch_zapier_event(
            tenant,
            event_type=payload.event_type,
            payload=payload.payload,
            live_dispatch=payload.live_dispatch,
        ),
    }


# --- WhatsApp-First AI Executive Assistant ---


@router.post("/exec-assistant/query")
def api_exec_assistant_query(payload: ExecAssistantQueryPayload, tenant: WorkspaceTenant):
    return {
        "status": "success",
        "response": query_executive_assistant(
            tenant,
            query=payload.query,
            channel=payload.channel,
            period_days=payload.period_days,
        ),
    }


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _ensure_org_crm_tables(db: Any) -> None:
    """Idempotently create workspace team, assignment, and CRM tables."""
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS workspace_team_members (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            name TEXT NOT NULL,
            email TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'Member',
            department TEXT NOT NULL DEFAULT 'Operations',
            status TEXT NOT NULL DEFAULT 'Pending',
            clerk_invitation_id TEXT,
            last_active TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    for col_def in (
        "clerk_org_id TEXT",
        "clerk_user_id TEXT",
        "invite_token TEXT",
        "invited_by TEXT NOT NULL DEFAULT ''",
        "invited_by_email TEXT NOT NULL DEFAULT ''",
        "workspace_name TEXT NOT NULL DEFAULT ''",
        "accepted_at TEXT",
        "email_channel TEXT NOT NULL DEFAULT ''",
    ):
        try:
            db.execute(f"ALTER TABLE workspace_team_members ADD COLUMN {col_def}")
        except Exception:
            conn = getattr(db, "conn", None)
            if conn is not None:
                try:
                    conn.rollback()
                except Exception:
                    pass
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS workspace_work_assignments (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            assignee_member_id TEXT,
            assignee_name TEXT NOT NULL DEFAULT 'Unassigned',
            entity_type TEXT NOT NULL DEFAULT 'task',
            entity_id TEXT,
            priority TEXT NOT NULL DEFAULT 'medium',
            status TEXT NOT NULL DEFAULT 'Open',
            due_date TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    for col_def in (
        "pinned INTEGER NOT NULL DEFAULT 0",
        "notify_email INTEGER NOT NULL DEFAULT 1",
        "assignee_email TEXT NOT NULL DEFAULT ''",
        "email_dispatched INTEGER NOT NULL DEFAULT 0",
    ):
        try:
            db.execute(f"ALTER TABLE workspace_work_assignments ADD COLUMN {col_def}")
        except Exception:
            conn = getattr(db, "conn", None)
            if conn is not None:
                try:
                    conn.rollback()
                except Exception:
                    pass
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS workspace_customer_care_complaints (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            customer_name TEXT NOT NULL,
            customer_email TEXT NOT NULL DEFAULT '',
            customer_phone TEXT NOT NULL DEFAULT '',
            channel TEXT NOT NULL DEFAULT 'Voice AI',
            subject TEXT NOT NULL,
            description TEXT NOT NULL,
            sentiment_label TEXT NOT NULL DEFAULT 'complaining',
            ai_score INTEGER NOT NULL DEFAULT 30,
            ai_reviewer TEXT NOT NULL DEFAULT 'Claude + OmniVoice QA',
            status TEXT NOT NULL DEFAULT 'open',
            created_at TEXT NOT NULL
        )
        """
    )
    for col_def in (
        "clerk_org_id TEXT",
        "clerk_user_id TEXT",
        "invite_token TEXT",
        "invited_by TEXT NOT NULL DEFAULT ''",
        "invited_by_email TEXT NOT NULL DEFAULT ''",
        "workspace_name TEXT NOT NULL DEFAULT ''",
        "accepted_at TEXT",
        "email_channel TEXT NOT NULL DEFAULT ''",
    ):
        try:
            db.execute(f"ALTER TABLE workspace_team_members ADD COLUMN {col_def}")
        except Exception:
            conn = getattr(db, "conn", None)
            if conn is not None:
                try:
                    conn.rollback()
                except Exception:
                    pass
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS workspace_crm_customers (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            name TEXT NOT NULL,
            phone TEXT NOT NULL DEFAULT '',
            email TEXT NOT NULL DEFAULT '',
            company_or_segment TEXT NOT NULL DEFAULT 'Salon Client',
            status TEXT NOT NULL DEFAULT 'Lead',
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


VALID_WORKSPACE_ROLES = ("FOUNDER", "Owner", "Admin", "Manager", "Member")
_ROLE_CANONICAL_MAP = {r.lower(): r for r in VALID_WORKSPACE_ROLES}
_INVITE_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _normalize_workspace_role(raw: str | None) -> str:
    cleaned = (raw or "").strip().lower()
    resolved = _ROLE_CANONICAL_MAP.get(cleaned)
    if not resolved:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid workspace role '{raw}'. Must be one of: {', '.join(VALID_WORKSPACE_ROLES)}.",
        )
    return resolved


def _validate_invite_email(raw: str | None) -> str:
    cleaned = (raw or "").strip().lower()
    if not _INVITE_EMAIL_RE.match(cleaned):
        raise HTTPException(status_code=400, detail="Please provide a valid teammate email address.")
    return cleaned


def _derive_name_from_email(email: str) -> str:
    local = email.split("@", 1)[0]
    parts = [p for p in re.split(r"[._+-]+", local) if p]
    return " ".join(p.capitalize() for p in parts) if parts else "Teammate"


def _build_workspace_invite_url(invite_token: str | None, email: str) -> str | None:
    if not invite_token:
        return None
    base = (os.getenv("APP_BASE_URL") or "https://omnivoice.chat").strip().rstrip("/")
    if not base.startswith(("http://", "https://")):
        base = "https://omnivoice.chat"
    qs = urlencode({"invite": invite_token, "email": email})
    return f"{base}/workspace?{qs}"


def _row_to_member(row: Any) -> dict[str, Any]:
    r = dict(row)
    status = r["status"]
    invite_url = (
        _build_workspace_invite_url(r.get("invite_token"), r["email"])
        if status == "Pending" and r.get("invite_token")
        else None
    )
    is_founder = is_default_founder_member(email=r.get("email"), role=r.get("role"))
    return {
        "id": r["id"],
        "tenant_id": r["tenant_id"],
        "name": r["name"],
        "email": r["email"],
        "role": r["role"],
        "department": r["department"],
        "status": status,
        "clerk_invitation_id": r.get("clerk_invitation_id"),
        "clerk_org_id": r.get("clerk_org_id"),
        "clerk_user_id": r.get("clerk_user_id"),
        "clerk_invited": bool(r.get("clerk_invitation_id")),
        "invite_url": invite_url,
        "invited_by": r.get("invited_by") or "",
        "email_channel": r.get("email_channel") or "",
        "accepted_at": r.get("accepted_at"),
        "lastActive": r["last_active"],
        "created_at": r["created_at"],
        "is_platform_founder": is_founder,
        "exclude_from_count": is_founder,
    }


def _row_to_assignment(row: Any) -> dict[str, Any]:
    r = dict(row)
    r["pinned"] = bool(r.get("pinned", 0))
    r["notify_email"] = bool(r.get("notify_email", 1))
    r["assignee_email"] = str(r.get("assignee_email") or "")
    r["email_dispatched"] = bool(r.get("email_dispatched", 0))
    return r


def _row_to_customer(row: Any) -> dict[str, Any]:
    r = dict(row)
    return {
        "id": r["id"],
        "tenant_id": r["tenant_id"],
        "name": r["name"],
        "phone": r["phone"],
        "email": r["email"],
        "companyOrSegment": r["company_or_segment"],
        "status": r["status"],
        "tags": json.loads(r.get("tags_json") or "[]"),
        "assignedMemberId": r.get("assigned_member_id") or "",
        "assignedMemberName": r.get("assigned_member_name") or "",
        "lastInteraction": r["last_interaction"],
        "totalInteractions": r["total_interactions"],
        "notes": json.loads(r.get("notes_json") or "[]"),
        "activities": json.loads(r.get("activities_json") or "[]"),
    }


# --- Organization Member Management & Clerk Invitations ---


class TeamInvitePayload(BaseModel):
    name: str = Field(default="", max_length=120)
    email: str = Field(min_length=3, max_length=200)
    role: str = Field(default="Member", max_length=32)
    department: str = Field(default="Operations", max_length=80)
    clerk_org_id: str | None = Field(default=None, max_length=128)
    inviter_user_id: str | None = Field(default=None, max_length=128)
    inviter_name: str | None = Field(default=None, max_length=120)
    inviter_email: str | None = Field(default=None, max_length=200)
    workspace_name: str | None = Field(default=None, max_length=160)


class TeamMemberUpdatePayload(BaseModel):
    role: str | None = Field(default=None, max_length=32)
    department: str | None = Field(default=None, max_length=80)
    status: str | None = Field(default=None, max_length=32)


class AcceptInvitePayload(BaseModel):
    invite_token: str = Field(min_length=8, max_length=256)
    email: str = Field(default="", max_length=200)
    clerk_user_id: str = Field(default="", max_length=128)
    user_id: str = Field(default="", max_length=128)


def _clerk_role_for_workspace(role: str) -> str:
    clean = role.strip().lower()
    if clean in ("founder", "owner", "admin"):
        return "org:admin"
    if clean == "manager":
        return "org:manager"
    return "org:member"


def _extract_actor_clerk_user_id(actor_user: dict[str, Any] | None) -> str | None:
    if not isinstance(actor_user, dict):
        return None
    for key in ("clerk_user_id", "_clerk_user_id", "id", "user_id"):
        val = str(actor_user.get(key) or "").strip()
        if val.startswith("user_"):
            return val
    actor_email = str(actor_user.get("email") or "").strip().lower()
    if actor_email:
        try:
            with DBConnectionContext() as db:
                row = db.execute(
                    'SELECT clerk_user_id FROM "User_database" WHERE LOWER(gmail) = ? AND clerk_user_id IS NOT NULL AND clerk_user_id != \'\' ORDER BY created_at DESC LIMIT 1',
                    (actor_email,),
                ).fetchone()
                if row is not None:
                    uid = str((dict(row) if not isinstance(row, dict) else row).get("clerk_user_id") or "").strip()
                    if uid.startswith("user_"):
                        return uid
        except Exception:
            pass
    return None


def _resolve_clerk_org_admin_user_id(clerk_org_id: str, secret: str) -> str | None:
    """Look up an org:admin Clerk user_id for an organization when inviter_user_id is absent."""
    try:
        resp = httpx.get(
            f"https://api.clerk.com/v1/organizations/{clerk_org_id}/memberships",
            headers={"Authorization": f"Bearer {secret}"},
            params={"limit": 20},
            timeout=5.0,
        )
        if resp.status_code != 200:
            return None
        payload = resp.json()
        items = payload.get("data") if isinstance(payload, dict) else payload
        if not isinstance(items, list) or not items:
            return None
        fallback_uid: str | None = None
        for item in items:
            if not isinstance(item, dict):
                continue
            pub = item.get("public_user_data") or {}
            uid = str(pub.get("user_id") or "").strip()
            if not uid:
                continue
            if fallback_uid is None:
                fallback_uid = uid
            if str(item.get("role") or "").strip().lower() in {"org:admin", "admin"}:
                return uid
        return fallback_uid
    except Exception:
        return None


def _try_clerk_org_invite(
    email: str,
    role: str,
    clerk_org_id: str | None,
    inviter_user_id: str | None = None,
    redirect_url: str | None = None,
    public_metadata: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Best-effort Clerk Organization invitation when CLERK_SECRET_KEY & org_id are configured."""
    secret = os.getenv("CLERK_SECRET_KEY", "").strip()
    if not secret or not clerk_org_id or os.getenv("OFFLINE_AI_ONLY") == "1":
        return {"invited": False, "invitation_id": None, "invitation_url": None, "error": None}
    clerk_role = _clerk_role_for_workspace(role)
    body: dict[str, Any] = {
        "email_address": email,
        "role": clerk_role,
    }
    resolved_inviter = (inviter_user_id or "").strip() or _resolve_clerk_org_admin_user_id(clerk_org_id, secret)
    if resolved_inviter:
        body["inviter_user_id"] = resolved_inviter
    if redirect_url and redirect_url.strip():
        body["redirect_url"] = redirect_url.strip()
    if public_metadata:
        body["public_metadata"] = public_metadata
    try:
        headers = {"Authorization": f"Bearer {secret}", "Content-Type": "application/json"}
        resp = httpx.post(
            f"https://api.clerk.com/v1/organizations/{clerk_org_id}/invitations",
            headers=headers,
            json=body,
            timeout=6.0,
        )
        # On Clerk instances where custom org:manager role isn't created (HTTP 400/404/422),
        # retry Clerk with least-privilege org:member while Neon DB & public_metadata preserve Manager.
        if resp.status_code in (400, 404, 422) and clerk_role == "org:manager":
            body = {**body, "role": "org:member"}
            resp = httpx.post(
                f"https://api.clerk.com/v1/organizations/{clerk_org_id}/invitations",
                headers=headers,
                json=body,
                timeout=6.0,
            )
        if resp.status_code in (400, 422) and "redirect_url" in body:
            err_text = (getattr(resp, "text", "") or "").lower()
            if "redirect_url" in err_text or "url" in err_text:
                no_redir_body = {k: v for k, v in body.items() if k != "redirect_url"}
                resp = httpx.post(
                    f"https://api.clerk.com/v1/organizations/{clerk_org_id}/invitations",
                    headers=headers,
                    json=no_redir_body,
                    timeout=6.0,
                )
        if resp.status_code in (200, 201):
            data = resp.json()
            return {
                "invited": True,
                "invitation_id": data.get("id"),
                "invitation_url": data.get("url"),
                "error": None,
            }
        err_detail = ""
        try:
            err_json = resp.json()
            errors = err_json.get("errors") if isinstance(err_json, dict) else None
            if isinstance(errors, list) and errors:
                err_detail = errors[0].get("long_message") or errors[0].get("message") or ""
        except Exception:
            pass
        return {
            "invited": False,
            "invitation_id": None,
            "invitation_url": None,
            "error": err_detail or f"Clerk HTTP {resp.status_code}",
        }
    except Exception as exc:
        return {"invited": False, "invitation_id": None, "invitation_url": None, "error": str(exc)}


def _try_clerk_org_update_role(
    clerk_org_id: str | None,
    clerk_user_id: str | None,
    role: str,
) -> bool:
    """Sync workspace role update to Clerk Organization membership when linked."""
    secret = os.getenv("CLERK_SECRET_KEY", "").strip()
    if not secret or not clerk_org_id or not clerk_user_id or os.getenv("OFFLINE_AI_ONLY") == "1":
        return False
    clerk_role = _clerk_role_for_workspace(role)
    try:
        resp = httpx.patch(
            f"https://api.clerk.com/v1/organizations/{clerk_org_id}/memberships/{clerk_user_id}",
            headers={"Authorization": f"Bearer {secret}", "Content-Type": "application/json"},
            json={"role": clerk_role},
            timeout=6.0,
        )
        if resp.status_code in (400, 404, 422) and clerk_role == "org:manager":
            resp = httpx.patch(
                f"https://api.clerk.com/v1/organizations/{clerk_org_id}/memberships/{clerk_user_id}",
                headers={"Authorization": f"Bearer {secret}", "Content-Type": "application/json"},
                json={"role": "org:member"},
                timeout=6.0,
            )
        return resp.status_code in (200, 201)
    except Exception:
        return False


def _try_clerk_org_revoke_or_remove(
    clerk_org_id: str | None,
    clerk_invitation_id: str | None,
    clerk_user_id: str | None,
    requesting_user_id: str | None = None,
) -> bool:
    """Revoke pending Clerk org invite or remove active Clerk org membership."""
    secret = os.getenv("CLERK_SECRET_KEY", "").strip()
    if not secret or not clerk_org_id or os.getenv("OFFLINE_AI_ONLY") == "1":
        return False
    headers = {"Authorization": f"Bearer {secret}", "Content-Type": "application/json"}
    try:
        if clerk_invitation_id:
            payload = {"requesting_user_id": requesting_user_id} if requesting_user_id else {}
            resp = httpx.post(
                f"https://api.clerk.com/v1/organizations/{clerk_org_id}/invitations/{clerk_invitation_id}/revoke",
                headers=headers,
                json=payload,
                timeout=6.0,
            )
            return resp.status_code in (200, 201, 204)
        if clerk_user_id:
            resp = httpx.delete(
                f"https://api.clerk.com/v1/organizations/{clerk_org_id}/memberships/{clerk_user_id}",
                headers=headers,
                timeout=6.0,
            )
            return resp.status_code in (200, 204)
    except Exception:
        return False
    return False


def _count_active_owners(db: Any, tenant: str) -> int:
    row = db.execute(
        """
        SELECT COUNT(*) AS cnt FROM workspace_team_members
        WHERE tenant_id = ? AND role = 'Owner' AND status = 'Active'
        """,
        (tenant,),
    ).fetchone()
    if row is None:
        return 0
    return int(dict(row).get("cnt", 0))


def _resolve_actor_workspace_role(
    authorization: str | None,
    tenant: str,
    *,
    require_auth: bool = False,
) -> tuple[str, dict[str, Any] | None]:
    """Resolve the authoritative server-assigned workspace role for the caller.

    Roles are NEVER self-assigned: team invitations/updates in ``workspace_team_members``
    (set exclusively by the workspace Owner) take precedence over client claims.
    Production / authenticated routes strictly require a valid session token (HTTP 401
    when missing or forged); only local offline pytest suites without Bearer headers
    resolve as Owner on non-strict routes.
    """
    if not authorization:
        active_imp_token = _CURRENT_IMPERSONATION_TOKEN.get()
        if active_imp_token:
            from backend.routers.founder_support import verify_impersonation_token

            imp_claims = verify_impersonation_token(
                active_imp_token,
                expected_tenant_id=tenant,
            )
            if imp_claims:
                return PLATFORM_FOUNDER_ROLE, {
                    "id": str(imp_claims.get("audit_id") or "founder_imp"),
                    "email": str(imp_claims.get("founder_email") or ""),
                    "impersonated_tenant_id": tenant,
                }
        is_local_test = bool(os.getenv("PYTEST_CURRENT_TEST")) or os.getenv("OFFLINE_AI_ONLY") == "1"
        if require_auth or not is_local_test:
            raise HTTPException(
                status_code=401,
                detail="Authentication required to access workspace resources.",
            )
        return "Owner", None

    if is_internal_session_authorization(authorization):
        user = get_current_user_from_token(authorization)
        if not user:
            raise HTTPException(status_code=401, detail="Invalid or expired session token")
        user_email = str(user.get("email") or "").strip().lower()
        user_id = str(user.get("id") or "").strip()

        # Verified Platform Founder impersonation grants full Master FOUNDER access to the target customer tenant
        active_imp_token = _CURRENT_IMPERSONATION_TOKEN.get()
        if active_imp_token and user_email:
            from backend.routers.founder_support import verify_impersonation_token

            imp_claims = verify_impersonation_token(
                active_imp_token,
                expected_founder_email=user_email,
                expected_tenant_id=tenant,
            )
            if imp_claims:
                return PLATFORM_FOUNDER_ROLE, user

        # Default Platform Founder holds SUPER ADMIN Master FOUNDER access on every workspace
        if is_platform_founder_email(user_email):
            try:
                ensure_default_founder_membership(tenant)
            except Exception:
                pass
            return PLATFORM_FOUNDER_ROLE, user

        init_db()
        with DBConnectionContext() as db:
            _ensure_org_crm_tables(db)
            if user_email:
                row = db.execute(
                    """
                    SELECT role, status FROM workspace_team_members
                    WHERE tenant_id = ? AND LOWER(email) = ?
                      AND LOWER(COALESCE(status, 'active')) NOT IN ('revoked', 'removed', 'suspended')
                    ORDER BY created_at DESC LIMIT 1
                    """,
                    (tenant, user_email),
                ).fetchone()
                if row is not None:
                    resolved_row_role = _normalize_workspace_role(str(dict(row).get("role") or "Member"))
                    if resolved_row_role == PLATFORM_FOUNDER_ROLE and not is_platform_founder_email(user_email):
                        resolved_row_role = "Member"
                    return resolved_row_role, user

            try:
                mem = db.execute(
                    """
                    SELECT role FROM user_workspace_memberships
                    WHERE (user_id = ? OR (? != '' AND LOWER(email) = ?))
                      AND (tenant_id = ? OR LOWER(tenant_id) = ?)
                    LIMIT 1
                    """,
                    (user_id, user_email, user_email, tenant, tenant.lower()),
                ).fetchone()
                if mem is not None:
                    raw_mem_role = str(dict(mem).get("role") or "").strip().lower()
                    if raw_mem_role == "founder":
                        return (
                            PLATFORM_FOUNDER_ROLE if is_platform_founder_email(user_email) else "Member"
                        ), user
                    if raw_mem_role in {"owner", "org:admin"}:
                        return "Owner", user
                    if raw_mem_role == "admin":
                        own_tid = str(user.get("tenant_id") or "").strip()
                        sess_tid = str(user.get("_session_tenant_id") or "").strip()
                        sess_oid = str(user.get("_session_org_id") or "").strip()
                        if tenant in {own_tid, sess_tid, sess_oid}:
                            return "Owner", user
                        return "Admin", user
                    if raw_mem_role in {"manager", "org:manager"}:
                        return "Manager", user
                    if raw_mem_role in {"member", "staff", "viewer", "user"}:
                        return "Member", user
            except Exception:
                pass

        own_tid = str(user.get("tenant_id") or "").strip()
        sess_tid = str(user.get("_session_tenant_id") or "").strip()
        sess_oid = str(user.get("_session_org_id") or "").strip()
        if tenant in {own_tid, sess_tid, sess_oid}:
            return "Owner", user
        return "Member", user

    if os.getenv("OMNI_CLERK_ISSUER"):
        from backend.routers.customer_care import require_care_tenant
        import jwt as _jwt

        require_care_tenant(authorization)
        raw_token = authorization.partition(" ")[2].strip() if " " in authorization else authorization.strip()
        try:
            claims = _jwt.decode(raw_token, options={"verify_signature": False})
            clerk_email = str(claims.get("email") or claims.get("primary_email_address") or "").strip().lower()
            clerk_sub = str(claims.get("sub") or "")
            active_imp_token = _CURRENT_IMPERSONATION_TOKEN.get()
            if active_imp_token and clerk_email:
                from backend.routers.founder_support import verify_impersonation_token

                imp_claims = verify_impersonation_token(
                    active_imp_token,
                    expected_founder_email=clerk_email,
                    expected_tenant_id=tenant,
                )
                if imp_claims:
                    return PLATFORM_FOUNDER_ROLE, {"id": clerk_sub, "email": clerk_email}
            if is_platform_founder_email(clerk_email):
                try:
                    ensure_default_founder_membership(tenant)
                except Exception:
                    pass
                return PLATFORM_FOUNDER_ROLE, {"id": clerk_sub, "email": clerk_email}
            org_claim = claims.get("o") if isinstance(claims.get("o"), dict) else {}
            raw_rol = str(org_claim.get("rol") or claims.get("org_role") or "").strip().lower()
            if raw_rol in {"admin", "org:admin", "owner"}:
                return "Owner", {"id": clerk_sub, "email": clerk_email}
            if raw_rol in {"manager", "org:manager"}:
                return "Manager", {"id": clerk_sub, "email": clerk_email}
            if raw_rol in {"member", "org:member"}:
                return "Member", {"id": clerk_sub, "email": clerk_email}
        except Exception:
            pass
        return "Owner", None

    raise HTTPException(status_code=401, detail="Invalid or expired session token")


def _require_owner_role(
    authorization: str | None,
    tenant: str,
    *,
    require_auth: bool = False,
) -> tuple[str, dict[str, Any] | None]:
    role, user = _resolve_actor_workspace_role(authorization, tenant, require_auth=require_auth)
    if role not in {PLATFORM_FOUNDER_ROLE, "Owner"}:
        raise HTTPException(
            status_code=403,
            detail=f"Only the workspace Owner can perform this action (your assigned role is {role}).",
        )
    return role, user


class OrgQuotaCheckPayload(BaseModel):
    current_org_count: int | None = Field(default=None, ge=0, le=500)


@router.get("/organizations/quota")
def api_get_organization_quota(
    tenant: WorkspaceTenant,
    current_org_count: int | None = Query(default=None, ge=0, le=500),
    authorization: Annotated[str | None, Header()] = None,
):
    _, user = _resolve_actor_workspace_role(authorization, tenant)
    quota = get_organization_quota(
        tenant,
        user_id=str((user or {}).get("id") or ""),
        email=str((user or {}).get("email") or ""),
        current_org_count=current_org_count,
    )
    return {"status": "success", "quota": quota}


@router.post("/organizations/check-create")
def api_check_create_organization(
    payload: OrgQuotaCheckPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
):
    _, user = _resolve_actor_workspace_role(authorization, tenant)
    quota = get_organization_quota(
        tenant,
        user_id=str((user or {}).get("id") or ""),
        email=str((user or {}).get("email") or ""),
        current_org_count=payload.current_org_count,
    )
    if not quota["can_create_organization"]:
        tier_label = quota["plan_tier"].title()
        raise HTTPException(
            status_code=403,
            detail=(
                f"Organization limit reached for {tier_label} Tier "
                f"({quota['current_organizations']}/{quota['max_organizations']} organizations). "
                "Upgrade your plan (Free: 3, Standard: 3, Advanced: 10, Premium: 30) to create more organizations."
            ),
        )
    return {"status": "success", "allowed": True, "quota": quota}


# Strict tenant RBAC role hierarchy (highest to lowest): Owner > Manager > Admin > Member
# Default Platform FOUNDER sits above all tenant roles at rank 5 (Super Admin Master).
ROLE_HIERARCHY: tuple[str, ...] = ("Owner", "Manager", "Admin", "Member")
ROLE_RANK: dict[str, int] = {
    PLATFORM_FOUNDER_ROLE: 5,
    "Owner": 4,
    "Manager": 3,
    "Admin": 2,
    "Member": 1,
}
ASSIGNABLE_ROLES: tuple[str, ...] = ("Manager", "Admin", "Member")


@router.get("/me/role")
def api_get_my_workspace_role(
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
):
    role, user = _resolve_actor_workspace_role(authorization, tenant)
    is_founder = role == PLATFORM_FOUNDER_ROLE
    has_owner_authority = role in {PLATFORM_FOUNDER_ROLE, "Owner"}
    return {
        "status": "success",
        "tenant_id": tenant,
        "role": role,
        "role_rank": ROLE_RANK.get(role, 1),
        "hierarchy": list(ROLE_HIERARCHY),
        "platform_hierarchy": [PLATFORM_FOUNDER_ROLE, *ROLE_HIERARCHY],
        "assignable_roles": list(ASSIGNABLE_ROLES) if has_owner_authority else [],
        "is_founder": is_founder,
        "is_super_admin": is_founder,
        "is_platform_founder": is_founder,
        "can_access_founder_console": is_founder,
        "super_admin_scope": "platform_master" if is_founder else "tenant_only",
        "is_owner": has_owner_authority,
        "can_invite_members": has_owner_authority,
        "can_assign_roles": has_owner_authority,
        "can_access_founder": has_owner_authority,
        "can_assign_jira_tasks": role in {PLATFORM_FOUNDER_ROLE, "Owner", "Manager", "Admin"},
        "can_delete_jira_tasks": role in {PLATFORM_FOUNDER_ROLE, "Owner", "Manager"},
        "email": str((user or {}).get("email") or ""),
    }


class FounderAgentBrainPolicyPayload(BaseModel):
    agent_brain_unlocked: bool
    agent_brain_mode: str = Field(default="centralized", max_length=32)
    allowed_providers: list[str] | None = None


@router.get("/owner/overview")
@router.get("/founder/overview")
def api_get_founder_overview(
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
):
    _require_owner_role(authorization, tenant, require_auth=True)
    return {"status": "success", "founder": get_founder_business_overview(tenant)}


@router.get("/manager/overview")
def api_get_manager_overview(
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
):
    role, _ = _resolve_actor_workspace_role(authorization, tenant, require_auth=True)
    if role not in {PLATFORM_FOUNDER_ROLE, "Owner", "Manager"}:
        raise HTTPException(
            status_code=403,
            detail=f"Manager Operations Hub requires Manager or Owner role (your assigned role is {role}).",
        )
    raw = get_founder_business_overview(tenant)
    member_reports = filter_countable_members(
        list(raw.get("members_report") or raw.get("member_reports") or [])
    )
    agent_reports = list(raw.get("ai_agents_report") or raw.get("agent_reports") or [])
    pl = raw.get("profit_loss") or {}
    total_tasks = sum(int(m.get("tasks_assigned") or 0) for m in member_reports)
    tasks_done = sum(int(m.get("tasks_done") or 0) for m in member_reports)
    tasks_in_progress = sum(int(m.get("tasks_in_progress") or 0) for m in member_reports)
    tasks_review = sum(int(m.get("tasks_review") or 0) for m in member_reports)
    tasks_todo = sum(int(m.get("tasks_todo") or 0) for m in member_reports)
    active_members = sum(1 for m in member_reports if str(m.get("status") or "").lower() == "active")
    completion_rate_pct = round((tasks_done / total_tasks) * 100.0, 1) if total_tasks else 0.0
    return {
        "status": "success",
        "manager": {
            "tenant_id": tenant,
            "actor_role": role,
            "team_summary": {
                "total_members": len(member_reports),
                "active_members": active_members,
                "total_tasks": total_tasks,
                "tasks_todo": tasks_todo,
                "tasks_in_progress": tasks_in_progress,
                "tasks_review": tasks_review,
                "tasks_done": tasks_done,
                "completion_rate_pct": completion_rate_pct,
            },
            "operations_summary": {
                "total_bookings": int(pl.get("total_bookings") or 0),
                "completed_bookings": int(pl.get("completed_bookings") or 0),
                "total_calls": int(pl.get("total_calls") or 0),
                "total_call_minutes": float(pl.get("total_call_minutes") or 0.0),
            },
            "member_reports": member_reports,
            "agent_reports": agent_reports,
            "agent_brain_policy": raw.get("agent_brain_policy") or {},
            "generated_at": raw.get("generated_at") or _now_iso(),
        },
    }


@router.get("/admin/overview")
def api_get_admin_overview(
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
):
    role, _ = _resolve_actor_workspace_role(authorization, tenant, require_auth=True)
    if role not in {PLATFORM_FOUNDER_ROLE, "Owner", "Manager", "Admin"}:
        raise HTTPException(
            status_code=403,
            detail=f"Admin Dispatch Hub requires Admin, Manager, or Owner role (your assigned role is {role}).",
        )
    raw = get_founder_business_overview(tenant)
    member_reports = filter_countable_members(
        list(raw.get("members_report") or raw.get("member_reports") or [])
    )
    agent_reports = list(raw.get("ai_agents_report") or raw.get("agent_reports") or [])
    pl = raw.get("profit_loss") or {}
    board = get_kanban_board(tenant)
    col_by_id = {c["id"]: c["name"] for c in board.get("columns", [])}
    tasks_raw = list(board.get("tasks") or [])
    open_tasks = []
    todo_count = in_progress_count = review_count = done_count = unassigned_count = 0
    for t in tasks_raw:
        col_slug = _column_name_to_jira_slug(col_by_id.get(t.get("column_id", ""), "backlog"))
        if col_slug == "done":
            done_count += 1
            continue
        if col_slug == "in_progress":
            in_progress_count += 1
        elif col_slug == "review":
            review_count += 1
        else:
            todo_count += 1
        assignee_id = t.get("assignee_member_id")
        if not assignee_id:
            unassigned_count += 1
        open_tasks.append(
            {
                "id": t.get("id"),
                "title": t.get("title"),
                "description": t.get("description") or "",
                "priority": t.get("priority") or "medium",
                "status": col_slug,
                "column_name": col_by_id.get(t.get("column_id", ""), "To Do"),
                "assignee_member_id": assignee_id,
                "due_date": t.get("due_date") or "",
                "labels": t.get("labels") or [],
            }
        )
    return {
        "status": "success",
        "admin": {
            "tenant_id": tenant,
            "actor_role": role,
            "task_summary": {
                "total_tasks": len(tasks_raw),
                "open_tasks": len(open_tasks),
                "todo": todo_count,
                "in_progress": in_progress_count,
                "review": review_count,
                "done": done_count,
                "unassigned": unassigned_count,
            },
            "operations_summary": {
                "total_bookings": int(pl.get("total_bookings") or 0),
                "completed_bookings": int(pl.get("completed_bookings") or 0),
                "total_calls": int(pl.get("total_calls") or 0),
            },
            "assignable_members": [
                {
                    "id": m.get("id"),
                    "name": m.get("name"),
                    "email": m.get("email"),
                    "role": m.get("role"),
                    "department": m.get("department"),
                    "status": m.get("status"),
                    "tasks_assigned": int(m.get("tasks_assigned") or 0),
                    "tasks_done": int(m.get("tasks_done") or 0),
                }
                for m in member_reports
            ],
            "open_tasks": open_tasks[:25],
            "agent_reports": agent_reports,
            "generated_at": raw.get("generated_at") or _now_iso(),
        },
    }


@router.get("/member/overview")
def api_get_member_overview(
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
):
    role, user = _resolve_actor_workspace_role(authorization, tenant, require_auth=True)
    actor_email = str((user or {}).get("email") or "").strip().lower()
    board = get_kanban_board(tenant)
    col_by_id = {c["id"]: c["name"] for c in board.get("columns", [])}
    init_workspace_suite_tables()
    extra_meta: dict[str, dict[str, Any]] = {}
    my_member_ids: set[str] = set()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT id, task_key, assignee_name, assignee_email, points FROM workspace_kanban_tasks WHERE tenant_id = ?",
            (tenant,),
        )
        for r in db.fetchall():
            extra_meta[r["id"]] = dict(r)
        if actor_email:
            try:
                _ensure_org_crm_tables(db)
                mrows = db.execute(
                    "SELECT id FROM workspace_team_members WHERE tenant_id = ? AND LOWER(email) = ?",
                    (tenant, actor_email),
                ).fetchall()
                for mr in mrows:
                    my_member_ids.add(str(dict(mr).get("id") or ""))
            except Exception:
                pass

    my_tasks = []
    todo_c = in_progress_c = review_c = done_c = 0
    points_total = points_done = 0
    open_queue_count = 0

    for t in board.get("tasks", []):
        col_slug = _column_name_to_jira_slug(col_by_id.get(t.get("column_id", ""), "backlog"))
        meta = extra_meta.get(t["id"], {})
        t_email = str(meta.get("assignee_email") or "").strip().lower()
        assignee_id = str(t.get("assignee_member_id") or "")
        is_unassigned = not assignee_id and not t_email
        if is_unassigned and col_slug != "done":
            open_queue_count += 1
        # Members see tasks assigned to them; Owners/Managers/Admins previewing Member Hub see theirs or all if none assigned
        is_mine = bool(
            (actor_email and t_email == actor_email)
            or (assignee_id and assignee_id in my_member_ids)
        )
        if is_mine:
            pts = int(meta.get("points") or 1)
            points_total += pts
            if col_slug == "done":
                done_c += 1
                points_done += pts
            elif col_slug == "in_progress":
                in_progress_c += 1
            elif col_slug == "review":
                review_c += 1
            else:
                todo_c += 1
            my_tasks.append(
                {
                    "id": t["id"],
                    "key": meta.get("task_key") or t["id"][:8].upper(),
                    "title": t.get("title"),
                    "description": t.get("description") or "",
                    "priority": t.get("priority") or "medium",
                    "status": col_slug,
                    "column_name": col_by_id.get(t.get("column_id", ""), "To Do"),
                    "due_date": t.get("due_date") or "",
                    "labels": t.get("labels") or [],
                    "points": pts,
                }
            )

    total_mine = len(my_tasks)
    completion_pct = round((done_c / total_mine) * 100.0, 1) if total_mine else 0.0
    return {
        "status": "success",
        "member": {
            "tenant_id": tenant,
            "actor_role": role,
            "actor_email": actor_email,
            "my_summary": {
                "total_assigned": total_mine,
                "todo": todo_c,
                "in_progress": in_progress_c,
                "review": review_c,
                "done": done_c,
                "completion_rate_pct": completion_pct,
                "points_total": points_total,
                "points_done": points_done,
                "open_queue_count": open_queue_count,
            },
            "my_tasks": my_tasks,
            "generated_at": _now_iso(),
        },
    }


@router.get("/owner/agent-brain-policy")
@router.get("/founder/agent-brain-policy")
def api_get_founder_agent_brain_policy(tenant: WorkspaceTenant):
    return {"status": "success", "policy": get_founder_agent_brain_policy(tenant)}


@router.post("/owner/agent-brain-policy")
@router.post("/founder/agent-brain-policy")
def api_update_founder_agent_brain_policy(
    payload: FounderAgentBrainPolicyPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
):
    _, user = _require_owner_role(authorization, tenant, require_auth=True)
    actor = str((user or {}).get("email") or "owner")
    policy = update_founder_agent_brain_policy(
        tenant,
        agent_brain_unlocked=payload.agent_brain_unlocked,
        agent_brain_mode=payload.agent_brain_mode,
        allowed_providers=payload.allowed_providers,
        actor=actor,
    )
    return {"status": "success", "policy": policy}


@router.get("/team/members")
def api_list_team_members(
    tenant: WorkspaceTenant,
    include_founder: bool = Query(default=False),
):
    init_db()
    platform_founder: dict[str, Any] | None = None
    try:
        platform_founder = ensure_default_founder_membership(tenant)
    except Exception:
        platform_founder = None

    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        rows = db.execute(
            "SELECT * FROM workspace_team_members WHERE tenant_id = ? ORDER BY created_at DESC",
            (tenant,),
        ).fetchall()
    all_members = [_row_to_member(r) for r in rows]
    countable_members = filter_countable_members(all_members)
    founder_member = next(
        (m for m in all_members if is_default_founder_member(email=m.get("email"), role=m.get("role"))),
        platform_founder,
    )
    active_count = sum(1 for m in countable_members if str(m.get("status") or "").lower() == "active")
    pending_count = sum(1 for m in countable_members if str(m.get("status") or "").lower() == "pending")
    return {
        "status": "success",
        "tenant_id": tenant,
        "members": all_members if include_founder else countable_members,
        "platform_founder": founder_member,
        "total_count": len(countable_members),
        "active_count": active_count,
        "pending_count": pending_count,
    }


@router.post("/team/invite")
def api_invite_workspace_member(
    payload: TeamInvitePayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
):
    _, actor_user = _require_owner_role(authorization, tenant)
    init_db()
    clean_email = _validate_invite_email(payload.email)
    canonical_role = _normalize_workspace_role(payload.role)
    if canonical_role == PLATFORM_FOUNDER_ROLE:
        raise HTTPException(
            status_code=403,
            detail="The FOUNDER role is reserved exclusively for the Platform Founder and cannot be assigned.",
        )
    if canonical_role == "Owner":
        raise HTTPException(
            status_code=403,
            detail="The Owner role cannot be assigned to another user. Assign Manager, Admin, or Member instead.",
        )
    if is_platform_founder_email(clean_email):
        raise HTTPException(
            status_code=409,
            detail="The Platform Founder already has automatic default membership in every workspace.",
        )
    clean_name = payload.name.strip() or _derive_name_from_email(clean_email)
    clean_dept = payload.department.strip() or "Operations"
    clean_org_id = (payload.clerk_org_id or "").strip() or (tenant if tenant.startswith("org_") else None)
    inviter_uid = (payload.inviter_user_id or "").strip() or _extract_actor_clerk_user_id(actor_user)
    inviter_label = (payload.inviter_name or payload.inviter_email or "").strip()
    inviter_email = (payload.inviter_email or "").strip().lower()
    workspace_name = (payload.workspace_name or "").strip()
    if not workspace_name:
        try:
            t_rec = get_tenant(tenant)
            workspace_name = str((t_rec or {}).get("business_name") or tenant)
        except Exception:
            workspace_name = tenant

    member_id = f"tm-{uuid.uuid4().hex[:10]}"
    invite_token = secrets.token_urlsafe(24)
    invite_url = _build_workspace_invite_url(invite_token, clean_email) or ""
    now = _now_iso()

    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        dup = db.execute(
            """
            SELECT id FROM workspace_team_members
            WHERE tenant_id = ? AND LOWER(email) = ?
            LIMIT 1
            """,
            (tenant, clean_email),
        ).fetchone()
        if dup is not None:
            raise HTTPException(
                status_code=409,
                detail="This email already has access or a pending invitation in this workspace.",
            )

        clerk_res = _try_clerk_org_invite(
            email=clean_email,
            role=canonical_role,
            clerk_org_id=clean_org_id,
            inviter_user_id=inviter_uid,
            redirect_url=invite_url,
            public_metadata={"tenant_id": tenant, "workspace_role": canonical_role},
        )
        email_target_url = clerk_res.get("invitation_url") or invite_url
        email_res = notification_dispatcher.send_workspace_invite_email(
            to_email=clean_email,
            invitee_name=clean_name,
            workspace_name=workspace_name,
            role=canonical_role,
            department=clean_dept,
            inviter_name=inviter_label,
            inviter_email=inviter_email,
            invite_url=email_target_url,
        )

        clerk_invited = bool(clerk_res.get("invited"))
        email_sent = email_res.get("status") == "sent"
        if clerk_invited and email_sent:
            email_channel = "clerk+email"
        elif clerk_invited:
            email_channel = "clerk"
        elif email_sent:
            email_channel = str(email_res.get("channel") or "email")
        else:
            email_channel = "link_only"

        db.execute(
            """
            INSERT INTO workspace_team_members
            (id, tenant_id, name, email, role, department, status, clerk_invitation_id,
             clerk_org_id, invite_token, invited_by, invited_by_email, workspace_name,
             email_channel, last_active, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                member_id,
                tenant,
                clean_name,
                clean_email,
                canonical_role,
                clean_dept,
                "Pending",
                clerk_res.get("invitation_id"),
                clean_org_id,
                invite_token,
                inviter_label,
                inviter_email,
                workspace_name,
                email_channel,
                "Invited just now",
                now,
            ),
        )
        row = db.execute("SELECT * FROM workspace_team_members WHERE id = ?", (member_id,)).fetchone()

    try:
        from backend.platform_ops import invite_staff_member

        invite_staff_member(tenant, clean_email, canonical_role.lower(), actor="workspace_admin")
    except Exception:
        pass

    return {
        "status": "success",
        "tenant_id": tenant,
        "clerk_invited": clerk_invited,
        "clerk_error": clerk_res.get("error"),
        "email_sent": email_sent,
        "email_channel": email_channel,
        "invite_url": invite_url,
        "member": _row_to_member(row),
    }


@router.post("/team/members/{member_id}/resend")
def api_resend_workspace_member_invite(
    member_id: str,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
):
    _, actor_user = _require_owner_role(authorization, tenant)
    init_db()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        row = db.execute(
            "SELECT * FROM workspace_team_members WHERE id = ? AND tenant_id = ?",
            (member_id, tenant),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Team member not found")
        cur = dict(row)
        if (cur.get("status") or "").strip().lower() == "active":
            raise HTTPException(400, "Cannot resend invitation for an already active member.")

        clean_email = cur["email"].strip().lower()
        invite_token = secrets.token_urlsafe(24)
        invite_url = _build_workspace_invite_url(invite_token, clean_email) or ""
        clerk_org_id = (cur.get("clerk_org_id") or "").strip() or (tenant if tenant.startswith("org_") else None)
        inviter_uid = _extract_actor_clerk_user_id(actor_user)
        if cur.get("clerk_invitation_id") and clerk_org_id:
            _try_clerk_org_revoke_or_remove(clerk_org_id, cur.get("clerk_invitation_id"), None)

        clerk_res = _try_clerk_org_invite(
            email=clean_email,
            role=cur["role"],
            clerk_org_id=clerk_org_id,
            inviter_user_id=inviter_uid,
            redirect_url=invite_url,
            public_metadata={"tenant_id": tenant, "workspace_role": cur["role"]},
        )
        email_target_url = clerk_res.get("invitation_url") or invite_url
        email_res = notification_dispatcher.send_workspace_invite_email(
            to_email=clean_email,
            invitee_name=cur["name"],
            workspace_name=cur.get("workspace_name") or tenant,
            role=cur["role"],
            department=cur["department"],
            inviter_name=cur.get("invited_by") or "",
            inviter_email=cur.get("invited_by_email") or "",
            invite_url=email_target_url,
        )

        clerk_invited = bool(clerk_res.get("invited"))
        email_sent = email_res.get("status") == "sent"
        if clerk_invited and email_sent:
            email_channel = "clerk+email"
        elif clerk_invited:
            email_channel = "clerk"
        elif email_sent:
            email_channel = str(email_res.get("channel") or "email")
        else:
            email_channel = "link_only"

        db.execute(
            """
            UPDATE workspace_team_members
            SET invite_token = ?, clerk_invitation_id = ?, clerk_org_id = ?, email_channel = ?, last_active = ?
            WHERE id = ? AND tenant_id = ?
            """,
            (
                invite_token,
                clerk_res.get("invitation_id"),
                clerk_org_id,
                email_channel,
                "Re-invited just now",
                member_id,
                tenant,
            ),
        )
        updated = db.execute("SELECT * FROM workspace_team_members WHERE id = ?", (member_id,)).fetchone()

    return {
        "status": "success",
        "clerk_invited": clerk_invited,
        "clerk_error": clerk_res.get("error"),
        "email_sent": email_sent,
        "email_channel": email_channel,
        "invite_url": invite_url,
        "member": _row_to_member(updated),
    }


@router.patch("/team/members/{member_id}")
def api_update_workspace_member(
    member_id: str,
    payload: TeamMemberUpdatePayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
):
    _, actor_user = _require_owner_role(authorization, tenant)
    init_db()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        row = db.execute(
            "SELECT * FROM workspace_team_members WHERE id = ? AND tenant_id = ?",
            (member_id, tenant),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Team member not found")
        cur = dict(row)
        if is_default_founder_member(email=cur.get("email"), role=cur.get("role")):
            raise HTTPException(
                status_code=403,
                detail="The default Platform FOUNDER member is protected and cannot be modified.",
            )
        actor_email = str((actor_user or {}).get("email") or "").strip().lower()
        if (
            actor_email
            and payload.role is not None
            and cur.get("email", "").strip().lower() == actor_email
            and _normalize_workspace_role(payload.role) != cur["role"]
        ):
            raise HTTPException(403, "Users cannot self-assign or change their own role.")
        next_role = _normalize_workspace_role(payload.role) if payload.role is not None else cur["role"]
        next_dept = (payload.department.strip() if payload.department else "") or cur["department"]
        next_status = (payload.status.strip() if payload.status else "") or cur["status"]

        if next_role == PLATFORM_FOUNDER_ROLE:
            raise HTTPException(
                status_code=403,
                detail="The FOUNDER role cannot be assigned.",
            )

        if next_role == "Owner" and cur["role"] != "Owner":
            raise HTTPException(
                status_code=403,
                detail="The Owner role cannot be assigned to another user. Assign Manager, Admin, or Member instead.",
            )

        target_email = str(cur.get("email") or "").strip().lower()
        is_primary_self_owner = bool(actor_email and target_email == actor_email)
        if (
            cur["role"] == "Owner"
            and next_role != "Owner"
            and (is_primary_self_owner or not actor_email or _count_active_owners(db, tenant) <= 1)
        ):
            raise HTTPException(
                status_code=403,
                detail="The primary workspace Owner role is locked and cannot be demoted or reassigned.",
            )

        db.execute(
            """
            UPDATE workspace_team_members
            SET role = ?, department = ?, status = ?
            WHERE id = ? AND tenant_id = ?
            """,
            (
                next_role,
                next_dept,
                next_status,
                member_id,
                tenant,
            ),
        )
        updated = db.execute("SELECT * FROM workspace_team_members WHERE id = ?", (member_id,)).fetchone()

    update_user_workspace_membership_role(cur["email"], tenant, next_role)
    if cur.get("clerk_org_id") and cur.get("clerk_org_id") != tenant:
        update_user_workspace_membership_role(cur["email"], cur["clerk_org_id"], next_role)
    clerk_synced = _try_clerk_org_update_role(cur.get("clerk_org_id"), cur.get("clerk_user_id"), next_role)
    return {"status": "success", "clerk_synced": clerk_synced, "member": _row_to_member(updated)}


@router.delete("/team/members/{member_id}")
def api_remove_workspace_member(
    member_id: str,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
):
    _require_owner_role(authorization, tenant)
    init_db()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        row = db.execute(
            "SELECT * FROM workspace_team_members WHERE id = ? AND tenant_id = ?",
            (member_id, tenant),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Team member not found")
        cur = dict(row)
        if is_default_founder_member(email=cur.get("email"), role=cur.get("role")):
            raise HTTPException(403, "Cannot remove the default Platform FOUNDER member.")
        if cur["role"] == "Owner":
            raise HTTPException(403, "Cannot remove the workspace Owner.")

        clerk_revoked = _try_clerk_org_revoke_or_remove(
            cur.get("clerk_org_id"),
            None if (cur.get("status") or "").strip().lower() == "active" else cur.get("clerk_invitation_id"),
            cur.get("clerk_user_id"),
        )
        db.execute(
            "DELETE FROM workspace_team_members WHERE id = ? AND tenant_id = ?",
            (member_id, tenant),
        )

    revoke_user_workspace_membership(cur["email"], tenant)
    if cur.get("clerk_org_id") and cur.get("clerk_org_id") != tenant:
        revoke_user_workspace_membership(cur["email"], cur["clerk_org_id"])
    return {"status": "success", "deleted": member_id, "clerk_revoked": clerk_revoked}


@router.post("/team/accept-invite")
def api_accept_workspace_invite(payload: AcceptInvitePayload):
    init_db()
    token = payload.invite_token.strip()
    now = _now_iso()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        row = db.execute(
            "SELECT * FROM workspace_team_members WHERE invite_token = ? LIMIT 1",
            (token,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Workspace invitation not found or already expired.")
        cur = dict(row)
        row_email = cur["email"].strip().lower()
        req_email = payload.email.strip().lower()
        if req_email and req_email != row_email:
            raise HTTPException(403, "This invitation belongs to a different email address.")

        clean_clerk_id = payload.clerk_user_id.strip()
        db.execute(
            """
            UPDATE workspace_team_members
            SET status = 'Active',
                clerk_invitation_id = NULL,
                clerk_user_id = CASE WHEN ? != '' THEN ? ELSE clerk_user_id END,
                accepted_at = COALESCE(accepted_at, ?),
                last_active = 'Active now'
            WHERE id = ?
            """,
            (clean_clerk_id, clean_clerk_id, now, cur["id"]),
        )
        updated = db.execute("SELECT * FROM workspace_team_members WHERE id = ?", (cur["id"],)).fetchone()

    resolved_uid = payload.user_id.strip()
    if not resolved_uid:
        existing_user = get_user_by_email(row_email)
        resolved_uid = (
            (existing_user or {}).get("id")
            or payload.clerk_user_id.strip()
            or cur["id"]
        )

    tenant_id = cur["tenant_id"]
    clerk_org_id = (cur.get("clerk_org_id") or "").strip()
    grant_user_workspace_membership(resolved_uid, row_email, tenant_id, role=cur["role"])
    if clerk_org_id and clerk_org_id != tenant_id:
        grant_user_workspace_membership(resolved_uid, row_email, clerk_org_id, role=cur["role"])

    workspace_name = (cur.get("workspace_name") or "").strip()
    if not workspace_name:
        try:
            t_rec = get_tenant(tenant_id)
            workspace_name = str((t_rec or {}).get("business_name") or tenant_id)
        except Exception:
            workspace_name = tenant_id

    return {
        "status": "success",
        "workspace": {
            "tenant_id": tenant_id,
            "workspace_name": workspace_name,
            "role": cur["role"],
            "department": cur["department"],
            "clerk_org_id": clerk_org_id or None,
        },
        "member": _row_to_member(updated),
    }


# --- Work & Task Assignment ---


class WorkAssignmentCreatePayload(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=2000)
    assignee_member_id: str | None = Field(default=None, max_length=64)
    assignee_name: str = Field(default="Unassigned", max_length=120)
    assignee_email: str = Field(default="", max_length=200)
    entity_type: str = Field(default="task", max_length=32)
    entity_id: str | None = Field(default=None, max_length=64)
    priority: str = Field(default="medium", max_length=16)
    due_date: str | None = Field(default=None, max_length=64)
    pinned: bool = False
    notify_email: bool = True


class WorkAssignmentUpdatePayload(BaseModel):
    status: str | None = Field(default=None, max_length=32)
    priority: str | None = Field(default=None, max_length=16)
    assignee_member_id: str | None = Field(default=None, max_length=64)
    assignee_name: str | None = Field(default=None, max_length=120)
    assignee_email: str | None = Field(default=None, max_length=200)
    title: str | None = Field(default=None, max_length=200)
    pinned: bool | None = None
    notify_email: bool | None = None


@router.get("/team/assignments")
def api_list_work_assignments(
    tenant: WorkspaceTenant,
    assignee_member_id: str | None = None,
    status: str | None = None,
):
    init_db()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        query = "SELECT * FROM workspace_work_assignments WHERE tenant_id = ?"
        params: list[Any] = [tenant]
        if assignee_member_id:
            query += " AND assignee_member_id = ?"
            params.append(assignee_member_id)
        if status:
            query += " AND status = ?"
            params.append(status)
        query += " ORDER BY pinned DESC, created_at DESC"
        rows = db.execute(query, tuple(params)).fetchall()
    return {"status": "success", "tenant_id": tenant, "assignments": [_row_to_assignment(r) for r in rows]}


@router.post("/team/assignments")
def api_create_work_assignment(payload: WorkAssignmentCreatePayload, tenant: WorkspaceTenant):
    init_db()
    assignment_id = f"wa-{uuid.uuid4().hex[:10]}"
    now = _now_iso()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        assignee_name = payload.assignee_name.strip() or "Unassigned"
        assignee_email = payload.assignee_email.strip()
        if payload.assignee_member_id:
            m = db.execute(
                "SELECT name, email FROM workspace_team_members WHERE id = ? AND tenant_id = ?",
                (payload.assignee_member_id, tenant),
            ).fetchone()
            if m:
                md = dict(m)
                assignee_name = md["name"]
                if not assignee_email:
                    assignee_email = md.get("email") or ""
        email_dispatched = 1 if (payload.notify_email and assignee_email) else 0
        db.execute(
            """
            INSERT INTO workspace_work_assignments
            (id, tenant_id, title, description, assignee_member_id, assignee_name,
             assignee_email, entity_type, entity_id, priority, status, due_date,
             pinned, notify_email, email_dispatched, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?, ?, ?, ?, ?)
            """,
            (
                assignment_id,
                tenant,
                payload.title.strip(),
                payload.description.strip(),
                payload.assignee_member_id,
                assignee_name,
                assignee_email,
                payload.entity_type.strip() or "task",
                payload.entity_id,
                payload.priority.strip() or "medium",
                payload.due_date,
                1 if payload.pinned else 0,
                1 if payload.notify_email else 0,
                email_dispatched,
                now,
                now,
            ),
        )
        row = db.execute("SELECT * FROM workspace_work_assignments WHERE id = ?", (assignment_id,)).fetchone()
    return {"status": "success", "assignment": _row_to_assignment(row)}


@router.patch("/team/assignments/{assignment_id}")
def api_update_work_assignment(assignment_id: str, payload: WorkAssignmentUpdatePayload, tenant: WorkspaceTenant):
    init_db()
    now = _now_iso()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        row = db.execute(
            "SELECT * FROM workspace_work_assignments WHERE id = ? AND tenant_id = ?",
            (assignment_id, tenant),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Work assignment not found")
        cur = dict(row)
        db.execute(
            """
            UPDATE workspace_work_assignments
            SET status = ?, priority = ?, assignee_member_id = ?, assignee_name = ?,
                assignee_email = ?, title = ?, pinned = ?, notify_email = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ?
            """,
            (
                payload.status or cur["status"],
                payload.priority or cur["priority"],
                payload.assignee_member_id if payload.assignee_member_id is not None else cur["assignee_member_id"],
                payload.assignee_name if payload.assignee_name is not None else cur["assignee_name"],
                payload.assignee_email if payload.assignee_email is not None else cur.get("assignee_email", ""),
                payload.title or cur["title"],
                (1 if payload.pinned else 0) if payload.pinned is not None else cur.get("pinned", 0),
                (1 if payload.notify_email else 0) if payload.notify_email is not None else cur.get("notify_email", 1),
                now,
                assignment_id,
                tenant,
            ),
        )
        updated = db.execute("SELECT * FROM workspace_work_assignments WHERE id = ?", (assignment_id,)).fetchone()
    return {"status": "success", "assignment": _row_to_assignment(updated)}


@router.delete("/team/assignments/{assignment_id}")
def api_delete_work_assignment(assignment_id: str, tenant: WorkspaceTenant):
    init_db()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        res = db.execute(
            "DELETE FROM workspace_work_assignments WHERE id = ? AND tenant_id = ?",
            (assignment_id, tenant),
        )
        if getattr(res, "rowcount", 1) == 0:
            raise HTTPException(404, "Work assignment not found")
    return {"status": "success", "deleted": assignment_id}


# --- CRM Lead & Customer Handling ---


class CrmCustomerCreatePayload(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    phone: str = Field(default="", max_length=64)
    email: str = Field(default="", max_length=200)
    companyOrSegment: str = Field(default="Salon Client", max_length=160)
    status: str = Field(default="Lead", max_length=32)
    tags: list[str] = Field(default_factory=list)
    assignedMemberId: str | None = Field(default=None, max_length=64)
    assignedMemberName: str = Field(default="", max_length=120)


class CrmCustomerUpdatePayload(BaseModel):
    status: str | None = Field(default=None, max_length=32)
    tags: list[str] | None = None
    assignedMemberId: str | None = Field(default=None, max_length=64)
    assignedMemberName: str | None = Field(default=None, max_length=120)
    companyOrSegment: str | None = Field(default=None, max_length=160)


class CrmNoteCreatePayload(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    author: str = Field(default="Workspace Team", max_length=120)


@router.get("/crm/customers")
def api_list_crm_customers(
    tenant: WorkspaceTenant,
    status: str | None = None,
    search: str | None = None,
):
    init_db()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        query = "SELECT * FROM workspace_crm_customers WHERE tenant_id = ?"
        params: list[Any] = [tenant]
        if status and status != "All":
            query += " AND status = ?"
            params.append(status)
        query += " ORDER BY updated_at DESC"
        rows = db.execute(query, tuple(params)).fetchall()
    customers = [_row_to_customer(r) for r in rows]
    if search and search.strip():
        q = search.strip().lower()
        customers = [
            c
            for c in customers
            if q in c["name"].lower()
            or q in c["email"].lower()
            or q in c["phone"].lower()
            or any(q in t.lower() for t in c["tags"])
        ]
    return {"status": "success", "tenant_id": tenant, "customers": customers}


@router.post("/crm/customers")
def api_create_crm_customer(payload: CrmCustomerCreatePayload, tenant: WorkspaceTenant):
    init_db()
    customer_id = f"cust-{uuid.uuid4().hex[:10]}"
    now = _now_iso()
    activities = [{"id": f"act-{uuid.uuid4().hex[:8]}", "date": "Just now", "type": "CRM Created", "summary": "Added via CRM"}]
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        db.execute(
            """
            INSERT INTO workspace_crm_customers
            (id, tenant_id, name, phone, email, company_or_segment, status, tags_json,
             assigned_member_id, assigned_member_name, last_interaction, total_interactions,
             notes_json, activities_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Just now', 1, '[]', ?, ?, ?)
            """,
            (
                customer_id,
                tenant,
                payload.name.strip(),
                payload.phone.strip(),
                payload.email.strip(),
                payload.companyOrSegment.strip() or "Salon Client",
                payload.status.strip() or "Lead",
                json.dumps(payload.tags),
                payload.assignedMemberId,
                payload.assignedMemberName.strip(),
                json.dumps(activities),
                now,
                now,
            ),
        )
        db.execute("SELECT * FROM workspace_crm_customers WHERE id = ?", (customer_id,))
        row = db.fetchone()
    return {"status": "success", "customer": _row_to_customer(row)}


@router.patch("/crm/customers/{customer_id}")
def api_update_crm_customer(customer_id: str, payload: CrmCustomerUpdatePayload, tenant: WorkspaceTenant):
    init_db()
    now = _now_iso()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        row = db.execute(
            "SELECT * FROM workspace_crm_customers WHERE id = ? AND tenant_id = ?",
            (customer_id, tenant),
        ).fetchone()
        if not row:
            raise HTTPException(404, "CRM customer not found")
        cur = dict(row)
        activities = json.loads(cur.get("activities_json") or "[]")
        if payload.status and payload.status != cur["status"]:
            activities.insert(
                0,
                {
                    "id": f"act-{uuid.uuid4().hex[:8]}",
                    "date": "Just now",
                    "type": "Status Change",
                    "summary": f"Moved from {cur['status']} to {payload.status}",
                },
            )
        if payload.assignedMemberName is not None and payload.assignedMemberName != cur.get("assigned_member_name"):
            activities.insert(
                0,
                {
                    "id": f"act-{uuid.uuid4().hex[:8]}",
                    "date": "Just now",
                    "type": "Owner Assigned",
                    "summary": f"Assigned lead to {payload.assignedMemberName or 'Unassigned'}",
                },
            )
        db.execute(
            """
            UPDATE workspace_crm_customers
            SET status = ?, tags_json = ?, assigned_member_id = ?, assigned_member_name = ?,
                company_or_segment = ?, activities_json = ?, updated_at = ?
            WHERE id = ? AND tenant_id = ?
            """,
            (
                payload.status or cur["status"],
                json.dumps(payload.tags) if payload.tags is not None else cur["tags_json"],
                payload.assignedMemberId if payload.assignedMemberId is not None else cur.get("assigned_member_id"),
                payload.assignedMemberName if payload.assignedMemberName is not None else cur.get("assigned_member_name", ""),
                payload.companyOrSegment or cur["company_or_segment"],
                json.dumps(activities[:30]),
                now,
                customer_id,
                tenant,
            ),
        )
        db.execute("SELECT * FROM workspace_crm_customers WHERE id = ?", (customer_id,))
        updated = db.fetchone()
    return {"status": "success", "customer": _row_to_customer(updated)}


@router.post("/crm/customers/{customer_id}/notes")
def api_add_crm_customer_note(customer_id: str, payload: CrmNoteCreatePayload, tenant: WorkspaceTenant):
    init_db()
    now = _now_iso()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        row = db.execute(
            "SELECT * FROM workspace_crm_customers WHERE id = ? AND tenant_id = ?",
            (customer_id, tenant),
        ).fetchone()
        if not row:
            raise HTTPException(404, "CRM customer not found")
        cur = dict(row)
        notes = json.loads(cur.get("notes_json") or "[]")
        new_note = {
            "id": f"n-{uuid.uuid4().hex[:8]}",
            "date": "Just now",
            "author": payload.author.strip() or "Workspace Team",
            "text": payload.text.strip(),
        }
        notes.insert(0, new_note)
        db.execute(
            "UPDATE workspace_crm_customers SET notes_json = ?, last_interaction = 'Just now', updated_at = ? WHERE id = ? AND tenant_id = ?",
            (json.dumps(notes[:50]), now, customer_id, tenant),
        )
        db.execute("SELECT * FROM workspace_crm_customers WHERE id = ?", (customer_id,))
        updated = db.fetchone()
    return {"status": "success", "note": new_note, "customer": _row_to_customer(updated)}


# --- Collaboration Compatibility Routes (used by CollaborationView.tsx) ---


class CollaborationNoteCompatPayload(BaseModel):
    tenant_id: str | None = None
    title: str = Field(min_length=1, max_length=200)
    attendees: str = Field(default="")
    date: str = Field(default="")
    content: str = Field(default="", max_length=8000)


class CollaborationWhiteboardCompatPayload(BaseModel):
    tenant_id: str | None = None
    scene_key: str = Field(default="workspace-default", max_length=64)
    title: str = Field(default="Workspace Whiteboard", max_length=160)
    elements: list[dict[str, Any]] = Field(default_factory=list)


@router.get("/collaboration/notes")
def api_collab_list_notes(tenant: WorkspaceTenant):
    notes = list_meeting_notes(tenant)
    formatted = [
        {
            "id": n["id"],
            "title": n["title"],
            "attendees": ", ".join(n.get("attendees") or []) if isinstance(n.get("attendees"), list) else str(n.get("attendees") or ""),
            "date": n.get("meeting_date") or n.get("updated_at") or "Synced",
            "content": n.get("summary") or "",
        }
        for n in notes
    ]
    return {"status": "success", "tenant_id": tenant, "notes": formatted}


@router.post("/collaboration/notes")
def api_collab_create_note(
    payload: CollaborationNoteCompatPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective_tenant = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    attendees_list = [a.strip() for a in payload.attendees.split(",") if a.strip()]
    note = create_meeting_note(
        effective_tenant,
        title=payload.title,
        meeting_date=payload.date,
        attendees=attendees_list,
        summary=payload.content,
        action_items=[],
        actor="workspace_user",
    )
    return {"status": "success", "note": note}


@router.get("/collaboration/whiteboard")
def api_collab_get_whiteboard(tenant: WorkspaceTenant, scene_key: str = "workspace-default"):
    try:
        scene = get_excalidraw_scene(tenant, scene_key)
    except HTTPException:
        scene = {"scene_key": scene_key, "title": "Workspace Whiteboard", "elements": [], "app_state": {}, "files": {}}
    return {"status": "success", "tenant_id": tenant, "scene": scene}


@router.post("/collaboration/whiteboard")
def api_collab_save_whiteboard(
    payload: CollaborationWhiteboardCompatPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective_tenant = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    scene = save_excalidraw_scene(
        effective_tenant,
        scene_key=payload.scene_key,
        title=payload.title,
        elements=payload.elements,
        app_state={},
        files={},
        actor="workspace_user",
    )
    return {"status": "success", "scene": scene}


def _effective_ws_tenant(
    resolved: str,
    body_tenant_id: str | None,
    authorization: str | None,
    x_workspace_id: str | None,
    x_tenant_id: str | None,
    query_tenant_id: str | None,
) -> str:
    if authorization and os.getenv("OMNI_CLERK_ISSUER") and not is_internal_session_authorization(authorization):
        return resolved
    if (x_workspace_id or x_tenant_id or query_tenant_id or "").strip():
        return resolved
    if body_tenant_id and body_tenant_id.strip():
        return body_tenant_id.strip()
    return resolved


# --- AI Agents CRUD (#5) ---


class WorkspaceAgentCreatePayload(BaseModel):
    tenant_id: str | None = None
    name: str = Field(min_length=1, max_length=160)
    role_title: str | None = Field(default=None, max_length=160)
    roleTitle: str | None = Field(default=None, max_length=160)
    role: str | None = Field(default=None, max_length=160)
    agent_type: str = Field(default="custom", max_length=64)
    agentType: str | None = Field(default=None, max_length=64)
    status: str = Field(default="Active", max_length=32)
    assigned_number: str | None = Field(default=None, max_length=64)
    assignedNumber: str | None = Field(default=None, max_length=64)
    channels: list[str] | None = None
    voice_model: str | None = Field(default=None, max_length=120)
    voiceModel: str | None = Field(default=None, max_length=120)
    language: str = Field(default="English (US)", max_length=64)
    greeting_script: str | None = Field(default=None, max_length=2000)
    greetingScript: str | None = Field(default=None, max_length=2000)
    instructions: str = Field(default="", max_length=4000)
    working_hours: str | None = Field(default=None, max_length=120)
    workingHours: str | None = Field(default=None, max_length=120)
    escalation_threshold: str | None = Field(default=None, max_length=160)
    escalationThreshold: str | None = Field(default=None, max_length=160)
    auto_whatsapp_reminder: bool | None = None
    autoWhatsAppReminder: bool | None = None
    auto_email_reminder: bool | None = None
    autoEmailReminder: bool | None = None
    vapi_squad_config: dict[str, Any] | None = None
    vapiSquadConfig: dict[str, Any] | None = None
    marketplace_meta: dict[str, Any] | None = None
    marketplaceMeta: dict[str, Any] | None = None


class WorkspaceAgentUpdatePayload(BaseModel):
    tenant_id: str | None = None
    name: str | None = Field(default=None, max_length=160)
    role_title: str | None = Field(default=None, max_length=160)
    roleTitle: str | None = Field(default=None, max_length=160)
    agent_type: str | None = Field(default=None, max_length=64)
    agentType: str | None = Field(default=None, max_length=64)
    status: str | None = Field(default=None, max_length=32)
    assigned_number: str | None = Field(default=None, max_length=64)
    assignedNumber: str | None = Field(default=None, max_length=64)
    channels: list[str] | None = None
    voice_model: str | None = Field(default=None, max_length=120)
    voiceModel: str | None = Field(default=None, max_length=120)
    language: str | None = Field(default=None, max_length=64)
    greeting_script: str | None = Field(default=None, max_length=2000)
    greetingScript: str | None = Field(default=None, max_length=2000)
    instructions: str | None = Field(default=None, max_length=4000)
    working_hours: str | None = Field(default=None, max_length=120)
    workingHours: str | None = Field(default=None, max_length=120)
    escalation_threshold: str | None = Field(default=None, max_length=160)
    escalationThreshold: str | None = Field(default=None, max_length=160)
    auto_whatsapp_reminder: bool | None = None
    autoWhatsAppReminder: bool | None = None
    auto_email_reminder: bool | None = None
    autoEmailReminder: bool | None = None
    vapi_squad_config: dict[str, Any] | None = None
    vapiSquadConfig: dict[str, Any] | None = None
    marketplace_meta: dict[str, Any] | None = None
    marketplaceMeta: dict[str, Any] | None = None


class MarketplaceAgentDeployPayload(BaseModel):
    tenant_id: str | None = None
    slug: str = Field(min_length=1, max_length=120)
    assigned_number: str = Field(default="", max_length=64)
    custom_name: str | None = Field(default=None, max_length=160)
    custom_price_monthly_usd: int | None = Field(default=None, ge=0, le=50000)
    listed_for_sale: bool = True


class MarketplaceBundleDeployPayload(BaseModel):
    tenant_id: str | None = None
    slugs: list[str] | None = None
    squad_name: str = Field(default="OmniVoice Enterprise 11-Agent Squad", max_length=160)
    assigned_number: str = Field(default="", max_length=64)
    website_url: str = Field(default="", max_length=500)


class WorkspaceAgentTaskPayload(BaseModel):
    tenant_id: str | None = None
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=2000)
    detail: str | None = Field(default=None, max_length=2000)
    priority: str = Field(default="medium", max_length=16)
    due_date: str = Field(default="", max_length=64)


@router.get("/agents")
def api_list_workspace_agents(tenant: WorkspaceTenant):
    return {"status": "success", "tenant_id": tenant, "agents": list_workspace_agents(tenant)}


@router.post("/agents")
def api_create_workspace_agent(
    payload: WorkspaceAgentCreatePayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    agent = create_workspace_agent(
        effective,
        name=payload.name,
        role_title=payload.role_title or payload.roleTitle or payload.role or "Specialized AI Agent",
        agent_type=payload.agentType or payload.agent_type,
        status=payload.status,
        assigned_number=payload.assigned_number or payload.assignedNumber or "",
        channels=payload.channels,
        voice_model=payload.voice_model or payload.voiceModel or "Neural Clarity v3 (Warm)",
        language=payload.language,
        greeting_script=payload.greeting_script or payload.greetingScript or "",
        instructions=payload.instructions,
        working_hours=payload.working_hours or payload.workingHours or "24/7",
        escalation_threshold=payload.escalation_threshold or payload.escalationThreshold or "2 failed turns",
        auto_whatsapp_reminder=payload.auto_whatsapp_reminder if payload.auto_whatsapp_reminder is not None else (payload.autoWhatsAppReminder if payload.autoWhatsAppReminder is not None else True),
        auto_email_reminder=payload.auto_email_reminder if payload.auto_email_reminder is not None else (payload.autoEmailReminder if payload.autoEmailReminder is not None else True),
        vapi_squad_config=payload.vapi_squad_config if payload.vapi_squad_config is not None else payload.vapiSquadConfig,
        marketplace_meta=payload.marketplace_meta if payload.marketplace_meta is not None else payload.marketplaceMeta,
    )
    return {"status": "success", "tenant_id": effective, "agent": agent}


@router.get("/agents/marketplace")
def api_list_agent_marketplace(
    tenant: WorkspaceTenant,
    field: str | None = Query(default=None),
    q: str | None = Query(default=None),
):
    data = list_agent_marketplace_catalog(tenant, field=field, search=q)
    return {"status": "success", "tenant_id": tenant, **data}


@router.post("/agents/marketplace/deploy")
def api_deploy_marketplace_agent(
    payload: MarketplaceAgentDeployPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    agent = deploy_marketplace_agent(
        effective,
        slug=payload.slug,
        assigned_number=payload.assigned_number,
        custom_name=payload.custom_name,
        custom_price_monthly_usd=payload.custom_price_monthly_usd,
        listed_for_sale=payload.listed_for_sale,
    )
    return {"status": "success", "tenant_id": effective, "agent": agent}


@router.post("/agents/marketplace/deploy-bundle")
def api_deploy_marketplace_bundle(
    payload: MarketplaceBundleDeployPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    result = deploy_marketplace_bundle(
        effective,
        slugs=payload.slugs,
        squad_name=payload.squad_name,
        assigned_number=payload.assigned_number,
        website_url=payload.website_url,
    )
    return {"status": "success", "tenant_id": effective, **result}


@router.patch("/agents/{agent_id}")
def api_update_workspace_agent(
    agent_id: str,
    payload: WorkspaceAgentUpdatePayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    updates = {
        "name": payload.name,
        "role_title": payload.role_title if payload.role_title is not None else payload.roleTitle,
        "agent_type": payload.agent_type if payload.agent_type is not None else payload.agentType,
        "status": payload.status,
        "assigned_number": payload.assigned_number if payload.assigned_number is not None else payload.assignedNumber,
        "channels": payload.channels,
        "voice_model": payload.voice_model if payload.voice_model is not None else payload.voiceModel,
        "language": payload.language,
        "greeting_script": payload.greeting_script if payload.greeting_script is not None else payload.greetingScript,
        "instructions": payload.instructions,
        "working_hours": payload.working_hours if payload.working_hours is not None else payload.workingHours,
        "escalation_threshold": payload.escalation_threshold if payload.escalation_threshold is not None else payload.escalationThreshold,
        "auto_whatsapp_reminder": payload.auto_whatsapp_reminder if payload.auto_whatsapp_reminder is not None else payload.autoWhatsAppReminder,
        "auto_email_reminder": payload.auto_email_reminder if payload.auto_email_reminder is not None else payload.autoEmailReminder,
        "vapi_squad_config": payload.vapi_squad_config if payload.vapi_squad_config is not None else payload.vapiSquadConfig,
        "marketplace_meta": payload.marketplace_meta if payload.marketplace_meta is not None else payload.marketplaceMeta,
    }
    clean_updates = {k: v for k, v in updates.items() if v is not None}
    return {"status": "success", "agent": update_workspace_agent(effective, agent_id, clean_updates)}


@router.delete("/agents/{agent_id}")
def api_delete_workspace_agent(agent_id: str, tenant: WorkspaceTenant):
    return {"status": "success", **delete_workspace_agent(tenant, agent_id)}


@router.post("/agents/{agent_id}/tasks")
def api_assign_workspace_agent_task(
    agent_id: str,
    payload: WorkspaceAgentTaskPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    task = assign_workspace_agent_task(
        effective,
        agent_id,
        title=payload.title,
        description=(payload.description or payload.detail or ""),
        priority=payload.priority,
        due_date=payload.due_date,
    )
    return {"status": "success", "task": task}


# --- Feedback & Sentiment Summary (#10) ---


@router.get("/feedback/summary")
def api_workspace_feedback_summary(tenant: WorkspaceTenant):
    return get_feedback_summary(tenant)


# --- CRM 360° AI Reports & AI Insight Writeback (#9) ---


_CANONICAL_CRM_TAGS = {
    "potential": "Potential",
    "discount-eligible": "Discount-Eligible",
    "discount_eligible": "Discount-Eligible",
    "difficult": "Difficult",
    "future opportunity": "Future Opportunity",
    "future_opportunity": "Future Opportunity",
    "future-opportunity": "Future Opportunity",
}


class CrmAiReportPayload(BaseModel):
    tenant_id: str | None = None
    focus: str = Field(default="360_overview", max_length=120)


class CrmAiInsightPayload(BaseModel):
    tenant_id: str | None = None
    agent_name: str = Field(default="Claude CRM Agent", max_length=120)
    agent_source: str | None = Field(default=None, max_length=120)
    insight: str | None = Field(default=None, max_length=4000)
    summary: str | None = Field(default=None, max_length=4000)
    text: str | None = Field(default=None, max_length=4000)
    tags: list[str] = Field(default_factory=list)
    future_opportunity: str = Field(default="", max_length=500)
    opportunity: str = Field(default="", max_length=500)
    recommended_status: str | None = Field(default=None, max_length=32)


def _load_crm_customer_360(db: Any, tenant_id: str, customer_id: str) -> tuple[dict[str, Any], dict[str, int], int, list[dict[str, Any]], list[dict[str, Any]]]:
    _ensure_org_crm_tables(db)
    db.execute("SELECT * FROM workspace_crm_customers WHERE id = ?", (customer_id,))
    row = db.fetchone()
    if not row:
        raise HTTPException(404, "CRM customer not found")
    if row["tenant_id"] != tenant_id:
        raise HTTPException(403, "CRM customer belongs to another tenant")
    cust = dict(row)
    phone = (cust.get("phone") or "").strip()
    email = (cust.get("email") or "").strip().lower()
    name_l = (cust.get("name") or "").strip().lower()

    messages_by_platform: dict[str, int] = {}
    try:
        db.execute(
            "SELECT id, channel, customer_id, handle, customer_name FROM workspace_inbox_threads WHERE tenant_id = ?",
            (tenant_id,),
        )
        t_rows = db.fetchall()
        matched_tids = []
        for tr in t_rows:
            if (
                tr.get("customer_id") == customer_id
                or (phone and phone in str(tr.get("handle") or ""))
                or (name_l and str(tr.get("customer_name") or "").strip().lower() == name_l)
            ):
                matched_tids.append((tr["id"], tr.get("channel") or "Web"))
        for tid, ch in matched_tids:
            db.execute(
                "SELECT COUNT(*) AS cnt FROM workspace_inbox_messages WHERE thread_id = ? AND tenant_id = ?",
                (tid, tenant_id),
            )
            cnt_row = db.fetchone()
            cnt = int(cnt_row["cnt"]) if cnt_row else 0
            messages_by_platform[ch] = messages_by_platform.get(ch, 0) + cnt
    except Exception:
        pass

    matched_calls: list[dict[str, Any]] = []
    total_talk_time = 0
    try:
        db.execute(
            "SELECT call_id, caller_name, caller_phone, caller_email, service_name, call_outcome, sentiment, duration_seconds, summary, created_at FROM call_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100",
            (tenant_id,),
        )
        c_rows = db.fetchall()
        for cr in c_rows:
            if (
                (phone and phone == str(cr.get("caller_phone") or "").strip())
                or (email and email == str(cr.get("caller_email") or "").strip().lower())
                or (name_l and name_l == str(cr.get("caller_name") or "").strip().lower())
            ):
                matched_calls.append(dict(cr))
                total_talk_time += int(cr.get("duration_seconds") or 0)
    except Exception:
        pass

    matched_appts: list[dict[str, Any]] = []
    try:
        db.execute(
            "SELECT id, caller_name, caller_phone, caller_email, service_name, stylist_name, start_time, status, channel FROM appointments WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100",
            (tenant_id,),
        )
        a_rows = db.fetchall()
        for ar in a_rows:
            if (
                (phone and phone == str(ar.get("caller_phone") or "").strip())
                or (email and email == str(ar.get("caller_email") or "").strip().lower())
                or (name_l and name_l == str(ar.get("caller_name") or "").strip().lower())
            ):
                matched_appts.append(dict(ar))
    except Exception:
        pass

    return cust, messages_by_platform, total_talk_time, matched_calls, matched_appts


@router.post("/crm/customers/{customer_id}/ai-report")
def api_generate_crm_customer_ai_report(
    customer_id: str,
    tenant: WorkspaceTenant,
    payload: CrmAiReportPayload | None = None,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(
        tenant, payload.tenant_id if payload else None, authorization, x_workspace_id, x_tenant_id, tenant_id
    )
    init_db()
    now = _now_iso()
    with DBConnectionContext() as db:
        cur, messages_by_platform, total_talk_time, matched_calls, matched_appts = _load_crm_customer_360(
            db, effective, customer_id
        )
        existing_tags = json.loads(cur.get("tags_json") or "[]")
        neg_calls = sum(1 for c in matched_calls if str(c.get("sentiment") or "").lower() in {"negative", "frustrated"})
        rec_tags = list(existing_tags)
        if neg_calls > 0 and "Difficult" not in rec_tags:
            rec_tags.append("Difficult")
        elif "Potential" not in rec_tags:
            rec_tags.append("Potential")
        if cur.get("status") in {"VIP", "Booked"} and "Future Opportunity" not in rec_tags:
            rec_tags.append("Future Opportunity")
        if int(cur.get("total_interactions") or 0) >= 2 and "Discount-Eligible" not in rec_tags:
            rec_tags.append("Discount-Eligible")

        opp_score = min(98, 55 + len(matched_calls) * 12 + sum(messages_by_platform.values()) * 5 - neg_calls * 15)
        summary_text = (
            f"360° AI Analysis for {cur['name']}: {len(matched_calls)} voice call(s) "
            f"({total_talk_time}s talk time), {sum(messages_by_platform.values())} social message(s) "
            f"across {len(messages_by_platform) or 1} platform(s). Recommended tags: {', '.join(rec_tags)}."
        )
        report = {
            "id": f"crmrep_{uuid.uuid4().hex[:10]}",
            "customer_id": customer_id,
            "customer_name": cur["name"],
            "summary": summary_text,
            "recommended_tags": rec_tags,
            "opportunity_score": max(10, opp_score),
            "lifetime_value_signal": "High" if opp_score >= 75 else ("Medium" if opp_score >= 45 else "Low"),
            "messages_by_platform": messages_by_platform,
            "total_talk_time_seconds": total_talk_time,
            "call_logs_count": len(matched_calls),
            "call_logs": matched_calls[:10],
            "appointments_count": len(matched_appts),
            "future_opportunities": [
                "Offer VIP loyalty package or bundled follow-up session.",
                "Send automated WhatsApp seasonal check-in via Personal Agent.",
            ],
            "recommended_next_action": "Enroll in VIP retention touchpoint" if neg_calls == 0 else "Assign senior manager care follow-up",
            "generated_by": "omnivoice_crm_analyst",
            "created_at": now,
        }
        activities = json.loads(cur.get("activities_json") or "[]")
        activities.insert(
            0,
            {
                "id": f"act-{uuid.uuid4().hex[:8]}",
                "date": "Just now",
                "type": "AI 360° Report",
                "summary": summary_text,
            },
        )
        db.execute(
            "UPDATE workspace_crm_customers SET activities_json = ?, updated_at = ? WHERE id = ? AND tenant_id = ?",
            (json.dumps(activities[:30]), now, customer_id, effective),
        )
        db.execute("SELECT * FROM workspace_crm_customers WHERE id = ?", (customer_id,))
        updated = db.fetchone()
    return {
        "status": "success",
        "tenant_id": effective,
        "customer_id": customer_id,
        "report": report,
        "customer": _row_to_customer(updated),
    }


@router.post("/crm/customers/{customer_id}/ai-insight")
def api_write_crm_customer_ai_insight(
    customer_id: str,
    payload: CrmAiInsightPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    insight_text = (payload.insight or payload.summary or payload.text or "").strip()
    if not insight_text:
        raise HTTPException(422, "insight text is required")
    init_db()
    now = _now_iso()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        db.execute("SELECT * FROM workspace_crm_customers WHERE id = ?", (customer_id,))
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "CRM customer not found")
        if row["tenant_id"] != effective:
            raise HTTPException(403, "CRM customer belongs to another tenant")
        cur = dict(row)
        existing_tags = json.loads(cur.get("tags_json") or "[]")
        merged_tags = list(existing_tags)
        for raw_tag in payload.tags:
            clean = raw_tag.strip()
            if not clean:
                continue
            norm = _CANONICAL_CRM_TAGS.get(clean.lower(), clean)
            if norm not in merged_tags:
                merged_tags.append(norm)
        opp_text = (payload.future_opportunity or payload.opportunity or "").strip()
        if opp_text and "Future Opportunity" not in merged_tags:
            merged_tags.append("Future Opportunity")

        effective_agent_name = (
            payload.agent_source.strip()
            if payload.agent_source and payload.agent_source.strip() and payload.agent_name == "Claude CRM Agent"
            else (payload.agent_name.strip() or "Claude CRM Agent")
        )
        notes = json.loads(cur.get("notes_json") or "[]")
        note_text = f"[{effective_agent_name}] {insight_text}"
        if opp_text:
            note_text += f" | Opportunity: {opp_text}"
        new_note = {
            "id": f"ai-{uuid.uuid4().hex[:8]}",
            "date": "Just now",
            "author": effective_agent_name,
            "text": note_text,
        }
        notes.insert(0, new_note)

        activities = json.loads(cur.get("activities_json") or "[]")
        activities.insert(
            0,
            {
                "id": f"act-{uuid.uuid4().hex[:8]}",
                "date": "Just now",
                "type": f"AI Insight ({effective_agent_name})",
                "summary": insight_text[:200],
            },
        )
        next_status = payload.recommended_status.strip() if payload.recommended_status else cur["status"]
        db.execute(
            """UPDATE workspace_crm_customers
               SET status = ?, tags_json = ?, notes_json = ?, activities_json = ?,
                   last_interaction = 'Just now', updated_at = ?
               WHERE id = ? AND tenant_id = ?""",
            (
                next_status,
                json.dumps(merged_tags),
                json.dumps(notes[:50]),
                json.dumps(activities[:30]),
                now,
                customer_id,
                effective,
            ),
        )
        db.execute("SELECT * FROM workspace_crm_customers WHERE id = ?", (customer_id,))
        updated = db.fetchone()
    return {
        "status": "success",
        "tenant_id": effective,
        "customer_id": customer_id,
        "insight": new_note,
        "tags": merged_tags,
        "customer": _row_to_customer(updated),
    }


# --- Power BI Executive Analytics (#13) ---


@router.get("/analytics/executive")
def api_workspace_executive_analytics(
    tenant: WorkspaceTenant,
    period_days: int = Query(default=30, ge=1, le=365),
):
    return get_executive_analytics(tenant, period_days=period_days)


# --- Jira Kanban Aliases (/api/workspace/jira/tasks) (#16) ---


_JIRA_COL_MAP = {
    "backlog": ("To Do", 0),
    "todo": ("To Do", 0),
    "to_do": ("To Do", 0),
    "in_progress": ("In Progress", 1),
    "review": ("Review", 2),
    "done": ("Done", 3),
}


def _resolve_or_create_jira_column(tenant_id: str, column_hint: str | None) -> tuple[str, str]:
    board = get_kanban_board(tenant_id)
    cols = board["columns"]
    if not cols:
        for slug, (col_name, pos) in _JIRA_COL_MAP.items():
            if slug in ("backlog", "in_progress", "review", "done"):
                create_kanban_column(tenant_id, col_name, pos)
        board = get_kanban_board(tenant_id)
        cols = board["columns"]

    hint = (column_hint or "backlog").strip()
    for c in cols:
        if c["id"] == hint or c["name"].lower() == hint.lower():
            return c["id"], c["name"]
    target_name, target_pos = _JIRA_COL_MAP.get(hint.lower(), ("To Do", 0))
    for c in cols:
        if c["name"].lower() == target_name.lower():
            return c["id"], c["name"]
    created = create_kanban_column(tenant_id, target_name, target_pos)
    return created["id"], created["name"]


def _column_name_to_jira_slug(col_name: str) -> str:
    low = (col_name or "").strip().lower()
    if "done" in low or "complete" in low:
        return "done"
    if "review" in low:
        return "review"
    if "progress" in low:
        return "in_progress"
    return "backlog"


class JiraTaskCreatePayload(BaseModel):
    tenant_id: str | None = None
    key: str | None = Field(default=None, max_length=32)
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=4000)
    column: str | None = Field(default="backlog", max_length=64)
    column_id: str | None = Field(default=None, max_length=64)
    status: str | None = Field(default=None, max_length=64)
    priority: str = Field(default="medium", max_length=32)
    assignee: str | None = Field(default=None, max_length=120)
    assignee_email: str | None = Field(default=None, max_length=160)
    assignee_member_id: str | None = Field(default=None, max_length=64)
    due_date: str | None = Field(default=None, max_length=64)
    points: int = Field(default=3, ge=0, le=100)
    label: str | None = Field(default=None, max_length=64)
    labels: list[str] | None = None


class JiraTaskUpdatePayload(BaseModel):
    tenant_id: str | None = None
    column: str | None = Field(default=None, max_length=64)
    column_id: str | None = Field(default=None, max_length=64)
    status: str | None = Field(default=None, max_length=64)
    title: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    priority: str | None = Field(default=None, max_length=32)
    assignee: str | None = Field(default=None, max_length=120)
    assignee_email: str | None = Field(default=None, max_length=160)
    assignee_member_id: str | None = Field(default=None, max_length=64)
    due_date: str | None = Field(default=None, max_length=64)
    points: int | None = Field(default=None, ge=0, le=100)
    labels: list[str] | None = None


@router.get("/jira/tasks")
def api_jira_list_tasks(tenant: WorkspaceTenant):
    board = get_kanban_board(tenant)
    col_by_id = {c["id"]: c["name"] for c in board["columns"]}
    init_workspace_suite_tables()
    extra_meta: dict[str, dict[str, Any]] = {}
    with DBConnectionContext() as db:
        db.execute(
            "SELECT id, task_key, assignee_name, assignee_email, points FROM workspace_kanban_tasks WHERE tenant_id = ?",
            (tenant,),
        )
        rows = db.fetchall()
        for r in rows:
            extra_meta[r["id"]] = dict(r)
    tasks_out = []
    for idx, t in enumerate(board["tasks"]):
        col_slug = _column_name_to_jira_slug(col_by_id.get(t["column_id"], "backlog"))
        meta = extra_meta.get(t["id"], {})
        labels = t.get("labels") or []
        assignee_name = meta.get("assignee_name") or t.get("assignee_name") or t.get("assignee_member_id") or "Unassigned"
        assignee_email = meta.get("assignee_email") or t.get("assignee_email") or ""
        tasks_out.append(
            {
                **t,
                "key": meta.get("task_key") or t.get("key") or f"OMN-{100 + idx + 1}",
                "status": col_slug,
                "column": col_slug,
                "priority": str(t.get("priority") or "medium").title(),
                "assignee": assignee_name,
                "assignee_name": assignee_name,
                "assignee_email": assignee_email,
                "points": int(meta.get("points") or t.get("points") or 3),
                "label": labels[0] if labels else "Operations",
            }
        )
    return {"status": "success", "tenant_id": tenant, "columns": board["columns"], "tasks": tasks_out}


@router.post("/jira/tasks")
def api_jira_create_task(
    payload: JiraTaskCreatePayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    actor_role, _ = _resolve_actor_workspace_role(authorization, effective)
    if actor_role not in {PLATFORM_FOUNDER_ROLE, "Owner", "Admin", "Manager"}:
        raise HTTPException(
            status_code=403,
            detail="Only Owner, Admin, or Manager can create and assign Jira tasks.",
        )
    col_id, col_name = _resolve_or_create_jira_column(effective, payload.column_id or payload.column or payload.status)
    labels = list(payload.labels or ([payload.label] if payload.label else ["Operations"]))
    task = create_kanban_task(
        effective,
        column_id=col_id,
        title=payload.title,
        description=payload.description,
        priority=(payload.priority or "medium").lower(),
        assignee_member_id=payload.assignee_member_id,
        due_date=payload.due_date,
        labels=labels,
    )
    task_key = (payload.key or f"OMN-{uuid.uuid4().hex[:4].upper()}").strip()
    assignee_name = (payload.assignee or "Unassigned").strip()
    assignee_email = (payload.assignee_email or "").strip().lower()
    with DBConnectionContext() as db:
        if payload.assignee_member_id:
            try:
                mrow = db.execute(
                    "SELECT name, email FROM workspace_team_members WHERE id = ? AND tenant_id = ? LIMIT 1",
                    (payload.assignee_member_id, effective),
                ).fetchone()
                if mrow:
                    md = dict(mrow)
                    if not assignee_name or assignee_name == "Unassigned":
                        assignee_name = str(md.get("name") or assignee_name)
                    if not assignee_email:
                        assignee_email = str(md.get("email") or "").strip().lower()
            except Exception:
                pass
        db.execute(
            "UPDATE workspace_kanban_tasks SET task_key = ?, assignee_name = ?, assignee_email = ?, points = ? WHERE id = ? AND tenant_id = ?",
            (task_key, assignee_name, assignee_email, payload.points, task["id"], effective),
        )
    col_slug = _column_name_to_jira_slug(col_name)
    return {
        "status": "success",
        "task": {
            **task,
            "key": task_key,
            "column": col_slug,
            "status": col_slug,
            "priority": str(task["priority"]).title(),
            "assignee": assignee_name,
            "assignee_name": assignee_name,
            "assignee_email": assignee_email,
            "points": payload.points,
            "label": labels[0] if labels else "Operations",
        },
    }


@router.patch("/jira/tasks/{task_id}")
def api_jira_update_task(
    task_id: str,
    payload: JiraTaskUpdatePayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    actor_role, actor_user = _resolve_actor_workspace_role(authorization, effective)
    if actor_role == "Member":
        if payload.assignee is not None or payload.assignee_member_id is not None or payload.assignee_email is not None:
            raise HTTPException(status_code=403, detail="Only Owner, Admin, or Manager can assign or reassign tasks.")
        actor_email = str((actor_user or {}).get("email") or "").strip().lower()
        with DBConnectionContext() as db:
            trow = db.execute(
                "SELECT assignee_email, assignee_name FROM workspace_kanban_tasks WHERE id = ? AND tenant_id = ? LIMIT 1",
                (task_id, effective),
            ).fetchone()
            if not trow:
                raise HTTPException(404, "Kanban task not found")
            td = dict(trow)
            t_email = str(td.get("assignee_email") or "").strip().lower()
            if t_email and actor_email and t_email != actor_email:
                raise HTTPException(status_code=403, detail="Members can only update status on tasks assigned to them.")

    target_col_id = None
    col_slug = None
    if payload.column_id or payload.column or payload.status:
        target_col_id, col_name = _resolve_or_create_jira_column(effective, payload.column_id or payload.column or payload.status)
        col_slug = _column_name_to_jira_slug(col_name)
    updated = update_kanban_task(
        effective,
        task_id,
        column_id=target_col_id,
        title=payload.title,
        description=payload.description,
        priority=payload.priority.lower() if payload.priority else None,
        assignee_member_id=payload.assignee_member_id,
        due_date=payload.due_date,
        labels=payload.labels,
    )
    resolved_assignee_email = payload.assignee_email.strip().lower() if payload.assignee_email is not None else None
    if payload.assignee is not None or payload.points is not None or payload.assignee_member_id is not None or resolved_assignee_email is not None:
        with DBConnectionContext() as db:
            if payload.assignee_member_id and not resolved_assignee_email:
                try:
                    mrow = db.execute(
                        "SELECT email FROM workspace_team_members WHERE id = ? AND tenant_id = ? LIMIT 1",
                        (payload.assignee_member_id, effective),
                    ).fetchone()
                    if mrow:
                        resolved_assignee_email = str(dict(mrow).get("email") or "").strip().lower()
                except Exception:
                    pass
            if payload.assignee is not None:
                db.execute(
                    "UPDATE workspace_kanban_tasks SET assignee_name = ? WHERE id = ? AND tenant_id = ?",
                    (payload.assignee.strip(), task_id, effective),
                )
            if resolved_assignee_email is not None:
                db.execute(
                    "UPDATE workspace_kanban_tasks SET assignee_email = ? WHERE id = ? AND tenant_id = ?",
                    (resolved_assignee_email, task_id, effective),
                )
            if payload.points is not None:
                db.execute(
                    "UPDATE workspace_kanban_tasks SET points = ? WHERE id = ? AND tenant_id = ?",
                    (payload.points, task_id, effective),
                )
    if col_slug:
        updated["column"] = col_slug
        updated["status"] = col_slug
    if payload.assignee is not None:
        updated["assignee"] = payload.assignee.strip()
        updated["assignee_name"] = payload.assignee.strip()
    if resolved_assignee_email is not None:
        updated["assignee_email"] = resolved_assignee_email
    return {"status": "success", "task": updated}


@router.delete("/jira/tasks/{task_id}")
def api_jira_delete_task(
    task_id: str,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
):
    actor_role, _ = _resolve_actor_workspace_role(authorization, tenant)
    if actor_role not in {PLATFORM_FOUNDER_ROLE, "Owner", "Manager"}:
        raise HTTPException(
            status_code=403,
            detail="Only Owner or Manager can delete Jira tasks (hierarchy: Owner > Manager > Admin > Member).",
        )
    return {"status": "success", **delete_kanban_task(tenant, task_id)}


# --- Automations: Good-Morning WhatsApp & CRM Webhook Tests (#18) ---


class MorningGreetingPayload(BaseModel):
    tenant_id: str | None = None
    enabled: bool = True
    send_time: str = Field(default="08:30", max_length=32)
    timezone: str = Field(default="America/New_York", max_length=64)
    template_message: str = Field(default="", max_length=2000)
    message_template: str | None = Field(default=None, max_length=2000)
    audience: str = Field(default="all_customers", max_length=64)
    run_now: bool = False
    dry_run: bool = True


class CrmWebhookTestPayload(BaseModel):
    tenant_id: str | None = None
    provider: str = Field(default="zapier", max_length=32)
    webhook_url: str = Field(default="", max_length=512)
    location_id: str = Field(default="", max_length=128)
    event_type: str = Field(default="crm.lead_updated", max_length=80)
    event: str | None = Field(default=None, max_length=80)
    payload: dict[str, Any] = Field(default_factory=dict)
    live_dispatch: bool = False


@router.get("/automations/morning-greeting")
def api_get_morning_greeting(tenant: WorkspaceTenant):
    return get_morning_greeting_automation(tenant)


@router.post("/automations/morning-greeting")
def api_upsert_morning_greeting(
    payload: MorningGreetingPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    return upsert_and_run_morning_greeting(
        effective,
        enabled=payload.enabled,
        send_time=payload.send_time,
        timezone_name=payload.timezone,
        template_message=(payload.template_message or payload.message_template or ""),
        audience=payload.audience,
        run_now=payload.run_now,
        dry_run=payload.dry_run,
    )


@router.post("/integrations/crm-webhook-test")
@router.post("/zapier/trigger")
def api_test_crm_webhook(
    payload: CrmWebhookTestPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    return test_crm_webhook_dispatch(
        effective,
        provider=payload.provider,
        webhook_url=payload.webhook_url,
        location_id=payload.location_id,
        event_type=payload.event or payload.event_type,
        payload=payload.payload,
        live_dispatch=payload.live_dispatch,
    )


# --- Support Tickets & 24/7 AI Support Chat (#23) ---


class SupportTicketCreatePayload(BaseModel):
    tenant_id: str | None = None
    subject: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=8000)
    message: str | None = Field(default=None, max_length=8000)
    priority: str = Field(default="Normal", max_length=32)
    category: str = Field(default="general", max_length=64)
    requester_email: str = Field(default="", max_length=200)
    email: str | None = Field(default=None, max_length=200)
    assigned_agent: str = Field(default="", max_length=120)


class SupportAiChatPayload(BaseModel):
    tenant_id: str | None = None
    message: str = Field(min_length=1, max_length=4000)
    conversation_id: str = Field(default="", max_length=64)
    request_human_handoff: bool = False


@router.get("/support/tickets")
def api_list_support_tickets(tenant: WorkspaceTenant):
    return {"status": "success", "tenant_id": tenant, "tickets": list_support_tickets(tenant)}


@router.post("/support/tickets")
def api_create_support_ticket(
    payload: SupportTicketCreatePayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    desc = (payload.description or payload.message or "").strip()
    if not desc:
        raise HTTPException(422, "description or message is required")
    ticket = create_support_ticket(
        effective,
        subject=payload.subject,
        description=desc,
        priority=payload.priority,
        category=payload.category,
        requester_email=(payload.requester_email or payload.email or ""),
        assigned_agent=payload.assigned_agent,
    )
    return {"status": "success", "tenant_id": effective, "ticket": ticket}


@router.post("/support/ai-chat")
def api_support_ai_chat(
    payload: SupportAiChatPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    return run_support_ai_chat(
        effective,
        message=payload.message,
        conversation_id=payload.conversation_id,
        request_human_handoff=payload.request_human_handoff,
    )


# --- Customer Care Complaints & AI Customer Scoring (#11) ---


class CustomerCareComplaintPayload(BaseModel):
    tenant_id: str | None = None
    customer_name: str = Field(min_length=1, max_length=160)
    customer_email: str = Field(default="", max_length=200)
    customer_phone: str = Field(default="", max_length=64)
    channel: str = Field(default="Voice AI", max_length=64)
    subject: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1, max_length=4000)
    ai_reviewer: str = Field(default="Claude + OmniVoice QA", max_length=120)


def _score_customer_care_complaint(text: str) -> tuple[str, int]:
    low = (text or "").lower()
    neg_terms = ("late", "rude", "broken", "wrong", "bad", "terrible", "complaint", "issue", "refund", "wait", "problem", "failed", "unhappy")
    pos_terms = ("great", "awesome", "thank", "satisfied", "love", "perfect", "helpful", "fast")
    neg_hits = sum(1 for k in neg_terms if k in low)
    pos_hits = sum(1 for k in pos_terms if k in low)
    if pos_hits > neg_hits:
        return "satisfied", min(96, 75 + pos_hits * 5)
    score = max(12, 42 - neg_hits * 7 + pos_hits * 10)
    return "complaining", score


@router.get("/customer-care/complaints")
def api_list_customer_care_complaints(tenant: WorkspaceTenant):
    init_db()
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        rows = db.execute(
            "SELECT * FROM workspace_customer_care_complaints WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100",
            (tenant,),
        ).fetchall()
    complaints = [dict(r) for r in rows]
    complaining_count = sum(1 for c in complaints if c.get("sentiment_label") == "complaining")
    satisfied_count = sum(1 for c in complaints if c.get("sentiment_label") == "satisfied")
    return {
        "status": "success",
        "tenant_id": tenant,
        "complaints": complaints,
        "summary": {
            "total": len(complaints),
            "complaining": complaining_count,
            "satisfied": satisfied_count,
        },
    }


@router.post("/customer-care/complaints", status_code=201)
def api_create_customer_care_complaint(
    payload: CustomerCareComplaintPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    init_db()
    cid = f"cmp_{uuid.uuid4().hex[:10]}"
    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    label, score = _score_customer_care_complaint(f"{payload.subject} {payload.description}")
    with DBConnectionContext() as db:
        _ensure_org_crm_tables(db)
        db.execute(
            """
            INSERT INTO workspace_customer_care_complaints (
                id, tenant_id, customer_name, customer_email, customer_phone,
                channel, subject, description, sentiment_label, ai_score,
                ai_reviewer, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
            """,
            (
                cid,
                effective,
                payload.customer_name.strip(),
                payload.customer_email.strip(),
                payload.customer_phone.strip(),
                payload.channel.strip() or "Voice AI",
                payload.subject.strip(),
                payload.description.strip(),
                label,
                score,
                payload.ai_reviewer.strip() or "Claude + OmniVoice QA",
                now,
            ),
        )
        row = db.execute("SELECT * FROM workspace_customer_care_complaints WHERE id = ?", (cid,)).fetchone()
    return {"status": "success", "tenant_id": effective, "complaint": dict(row)}


# --- Workspace Bootstrap, Persisted Business Profile Settings & Support Chat History ---


class BusinessSettingsProfilePayload(BaseModel):
    tenant_id: str | None = None
    business_name: str | None = Field(default=None, max_length=200)
    industry: str | None = Field(default=None, max_length=120)
    timezone: str | None = Field(default=None, max_length=80)
    owner_name: str | None = Field(default=None, max_length=160)
    owner_email: str | None = Field(default=None, max_length=200)
    owner_phone: str | None = Field(default=None, max_length=64)
    owner_whatsapp: str | None = Field(default=None, max_length=64)
    website_url: str | None = Field(default=None, max_length=500)
    slack_channel: str | None = Field(default=None, max_length=120)
    market: str | None = Field(default=None, max_length=40)
    ghl_location_id: str | None = Field(default=None, max_length=160)
    ghl_webhook_url: str | None = Field(default=None, max_length=500)
    zapier_webhook_url: str | None = Field(default=None, max_length=500)
    notifications: dict[str, Any] | None = None


@router.get("/bootstrap")
def api_workspace_bootstrap(tenant: WorkspaceTenant):
    """Single-roundtrip real DB bootstrap for authenticated workspace views."""
    return get_workspace_bootstrap(tenant)


@router.get("/settings/profile")
def api_get_workspace_settings_profile(tenant: WorkspaceTenant):
    return {"status": "success", "tenant_id": tenant, "settings": get_business_settings(tenant)}


@router.put("/settings/profile")
@router.post("/settings/profile")
def api_save_workspace_settings_profile(
    payload: BusinessSettingsProfilePayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-ID")] = None,
    x_tenant_id: Annotated[str | None, Header(alias="X-Tenant-ID")] = None,
    tenant_id: str | None = Query(default=None),
):
    effective = _effective_ws_tenant(tenant, payload.tenant_id, authorization, x_workspace_id, x_tenant_id, tenant_id)
    saved = save_business_settings(effective, payload.model_dump(exclude_none=True))
    return {"status": "success", "tenant_id": effective, "settings": saved}


@router.get("/support/ai-chat/history")
def api_list_support_ai_chat_history(tenant: WorkspaceTenant, limit: int = Query(default=60, ge=1, le=200)):
    return {
        "status": "success",
        "tenant_id": tenant,
        "messages": list_support_chat_messages(tenant, limit=limit),
    }


@router.delete("/support/ai-chat/history")
def api_clear_support_ai_chat_history(tenant: WorkspaceTenant):
    return clear_support_chat_messages(tenant)
