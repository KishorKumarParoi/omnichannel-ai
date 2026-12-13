"""Platform operations backing Master Prompt Tasks 21-100:
- Tenant website builder (versioned drafts, publish to subdomain, rollback)
- Custom domain onboarding, DNS records, and anti-hijack ownership verification
- Agent config versioning/rollback and staff conversation takeover state
- Billing entitlements, Vapi prepaid usage ledger, cost separation, and Langfuse span correlation
- Staff RBAC invites, access revocation audit history, rollout flags, and evidence register
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from fastapi import HTTPException

from backend.database import DBConnectionContext, init_db

_SUBDOMAIN_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$")
_DOMAIN_RE = re.compile(r"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$")
_ALLOWED_ROLES = {"owner", "admin", "manager", "staff", "viewer"}
_ALLOWED_PLANS = {"free", "standard", "advanced", "premium"}
VAPI_COMMISSION_RATE = 0.20
REFERENCE_TRIAL_DURATION_SECONDS = 600  # 10 minutes free Premium tier trial

DEFAULT_APPROVED_REFERENCE_CODES: set[str] = {
    "OMNI-PREMIUM10",
    "OMNI-VIP10",
    "PREMIUM10",
    "FOUNDER10",
    "VIP10",
}

TIER_MAX_ORGANIZATIONS: dict[str, int] = {
    "free": 3,
    "standard": 3,
    "advanced": 10,
    "premium": 30,
}

PLAN_CATALOG: dict[str, dict[str, Any]] = {
    "free": {
        "name": "Free Tier",
        "monthly_cents": 0,
        "annual_monthly_cents": 0,
        "annual_savings_monthly_cents": 0,
        "included_minutes": 15,
        "overage_rate_cents_per_min": 40,
        "phone_numbers": 0,
        "concurrent_calls": 1,
        "api_limit": 500,
        "max_organizations": 3,
        "tagline": "Starter evaluation workspace",
        "facilities": [
            "15 min by phone/month (sandbox)",
            "Up to 3 organizations",
            "500 monthly API requests",
            "Customer directory (CRM) & web concierge preview",
        ],
    },
    "standard": {
        "name": "Standard",
        "monthly_cents": 2900,
        "annual_monthly_cents": 2400,
        "annual_savings_monthly_cents": 500,
        "included_minutes": 75,
        "overage_rate_cents_per_min": 40,
        "phone_numbers": 1,
        "concurrent_calls": 2,
        "api_limit": 25000,
        "max_organizations": 3,
        "tagline": "For solo practitioners",
        "facilities": [
            "75 min by phone/month",
            "1 phone number",
            "Up to 2 calls at once",
            "Up to 3 organizations",
            "Zapier, Webhook, and MCP integrations",
        ],
    },
    "advanced": {
        "name": "Advanced",
        "monthly_cents": 7900,
        "annual_monthly_cents": 6600,
        "annual_savings_monthly_cents": 1300,
        "included_minutes": 275,
        "overage_rate_cents_per_min": 32,
        "phone_numbers": 3,
        "concurrent_calls": 3,
        "api_limit": 100000,
        "max_organizations": 10,
        "tagline": "For growing businesses",
        "facilities": [
            "275 min by phone/month",
            "3 phone numbers",
            "Up to 3 calls at once",
            "Up to 10 organizations & locations",
            "Zapier, Webhook, and MCP integrations",
            "Priority support",
        ],
    },
    "premium": {
        "name": "Premium",
        "monthly_cents": 19900,
        "annual_monthly_cents": 16600,
        "annual_savings_monthly_cents": 3300,
        "included_minutes": 1000,
        "overage_rate_cents_per_min": 22,
        "phone_numbers": 5,
        "concurrent_calls": 10,
        "api_limit": 250000,
        "max_organizations": 30,
        "tagline": "For busy offices",
        "facilities": [
            "1,000 min by phone/month",
            "5 phone numbers",
            "Up to 10 calls at once",
            "Up to 30 organizations & locations",
            "Zapier, Webhook, and MCP integrations",
            "Priority support",
        ],
    },
}


def calculate_minute_overage_cents(plan_tier: str, used_minutes: float) -> dict[str, Any]:
    """Calculate billable phone overage minutes and cents for the minute-based model."""
    plan = PLAN_CATALOG.get((plan_tier or "free").strip().lower(), PLAN_CATALOG["free"])
    included = int(plan.get("included_minutes", 15))
    rate_cents = int(plan.get("overage_rate_cents_per_min", 40))
    overage_mins = max(0.0, round(float(used_minutes or 0.0) - included, 2))
    overage_cents = int(round(overage_mins * rate_cents))
    return {
        "plan_tier": (plan_tier or "free").strip().lower(),
        "included_minutes": included,
        "used_minutes": round(float(used_minutes or 0.0), 2),
        "overage_minutes": overage_mins,
        "overage_rate_cents_per_min": rate_cents,
        "overage_charge_cents": overage_cents,
    }

PLAN_FEATURE_MATRIX: dict[str, dict[str, bool]] = {
    "free": {
        "crm": True,
        "post_scheduling": True,
        "team_invites": False,
        "jira": False,
        "photoshop_helper": False,
        "video_editor": False,
        "ai_exec_assistant": False,
    },
    "standard": {
        "crm": True,
        "post_scheduling": True,
        "team_invites": False,
        "jira": False,
        "photoshop_helper": False,
        "video_editor": False,
        "ai_exec_assistant": False,
    },
    "premium": {
        "crm": True,
        "post_scheduling": True,
        "team_invites": True,
        "jira": True,
        "photoshop_helper": True,
        "video_editor": True,
        "ai_exec_assistant": True,
    },
    "advanced": {
        "crm": True,
        "post_scheduling": True,
        "team_invites": True,
        "jira": True,
        "photoshop_helper": True,
        "video_editor": True,
        "ai_exec_assistant": True,
    },
}


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def init_platform_ops_tables() -> None:
    """Create platform operations tables idempotently in SQLite/PostgreSQL."""
    init_db()
    with DBConnectionContext() as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS tenant_site_revisions (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                subdomain TEXT NOT NULL,
                version INTEGER NOT NULL,
                status TEXT NOT NULL,
                sections_json TEXT NOT NULL,
                created_by TEXT,
                created_at TEXT NOT NULL,
                published_at TEXT
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS tenant_custom_domains (
                domain TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                verification_token TEXT NOT NULL,
                status TEXT NOT NULL,
                registrar_renewal_usd REAL NOT NULL DEFAULT 14.99,
                owner_approved INTEGER NOT NULL DEFAULT 0,
                verified_at TEXT,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS agent_config_versions (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                agent_name TEXT NOT NULL,
                version INTEGER NOT NULL,
                status TEXT NOT NULL,
                config_json TEXT NOT NULL,
                created_by TEXT,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS conversation_takeover_states (
                thread_id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                taken_over_by TEXT,
                ai_paused INTEGER NOT NULL DEFAULT 0,
                reason TEXT,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS tenant_entitlements (
                tenant_id TEXT PRIMARY KEY,
                plan_tier TEXT NOT NULL,
                vapi_prepaid_cents INTEGER NOT NULL DEFAULT 0,
                trial_plan_tier TEXT NOT NULL DEFAULT '',
                trial_expires_at TEXT NOT NULL DEFAULT '',
                reference_code TEXT NOT NULL DEFAULT '',
                requested_tier TEXT NOT NULL DEFAULT '',
                payment_completed_at TEXT NOT NULL DEFAULT '',
                last_payment_method_id TEXT NOT NULL DEFAULT '',
                last_promo_code TEXT NOT NULL DEFAULT '',
                last_discount_cents INTEGER NOT NULL DEFAULT 0,
                updated_by TEXT,
                updated_at TEXT NOT NULL
            )"""
        )
        ent_extra_cols = (
            ("trial_plan_tier", "TEXT NOT NULL DEFAULT ''"),
            ("trial_expires_at", "TEXT NOT NULL DEFAULT ''"),
            ("reference_code", "TEXT NOT NULL DEFAULT ''"),
            ("requested_tier", "TEXT NOT NULL DEFAULT ''"),
            ("payment_completed_at", "TEXT NOT NULL DEFAULT ''"),
            ("last_payment_method_id", "TEXT NOT NULL DEFAULT ''"),
            ("last_promo_code", "TEXT NOT NULL DEFAULT ''"),
            ("last_discount_cents", "INTEGER NOT NULL DEFAULT 0"),
        )
        if getattr(db, "is_pg", False):
            for col_name, col_def in ent_extra_cols:
                db.execute(f"ALTER TABLE tenant_entitlements ADD COLUMN IF NOT EXISTS {col_name} {col_def}")
        else:
            db.execute("PRAGMA table_info(tenant_entitlements)")
            existing_cols = {
                str(r.get("name") or "").strip().lower()
                for r in (db.fetchall() or [])
                if isinstance(r, dict)
            }
            for col_name, col_def in ent_extra_cols:
                if col_name.lower() not in existing_cols:
                    db.execute(f"ALTER TABLE tenant_entitlements ADD COLUMN {col_name} {col_def}")
        db.execute(
            """CREATE TABLE IF NOT EXISTS approved_reference_codes (
                code TEXT PRIMARY KEY,
                trial_tier TEXT NOT NULL DEFAULT 'premium',
                duration_seconds INTEGER NOT NULL DEFAULT 600,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS platform_cost_ledger (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                category TEXT NOT NULL,
                cost_basis TEXT NOT NULL,
                amount_cents INTEGER NOT NULL,
                bookings_count INTEGER NOT NULL DEFAULT 0,
                calls_count INTEGER NOT NULL DEFAULT 0,
                trace_id TEXT NOT NULL,
                note TEXT,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS tenant_staff_memberships (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                email_hash TEXT NOT NULL,
                role TEXT NOT NULL,
                status TEXT NOT NULL,
                invited_by TEXT,
                revoked_by TEXT,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS platform_audit_events (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                actor TEXT NOT NULL,
                action TEXT NOT NULL,
                target TEXT NOT NULL,
                metadata_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS tenant_rollout_flags (
                tenant_id TEXT NOT NULL,
                flag_key TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 0,
                updated_by TEXT,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (tenant_id, flag_key)
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS platform_checkout_sessions (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL,
                mode TEXT NOT NULL,
                checkout_type TEXT NOT NULL,
                plan_tier TEXT NOT NULL DEFAULT '',
                amount_cents INTEGER NOT NULL,
                currency TEXT NOT NULL DEFAULT 'usd',
                status TEXT NOT NULL,
                checkout_url TEXT NOT NULL,
                stripe_session_id TEXT NOT NULL DEFAULT '',
                metadata_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS platform_payment_setups (
                tenant_id TEXT PRIMARY KEY,
                payment_provider TEXT NOT NULL DEFAULT 'stripe',
                payment_link_url TEXT NOT NULL DEFAULT '',
                clickhouse_enabled INTEGER NOT NULL DEFAULT 0,
                clickhouse_dsn_masked TEXT NOT NULL DEFAULT '',
                webhook_secret_configured INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            )"""
        )


