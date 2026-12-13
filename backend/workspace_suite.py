"""Workspace Suite business logic & persistence (prefix /api/workspace):
- Bulk Marketing & Post Scheduler (FB, IG, LinkedIn, X)
- AI SEO, Viral Reels Scripts & Article Generator (Claude API with offline fallback)
- Photoshop & Video Editing asset-prep helpers
- Jira-style Kanban Board (columns & tasks assigned to invited team members)
- Collaboration: Excalidraw scene JSON persistence & Meeting Notes CRUD
- Batch Cold-Email Campaign runner + Zapier webhook/trigger registration & dispatch
- WhatsApp-First AI Executive Assistant
"""

from __future__ import annotations

import json
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import HTTPException

from backend.database import DBConnectionContext, init_db
from backend.founder_access import ensure_default_founder_membership, filter_countable_members
from backend.platform_ops import get_billing_and_unit_economics, init_platform_ops_tables

_PLATFORM_ALIASES = {
    "fb": "facebook",
    "facebook": "facebook",
    "ig": "instagram",
    "instagram": "instagram",
    "li": "linkedin",
    "linkedin": "linkedin",
    "x": "x",
    "twitter": "x",
}
_ALLOWED_PLATFORMS = {"facebook", "instagram", "linkedin", "x"}
_ALLOWED_PRIORITIES = {"low", "medium", "high", "urgent"}
_ALLOWED_CONTENT_KINDS = {"seo", "reels_script", "article"}
_PHOTOSHOP_PRESETS = {
    "ig_post": {"width": 1080, "height": 1080, "dpi": 72, "color_mode": "RGB"},
    "ig_story": {"width": 1080, "height": 1920, "dpi": 72, "color_mode": "RGB"},
    "fb_cover": {"width": 1640, "height": 924, "dpi": 72, "color_mode": "RGB"},
    "linkedin_banner": {"width": 1584, "height": 396, "dpi": 72, "color_mode": "RGB"},
    "youtube_thumb": {"width": 1280, "height": 720, "dpi": 72, "color_mode": "RGB"},
}
_VIDEO_FORMATS = {
    "reels_9_16": {"width": 1080, "height": 1920, "fps": 30, "codec": "h264"},
    "youtube_16_9": {"width": 1920, "height": 1080, "fps": 30, "codec": "h264"},
    "square_1_1": {"width": 1080, "height": 1080, "fps": 30, "codec": "h264"},
}
_SCENE_KEY_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


class _SafeFormatDict(dict):
    def __missing__(self, key: str) -> str:
        return ""


