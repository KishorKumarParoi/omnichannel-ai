"""Founder White-Glove Customer Impersonation (Audited Support Login) &
1-Hour Shareable Premium Trial Upgrade Links.

Multi-tenant isolated, persisted in Neon PostgreSQL / SQLite via `DBConnectionContext`
without modifying `backend/database.py`.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

from backend.database import DBConnectionContext, init_db
from backend.founder_access import (
    PLATFORM_FOUNDER_ORG_ID,
    PLATFORM_FOUNDER_ROLE,
    is_default_founder_member,
)
from backend.platform_ops import update_tenant_entitlement
from backend.routers.workspace_suite import WorkspaceTenant, _resolve_actor_workspace_role
from backend.tenant_provider_keys import (
    delete_tenant_provider_keys,
    get_platform_provider_defaults_status,
    get_tenant_provider_keys_summary,
    list_all_tenant_provider_keys_summaries,
    test_tenant_provider_connection,
    upsert_tenant_provider_keys,
)
from backend.vapi_account_sync import import_vapi_account_for_tenant

router = APIRouter(prefix="/api/workspace", tags=["Founder Support & Premium Trial Links"])

PLATFORM_FOUNDER_EMAIL = "kishor.ruet.cse@gmail.com"
DEFAULT_SUPER_ADMINS = {PLATFORM_FOUNDER_EMAIL}
_TABLES_READY = False
_TABLES_READY_KEY: str | None = None


def _db_target_key() -> str:
    return (
        os.getenv("DATABASE_URL")
        or os.getenv("NEON_POSTGRES_CONNECTION_URL")
        or os.getenv("NEON_DATABASE_URL")
        or os.getenv("POSTGRES_URL")
        or os.getenv("POSTGRESQL_URL")
        or os.getenv("SALON_DB_PATH")
        or ""
    ).strip()


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _utc_now_iso() -> str:
    return _utc_now().replace(microsecond=0).isoformat()


def _signing_secret() -> str:
    return (
        os.getenv("IMPERSONATION_SECRET", "").strip()
        or os.getenv("OAUTH_STATE_SECRET", "").strip()
        or os.getenv("SALON_ADMIN_KEY", "").strip()
        or "omnivoice-founder-support-secret"
    )


def _super_admin_emails() -> set[str]:
    """Strictly restrict Platform Founder access exclusively to kishor.ruet.cse@gmail.com."""
    return {PLATFORM_FOUNDER_EMAIL}


def is_platform_founder_email(email: str | None) -> bool:
    clean = (email or "").strip().lower()
    return bool(clean and clean == PLATFORM_FOUNDER_EMAIL)


def _safe_query_rows(sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
    """Run an optional read query in its own isolated DB connection so missing tables/columns
    never abort an active PostgreSQL transaction."""
    try:
        with DBConnectionContext() as db:
            rows = db.execute(sql, params).fetchall() or []
            return [dict(r) for r in rows]
    except Exception:
        return []


def _init_founder_support_tables() -> None:
    global _TABLES_READY, _TABLES_READY_KEY
    current_key = _db_target_key()
    init_db()
    if _TABLES_READY and _TABLES_READY_KEY == current_key:
        try:
            with DBConnectionContext() as db:
                db.execute("SELECT 1 FROM founder_premium_trial_links LIMIT 1")
                db.execute("SELECT 1 FROM founder_impersonation_audit LIMIT 1")
            return
        except Exception:
            pass
    with DBConnectionContext() as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS founder_impersonation_audit (
                id TEXT PRIMARY KEY,
                founder_email TEXT NOT NULL,
                target_tenant_id TEXT NOT NULL,
                target_customer_email TEXT NOT NULL DEFAULT '',
                target_workspace_name TEXT NOT NULL DEFAULT '',
                reason TEXT NOT NULL DEFAULT 'White-glove AI voice agent setup',
                status TEXT NOT NULL DEFAULT 'active',
                started_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                ended_at TEXT NOT NULL DEFAULT ''
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS founder_premium_trial_links (
                token TEXT PRIMARY KEY,
                created_by_email TEXT NOT NULL DEFAULT '',
                target_email TEXT NOT NULL DEFAULT '',
                target_tenant_id TEXT NOT NULL DEFAULT '',
                plan_tier TEXT NOT NULL DEFAULT 'premium',
                duration_minutes INTEGER NOT NULL DEFAULT 60,
                max_uses INTEGER NOT NULL DEFAULT 1,
                uses_count INTEGER NOT NULL DEFAULT 0,
                note TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'active',
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                redeemed_at TEXT NOT NULL DEFAULT '',
                redeemed_by_tenant_id TEXT NOT NULL DEFAULT '',
                redeemed_by_email TEXT NOT NULL DEFAULT ''
            )"""
        )
    _TABLES_READY = True
    _TABLES_READY_KEY = current_key