def _record_audit(db: Any, tenant_id: str, actor: str, action: str, target: str, metadata: dict[str, Any]) -> None:
    db.execute(
        """INSERT INTO platform_audit_events (id, tenant_id, actor, action, target, metadata_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (
            f"aud_{uuid.uuid4().hex[:16]}",
            tenant_id,
            actor,
            action,
            target,
            json.dumps(metadata, sort_keys=True),
            _utc_now_iso(),
        ),
    )


def build_langfuse_correlation_id(tenant_id: str, operation: str, entity_id: str) -> str:
    """Create a deterministic, PII-free correlation span ID for Langfuse / OpenTelemetry."""
    salt = os.getenv("OMNI_TRACE_SALT", "omnivoice-correlation-v1").encode("utf-8")
    digest = hmac.new(salt, f"{tenant_id}:{operation}:{entity_id}".encode("utf-8"), hashlib.sha256).hexdigest()
    return f"omni-{digest[:24]}"


# --- 1. Tenant Website Builder (Tasks 21-30) ---


def save_site_draft(
    tenant_id: str,
    subdomain: str,
    sections: dict[str, Any],
    actor: str,
) -> dict[str, Any]:
    clean_sub = subdomain.strip().lower()
    if not _SUBDOMAIN_RE.match(clean_sub):
        raise HTTPException(400, "Invalid tenant subdomain")
    init_platform_ops_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT DISTINCT tenant_id FROM tenant_site_revisions WHERE subdomain = ?",
            (clean_sub,),
        )
        owners = [row["tenant_id"] for row in db.fetchall()]
        if owners and tenant_id not in owners:
            raise HTTPException(409, "Subdomain is already reserved by another tenant")
        db.execute(
            "SELECT COALESCE(MAX(version), 0) AS max_ver FROM tenant_site_revisions WHERE tenant_id = ?",
            (tenant_id,),
        )
        next_ver = int(db.fetchone()["max_ver"]) + 1
        rev_id = f"site_{uuid.uuid4().hex[:12]}"
        db.execute(
            """INSERT INTO tenant_site_revisions
               (id, tenant_id, subdomain, version, status, sections_json, created_by, created_at, published_at)
               VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, NULL)""",
            (rev_id, tenant_id, clean_sub, next_ver, json.dumps(sections), actor, now),
        )
        _record_audit(db, tenant_id, actor, "site.draft_saved", rev_id, {"version": next_ver, "subdomain": clean_sub})
    return {
        "id": rev_id,
        "tenant_id": tenant_id,
        "subdomain": clean_sub,
        "version": next_ver,
        "status": "draft",
        "sections": sections,
        "created_at": now,
    }


def publish_site_revision(tenant_id: str, revision_id: str, actor: str) -> dict[str, Any]:
    init_platform_ops_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM tenant_site_revisions WHERE id = ? AND tenant_id = ?",
            (revision_id, tenant_id),
        )
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "Site revision not found for tenant")
        db.execute(
            "UPDATE tenant_site_revisions SET status = 'archived' WHERE tenant_id = ? AND status = 'published'",
            (tenant_id,),
        )
        db.execute(
            "UPDATE tenant_site_revisions SET status = 'published', published_at = ? WHERE id = ? AND tenant_id = ?",
            (now, revision_id, tenant_id),
        )
        _record_audit(
            db,
            tenant_id,
            actor,
            "site.published",
            revision_id,
            {"version": row["version"], "subdomain": row["subdomain"]},
        )
        return {
            "id": revision_id,
            "tenant_id": tenant_id,
            "subdomain": row["subdomain"],
            "version": row["version"],
            "status": "published",
            "published_url": f"https://{row['subdomain']}.omnivoice.chat",
            "published_at": now,
        }


def rollback_site_revision(tenant_id: str, target_version: int, actor: str) -> dict[str, Any]:
    init_platform_ops_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM tenant_site_revisions WHERE tenant_id = ? AND version = ?",
            (tenant_id, target_version),
        )
        target = db.fetchone()
        if not target:
            raise HTTPException(404, "Target revision version not found")
        # Keep existing drafts intact; only unpublish current published revision.
        db.execute(
            "UPDATE tenant_site_revisions SET status = 'archived' WHERE tenant_id = ? AND status = 'published'",
            (tenant_id,),
        )
        db.execute(
            "UPDATE tenant_site_revisions SET status = 'published', published_at = ? WHERE id = ?",
            (now, target["id"]),
        )
        _record_audit(db, tenant_id, actor, "site.rolled_back", target["id"], {"version": target_version})
        return {
            "id": target["id"],
            "tenant_id": tenant_id,
            "subdomain": target["subdomain"],
            "version": target["version"],
            "status": "published",
            "published_at": now,
        }


def list_site_revisions(tenant_id: str) -> list[dict[str, Any]]:
    init_platform_ops_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM tenant_site_revisions WHERE tenant_id = ? ORDER BY version DESC",
            (tenant_id,),
        )
        rows = db.fetchall()
    return [
        {
            "id": r["id"],
            "tenant_id": r["tenant_id"],
            "subdomain": r["subdomain"],
            "version": r["version"],
            "status": r["status"],
            "sections": json.loads(r["sections_json"]),
            "created_at": r["created_at"],
            "published_at": r["published_at"],
        }
        for r in rows
    ]


# --- 2. Custom Domains & DNS Verification (Tasks 31-40) ---


def register_custom_domain(
    tenant_id: str,
    domain: str,
    actor: str,
    registrar_renewal_usd: float = 14.99,
    owner_approved: bool = False,
) -> dict[str, Any]:
    clean = domain.strip().lower().rstrip(".")
    if not _DOMAIN_RE.match(clean):
        raise HTTPException(400, "Invalid domain name")
    init_platform_ops_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM tenant_custom_domains WHERE domain = ?", (clean,))
        existing = db.fetchone()
        if existing and existing["tenant_id"] != tenant_id:
            raise HTTPException(409, "Domain is already claimed by another tenant")
        token = existing["verification_token"] if existing else f"omni-verify-{secrets.token_hex(12)}"
        if existing:
            db.execute(
                """UPDATE tenant_custom_domains
                   SET registrar_renewal_usd = ?, owner_approved = ?
                   WHERE domain = ? AND tenant_id = ?""",
                (registrar_renewal_usd, 1 if owner_approved else 0, clean, tenant_id),
            )
            status = existing["status"]
        else:
            status = "pending_verification"
            db.execute(
                """INSERT INTO tenant_custom_domains
                   (domain, tenant_id, verification_token, status, registrar_renewal_usd, owner_approved, verified_at, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, NULL, ?)""",
                (clean, tenant_id, token, status, registrar_renewal_usd, 1 if owner_approved else 0, now),
            )
        _record_audit(db, tenant_id, actor, "domain.registered", clean, {"owner_approved": owner_approved})
    return {
        "domain": clean,
        "tenant_id": tenant_id,
        "status": status,
        "registrar_renewal_usd": registrar_renewal_usd,
        "owner_approved": owner_approved,
        "required_dns_records": [
            {"type": "A", "host": "@", "value": "76.76.21.21"},
            {"type": "CNAME", "host": "www", "value": "cname.omnivoice.chat"},
            {"type": "TXT", "host": "_omnivoice", "value": token},
        ],
    }


def verify_custom_domain(tenant_id: str, domain: str, presented_txt_token: str, actor: str) -> dict[str, Any]:
    clean = domain.strip().lower().rstrip(".")
    init_platform_ops_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM tenant_custom_domains WHERE domain = ?", (clean,))
        row = db.fetchone()
        if not row or row["tenant_id"] != tenant_id:
            raise HTTPException(404, "Domain claim not found for tenant")
        if not hmac.compare_digest(row["verification_token"].encode("utf-8"), presented_txt_token.strip().encode("utf-8")):
            raise HTTPException(403, "DNS ownership TXT token mismatch")
        db.execute(
            "UPDATE tenant_custom_domains SET status = 'verified_active', verified_at = ? WHERE domain = ?",
            (now, clean),
        )
        _record_audit(db, tenant_id, actor, "domain.verified", clean, {"tls": "managed_auto_renew"})
    return {"domain": clean, "tenant_id": tenant_id, "status": "verified_active", "verified_at": now}


# --- 3. Agent Config Versioning & Staff Takeover (Tasks 51-60) ---


def save_agent_config_version(
    tenant_id: str,
    agent_name: str,
    config: dict[str, Any],
    actor: str,
) -> dict[str, Any]:
    init_platform_ops_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT COALESCE(MAX(version), 0) AS max_ver FROM agent_config_versions WHERE tenant_id = ? AND agent_name = ?",
            (tenant_id, agent_name),
        )
        next_ver = int(db.fetchone()["max_ver"]) + 1
        db.execute(
            "UPDATE agent_config_versions SET status = 'archived' WHERE tenant_id = ? AND agent_name = ? AND status = 'active'",
            (tenant_id, agent_name),
        )
        cfg_id = f"agv_{uuid.uuid4().hex[:12]}"
        db.execute(
            """INSERT INTO agent_config_versions
               (id, tenant_id, agent_name, version, status, config_json, created_by, created_at)
               VALUES (?, ?, ?, ?, 'active', ?, ?, ?)""",
            (cfg_id, tenant_id, agent_name, next_ver, json.dumps(config), actor, now),
        )
        _record_audit(db, tenant_id, actor, "agent_config.published", cfg_id, {"agent_name": agent_name, "version": next_ver})
    return {
        "id": cfg_id,
        "tenant_id": tenant_id,
        "agent_name": agent_name,
        "version": next_ver,
        "status": "active",
        "config": config,
        "created_at": now,
    }


def rollback_agent_config(tenant_id: str, agent_name: str, target_version: int, actor: str) -> dict[str, Any]:
    init_platform_ops_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM agent_config_versions WHERE tenant_id = ? AND agent_name = ? AND version = ?",
            (tenant_id, agent_name, target_version),
        )
        target = db.fetchone()
        if not target:
            raise HTTPException(404, "Agent config version not found")
        db.execute(
            "UPDATE agent_config_versions SET status = 'archived' WHERE tenant_id = ? AND agent_name = ? AND status = 'active'",
            (tenant_id, agent_name),
        )
        db.execute("UPDATE agent_config_versions SET status = 'active' WHERE id = ?", (target["id"],))
        _record_audit(db, tenant_id, actor, "agent_config.rolled_back", target["id"], {"version": target_version})
        return {
            "id": target["id"],
            "tenant_id": tenant_id,
            "agent_name": agent_name,
            "version": target["version"],
            "status": "active",
            "config": json.loads(target["config_json"]),
        }


def set_conversation_takeover(
    tenant_id: str,
    thread_id: str,
    ai_paused: bool,
    actor: str,
    reason: str = "",
) -> dict[str, Any]:
    init_platform_ops_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute("SELECT tenant_id FROM conversation_takeover_states WHERE thread_id = ?", (thread_id,))
        existing = db.fetchone()
        if existing and existing["tenant_id"] != tenant_id:
            raise HTTPException(403, "Cross-tenant conversation takeover denied")
        if existing:
            db.execute(
                """UPDATE conversation_takeover_states
                   SET taken_over_by = ?, ai_paused = ?, reason = ?, updated_at = ?
                   WHERE thread_id = ? AND tenant_id = ?""",
                (actor if ai_paused else None, 1 if ai_paused else 0, reason, now, thread_id, tenant_id),
            )
        else:
            db.execute(
                """INSERT INTO conversation_takeover_states
                   (thread_id, tenant_id, taken_over_by, ai_paused, reason, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (thread_id, tenant_id, actor if ai_paused else None, 1 if ai_paused else 0, reason, now),
            )
        _record_audit(
            db,
            tenant_id,
            actor,
            "conversation.takeover" if ai_paused else "conversation.resume_ai",
            thread_id,
            {"reason": reason},
        )
    return {
        "thread_id": thread_id,
        "tenant_id": tenant_id,
        "ai_paused": ai_paused,
        "taken_over_by": actor if ai_paused else None,
        "updated_at": now,
    }


def check_ai_reply_allowed(tenant_id: str, thread_id: str) -> dict[str, Any]:
    """Recheck ownership and human takeover state right before dispatching an AI reply."""
    init_platform_ops_tables()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM conversation_takeover_states WHERE thread_id = ?", (thread_id,))
        row = db.fetchone()
    if not row:
        return {"allowed": True, "tenant_id": tenant_id, "thread_id": thread_id, "reason": "no_takeover"}
    if row["tenant_id"] != tenant_id:
        return {"allowed": False, "tenant_id": tenant_id, "thread_id": thread_id, "reason": "tenant_mismatch"}
    if row["ai_paused"]:
        return {
            "allowed": False,
            "tenant_id": tenant_id,
            "thread_id": thread_id,
            "reason": "staff_takeover_active",
            "taken_over_by": row["taken_over_by"],
        }
    return {"allowed": True, "tenant_id": tenant_id, "thread_id": thread_id, "reason": "ai_resumed"}


# --- 4. Billing Entitlements, Vapi Prepaid Ledger & Cost Separation (Tasks 81-90) ---