def init_workspace_suite_tables() -> None:
    """Create Workspace Suite tables idempotently in SQLite/PostgreSQL."""
    init_db()
    init_platform_ops_tables()
    with DBConnectionContext() as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_scheduled_posts (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                platform TEXT NOT NULL,
                content TEXT NOT NULL,
                scheduled_for TEXT NOT NULL,
                media_url TEXT,
                hashtags_json TEXT NOT NULL,
                campaign_name TEXT,
                status TEXT NOT NULL,
                created_by TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_asset_jobs (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                tool_type TEXT NOT NULL,
                asset_name TEXT NOT NULL,
                spec_json TEXT NOT NULL,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_kanban_columns (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                name TEXT NOT NULL,
                position INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_kanban_tasks (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                column_id TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT,
                priority TEXT NOT NULL DEFAULT 'medium',
                assignee_member_id TEXT,
                due_date TEXT,
                labels_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_excalidraw_scenes (
                tenant_id TEXT NOT NULL,
                scene_key TEXT NOT NULL,
                title TEXT NOT NULL,
                elements_json TEXT NOT NULL,
                app_state_json TEXT NOT NULL,
                files_json TEXT NOT NULL,
                updated_by TEXT,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (tenant_id, scene_key)
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_meeting_notes (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                title TEXT NOT NULL,
                meeting_date TEXT NOT NULL,
                attendees_json TEXT NOT NULL,
                summary TEXT NOT NULL,
                action_items_json TEXT NOT NULL,
                created_by TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_cold_email_campaigns (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                campaign_name TEXT NOT NULL,
                subject_template TEXT NOT NULL,
                dry_run INTEGER NOT NULL DEFAULT 1,
                total_recipients INTEGER NOT NULL,
                dispatched_count INTEGER NOT NULL,
                results_json TEXT NOT NULL,
                created_by TEXT,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_zapier_triggers (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                event_type TEXT NOT NULL,
                webhook_url TEXT NOT NULL,
                secret TEXT,
                enabled INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_ai_agents (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                name TEXT NOT NULL,
                role_title TEXT NOT NULL,
                agent_type TEXT NOT NULL DEFAULT 'custom',
                status TEXT NOT NULL DEFAULT 'Active',
                assigned_number TEXT NOT NULL DEFAULT '',
                channels_json TEXT NOT NULL DEFAULT '["Voice","Web"]',
                voice_model TEXT NOT NULL DEFAULT 'Neural Clarity v3 (Warm)',
                language TEXT NOT NULL DEFAULT 'English (US)',
                greeting_script TEXT NOT NULL DEFAULT '',
                instructions TEXT NOT NULL DEFAULT '',
                working_hours TEXT NOT NULL DEFAULT '24/7',
                escalation_threshold TEXT NOT NULL DEFAULT '2 failed turns',
                auto_whatsapp_reminder INTEGER NOT NULL DEFAULT 1,
                auto_email_reminder INTEGER NOT NULL DEFAULT 1,
                metrics_json TEXT NOT NULL DEFAULT '{}',
                vapi_squad_config_json TEXT NOT NULL DEFAULT '{}',
                marketplace_meta_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )"""
        )
        _ensure_ws_column_exists(
            db,
            "workspace_ai_agents",
            "vapi_squad_config_json",
            "TEXT NOT NULL DEFAULT '{}'",
        )
        _ensure_ws_column_exists(
            db,
            "workspace_ai_agents",
            "marketplace_meta_json",
            "TEXT NOT NULL DEFAULT '{}'",
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_agent_tasks (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                agent_id TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                priority TEXT NOT NULL DEFAULT 'medium',
                status TEXT NOT NULL DEFAULT 'queued',
                due_date TEXT NOT NULL DEFAULT '',
                result_summary TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_morning_greeting_rules (
                tenant_id TEXT PRIMARY KEY,
                enabled INTEGER NOT NULL DEFAULT 0,
                send_time TEXT NOT NULL DEFAULT '08:30',
                timezone TEXT NOT NULL DEFAULT 'America/New_York',
                template_message TEXT NOT NULL,
                audience TEXT NOT NULL DEFAULT 'all_customers',
                last_run_at TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_automation_runs (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                automation_type TEXT NOT NULL,
                status TEXT NOT NULL,
                recipients_count INTEGER NOT NULL DEFAULT 0,
                details_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_support_tickets (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                subject TEXT NOT NULL,
                description TEXT NOT NULL,
                priority TEXT NOT NULL DEFAULT 'Normal',
                category TEXT NOT NULL DEFAULT 'general',
                requester_email TEXT NOT NULL DEFAULT '',
                assigned_agent TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Open',
                source TEXT NOT NULL DEFAULT 'portal',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_support_messages (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                conversation_id TEXT NOT NULL,
                sender TEXT NOT NULL,
                message TEXT NOT NULL,
                handoff_requested INTEGER NOT NULL DEFAULT 0,
                ticket_id TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_founder_settings (
                tenant_id TEXT PRIMARY KEY,
                agent_brain_unlocked INTEGER NOT NULL DEFAULT 0,
                agent_brain_mode TEXT NOT NULL DEFAULT 'centralized',
                allowed_providers_json TEXT NOT NULL DEFAULT '["claude","codex","antigravity","gemini"]',
                updated_by TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS workspace_business_settings (
                tenant_id TEXT PRIMARY KEY,
                business_name TEXT NOT NULL DEFAULT '',
                industry TEXT NOT NULL DEFAULT '',
                timezone TEXT NOT NULL DEFAULT 'America/New_York',
                owner_name TEXT NOT NULL DEFAULT '',
                owner_email TEXT NOT NULL DEFAULT '',
                owner_phone TEXT NOT NULL DEFAULT '',
                owner_whatsapp TEXT NOT NULL DEFAULT '',
                website_url TEXT NOT NULL DEFAULT '',
                slack_channel TEXT NOT NULL DEFAULT '',
                market TEXT NOT NULL DEFAULT 'USA',
                ghl_location_id TEXT NOT NULL DEFAULT '',
                ghl_webhook_url TEXT NOT NULL DEFAULT '',
                zapier_webhook_url TEXT NOT NULL DEFAULT '',
                notifications_json TEXT NOT NULL DEFAULT '{}',
                updated_at TEXT NOT NULL
            )"""
        )
        _ensure_ws_column_exists(db, "workspace_kanban_tasks", "task_key", "TEXT NOT NULL DEFAULT ''")
        _ensure_ws_column_exists(db, "workspace_kanban_tasks", "assignee_name", "TEXT NOT NULL DEFAULT ''")
        _ensure_ws_column_exists(db, "workspace_kanban_tasks", "assignee_email", "TEXT NOT NULL DEFAULT ''")
        _ensure_ws_column_exists(db, "workspace_kanban_tasks", "points", "INTEGER NOT NULL DEFAULT 3")


def _ensure_ws_column_exists(db: Any, table: str, column: str, ddl_type: str) -> None:
    if getattr(db, "is_pg", False):
        db.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {column} {ddl_type}")
        return
    cols = {row["name"] for row in db.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {ddl_type}")


# --- 1. Bulk Marketing & Post Scheduler ---


def _normalize_platform(raw_platform: str) -> str:
    clean = _PLATFORM_ALIASES.get(raw_platform.strip().lower(), "")
    if clean not in _ALLOWED_PLATFORMS:
        raise HTTPException(
            400,
            f"Unsupported platform '{raw_platform}'; expected one of {sorted(_ALLOWED_PLATFORMS)}",
        )
    return clean


def bulk_schedule_posts(tenant_id: str, posts: list[dict[str, Any]], actor: str) -> list[dict[str, Any]]:
    if not posts or len(posts) > 100:
        raise HTTPException(400, "Provide between 1 and 100 posts per bulk schedule request")
    init_workspace_suite_tables()
    now = _utc_now_iso()
    created: list[dict[str, Any]] = []
    with DBConnectionContext() as db:
        for item in posts:
            platform = _normalize_platform(str(item.get("platform", "")))
            content = str(item.get("content", "")).strip()
            if not content:
                raise HTTPException(400, "Each scheduled post must include non-empty content")
            scheduled_for = str(item.get("scheduled_for") or now).strip()
            media_url = item.get("media_url") or ""
            hashtags = list(item.get("hashtags") or [])
            campaign_name = str(item.get("campaign_name") or "").strip()
            post_id = f"post_{uuid.uuid4().hex[:12]}"
            db.execute(
                """INSERT INTO workspace_scheduled_posts
                   (id, tenant_id, platform, content, scheduled_for, media_url, hashtags_json,
                    campaign_name, status, created_by, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    post_id,
                    tenant_id,
                    platform,
                    content,
                    scheduled_for,
                    media_url,
                    json.dumps(hashtags),
                    campaign_name,
                    "scheduled",
                    actor,
                    now,
                    now,
                ),
            )
            created.append(
                {
                    "id": post_id,
                    "tenant_id": tenant_id,
                    "platform": platform,
                    "content": content,
                    "scheduled_for": scheduled_for,
                    "media_url": media_url,
                    "hashtags": hashtags,
                    "campaign_name": campaign_name,
                    "status": "scheduled",
                    "created_at": now,
                }
            )
    return created


def list_scheduled_posts(
    tenant_id: str,
    platform: str | None = None,
    status: str | None = None,
) -> list[dict[str, Any]]:
    init_workspace_suite_tables()
    query = "SELECT * FROM workspace_scheduled_posts WHERE tenant_id = ?"
    params: list[Any] = [tenant_id]
    if platform:
        query += " AND platform = ?"
        params.append(_normalize_platform(platform))
    if status:
        query += " AND status = ?"
        params.append(status.strip().lower())
    query += " ORDER BY scheduled_for ASC, created_at DESC"
    with DBConnectionContext() as db:
        db.execute(query, tuple(params))
        rows = db.fetchall()
    return [
        {
            "id": r["id"],
            "tenant_id": r["tenant_id"],
            "platform": r["platform"],
            "content": r["content"],
            "scheduled_for": r["scheduled_for"],
            "media_url": r["media_url"],
            "hashtags": json.loads(r["hashtags_json"]),
            "campaign_name": r["campaign_name"],
            "status": r["status"],
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }
        for r in rows
    ]


def update_scheduled_post(
    tenant_id: str,
    post_id: str,
    status: str | None = None,
    content: str | None = None,
    scheduled_for: str | None = None,
) -> dict[str, Any]:
    init_workspace_suite_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM workspace_scheduled_posts WHERE id = ?", (post_id,))
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "Scheduled post not found")
        if row["tenant_id"] != tenant_id:
            raise HTTPException(403, "Scheduled post belongs to another tenant")
        new_status = status.strip().lower() if status else row["status"]
        new_content = content.strip() if content is not None else row["content"]
        new_sched = scheduled_for.strip() if scheduled_for is not None else row["scheduled_for"]
        db.execute(
            """UPDATE workspace_scheduled_posts
               SET status = ?, content = ?, scheduled_for = ?, updated_at = ?
               WHERE id = ? AND tenant_id = ?""",
            (new_status, new_content, new_sched, now, post_id, tenant_id),
        )
    return {
        "id": post_id,
        "tenant_id": tenant_id,
        "platform": row["platform"],
        "content": new_content,
        "scheduled_for": new_sched,
        "status": new_status,
        "updated_at": now,
    }


def delete_scheduled_post(tenant_id: str, post_id: str) -> dict[str, Any]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute("SELECT tenant_id FROM workspace_scheduled_posts WHERE id = ?", (post_id,))
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "Scheduled post not found")
        if row["tenant_id"] != tenant_id:
            raise HTTPException(403, "Scheduled post belongs to another tenant")
        db.execute("DELETE FROM workspace_scheduled_posts WHERE id = ? AND tenant_id = ?", (post_id, tenant_id))
    return {"deleted": True, "id": post_id}


# --- 2. AI SEO, Viral Reels Scripts & Article Generator ---


def _deterministic_marketing_content(
    kind: str,
    topic: str,
    target_audience: str,
    tone: str,
    keywords: list[str],
    platform: str,
) -> dict[str, Any]:
    kw_list = [k.strip() for k in keywords if k.strip()] or [topic.lower(), "salon booking", "beauty studio"]
    primary_kw = kw_list[0]
    if kind == "seo":
        return {
            "seo_title": f"{topic} | Top-Rated {primary_kw.title()} Guide",
            "meta_description": f"Discover {topic} tailored for {target_audience}. Book effortlessly with our {tone} studio team.",
            "slug": re.sub(r"[^a-z0-9]+", "-", topic.lower()).strip("-") or "salon-guide",
            "primary_keyword": primary_kw,
            "secondary_keywords": kw_list[1:6],
            "h2_headings": [
                f"Why {topic} Matters for {target_audience}",
                f"How to Prepare for Your {primary_kw.title()} Session",
                "Aftercare & Maintenance Checklist",
            ],
        }
    if kind == "reels_script":
        return {
            "platform": platform or "instagram",
            "hook_0_3s": f"Stop scrolling if you want effortless {topic} without the damage!",
            "body_3_20s": [
                f"Show before/after transformation tailored for {target_audience}.",
                f"Explain the 3-step studio method using a {tone} voiceover.",
                f"Overlay key benefit: {primary_kw}.",
            ],
            "cta_20_25s": "Tap 'Book Now' in bio or reply BOOK to claim your consultation slot.",
            "caption": f"{topic} ✨ Made for {target_audience}. #{' #'.join(k.replace(' ', '') for k in kw_list[:4])}",
            "estimated_duration_seconds": 25,
        }
    # article
    return {
        "headline": f"The Complete {tone.title()} Guide to {topic}",
        "subtitle": f"Everything {target_audience} need to know before booking.",
        "reading_time_minutes": 4,
        "sections": [
            {
                "heading": "Overview",
                "body": f"{topic} has become a signature service for {target_audience} seeking lasting results.",
            },
            {
                "heading": "What to Expect",
                "body": f"During your visit, our specialists customize {primary_kw} to your style and maintenance routine.",
            },
            {
                "heading": "Next Steps",
                "body": "Reserve your preferred time slot online or message our AI receptionist 24/7.",
            },
        ],
        "keywords": kw_list,
    }


def generate_marketing_content(
    tenant_id: str,
    kind: str,
    topic: str,
    target_audience: str = "salon clients",
    tone: str = "warm and authoritative",
    keywords: list[str] | None = None,
    platform: str = "instagram",
) -> dict[str, Any]:
    clean_kind = kind.strip().lower()
    if clean_kind not in _ALLOWED_CONTENT_KINDS:
        raise HTTPException(400, f"Invalid kind '{kind}'; expected one of {sorted(_ALLOWED_CONTENT_KINDS)}")
    clean_topic = topic.strip()
    if not clean_topic:
        raise HTTPException(400, "Topic cannot be empty")
    kw_list = list(keywords or [])

    api_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    offline_only = os.getenv("OFFLINE_AI_ONLY", "").strip().lower() in {"1", "true", "yes"}
    if api_key and not offline_only:
        try:
            prompt = (
                f"Generate JSON for kind={clean_kind}, topic={clean_topic!r}, "
                f"audience={target_audience!r}, tone={tone!r}, keywords={kw_list}, platform={platform!r}."
            )
            resp = httpx.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": api_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json={
                    "model": os.getenv("ANTHROPIC_MODEL", "claude-3-5-sonnet-latest"),
                    "max_tokens": 600,
                    "messages": [{"role": "user", "content": prompt}],
                },
                timeout=8.0,
            )
            if resp.status_code == 200:
                text = resp.json().get("content", [{}])[0].get("text", "")
                if text:
                    return {
                        "tenant_id": tenant_id,
                        "kind": clean_kind,
                        "topic": clean_topic,
                        "provider": "anthropic_claude",
                        "output": {"raw_text": text},
                        "generated_at": _utc_now_iso(),
                    }
        except Exception:
            pass

    return {
        "tenant_id": tenant_id,
        "kind": clean_kind,
        "topic": clean_topic,
        "provider": "deterministic_offline",
        "output": _deterministic_marketing_content(
            clean_kind, clean_topic, target_audience, tone, kw_list, platform
        ),
        "generated_at": _utc_now_iso(),
    }


# --- 3. Photoshop & Video Editing Asset-Prep Helpers ---


def prepare_photoshop_asset(
    tenant_id: str,
    asset_name: str,
    preset: str = "ig_post",
    brand_colors: list[str] | None = None,
    headline: str = "",
    subheadline: str = "",
    aspect_ratio: str = "1:1",
) -> dict[str, Any]:
    clean_preset = preset.strip().lower()
    if clean_preset not in _PHOTOSHOP_PRESETS:
        raise HTTPException(400, f"Unknown Photoshop preset '{preset}'; expected one of {sorted(_PHOTOSHOP_PRESETS)}")
    init_workspace_suite_tables()
    dims = _PHOTOSHOP_PRESETS[clean_preset]
    colors = list(brand_colors or ["#111827", "#F59E0B", "#FFFFFF"])
    spec = {
        "preset": clean_preset,
        "dimensions": dims,
        "aspect_ratio": aspect_ratio,
        "brand_colors": colors,
        "layers": [
            {"name": "Background", "type": "solid_fill", "color": colors[0]},
            {"name": "Hero_Media", "type": "smart_object", "fit": "cover"},
            {"name": "Headline", "type": "text", "content": headline or asset_name, "color": colors[-1]},
            {"name": "Subheadline", "type": "text", "content": subheadline, "color": colors[1] if len(colors) > 1 else colors[-1]},
        ],
        "export_formats": ["png", "webp", "psd"],
    }
    job_id = f"psd_{uuid.uuid4().hex[:12]}"
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_asset_jobs (id, tenant_id, tool_type, asset_name, spec_json, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (job_id, tenant_id, "photoshop_helper", asset_name.strip(), json.dumps(spec), "prepared", now),
        )
    return {"id": job_id, "tenant_id": tenant_id, "tool_type": "photoshop_helper", "asset_name": asset_name, "spec": spec, "created_at": now}


def prepare_video_edit_spec(
    tenant_id: str,
    asset_name: str,
    source_duration_seconds: float,
    target_format: str = "reels_9_16",
    captions_enabled: bool = True,
    music_mood: str = "upbeat_luxe",
    cuts: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    clean_fmt = target_format.strip().lower()
    if clean_fmt not in _VIDEO_FORMATS:
        raise HTTPException(400, f"Unknown video format '{target_format}'; expected one of {sorted(_VIDEO_FORMATS)}")
    if source_duration_seconds <= 0:
        raise HTTPException(400, "source_duration_seconds must be positive")
    init_workspace_suite_tables()
    fmt = _VIDEO_FORMATS[clean_fmt]
    timeline_cuts = list(cuts or [{"start_sec": 0.0, "end_sec": min(source_duration_seconds, 25.0), "label": "main_highlight"}])
    spec = {
        "target_format": clean_fmt,
        "video": fmt,
        "source_duration_seconds": source_duration_seconds,
        "captions_enabled": captions_enabled,
        "music_mood": music_mood,
        "timeline_cuts": timeline_cuts,
        "ffmpeg_filter": f"scale={fmt['width']}:{fmt['height']}:force_original_aspect_ratio=increase,crop={fmt['width']}:{fmt['height']}",
    }
    job_id = f"vid_{uuid.uuid4().hex[:12]}"
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_asset_jobs (id, tenant_id, tool_type, asset_name, spec_json, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (job_id, tenant_id, "video_editor", asset_name.strip(), json.dumps(spec), "prepared", now),
        )
    return {"id": job_id, "tenant_id": tenant_id, "tool_type": "video_editor", "asset_name": asset_name, "spec": spec, "created_at": now}


# --- 4. Jira-style Kanban Board ---


def _validate_active_member(db: Any, tenant_id: str, member_id: str | None) -> None:
    if not member_id:
        return
    db.execute(
        "SELECT tenant_id, status FROM tenant_staff_memberships WHERE id = ?",
        (member_id,),
    )
    row = db.fetchone()
    if not row:
        db.execute(
            "SELECT tenant_id, status FROM workspace_team_members WHERE id = ?",
            (member_id,),
        )
        row = db.fetchone()
    if not row:
        return
    if row["tenant_id"] != tenant_id:
        raise HTTPException(403, "Team member belongs to another tenant")
    if str(row["status"] or "").lower() == "revoked":
        raise HTTPException(400, f"Team member '{member_id}' is not active")


_DEFAULT_KANBAN_COLUMNS: tuple[tuple[str, int], ...] = (
    ("To Do", 0),
    ("In Progress", 1),
    ("Review", 2),
    ("Done", 3),
)

_KANBAN_SLUG_TO_COL_NAME: dict[str, str] = {
    "backlog": "To Do",
    "todo": "To Do",
    "to_do": "To Do",
    "in_progress": "In Progress",
    "review": "Review",
    "done": "Done",
}


def _ensure_default_kanban_columns(db: Any, tenant_id: str) -> list[dict[str, Any]]:
    db.execute(
        "SELECT * FROM workspace_kanban_columns WHERE tenant_id = ? ORDER BY position ASC, created_at ASC",
        (tenant_id,),
    )
    cols = db.fetchall()
    if cols:
        return cols
    now = _utc_now_iso()
    for name, pos in _DEFAULT_KANBAN_COLUMNS:
        col_id = f"col_{uuid.uuid4().hex[:12]}"
        db.execute(
            """INSERT INTO workspace_kanban_columns (id, tenant_id, name, position, created_at)
               VALUES (?, ?, ?, ?, ?)""",
            (col_id, tenant_id, name, pos, now),
        )
    db.execute(
        "SELECT * FROM workspace_kanban_columns WHERE tenant_id = ? ORDER BY position ASC, created_at ASC",
        (tenant_id,),
    )
    return db.fetchall()


def _resolve_kanban_column_id(db: Any, tenant_id: str, column_hint: str) -> str:
    clean_hint = (column_hint or "").strip()
    db.execute("SELECT id, tenant_id, name FROM workspace_kanban_columns WHERE id = ?", (clean_hint,))
    col = db.fetchone()
    if col:
        if col["tenant_id"] != tenant_id:
            raise HTTPException(403, "Target Kanban column belongs to another tenant")
        return str(col["id"])
    mapped_name = _KANBAN_SLUG_TO_COL_NAME.get(clean_hint.lower())
    if mapped_name:
        cols = _ensure_default_kanban_columns(db, tenant_id)
        for c in cols:
            if str(c["name"]).strip().lower() == mapped_name.lower():
                return str(c["id"])
        col_id = f"col_{uuid.uuid4().hex[:12]}"
        db.execute(
            """INSERT INTO workspace_kanban_columns (id, tenant_id, name, position, created_at)
               VALUES (?, ?, ?, ?, ?)""",
            (col_id, tenant_id, mapped_name, len(cols), _utc_now_iso()),
        )
        return col_id
    raise HTTPException(404, "Target Kanban column not found")


def get_kanban_board(tenant_id: str) -> dict[str, Any]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        cols = _ensure_default_kanban_columns(db, tenant_id)
        db.execute(
            "SELECT * FROM workspace_kanban_tasks WHERE tenant_id = ? ORDER BY created_at ASC",
            (tenant_id,),
        )
        tasks = db.fetchall()
    return {
        "tenant_id": tenant_id,
        "columns": [
            {"id": c["id"], "name": c["name"], "position": int(c["position"]), "created_at": c["created_at"]}
            for c in cols
        ],
        "tasks": [
            {
                "id": t["id"],
                "key": t.get("task_key") or "",
                "column_id": t["column_id"],
                "title": t["title"],
                "description": t["description"],
                "priority": t["priority"],
                "assignee_member_id": t["assignee_member_id"],
                "assignee_name": t.get("assignee_name") or "",
                "assignee_email": t.get("assignee_email") or "",
                "points": int(t.get("points") or 3),
                "due_date": t["due_date"],
                "labels": json.loads(t["labels_json"]),
                "created_at": t["created_at"],
                "updated_at": t["updated_at"],
            }
            for t in tasks
        ],
    }


def create_kanban_column(tenant_id: str, name: str, position: int | None = None) -> dict[str, Any]:
    clean_name = name.strip()
    if not clean_name:
        raise HTTPException(400, "Column name cannot be empty")
    init_workspace_suite_tables()
    now = _utc_now_iso()
    col_id = f"col_{uuid.uuid4().hex[:12]}"
    with DBConnectionContext() as db:
        if position is None:
            db.execute("SELECT COALESCE(MAX(position), -1) AS max_pos FROM workspace_kanban_columns WHERE tenant_id = ?", (tenant_id,))
            position = int(db.fetchone()["max_pos"]) + 1
        db.execute(
            """INSERT INTO workspace_kanban_columns (id, tenant_id, name, position, created_at)
               VALUES (?, ?, ?, ?, ?)""",
            (col_id, tenant_id, clean_name, position, now),
        )
    return {"id": col_id, "tenant_id": tenant_id, "name": clean_name, "position": position, "created_at": now}


def update_kanban_column(
    tenant_id: str,
    column_id: str,
    name: str | None = None,
    position: int | None = None,
) -> dict[str, Any]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM workspace_kanban_columns WHERE id = ?", (column_id,))
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "Kanban column not found")
        if row["tenant_id"] != tenant_id:
            raise HTTPException(403, "Kanban column belongs to another tenant")
        new_name = name.strip() if name is not None else row["name"]
        new_pos = position if position is not None else int(row["position"])
        db.execute(
            "UPDATE workspace_kanban_columns SET name = ?, position = ? WHERE id = ? AND tenant_id = ?",
            (new_name, new_pos, column_id, tenant_id),
        )
    return {"id": column_id, "tenant_id": tenant_id, "name": new_name, "position": new_pos}


def delete_kanban_column(tenant_id: str, column_id: str) -> dict[str, Any]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute("SELECT tenant_id FROM workspace_kanban_columns WHERE id = ?", (column_id,))
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "Kanban column not found")
        if row["tenant_id"] != tenant_id:
            raise HTTPException(403, "Kanban column belongs to another tenant")
        db.execute("DELETE FROM workspace_kanban_tasks WHERE column_id = ? AND tenant_id = ?", (column_id, tenant_id))
        db.execute("DELETE FROM workspace_kanban_columns WHERE id = ? AND tenant_id = ?", (column_id, tenant_id))
    return {"deleted": True, "id": column_id}


def create_kanban_task(
    tenant_id: str,
    column_id: str,
    title: str,
    description: str = "",
    priority: str = "medium",
    assignee_member_id: str | None = None,
    due_date: str | None = None,
    labels: list[str] | None = None,
) -> dict[str, Any]:
    clean_title = title.strip()
    if not clean_title:
        raise HTTPException(400, "Task title cannot be empty")
    clean_prio = priority.strip().lower()
    if clean_prio not in _ALLOWED_PRIORITIES:
        raise HTTPException(400, f"Invalid priority; expected one of {sorted(_ALLOWED_PRIORITIES)}")
    init_workspace_suite_tables()
    now = _utc_now_iso()
    task_id = f"tsk_{uuid.uuid4().hex[:12]}"
    clean_labels = list(labels or [])
    with DBConnectionContext() as db:
        resolved_column_id = _resolve_kanban_column_id(db, tenant_id, column_id)
        _validate_active_member(db, tenant_id, assignee_member_id)
        db.execute(
            """INSERT INTO workspace_kanban_tasks
               (id, tenant_id, column_id, title, description, priority, assignee_member_id, due_date, labels_json, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                task_id,
                tenant_id,
                resolved_column_id,
                clean_title,
                description,
                clean_prio,
                assignee_member_id,
                due_date,
                json.dumps(clean_labels),
                now,
                now,
            ),
        )
    return {
        "id": task_id,
        "tenant_id": tenant_id,
        "column_id": resolved_column_id,
        "title": clean_title,
        "description": description,
        "priority": clean_prio,
        "assignee_member_id": assignee_member_id,
        "due_date": due_date,
        "labels": clean_labels,
        "created_at": now,
        "updated_at": now,
    }


def update_kanban_task(
    tenant_id: str,
    task_id: str,
    column_id: str | None = None,
    title: str | None = None,
    description: str | None = None,
    priority: str | None = None,
    assignee_member_id: str | None = None,
    due_date: str | None = None,
    labels: list[str] | None = None,
) -> dict[str, Any]:
    init_workspace_suite_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM workspace_kanban_tasks WHERE id = ?", (task_id,))
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "Kanban task not found")
        if row["tenant_id"] != tenant_id:
            raise HTTPException(403, "Kanban task belongs to another tenant")
        target_col = row["column_id"]
        if column_id is not None:
            target_col = _resolve_kanban_column_id(db, tenant_id, column_id)
        target_assignee = assignee_member_id if assignee_member_id is not None else row["assignee_member_id"]
        if assignee_member_id is not None and assignee_member_id != "":
            _validate_active_member(db, tenant_id, target_assignee)
        elif assignee_member_id == "":
            target_assignee = None
        new_prio = priority.strip().lower() if priority is not None else row["priority"]
        if new_prio not in _ALLOWED_PRIORITIES:
            raise HTTPException(400, f"Invalid priority; expected one of {sorted(_ALLOWED_PRIORITIES)}")
        new_title = title.strip() if title is not None else row["title"]
        new_desc = description if description is not None else row["description"]
        new_due = due_date if due_date is not None else row["due_date"]
        new_labels = labels if labels is not None else json.loads(row["labels_json"])
        db.execute(
            """UPDATE workspace_kanban_tasks
               SET column_id = ?, title = ?, description = ?, priority = ?,
                   assignee_member_id = ?, due_date = ?, labels_json = ?, updated_at = ?
               WHERE id = ? AND tenant_id = ?""",
            (
                target_col,
                new_title,
                new_desc,
                new_prio,
                target_assignee,
                new_due,
                json.dumps(new_labels),
                now,
                task_id,
                tenant_id,
            ),
        )
    return {
        "id": task_id,
        "tenant_id": tenant_id,
        "column_id": target_col,
        "title": new_title,
        "description": new_desc,
        "priority": new_prio,
        "assignee_member_id": target_assignee,
        "due_date": new_due,
        "labels": new_labels,
        "updated_at": now,
    }


def delete_kanban_task(tenant_id: str, task_id: str) -> dict[str, Any]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute("SELECT tenant_id FROM workspace_kanban_tasks WHERE id = ?", (task_id,))
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "Kanban task not found")
        if row["tenant_id"] != tenant_id:
            raise HTTPException(403, "Kanban task belongs to another tenant")
        db.execute("DELETE FROM workspace_kanban_tasks WHERE id = ? AND tenant_id = ?", (task_id, tenant_id))
    return {"deleted": True, "id": task_id}


# --- 5. Collaboration: Excalidraw & Meeting Notes ---


def save_excalidraw_scene(
    tenant_id: str,
    scene_key: str,
    title: str,
    elements: list[dict[str, Any]],
    app_state: dict[str, Any],
    files: dict[str, Any],
    actor: str,
) -> dict[str, Any]:
    clean_key = scene_key.strip()
    if not _SCENE_KEY_RE.match(clean_key):
        raise HTTPException(400, "Invalid scene_key; use 1-64 alphanumeric, dash, or underscore characters")
    init_workspace_suite_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT scene_key FROM workspace_excalidraw_scenes WHERE tenant_id = ? AND scene_key = ?",
            (tenant_id, clean_key),
        )
        exists = db.fetchone()
        if exists:
            db.execute(
                """UPDATE workspace_excalidraw_scenes
                   SET title = ?, elements_json = ?, app_state_json = ?, files_json = ?, updated_by = ?, updated_at = ?
                   WHERE tenant_id = ? AND scene_key = ?""",
                (
                    title.strip() or clean_key,
                    json.dumps(elements),
                    json.dumps(app_state),
                    json.dumps(files),
                    actor,
                    now,
                    tenant_id,
                    clean_key,
                ),
            )
        else:
            db.execute(
                """INSERT INTO workspace_excalidraw_scenes
                   (tenant_id, scene_key, title, elements_json, app_state_json, files_json, updated_by, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    tenant_id,
                    clean_key,
                    title.strip() or clean_key,
                    json.dumps(elements),
                    json.dumps(app_state),
                    json.dumps(files),
                    actor,
                    now,
                ),
            )
    return {
        "tenant_id": tenant_id,
        "scene_key": clean_key,
        "title": title.strip() or clean_key,
        "elements": elements,
        "app_state": app_state,
        "files": files,
        "updated_at": now,
    }


def get_excalidraw_scene(tenant_id: str, scene_key: str) -> dict[str, Any]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_excalidraw_scenes WHERE tenant_id = ? AND scene_key = ?",
            (tenant_id, scene_key.strip()),
        )
        row = db.fetchone()
    if not row:
        raise HTTPException(404, "Excalidraw scene not found")
    return {
        "tenant_id": row["tenant_id"],
        "scene_key": row["scene_key"],
        "title": row["title"],
        "elements": json.loads(row["elements_json"]),
        "app_state": json.loads(row["app_state_json"]),
        "files": json.loads(row["files_json"]),
        "updated_at": row["updated_at"],
    }


def list_excalidraw_scenes(tenant_id: str) -> list[dict[str, Any]]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT scene_key, title, updated_at FROM workspace_excalidraw_scenes WHERE tenant_id = ? ORDER BY updated_at DESC",
            (tenant_id,),
        )
        rows = db.fetchall()
    return [{"scene_key": r["scene_key"], "title": r["title"], "updated_at": r["updated_at"]} for r in rows]


def create_meeting_note(
    tenant_id: str,
    title: str,
    meeting_date: str,
    attendees: list[str],
    summary: str,
    action_items: list[str],
    actor: str,
) -> dict[str, Any]:
    if not title.strip():
        raise HTTPException(400, "Meeting note title cannot be empty")
    init_workspace_suite_tables()
    note_id = f"note_{uuid.uuid4().hex[:12]}"
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_meeting_notes
               (id, tenant_id, title, meeting_date, attendees_json, summary, action_items_json, created_by, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                note_id,
                tenant_id,
                title.strip(),
                meeting_date.strip() or now[:10],
                json.dumps(attendees),
                summary,
                json.dumps(action_items),
                actor,
                now,
                now,
            ),
        )
    return {
        "id": note_id,
        "tenant_id": tenant_id,
        "title": title.strip(),
        "meeting_date": meeting_date.strip() or now[:10],
        "attendees": attendees,
        "summary": summary,
        "action_items": action_items,
        "created_at": now,
        "updated_at": now,
    }


def list_meeting_notes(tenant_id: str) -> list[dict[str, Any]]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_meeting_notes WHERE tenant_id = ? ORDER BY meeting_date DESC, created_at DESC",
            (tenant_id,),
        )
        rows = db.fetchall()
    return [
        {
            "id": r["id"],
            "tenant_id": r["tenant_id"],
            "title": r["title"],
            "meeting_date": r["meeting_date"],
            "attendees": json.loads(r["attendees_json"]),
            "summary": r["summary"],
            "action_items": json.loads(r["action_items_json"]),
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }
        for r in rows
    ]


def update_meeting_note(
    tenant_id: str,
    note_id: str,
    title: str | None = None,
    summary: str | None = None,
    attendees: list[str] | None = None,
    action_items: list[str] | None = None,
) -> dict[str, Any]:
    init_workspace_suite_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM workspace_meeting_notes WHERE id = ?", (note_id,))
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "Meeting note not found")
        if row["tenant_id"] != tenant_id:
            raise HTTPException(403, "Meeting note belongs to another tenant")
        new_title = title.strip() if title is not None else row["title"]
        new_summary = summary if summary is not None else row["summary"]
        new_attendees = attendees if attendees is not None else json.loads(row["attendees_json"])
        new_actions = action_items if action_items is not None else json.loads(row["action_items_json"])
        db.execute(
            """UPDATE workspace_meeting_notes
               SET title = ?, summary = ?, attendees_json = ?, action_items_json = ?, updated_at = ?
               WHERE id = ? AND tenant_id = ?""",
            (new_title, new_summary, json.dumps(new_attendees), json.dumps(new_actions), now, note_id, tenant_id),
        )
    return {
        "id": note_id,
        "tenant_id": tenant_id,
        "title": new_title,
        "meeting_date": row["meeting_date"],
        "attendees": new_attendees,
        "summary": new_summary,
        "action_items": new_actions,
        "updated_at": now,
    }


def delete_meeting_note(tenant_id: str, note_id: str) -> dict[str, Any]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute("SELECT tenant_id FROM workspace_meeting_notes WHERE id = ?", (note_id,))
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "Meeting note not found")
        if row["tenant_id"] != tenant_id:
            raise HTTPException(403, "Meeting note belongs to another tenant")
        db.execute("DELETE FROM workspace_meeting_notes WHERE id = ? AND tenant_id = ?", (note_id, tenant_id))
    return {"deleted": True, "id": note_id}


# --- 6. Batch Cold-Email Campaign Runner & Zapier Triggers ---


def run_cold_email_campaign(
    tenant_id: str,
    campaign_name: str,
    subject_template: str,
    body_template: str,
    recipients: list[dict[str, Any]],
    dry_run: bool = True,
    actor: str = "clerk_admin",
) -> dict[str, Any]:
    if not recipients or len(recipients) > 500:
        raise HTTPException(400, "Provide between 1 and 500 recipients")
    init_workspace_suite_tables()
    campaign_id = f"camp_{uuid.uuid4().hex[:12]}"
    now = _utc_now_iso()
    results: list[dict[str, Any]] = []
    for rec in recipients:
        email = str(rec.get("email", "")).strip()
        if "@" not in email:
            results.append({"email": email, "status": "skipped_invalid_email"})
            continue
        ctx = _SafeFormatDict(
            email=email,
            name=str(rec.get("name") or "Salon Owner"),
            salon_name=str(rec.get("salon_name") or "your salon"),
            **(rec.get("custom_vars") or {}),
        )
        rendered_subject = subject_template.format_map(ctx)
        rendered_body = body_template.format_map(ctx)
        if dry_run:
            status = "simulated_dry_run"
            provider = "dry_run"
        else:
            dispatch_res = _dispatch_transactional_email(
                to_email=email,
                subject=rendered_subject,
                body_text=rendered_body,
            )
            status = dispatch_res["status"]
            provider = dispatch_res["provider"]
        results.append(
            {
                "email": email,
                "subject": rendered_subject,
                "body_preview": rendered_body[:160],
                "status": status,
                "provider": provider,
            }
        )
    dispatched_count = sum(1 for r in results if r["status"] in ("sent", "queued_for_smtp", "simulated_dry_run"))
    sent_count = sum(1 for r in results if r["status"] == "sent")
    delivery_mode = (
        "dry_run"
        if dry_run
        else ("live_sent" if sent_count > 0 else "queued_no_provider")
    )
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_cold_email_campaigns
               (id, tenant_id, campaign_name, subject_template, dry_run, total_recipients, dispatched_count, results_json, created_by, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                campaign_id,
                tenant_id,
                campaign_name.strip(),
                subject_template,
                1 if dry_run else 0,
                len(recipients),
                dispatched_count,
                json.dumps(results),
                actor,
                now,
            ),
        )
    return {
        "id": campaign_id,
        "tenant_id": tenant_id,
        "campaign_name": campaign_name.strip(),
        "dry_run": dry_run,
        "delivery_mode": delivery_mode,
        "total_recipients": len(recipients),
        "dispatched_count": dispatched_count,
        "sent_count": sent_count,
        "results": results,
        "created_at": now,
    }


def list_cold_email_campaigns(tenant_id: str) -> list[dict[str, Any]]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_cold_email_campaigns WHERE tenant_id = ? ORDER BY created_at DESC",
            (tenant_id,),
        )
        rows = db.fetchall()
    return [
        {
            "id": r["id"],
            "campaign_name": r["campaign_name"],
            "dry_run": bool(r["dry_run"]),
            "total_recipients": int(r["total_recipients"]),
            "dispatched_count": int(r["dispatched_count"]),
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def register_zapier_trigger(
    tenant_id: str,
    event_type: str,
    webhook_url: str,
    secret: str = "",
    enabled: bool = True,
) -> dict[str, Any]:
    clean_event = event_type.strip().lower()
    clean_url = webhook_url.strip()
    if not clean_event:
        raise HTTPException(400, "event_type cannot be empty")
    if not (clean_url.startswith("https://") or clean_url.startswith("http://")):
        raise HTTPException(400, "webhook_url must start with http:// or https://")
    init_workspace_suite_tables()
    trig_id = f"zap_{uuid.uuid4().hex[:12]}"
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_zapier_triggers
               (id, tenant_id, event_type, webhook_url, secret, enabled, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (trig_id, tenant_id, clean_event, clean_url, secret, 1 if enabled else 0, now),
        )
    return {
        "id": trig_id,
        "tenant_id": tenant_id,
        "event_type": clean_event,
        "webhook_url": clean_url,
        "enabled": enabled,
        "created_at": now,
    }


def list_zapier_triggers(tenant_id: str) -> list[dict[str, Any]]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM workspace_zapier_triggers WHERE tenant_id = ? ORDER BY created_at DESC", (tenant_id,))
        rows = db.fetchall()
    return [
        {
            "id": r["id"],
            "event_type": r["event_type"],
            "webhook_url": r["webhook_url"],
            "enabled": bool(r["enabled"]),
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def delete_zapier_trigger(tenant_id: str, trigger_id: str) -> dict[str, Any]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute("SELECT tenant_id FROM workspace_zapier_triggers WHERE id = ?", (trigger_id,))
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "Zapier trigger not found")
        if row["tenant_id"] != tenant_id:
            raise HTTPException(403, "Zapier trigger belongs to another tenant")
        db.execute("DELETE FROM workspace_zapier_triggers WHERE id = ? AND tenant_id = ?", (trigger_id, tenant_id))
    return {"deleted": True, "id": trigger_id}


def dispatch_zapier_event(
    tenant_id: str,
    event_type: str,
    payload: dict[str, Any],
    live_dispatch: bool = False,
) -> dict[str, Any]:
    clean_event = event_type.strip().lower()
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_zapier_triggers WHERE tenant_id = ? AND event_type = ? AND enabled = 1",
            (tenant_id, clean_event),
        )
        rows = db.fetchall()
    deliveries: list[dict[str, Any]] = []
    for r in rows:
        if live_dispatch:
            try:
                resp = httpx.post(
                    r["webhook_url"],
                    json={"tenant_id": tenant_id, "event_type": clean_event, "payload": payload},
                    timeout=5.0,
                )
                deliveries.append({"trigger_id": r["id"], "status": "delivered", "http_status": resp.status_code})
            except Exception as exc:
                deliveries.append({"trigger_id": r["id"], "status": "delivery_failed", "error": str(exc)})
        else:
            deliveries.append({"trigger_id": r["id"], "status": "simulated_offline", "webhook_url": r["webhook_url"]})
    return {
        "tenant_id": tenant_id,
        "event_type": clean_event,
        "matched_triggers": len(rows),
        "deliveries": deliveries,
        "dispatched_at": _utc_now_iso(),
    }


# --- 7. WhatsApp-First AI Executive Assistant ---


def _safe_scalar_count(db: Any, table: str, tenant_id: str) -> int:
    try:
        db.execute(f"SELECT COUNT(*) AS cnt FROM {table} WHERE tenant_id = ?", (tenant_id,))
        row = db.fetchone()
        return int(row["cnt"]) if row else 0
    except Exception:
        return 0


def query_executive_assistant(
    tenant_id: str,
    query: str,
    channel: str = "whatsapp",
    period_days: int = 30,
) -> dict[str, Any]:
    clean_query = query.strip()
    if not clean_query:
        raise HTTPException(400, "Query cannot be empty")
    q_lower = clean_query.lower()

    if "audit" in q_lower or "monthly" in q_lower or "report" in q_lower:
        intent = "monthly_audit_report"
    elif "profit" in q_lower or "cost" in q_lower or "margin" in q_lower or "revenue" in q_lower:
        intent = "profit_and_cost"
    elif "call" in q_lower or "log" in q_lower or "transcript" in q_lower:
        intent = "call_logs"
    else:
        intent = "workspace_overview"

    billing = get_billing_and_unit_economics(tenant_id)
    totals = billing["totals"]
    gross_revenue_cents = totals["salon_gmv_cents"] + totals["omnivoice_revenue_cents"]
    total_cost_cents = totals["vapi_usage_cents"] + totals["provider_cost_cents"]
    net_profit_cents = gross_revenue_cents - total_cost_cents

    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        appointments_count = _safe_scalar_count(db, "appointments", tenant_id)
        call_logs_count = _safe_scalar_count(db, "call_logs", tenant_id)
        scheduled_posts_count = _safe_scalar_count(db, "workspace_scheduled_posts", tenant_id)
        kanban_tasks_count = _safe_scalar_count(db, "workspace_kanban_tasks", tenant_id)

    metrics = {
        "period_days": period_days,
        "plan_tier": billing["plan_tier"],
        "vapi_prepaid_cents": billing["vapi_prepaid_cents"],
        "salon_gmv_cents": totals["salon_gmv_cents"],
        "omnivoice_revenue_cents": totals["omnivoice_revenue_cents"],
        "total_cost_cents": total_cost_cents,
        "net_profit_cents": net_profit_cents,
        "appointments_count": appointments_count,
        "call_logs_count": call_logs_count,
        "scheduled_posts_count": scheduled_posts_count,
        "kanban_tasks_count": kanban_tasks_count,
    }

    if intent == "profit_and_cost":
        headline = f"Profit & Cost Summary ({period_days}d)"
        whatsapp_reply = (
            f"*{headline}*\n"
            f"• Salon GMV: ${totals['salon_gmv_cents'] / 100:.2f}\n"
            f"• Total Costs (Vapi + Provider): ${total_cost_cents / 100:.2f}\n"
            f"• Net Profit: ${net_profit_cents / 100:.2f}\n"
            f"• Prepaid Vapi Balance: ${billing['vapi_prepaid_cents'] / 100:.2f}"
        )
    elif intent == "call_logs":
        headline = f"Call Logs & Conversion Summary ({period_days}d)"
        whatsapp_reply = (
            f"*{headline}*\n"
            f"• Recorded Call Logs: {call_logs_count}\n"
            f"• Appointments Booked: {appointments_count}\n"
            f"• Cost per Completed Call: {billing['cost_per_completed_call_cents']}¢"
        )
    elif intent == "monthly_audit_report":
        headline = f"Monthly Executive Audit Report ({period_days}d)"
        whatsapp_reply = (
            f"*{headline}*\n"
            f"• Plan: {billing['plan_tier'].title()} | Prepaid Vapi: ${billing['vapi_prepaid_cents'] / 100:.2f}\n"
            f"• Salon GMV: ${totals['salon_gmv_cents'] / 100:.2f} | Costs: ${total_cost_cents / 100:.2f}\n"
            f"• Appointments: {appointments_count} | Calls: {call_logs_count}\n"
            f"• Scheduled Posts: {scheduled_posts_count} | Kanban Tasks: {kanban_tasks_count}"
        )
    else:
        headline = f"Workspace Executive Overview ({period_days}d)"
        whatsapp_reply = (
            f"*{headline}*\n"
            f"• Appointments: {appointments_count} | Calls: {call_logs_count}\n"
            f"• Scheduled Posts: {scheduled_posts_count} | Kanban Tasks: {kanban_tasks_count}\n"
            f"• Net Profit: ${net_profit_cents / 100:.2f}"
        )

    return {
        "tenant_id": tenant_id,
        "channel": channel,
        "query": clean_query,
        "intent": intent,
        "headline": headline,
        "whatsapp_reply": whatsapp_reply,
        "metrics": metrics,
        "highlights": [
            f"Plan tier: {billing['plan_tier']}",
            f"Net profit: ${net_profit_cents / 100:.2f}",
            f"Active workspace items: {scheduled_posts_count} posts, {kanban_tasks_count} tasks",
        ],
        "generated_at": _utc_now_iso(),
    }


# --- 8. AI Agents CRUD & Task Assignment (#5) ---


_ALLOWED_AGENT_STATUSES = {"Active", "Paused", "Inactive"}


def _normalize_agent_status(raw: str | None) -> str:
    clean = (raw or "Active").strip().title()
    return clean if clean in _ALLOWED_AGENT_STATUSES else "Active"


def _row_to_agent(row: dict[str, Any], tasks: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    metrics = {}
    try:
        metrics = json.loads(row.get("metrics_json") or "{}")
    except Exception:
        metrics = {}
    channels = []
    try:
        channels = json.loads(row.get("channels_json") or '["Voice","Web"]')
    except Exception:
        channels = ["Voice", "Web"]
    vapi_squad_config: dict[str, Any] = {}
    try:
        parsed_sq = json.loads(row.get("vapi_squad_config_json") or "{}")
        if isinstance(parsed_sq, dict):
            vapi_squad_config = parsed_sq
    except Exception:
        vapi_squad_config = {}
    marketplace_meta: dict[str, Any] = {}
    try:
        parsed_mp = json.loads(row.get("marketplace_meta_json") or "{}")
        if isinstance(parsed_mp, dict):
            marketplace_meta = parsed_mp
    except Exception:
        marketplace_meta = {}
    agent_tasks = tasks or []
    return {
        "id": row["id"],
        "tenant_id": row["tenant_id"],
        "name": row["name"],
        "roleTitle": row["role_title"],
        "role_title": row["role_title"],
        "agentType": row.get("agent_type") or "custom",
        "agent_type": row.get("agent_type") or "custom",
        "status": row["status"],
        "assignedNumber": row.get("assigned_number") or "",
        "assigned_number": row.get("assigned_number") or "",
        "channels": channels,
        "voiceModel": row.get("voice_model") or "Neural Clarity v3 (Warm)",
        "voice_model": row.get("voice_model") or "Neural Clarity v3 (Warm)",
        "language": row.get("language") or "English (US)",
        "greetingScript": row.get("greeting_script") or "",
        "greeting_script": row.get("greeting_script") or "",
        "instructions": row.get("instructions") or "",
        "workingHours": row.get("working_hours") or "24/7",
        "working_hours": row.get("working_hours") or "24/7",
        "escalationThreshold": row.get("escalation_threshold") or "2 failed turns",
        "escalation_threshold": row.get("escalation_threshold") or "2 failed turns",
        "autoWhatsAppReminder": bool(row.get("auto_whatsapp_reminder", 1)),
        "autoEmailReminder": bool(row.get("auto_email_reminder", 1)),
        "callsHandled": int(metrics.get("calls_handled", 0)),
        "aiResolutionRate": float(metrics.get("ai_resolution_rate", 95.0)),
        "avgHandleTime": str(metrics.get("avg_handle_time", "1m 55s")),
        "csat": float(metrics.get("csat", 4.9)),
        "vapiSquadConfig": vapi_squad_config,
        "vapi_squad_config": vapi_squad_config,
        "marketplaceMeta": marketplace_meta,
        "marketplace_meta": marketplace_meta,
        "tasks": agent_tasks,
        "activityHistory": [
            {
                "id": t["id"],
                "timestamp": t["created_at"],
                "action": f"Task: {t['title']}",
                "detail": t["description"] or f"Priority: {t['priority']} ({t['status']})",
            }
            for t in agent_tasks[:10]
        ],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_workspace_agents(tenant_id: str) -> list[dict[str, Any]]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_ai_agents WHERE tenant_id = ? ORDER BY created_at DESC",
            (tenant_id,),
        )
        agents = db.fetchall()
        db.execute(
            "SELECT * FROM workspace_agent_tasks WHERE tenant_id = ? ORDER BY created_at DESC",
            (tenant_id,),
        )
        task_rows = db.fetchall()
    tasks_by_agent: dict[str, list[dict[str, Any]]] = {}
    for t in task_rows:
        tasks_by_agent.setdefault(t["agent_id"], []).append(dict(t))
    return [_row_to_agent(a, tasks_by_agent.get(a["id"], [])) for a in agents]


def create_workspace_agent(
    tenant_id: str,
    *,
    name: str,
    role_title: str = "Specialized AI Agent",
    agent_type: str = "custom",
    status: str = "Active",
    assigned_number: str = "",
    channels: list[str] | None = None,
    voice_model: str = "Neural Clarity v3 (Warm)",
    language: str = "English (US)",
    greeting_script: str = "",
    instructions: str = "",
    working_hours: str = "24/7",
    escalation_threshold: str = "2 failed turns",
    auto_whatsapp_reminder: bool = True,
    auto_email_reminder: bool = True,
    vapi_squad_config: dict[str, Any] | None = None,
    marketplace_meta: dict[str, Any] | None = None,
    initial_metrics: dict[str, Any] | None = None,
) -> dict[str, Any]:
    clean_name = name.strip()
    if not clean_name:
        raise HTTPException(400, "Agent name is required")
    init_workspace_suite_tables()
    agent_id = f"agt_{uuid.uuid4().hex[:12]}"
    now = _utc_now_iso()
    clean_channels = list(channels or ["Voice", "Web"])
    clean_status = _normalize_agent_status(status)
    metrics = {
        "calls_handled": 0,
        "ai_resolution_rate": 95.0,
        "avg_handle_time": "1m 50s",
        "csat": 4.9,
        **(initial_metrics or {}),
    }
    clean_vapi_cfg = vapi_squad_config if isinstance(vapi_squad_config, dict) else {}
    clean_mp_meta = marketplace_meta if isinstance(marketplace_meta, dict) else {}
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_ai_agents
               (id, tenant_id, name, role_title, agent_type, status, assigned_number,
                channels_json, voice_model, language, greeting_script, instructions,
                working_hours, escalation_threshold, auto_whatsapp_reminder,
                auto_email_reminder, metrics_json, vapi_squad_config_json,
                marketplace_meta_json, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                agent_id,
                tenant_id,
                clean_name,
                role_title.strip() or "Specialized AI Agent",
                agent_type.strip().lower() or "custom",
                clean_status,
                assigned_number.strip(),
                json.dumps(clean_channels),
                voice_model.strip() or "Neural Clarity v3 (Warm)",
                language.strip() or "English (US)",
                greeting_script.strip(),
                instructions.strip(),
                working_hours.strip() or "24/7",
                escalation_threshold.strip() or "2 failed turns",
                1 if auto_whatsapp_reminder else 0,
                1 if auto_email_reminder else 0,
                json.dumps(metrics),
                json.dumps(clean_vapi_cfg),
                json.dumps(clean_mp_meta),
                now,
                now,
            ),
        )
        db.execute("SELECT * FROM workspace_ai_agents WHERE id = ?", (agent_id,))
        row = db.fetchone()
    return _row_to_agent(row, [])


def update_workspace_agent(tenant_id: str, agent_id: str, updates: dict[str, Any]) -> dict[str, Any]:
    init_workspace_suite_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM workspace_ai_agents WHERE id = ?", (agent_id,))
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "AI agent not found")
        if row["tenant_id"] != tenant_id:
            raise HTTPException(403, "AI agent belongs to another tenant")
        cur = dict(row)
        vapi_cfg_json = (
            json.dumps(updates["vapi_squad_config"])
            if isinstance(updates.get("vapi_squad_config"), dict)
            else (cur.get("vapi_squad_config_json") or "{}")
        )
        mp_meta_json = (
            json.dumps(updates["marketplace_meta"])
            if isinstance(updates.get("marketplace_meta"), dict)
            else (cur.get("marketplace_meta_json") or "{}")
        )
        db.execute(
            """UPDATE workspace_ai_agents
               SET name = ?, role_title = ?, agent_type = ?, status = ?, assigned_number = ?,
                   channels_json = ?, voice_model = ?, language = ?, greeting_script = ?,
                   instructions = ?, working_hours = ?, escalation_threshold = ?,
                   auto_whatsapp_reminder = ?, auto_email_reminder = ?,
                   vapi_squad_config_json = ?, marketplace_meta_json = ?, updated_at = ?
               WHERE id = ? AND tenant_id = ?""",
            (
                (updates.get("name") or cur["name"]).strip(),
                (updates.get("role_title") or cur["role_title"]).strip(),
                (updates.get("agent_type") or cur["agent_type"]).strip().lower(),
                _normalize_agent_status(updates.get("status") or cur["status"]),
                updates["assigned_number"].strip() if updates.get("assigned_number") is not None else cur["assigned_number"],
                json.dumps(updates["channels"]) if updates.get("channels") is not None else cur["channels_json"],
                (updates.get("voice_model") or cur["voice_model"]).strip(),
                (updates.get("language") or cur["language"]).strip(),
                updates["greeting_script"].strip() if updates.get("greeting_script") is not None else cur["greeting_script"],
                updates["instructions"].strip() if updates.get("instructions") is not None else cur["instructions"],
                (updates.get("working_hours") or cur["working_hours"]).strip(),
                (updates.get("escalation_threshold") or cur["escalation_threshold"]).strip(),
                (1 if updates["auto_whatsapp_reminder"] else 0) if updates.get("auto_whatsapp_reminder") is not None else cur["auto_whatsapp_reminder"],
                (1 if updates["auto_email_reminder"] else 0) if updates.get("auto_email_reminder") is not None else cur["auto_email_reminder"],
                vapi_cfg_json,
                mp_meta_json,
                now,
                agent_id,
                tenant_id,
            ),
        )
        db.execute("SELECT * FROM workspace_ai_agents WHERE id = ?", (agent_id,))
        updated = db.fetchone()
        db.execute(
            "SELECT * FROM workspace_agent_tasks WHERE agent_id = ? AND tenant_id = ? ORDER BY created_at DESC",
            (agent_id, tenant_id),
        )
        tasks = db.fetchall()
    return _row_to_agent(updated, [dict(t) for t in tasks])


def list_agent_marketplace_catalog(
    tenant_id: str,
    *,
    field: str | None = None,
    search: str | None = None,
) -> dict[str, Any]:
    """Return the 11 preconfigured Vapi Squad agents for selling, annotated with tenant deploy status."""
    from core.agent_marketplace import AGENT_MARKETPLACE_CATALOG, get_marketplace_catalog

    installed_agents = list_workspace_agents(tenant_id)
    installed_by_slug: dict[str, str] = {}
    installed_by_name: dict[str, str] = {}
    for ag in installed_agents:
        mp = ag.get("marketplace_meta") or {}
        slug = str(mp.get("slug") or "").strip().lower()
        if slug:
            installed_by_slug[slug] = ag["id"]
        installed_by_name[str(ag.get("name") or "").strip().lower()] = ag["id"]

    filtered = get_marketplace_catalog(field=field, search=search)
    enriched: list[dict[str, Any]] = []
    for item in filtered:
        slug_key = item["slug"].lower()
        deployed_id = installed_by_slug.get(slug_key) or installed_by_name.get(item["name"].lower())
        enriched.append(
            {
                **item,
                "is_deployed": bool(deployed_id),
                "deployed_agent_id": deployed_id or None,
            }
        )

    fields = [
        {"id": item["field"], "label": item["field_label"]}
        for item in AGENT_MARKETPLACE_CATALOG
    ]
    total_monthly_value = sum(int(item["price_monthly_usd"]) for item in AGENT_MARKETPLACE_CATALOG)
    installed_count = sum(
        1
        for item in AGENT_MARKETPLACE_CATALOG
        if item["slug"].lower() in installed_by_slug or item["name"].lower() in installed_by_name
    )
    return {
        "catalog": enriched,
        "total_templates": len(AGENT_MARKETPLACE_CATALOG),
        "filtered_count": len(enriched),
        "installed_count": installed_count,
        "total_catalog_monthly_usd": total_monthly_value,
        "fields": fields,
    }


def deploy_marketplace_agent(
    tenant_id: str,
    *,
    slug: str,
    assigned_number: str = "",
    custom_name: str | None = None,
    custom_price_monthly_usd: int | None = None,
    listed_for_sale: bool = True,
) -> dict[str, Any]:
    """Deploy a single preconfigured Vapi Squad agent from the marketplace into workspace_ai_agents."""
    from core.agent_marketplace import get_marketplace_agent_by_slug

    spec = get_marketplace_agent_by_slug(slug)
    if not spec:
        raise HTTPException(404, f"Marketplace agent '{slug}' not found")

    price = (
        int(custom_price_monthly_usd)
        if custom_price_monthly_usd is not None and int(custom_price_monthly_usd) >= 0
        else int(spec["price_monthly_usd"])
    )
    marketplace_meta = {
        "slug": spec["slug"],
        "field": spec["field"],
        "field_label": spec["field_label"],
        "tagline": spec["tagline"],
        "price_monthly_usd": price,
        "setup_fee_usd": int(spec["setup_fee_usd"]),
        "tier": spec["tier"],
        "badge": spec["badge"],
        "is_listed_for_sale": bool(listed_for_sale),
        "capabilities": spec["capabilities"],
    }
    target_metrics = spec.get("target_metrics") or {}
    agent = create_workspace_agent(
        tenant_id,
        name=(custom_name or spec["name"]).strip(),
        role_title=spec["role_title"],
        agent_type=spec["agent_type"],
        status="Active",
        assigned_number=assigned_number.strip(),
        channels=spec["channels"],
        voice_model=spec["voice_model"],
        language=spec["language"],
        greeting_script=spec["greeting_script"],
        instructions=spec["instructions"],
        working_hours=spec["working_hours"],
        escalation_threshold=spec["escalation_threshold"],
        auto_whatsapp_reminder=True,
        auto_email_reminder=True,
        vapi_squad_config=spec["vapi_squad_config"],
        marketplace_meta=marketplace_meta,
        initial_metrics={
            "calls_handled": 0,
            "ai_resolution_rate": float(target_metrics.get("ai_resolution_rate", 95.0)),
            "avg_handle_time": str(target_metrics.get("avg_handle_time", "1m 55s")),
            "csat": float(target_metrics.get("csat", 4.9)),
        },
    )
    return agent


def deploy_marketplace_bundle(
    tenant_id: str,
    *,
    slugs: list[str] | None = None,
    squad_name: str = "OmniVoice Enterprise 11-Agent Squad",
    assigned_number: str = "",
    website_url: str = "",
) -> dict[str, Any]:
    """Deploy all 11 (or selected) preconfigured marketplace agents and register their Vapi Squad record."""
    from core.agent_marketplace import AGENT_MARKETPLACE_CATALOG, build_vapi_squad_manifest

    selected_specs = (
        [s for s in AGENT_MARKETPLACE_CATALOG if s["slug"] in set(slugs)]
        if slugs
        else list(AGENT_MARKETPLACE_CATALOG)
    )
    if not selected_specs:
        raise HTTPException(400, "No valid marketplace agent slugs provided")

    existing = list_workspace_agents(tenant_id)
    existing_by_slug: dict[str, dict[str, Any]] = {}
    for ag in existing:
        mp = ag.get("marketplace_meta") or {}
        if mp.get("slug"):
            existing_by_slug[str(mp["slug"]).lower()] = ag

    deployed: list[dict[str, Any]] = []
    skipped_existing: list[str] = []
    for spec in selected_specs:
        if spec["slug"].lower() in existing_by_slug:
            skipped_existing.append(spec["slug"])
            deployed.append(existing_by_slug[spec["slug"].lower()])
            continue
        agent = deploy_marketplace_agent(
            tenant_id,
            slug=spec["slug"],
            assigned_number=assigned_number,
        )
        deployed.append(agent)

    clean_squad_name = squad_name.strip() or "OmniVoice Enterprise 11-Agent Squad"
    manifest = build_vapi_squad_manifest(
        squad_name=clean_squad_name,
        slugs=[s["slug"] for s in selected_specs],
    )
    squad_id = f"squad_{uuid.uuid4().hex[:14]}"
    vapi_squad_id = f"sq_cfg_{uuid.uuid4().hex[:12]}"
    vapi_member_ids = [f"asst_cfg_{s['slug'][:18]}" for s in selected_specs]
    now = _utc_now_iso()
    agents_json = json.dumps(
        [
            {
                "name": s["name"],
                "agent_type": s["agent_type"],
                "field": s["field"],
                "voice": s["vapi_squad_config"]["voice_id"],
                "instructions": s["instructions"],
                "squad_role": s["vapi_squad_config"]["squad_role"],
            }
            for s in selected_specs
        ]
    )
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_voice_squads (
                id, tenant_id, squad_name, agent_count, agents_json,
                telnyx_number, website_url, vapi_squad_id, vapi_member_ids_json,
                status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                squad_id,
                tenant_id,
                clean_squad_name,
                len(selected_specs),
                agents_json,
                assigned_number.strip(),
                website_url.strip(),
                vapi_squad_id,
                json.dumps(vapi_member_ids),
                "preconfigured_ready",
                now,
            ),
        )

    return {
        "agents": deployed,
        "newly_created_count": len(selected_specs) - len(skipped_existing),
        "skipped_existing_slugs": skipped_existing,
        "squad": {
            "id": squad_id,
            "tenant_id": tenant_id,
            "squad_name": clean_squad_name,
            "agent_count": len(selected_specs),
            "vapi_squad_id": vapi_squad_id,
            "vapi_member_ids": vapi_member_ids,
            "status": "preconfigured_ready",
            "created_at": now,
        },
        "vapi_squad_manifest": manifest,
    }


def delete_workspace_agent(tenant_id: str, agent_id: str) -> dict[str, Any]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute("SELECT tenant_id FROM workspace_ai_agents WHERE id = ?", (agent_id,))
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "AI agent not found")
        if row["tenant_id"] != tenant_id:
            raise HTTPException(403, "AI agent belongs to another tenant")
        db.execute("DELETE FROM workspace_agent_tasks WHERE agent_id = ? AND tenant_id = ?", (agent_id, tenant_id))
        db.execute("DELETE FROM workspace_ai_agents WHERE id = ? AND tenant_id = ?", (agent_id, tenant_id))
    return {"deleted": True, "id": agent_id}


def assign_workspace_agent_task(
    tenant_id: str,
    agent_id: str,
    *,
    title: str,
    description: str = "",
    priority: str = "medium",
    due_date: str = "",
) -> dict[str, Any]:
    clean_title = title.strip()
    if not clean_title:
        raise HTTPException(400, "Task title is required")
    clean_prio = priority.strip().lower()
    if clean_prio not in _ALLOWED_PRIORITIES:
        raise HTTPException(400, f"Invalid priority; expected one of {sorted(_ALLOWED_PRIORITIES)}")
    init_workspace_suite_tables()
    task_id = f"agtsk_{uuid.uuid4().hex[:12]}"
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute("SELECT id, tenant_id, name FROM workspace_ai_agents WHERE id = ?", (agent_id,))
        agent = db.fetchone()
        if not agent:
            raise HTTPException(404, "AI agent not found")
        if agent["tenant_id"] != tenant_id:
            raise HTTPException(403, "AI agent belongs to another tenant")
        result_summary = f"Assigned to {agent['name']} ({clean_prio} priority)"
        db.execute(
            """INSERT INTO workspace_agent_tasks
               (id, tenant_id, agent_id, title, description, priority, status, due_date, result_summary, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?)""",
            (
                task_id,
                tenant_id,
                agent_id,
                clean_title,
                description.strip(),
                clean_prio,
                due_date.strip(),
                result_summary,
                now,
                now,
            ),
        )
        db.execute("SELECT * FROM workspace_agent_tasks WHERE id = ?", (task_id,))
        task_row = db.fetchone()
    return dict(task_row)


# --- 9. Feedback & Sentiment Summary (#10) ---


def get_feedback_summary(tenant_id: str) -> dict[str, Any]:
    """Classify tenant customers & interactions into Active/Inactive, Hot/Warm/Cold, and sentiment metrics."""
    init_workspace_suite_tables()
    calls: list[dict[str, Any]] = []
    crm_customers: list[dict[str, Any]] = []
    threads: list[dict[str, Any]] = []

    with DBConnectionContext() as db:
        try:
            db.execute(
                "SELECT * FROM call_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100",
                (tenant_id,),
            )
            calls = db.fetchall()
        except Exception:
            calls = []
        try:
            db.execute(
                "SELECT * FROM workspace_crm_customers WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 200",
                (tenant_id,),
            )
            crm_customers = db.fetchall()
        except Exception:
            crm_customers = []
        try:
            db.execute(
                "SELECT * FROM workspace_inbox_threads WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 100",
                (tenant_id,),
            )
            threads = db.fetchall()
        except Exception:
            threads = []

    sentiment_counts = {"positive": 0, "neutral": 0, "negative": 0}
    needs_attention_alerts: list[dict[str, Any]] = []
    feedback_history: list[dict[str, Any]] = []
    call_samples: list[dict[str, Any]] = []
    quality_scores: list[int] = []

    for c in calls:
        raw_sent = str(c.get("sentiment") or "neutral").strip().lower()
        outcome = str(c.get("call_outcome") or "info").strip()
        if raw_sent in {"positive", "happy", "satisfied", "delighted"}:
            norm_sent = "Positive"
            sentiment_counts["positive"] += 1
            q_score = 92
            rating = 5
            temp = "Hot" if "book" in outcome.lower() else "Warm"
        elif raw_sent in {"negative", "frustrated", "angry", "upset", "dissatisfied"}:
            norm_sent = "Negative"
            sentiment_counts["negative"] += 1
            q_score = 54
            rating = 2
            temp = "Cold"
        else:
            norm_sent = "Neutral"
            sentiment_counts["neutral"] += 1
            q_score = 78
            rating = 4
            temp = "Hot" if "book" in outcome.lower() else "Warm"

        quality_scores.append(q_score)
        needs_attn = norm_sent == "Negative" or "escalat" in outcome.lower()
        item = {
            "id": f"fb_{c.get('call_id')}",
            "customer_name": c.get("caller_name") or "Caller",
            "customer_id": c.get("caller_phone") or "",
            "call_id": c.get("call_id") or "",
            "agent_name": "OmniVoice Concierge",
            "channel": "Voice",
            "sentiment": norm_sent,
            "rating": rating,
            "quality_score": q_score,
            "temperature": temp,
            "activity_status": "Active",
            "date": str(c.get("created_at") or "")[:10] or "Recent",
            "comment": c.get("summary") or f"Call outcome: {outcome}",
            "ai_call_summary": c.get("summary") or "",
            "needs_attention": needs_attn,
        }
        feedback_history.append(item)
        if needs_attn:
            needs_attention_alerts.append(
                {
                    "id": item["id"],
                    "customer_name": item["customer_name"],
                    "channel": "Voice",
                    "reason": f"{norm_sent} sentiment / outcome: {outcome}",
                    "call_id": item["call_id"],
                    "created_at": c.get("created_at") or "",
                }
            )
        call_samples.append(
            {
                "call_id": c.get("call_id") or "",
                "caller_name": c.get("caller_name") or "Caller",
                "sentiment": norm_sent,
                "call_outcome": outcome,
                "summary": c.get("summary") or "",
                "recording_url": c.get("recording_url") or "",
                "duration_seconds": int(c.get("duration_seconds") or 0),
                "quality_score": q_score,
            }
        )

    for th in threads:
        status_str = str(th.get("status") or "")
        if status_str == "Needs Human":
            needs_attention_alerts.append(
                {
                    "id": f"th_{th.get('id')}",
                    "customer_name": th.get("customer_name") or "Social Lead",
                    "channel": th.get("channel") or "Social",
                    "reason": "Flagged Needs Human takeover in Social Inbox",
                    "thread_id": th.get("id") or "",
                    "created_at": th.get("updated_at") or "",
                }
            )
        feedback_history.append(
            {
                "id": f"fb_{th.get('id')}",
                "customer_name": th.get("customer_name") or "Social Contact",
                "customer_id": th.get("customer_id") or "",
                "call_id": "",
                "agent_name": th.get("agent_name") or "OmniVoice AI",
                "channel": th.get("channel") or "Social",
                "sentiment": "Negative" if status_str == "Needs Human" else ("Positive" if status_str == "Booked" else "Neutral"),
                "rating": 2 if status_str == "Needs Human" else (5 if status_str == "Booked" else 4),
                "quality_score": 60 if status_str == "Needs Human" else (94 if status_str == "Booked" else 82),
                "temperature": "Hot" if status_str == "Booked" else "Warm",
                "activity_status": "Active",
                "date": str(th.get("updated_at") or "")[:10] or "Recent",
                "comment": f"Inbox status: {status_str}",
                "ai_call_summary": "",
                "needs_attention": status_str == "Needs Human",
            }
        )
        if status_str == "Booked":
            sentiment_counts["positive"] += 1
            quality_scores.append(94)
        elif status_str == "Needs Human":
            sentiment_counts["negative"] += 1
            quality_scores.append(60)
        else:
            sentiment_counts["neutral"] += 1
            quality_scores.append(82)

    active_count = 0
    inactive_count = 0
    hot_count = 0
    warm_count = 0
    cold_count = 0
    customer_classifications: list[dict[str, Any]] = []

    for cust in crm_customers:
        c_status = str(cust.get("status") or "Lead")
        interactions = int(cust.get("total_interactions") or 1)
        tags = []
        try:
            tags = [str(t).lower() for t in json.loads(cust.get("tags_json") or "[]")]
        except Exception:
            tags = []
        is_inactive = c_status.lower() == "inactive" or "cold" in tags
        if is_inactive:
            inactive_count += 1
            activity = "Inactive"
            temp = "Cold"
            cold_count += 1
        elif c_status.lower() in {"vip", "booked"} or "potential" in tags or "hot" in tags or interactions >= 3:
            active_count += 1
            activity = "Active"
            temp = "Hot"
            hot_count += 1
        else:
            active_count += 1
            activity = "Active"
            temp = "Warm"
            warm_count += 1
        customer_classifications.append(
            {
                "customer_id": cust["id"],
                "name": cust["name"],
                "activity_status": activity,
                "temperature": temp,
                "status": c_status,
                "total_interactions": interactions,
            }
        )

    # Also factor in calls/threads if CRM has fewer entries
    if not customer_classifications:
        for item in feedback_history:
            if item["temperature"] == "Hot":
                hot_count += 1
                active_count += 1
            elif item["temperature"] == "Cold":
                cold_count += 1
                inactive_count += 1
            else:
                warm_count += 1
                active_count += 1

    total_sent = sum(sentiment_counts.values())
    positive_pct = round((sentiment_counts["positive"] / total_sent) * 100, 1) if total_sent > 0 else 0.0
    conv_quality = round(sum(quality_scores) / len(quality_scores)) if quality_scores else 0

    return {
        "status": "success",
        "tenant_id": tenant_id,
        "activity_breakdown": {"active": active_count, "inactive": inactive_count},
        "temperature_breakdown": {"hot": hot_count, "warm": warm_count, "cold": cold_count},
        "conversation_quality_score": conv_quality,
        "positive_sentiment_pct": positive_pct,
        "sentiment_counts": sentiment_counts,
        "needs_attention_count": len(needs_attention_alerts),
        "needs_attention_alerts": needs_attention_alerts[:25],
        "feedback_history": feedback_history[:50],
        "call_samples": call_samples[:15],
        "customer_classifications": customer_classifications[:50],
    }


# --- 10. Power BI Executive Analytics (#13) ---


def get_executive_analytics(tenant_id: str, period_days: int = 30) -> dict[str, Any]:
    """Aggregate profitability, per-call unit cost, booking attribution, top social channels & growth insights."""
    from backend.call_report_store import list_workspace_call_reports, summarize_workspace_call_costs
    from backend.enterprise_suite import get_erp_profit_and_cost_summary

    erp = get_erp_profit_and_cost_summary(tenant_id)
    calls = list_workspace_call_reports(tenant_id, limit=200)
    call_cost_summary = summarize_workspace_call_costs(tenant_id, calls=calls)

    gross_revenue_cents = int(erp["gross_revenue_cents"])
    total_cost_cents = int(erp["total_cost_cents"]) + int(call_cost_summary["totals"]["total_cost_cents"])
    net_profit_cents = gross_revenue_cents - total_cost_cents
    profit_margin_pct = round((net_profit_cents / gross_revenue_cents) * 100, 2) if gross_revenue_cents > 0 else 0.0
    total_calls = len(calls)
    per_call_unit_cost_usd = float(call_cost_summary["totals"]["avg_cost_per_call_usd"])
    per_call_unit_cost_cents = round(per_call_unit_cost_usd * 100, 2)

    channel_counts: dict[str, int] = {}
    social_threads_by_channel: dict[str, int] = {}
    with DBConnectionContext() as db:
        try:
            db.execute(
                "SELECT channel FROM appointments WHERE tenant_id = ? AND status != 'cancelled'",
                (tenant_id,),
            )
            appts = db.fetchall()
            for a in appts:
                ch = str(a.get("channel") or "voice").strip().title()
                channel_counts[ch] = channel_counts.get(ch, 0) + 1
        except Exception:
            pass
        try:
            db.execute(
                "SELECT channel FROM workspace_inbox_threads WHERE tenant_id = ?",
                (tenant_id,),
            )
            threads = db.fetchall()
            for t in threads:
                ch = str(t.get("channel") or "Web").strip()
                social_threads_by_channel[ch] = social_threads_by_channel.get(ch, 0) + 1
        except Exception:
            pass

    posts = list_scheduled_posts(tenant_id)
    posts_by_platform: dict[str, int] = {}
    for p in posts:
        plat = str(p.get("platform") or "").strip().title()
        if plat == "X":
            plat = "X"
        posts_by_platform[plat] = posts_by_platform.get(plat, 0) + 1

    total_bookings = sum(channel_counts.values())
    booking_source_attribution = [
        {
            "channel": ch,
            "bookings": cnt,
            "share_pct": round((cnt / total_bookings) * 100, 1) if total_bookings else 0.0,
        }
        for ch, cnt in sorted(channel_counts.items(), key=lambda kv: kv[1], reverse=True)
    ]

    all_social = sorted(
        set(social_threads_by_channel.keys()) | set(posts_by_platform.keys()),
        key=lambda c: (social_threads_by_channel.get(c, 0) + posts_by_platform.get(c, 0)),
        reverse=True,
    )
    top_social_channels = [
        {
            "channel": ch,
            "threads": social_threads_by_channel.get(ch, 0),
            "scheduled_posts": posts_by_platform.get(ch, 0),
            "engagement_score": social_threads_by_channel.get(ch, 0) * 10 + posts_by_platform.get(ch, 0) * 5,
        }
        for ch in all_social
    ]

    growth_opportunities: list[str] = []
    if total_bookings == 0:
        growth_opportunities.append("Enable instant booking links across Voice & WhatsApp to drive initial conversions.")
    if not top_social_channels:
        growth_opportunities.append("Connect Instagram, Facebook, and LinkedIn in Social Hub to capture inbound DM leads.")
    if erp["inventory_summary"]["low_stock_count"] > 0:
        growth_opportunities.append("Restock low-inventory items in Enterprise ERP to prevent appointment bottlenecks.")
    if not growth_opportunities:
        growth_opportunities.append("Expand top-performing social channel campaigns and activate automated morning WhatsApp promos.")

    billing = get_billing_and_unit_economics(tenant_id)
    return {
        "status": "success",
        "tenant_id": tenant_id,
        "period_days": period_days,
        "financials": {
            "gross_revenue_cents": gross_revenue_cents,
            "total_cost_cents": total_cost_cents,
            "net_profit_cents": net_profit_cents,
            "profit_margin_pct": profit_margin_pct,
            "profitability_vs_cost_ratio": round(gross_revenue_cents / max(1, total_cost_cents), 2),
        },
        "unit_economics": {
            "total_calls": total_calls,
            "total_bookings": total_bookings,
            "per_call_unit_cost_cents": per_call_unit_cost_cents,
            "per_call_unit_cost_usd": per_call_unit_cost_usd,
            "cost_per_booking_cents": billing.get("cost_per_booking_cents"),
        },
        "booking_source_attribution": booking_source_attribution,
        "top_social_channels": top_social_channels,
        "growth_opportunities": growth_opportunities,
        "cost_trends": call_cost_summary.get("trends", []),
    }


# --- 11. Automations: Good-Morning WhatsApp & CRM Webhook Tests (#18) ---


def get_morning_greeting_automation(tenant_id: str) -> dict[str, Any]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_morning_greeting_rules WHERE tenant_id = ?",
            (tenant_id,),
        )
        rule = db.fetchone()
        db.execute(
            "SELECT * FROM workspace_automation_runs WHERE tenant_id = ? AND automation_type = 'morning_greeting' ORDER BY created_at DESC LIMIT 20",
            (tenant_id,),
        )
        runs = db.fetchall()
    if not rule:
        rule_obj = {
            "tenant_id": tenant_id,
            "enabled": False,
            "send_time": "08:30",
            "timezone": "America/New_York",
            "template_message": "Good morning from OmniVoice! Reply BOOK anytime to reserve today's priority openings.",
            "audience": "all_customers",
            "last_run_at": "",
            "updated_at": _utc_now_iso(),
        }
    else:
        rule_obj = {
            "tenant_id": rule["tenant_id"],
            "enabled": bool(rule["enabled"]),
            "send_time": rule["send_time"],
            "timezone": rule["timezone"],
            "template_message": rule["template_message"],
            "audience": rule["audience"],
            "last_run_at": rule["last_run_at"],
            "updated_at": rule["updated_at"],
        }
    parsed_runs = []
    for r in runs:
        item = dict(r)
        try:
            item["details"] = json.loads(item.pop("details_json", "{}") or "{}")
        except Exception:
            item["details"] = {}
        parsed_runs.append(item)
    return {"status": "success", "tenant_id": tenant_id, "rule": rule_obj, "runs": parsed_runs}


def upsert_and_run_morning_greeting(
    tenant_id: str,
    *,
    enabled: bool = True,
    send_time: str = "08:30",
    timezone_name: str = "America/New_York",
    template_message: str = "",
    audience: str = "all_customers",
    run_now: bool = False,
    dry_run: bool = True,
) -> dict[str, Any]:
    init_workspace_suite_tables()
    now = _utc_now_iso()
    msg = (
        template_message.strip()
        or "Good morning! We have same-day appointments open — reply here to book in seconds."
    )
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_morning_greeting_rules WHERE tenant_id = ?",
            (tenant_id,),
        )
        existing = db.fetchone()
        last_run_at = existing["last_run_at"] if existing else ""
        if existing:
            db.execute(
                """UPDATE workspace_morning_greeting_rules
                   SET enabled = ?, send_time = ?, timezone = ?, template_message = ?,
                       audience = ?, updated_at = ?
                   WHERE tenant_id = ?""",
                (1 if enabled else 0, send_time.strip() or "08:30", timezone_name.strip() or "America/New_York", msg, audience.strip() or "all_customers", now, tenant_id),
            )
        else:
            db.execute(
                """INSERT INTO workspace_morning_greeting_rules
                   (tenant_id, enabled, send_time, timezone, template_message, audience, last_run_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, '', ?)""",
                (tenant_id, 1 if enabled else 0, send_time.strip() or "08:30", timezone_name.strip() or "America/New_York", msg, audience.strip() or "all_customers", now),
            )

    run_record = None
    if run_now:
        phones: list[str] = []
        with DBConnectionContext() as db:
            try:
                db.execute(
                    "SELECT phone FROM workspace_crm_customers WHERE tenant_id = ? AND phone != ''",
                    (tenant_id,),
                )
                rows = db.fetchall()
                phones.extend(str(r["phone"]).strip() for r in rows if r.get("phone"))
            except Exception:
                pass
            try:
                db.execute(
                    "SELECT phone FROM customers WHERE tenant_id = ? AND phone != ''",
                    (tenant_id,),
                )
                rows = db.fetchall()
                phones.extend(str(r["phone"]).strip() for r in rows if r.get("phone"))
            except Exception:
                pass
        unique_phones = sorted(set(phones))
        live_allowed = (
            not dry_run
            and os.getenv("OFFLINE_AI_ONLY") != "1"
            and not os.getenv("PYTEST_CURRENT_TEST")
        )
        run_status = "dispatched_live" if live_allowed else "simulated_dry_run"
        if live_allowed and unique_phones:
            from core.notifications import notification_dispatcher

            for phone in unique_phones:
                notification_dispatcher.send_whatsapp(phone, msg)

        run_id = f"run_{uuid.uuid4().hex[:12]}"
        details = {"audience": audience, "recipients": unique_phones, "message_preview": msg[:140], "dry_run": not live_allowed}
        with DBConnectionContext() as db:
            db.execute(
                """INSERT INTO workspace_automation_runs
                   (id, tenant_id, automation_type, status, recipients_count, details_json, created_at)
                   VALUES (?, ?, 'morning_greeting', ?, ?, ?, ?)""",
                (run_id, tenant_id, run_status, len(unique_phones), json.dumps(details), now),
            )
            db.execute(
                "UPDATE workspace_morning_greeting_rules SET last_run_at = ? WHERE tenant_id = ?",
                (now, tenant_id),
            )
        run_record = {"id": run_id, "status": run_status, "recipients_count": len(unique_phones), "details": details, "created_at": now}

    res = get_morning_greeting_automation(tenant_id)
    if run_record:
        res["latest_run"] = run_record
    return res


def test_crm_webhook_dispatch(
    tenant_id: str,
    *,
    provider: str = "zapier",
    webhook_url: str = "",
    location_id: str = "",
    event_type: str = "crm.lead_updated",
    payload: dict[str, Any] | None = None,
    live_dispatch: bool = False,
) -> dict[str, Any]:
    init_workspace_suite_tables()
    clean_provider = provider.strip().lower() or "zapier"
    now = _utc_now_iso()
    test_payload = {
        "tenant_id": tenant_id,
        "provider": clean_provider,
        "event_type": event_type,
        "location_id": location_id,
        "sample": payload or {"customer_name": "Elena Rostova", "tag": "Potential", "status": "Lead"},
        "sent_at": now,
    }

    can_send_live = (
        live_dispatch
        and bool(webhook_url.strip().startswith(("http://", "https://")))
        and os.getenv("OFFLINE_AI_ONLY") != "1"
        and not os.getenv("PYTEST_CURRENT_TEST")
    )
    delivery_status = "simulated_offline"
    http_status = None
    if can_send_live:
        try:
            resp = httpx.post(webhook_url.strip(), json=test_payload, timeout=5.0)
            http_status = resp.status_code
            delivery_status = "delivered" if resp.status_code < 400 else "delivery_failed"
        except Exception:
            delivery_status = "delivery_failed"

    run_id = f"whk_{uuid.uuid4().hex[:12]}"
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_automation_runs
               (id, tenant_id, automation_type, status, recipients_count, details_json, created_at)
               VALUES (?, ?, ?, ?, 1, ?, ?)""",
            (run_id, tenant_id, f"crm_webhook_{clean_provider}", delivery_status, json.dumps({"webhook_url": webhook_url, "event_type": event_type, "http_status": http_status}), now),
        )
    return {
        "status": "success",
        "id": run_id,
        "tenant_id": tenant_id,
        "provider": clean_provider,
        "event_type": event_type,
        "mode": delivery_status,
        "http_status": http_status,
        "webhook_url": webhook_url,
        "payload": test_payload,
        "setup_guide": [
            f"Create a Webhook Catch trigger in {clean_provider.title()} and paste your endpoint URL.",
            "Map customer_name, phone, tag, and booking_status fields to your CRM pipeline.",
            "Verify live delivery using the Test CRM Webhook action.",
        ],
        "tested_at": now,
    }


# --- 12. Support Tickets & 24/7 AI Support Chat (#23) ---


def _route_support_agent(category: str, subject: str, assigned_agent: str = "") -> str:
    if assigned_agent.strip():
        return assigned_agent.strip()
    combined = f"{category} {subject}".lower()
    if any(k in combined for k in ("billing", "invoice", "stripe", "plan", "topup", "payment")):
        return "Billing & Revenue Desk"
    if any(k in combined for k in ("phone", "number", "voice", "call", "whatsapp", "sms")):
        return "Voice & Telephony Specialist"
    return "Forward Deployment Support"


def list_support_tickets(tenant_id: str) -> list[dict[str, Any]]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_support_tickets WHERE tenant_id = ? ORDER BY created_at DESC",
            (tenant_id,),
        )
        rows = db.fetchall()
    return [dict(r) for r in rows]


def create_support_ticket(
    tenant_id: str,
    *,
    subject: str,
    description: str,
    priority: str = "Normal",
    category: str = "general",
    requester_email: str = "",
    assigned_agent: str = "",
    source: str = "portal",
) -> dict[str, Any]:
    clean_subj = subject.strip()
    clean_desc = description.strip()
    if not clean_subj or not clean_desc:
        raise HTTPException(400, "subject and description are required")
    init_workspace_suite_tables()
    ticket_id = f"SUP-{uuid.uuid4().hex[:8].upper()}"
    now = _utc_now_iso()
    routed_agent = _route_support_agent(category, clean_subj, assigned_agent)
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_support_tickets
               (id, tenant_id, subject, description, priority, category, requester_email,
                assigned_agent, status, source, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?, ?)""",
            (
                ticket_id,
                tenant_id,
                clean_subj,
                clean_desc,
                priority.strip() or "Normal",
                category.strip().lower() or "general",
                requester_email.strip(),
                routed_agent,
                source,
                now,
                now,
            ),
        )
        db.execute("SELECT * FROM workspace_support_tickets WHERE id = ?", (ticket_id,))
        row = db.fetchone()
    out = dict(row)
    agent_slug = re.sub(r"[^a-z0-9]+", "-", routed_agent.lower()).strip("-") or "support"
    support_inbox = os.getenv("SUPPORT_INBOX_EMAIL", f"{agent_slug}@omnivoice.chat").strip()
    out["assigned_agent_email"] = support_inbox
    dispatch = _dispatch_transactional_email(
        to_email=support_inbox,
        subject=f"[{ticket_id}] [{out['priority']}] {clean_subj}",
        body_text=f"Tenant: {tenant_id}\nRequester: {requester_email or 'Workspace Owner'}\nCategory: {out['category']}\n\n{clean_desc}",
    )
    out["email_notified"] = dispatch["sent"]
    out["email_delivery_status"] = dispatch["status"]
    out["email_provider"] = dispatch["provider"]
    return out


def run_support_ai_chat(
    tenant_id: str,
    *,
    message: str,
    conversation_id: str = "",
    request_human_handoff: bool = False,
) -> dict[str, Any]:
    clean_msg = message.strip()
    if not clean_msg:
        raise HTTPException(400, "message is required")
    init_workspace_suite_tables()
    conv_id = conversation_id.strip() or f"supchat_{uuid.uuid4().hex[:10]}"
    now = _utc_now_iso()
    lowered = clean_msg.lower()
    handoff = request_human_handoff or any(
        kw in lowered for kw in ("human", "agent", "representative", "person", "escalate", "support engineer")
    )

    diag_plan = "standard"
    diag_balance = 0
    diag_numbers = 0
    try:
        from backend.platform_ops import get_billing_and_unit_economics

        bill = get_billing_and_unit_economics(tenant_id)
        diag_plan = str(bill.get("plan_tier") or "standard")
        diag_balance = int(bill.get("vapi_prepaid_cents") or 0)
        with DBConnectionContext() as db:
            cnt = db.execute("SELECT COUNT(*) AS c FROM workspace_telnyx_numbers WHERE tenant_id = ?", (tenant_id,)).fetchone()
            diag_numbers = int((cnt or {}).get("c") or 0)
    except Exception:
        pass

    ticket = None
    if handoff:
        ticket = create_support_ticket(
            tenant_id,
            subject=f"Human Handoff Request: {clean_msg[:64]}",
            description=clean_msg,
            priority="Urgent",
            category="escalation",
            source="ai_chat_handoff",
        )
        reply = (
            f"I've escalated this to {ticket['assigned_agent']} (Ticket {ticket['id']}, Email: {ticket['assigned_agent_email']}). "
            "A human specialist will follow up shortly while keeping your full workspace context."
        )
        assigned_human = ticket["assigned_agent"]
    elif "number" in lowered or "phone" in lowered:
        reply = (
            f"Workspace '{tenant_id}' currently has {diag_numbers} active phone number(s) on the {diag_plan.title()} plan "
            f"(credit balance: ${diag_balance / 100.0:.2f}). You can connect an existing number or purchase a regional number in Phone Numbers."
        )
        assigned_human = None
    elif "billing" in lowered or "plan" in lowered or "stripe" in lowered or "credit" in lowered:
        reply = (
            f"You are on the {diag_plan.title()} plan with ${diag_balance / 100.0:.2f} in voice credits. "
            "You can switch between Standard, Premium, and Advanced plans or top up usage credits anytime under Subscription & Billing."
        )
        assigned_human = None
    else:
        reply = (
            f"I'm your 24/7 OmniVoice Support AI (Workspace: {tenant_id} · Plan: {diag_plan.title()} · Numbers: {diag_numbers}). "
            "I can help troubleshoot voice squads, phone numbers, CRM workflows, or connect you with a human engineer anytime."
        )
        assigned_human = None

    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_support_messages
               (id, tenant_id, conversation_id, sender, message, handoff_requested, ticket_id, created_at)
               VALUES (?, ?, ?, 'user', ?, ?, ?, ?)""",
            (f"sm_{uuid.uuid4().hex[:10]}", tenant_id, conv_id, clean_msg, 1 if handoff else 0, ticket["id"] if ticket else "", now),
        )
        db.execute(
            """INSERT INTO workspace_support_messages
               (id, tenant_id, conversation_id, sender, message, handoff_requested, ticket_id, created_at)
               VALUES (?, ?, ?, 'ai', ?, ?, ?, ?)""",
            (f"sm_{uuid.uuid4().hex[:10]}", tenant_id, conv_id, reply, 1 if handoff else 0, ticket["id"] if ticket else "", now),
        )

    return {
        "status": "success",
        "tenant_id": tenant_id,
        "conversation_id": conv_id,
        "reply": reply,
        "handoff_triggered": handoff,
        "assigned_human_agent": assigned_human,
        "ticket": ticket,
        "suggested_actions": ["Request Human Handoff", "Open Support Ticket", "Check System Status"],
        "created_at": now,
    }


# --- 10. Founder Console: Profit/Loss, Members Report, AI Agent Report & Agent Brain Governance ---

_ALLOWED_AGENT_BRAIN_MODES = {"centralized", "byo_ai"}
_DEFAULT_ALLOWED_PROVIDERS = ["claude", "codex", "antigravity", "gemini"]


def get_founder_agent_brain_policy(tenant_id: str) -> dict[str, Any]:
    """Return Founder-controlled Agent Brain unlock & mode settings for a workspace."""
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_founder_settings WHERE tenant_id = ? LIMIT 1",
            (tenant_id,),
        )
        row = db.fetchone()
    if not row:
        return {
            "tenant_id": tenant_id,
            "agent_brain_unlocked": False,
            "agent_brain_mode": "centralized",
            "allowed_providers": list(_DEFAULT_ALLOWED_PROVIDERS),
            "updated_by": "",
            "updated_at": "",
        }
    try:
        providers = json.loads(row.get("allowed_providers_json") or "[]")
        if not isinstance(providers, list) or not providers:
            providers = list(_DEFAULT_ALLOWED_PROVIDERS)
    except Exception:
        providers = list(_DEFAULT_ALLOWED_PROVIDERS)
    mode = str(row.get("agent_brain_mode") or "centralized").strip().lower()
    if mode not in _ALLOWED_AGENT_BRAIN_MODES:
        mode = "centralized"
    unlocked = bool(row.get("agent_brain_unlocked", 0))
    if not unlocked:
        mode = "centralized"
    return {
        "tenant_id": tenant_id,
        "agent_brain_unlocked": unlocked,
        "agent_brain_mode": mode,
        "allowed_providers": [str(p) for p in providers],
        "updated_by": str(row.get("updated_by") or ""),
        "updated_at": str(row.get("updated_at") or ""),
    }


def update_founder_agent_brain_policy(
    tenant_id: str,
    *,
    agent_brain_unlocked: bool,
    agent_brain_mode: str = "centralized",
    allowed_providers: list[str] | None = None,
    actor: str = "owner",
) -> dict[str, Any]:
    """Persist Founder's choice to unlock BYO Claude/Codex/Antigravity or enforce Centralized AI."""
    init_workspace_suite_tables()
    clean_mode = (agent_brain_mode or "centralized").strip().lower()
    if clean_mode not in _ALLOWED_AGENT_BRAIN_MODES:
        raise HTTPException(400, "agent_brain_mode must be 'centralized' or 'byo_ai'")
    effective_unlocked = bool(agent_brain_unlocked)
    effective_mode = clean_mode if effective_unlocked else "centralized"
    valid_providers = {"claude", "codex", "antigravity", "gemini"}
    if allowed_providers is not None:
        clean_providers = [p.strip().lower() for p in allowed_providers if p.strip().lower() in valid_providers]
        if not clean_providers:
            clean_providers = list(_DEFAULT_ALLOWED_PROVIDERS)
    else:
        clean_providers = list(_DEFAULT_ALLOWED_PROVIDERS)

    now = _utc_now_iso()
    providers_json = json.dumps(clean_providers)
    with DBConnectionContext() as db:
        db.execute(
            "SELECT tenant_id FROM workspace_founder_settings WHERE tenant_id = ? LIMIT 1",
            (tenant_id,),
        )
        exists = db.fetchone() is not None
        if exists:
            db.execute(
                """UPDATE workspace_founder_settings
                   SET agent_brain_unlocked = ?, agent_brain_mode = ?,
                       allowed_providers_json = ?, updated_by = ?, updated_at = ?
                   WHERE tenant_id = ?""",
                (1 if effective_unlocked else 0, effective_mode, providers_json, actor, now, tenant_id),
            )
        else:
            db.execute(
                """INSERT INTO workspace_founder_settings (
                       tenant_id, agent_brain_unlocked, agent_brain_mode,
                       allowed_providers_json, updated_by, updated_at
                   ) VALUES (?, ?, ?, ?, ?, ?)""",
                (tenant_id, 1 if effective_unlocked else 0, effective_mode, providers_json, actor, now),
            )
    return get_founder_agent_brain_policy(tenant_id)


def get_founder_business_overview(tenant_id: str) -> dict[str, Any]:
    """Aggregate Founder-only P&L, detailed members working report, AI receptionist report, and Agent Brain policy."""
    init_workspace_suite_tables()
    init_platform_ops_tables()
    policy = get_founder_agent_brain_policy(tenant_id)

    # 1. Profit & Loss from platform_cost_ledger + appointments + call_logs
    salon_gmv_cents = 0
    subscription_rev_cents = 0
    vapi_usage_cents = 0
    provider_cost_cents = 0
    ledger_entries: list[dict[str, Any]] = []
    appointments_count = 0
    completed_bookings = 0
    call_rows: list[dict[str, Any]] = []
    member_rows: list[dict[str, Any]] = []
    task_rows: list[dict[str, Any]] = []
    col_map: dict[str, str] = {}
    assignment_rows: list[dict[str, Any]] = []
    agent_rows: list[dict[str, Any]] = []
    agent_task_rows: list[dict[str, Any]] = []
    connected_byo_count = 0

    with DBConnectionContext() as db:
        # Ledger P&L
        try:
            db.execute(
                "SELECT * FROM platform_cost_ledger WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50",
                (tenant_id,),
            )
            for row in db.fetchall() or []:
                item = dict(row)
                amt = int(item.get("amount_cents") or 0)
                cat = str(item.get("category") or "")
                if cat == "salon_gmv":
                    salon_gmv_cents += amt
                elif cat == "omnivoice_subscription":
                    subscription_rev_cents += amt
                elif cat == "vapi_prepaid_usage":
                    vapi_usage_cents += amt
                elif cat == "provider_cost":
                    provider_cost_cents += amt
                ledger_entries.append(
                    {
                        "id": str(item.get("id") or ""),
                        "category": cat,
                        "cost_basis": str(item.get("cost_basis") or "measured"),
                        "amount_usd": round(amt / 100.0, 2),
                        "bookings_count": int(item.get("bookings_count") or 0),
                        "calls_count": int(item.get("calls_count") or 0),
                        "note": str(item.get("note") or ""),
                        "created_at": str(item.get("created_at") or ""),
                    }
                )
        except Exception:
            pass

        # Appointments
        try:
            db.execute(
                "SELECT status, service FROM appointments WHERE tenant_id = ?",
                (tenant_id,),
            )
            appts = db.fetchall() or []
            appointments_count = len(appts)
            completed_bookings = sum(
                1
                for a in appts
                if str(dict(a).get("status") or "").lower() in {"confirmed", "completed", "booked"}
            )
        except Exception:
            pass

        # Call logs
        try:
            db.execute(
                "SELECT * FROM call_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 500",
                (tenant_id,),
            )
            call_rows = [dict(r) for r in (db.fetchall() or [])]
        except Exception:
            pass

        # Kanban columns & tasks
        try:
            cols = _ensure_default_kanban_columns(db, tenant_id)
            for c in cols:
                col_map[str(c["id"])] = str(c["name"])
            db.execute(
                "SELECT * FROM workspace_kanban_tasks WHERE tenant_id = ? ORDER BY updated_at DESC",
                (tenant_id,),
            )
            task_rows = [dict(r) for r in (db.fetchall() or [])]
        except Exception:
            pass

        # Team members (exclude non-counted default Platform FOUNDER)
        try:
            db.execute(
                "SELECT * FROM workspace_team_members WHERE tenant_id = ? ORDER BY created_at DESC",
                (tenant_id,),
            )
            member_rows = filter_countable_members([dict(r) for r in (db.fetchall() or [])])
        except Exception:
            pass

        # Team work assignments
        try:
            db.execute(
                "SELECT * FROM workspace_team_assignments WHERE tenant_id = ? ORDER BY created_at DESC",
                (tenant_id,),
            )
            assignment_rows = [dict(r) for r in (db.fetchall() or [])]
        except Exception:
            pass

        # Workspace AI agents & agent tasks
        try:
            db.execute(
                "SELECT * FROM workspace_ai_agents WHERE tenant_id = ? ORDER BY created_at DESC",
                (tenant_id,),
            )
            agent_rows = [dict(r) for r in (db.fetchall() or [])]
        except Exception:
            pass

        try:
            db.execute(
                "SELECT * FROM workspace_agent_tasks WHERE tenant_id = ? ORDER BY updated_at DESC",
                (tenant_id,),
            )
            agent_task_rows = [dict(r) for r in (db.fetchall() or [])]
        except Exception:
            pass

        # Connected BYO AI accounts count
        try:
            db.execute(
                "SELECT COUNT(*) AS c FROM tenant_ai_connections WHERE tenant_id = ? AND status = 'connected'",
                (tenant_id,),
            )
            cnt_row = db.fetchone()
            if cnt_row:
                connected_byo_count = int(dict(cnt_row).get("c") or 0)
        except Exception:
            pass

    # Compute P&L
    total_call_seconds = sum(float(c.get("duration_seconds") or 0.0) for c in call_rows)
    estimated_call_cost_cents = int(round((total_call_seconds / 60.0) * 12.0))  # $0.12/min est. if ledger empty
    effective_voice_cost_cents = vapi_usage_cents if vapi_usage_cents > 0 else estimated_call_cost_cents
    total_revenue_cents = salon_gmv_cents + subscription_rev_cents
    total_cost_cents = effective_voice_cost_cents + provider_cost_cents
    net_profit_cents = total_revenue_cents - total_cost_cents
    margin_pct = round((net_profit_cents / total_revenue_cents) * 100.0, 1) if total_revenue_cents > 0 else 0.0

    profit_loss = {
        "total_revenue_usd": round(total_revenue_cents / 100.0, 2),
        "booking_gmv_usd": round(salon_gmv_cents / 100.0, 2),
        "subscription_revenue_usd": round(subscription_rev_cents / 100.0, 2),
        "total_cost_usd": round(total_cost_cents / 100.0, 2),
        "voice_ai_cost_usd": round(effective_voice_cost_cents / 100.0, 2),
        "provider_cost_usd": round(provider_cost_cents / 100.0, 2),
        "net_profit_usd": round(net_profit_cents / 100.0, 2),
        "profit_margin_pct": margin_pct,
        "is_profit": net_profit_cents >= 0,
        "total_bookings": appointments_count,
        "completed_bookings": completed_bookings,
        "total_calls": len(call_rows),
        "total_call_minutes": round(total_call_seconds / 60.0, 1),
        "ledger_entries": ledger_entries[:20],
    }

    # Detailed Members Working Report
    def _col_bucket(col_id: str) -> str:
        name = (col_map.get(col_id, col_id) or "").lower()
        if "done" in name or "complete" in name:
            return "done"
        if "review" in name:
            return "review"
        if "progress" in name:
            return "in_progress"
        return "todo"

    members_report: list[dict[str, Any]] = []
    for m in member_rows:
        mid = str(m.get("id") or "")
        mname = str(m.get("name") or "")
        memail = str(m.get("email") or "").lower()
        assigned_tasks = [
            t
            for t in task_rows
            if (t.get("assignee_member_id") and str(t.get("assignee_member_id")) == mid)
            or (t.get("assignee_email") and str(t.get("assignee_email")).lower() == memail and memail)
            or (t.get("assignee_name") and str(t.get("assignee_name")).strip().lower() == mname.strip().lower() and mname)
        ]
        todo_cnt = sum(1 for t in assigned_tasks if _col_bucket(str(t.get("column_id") or "")) == "todo")
        prog_cnt = sum(1 for t in assigned_tasks if _col_bucket(str(t.get("column_id") or "")) == "in_progress")
        rev_cnt = sum(1 for t in assigned_tasks if _col_bucket(str(t.get("column_id") or "")) == "review")
        done_cnt = sum(1 for t in assigned_tasks if _col_bucket(str(t.get("column_id") or "")) == "done")
        pts_total = sum(int(t.get("points") or 3) for t in assigned_tasks)
        pts_done = sum(
            int(t.get("points") or 3)
            for t in assigned_tasks
            if _col_bucket(str(t.get("column_id") or "")) == "done"
        )
        total_t = len(assigned_tasks)
        comp_rate = round((done_cnt / total_t) * 100.0, 1) if total_t > 0 else 0.0
        extra_assigns = [
            a
            for a in assignment_rows
            if str(a.get("assignee_member_id") or "") == mid
            or (memail and str(a.get("assignee_email") or "").lower() == memail)
        ]
        members_report.append(
            {
                "id": mid,
                "name": mname,
                "email": memail,
                "role": str(m.get("role") or "Member"),
                "department": str(m.get("department") or "Operations"),
                "status": str(m.get("status") or "Active"),
                "last_active": str(m.get("last_active") or "Invited"),
                "tasks_assigned": total_t,
                "tasks_todo": todo_cnt,
                "tasks_in_progress": prog_cnt,
                "tasks_review": rev_cnt,
                "tasks_done": done_cnt,
                "points_total": pts_total,
                "points_completed": pts_done,
                "completion_rate_pct": comp_rate,
                "work_assignments_count": len(extra_assigns),
            }
        )

    # Detailed AI Receptionist Agent Working Report
    total_calls_cnt = len(call_rows)
    answered_total = sum(1 for c in call_rows if str(c.get("status") or "").lower() in {"completed", "answered", "ended"})
    escalated_total = sum(1 for c in call_rows if "escalat" in str(c.get("outcome") or "").lower() or "transfer" in str(c.get("outcome") or "").lower())
    missed_total = max(0, total_calls_cnt - answered_total)

    ai_agents_report: list[dict[str, Any]] = []
    for ag in agent_rows:
        ag_id = str(ag.get("id") or "")
        ag_name = str(ag.get("name") or "AI Receptionist")
        try:
            channels = json.loads(ag.get("channels_json") or '["Voice"]')
        except Exception:
            channels = ["Voice"]
        try:
            metrics = json.loads(ag.get("metrics_json") or "{}")
            if not isinstance(metrics, dict):
                metrics = {}
        except Exception:
            metrics = {}
        ag_tasks = [t for t in agent_task_rows if str(t.get("agent_id") or "") == ag_id]
        ag_tasks_done = sum(1 for t in ag_tasks if str(t.get("status") or "").lower() in {"done", "completed"})
        ag_calls = int(metrics.get("callsHandled") or metrics.get("calls_handled") or ag.get("calls_handled") or 0)
        if ag_calls == 0 and len(agent_rows) == 1 and total_calls_cnt > 0:
            ag_calls = total_calls_cnt
        ag_answered = answered_total if len(agent_rows) == 1 else ag_calls
        ag_missed = missed_total if len(agent_rows) == 1 else 0
        ag_escalated = escalated_total if len(agent_rows) == 1 else 0
        ag_avg_dur = round(total_call_seconds / max(1, total_calls_cnt), 1) if total_calls_cnt > 0 else 0.0
        ag_cost = round(((ag_calls * ag_avg_dur) / 60.0) * 0.12, 2)
        res_rate = float(
            metrics.get("aiResolutionRate")
            or metrics.get("ai_resolution_rate")
            or ag.get("ai_resolution_rate")
            or (round((ag_answered / max(1, ag_calls)) * 100.0, 1) if ag_calls else 0.0)
        )
        csat_val = float(metrics.get("csat") or ag.get("csat") or 4.9)
        ai_agents_report.append(
            {
                "id": ag_id,
                "name": ag_name,
                "role_title": str(ag.get("role_title") or "AI Receptionist"),
                "status": str(ag.get("status") or "Active"),
                "channels": channels if isinstance(channels, list) else ["Voice"],
                "voice_model": str(ag.get("voice_model") or "Studio Voice HD"),
                "calls_handled": ag_calls,
                "answered_calls": ag_answered,
                "missed_calls": ag_missed,
                "escalated_calls": ag_escalated,
                "appointments_booked": completed_bookings if len(agent_rows) == 1 else 0,
                "resolution_rate_pct": res_rate,
                "avg_duration_sec": ag_avg_dur,
                "estimated_cost_usd": ag_cost,
                "tasks_total": len(ag_tasks),
                "tasks_completed": ag_tasks_done,
                "csat": csat_val,
            }
        )

    return {
        "tenant_id": tenant_id,
        "generated_at": _utc_now_iso(),
        "profit_loss": profit_loss,
        "members_report": members_report,
        "ai_agents_report": ai_agents_report,
        "agent_brain_policy": {
            **policy,
            "connected_byo_accounts": connected_byo_count,
        },
        "summary_counts": {
            "total_members": len(members_report),
            "total_tasks": len(task_rows),
            "completed_tasks": sum(1 for t in task_rows if _col_bucket(str(t.get("column_id") or "")) == "done"),
            "active_ai_agents": sum(1 for a in ai_agents_report if str(a.get("status") or "").lower() == "active"),
            "total_ai_agents": len(ai_agents_report),
        },
    }


# --- 11. Transactional Email Helper, Business Settings Persistence, Support Chat History & Workspace Bootstrap ---


def _dispatch_transactional_email(
    *,
    to_email: str,
    subject: str,
    body_text: str,
) -> dict[str, Any]:
    """Send a transactional email via Resend or SMTP when configured.

    Never sends live external network traffic under pytest; returns an honest
    status (`sent`, `queued_for_smtp`, or `failed`) instead of fabricating success.
    """
    if not to_email or "@" not in to_email:
        return {"sent": False, "status": "skipped_invalid_email", "provider": "none"}
    if os.getenv("PYTEST_CURRENT_TEST"):
        return {"sent": False, "status": "queued_for_smtp", "provider": "test_guard"}

    resend_key = (os.getenv("RESEND_API_KEY") or "").strip()
    if resend_key:
        from_email = (os.getenv("SMTP_FROM") or "OmniVoice <onboarding@resend.dev>").strip("\"'")
        try:
            resp = httpx.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {resend_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "from": from_email,
                    "to": [to_email],
                    "subject": subject,
                    "text": body_text,
                },
                timeout=8.0,
            )
            if 200 <= resp.status_code < 300:
                return {"sent": True, "status": "sent", "provider": "resend"}
            return {"sent": False, "status": f"failed_http_{resp.status_code}", "provider": "resend"}
        except Exception:
            return {"sent": False, "status": "failed_network", "provider": "resend"}

    smtp_host = (os.getenv("SMTP_HOST") or "").strip()
    smtp_user = (os.getenv("SMTP_USER") or "").strip()
    smtp_pass = (os.getenv("SMTP_PASSWORD") or "").strip()
    smtp_port = int(os.getenv("SMTP_PORT", "587") or "587")
    if smtp_host and smtp_user and smtp_pass:
        import smtplib
        from email.message import EmailMessage

        try:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = (os.getenv("SMTP_FROM") or smtp_user).strip("\"'")
            msg["To"] = to_email
            msg.set_content(body_text)
            with smtplib.SMTP(smtp_host, smtp_port, timeout=8) as srv:
                srv.starttls()
                srv.login(smtp_user, smtp_pass)
                srv.send_message(msg)
            return {"sent": True, "status": "sent", "provider": "smtp"}
        except Exception:
            return {"sent": False, "status": "failed_smtp", "provider": "smtp"}

    return {"sent": False, "status": "queued_for_smtp", "provider": "none"}


def get_business_settings(tenant_id: str) -> dict[str, Any]:
    """Load persisted tenant-scoped business profile & executive integration settings."""
    init_workspace_suite_tables()
    clean_tid = (tenant_id or "default").strip() or "default"
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM workspace_business_settings WHERE tenant_id = ?",
            (clean_tid,),
        )
        row = db.fetchone()

    if not row:
        return {
            "tenant_id": clean_tid,
            "business_name": "",
            "industry": "",
            "timezone": "America/New_York",
            "owner_name": "",
            "owner_email": os.getenv("SALON_OWNER_EMAIL", ""),
            "owner_phone": os.getenv("SALON_OWNER_PHONE", ""),
            "owner_whatsapp": "",
            "website_url": "",
            "slack_channel": os.getenv("SALON_SLACK_CHANNEL", ""),
            "market": os.getenv("SALON_DEFAULT_MARKET", "USA"),
            "ghl_location_id": "",
            "ghl_webhook_url": "",
            "zapier_webhook_url": "",
            "notifications": {},
            "configured": False,
            "updated_at": "",
        }

    d = dict(row)
    try:
        notifs = json.loads(d.get("notifications_json") or "{}")
    except Exception:
        notifs = {}
    return {
        "tenant_id": clean_tid,
        "business_name": str(d.get("business_name") or ""),
        "industry": str(d.get("industry") or ""),
        "timezone": str(d.get("timezone") or "America/New_York"),
        "owner_name": str(d.get("owner_name") or ""),
        "owner_email": str(d.get("owner_email") or ""),
        "owner_phone": str(d.get("owner_phone") or ""),
        "owner_whatsapp": str(d.get("owner_whatsapp") or ""),
        "website_url": str(d.get("website_url") or ""),
        "company_bio": str((notifs if isinstance(notifs, dict) else {}).get("company_bio") or ""),
        "slack_channel": str(d.get("slack_channel") or ""),
        "market": str(d.get("market") or "USA"),
        "ghl_location_id": str(d.get("ghl_location_id") or ""),
        "ghl_webhook_url": str(d.get("ghl_webhook_url") or ""),
        "zapier_webhook_url": str(d.get("zapier_webhook_url") or ""),
        "notifications": notifs if isinstance(notifs, dict) else {},
        "configured": True,
        "updated_at": str(d.get("updated_at") or ""),
    }