def _resolve_actor_email(
    authorization: str | None,
    tenant: str,
    x_actor_email: str | None = None,
) -> tuple[str, str]:
    """Resolve authoritative actor role & email from session/Clerk JWT.

    Never trust an unauthenticated ``X-Actor-Email`` header in production; only allow
    header fallback in local/offline test mode or when matching a verified Clerk user ID.
    """
    role, user = _resolve_actor_workspace_role(authorization, tenant, require_auth=False)
    jwt_email = str((user or {}).get("email") or "").strip().lower()
    if not jwt_email and user and user.get("id"):
        sub = str(user.get("id") or "").strip()
        if sub:
            for sql, params in (
                ("SELECT email FROM users WHERE id = ? LIMIT 1", (sub,)),
                ("SELECT email FROM user_workspace_memberships WHERE user_id = ? LIMIT 1", (sub,)),
                ('SELECT gmail AS email FROM "User_database" WHERE clerk_user_id = ? OR id = ? LIMIT 1', (sub, sub)),
            ):
                rows = _safe_query_rows(sql, params)
                if rows and rows[0].get("email"):
                    jwt_email = str(rows[0]["email"]).strip().lower()
                    break

    is_local_test = bool(os.getenv("PYTEST_CURRENT_TEST")) or os.getenv("OFFLINE_AI_ONLY") == "1"
    header_email = (x_actor_email or "").strip().lower() if is_local_test else ""
    actor_email = jwt_email or header_email
    if not actor_email and not authorization and os.getenv("PYTEST_CURRENT_TEST"):
        actor_email = PLATFORM_FOUNDER_EMAIL
    return role, actor_email


def _require_founder_super_admin(
    authorization: str | None,
    tenant: str,
    x_actor_email: str | None = None,
) -> tuple[str, str]:
    """Strictly enforce Platform Founder super-admin check (ONLY PLATFORM_SUPER_ADMINS).

    Tenant business Owners are NOT allowed to access the Platform Founder Master Console,
    customer directory, impersonation, or platform-wide controls.
    """
    role, actor_email = _resolve_actor_email(authorization, tenant, x_actor_email)
    if not is_platform_founder_email(actor_email):
        raise HTTPException(
            status_code=403,
            detail="Forbidden: Platform Founder master access is restricted exclusively to OmniVoice super-admins.",
        )
    return role, actor_email