def _parse_utc_iso(raw: str | None) -> datetime | None:
    val = (raw or "").strip()
    if not val:
        return None
    try:
        dt = datetime.fromisoformat(val.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _get_approved_reference_codes() -> set[str]:
    codes = set(DEFAULT_APPROVED_REFERENCE_CODES)
    env_raw = os.getenv("OMNI_APPROVED_REFERENCE_CODES", "").strip()
    if env_raw:
        for item in env_raw.split(","):
            clean = item.strip().upper()
            if clean:
                codes.add(clean)
    try:
        init_platform_ops_tables()
        with DBConnectionContext() as db:
            db.execute("SELECT code FROM approved_reference_codes WHERE is_active = 1")
            for row in db.fetchall() or []:
                c = str(row.get("code") or "").strip().upper()
                if c:
                    codes.add(c)
    except Exception:
        pass
    return codes


def validate_reference_code(reference_code: str) -> dict[str, Any]:
    """Validate whether a signup reference code is approved for the 10-minute Free Premium tier."""
    clean = (reference_code or "").strip().upper()
    if not clean:
        return {
            "valid": False,
            "code": "",
            "trial_tier": "free",
            "trial_minutes": 0,
            "duration_seconds": 0,
            "message": "No reference code entered. Workspace starts on Free Tier.",
        }
    approved_codes = _get_approved_reference_codes()
    if clean in approved_codes:
        return {
            "valid": True,
            "code": clean,
            "trial_tier": "premium",
            "trial_minutes": REFERENCE_TRIAL_DURATION_SECONDS // 60,
            "duration_seconds": REFERENCE_TRIAL_DURATION_SECONDS,
            "message": f"Approved code {clean}: unlocks Premium Tier free for 10 minutes!",
        }
    return {
        "valid": False,
        "code": clean,
        "trial_tier": "free",
        "trial_minutes": 0,
        "duration_seconds": 0,
        "message": f"Reference code '{clean}' is not approved. Workspace will start on Free Tier.",
    }


def _get_tenant_payment_method(tenant_id: str, payment_method_id: str = "") -> dict[str, Any] | None:
    """Look up a connected payment method for tenant_id from workspace_payment_methods."""
    init_db()
    clean_pm_id = (payment_method_id or "").strip()
    try:
        with DBConnectionContext() as db:
            if clean_pm_id:
                db.execute(
                    "SELECT * FROM workspace_payment_methods WHERE tenant_id = ? AND id = ? LIMIT 1",
                    (tenant_id, clean_pm_id),
                )
            else:
                db.execute(
                    "SELECT * FROM workspace_payment_methods WHERE tenant_id = ? ORDER BY is_default DESC, created_at DESC LIMIT 1",
                    (tenant_id,),
                )
            row = db.fetchone()
        if not row:
            return None
        return {
            "id": str(row.get("id") or ""),
            "brand": str(row.get("brand") or "visa"),
            "last4": str(row.get("last4") or "4242"),
            "exp_month": int(row.get("exp_month") or 12),
            "exp_year": int(row.get("exp_year") or 2028),
            "billing_email": str(row.get("billing_email") or ""),
            "cardholder_name": str(row.get("cardholder_name") or ""),
            "is_default": bool(row.get("is_default", 0)),
        }
    except Exception:
        return None


PLATFORM_FOUNDER_EMAIL = "kishor.ruet.cse@gmail.com"
PLATFORM_FOUNDER_ORG_ID = "org_3NDgic1J1wgbalBcsUxzP3MMkgd"


def is_platform_founder_tenant(tenant_id: str, email: str = "") -> bool:
    """Return True if the email or tenant belongs to the Platform Founder (permanent Premium)."""
    clean_email = (email or "").strip().lower()
    if clean_email == PLATFORM_FOUNDER_EMAIL:
        return True
    clean_tid = (tenant_id or "").strip()
    if not clean_tid:
        return False
    if clean_tid == PLATFORM_FOUNDER_ORG_ID:
        return True
    for sql, params in (
        (
            "SELECT 1 FROM user_workspace_memberships WHERE tenant_id = ? AND LOWER(email) = ? AND LOWER(COALESCE(role, 'owner')) IN ('owner', 'admin', 'org:admin') LIMIT 1",
            (clean_tid, PLATFORM_FOUNDER_EMAIL),
        ),
        (
            "SELECT 1 FROM users WHERE tenant_id = ? AND LOWER(email) = ? LIMIT 1",
            (clean_tid, PLATFORM_FOUNDER_EMAIL),
        ),
        (
            'SELECT 1 FROM "User_database" WHERE tenant_id = ? AND LOWER(gmail) = ? LIMIT 1',
            (clean_tid, PLATFORM_FOUNDER_EMAIL),
        ),
    ):
        try:
            with DBConnectionContext() as db:
                if db.execute(sql, params).fetchone():
                    return True
        except Exception:
            continue
    return False


def _resolve_effective_entitlement(tenant_id: str) -> dict[str, Any]:
    """Resolve current plan tier for a tenant, automatically expiring 10-minute trials to Free Tier.

    Platform Founder workspaces (kishor.ruet.cse@gmail.com / org_3NDgic1J1wgbalBcsUxzP3MMkgd)
    are permanently locked to the active Premium tier.
    """
    init_platform_ops_tables()
    is_founder_tenant = is_platform_founder_tenant(tenant_id)
    now_dt = datetime.now(timezone.utc).replace(microsecond=0)
    now_iso = now_dt.isoformat()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM tenant_entitlements WHERE tenant_id = ?", (tenant_id,))
        ent = db.fetchone()
        if not ent:
            if is_founder_tenant:
                return {
                    "tenant_id": tenant_id,
                    "plan_tier": "premium",
                    "vapi_prepaid_cents": 0,
                    "is_trial_active": False,
                    "trial_plan_tier": "",
                    "trial_expires_at": "",
                    "trial_remaining_seconds": 0,
                    "trial_expired": False,
                    "reference_code": "",
                    "requested_tier": "premium",
                    "payment_completed_at": now_iso,
                    "last_payment_method_id": "founder_permanent_premium",
                    "last_promo_code": "",
                    "last_discount_cents": 0,
                    "subscription_status": "Active",
                }
            return {
                "tenant_id": tenant_id,
                "plan_tier": "free",
                "vapi_prepaid_cents": 0,
                "is_trial_active": False,
                "trial_plan_tier": "",
                "trial_expires_at": "",
                "trial_remaining_seconds": 0,
                "trial_expired": False,
                "reference_code": "",
                "requested_tier": "",
                "payment_completed_at": "",
                "last_payment_method_id": "",
                "last_promo_code": "",
                "last_discount_cents": 0,
                "subscription_status": "Free",
            }

        plan_tier = str(ent.get("plan_tier") or "free").strip().lower()
        if plan_tier not in _ALLOWED_PLANS:
            plan_tier = "free"
        trial_tier = str(ent.get("trial_plan_tier") or "").strip().lower()
        trial_expires_at = str(ent.get("trial_expires_at") or "").strip()
        payment_completed_at = str(ent.get("payment_completed_at") or "").strip()
        reference_code = str(ent.get("reference_code") or "").strip().upper()
        requested_tier = str(ent.get("requested_tier") or "").strip().lower()

        is_trial_active = False
        trial_expired = False
        trial_remaining_seconds = 0

        if is_founder_tenant:
            plan_tier = "premium"
            if str(ent.get("plan_tier") or "").strip().lower() != "premium":
                db.execute(
                    """UPDATE tenant_entitlements
                       SET plan_tier = 'premium', requested_tier = 'premium',
                           payment_completed_at = CASE WHEN COALESCE(payment_completed_at, '') = '' THEN ? ELSE payment_completed_at END,
                           updated_by = 'platform_founder_lock', updated_at = ?
                       WHERE tenant_id = ?""",
                    (now_iso, now_iso, tenant_id),
                )
        elif trial_tier and trial_expires_at and not payment_completed_at:
            expires_dt = _parse_utc_iso(trial_expires_at)
            if expires_dt is not None:
                remaining = int((expires_dt - now_dt).total_seconds())
                if remaining > 0:
                    is_trial_active = True
                    trial_remaining_seconds = remaining
                    plan_tier = trial_tier if trial_tier in _ALLOWED_PLANS else "premium"
                else:
                    trial_expired = True
                    trial_remaining_seconds = 0
                    if plan_tier != "free":
                        plan_tier = "free"
                        db.execute(
                            """UPDATE tenant_entitlements
                               SET plan_tier = 'free', updated_by = 'trial_expiry', updated_at = ?
                               WHERE tenant_id = ?""",
                            (now_iso, tenant_id),
                        )

        subscription_status = (
            "Active"
            if is_founder_tenant
            else (
                "Trial"
                if is_trial_active
                else ("Active" if plan_tier in {"standard", "advanced", "premium"} else "Free")
            )
        )
        return {
            "tenant_id": tenant_id,
            "plan_tier": plan_tier,
            "vapi_prepaid_cents": int(ent.get("vapi_prepaid_cents") or 0),
            "is_trial_active": is_trial_active,
            "trial_plan_tier": trial_tier,
            "trial_expires_at": trial_expires_at,
            "trial_remaining_seconds": trial_remaining_seconds,
            "trial_expired": trial_expired,
            "reference_code": reference_code,
            "requested_tier": requested_tier,
            "payment_completed_at": payment_completed_at,
            "last_payment_method_id": str(ent.get("last_payment_method_id") or ""),
            "last_promo_code": str(ent.get("last_promo_code") or ""),
            "last_discount_cents": int(ent.get("last_discount_cents") or 0),
            "subscription_status": subscription_status,
        }


def apply_reference_code_trial(
    tenant_id: str,
    reference_code: str = "",
    *,
    actor: str = "signup",
    duration_seconds: int = REFERENCE_TRIAL_DURATION_SECONDS,
) -> dict[str, Any]:
    """Initialize tenant plan on signup: 10-min Free Premium if reference_code is approved, else Free Tier."""
    init_platform_ops_tables()
    clean_code = (reference_code or "").strip().upper()
    validation = validate_reference_code(clean_code)
    now_dt = datetime.now(timezone.utc).replace(microsecond=0)
    now_iso = now_dt.isoformat()

    with DBConnectionContext() as db:
        db.execute("SELECT * FROM tenant_entitlements WHERE tenant_id = ?", (tenant_id,))
        existing = db.fetchone()

        # Never downgrade an already paid tenant
        if existing and str(existing.get("payment_completed_at") or "").strip():
            resolved = _resolve_effective_entitlement(tenant_id)
            return {
                "approved": bool(validation["valid"]),
                "already_paid": True,
                "message": "Paid subscription already active.",
                **resolved,
            }

        if validation["valid"]:
            # If trial already granted once, do not extend/reset the 10-minute window
            if existing and str(existing.get("trial_expires_at") or "").strip():
                resolved = _resolve_effective_entitlement(tenant_id)
                return {
                    "approved": True,
                    "already_redeemed": True,
                    "message": (
                        f"Premium 10-minute trial active ({resolved['trial_remaining_seconds']}s remaining)."
                        if resolved["is_trial_active"]
                        else "Your 10-minute Premium free trial has ended. Active Plan is now Free Tier."
                    ),
                    **resolved,
                }

            expires_iso = (now_dt + timedelta(seconds=max(1, int(duration_seconds)))).isoformat()
            if existing:
                db.execute(
                    """UPDATE tenant_entitlements
                       SET plan_tier = 'premium', trial_plan_tier = 'premium',
                           trial_expires_at = ?, reference_code = ?,
                           updated_by = ?, updated_at = ?
                       WHERE tenant_id = ?""",
                    (expires_iso, clean_code, actor, now_iso, tenant_id),
                )
            else:
                db.execute(
                    """INSERT INTO tenant_entitlements (
                           tenant_id, plan_tier, vapi_prepaid_cents,
                           trial_plan_tier, trial_expires_at, reference_code,
                           requested_tier, payment_completed_at, last_payment_method_id,
                           last_promo_code, last_discount_cents, updated_by, updated_at
                       ) VALUES (?, 'premium', 0, 'premium', ?, ?, '', '', '', '', 0, ?, ?)""",
                    (tenant_id, expires_iso, clean_code, actor, now_iso),
                )
            _record_audit(
                db,
                tenant_id,
                actor,
                "billing.reference_trial_started",
                tenant_id,
                {"reference_code": clean_code, "trial_plan_tier": "premium", "trial_expires_at": expires_iso},
            )
        else:
            if not existing:
                db.execute(
                    """INSERT INTO tenant_entitlements (
                           tenant_id, plan_tier, vapi_prepaid_cents,
                           trial_plan_tier, trial_expires_at, reference_code,
                           requested_tier, payment_completed_at, last_payment_method_id,
                           last_promo_code, last_discount_cents, updated_by, updated_at
                       ) VALUES (?, 'free', 0, '', '', ?, '', '', '', '', 0, ?, ?)""",
                    (tenant_id, clean_code, actor, now_iso),
                )
            elif clean_code and not str(existing.get("reference_code") or "").strip():
                db.execute(
                    "UPDATE tenant_entitlements SET reference_code = ?, updated_at = ? WHERE tenant_id = ?",
                    (clean_code, now_iso, tenant_id),
                )

    resolved = _resolve_effective_entitlement(tenant_id)
    return {
        "approved": bool(validation["valid"]),
        "message": validation["message"],
        **resolved,
    }


def get_tier_max_organizations(plan_tier: str) -> int:
    clean = (plan_tier or "free").strip().lower()
    return int(TIER_MAX_ORGANIZATIONS.get(clean, 3))


def sync_clerk_user_org_limit(clerk_user_id: str, plan_tier: str) -> bool:
    """Sync per-tier organization creation limit (1/3/10/30) onto the Clerk user object."""
    clean_uid = (clerk_user_id or "").strip()
    if not clean_uid or not clean_uid.startswith("user_"):
        return False
    secret = os.getenv("CLERK_SECRET_KEY", "").strip()
    if not secret or os.getenv("OFFLINE_AI_ONLY") == "1" or os.getenv("PYTEST_CURRENT_TEST"):
        return False
    max_orgs = get_tier_max_organizations(plan_tier)
    try:
        resp = httpx.patch(
            f"https://api.clerk.com/v1/users/{clean_uid}",
            headers={"Authorization": f"Bearer {secret}", "Content-Type": "application/json"},
            json={
                "create_organization_enabled": True,
                "create_organizations_limit": max_orgs,
            },
            timeout=6.0,
        )
        return resp.status_code in (200, 201)
    except Exception:
        return False


def get_organization_quota(
    tenant_id: str,
    *,
    user_id: str = "",
    email: str = "",
    current_org_count: int | None = None,
) -> dict[str, Any]:
    """Return tier-enforced organization count quota (Free=1, Standard=3, Advanced=10, Premium=30)."""
    resolved = _resolve_effective_entitlement(tenant_id)
    plan_tier = "premium" if is_platform_founder_tenant(tenant_id, email=email) else resolved["plan_tier"]
    max_orgs = get_tier_max_organizations(plan_tier)

    db_org_count = 0
    clean_uid = (user_id or "").strip()
    clean_email = (email or "").strip().lower()
    if clean_uid or clean_email:
        try:
            with DBConnectionContext() as db:
                rows = db.execute(
                    """
                    SELECT DISTINCT tenant_id, role FROM user_workspace_memberships
                    WHERE (? != '' AND user_id = ?) OR (? != '' AND LOWER(email) = ?)
                    """,
                    (clean_uid, clean_uid, clean_email, clean_email),
                ).fetchall() or []
                # Default Platform FOUNDER memberships on customer workspaces are excluded from org quota counts.
                owned_orgs = {
                    str(dict(r).get("tenant_id") or "").strip()
                    for r in rows
                    if str(dict(r).get("role") or "").strip().lower() in {"owner", "org:admin", "admin"}
                    and str(dict(r).get("tenant_id") or "").strip()
                }
                # Count distinct Clerk org IDs if present, else distinct tenant workspaces
                clerk_orgs = {t for t in owned_orgs if t.startswith("org_")}
                db_org_count = len(clerk_orgs) if clerk_orgs else len(owned_orgs)
        except Exception:
            db_org_count = 0

    observed = int(current_org_count) if current_org_count is not None and current_org_count >= 0 else db_org_count
    effective_current = max(observed, db_org_count)
    remaining = max(0, max_orgs - effective_current)
    next_tier_map = {
        "free": ("standard", 3),
        "standard": ("advanced", 10),
        "advanced": ("premium", 30),
        "premium": ("", 30),
    }
    next_tier, next_max = next_tier_map.get(plan_tier, ("standard", 3))
    return {
        "tenant_id": tenant_id,
        "plan_tier": plan_tier,
        "is_trial_active": resolved["is_trial_active"],
        "max_organizations": max_orgs,
        "current_organizations": effective_current,
        "remaining_organizations": remaining,
        "can_create_organization": effective_current < max_orgs,
        "next_tier": next_tier,
        "next_tier_max_organizations": next_max,
        "tier_limits": dict(TIER_MAX_ORGANIZATIONS),
    }


def update_tenant_entitlement(
    tenant_id: str,
    plan_tier: str,
    prepaid_topup_cents: int,
    actor: str,
    *,
    mark_paid: bool = False,
    requested_tier: str = "",
    payment_method_id: str = "",
    promo_code: str = "",
    discount_cents: int = 0,
) -> dict[str, Any]:
    clean_plan = plan_tier.strip().lower()
    if clean_plan not in _ALLOWED_PLANS:
        raise HTTPException(400, "Plan tier must be 'free', 'standard', 'advanced', or 'premium'")
    if prepaid_topup_cents < 0:
        raise HTTPException(400, "Prepaid top-up cannot be negative")
    init_platform_ops_tables()
    now = _utc_now_iso()
    effective_requested = (requested_tier or (clean_plan if mark_paid else "")).strip().lower()
    paid_ts = now if (mark_paid or clean_plan in {"standard", "advanced", "premium"}) else ""
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM tenant_entitlements WHERE tenant_id = ?", (tenant_id,))
        existing = db.fetchone()
        new_balance = (int(existing["vapi_prepaid_cents"]) if existing else 0) + prepaid_topup_cents
        if existing:
            prev_paid_ts = str(existing.get("payment_completed_at") or "")
            final_paid_ts = paid_ts or prev_paid_ts if clean_plan != "free" else ""
            final_requested = effective_requested or str(existing.get("requested_tier") or "")
            final_pm = payment_method_id.strip() or str(existing.get("last_payment_method_id") or "")
            final_promo = promo_code.strip().upper() or str(existing.get("last_promo_code") or "")
            final_discount = int(discount_cents) if discount_cents else int(existing.get("last_discount_cents") or 0)
            db.execute(
                """UPDATE tenant_entitlements
                   SET plan_tier = ?, vapi_prepaid_cents = ?,
                       requested_tier = ?, payment_completed_at = ?,
                       last_payment_method_id = ?, last_promo_code = ?,
                       last_discount_cents = ?, updated_by = ?, updated_at = ?
                   WHERE tenant_id = ?""",
                (
                    clean_plan,
                    new_balance,
                    final_requested,
                    final_paid_ts,
                    final_pm,
                    final_promo,
                    final_discount,
                    actor,
                    now,
                    tenant_id,
                ),
            )
        else:
            db.execute(
                """INSERT INTO tenant_entitlements (
                       tenant_id, plan_tier, vapi_prepaid_cents,
                       trial_plan_tier, trial_expires_at, reference_code,
                       requested_tier, payment_completed_at, last_payment_method_id,
                       last_promo_code, last_discount_cents, updated_by, updated_at
                   ) VALUES (?, ?, ?, '', '', '', ?, ?, ?, ?, ?, ?, ?)""",
                (
                    tenant_id,
                    clean_plan,
                    new_balance,
                    effective_requested,
                    paid_ts,
                    payment_method_id.strip(),
                    promo_code.strip().upper(),
                    int(discount_cents or 0),
                    actor,
                    now,
                ),
            )
        _record_audit(
            db,
            tenant_id,
            actor,
            "billing.entitlement_updated",
            tenant_id,
            {
                "plan_tier": clean_plan,
                "requested_tier": effective_requested,
                "prepaid_topup_cents": prepaid_topup_cents,
                "mark_paid": mark_paid,
            },
        )
        # Sync updated org creation limit to Clerk user(s) owning this tenant
        try:
            db.execute(
                'SELECT DISTINCT clerk_user_id FROM "User_database" WHERE tenant_id = ? AND clerk_user_id != \'\'',
                (tenant_id,),
            )
            for crow in db.fetchall() or []:
                cid = str(dict(crow).get("clerk_user_id") or "").strip()
                if cid:
                    sync_clerk_user_org_limit(cid, clean_plan)
        except Exception:
            pass
    return {
        "tenant_id": tenant_id,
        "plan_tier": clean_plan,
        "max_organizations": get_tier_max_organizations(clean_plan),
        "requested_tier": effective_requested or clean_plan,
        "payment_completed_at": paid_ts,
        "vapi_prepaid_cents": new_balance,
        "updated_at": now,
    }


def record_ledger_entry(
    tenant_id: str,
    category: str,
    cost_basis: str,
    amount_cents: int,
    actor: str,
    bookings_count: int = 0,
    calls_count: int = 0,
    note: str = "",
) -> dict[str, Any]:
    valid_categories = {"salon_gmv", "omnivoice_subscription", "vapi_prepaid_usage", "provider_cost"}
    valid_basis = {"measured", "estimated", "invoiced", "unknown"}
    if category not in valid_categories:
        raise HTTPException(400, f"Invalid category; expected one of {sorted(valid_categories)}")
    if cost_basis not in valid_basis:
        raise HTTPException(400, f"Invalid cost_basis; expected one of {sorted(valid_basis)}")
    init_platform_ops_tables()
    entry_id = f"led_{uuid.uuid4().hex[:12]}"
    trace_id = build_langfuse_correlation_id(tenant_id, category, entry_id)
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO platform_cost_ledger
               (id, tenant_id, category, cost_basis, amount_cents, bookings_count, calls_count, trace_id, note, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (entry_id, tenant_id, category, cost_basis, amount_cents, bookings_count, calls_count, trace_id, note, now),
        )
        if category == "vapi_prepaid_usage" and amount_cents > 0:
            floor_fn = "GREATEST" if getattr(db, "is_pg", False) else "MAX"
            db.execute(
                f"""UPDATE tenant_entitlements
                   SET vapi_prepaid_cents = {floor_fn}(0, vapi_prepaid_cents - ?), updated_at = ?
                   WHERE tenant_id = ?""",
                (amount_cents, now, tenant_id),
            )
    return {
        "id": entry_id,
        "tenant_id": tenant_id,
        "category": category,
        "cost_basis": cost_basis,
        "amount_cents": amount_cents,
        "trace_id": trace_id,
        "created_at": now,
    }


def get_billing_and_unit_economics(tenant_id: str) -> dict[str, Any]:
    init_platform_ops_tables()
    resolved = _resolve_effective_entitlement(tenant_id)
    pm = _get_tenant_payment_method(tenant_id)
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM platform_cost_ledger WHERE tenant_id = ? ORDER BY created_at DESC", (tenant_id,))
        rows = db.fetchall()

    totals = {"salon_gmv_cents": 0, "omnivoice_revenue_cents": 0, "vapi_usage_cents": 0, "provider_cost_cents": 0}
    by_basis = {"measured": 0, "estimated": 0, "invoiced": 0, "unknown": 0}
    bookings, calls = 0, 0
    for r in rows:
        amt = int(r["amount_cents"])
        bookings += int(r["bookings_count"])
        calls += int(r["calls_count"])
        if r["category"] == "salon_gmv":
            totals["salon_gmv_cents"] += amt
        elif r["category"] == "omnivoice_subscription":
            totals["omnivoice_revenue_cents"] += amt
        elif r["category"] == "vapi_prepaid_usage":
            totals["vapi_usage_cents"] += amt
        elif r["category"] == "provider_cost":
            totals["provider_cost_cents"] += amt
        by_basis[r["cost_basis"]] = by_basis.get(r["cost_basis"], 0) + amt

    total_cost = totals["vapi_usage_cents"] + totals["provider_cost_cents"]
    active_tier = resolved["plan_tier"]
    return {
        "tenant_id": tenant_id,
        "plan_tier": active_tier,
        "max_organizations": get_tier_max_organizations(active_tier),
        "tier_max_organizations": dict(TIER_MAX_ORGANIZATIONS),
        "subscription_status": resolved["subscription_status"],
        "is_trial_active": resolved["is_trial_active"],
        "trial_plan_tier": resolved["trial_plan_tier"],
        "trial_expires_at": resolved["trial_expires_at"],
        "trial_remaining_seconds": resolved["trial_remaining_seconds"],
        "trial_expired": resolved["trial_expired"],
        "reference_code": resolved["reference_code"],
        "requested_tier": resolved["requested_tier"],
        "payment_completed_at": resolved["payment_completed_at"],
        "last_payment_method_id": resolved["last_payment_method_id"],
        "last_promo_code": resolved["last_promo_code"],
        "last_discount_cents": resolved["last_discount_cents"],
        "has_payment_method": pm is not None,
        "payment_method": pm,
        "entitled_features": dict(PLAN_FEATURE_MATRIX.get(active_tier, PLAN_FEATURE_MATRIX["free"])),
        "plan_catalog": PLAN_CATALOG,
        "vapi_prepaid_cents": resolved["vapi_prepaid_cents"],
        "totals": totals,
        "costs_by_basis_cents": by_basis,
        "cost_per_booking_cents": round(total_cost / bookings, 2) if bookings else None,
        "cost_per_completed_call_cents": round(total_cost / calls, 2) if calls else None,
    }


PROMO_DISCOUNT_RATES: dict[str, float] = {
    "WELCOME10": 0.10,
    "STANDARD15": 0.15,
    "OMNI20": 0.20,
    "FOUNDER25": 0.25,
}


def resolve_promo_discount(gross_cents: int, promo_code: str = "") -> tuple[str, int, int]:
    """Validate optional promo code and return (normalized_code, discount_cents, net_charge_cents)."""
    clean_code = (promo_code or "").strip().upper()
    rate = PROMO_DISCOUNT_RATES.get(clean_code, 0.0)
    if not rate:
        return "", 0, gross_cents
    discount_cents = int(round(gross_cents * rate))
    net_charge_cents = max(100, gross_cents - discount_cents) if gross_cents >= 100 else max(1, gross_cents - discount_cents)
    return clean_code, discount_cents, net_charge_cents


def validate_billing_coupon(
    tenant_id: str,
    plan_tier: str,
    promo_code: str,
    *,
    require_payment_method: bool = True,
) -> dict[str, Any]:
    """Validate a discount coupon for a tier upgrade (gated behind having a connected payment method)."""
    clean_plan = (plan_tier or "standard").strip().lower()
    if clean_plan not in {"standard", "advanced", "premium"}:
        raise HTTPException(400, "plan_tier must be 'standard', 'advanced', or 'premium'")
    pm = _get_tenant_payment_method(tenant_id)
    if require_payment_method and pm is None:
        raise HTTPException(400, "Connect a payment method before applying a discount coupon.")
    gross_cents = int(PLAN_CATALOG[clean_plan]["monthly_cents"])
    applied_code, discount_cents, net_charge_cents = resolve_promo_discount(gross_cents, promo_code)
    discount_pct = int(round(PROMO_DISCOUNT_RATES.get(applied_code, 0.0) * 100))
    return {
        "valid": bool(applied_code),
        "plan_tier": clean_plan,
        "promo_code": applied_code,
        "discount_pct": discount_pct,
        "gross_cents": gross_cents,
        "discount_cents": discount_cents,
        "net_charge_cents": net_charge_cents,
        "has_payment_method": pm is not None,
        "message": (
            f"Coupon {applied_code} applied ({discount_pct}% off — saves ${discount_cents / 100:.2f})."
            if applied_code
            else "Invalid coupon code. Try WELCOME10, STANDARD15, OMNI20, or FOUNDER25."
        ),
    }


def calculate_vapi_topup_commission(gross_cents: int, promo_code: str = "") -> dict[str, Any]:
    """Calculate discount, 20% platform commission, and net voice credits for a top-up."""
    if gross_cents < 0:
        raise HTTPException(400, "Top-up amount cannot be negative")
    applied_code, discount_cents, net_charge_cents = resolve_promo_discount(gross_cents, promo_code)
    commission_cents = int(round(gross_cents * VAPI_COMMISSION_RATE))
    net_vapi_credits_cents = gross_cents - commission_cents
    return {
        "gross_cents": gross_cents,
        "promo_code": applied_code,
        "discount_cents": discount_cents,
        "net_charge_cents": net_charge_cents,
        "platform_fee_cents": commission_cents,
        "commission_cents": commission_cents,
        "net_voice_credits_cents": net_vapi_credits_cents,
        "net_vapi_credits_cents": net_vapi_credits_cents,
        "commission_rate": VAPI_COMMISSION_RATE,
    }


def topup_vapi_credits(
    tenant_id: str,
    gross_cents: int,
    actor: str,
    payment_reference: str = "",
    promo_code: str = "",
) -> dict[str, Any]:
    """Apply a voice prepaid top-up, deducting the 20% platform commission and applying any valid promo discount."""
    if gross_cents <= 0:
        raise HTTPException(400, "Top-up gross_cents must be greater than zero")
    breakdown = calculate_vapi_topup_commission(gross_cents, promo_code=promo_code)
    init_platform_ops_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute("SELECT * FROM tenant_entitlements WHERE tenant_id = ?", (tenant_id,))
        existing = db.fetchone()
        plan_tier = existing["plan_tier"] if existing else "standard"
        current_balance = int(existing["vapi_prepaid_cents"]) if existing else 0
        new_balance = current_balance + breakdown["net_vapi_credits_cents"]
        if existing:
            db.execute(
                """UPDATE tenant_entitlements
                   SET vapi_prepaid_cents = ?, updated_by = ?, updated_at = ?
                   WHERE tenant_id = ?""",
                (new_balance, actor, now, tenant_id),
            )
        else:
            db.execute(
                """INSERT INTO tenant_entitlements (tenant_id, plan_tier, vapi_prepaid_cents, updated_by, updated_at)
                   VALUES (?, ?, ?, ?, ?)""",
                (tenant_id, plan_tier, new_balance, actor, now),
            )
        _record_audit(
            db,
            tenant_id,
            actor,
            "billing.vapi_topup",
            tenant_id,
            {
                **breakdown,
                "payment_reference": payment_reference,
                "vapi_prepaid_cents": new_balance,
            },
        )
    return {
        "tenant_id": tenant_id,
        "plan_tier": plan_tier,
        **breakdown,
        "vapi_prepaid_cents": new_balance,
        "payment_reference": payment_reference,
        "updated_at": now,
    }


def get_tenant_feature_entitlements(tenant_id: str) -> dict[str, Any]:
    """Return effective plan tier and feature flags for the tenant (with 10-min trial expiry check)."""
    resolved = _resolve_effective_entitlement(tenant_id)
    plan_tier = resolved["plan_tier"] if resolved["plan_tier"] in PLAN_FEATURE_MATRIX else "free"
    return {
        "tenant_id": tenant_id,
        "plan_tier": plan_tier,
        "is_trial_active": resolved["is_trial_active"],
        "trial_remaining_seconds": resolved["trial_remaining_seconds"],
        "features": dict(PLAN_FEATURE_MATRIX[plan_tier]),
    }


def check_feature_access(tenant_id: str, feature: str) -> dict[str, Any]:
    """Check whether a specific workspace/platform feature is enabled for the tenant."""
    clean_feature = feature.strip().lower()
    if clean_feature not in PLAN_FEATURE_MATRIX["advanced"]:
        raise HTTPException(
            400,
            f"Unknown feature '{feature}'; expected one of {sorted(PLAN_FEATURE_MATRIX['advanced'].keys())}",
        )
    ent = get_tenant_feature_entitlements(tenant_id)
    allowed = bool(ent["features"].get(clean_feature, False))
    required_plan = "standard" if PLAN_FEATURE_MATRIX["standard"].get(clean_feature, False) else "advanced"
    return {
        "tenant_id": tenant_id,
        "plan_tier": ent["plan_tier"],
        "feature": clean_feature,
        "allowed": allowed,
        "required_plan": required_plan,
    }


def require_feature_access(tenant_id: str, feature: str) -> None:
    """Enforce feature gating, raising HTTP 403 when the tenant's plan lacks the feature."""
    access = check_feature_access(tenant_id, feature)
    if not access["allowed"]:
        raise HTTPException(
            403,
            f"Feature '{access['feature']}' requires the '{access['required_plan']}' plan tier",
        )


def get_billing_setup_metadata(tenant_id: str) -> dict[str, Any]:
    """Return ClickHouse analytics & payment-link setup metadata for billing."""
    init_platform_ops_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM platform_payment_setups WHERE tenant_id = ?",
            (tenant_id,),
        )
        saved_setup = db.fetchone()
    clickhouse_url = os.getenv("CLICKHOUSE_URL", "").strip()
    payment_link_base = os.getenv("STRIPE_VAPI_TOPUP_LINK", "https://pay.omnivoice.chat/vapi-topup").strip()
    ch_enabled = bool(saved_setup["clickhouse_enabled"]) if saved_setup else bool(clickhouse_url)
    ch_endpoint = (
        (saved_setup["clickhouse_dsn_masked"] or clickhouse_url or "https://clickhouse.omnivoice.internal:8443")
        if saved_setup
        else (clickhouse_url or "https://clickhouse.omnivoice.internal:8443")
    )
    provider = saved_setup["payment_provider"] if saved_setup else "stripe"
    link_url = (
        (saved_setup["payment_link_url"] or f"{payment_link_base}?tenant_id={tenant_id}")
        if saved_setup
        else f"{payment_link_base}?tenant_id={tenant_id}"
    )
    webhook_configured = bool(saved_setup["webhook_secret_configured"]) if saved_setup else bool(os.getenv("STRIPE_WEBHOOK_SECRET", "").strip())

    return {
        "tenant_id": tenant_id,
        "vapi_commission_rate": VAPI_COMMISSION_RATE,
        "stripe_configured": bool(os.getenv("STRIPE_SECRET_KEY", "").strip()),
        "clickhouse": {
            "enabled": ch_enabled,
            "status": "configured" if ch_enabled else "ready_for_setup",
            "endpoint": ch_endpoint,
            "database": os.getenv("CLICKHOUSE_DB", "omnivoice_analytics"),
            "tables": ["vapi_call_events", "platform_cost_ledger", "workspace_usage_metrics"],
        },
        "payment_links": {
            "provider": provider,
            "checkout_mode": "prepaid_vapi_topup",
            "webhook_endpoint": "/api/platform/billing/vapi-topup",
            "commission_split": {"platform_percent": 20, "vapi_credits_percent": 80},
            "payment_link_url": link_url,
            "webhook_secret_configured": webhook_configured,
        },
        "plan_tiers": {tier: dict(flags) for tier, flags in PLAN_FEATURE_MATRIX.items()},
        "plan_catalog": PLAN_CATALOG,
    }