def save_business_settings(tenant_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Persist tenant-scoped business profile & integration settings (partial merge)."""
    init_workspace_suite_tables()
    clean_tid = (tenant_id or "default").strip() or "default"
    current = get_business_settings(clean_tid)
    now = _utc_now_iso()

    def _pick(key: str, *aliases: str) -> str:
        for k in (key, *aliases):
            if k in payload and payload[k] is not None:
                return str(payload[k]).strip()
        return str(current.get(key) or "")

    notifs = dict(current.get("notifications") or {})
    if isinstance(payload.get("notifications"), dict):
        notifs = {**notifs, **payload["notifications"]}
    if "company_bio" in payload and payload["company_bio"] is not None:
        notifs["company_bio"] = str(payload["company_bio"]).strip()

    merged = {
        "tenant_id": clean_tid,
        "business_name": _pick("business_name", "name"),
        "industry": _pick("industry"),
        "timezone": _pick("timezone") or "America/New_York",
        "owner_name": _pick("owner_name"),
        "owner_email": _pick("owner_email", "email"),
        "owner_phone": _pick("owner_phone", "contact_phone", "phone"),
        "owner_whatsapp": _pick("owner_whatsapp", "whatsapp"),
        "website_url": _pick("website_url", "website"),
        "company_bio": str(notifs.get("company_bio") or ""),
        "slack_channel": _pick("slack_channel"),
        "market": _pick("market") or "USA",
        "ghl_location_id": _pick("ghl_location_id"),
        "ghl_webhook_url": _pick("ghl_webhook_url"),
        "zapier_webhook_url": _pick("zapier_webhook_url"),
        "notifications": notifs,
        "configured": True,
        "updated_at": now,
    }

    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO workspace_business_settings
               (tenant_id, business_name, industry, timezone, owner_name, owner_email, owner_phone,
                owner_whatsapp, website_url, slack_channel, market, ghl_location_id,
                ghl_webhook_url, zapier_webhook_url, notifications_json, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT (tenant_id) DO UPDATE SET
                 business_name = EXCLUDED.business_name,
                 industry = EXCLUDED.industry,
                 timezone = EXCLUDED.timezone,
                 owner_name = EXCLUDED.owner_name,
                 owner_email = EXCLUDED.owner_email,
                 owner_phone = EXCLUDED.owner_phone,
                 owner_whatsapp = EXCLUDED.owner_whatsapp,
                 website_url = EXCLUDED.website_url,
                 slack_channel = EXCLUDED.slack_channel,
                 market = EXCLUDED.market,
                 ghl_location_id = EXCLUDED.ghl_location_id,
                 ghl_webhook_url = EXCLUDED.ghl_webhook_url,
                 zapier_webhook_url = EXCLUDED.zapier_webhook_url,
                 notifications_json = EXCLUDED.notifications_json,
                 updated_at = EXCLUDED.updated_at""",
            (
                clean_tid,
                merged["business_name"],
                merged["industry"],
                merged["timezone"],
                merged["owner_name"],
                merged["owner_email"],
                merged["owner_phone"],
                merged["owner_whatsapp"],
                merged["website_url"],
                merged["slack_channel"],
                merged["market"],
                merged["ghl_location_id"],
                merged["ghl_webhook_url"],
                merged["zapier_webhook_url"],
                json.dumps(merged["notifications"]),
                now,
            ),
        )
    return merged