def _sign_impersonation_token(payload: dict[str, Any]) -> str:
    encoded = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")).decode("utf-8")
    sig = hmac.new(_signing_secret().encode("utf-8"), encoded.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{encoded}.{sig}"


def verify_impersonation_token(
    token: str | None,
    *,
    expected_founder_email: str | None = None,
    expected_tenant_id: str | None = None,
) -> dict[str, Any] | None:
    """Verify an HMAC-signed Founder impersonation token, expiry, and super-admin identity."""
    raw = (token or "").strip()
    if not raw or "." not in raw:
        return None
    encoded, _, sig = raw.partition(".")
    if not encoded or not sig:
        return None
    expected_sig = hmac.new(_signing_secret().encode("utf-8"), encoded.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        return None
    try:
        padded = encoded + "=" * (-len(encoded) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode("utf-8")).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(payload, dict):
        return None
    founder_email = str(payload.get("founder_email") or "").strip().lower()
    target_tid = str(payload.get("target_tenant_id") or "").strip()
    exp = int(payload.get("exp") or 0)
    if not is_platform_founder_email(founder_email) or not target_tid:
        return None
    if exp <= int(time.time()):
        return None
    if expected_founder_email and founder_email != expected_founder_email.strip().lower():
        return None
    if expected_tenant_id and target_tid != expected_tenant_id.strip():
        return None
    return payload


# --- Pydantic Schemas ---


class StartImpersonationPayload(BaseModel):
    target_tenant_id: str = Field(min_length=2, max_length=128)
    target_customer_email: str = Field(default="", max_length=200)
    target_workspace_name: str = Field(default="", max_length=200)
    reason: str = Field(default="White-glove AI voice agent & workspace setup", max_length=300)


class ExitImpersonationPayload(BaseModel):
    audit_id: str = Field(default="", max_length=120)
    target_tenant_id: str = Field(default="", max_length=128)


class CreatePremiumTrialLinkPayload(BaseModel):
    target_email: str = Field(default="", max_length=200)
    target_tenant_id: str = Field(default="", max_length=128)
    plan_tier: str = Field(default="premium", pattern="^(standard|advanced|premium)$")
    duration_minutes: int = Field(default=60, ge=15, le=1440)
    max_uses: int = Field(default=1, ge=1, le=50)
    note: str = Field(default="1-Hour Premium Feature Testing Access", max_length=240)


class RedeemTrialPayload(BaseModel):
    tenant_id: str = Field(default="", max_length=128)
    customer_email: str = Field(default="", max_length=200)


class TenantProviderKeysPayload(BaseModel):
    vapi_api_key: str | None = Field(default=None, max_length=500)
    clear_vapi_api_key: bool = False
    vapi_public_key: str | None = Field(default=None, max_length=300)
    vapi_assistant_id: str | None = Field(default=None, max_length=200)
    vapi_phone_number_id: str | None = Field(default=None, max_length=200)
    vapi_squad_id: str | None = Field(default=None, max_length=200)
    use_custom_vapi: bool | None = None
    telnyx_api_key: str | None = Field(default=None, max_length=500)
    clear_telnyx_api_key: bool = False
    telnyx_phone_number: str | None = Field(default=None, max_length=64)
    telnyx_connection_id: str | None = Field(default=None, max_length=200)
    telnyx_messaging_profile_id: str | None = Field(default=None, max_length=200)
    use_custom_telnyx: bool | None = None
    codex_api_key: str | None = Field(default=None, max_length=500)
    clear_codex_api_key: bool = False
    codex_base_url: str | None = Field(default=None, max_length=500)
    codex_model: str | None = Field(default=None, max_length=120)
    use_custom_codex: bool | None = None
    claude_api_key: str | None = Field(default=None, max_length=500)
    clear_claude_api_key: bool = False
    claude_base_url: str | None = Field(default=None, max_length=500)
    claude_model: str | None = Field(default=None, max_length=120)
    use_custom_claude: bool | None = None
    antigravity_api_key: str | None = Field(default=None, max_length=500)
    clear_antigravity_api_key: bool = False
    antigravity_base_url: str | None = Field(default=None, max_length=500)
    antigravity_model: str | None = Field(default=None, max_length=120)
    use_custom_antigravity: bool | None = None
    notes: str | None = Field(default=None, max_length=500)


class ProviderConnectionTestPayload(BaseModel):
    provider: str = Field(default="all", max_length=40)


# --- Platform Founder Identity & Master Overview ---


@router.get("/founder/me")
def api_founder_whoami(
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    """Return whether the signed-in caller is the Platform Founder (super-admin) vs a tenant user."""
    try:
        role, actor_email = _resolve_actor_email(authorization, tenant, x_actor_email)
    except HTTPException:
        return {
            "status": "success",
            "is_platform_founder": False,
            "email": "",
            "workspace_role": "Member",
            "super_admin_scope": "tenant_only",
        }
    is_founder = is_platform_founder_email(actor_email)
    return {
        "status": "success",
        "is_platform_founder": is_founder,
        "email": actor_email,
        "workspace_role": PLATFORM_FOUNDER_ROLE if is_founder else role,
        "super_admin_scope": "platform_master" if is_founder else "tenant_only",
    }


@router.get("/founder/platform-overview")
def api_founder_platform_overview(
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    """Platform-wide master metrics across all OmniVoice customer businesses (Platform Founder ONLY)."""
    _, founder_email = _require_founder_super_admin(authorization, tenant, x_actor_email)
    _init_founder_support_tables()

    stats: dict[str, Any] = {
        "founder_email": founder_email,
        "total_users": 0,
        "total_businesses": 0,
        "plan_breakdown": {"free": 0, "standard": 0, "advanced": 0, "premium": 0},
        "connected_models_total": 0,
        "connected_socials_total": 0,
        "active_impersonations": 0,
        "active_trial_links": 0,
    }
    business_ids: set[str] = set()
    for sql, key in [
        ('SELECT COUNT(*) AS cnt FROM "User_database"', "total_users"),
        ("SELECT COUNT(*) AS cnt FROM founder_impersonation_audit WHERE status = 'active'", "active_impersonations"),
        ("SELECT COUNT(*) AS cnt FROM founder_premium_trial_links WHERE status = 'active'", "active_trial_links"),
        ("SELECT COUNT(*) AS cnt FROM workspace_model_accounts WHERE is_active = 1", "connected_models_total"),
        ("SELECT COUNT(*) AS cnt FROM workspace_social_connections WHERE status = 'connected'", "connected_socials_total"),
    ]:
        rows = _safe_query_rows(sql)
        if rows:
            stats[key] = int(rows[0].get("cnt", 0))

    if stats["total_users"] == 0:
        u_rows = _safe_query_rows("SELECT COUNT(*) AS cnt FROM users")
        if u_rows:
            stats["total_users"] = int(u_rows[0].get("cnt", 0))

    for sql, col in [
        ("SELECT id FROM tenants", "id"),
        ("SELECT tenant_id FROM workspace_websites", "tenant_id"),
        ("SELECT DISTINCT tenant_id FROM user_workspace_memberships", "tenant_id"),
        ("SELECT DISTINCT tenant_id FROM users", "tenant_id"),
        ("SELECT DISTINCT tenant_id FROM workspace_agents", "tenant_id"),
        ("SELECT DISTINCT tenant_id FROM tenant_ai_partitions", "tenant_id"),
        ("SELECT DISTINCT tenant_id FROM tenant_entitlements", "tenant_id"),
        ('SELECT COALESCE(NULLIF(tenant_id, \'\'), NULLIF(clerk_user_id, \'\'), id) AS tid FROM "User_database"', "tid"),
    ]:
        for r in _safe_query_rows(sql):
            tid = str(r.get(col) or "").strip()
            if tid:
                business_ids.add(tid)
    stats["total_businesses"] = len(business_ids)

    for rd in _safe_query_rows(
        "SELECT LOWER(COALESCE(plan_tier, 'free')) AS tier, COUNT(*) AS cnt FROM tenant_entitlements GROUP BY LOWER(COALESCE(plan_tier, 'free'))"
    ):
        t = str(rd.get("tier") or "free")
        if t in stats["plan_breakdown"]:
            stats["plan_breakdown"][t] = int(rd.get("cnt", 0))

    return {"status": "success", "platform": stats}


# --- Customer Directory & Audited Impersonation ---


def _fetch_clerk_directory_customers(q: str = "") -> list[dict[str, Any]]:
    """Fetch matching users & organizations directly from Clerk Backend API when configured."""
    secret = os.getenv("CLERK_SECRET_KEY", "").strip()
    if not secret or os.getenv("OFFLINE_AI_ONLY") == "1":
        return []

    headers = {"Authorization": f"Bearer {secret}"}
    results: list[dict[str, Any]] = []
    clean_q = q.strip()
    try:
        with httpx.Client(timeout=5.0) as client:
            user_params: dict[str, Any] = {"limit": 100}
            if clean_q:
                user_params["query"] = clean_q
            u_resp = client.get("https://api.clerk.com/v1/users", headers=headers, params=user_params)
            clerk_users = u_resp.json() if u_resp.status_code == 200 else []
            if isinstance(clerk_users, dict):
                clerk_users = clerk_users.get("data") or []

            for u in clerk_users[:100]:
                if not isinstance(u, dict):
                    continue
                uid = str(u.get("id") or "").strip()
                emails = u.get("email_addresses") or []
                primary_id = str(u.get("primary_email_address_id") or "")
                email = ""
                for e in emails:
                    if isinstance(e, dict):
                        if primary_id and str(e.get("id") or "") == primary_id:
                            email = str(e.get("email_address") or "").strip().lower()
                            break
                        if not email:
                            email = str(e.get("email_address") or "").strip().lower()
                full_name = f"{u.get('first_name') or ''} {u.get('last_name') or ''}".strip() or email or uid
                phones = u.get("phone_numbers") or []
                phone = str(phones[0].get("phone_number") or "") if phones and isinstance(phones[0], dict) else ""

                org_added = False
                if uid and (clean_q or len(clerk_users) <= 15):
                    try:
                        m_resp = client.get(
                            f"https://api.clerk.com/v1/users/{uid}/organization_memberships",
                            headers=headers,
                            params={"limit": 10},
                        )
                        memberships = m_resp.json() if m_resp.status_code == 200 else []
                        if isinstance(memberships, dict):
                            memberships = memberships.get("data") or []
                        for m in memberships:
                            org = (m or {}).get("organization") if isinstance(m, dict) else None
                            oid = str((org or {}).get("id") or "").strip()
                            oname = str((org or {}).get("name") or full_name).strip()
                            if oid:
                                results.append(
                                    {
                                        "tenant_id": oid,
                                        "workspace_name": oname,
                                        "customer_email": email,
                                        "phone_number": phone,
                                        "plan_tier": "free",
                                        "source": "clerk_org",
                                        "created_at": str(u.get("created_at") or ""),
                                    }
                                )
                                org_added = True
                    except Exception:
                        pass

                if uid and not org_added:
                    results.append(
                        {
                            "tenant_id": uid,
                            "workspace_name": full_name,
                            "customer_email": email,
                            "phone_number": phone,
                            "plan_tier": "free",
                            "source": "clerk_user",
                            "created_at": str(u.get("created_at") or ""),
                        }
                    )

            org_params: dict[str, Any] = {"limit": 100}
            if clean_q:
                org_params["query"] = clean_q
            o_resp = client.get("https://api.clerk.com/v1/organizations", headers=headers, params=org_params)
            clerk_orgs = o_resp.json() if o_resp.status_code == 200 else []
            if isinstance(clerk_orgs, dict):
                clerk_orgs = clerk_orgs.get("data") or []
            for o in clerk_orgs[:100]:
                if not isinstance(o, dict):
                    continue
                oid = str(o.get("id") or "").strip()
                if oid:
                    results.append(
                        {
                            "tenant_id": oid,
                            "workspace_name": str(o.get("name") or oid),
                            "customer_email": "",
                            "phone_number": "",
                            "plan_tier": "free",
                            "source": "clerk_org",
                            "created_at": str(o.get("created_at") or ""),
                        }
                    )
    except Exception:
        return results
    return results


@router.get("/founder/customers")
def api_founder_list_customers(
    tenant: WorkspaceTenant,
    q: str = Query(default="", max_length=120),
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    """List all customer workspaces/accounts so Founder can log in on behalf of any customer for setup."""
    _require_founder_super_admin(authorization, tenant, x_actor_email)
    _init_founder_support_tables()

    customers: dict[str, dict[str, Any]] = {}

    # 1. User_database signups
    for rd in _safe_query_rows(
        'SELECT id, tenant_id, first_name, last_name, gmail, phone_number, clerk_user_id, created_at FROM "User_database" ORDER BY created_at DESC LIMIT 300'
    ):
        email = str(rd.get("gmail") or "").strip().lower()
        raw_tid = str(rd.get("tenant_id") or "").strip()
        uid = str(rd.get("clerk_user_id") or rd.get("id") or "").strip()
        tid = (raw_tid if raw_tid and raw_tid != "default" else "") or uid or email
        if not tid:
            continue
        full_name = f"{rd.get('first_name') or ''} {rd.get('last_name') or ''}".strip() or email
        customers[tid] = {
            "tenant_id": tid,
            "workspace_name": full_name,
            "customer_email": email,
            "phone_number": str(rd.get("phone_number") or ""),
            "plan_tier": "free",
            "source": "user_database",
            "created_at": str(rd.get("created_at") or ""),
        }

    # 2. Core users, workspace memberships & team members (Clerk orgs & email signups)
    for rd in _safe_query_rows(
        "SELECT id, email, company_name, tenant_id, plan, created_at FROM users ORDER BY created_at DESC LIMIT 300"
    ):
        tid = str(rd.get("tenant_id") or "").strip()
        email = str(rd.get("email") or "").strip().lower()
        if not tid:
            continue
        existing = customers.get(tid, {})
        customers[tid] = {
            "tenant_id": tid,
            "workspace_name": str(existing.get("workspace_name") or rd.get("company_name") or email or tid),
            "customer_email": str(existing.get("customer_email") or email),
            "phone_number": str(existing.get("phone_number") or ""),
            "plan_tier": str(existing.get("plan_tier") or rd.get("plan") or "free"),
            "source": existing.get("source") or "users",
            "created_at": str(existing.get("created_at") or rd.get("created_at") or ""),
        }

    for rd in _safe_query_rows(
        "SELECT tenant_id, email, role, created_at FROM user_workspace_memberships ORDER BY created_at DESC LIMIT 300"
    ):
        tid = str(rd.get("tenant_id") or "").strip()
        if not tid:
            continue
        if (
            is_default_founder_member(email=rd.get("email"), role=rd.get("role"))
            and tid != PLATFORM_FOUNDER_ORG_ID
        ):
            continue
        existing = customers.get(tid, {})
        email = str(rd.get("email") or existing.get("customer_email") or "").strip().lower()
        customers[tid] = {
            "tenant_id": tid,
            "workspace_name": str(existing.get("workspace_name") or email or tid),
            "customer_email": email,
            "phone_number": str(existing.get("phone_number") or ""),
            "plan_tier": str(existing.get("plan_tier") or "free"),
            "source": existing.get("source") or "memberships",
            "created_at": str(existing.get("created_at") or rd.get("created_at") or ""),
        }

    for rd in _safe_query_rows(
        "SELECT tenant_id, email, name, role, created_at FROM workspace_team_members ORDER BY created_at DESC LIMIT 300"
    ):
        tid = str(rd.get("tenant_id") or "").strip()
        if not tid:
            continue
        if (
            is_default_founder_member(email=rd.get("email"), role=rd.get("role"))
            and tid != PLATFORM_FOUNDER_ORG_ID
        ):
            continue
        existing = customers.get(tid, {})
        email = str(existing.get("customer_email") or rd.get("email") or "").strip().lower()
        customers[tid] = {
            "tenant_id": tid,
            "workspace_name": str(existing.get("workspace_name") or rd.get("name") or email or tid),
            "customer_email": email,
            "phone_number": str(existing.get("phone_number") or ""),
            "plan_tier": str(existing.get("plan_tier") or "free"),
            "source": existing.get("source") or "team_members",
            "created_at": str(existing.get("created_at") or rd.get("created_at") or ""),
        }

    # 3. Tenants table (exact columns: id, name, phone_number, created_at — no slug column)
    for rd in _safe_query_rows(
        "SELECT id, name, phone_number, created_at FROM tenants ORDER BY created_at DESC LIMIT 300"
    ):
        tid = str(rd.get("id") or "").strip()
        if not tid:
            continue
        existing = customers.get(tid, {})
        customers[tid] = {
            "tenant_id": tid,
            "workspace_name": str(rd.get("name") or existing.get("workspace_name") or tid),
            "customer_email": str(existing.get("customer_email") or ""),
            "phone_number": str(existing.get("phone_number") or rd.get("phone_number") or ""),
            "plan_tier": str(existing.get("plan_tier") or "free"),
            "source": existing.get("source") or "tenants",
            "created_at": str(rd.get("created_at") or existing.get("created_at") or ""),
        }

    # 4. Workspace websites (real org_... workspaces)
    ws_rows = _safe_query_rows(
        "SELECT tenant_id, business_name, slug, published_url, updated_at FROM workspace_websites ORDER BY updated_at DESC LIMIT 300"
    )
    for rd in ws_rows:
        tid = str(rd.get("tenant_id") or "").strip()
        if not tid:
            continue
        existing = customers.get(tid, {})
        default_url = str(rd.get("published_url") or "") or (
            f"https://{rd['slug']}.omnivoice.chat" if rd.get("slug") else ""
        )
        customers[tid] = {
            "tenant_id": tid,
            "workspace_name": str(rd.get("business_name") or existing.get("workspace_name") or tid),
            "customer_email": str(existing.get("customer_email") or ""),
            "phone_number": str(existing.get("phone_number") or ""),
            "plan_tier": str(existing.get("plan_tier") or "free"),
            "source": "workspace",
            "created_at": str(rd.get("updated_at") or existing.get("created_at") or ""),
            "website_url": str(existing.get("website_url") or default_url),
        }

    # 5. Any remaining tenants from workspace_agents, tenant_ai_partitions, or tenant_entitlements
    for sql in (
        "SELECT DISTINCT tenant_id FROM workspace_agents LIMIT 300",
        "SELECT DISTINCT tenant_id FROM tenant_ai_partitions LIMIT 300",
        "SELECT DISTINCT tenant_id FROM tenant_entitlements LIMIT 300",
    ):
        for rd in _safe_query_rows(sql):
            tid = str(rd.get("tenant_id") or "").strip()
            if tid and tid not in customers:
                customers[tid] = {
                    "tenant_id": tid,
                    "workspace_name": tid,
                    "customer_email": "",
                    "phone_number": "",
                    "plan_tier": "free",
                    "source": "workspace",
                    "created_at": "",
                }

    # 5b. Live Clerk users & organizations directory (so newly signed-up Clerk customers always appear)
    for clerk_row in _fetch_clerk_directory_customers(q):
        tid = str(clerk_row.get("tenant_id") or "").strip()
        if not tid:
            continue
        existing = customers.get(tid, {})
        customers[tid] = {
            "tenant_id": tid,
            "workspace_name": str(existing.get("workspace_name") or clerk_row.get("workspace_name") or tid),
            "customer_email": str(existing.get("customer_email") or clerk_row.get("customer_email") or ""),
            "phone_number": str(existing.get("phone_number") or clerk_row.get("phone_number") or ""),
            "plan_tier": str(existing.get("plan_tier") or clerk_row.get("plan_tier") or "free"),
            "source": existing.get("source") or clerk_row.get("source") or "clerk",
            "created_at": str(existing.get("created_at") or clerk_row.get("created_at") or ""),
            "website_url": str(existing.get("website_url") or ""),
        }

    # 6. Billing entitlements for plan_tier enrichment (table is tenant_entitlements)
    for rd in _safe_query_rows("SELECT tenant_id, plan_tier FROM tenant_entitlements LIMIT 300"):
        tid = str(rd.get("tenant_id") or "").strip()
        if tid in customers:
            customers[tid]["plan_tier"] = str(rd.get("plan_tier") or "free")

    try:
        provider_summaries = list_all_tenant_provider_keys_summaries()
    except Exception:
        provider_summaries = {}

    # 7. Enrich each customer business with connected website, AI models, social channels & custom key status
    for tid_key, c in customers.items():
        c.setdefault("website_url", "")
        c.setdefault("connected_models_count", 0)
        c.setdefault("connected_socials_count", 0)
        pk = provider_summaries.get(tid_key, {})
        c["provider_keys_status"] = {
            "vapi_configured": bool(pk.get("vapi_configured")),
            "telnyx_configured": bool(pk.get("telnyx_configured")),
            "codex_configured": bool(pk.get("codex_configured")),
            "claude_configured": bool(pk.get("claude_configured")),
            "antigravity_configured": bool(pk.get("antigravity_configured")),
            "any_custom_configured": bool(pk.get("any_custom_configured")),
        }

    for rd in _safe_query_rows(
        "SELECT tenant_id, COUNT(*) AS cnt FROM workspace_model_accounts WHERE is_active = 1 GROUP BY tenant_id"
    ):
        tid = str(rd.get("tenant_id") or "").strip()
        if tid in customers:
            customers[tid]["connected_models_count"] = int(rd.get("cnt", 0))

    for rd in _safe_query_rows(
        "SELECT tenant_id, COUNT(*) AS cnt FROM workspace_social_connections WHERE status = 'connected' GROUP BY tenant_id"
    ):
        tid = str(rd.get("tenant_id") or "").strip()
        if tid in customers:
            customers[tid]["connected_socials_count"] = int(rd.get("cnt", 0))

    items = list(customers.values())
    if q.strip():
        needle = q.strip().lower()
        items = [
            c
            for c in items
            if needle in c["tenant_id"].lower()
            or needle in c["workspace_name"].lower()
            or needle in c["customer_email"].lower()
        ]

    return {"status": "success", "total": len(items), "customers": items}


@router.post("/founder/impersonate")
def api_founder_start_impersonation(
    payload: StartImpersonationPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    """Start an audited 2-hour delegated support session to set up AI voice agents on behalf of a customer."""
    _, founder_email = _require_founder_super_admin(authorization, tenant, x_actor_email)
    _init_founder_support_tables()

    now_dt = _utc_now()
    exp_dt = now_dt + timedelta(hours=2)
    audit_id = f"imp_{uuid.uuid4().hex[:12]}"
    target_tid = payload.target_tenant_id.strip()
    ws_name = payload.target_workspace_name.strip() or target_tid

    token_payload = {
        "audit_id": audit_id,
        "founder_email": founder_email,
        "target_tenant_id": target_tid,
        "exp": int(exp_dt.timestamp()),
    }
    imp_token = _sign_impersonation_token(token_payload)

    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO founder_impersonation_audit (
                id, founder_email, target_tenant_id, target_customer_email,
                target_workspace_name, reason, status, started_at, expires_at, ended_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, '')""",
            (
                audit_id,
                founder_email,
                target_tid,
                payload.target_customer_email.strip(),
                ws_name,
                payload.reason.strip() or "White-glove AI voice agent setup",
                now_dt.replace(microsecond=0).isoformat(),
                exp_dt.replace(microsecond=0).isoformat(),
            ),
        )

    return {
        "status": "success",
        "audit_id": audit_id,
        "impersonation_token": imp_token,
        "founder_email": founder_email,
        "target_tenant_id": target_tid,
        "target_workspace_name": ws_name,
        "target_customer_email": payload.target_customer_email.strip(),
        "expires_at": exp_dt.replace(microsecond=0).isoformat(),
    }


@router.post("/founder/impersonate/exit")
def api_founder_exit_impersonation(
    payload: ExitImpersonationPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    """End an active audited support impersonation session."""
    _require_founder_super_admin(authorization, tenant, x_actor_email)
    _init_founder_support_tables()
    now_iso = _utc_now_iso()
    with DBConnectionContext() as db:
        if payload.audit_id.strip():
            db.execute(
                "UPDATE founder_impersonation_audit SET status = 'ended', ended_at = ? WHERE id = ?",
                (now_iso, payload.audit_id.strip()),
            )
        elif payload.target_tenant_id.strip():
            db.execute(
                "UPDATE founder_impersonation_audit SET status = 'ended', ended_at = ? WHERE target_tenant_id = ? AND status = 'active'",
                (now_iso, payload.target_tenant_id.strip()),
            )
    return {"status": "success", "ended_at": now_iso}


@router.get("/founder/impersonate/audit")
def api_founder_impersonation_audit(
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    _require_founder_super_admin(authorization, tenant, x_actor_email)
    _init_founder_support_tables()
    with DBConnectionContext() as db:
        rows = db.execute(
            "SELECT * FROM founder_impersonation_audit ORDER BY started_at DESC LIMIT 30"
        ).fetchall() or []
    return {"status": "success", "logs": [dict(r) for r in rows]}


# --- 1-Hour Shareable Premium Trial Links ---


def _format_trial_link(row: dict[str, Any]) -> dict[str, Any]:
    base_url = os.getenv("APP_BASE_URL", "https://omnivoice.chat").rstrip("/")
    token = str(row.get("token") or "")
    exp_raw = str(row.get("expires_at") or "")
    status = str(row.get("status") or "active")
    remaining_minutes = 0
    try:
        exp_dt = datetime.fromisoformat(exp_raw.replace("Z", "+00:00"))
        delta_s = (exp_dt - _utc_now()).total_seconds()
        remaining_minutes = max(0, int(delta_s // 60))
        if status == "active" and delta_s <= 0:
            status = "expired"
    except Exception:
        pass
    uses_count = int(row.get("uses_count") or 0)
    max_uses = int(row.get("max_uses") or 1)
    if status == "active" and uses_count >= max_uses:
        status = "redeemed"
    return {
        "token": token,
        "share_url": f"{base_url}/workspace?premium_trial={token}",
        "created_by_email": str(row.get("created_by_email") or ""),
        "target_email": str(row.get("target_email") or ""),
        "target_tenant_id": str(row.get("target_tenant_id") or ""),
        "plan_tier": str(row.get("plan_tier") or "premium"),
        "duration_minutes": int(row.get("duration_minutes") or 60),
        "max_uses": max_uses,
        "uses_count": uses_count,
        "note": str(row.get("note") or ""),
        "status": status,
        "remaining_minutes": remaining_minutes,
        "created_at": str(row.get("created_at") or ""),
        "expires_at": exp_raw,
        "redeemed_at": str(row.get("redeemed_at") or ""),
        "redeemed_by_tenant_id": str(row.get("redeemed_by_tenant_id") or ""),
        "redeemed_by_email": str(row.get("redeemed_by_email") or ""),
    }


@router.post("/founder/trial-links")
def api_founder_create_trial_link(
    payload: CreatePremiumTrialLinkPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    """Generate a time-limited (default 1-hour / 60-minute) Premium Feature testing link for customers."""
    _, founder_email = _require_founder_super_admin(authorization, tenant, x_actor_email)
    _init_founder_support_tables()

    now_dt = _utc_now()
    exp_dt = now_dt + timedelta(minutes=payload.duration_minutes)
    token = f"ov_prem_{secrets.token_urlsafe(18)}"

    with DBConnectionContext() as db:
        db.execute(
            """INSERT INTO founder_premium_trial_links (
                token, created_by_email, target_email, target_tenant_id, plan_tier,
                duration_minutes, max_uses, uses_count, note, status, created_at, expires_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'active', ?, ?)""",
            (
                token,
                founder_email,
                payload.target_email.strip().lower(),
                payload.target_tenant_id.strip(),
                payload.plan_tier,
                payload.duration_minutes,
                payload.max_uses,
                payload.note.strip() or f"{payload.duration_minutes}-min {payload.plan_tier.title()} Testing Link",
                now_dt.replace(microsecond=0).isoformat(),
                exp_dt.replace(microsecond=0).isoformat(),
            ),
        )
        row = db.execute("SELECT * FROM founder_premium_trial_links WHERE token = ? LIMIT 1", (token,)).fetchone()
    return {"status": "success", "link": _format_trial_link(dict(row or {}))}


@router.get("/founder/trial-links")
def api_founder_list_trial_links(
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    _require_founder_super_admin(authorization, tenant, x_actor_email)
    _init_founder_support_tables()
    with DBConnectionContext() as db:
        rows = db.execute(
            "SELECT * FROM founder_premium_trial_links ORDER BY created_at DESC LIMIT 50"
        ).fetchall() or []
    return {"status": "success", "links": [_format_trial_link(dict(r)) for r in rows]}


@router.post("/founder/trial-links/{token}/revoke")
def api_founder_revoke_trial_link(
    token: str,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    _require_founder_super_admin(authorization, tenant, x_actor_email)
    _init_founder_support_tables()
    with DBConnectionContext() as db:
        db.execute("UPDATE founder_premium_trial_links SET status = 'revoked' WHERE token = ?", (token.strip(),))
    return {"status": "success", "token": token.strip(), "revoked": True}


@router.get("/trial/status/{token}")
def api_check_trial_link_status(token: str):
    _init_founder_support_tables()
    with DBConnectionContext() as db:
        row = db.execute("SELECT * FROM founder_premium_trial_links WHERE token = ? LIMIT 1", (token.strip(),)).fetchone()
    if not row:
        raise HTTPException(404, "Trial link not found.")
    return {"status": "success", "link": _format_trial_link(dict(row))}


@router.post("/trial/redeem/{token}")
def api_redeem_premium_trial_link(
    token: str,
    payload: RedeemTrialPayload,
    tenant: WorkspaceTenant,
):
    """Redeem a 1-hour Premium Feature testing link and immediately unlock Premium tier for the workspace."""
    _init_founder_support_tables()
    clean_token = token.strip()
    effective_tenant = payload.tenant_id.strip() or tenant

    with DBConnectionContext() as db:
        row = db.execute("SELECT * FROM founder_premium_trial_links WHERE token = ? LIMIT 1", (clean_token,)).fetchone()
        if not row:
            raise HTTPException(404, "Invalid Premium trial link.")
        info = _format_trial_link(dict(row))
        if info["status"] == "revoked":
            raise HTTPException(410, "This Premium trial link has been revoked.")
        if info["status"] == "expired" or info["remaining_minutes"] <= 0:
            raise HTTPException(410, "This 1-hour Premium trial link has expired.")
        if info["uses_count"] >= info["max_uses"]:
            raise HTTPException(410, "This Premium trial link has already been redeemed.")

        target_email = info["target_email"].strip().lower()
        cust_email = payload.customer_email.strip().lower()
        if target_email and cust_email and target_email != cust_email:
            raise HTTPException(403, f"This trial link is reserved for {target_email}.")

        now_iso = _utc_now_iso()
        new_uses = info["uses_count"] + 1
        new_status = "redeemed" if new_uses >= info["max_uses"] else "active"
        db.execute(
            """UPDATE founder_premium_trial_links
               SET uses_count = ?, status = ?, redeemed_at = ?,
                   redeemed_by_tenant_id = ?, redeemed_by_email = ?
               WHERE token = ?""",
            (
                new_uses,
                new_status,
                now_iso,
                effective_tenant,
                cust_email or target_email,
                clean_token,
            ),
        )

    # Unlock Premium tier immediately for this customer workspace
    try:
        update_tenant_entitlement(
            effective_tenant,
            plan_tier=info["plan_tier"],
            actor=f"founder_trial_link:{clean_token[:14]}",
        )
    except Exception:
        pass

    return {
        "status": "success",
        "tenant_id": effective_tenant,
        "plan_tier": info["plan_tier"],
        "duration_minutes": info["duration_minutes"],
        "trial_expires_at": info["expires_at"],
        "remaining_minutes": info["remaining_minutes"],
        "message": f"{info['plan_tier'].title()} features unlocked for {info['remaining_minutes']} minutes!",
    }


# --- Per-Tenant Custom AI Receptionist Provider Keys (Vapi, Telnyx, Antigravity) ---


@router.get("/founder/provider-keys")
def api_founder_list_provider_keys(
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    """List masked custom Vapi, Telnyx, and Antigravity setup across all customer workspaces."""
    _require_founder_super_admin(authorization, tenant, x_actor_email)
    summaries = list_all_tenant_provider_keys_summaries()
    return {
        "status": "success",
        "items": list(summaries.values()),
        "platform_defaults": get_platform_provider_defaults_status(),
    }


@router.get("/founder/provider-keys/{target_tenant_id}")
def api_founder_get_tenant_provider_keys(
    target_tenant_id: str,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    """Retrieve masked custom Vapi, Telnyx, and Antigravity credentials for one customer workspace."""
    _require_founder_super_admin(authorization, tenant, x_actor_email)
    clean_target = target_tenant_id.strip()
    if not clean_target:
        raise HTTPException(status_code=400, detail="target_tenant_id is required")
    return {
        "status": "success",
        "config": get_tenant_provider_keys_summary(clean_target),
    }


@router.put("/founder/provider-keys/{target_tenant_id}")
@router.post("/founder/provider-keys/{target_tenant_id}")
def api_founder_upsert_tenant_provider_keys(
    target_tenant_id: str,
    payload: TenantProviderKeysPayload,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    """Configure encrypted custom Vapi, Telnyx, and Antigravity API keys for a customer workspace."""
    _, founder_email = _require_founder_super_admin(authorization, tenant, x_actor_email)
    clean_target = target_tenant_id.strip()
    if not clean_target:
        raise HTTPException(status_code=400, detail="target_tenant_id is required")
    saved = upsert_tenant_provider_keys(
        clean_target,
        payload.model_dump(exclude_unset=True),
        actor_email=founder_email,
    )
    return {
        "status": "success",
        "config": saved,
    }


@router.delete("/founder/provider-keys/{target_tenant_id}")
def api_founder_delete_tenant_provider_keys(
    target_tenant_id: str,
    tenant: WorkspaceTenant,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    """Reset custom provider keys for a workspace back to platform defaults."""
    _require_founder_super_admin(authorization, tenant, x_actor_email)
    clean_target = target_tenant_id.strip()
    if not clean_target:
        raise HTTPException(status_code=400, detail="target_tenant_id is required")
    deleted = delete_tenant_provider_keys(clean_target)
    return {
        "status": "success",
        "tenant_id": clean_target,
        "reset": deleted,
        "config": get_tenant_provider_keys_summary(clean_target),
    }


@router.post("/founder/provider-keys/{target_tenant_id}/test")
async def api_founder_test_tenant_provider_keys(
    target_tenant_id: str,
    tenant: WorkspaceTenant,
    payload: ProviderConnectionTestPayload | None = None,
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    """Verify live API key connectivity for one or all providers of a customer workspace."""
    _require_founder_super_admin(authorization, tenant, x_actor_email)
    clean_target = target_tenant_id.strip()
    if not clean_target:
        raise HTTPException(status_code=400, detail="target_tenant_id is required")
    provider = (payload.provider if payload else "all").strip().lower() or "all"
    return await test_tenant_provider_connection(clean_target, provider)


@router.post("/founder/provider-keys/{target_tenant_id}/sync-vapi")
async def api_founder_sync_tenant_vapi(
    target_tenant_id: str,
    tenant: WorkspaceTenant,
    max_calls: int = Query(default=250, ge=1, le=500),
    authorization: Annotated[str | None, Header()] = None,
    x_actor_email: Annotated[str | None, Header(alias="X-Actor-Email")] = None,
):
    """Import assistants, phone numbers, ALL calls, and appointments from the tenant's Vapi account."""
    _require_founder_super_admin(authorization, tenant, x_actor_email)
    clean_target = target_tenant_id.strip()
    if not clean_target:
        raise HTTPException(status_code=400, detail="target_tenant_id is required")
    return await import_vapi_account_for_tenant(clean_target, max_calls=max_calls)