def save_billing_payment_setup(
    tenant_id: str,
    *,
    payment_provider: str = "stripe",
    payment_link_url: str = "",
    clickhouse_enabled: bool = False,
    clickhouse_dsn_masked: str = "",
    webhook_secret_configured: bool = False,
    actor: str = "workspace_admin",
) -> dict[str, Any]:
    init_platform_ops_tables()
    now = _utc_now_iso()
    clean_provider = payment_provider.strip().lower() or "stripe"
    clean_url = payment_link_url.strip() or f"https://pay.omnivoice.chat/t/{tenant_id}"
    with DBConnectionContext() as db:
        db.execute(
            "SELECT tenant_id FROM platform_payment_setups WHERE tenant_id = ?",
            (tenant_id,),
        )
        existing = db.fetchone()
        if existing:
            db.execute(
                """UPDATE platform_payment_setups
                   SET payment_provider = ?, payment_link_url = ?, clickhouse_enabled = ?,
                       clickhouse_dsn_masked = ?, webhook_secret_configured = ?, updated_at = ?
                   WHERE tenant_id = ?""",
                (
                    clean_provider,
                    clean_url,
                    1 if clickhouse_enabled else 0,
                    clickhouse_dsn_masked.strip(),
                    1 if webhook_secret_configured else 0,
                    now,
                    tenant_id,
                ),
            )
        else:
            db.execute(
                """INSERT INTO platform_payment_setups
                   (tenant_id, payment_provider, payment_link_url, clickhouse_enabled,
                    clickhouse_dsn_masked, webhook_secret_configured, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (
                    tenant_id,
                    clean_provider,
                    clean_url,
                    1 if clickhouse_enabled else 0,
                    clickhouse_dsn_masked.strip(),
                    1 if webhook_secret_configured else 0,
                    now,
                ),
            )
        _record_audit(db, tenant_id, actor, "billing.payment_setup_updated", tenant_id, {"provider": clean_provider})
    return {
        "tenant_id": tenant_id,
        "paymentProvider": clean_provider,
        "paymentLinkUrl": clean_url,
        "clickhouseEnabled": clickhouse_enabled,
        "clickhouseDsnMasked": clickhouse_dsn_masked.strip(),
        "webhookSecretConfigured": webhook_secret_configured,
        "updated_at": now,
    }


def create_billing_checkout_session(
    tenant_id: str,
    *,
    checkout_type: str = "subscription",
    plan_tier: str = "premium",
    amount_cents: int | None = None,
    promo_code: str = "",
    currency: str = "usd",
    success_url: str = "",
    cancel_url: str = "",
    apply_immediately: bool = False,
    payment_method_id: str = "",
    require_payment_method: bool = False,
    actor: str = "workspace_admin",
) -> dict[str, Any]:
    """Create a real Stripe Checkout session when STRIPE_SECRET_KEY is configured, else persisted sandbox session."""
    init_platform_ops_tables()
    clean_type = checkout_type.strip().lower() or "subscription"
    if clean_type not in {"subscription", "topup"}:
        raise HTTPException(400, "checkout_type must be 'subscription' or 'topup'")

    clean_plan = (plan_tier or "premium").strip().lower()
    if clean_type == "subscription" and clean_plan not in {"standard", "advanced", "premium"}:
        raise HTTPException(400, "plan_tier must be 'standard', 'advanced', or 'premium'")

    pm = _get_tenant_payment_method(tenant_id, payment_method_id=payment_method_id)
    if (require_payment_method or payment_method_id.strip()) and pm is None:
        raise HTTPException(402, "Please connect a payment method before completing plan upgrade.")
    if require_payment_method and promo_code.strip() and pm is None:
        raise HTTPException(400, "Connect a payment method before applying a discount coupon.")

    gross_amount = (
        int(amount_cents)
        if amount_cents is not None and amount_cents > 0
        else int(PLAN_CATALOG.get(clean_plan, PLAN_CATALOG["premium"])["monthly_cents"])
    )
    if gross_amount <= 0:
        raise HTTPException(400, "amount_cents must be greater than zero")
    applied_promo, discount_cents, effective_amount = resolve_promo_discount(gross_amount, promo_code)
    discount_pct = int(round(PROMO_DISCOUNT_RATES.get(applied_promo, 0.0) * 100))

    session_id = f"cs_{uuid.uuid4().hex[:16]}"
    now = _utc_now_iso()
    base_app_url = os.getenv("APP_BASE_URL", "https://omnivoice.chat").rstrip("/")
    eff_success = success_url.strip() or f"{base_app_url}/workspace?checkout=success&session_id={session_id}"
    eff_cancel = cancel_url.strip() or f"{base_app_url}/workspace?checkout=cancelled"

    stripe_key = os.getenv("STRIPE_SECRET_KEY", "").strip()
    is_mocked_http = not getattr(httpx.post, "__module__", "").startswith("httpx")
    allow_stripe_call = bool(
        stripe_key
        and not stripe_key.startswith("your_")
        and (not os.getenv("PYTEST_CURRENT_TEST") or is_mocked_http)
    )
    mode = "sandbox"
    stripe_session_id = ""
    checkout_url = f"https://pay.omnivoice.chat/checkout/{session_id}?tenant_id={tenant_id}&amount={effective_amount}"
    session_status = "completed" if apply_immediately else "open_sandbox"

    if allow_stripe_call:
        product_label = (
            f"OmniVoice {PLAN_CATALOG[clean_plan]['name']} Plan"
            if clean_type == "subscription"
            else "OmniVoice Prepaid Usage Top-Up"
        )
        form_data = {
            "mode": "payment",
            "success_url": eff_success,
            "cancel_url": eff_cancel,
            "line_items[0][price_data][currency]": currency.lower(),
            "line_items[0][price_data][product_data][name]": product_label,
            "line_items[0][price_data][unit_amount]": str(effective_amount),
            "line_items[0][quantity]": "1",
            "metadata[tenant_id]": tenant_id,
            "metadata[checkout_type]": clean_type,
            "metadata[plan_tier]": clean_plan,
        }
        try:
            resp = httpx.post(
                "https://api.stripe.com/v1/checkout/sessions",
                headers={"Authorization": f"Bearer {stripe_key}"},
                data=form_data,
                timeout=10.0,
            )
            if resp.status_code in (200, 201):
                s_data = resp.json()
                stripe_session_id = str(s_data.get("id") or "")
                checkout_url = str(s_data.get("url") or checkout_url)
                mode = "stripe_live"
                session_status = str(s_data.get("status") or "open")
        except Exception:
            pass

    meta = {"plan_tier": clean_plan, "checkout_type": clean_type, "success_url": eff_success, "cancel_url": eff_cancel}
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO platform_checkout_sessions
               (id, tenant_id, mode, checkout_type, plan_tier, amount_cents, currency,
                status, checkout_url, stripe_session_id, metadata_json, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                session_id,
                tenant_id,
                mode,
                clean_type,
                clean_plan if clean_type == "subscription" else "",
                effective_amount,
                currency.lower(),
                session_status,
                checkout_url,
                stripe_session_id,
                json.dumps(meta),
                now,
                now,
            ),
        )
        _record_audit(
            db,
            tenant_id,
            actor,
            "billing.checkout_session_created",
            session_id,
            {"mode": mode, "checkout_type": clean_type, "plan_tier": clean_plan, "amount_cents": effective_amount},
        )

    applied_result = None
    if mode == "sandbox" and apply_immediately:
        if clean_type == "subscription":
            applied_result = update_tenant_entitlement(
                tenant_id,
                clean_plan,
                0,
                actor=actor,
                mark_paid=True,
                requested_tier=clean_plan,
                payment_method_id=pm["id"] if pm else payment_method_id,
                promo_code=applied_promo,
                discount_cents=discount_cents,
            )
            record_ledger_entry(
                tenant_id,
                "omnivoice_subscription",
                "invoiced",
                effective_amount,
                actor=actor,
                note=f"Subscription upgrade to {clean_plan}" + (f" (coupon {applied_promo})" if applied_promo else ""),
            )
        else:
            applied_result = topup_vapi_credits(
                tenant_id,
                gross_amount,
                actor=actor,
                payment_reference=session_id,
                promo_code=applied_promo,
            )

    return {
        "session_id": session_id,
        "tenant_id": tenant_id,
        "mode": mode,
        "checkout_type": clean_type,
        "plan_tier": clean_plan if clean_type == "subscription" else None,
        "requested_tier": clean_plan if clean_type == "subscription" else None,
        "tier_details": PLAN_CATALOG.get(clean_plan) if clean_type == "subscription" else None,
        "gross_amount_cents": gross_amount,
        "promo_code": applied_promo,
        "discount_pct": discount_pct,
        "discount_cents": discount_cents,
        "amount_cents": effective_amount,
        "currency": currency.lower(),
        "status": session_status,
        "payment_completed": bool(session_status == "completed"),
        "payment_method_connected": pm is not None,
        "payment_method": pm,
        "checkout_url": checkout_url,
        "stripe_session_id": stripe_session_id or None,
        "applied": applied_result,
        "created_at": now,
    }


# --- 5. Staff RBAC, Revocation, Rollout Flags & Master Checklist (Tasks 95-100) ---


def invite_staff_member(tenant_id: str, email: str, role: str, actor: str) -> dict[str, Any]:
    clean_role = role.strip().lower()
    if clean_role not in _ALLOWED_ROLES:
        raise HTTPException(400, f"Invalid role; expected one of {sorted(_ALLOWED_ROLES)}")
    email_hash = hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()[:24]
    init_platform_ops_tables()
    mem_id = f"stf_{uuid.uuid4().hex[:12]}"
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO tenant_staff_memberships
               (id, tenant_id, email_hash, role, status, invited_by, revoked_by, updated_at)
               VALUES (?, ?, ?, ?, 'active', ?, NULL, ?)""",
            (mem_id, tenant_id, email_hash, clean_role, actor, now),
        )
        _record_audit(db, tenant_id, actor, "team.invited", mem_id, {"role": clean_role, "email_hash": email_hash})
    return {"id": mem_id, "tenant_id": tenant_id, "email_hash": email_hash, "role": clean_role, "status": "active"}