def list_support_chat_messages(tenant_id: str, limit: int = 60) -> list[dict[str, Any]]:
    """Return persisted 24/7 AI support chat messages for a tenant."""
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute(
            """SELECT id, tenant_id, conversation_id, sender, message, handoff_requested, ticket_id, created_at
               FROM workspace_support_messages
               WHERE tenant_id = ?
               ORDER BY created_at ASC
               LIMIT ?""",
            (tenant_id, max(1, min(limit, 200))),
        )
        rows = db.fetchall()
    return [
        {
            "id": r["id"],
            "conversation_id": r["conversation_id"],
            "sender": r["sender"],
            "message": r["message"],
            "handoff_requested": bool(r["handoff_requested"]),
            "ticket_id": r["ticket_id"] or "",
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def clear_support_chat_messages(tenant_id: str) -> dict[str, Any]:
    init_workspace_suite_tables()
    with DBConnectionContext() as db:
        db.execute("DELETE FROM workspace_support_messages WHERE tenant_id = ?", (tenant_id,))
    return {"cleared": True, "tenant_id": tenant_id}


def get_workspace_bootstrap(tenant_id: str) -> dict[str, Any]:
    """Single-roundtrip real DB bootstrap snapshot for an authenticated workspace.

    Hydrates agents, phone numbers, recent call logs, conversations, CRM customers,
    feedback summaries, invoices, cold-email campaigns, business settings, and plan summary
    so every workspace view renders real tenant data immediately.
    """
    init_workspace_suite_tables()
    clean_tid = (tenant_id or "default").strip() or "default"

    agents: list[dict[str, Any]] = []
    try:
        agents = list_workspace_agents(clean_tid)
    except Exception:
        agents = []

    phone_numbers: list[dict[str, Any]] = []
    try:
        with DBConnectionContext() as db:
            db.execute(
                """SELECT * FROM workspace_telnyx_numbers
                   WHERE tenant_id = ?
                   ORDER BY created_at DESC LIMIT 50""",
                (clean_tid,),
            )
            phone_numbers = [dict(r) for r in db.fetchall()]
    except Exception:
        phone_numbers = []

    call_logs: list[dict[str, Any]] = []
    try:
        from backend.call_report_store import list_workspace_call_reports

        call_logs = list_workspace_call_reports(clean_tid, limit=50)
    except Exception:
        call_logs = []

    conversations: list[dict[str, Any]] = []
    try:
        with DBConnectionContext() as db:
            db.execute(
                """SELECT * FROM workspace_inbox_threads
                   WHERE tenant_id = ?
                   ORDER BY updated_at DESC LIMIT 50""",
                (clean_tid,),
            )
            conversations = [dict(r) for r in db.fetchall()]
    except Exception:
        conversations = []

    customers: list[dict[str, Any]] = []
    try:
        with DBConnectionContext() as db:
            db.execute(
                """SELECT * FROM workspace_crm_customers
                   WHERE tenant_id = ?
                   ORDER BY updated_at DESC LIMIT 50""",
                (clean_tid,),
            )
            customers = [dict(r) for r in db.fetchall()]
    except Exception:
        customers = []

    platform_founder: dict[str, Any] | None = None
    try:
        platform_founder = ensure_default_founder_membership(clean_tid)
    except Exception:
        platform_founder = None

    team_members: list[dict[str, Any]] = []
    try:
        with DBConnectionContext() as db:
            db.execute(
                """SELECT * FROM workspace_team_members
                   WHERE tenant_id = ?
                   ORDER BY created_at DESC LIMIT 100""",
                (clean_tid,),
            )
            raw_team = [dict(r) for r in db.fetchall()]
            team_members = filter_countable_members(raw_team)
    except Exception:
        team_members = []

    invoices: list[dict[str, Any]] = []
    try:
        from backend.billing_ach_invoices import list_tenant_invoices

        invoices = list_tenant_invoices(clean_tid, limit=30)
    except Exception:
        invoices = []

    feedback: list[dict[str, Any]] = []
    try:
        fb_summary = get_feedback_summary(clean_tid)
        feedback = list(fb_summary.get("records") or [])[:50]
    except Exception:
        feedback = []

    email_campaigns: list[dict[str, Any]] = []
    try:
        email_campaigns = list_cold_email_campaigns(clean_tid)[:25]
    except Exception:
        email_campaigns = []

    business_settings = get_business_settings(clean_tid)

    plan_summary: dict[str, Any] = {}
    try:
        plan_summary = get_billing_and_unit_economics(clean_tid)
    except Exception:
        plan_summary = {}

    return {
        "status": "success",
        "tenant_id": clean_tid,
        "generated_at": _utc_now_iso(),
        "agents": agents,
        "phone_numbers": phone_numbers,
        "call_logs": call_logs,
        "conversations": conversations,
        "customers": customers,
        "feedback": feedback,
        "team_members": team_members,
        "team_member_count": len(team_members),
        "platform_founder": platform_founder,
        "invoices": invoices,
        "email_campaigns": email_campaigns,
        "business_settings": business_settings,
        "plan_summary": plan_summary,
    }