def revoke_staff_member(tenant_id: str, membership_id: str, actor: str) -> dict[str, Any]:
    init_platform_ops_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM tenant_staff_memberships WHERE id = ? AND tenant_id = ?",
            (membership_id, tenant_id),
        )
        row = db.fetchone()
        if not row:
            raise HTTPException(404, "Staff membership not found")
        db.execute(
            "UPDATE tenant_staff_memberships SET status = 'revoked', revoked_by = ?, updated_at = ? WHERE id = ?",
            (actor, now, membership_id),
        )
        _record_audit(db, tenant_id, actor, "team.revoked", membership_id, {"previous_role": row["role"]})
    return {"id": membership_id, "tenant_id": tenant_id, "status": "revoked", "revoked_by": actor, "updated_at": now}


def list_audit_events(tenant_id: str, limit: int = 50) -> list[dict[str, Any]]:
    init_platform_ops_tables()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT * FROM platform_audit_events WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?",
            (tenant_id, limit),
        )
        rows = db.fetchall()
    return [
        {
            "id": r["id"],
            "tenant_id": r["tenant_id"],
            "actor": r["actor"],
            "action": r["action"],
            "target": r["target"],
            "metadata": json.loads(r["metadata_json"]),
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def set_rollout_flag(tenant_id: str, flag_key: str, enabled: bool, actor: str) -> dict[str, Any]:
    init_platform_ops_tables()
    now = _utc_now_iso()
    with DBConnectionContext() as db:
        db.execute(
            "SELECT flag_key FROM tenant_rollout_flags WHERE tenant_id = ? AND flag_key = ?",
            (tenant_id, flag_key),
        )
        if db.fetchone():
            db.execute(
                "UPDATE tenant_rollout_flags SET enabled = ?, updated_by = ?, updated_at = ? WHERE tenant_id = ? AND flag_key = ?",
                (1 if enabled else 0, actor, now, tenant_id, flag_key),
            )
        else:
            db.execute(
                "INSERT INTO tenant_rollout_flags (tenant_id, flag_key, enabled, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)",
                (tenant_id, flag_key, 1 if enabled else 0, actor, now),
            )
        _record_audit(db, tenant_id, actor, "rollout.flag_updated", flag_key, {"enabled": enabled})
    return {"tenant_id": tenant_id, "flag_key": flag_key, "enabled": enabled, "updated_at": now}


def master_prompt_execution_register() -> dict[str, Any]:
    """Honest status register mapping Master Prompt Tasks 1-1000 to code vs. external founder gates."""
    return {
        "tasks_1_to_100_engineering": {
            "status": "implemented_and_tested_offline",
            "modules": [
                "backend/routers/customer_care.py",
                "backend/call_report_store.py",
                "backend/review_delivery.py",
                "backend/routers/reviews.py",
                "backend/coupon_redemption_store.py",
                "backend/recovery_video_store.py",
                "backend/routers/recovery_cases.py",
                "backend/outbound_auth.py",
                "core/recovery_assistant.py",
                "backend/routers/recovery_campaigns.py",
                "backend/platform_ops.py",
                "backend/routers/platform_ops.py",
                "workspace-ui/src/components/workspace/CustomerCareView.tsx",
                "company-landing-page/",
            ],
        },
        "tasks_101_to_1000_founder_operations": {
            "status": "playbook_and_controls_ready_pending_live_execution",
            "playbook": "docs/pilot-onboarding-and-investor-pack.md",
            "requires_human_action": [
                "Live consenting salon owner interviews and signed paid pilots",
                "Real payment collection and registrar domain checkout approvals",
                "Google Search Console verification and production DNS cutover",
                "Investor pitch meetings using measured post-pilot metrics",
            ],
        },
    }


# --- 14-Day Free Trial + Real-Time Stripe SetupIntent & Subscription Integration ---

TRIAL_DAYS_DEFAULT = 14


def _stripe_secret_key() -> str:
    key = os.getenv("STRIPE_SECRET_KEY", "").strip()
    if not key or key.startswith("your_"):
        return ""
    return key


def _stripe_publishable_key() -> str:
    key = (
        os.getenv("STRIPE_PUBLISHABLE_KEY", "").strip()
        or os.getenv("VITE_STRIPE_PUBLISHABLE_KEY", "").strip()
    )
    if not key or key.startswith("your_"):
        return ""
    return key


def _can_call_stripe_api() -> bool:
    stripe_key = _stripe_secret_key()
    is_mocked_http = not getattr(httpx.post, "__module__", "").startswith("httpx")
    return bool(stripe_key and (not os.getenv("PYTEST_CURRENT_TEST") or is_mocked_http))


def get_stripe_trial_config() -> dict[str, Any]:
    """Return Stripe readiness, publishable key, and 14-day trial plan catalog."""
    stripe_live = bool(_stripe_secret_key() and _stripe_publishable_key())
    plans = [
        {
            "id": "standard",
            "name": PLAN_CATALOG["standard"]["name"],
            "monthly_cents": int(PLAN_CATALOG["standard"]["monthly_cents"]),
            "monthly_display": f"${int(PLAN_CATALOG['standard']['monthly_cents']) // 100}/month",
            "tagline": PLAN_CATALOG["standard"]["tagline"],
            "most_popular": False,
        },
        {
            "id": "advanced",
            "name": PLAN_CATALOG["advanced"]["name"],
            "monthly_cents": int(PLAN_CATALOG["advanced"]["monthly_cents"]),
            "monthly_display": f"${int(PLAN_CATALOG['advanced']['monthly_cents']) // 100}/month",
            "tagline": PLAN_CATALOG["advanced"]["tagline"],
            "most_popular": False,
        },
        {
            "id": "premium",
            "name": PLAN_CATALOG["premium"]["name"],
            "monthly_cents": int(PLAN_CATALOG["premium"]["monthly_cents"]),
            "monthly_display": f"${int(PLAN_CATALOG['premium']['monthly_cents']) // 100}/month",
            "tagline": PLAN_CATALOG["premium"]["tagline"],
            "most_popular": True,
        },
    ]
    return {
        "stripe_configured": stripe_live,
        "publishable_key": _stripe_publishable_key(),
        "trial_days": TRIAL_DAYS_DEFAULT,
        "reminder_days_before_end": 3,
        "charged_today_cents": 0,
        "plans": plans,
    }


def create_trial_setup_intent(
    tenant_id: str,
    *,
    full_name: str = "",
    email: str = "",
    phone: str = "",
    company_name: str = "",
    plan_tier: str = "premium",
) -> dict[str, Any]:
    """Create a Stripe Customer + SetupIntent ($0 today) for the 14-day free trial."""
    clean_plan = (plan_tier or "premium").strip().lower()
    if clean_plan not in {"standard", "advanced", "premium"}:
        clean_plan = "premium"

    if _can_call_stripe_api():
        stripe_key = _stripe_secret_key()
        headers = {"Authorization": f"Bearer {stripe_key}"}
        cust_resp = httpx.post(
            "https://api.stripe.com/v1/customers",
            headers=headers,
            data={
                "email": (email or "").strip(),
                "name": (full_name or company_name or tenant_id).strip(),
                "phone": (phone or "").strip(),
                "metadata[tenant_id]": tenant_id,
                "metadata[company_name]": (company_name or "").strip(),
            },
            timeout=10.0,
        )
        if cust_resp.status_code not in (200, 201):
            raise HTTPException(502, f"Stripe customer creation failed ({cust_resp.status_code}).")
        customer_id = str(cust_resp.json().get("id") or "")

        si_resp = httpx.post(
            "https://api.stripe.com/v1/setup_intents",
            headers=headers,
            data={
                "customer": customer_id,
                "usage": "off_session",
                "automatic_payment_methods[enabled]": "true",
                "metadata[tenant_id]": tenant_id,
                "metadata[plan_tier]": clean_plan,
                "metadata[trial_days]": str(TRIAL_DAYS_DEFAULT),
            },
            timeout=10.0,
        )
        if si_resp.status_code not in (200, 201):
            raise HTTPException(502, f"Stripe SetupIntent creation failed ({si_resp.status_code}).")
        si_json = si_resp.json()
        return {
            "status": "success",
            "mode": "stripe_live",
            "publishable_key": _stripe_publishable_key(),
            "client_secret": str(si_json.get("client_secret") or ""),
            "setup_intent_id": str(si_json.get("id") or ""),
            "customer_id": customer_id,
            "trial_days": TRIAL_DAYS_DEFAULT,
            "charged_today_cents": 0,
        }

    return {
        "status": "success",
        "mode": "sandbox_preview",
        "publishable_key": "",
        "client_secret": f"seti_sandbox_{uuid.uuid4().hex[:16]}_secret_preview",
        "setup_intent_id": f"seti_sandbox_{uuid.uuid4().hex[:16]}",
        "customer_id": f"cus_sandbox_{uuid.uuid4().hex[:12]}",
        "trial_days": TRIAL_DAYS_DEFAULT,
        "charged_today_cents": 0,
    }


def activate_free_trial_subscription(
    tenant_id: str,
    *,
    plan_tier: str,
    full_name: str = "",
    email: str = "",
    phone: str = "",
    company_name: str = "",
    setup_intent_id: str = "",
    payment_method_id: str = "",
    customer_id: str = "",
    card_brand: str = "visa",
    card_last4: str = "4242",
    card_exp_month: int = 12,
    card_exp_year: int = 2029,
    actor: str = "workspace_admin",
) -> dict[str, Any]:
    """Verify SetupIntent / card, start 14-day $0 trial subscription, and persist entitlement."""
    init_platform_ops_tables()
    clean_plan = (plan_tier or "premium").strip().lower()
    if clean_plan not in {"standard", "advanced", "premium"}:
        raise HTTPException(400, "plan_tier must be 'standard', 'advanced', or 'premium'")

    resolved_brand = (card_brand or "visa").strip().lower()[:24]
    resolved_last4 = "".join(c for c in (card_last4 or "") if c.isdigit())[-4:] or "4242"
    resolved_exp_m = max(1, min(12, int(card_exp_month or 12)))
    resolved_exp_y = max(2025, min(2099, int(card_exp_year or 2029)))
    resolved_pm_id = (payment_method_id or "").strip()
    resolved_cust_id = (customer_id or "").strip()
    subscription_id = f"sub_trial_{uuid.uuid4().hex[:14]}"
    mode = "sandbox_preview"

    clean_si = (setup_intent_id or "").strip()
    if _can_call_stripe_api() and clean_si.startswith("seti_") and not clean_si.startswith("seti_sandbox_"):
        stripe_key = _stripe_secret_key()
        headers = {"Authorization": f"Bearer {stripe_key}"}
        si_resp = httpx.get(
            f"https://api.stripe.com/v1/setup_intents/{clean_si}",
            headers=headers,
            params={"expand[]": "payment_method"},
            timeout=10.0,
        )
        if si_resp.status_code != 200:
            raise HTTPException(400, "Unable to verify Stripe SetupIntent status.")
        si_data = si_resp.json()
        if str(si_data.get("status") or "") != "succeeded":
            raise HTTPException(402, f"Card verification incomplete (status: {si_data.get('status')}).")
        pm_obj = si_data.get("payment_method")
        if isinstance(pm_obj, dict):
            resolved_pm_id = str(pm_obj.get("id") or resolved_pm_id)
            card_obj = pm_obj.get("card") if isinstance(pm_obj.get("card"), dict) else {}
            if card_obj:
                resolved_brand = str(card_obj.get("brand") or resolved_brand)
                resolved_last4 = str(card_obj.get("last4") or resolved_last4)
                resolved_exp_m = int(card_obj.get("exp_month") or resolved_exp_m)
                resolved_exp_y = int(card_obj.get("exp_year") or resolved_exp_y)
        elif pm_obj:
            resolved_pm_id = str(pm_obj)
        if si_data.get("customer"):
            resolved_cust_id = str(si_data["customer"])

        monthly_cents = int(PLAN_CATALOG[clean_plan]["monthly_cents"])
        price_env_id = os.getenv(f"STRIPE_PRICE_{clean_plan.upper()}", "").strip()
        sub_data: dict[str, str] = {
            "customer": resolved_cust_id,
            "trial_period_days": str(TRIAL_DAYS_DEFAULT),
            "payment_behavior": "default_incomplete",
            "metadata[tenant_id]": tenant_id,
            "metadata[plan_tier]": clean_plan,
        }
        if resolved_pm_id:
            sub_data["default_payment_method"] = resolved_pm_id
        if price_env_id:
            sub_data["items[0][price]"] = price_env_id
        else:
            prod_resp = httpx.post(
                "https://api.stripe.com/v1/products",
                headers=headers,
                data={"name": f"OmniVoice {PLAN_CATALOG[clean_plan]['name']} Plan"},
                timeout=10.0,
            )
            if prod_resp.status_code in (200, 201):
                sub_data["items[0][price_data][currency]"] = "usd"
                sub_data["items[0][price_data][product]"] = str(prod_resp.json().get("id") or "")
                sub_data["items[0][price_data][unit_amount]"] = str(monthly_cents)
                sub_data["items[0][price_data][recurring][interval]"] = "month"

        sub_resp = httpx.post(
            "https://api.stripe.com/v1/subscriptions",
            headers=headers,
            data=sub_data,
            timeout=10.0,
        )
        if sub_resp.status_code not in (200, 201):
            raise HTTPException(502, f"Stripe trial subscription creation failed ({sub_resp.status_code}).")
        subscription_id = str(sub_resp.json().get("id") or subscription_id)
        mode = "stripe_live"

    now_dt = datetime.now(timezone.utc).replace(microsecond=0)
    now_iso = now_dt.isoformat()
    expires_iso = (now_dt + timedelta(days=TRIAL_DAYS_DEFAULT)).isoformat()
    local_pm_id = resolved_pm_id or f"pm_{uuid.uuid4().hex[:14]}"
    provider_tok = json.dumps(
        {
            "mode": mode,
            "stripe_customer_id": resolved_cust_id,
            "stripe_payment_method_id": resolved_pm_id,
            "stripe_subscription_id": subscription_id,
        }
    )

    with DBConnectionContext() as db:
        db.execute("UPDATE workspace_payment_methods SET is_default = 0 WHERE tenant_id = ?", (tenant_id,))
        db.execute(
            """INSERT INTO workspace_payment_methods
               (id, tenant_id, brand, last4, exp_month, exp_year, billing_email, cardholder_name, provider_token, is_default, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)""",
            (
                local_pm_id,
                tenant_id,
                resolved_brand,
                resolved_last4,
                resolved_exp_m,
                resolved_exp_y,
                (email or "").strip().lower(),
                (full_name or company_name or "Workspace Owner").strip(),
                provider_tok,
                now_iso,
            ),
        )
        db.execute("SELECT tenant_id, vapi_prepaid_cents FROM tenant_entitlements WHERE tenant_id = ?", (tenant_id,))
        existing_ent = db.fetchone()
        if existing_ent:
            db.execute(
                """UPDATE tenant_entitlements
                   SET plan_tier = ?, trial_plan_tier = ?, trial_expires_at = ?,
                       requested_tier = ?, payment_completed_at = '', last_payment_method_id = ?,
                       updated_by = ?, updated_at = ?
                   WHERE tenant_id = ?""",
                (clean_plan, clean_plan, expires_iso, clean_plan, local_pm_id, actor, now_iso, tenant_id),
            )
        else:
            db.execute(
                """INSERT INTO tenant_entitlements
                   (tenant_id, plan_tier, vapi_prepaid_cents, trial_plan_tier, trial_expires_at,
                    reference_code, requested_tier, payment_completed_at, last_payment_method_id,
                    last_promo_code, last_discount_cents, updated_by, updated_at)
                   VALUES (?, ?, 0, ?, ?, '', ?, '', ?, '', 0, ?, ?)""",
                (tenant_id, clean_plan, clean_plan, expires_iso, clean_plan, local_pm_id, actor, now_iso),
            )
        _record_audit(
            db,
            tenant_id,
            actor,
            "billing.trial_started",
            clean_plan,
            {
                "mode": mode,
                "trial_days": TRIAL_DAYS_DEFAULT,
                "charged_today_cents": 0,
                "subscription_id": subscription_id,
                "card_brand": resolved_brand,
                "card_last4": resolved_last4,
                "trial_expires_at": expires_iso,
            },
        )

    return {
        "status": "success",
        "mode": mode,
        "tenant_id": tenant_id,
        "plan_tier": clean_plan,
        "plan_name": PLAN_CATALOG[clean_plan]["name"],
        "trial_days": TRIAL_DAYS_DEFAULT,
        "charged_today_cents": 0,
        "trial_expires_at": expires_iso,
        "subscription_id": subscription_id,
        "payment_method": {
            "id": local_pm_id,
            "brand": resolved_brand,
            "last4": resolved_last4,
            "exp_month": resolved_exp_m,
            "exp_year": resolved_exp_y,
        },
        "message": f"Started 14-day {PLAN_CATALOG[clean_plan]['name']} free trial ($0 charged today).",
    }


def handle_stripe_billing_webhook(raw_body: bytes, sig_header: str) -> dict[str, Any]:
    """Verify Stripe webhook signature and synchronize subscription status in real time."""
    webhook_secret = os.getenv("STRIPE_WEBHOOK_SECRET", "").strip()
    if webhook_secret:
        parts: dict[str, list[str]] = {}
        for item in (sig_header or "").split(","):
            if "=" in item:
                k, v = item.strip().split("=", 1)
                parts.setdefault(k, []).append(v)
        ts_val = (parts.get("t") or [""])[0]
        v1_sigs = parts.get("v1") or []
        if not ts_val or not v1_sigs:
            raise HTTPException(401, "Missing Stripe-Signature header.")
        signed = f"{ts_val}.".encode("utf-8") + raw_body
        expected = hmac.new(webhook_secret.encode("utf-8"), signed, hashlib.sha256).hexdigest()
        if not any(hmac.compare_digest(expected, sig) for sig in v1_sigs):
            raise HTTPException(401, "Invalid Stripe webhook signature.")

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(400, "Invalid Stripe webhook JSON.")

    event_type = str(event.get("type") or "")
    obj = (event.get("data") or {}).get("object") or {}
    meta = obj.get("metadata") or {}
    tenant_id = str(meta.get("tenant_id") or "").strip()
    if not tenant_id:
        return {"status": "ignored", "event": event_type}

    init_platform_ops_tables()
    now_iso = _utc_now_iso()
    with DBConnectionContext() as db:
        if event_type == "invoice.payment_succeeded":
            db.execute(
                "UPDATE tenant_entitlements SET payment_completed_at = ?, updated_by = 'stripe_webhook', updated_at = ? WHERE tenant_id = ?",
                (now_iso, now_iso, tenant_id),
            )
        elif event_type == "customer.subscription.deleted":
            db.execute(
                "UPDATE tenant_entitlements SET plan_tier = 'free', trial_plan_tier = '', trial_expires_at = '', updated_by = 'stripe_webhook', updated_at = ? WHERE tenant_id = ?",
                (now_iso, tenant_id),
            )
        elif event_type == "customer.subscription.updated":
            sub_status = str(obj.get("status") or "").lower()
            plan = str(meta.get("plan_tier") or "premium").strip().lower()
            if plan in {"standard", "advanced", "premium"} and sub_status in {"active", "trialing"}:
                db.execute(
                    "UPDATE tenant_entitlements SET plan_tier = ?, updated_by = 'stripe_webhook', updated_at = ? WHERE tenant_id = ?",
                    (plan, now_iso, tenant_id),
                )
        _record_audit(db, tenant_id, "stripe_webhook", f"stripe.{event_type}", str(obj.get("id") or ""), {"status": obj.get("status")})

    return {"status": "ok", "event": event_type, "tenant_id": tenant_id}


# ---------------------------------------------------------------------------
# Dodo Payments (Merchant of Record — global cards, Apple Pay, PayPal)
# ---------------------------------------------------------------------------

def _dodo_api_key() -> str:
    key = os.getenv("DODO_PAYMENTS_API_KEY", "").strip()
    if not key or key.startswith("your_"):
        return ""
    return key


def _dodo_environment() -> str:
    env = os.getenv("DODO_PAYMENTS_ENVIRONMENT", "").strip().lower()
    if env in {"live_mode", "test_mode"}:
        return env
    key = _dodo_api_key()
    if key.startswith(("dodo_live_", "live_")):
        return "live_mode"
    return "test_mode"


def _dodo_base_url() -> str:
    return (
        "https://live.dodopayments.com"
        if _dodo_environment() == "live_mode"
        else "https://test.dodopayments.com"
    )


def _dodo_product_id(plan_tier: str) -> str:
    clean_plan = (plan_tier or "premium").strip().lower()
    env_map = {
        "standard": "DODO_PRODUCT_ID_STANDARD",
        "advanced": "DODO_PRODUCT_ID_ADVANCED",
        "premium": "DODO_PRODUCT_ID_PREMIUM",
    }
    specific = os.getenv(env_map.get(clean_plan, ""), "").strip()
    if specific and not specific.startswith("your_"):
        return specific
    fallback = os.getenv("DODO_PRODUCT_ID", "").strip()
    return "" if fallback.startswith("your_") else fallback


def _dodo_configured() -> bool:
    return bool(
        _dodo_api_key()
        and (
            _dodo_product_id("premium")
            or _dodo_product_id("standard")
            or _dodo_product_id("advanced")
        )
    )


def _can_call_dodo_api() -> bool:
    key = _dodo_api_key()
    is_mocked_http = not getattr(httpx.post, "__module__", "").startswith("httpx")
    return bool(key and (not os.getenv("PYTEST_CURRENT_TEST") or is_mocked_http))


def create_dodo_checkout_session(
    tenant_id: str,
    *,
    plan_tier: str = "premium",
    full_name: str = "",
    email: str = "",
    phone: str = "",
    company_name: str = "",
    return_url: str = "",
) -> dict[str, Any]:
    """Create a Dodo Payments hosted checkout session with a 14-day free trial."""
    clean_plan = (plan_tier or "premium").strip().lower()
    if clean_plan not in {"standard", "advanced", "premium"}:
        raise HTTPException(400, "Trial plan must be standard, advanced, or premium.")

    product_id = _dodo_product_id(clean_plan)
    amount_cents = int(PLAN_CATALOG[clean_plan]["monthly_cents"])
    clean_email = (email or "").strip()
    clean_name = (full_name or company_name or tenant_id).strip()
    clean_phone = (phone or "").strip()
    base_app = os.getenv("OMNI_PUBLIC_URL", "https://omnivoice.chat").strip().rstrip("/")
    resolved_return_url = (return_url or "").strip() or f"{base_app}/workspace?dodo_checkout=success&plan={clean_plan}"

    if not (_dodo_api_key() and product_id):
        return {
            "status": "setup_required",
            "mode": "dodo_unconfigured",
            "checkout_url": "",
            "session_id": "",
            "plan_tier": clean_plan,
            "trial_days": TRIAL_DAYS_DEFAULT,
            "message": "Set DODO_PAYMENTS_API_KEY and DODO_PRODUCT_ID_* in Vercel env vars to enable live Dodo checkout.",
        }

    session_id = f"dodo_sess_{uuid.uuid4().hex[:14]}"
    checkout_url = ""
    mode = "dodo_live" if _dodo_environment() == "live_mode" else "dodo_test"

    if _can_call_dodo_api():
        payload: dict[str, Any] = {
            "product_cart": [{"product_id": product_id, "quantity": 1}],
            "subscription_data": {"trial_period_days": TRIAL_DAYS_DEFAULT},
            "customer": {
                "email": clean_email,
                "name": clean_name,
                **({"phone_number": clean_phone} if clean_phone else {}),
            },
            "return_url": resolved_return_url,
            "metadata": {
                "tenant_id": tenant_id,
                "plan_tier": clean_plan,
                "company_name": (company_name or "").strip(),
            },
        }
        resp = httpx.post(
            f"{_dodo_base_url()}/checkouts",
            headers={
                "Authorization": f"Bearer {_dodo_api_key()}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=12.0,
        )
        if resp.status_code not in (200, 201):
            raise HTTPException(502, f"Dodo checkout creation failed ({resp.status_code}).")
        data = resp.json() if resp.content else {}
        session_id = str(data.get("session_id") or data.get("id") or session_id)
        checkout_url = str(data.get("checkout_url") or data.get("url") or "")
        if not checkout_url:
            raise HTTPException(502, "Dodo checkout response did not include checkout_url.")
    else:
        checkout_url = resolved_return_url

    init_platform_ops_tables()
    now_iso = _utc_now_iso()
    local_id = f"chk_dodo_{uuid.uuid4().hex[:12]}"
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO platform_checkout_sessions
               (id, tenant_id, mode, checkout_type, plan_tier, amount_cents, currency, status, checkout_url, stripe_session_id, metadata_json, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, 'usd', ?, ?, ?, ?, ?, ?)""",
            (
                local_id,
                tenant_id,
                mode,
                "subscription_trial",
                clean_plan,
                amount_cents,
                "open",
                checkout_url,
                session_id,
                json.dumps({"product_id": product_id, "email": clean_email, "company_name": company_name}),
                now_iso,
                now_iso,
            ),
        )
        _record_audit(
            db,
            tenant_id,
            "workspace_admin",
            "billing.dodo_checkout_created",
            session_id,
            {"mode": mode, "plan_tier": clean_plan, "trial_days": TRIAL_DAYS_DEFAULT},
        )

    return {
        "status": "success",
        "mode": mode,
        "session_id": session_id,
        "checkout_url": checkout_url,
        "plan_tier": clean_plan,
        "trial_days": TRIAL_DAYS_DEFAULT,
    }


def _upsert_tenant_entitlement(
    db: Any,
    tenant_id: str,
    *,
    plan_tier: str,
    updated_by: str,
    now_iso: str,
    payment_completed_at: str | None = None,
    trial_plan_tier: str | None = None,
    trial_expires_at: str | None = None,
    payment_method_id: str = "",
) -> None:
    row = db.execute(
        "SELECT tenant_id FROM tenant_entitlements WHERE tenant_id = ?",
        (tenant_id,),
    ).fetchone()
    if row:
        sets = ["plan_tier = ?", "updated_by = ?", "updated_at = ?"]
        params: list[Any] = [plan_tier, updated_by, now_iso]
        if payment_completed_at is not None:
            sets.append("payment_completed_at = ?")
            params.append(payment_completed_at)
        if trial_plan_tier is not None:
            sets.append("trial_plan_tier = ?")
            params.append(trial_plan_tier)
        if trial_expires_at is not None:
            sets.append("trial_expires_at = ?")
            params.append(trial_expires_at)
        if payment_method_id:
            sets.append("last_payment_method_id = ?")
            params.append(payment_method_id)
        params.append(tenant_id)
        db.execute(f"UPDATE tenant_entitlements SET {', '.join(sets)} WHERE tenant_id = ?", tuple(params))
    else:
        db.execute(
            """INSERT INTO tenant_entitlements
               (tenant_id, plan_tier, seats_limit, trial_plan_tier, trial_expires_at,
                reference_code, requested_tier, payment_completed_at, last_payment_method_id,
                last_promo_code, last_discount_cents, updated_by, updated_at)
               VALUES (?, ?, 0, ?, ?, '', ?, ?, ?, '', 0, ?, ?)""",
            (
                tenant_id,
                plan_tier,
                trial_plan_tier or "",
                trial_expires_at or "",
                plan_tier,
                payment_completed_at or "",
                payment_method_id,
                updated_by,
                now_iso,
            ),
        )


def handle_dodo_payments_webhook(
    raw_body: bytes,
    webhook_id: str,
    webhook_timestamp: str,
    webhook_signature: str,
) -> dict[str, Any]:
    """Verify Standard Webhooks signature from Dodo Payments and sync tenant entitlements."""
    secret = os.getenv("DODO_PAYMENTS_WEBHOOK_KEY", "").strip()
    if secret:
        if not (webhook_id and webhook_timestamp and webhook_signature):
            raise HTTPException(401, "Missing Dodo Standard Webhooks signature headers.")
        raw_secret = secret[6:] if secret.startswith("whsec_") else secret
        try:
            secret_bytes = base64.b64decode(raw_secret)
        except Exception:
            secret_bytes = raw_secret.encode("utf-8")
        signed = f"{webhook_id}.{webhook_timestamp}.".encode("utf-8") + raw_body
        expected_b64 = base64.b64encode(hmac.new(secret_bytes, signed, hashlib.sha256).digest()).decode("ascii")
        expected_token = f"v1,{expected_b64}"
        tokens = [tok.strip() for tok in (webhook_signature or "").split() if tok.strip()]
        if not any(hmac.compare_digest(expected_token, tok) for tok in tokens):
            raise HTTPException(401, "Invalid Dodo Payments webhook signature.")

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(400, "Invalid Dodo Payments webhook JSON.")

    event_type = str(event.get("type") or "")
    data = event.get("data") or {}
    meta = data.get("metadata") or {}
    tenant_id = str(meta.get("tenant_id") or "").strip()
    if not tenant_id:
        return {"status": "ignored", "event": event_type}

    plan = str(meta.get("plan_tier") or "premium").strip().lower()
    if plan not in {"standard", "advanced", "premium"}:
        plan = "premium"

    init_platform_ops_tables()
    now_iso = _utc_now_iso()
    with DBConnectionContext() as db:
        if event_type in {"subscription.active", "subscription.renewed", "payment.succeeded"}:
            _upsert_tenant_entitlement(
                db,
                tenant_id,
                plan_tier=plan,
                updated_by="dodo_webhook",
                now_iso=now_iso,
                payment_completed_at=now_iso,
            )
            session_id = str(data.get("checkout_session_id") or data.get("subscription_id") or "")
            if session_id:
                db.execute(
                    "UPDATE platform_checkout_sessions SET status = 'completed', updated_at = ? WHERE stripe_session_id = ?",
                    (now_iso, session_id),
                )
        elif event_type in {"subscription.cancelled", "subscription.expired", "subscription.failed"}:
            _upsert_tenant_entitlement(
                db,
                tenant_id,
                plan_tier="free",
                updated_by="dodo_webhook",
                now_iso=now_iso,
                trial_plan_tier="",
                trial_expires_at="",
            )
        _record_audit(
            db,
            tenant_id,
            "dodo_webhook",
            f"dodo.{event_type}",
            str(data.get("subscription_id") or data.get("payment_id") or ""),
            {"plan_tier": plan, "status": data.get("status")},
        )

    return {"status": "ok", "event": event_type, "tenant_id": tenant_id}


# ---------------------------------------------------------------------------
# Direct Zero-Fee Crypto Payments (MetaMask EVM, Phantom Solana, Binance Pay, RedotPay)
# ---------------------------------------------------------------------------

_ERC20_TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"

CRYPTO_NETWORKS: dict[str, dict[str, Any]] = {
    "polygon": {
        "name": "Polygon PoS",
        "chain_id_hex": "0x89",
        "chain_id": 137,
        "rpc_env": "CRYPTO_POLYGON_RPC_URL",
        "default_rpc": "https://polygon-rpc.com",
        "tokens": {
            "USDT": {"contract": "0xc2132D05D31c914a87C6611C10748AEb04B58e8F", "decimals": 6},
            "USDC": {"contract": "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", "decimals": 6},
        },
    },
    "base": {
        "name": "Base",
        "chain_id_hex": "0x2105",
        "chain_id": 8453,
        "rpc_env": "CRYPTO_BASE_RPC_URL",
        "default_rpc": "https://mainnet.base.org",
        "tokens": {
            "USDC": {"contract": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "decimals": 6},
        },
    },
    "bsc": {
        "name": "BNB Smart Chain (BEP-20)",
        "chain_id_hex": "0x38",
        "chain_id": 56,
        "rpc_env": "CRYPTO_BSC_RPC_URL",
        "default_rpc": "https://bsc-dataseed.binance.org",
        "tokens": {
            "USDT": {"contract": "0x55d398326f99059fF775485246999027B3197955", "decimals": 18},
            "USDC": {"contract": "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", "decimals": 18},
        },
    },
    "arbitrum": {
        "name": "Arbitrum One",
        "chain_id_hex": "0xa4b1",
        "chain_id": 42161,
        "rpc_env": "CRYPTO_ARB_RPC_URL",
        "default_rpc": "https://arb1.arbitrum.io/rpc",
        "tokens": {
            "USDT": {"contract": "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", "decimals": 6},
            "USDC": {"contract": "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", "decimals": 6},
        },
    },
    "solana": {
        "name": "Solana Mainnet",
        "chain_id_hex": "",
        "chain_id": 0,
        "rpc_env": "CRYPTO_SOLANA_RPC_URL",
        "default_rpc": "https://api.mainnet-beta.solana.com",
        "tokens": {
            "USDC": {"contract": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "decimals": 6},
            "USDT": {"contract": "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "decimals": 6},
            "SOL": {"contract": "", "decimals": 9},
        },
    },
    "trc20": {
        "name": "TRON (TRC-20)",
        "chain_id_hex": "",
        "chain_id": 0,
        "rpc_env": "",
        "default_rpc": "",
        "tokens": {
            "USDT": {"contract": "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", "decimals": 6},
        },
    },
}


def _env_addr(name: str) -> str:
    val = os.getenv(name, "").strip()
    return "" if val.startswith("your_") else val


def get_crypto_payment_config() -> dict[str, Any]:
    """Return direct 0%-fee crypto payment wallet/UID configuration across 4 rails."""
    evm_wallet = _env_addr("CRYPTO_EVM_WALLET")
    solana_wallet = _env_addr("CRYPTO_SOLANA_WALLET")
    tron_wallet = _env_addr("CRYPTO_TRON_WALLET")
    binance_pay_id = _env_addr("CRYPTO_BINANCE_PAY_ID")
    redotpay_id = _env_addr("CRYPTO_REDOTPAY_ID")

    return {
        "fee_percent": 0,
        "wallets": {
            "evm": evm_wallet,
            "solana": solana_wallet,
            "trc20": tron_wallet,
            "binance_pay_id": binance_pay_id,
            "redotpay_id": redotpay_id,
        },
        "rails": {
            "metamask": {"label": "MetaMask (EVM)", "configured": bool(evm_wallet), "default_network": "polygon", "default_token": "USDT"},
            "phantom": {"label": "Phantom (Solana)", "configured": bool(solana_wallet), "default_network": "solana", "default_token": "USDC"},
            "binance_pay": {"label": "Binance Pay / Transfer", "configured": bool(binance_pay_id or tron_wallet or evm_wallet), "default_network": "bsc", "default_token": "USDT"},
            "redotpay": {"label": "RedotPay / USDT", "configured": bool(redotpay_id or tron_wallet or evm_wallet), "default_network": "trc20", "default_token": "USDT"},
        },
        "networks": {
            k: {
                "name": v["name"],
                "chain_id_hex": v["chain_id_hex"],
                "chain_id": v["chain_id"],
                "tokens": v["tokens"],
            }
            for k, v in CRYPTO_NETWORKS.items()
        },
    }


def get_unified_payment_config() -> dict[str, Any]:
    """Return combined Dodo MoR, Stripe fallback, and 0%-fee Crypto payment readiness."""
    base = get_stripe_trial_config()
    return {
        **base,
        "dodo": {
            "configured": _dodo_configured(),
            "environment": _dodo_environment(),
            "trial_days": TRIAL_DAYS_DEFAULT,
        },
        "crypto": get_crypto_payment_config(),
    }


def _resolve_crypto_recipient(rail: str, network: str, crypto_cfg: dict[str, Any]) -> str:
    wallets = crypto_cfg["wallets"]
    if rail == "phantom" or network == "solana":
        return str(wallets.get("solana") or "")
    if network == "trc20":
        if rail == "redotpay" and wallets.get("redotpay_id"):
            return str(wallets["redotpay_id"])
        if rail == "binance_pay" and wallets.get("binance_pay_id"):
            return str(wallets["binance_pay_id"])
        return str(wallets.get("trc20") or wallets.get("evm") or "")
    if rail == "binance_pay":
        return str(wallets.get("binance_pay_id") or wallets.get("evm") or wallets.get("trc20") or "")
    if rail == "redotpay":
        return str(wallets.get("redotpay_id") or wallets.get("trc20") or wallets.get("evm") or "")
    return str(wallets.get("evm") or "")


def create_crypto_payment_order(
    tenant_id: str,
    *,
    plan_tier: str = "premium",
    rail: str = "metamask",
    network: str = "polygon",
    token_symbol: str = "USDT",
    payer_email: str = "",
    payer_wallet: str = "",
) -> dict[str, Any]:
    """Create a 0%-fee direct crypto payment order persisted in platform_checkout_sessions."""
    clean_plan = (plan_tier or "premium").strip().lower()
    if clean_plan not in {"standard", "advanced", "premium"}:
        raise HTTPException(400, "Plan must be standard, advanced, or premium.")
    clean_rail = (rail or "metamask").strip().lower()
    if clean_rail not in {"metamask", "phantom", "binance_pay", "redotpay"}:
        raise HTTPException(400, "Rail must be metamask, phantom, binance_pay, or redotpay.")

    clean_network = (network or ("solana" if clean_rail == "phantom" else "polygon")).strip().lower()
    if clean_network not in CRYPTO_NETWORKS:
        clean_network = "solana" if clean_rail == "phantom" else "polygon"

    net_info = CRYPTO_NETWORKS[clean_network]
    clean_token = (token_symbol or "USDT").strip().upper()
    if clean_token not in net_info["tokens"]:
        clean_token = next(iter(net_info["tokens"].keys()))
    token_info = net_info["tokens"][clean_token]

    amount_cents = int(PLAN_CATALOG[clean_plan]["monthly_cents"])
    amount_usd = round(amount_cents / 100.0, 2)
    crypto_cfg = get_crypto_payment_config()
    recipient = _resolve_crypto_recipient(clean_rail, clean_network, crypto_cfg)

    order_id = f"cry_{uuid.uuid4().hex[:14]}"
    reference_code = f"OV-{uuid.uuid4().hex[:8].upper()}"
    now_iso = _utc_now_iso()
    meta = {
        "rail": clean_rail,
        "network": clean_network,
        "token_symbol": clean_token,
        "token_contract": token_info["contract"],
        "token_decimals": token_info["decimals"],
        "recipient": recipient,
        "reference_code": reference_code,
        "payer_email": (payer_email or "").strip(),
        "payer_wallet": (payer_wallet or "").strip(),
        "amount_usd": amount_usd,
        "fee_percent": 0,
    }

    init_platform_ops_tables()
    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO platform_checkout_sessions
               (id, tenant_id, mode, checkout_type, plan_tier, amount_cents, currency, status, checkout_url, stripe_session_id, metadata_json, created_at, updated_at)
               VALUES (?, ?, ?, 'crypto_subscription', ?, ?, ?, 'awaiting_payment', '', '', ?, ?, ?)""",
            (
                order_id,
                tenant_id,
                f"crypto_{clean_rail}",
                clean_plan,
                amount_cents,
                clean_token.lower(),
                json.dumps(meta),
                now_iso,
                now_iso,
            ),
        )
        _record_audit(
            db,
            tenant_id,
            "workspace_admin",
            "billing.crypto_order_created",
            order_id,
            {"rail": clean_rail, "network": clean_network, "token": clean_token, "amount_usd": amount_usd},
        )

    return {
        "status": "success",
        "order_id": order_id,
        "reference_code": reference_code,
        "tenant_id": tenant_id,
        "plan_tier": clean_plan,
        "plan_name": PLAN_CATALOG[clean_plan]["name"],
        "amount_cents": amount_cents,
        "amount_usd": amount_usd,
        "rail": clean_rail,
        "network": clean_network,
        "network_name": net_info["name"],
        "chain_id_hex": net_info["chain_id_hex"],
        "token_symbol": clean_token,
        "token_contract": token_info["contract"],
        "token_decimals": token_info["decimals"],
        "recipient": recipient,
        "fee_percent": 0,
    }


def _verify_evm_tx_onchain(network: str, tx_hash: str, recipient: str) -> tuple[bool, str]:
    net = CRYPTO_NETWORKS.get(network)
    if not net or not net.get("default_rpc"):
        return False, "No EVM RPC configured for this network."
    rpc_url = os.getenv(net["rpc_env"], "").strip() or net["default_rpc"]
    try:
        resp = httpx.post(
            rpc_url,
            json={"jsonrpc": "2.0", "id": 1, "method": "eth_getTransactionReceipt", "params": [tx_hash]},
            timeout=8.0,
        )
        body = resp.json() if resp.content else {}
    except Exception as exc:
        return False, f"EVM RPC unreachable: {exc}"

    result = body.get("result")
    if not isinstance(result, dict):
        return False, "Transaction receipt not indexed yet on-chain."
    if str(result.get("status") or "").lower() != "0x1":
        return False, "On-chain transaction reverted or failed."

    if recipient and recipient.startswith("0x"):
        target_hex = recipient.lower()
        target_topic = "0x" + ("0" * 24) + target_hex[2:]
        direct_to = str(result.get("to") or "").lower() == target_hex
        transfer_match = False
        for log in result.get("logs") or []:
            topics = [str(t).lower() for t in (log.get("topics") or [])]
            if len(topics) >= 3 and topics[0] == _ERC20_TRANSFER_TOPIC and topics[2] == target_topic:
                transfer_match = True
                break
        if not (direct_to or transfer_match):
            return False, "Transaction recipient does not match configured receiving wallet."
    return True, "Verified on EVM blockchain."


def _verify_solana_tx_onchain(tx_sig: str, recipient: str) -> tuple[bool, str]:
    rpc_url = os.getenv("CRYPTO_SOLANA_RPC_URL", "").strip() or CRYPTO_NETWORKS["solana"]["default_rpc"]
    try:
        resp = httpx.post(
            rpc_url,
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "getTransaction",
                "params": [tx_sig, {"encoding": "jsonParsed", "maxSupportedTransactionVersion": 0}],
            },
            timeout=8.0,
        )
        body = resp.json() if resp.content else {}
    except Exception as exc:
        return False, f"Solana RPC unreachable: {exc}"

    result = body.get("result")
    if not isinstance(result, dict):
        return False, "Solana transaction signature not found yet."
    if (result.get("meta") or {}).get("err") is not None:
        return False, "Solana transaction failed on-chain."
    if recipient:
        keys = []
        msg = (result.get("transaction") or {}).get("message") or {}
        for k in msg.get("accountKeys") or []:
            keys.append(k.get("pubkey") if isinstance(k, dict) else str(k))
        if keys and recipient not in keys:
            return False, "Solana transaction does not involve configured receiving wallet."
    return True, "Verified on Solana mainnet."


def verify_crypto_payment_submission(
    tenant_id: str,
    *,
    order_id: str,
    tx_hash: str,
    rail: str = "",
    network: str = "",
    payer_wallet: str = "",
    actor: str = "workspace_admin",
) -> dict[str, Any]:
    """Verify a submitted crypto tx hash / Binance Pay / RedotPay reference ID."""
    clean_tx = (tx_hash or "").strip()
    if len(clean_tx) < 8:
        raise HTTPException(400, "Enter a valid transaction hash or Binance/RedotPay Order ID.")

    init_platform_ops_tables()
    with DBConnectionContext() as db:
        row = db.execute(
            "SELECT id, tenant_id, plan_tier, amount_cents, status, metadata_json FROM platform_checkout_sessions WHERE id = ? AND tenant_id = ?",
            (order_id.strip(), tenant_id),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Crypto payment order not found for this workspace.")
        meta = json.loads(row["metadata_json"] or "{}")

        replay = db.execute(
            "SELECT id FROM platform_checkout_sessions WHERE stripe_session_id = ? AND status = 'verified' AND id != ?",
            (clean_tx, row["id"]),
        ).fetchone()
        if replay:
            raise HTTPException(409, "This transaction hash has already been redeemed.")

        eff_rail = (rail or meta.get("rail") or "metamask").strip().lower()
        eff_network = (network or meta.get("network") or "polygon").strip().lower()
        recipient = str(meta.get("recipient") or "")
        clean_plan = str(row["plan_tier"] or "premium").strip().lower()
        now_iso = _utc_now_iso()

        verified_on_chain = False
        detail_msg = ""

        if eff_network in {"polygon", "base", "bsc", "arbitrum"} and clean_tx.startswith("0x") and len(clean_tx) == 66:
            verified_on_chain, detail_msg = _verify_evm_tx_onchain(eff_network, clean_tx, recipient)
        elif eff_rail == "phantom" or eff_network == "solana":
            verified_on_chain, detail_msg = _verify_solana_tx_onchain(clean_tx, recipient)
        else:
            detail_msg = "Recorded transfer ID; awaiting 1-click owner confirmation or receipt sync."

        meta["tx_hash"] = clean_tx
        if payer_wallet:
            meta["payer_wallet"] = payer_wallet.strip()
        meta["verification_note"] = detail_msg

        if verified_on_chain:
            db.execute(
                "UPDATE platform_checkout_sessions SET status = 'verified', stripe_session_id = ?, metadata_json = ?, updated_at = ? WHERE id = ?",
                (clean_tx, json.dumps(meta), now_iso, row["id"]),
            )
            _upsert_tenant_entitlement(
                db,
                tenant_id,
                plan_tier=clean_plan,
                updated_by=f"crypto_{eff_rail}",
                now_iso=now_iso,
                payment_completed_at=now_iso,
                payment_method_id=f"crypto_{eff_rail}_{clean_tx[:10]}",
            )
            _record_audit(
                db,
                tenant_id,
                actor,
                "billing.crypto_payment_verified",
                row["id"],
                {"rail": eff_rail, "network": eff_network, "tx_hash": clean_tx, "fee_percent": 0},
            )
            return {
                "status": "success",
                "verified": True,
                "order_id": row["id"],
                "plan_tier": clean_plan,
                "plan_name": PLAN_CATALOG[clean_plan]["name"],
                "rail": eff_rail,
                "network": eff_network,
                "tx_hash": clean_tx,
                "fee_percent": 0,
                "message": f"0%-fee crypto payment verified on-chain. {PLAN_CATALOG[clean_plan]['name']} Plan activated!",
            }

        db.execute(
            "UPDATE platform_checkout_sessions SET status = 'pending_owner_confirmation', stripe_session_id = ?, metadata_json = ?, updated_at = ? WHERE id = ?",
            (clean_tx, json.dumps(meta), now_iso, row["id"]),
        )
        _record_audit(
            db,
            tenant_id,
            actor,
            "billing.crypto_payment_submitted",
            row["id"],
            {"rail": eff_rail, "network": eff_network, "tx_hash": clean_tx, "note": detail_msg},
        )

    return {
        "status": "pending_owner_confirmation",
        "verified": False,
        "order_id": order_id,
        "plan_tier": clean_plan,
        "rail": eff_rail,
        "network": eff_network,
        "tx_hash": clean_tx,
        "fee_percent": 0,
        "message": detail_msg,
    }


def confirm_crypto_payment_order(
    tenant_id: str,
    *,
    order_id: str,
    actor: str = "workspace_owner",
) -> dict[str, Any]:
    """Owner confirmation for UID / TRC-20 / Binance Pay / RedotPay transfers."""
    init_platform_ops_tables()
    now_iso = _utc_now_iso()
    with DBConnectionContext() as db:
        row = db.execute(
            "SELECT id, plan_tier, stripe_session_id, metadata_json FROM platform_checkout_sessions WHERE id = ? AND tenant_id = ?",
            (order_id.strip(), tenant_id),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Crypto payment order not found.")
        meta = json.loads(row["metadata_json"] or "{}")
        clean_plan = str(row["plan_tier"] or "premium").strip().lower()
        rail = str(meta.get("rail") or "binance_pay")
        tx_hash = str(row["stripe_session_id"] or meta.get("tx_hash") or order_id)

        db.execute(
            "UPDATE platform_checkout_sessions SET status = 'verified', updated_at = ? WHERE id = ?",
            (now_iso, row["id"]),
        )
        _upsert_tenant_entitlement(
            db,
            tenant_id,
            plan_tier=clean_plan,
            updated_by=f"crypto_{rail}_owner",
            now_iso=now_iso,
            payment_completed_at=now_iso,
            payment_method_id=f"crypto_{rail}_{tx_hash[:10]}",
        )
        _record_audit(
            db,
            tenant_id,
            actor,
            "billing.crypto_payment_confirmed",
            row["id"],
            {"rail": rail, "tx_hash": tx_hash, "fee_percent": 0},
        )

    return {
        "status": "success",
        "verified": True,
        "order_id": order_id,
        "plan_tier": clean_plan,
        "plan_name": PLAN_CATALOG[clean_plan]["name"],
        "fee_percent": 0,
        "message": f"Confirmed {rail} transfer. {PLAN_CATALOG[clean_plan]['name']} Plan activated with 0% fee.",
    }

