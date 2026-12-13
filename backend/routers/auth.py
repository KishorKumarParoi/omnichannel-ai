"""
Customer Authentication & Account Management Router.
Provides:
- Customer Signup (/api/auth/signup) with automatic Tenant creation
- Customer Login (/api/auth/login)
- Account Profile & Plan Status (/api/auth/me)
- Subscription Tier Upgrades (/api/auth/change-plan)
"""

import base64
from datetime import datetime, timezone
import hashlib
import hmac
import json
import secrets
import logging
import threading
from typing import Optional, Dict, Any
from fastapi import APIRouter, BackgroundTasks, HTTPException, Depends, Header, Request
from pydantic import BaseModel

import os
from core.neon_storage import ensure_user_folder
from backend.database import (
    DBConnectionContext,
    create_user,
    get_user_by_email,
    get_user_by_id,
    get_or_create_clerk_user,
    save_customer_profile,
    upsert_user_database_signup_record,
    get_tenant,
    verify_password,
    update_tenant_plan,
    get_tenant_integrations,
    save_tenant_integrations
)
from backend.platform_ops import (
    apply_reference_code_trial,
    get_billing_and_unit_economics,
    get_organization_quota,
    sync_clerk_user_org_limit,
    validate_reference_code,
)
from backend.founder_access import (
    PLATFORM_FOUNDER_EMAIL,
    PLATFORM_FOUNDER_ROLE,
    backfill_default_founder_memberships,
    ensure_default_founder_membership,
    is_platform_founder_email,
)
from core.blueprint.tenant_manager import tenant_registry

logger = logging.getLogger("AuthRouter")
router = APIRouter(prefix="/api/auth", tags=["Authentication"])

# In-memory session store mapping token -> user_id
ACTIVE_SESSIONS: Dict[str, str] = {}
_CLERK_SYNC_LOCK = threading.Lock()
_MEMBERSHIP_DDL_LOCK = threading.Lock()


def _exec_ddl_idempotent(db: Any, ddl: str) -> None:
    """Execute CREATE TABLE IF NOT EXISTS safely under concurrent PostgreSQL calls."""
    try:
        db.execute(ddl)
    except Exception as exc:
        err_msg = str(exc).lower()
        if "pg_type_typname_nsp_index" in err_msg or "already exists" in err_msg:
            conn = getattr(db, "conn", None)
            if conn is not None:
                try:
                    conn.rollback()
                except Exception:
                    pass
        else:
            raise


def _ensure_workspace_memberships_table(db: Any) -> None:
    """Idempotently create the user_workspace_memberships table (SQLite & Postgres)."""
    with _MEMBERSHIP_DDL_LOCK:
        _exec_ddl_idempotent(
            db,
            """
            CREATE TABLE IF NOT EXISTS user_workspace_memberships (
                user_id TEXT NOT NULL,
                email TEXT NOT NULL DEFAULT '',
                tenant_id TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'member',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (user_id, tenant_id)
            )
            """,
        )


def grant_user_workspace_membership(
    user_id: str,
    email: str,
    tenant_id: str,
    role: str = "member",
) -> None:
    """Persist a user's authorized membership in a workspace/tenant or Clerk org ID."""
    clean_uid = (user_id or "").strip()
    clean_tid = (tenant_id or "").strip()
    if not clean_uid or not clean_tid:
        return
    clean_email = (email or "").strip().lower()
    clean_role = (role or "member").strip() or "member"
    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    with DBConnectionContext() as db:
        _ensure_workspace_memberships_table(db)
        db.execute(
            """
            INSERT INTO user_workspace_memberships
            (user_id, email, tenant_id, role, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, tenant_id) DO UPDATE SET
                email = excluded.email,
                role = excluded.role,
                updated_at = excluded.updated_at
            """,
            (clean_uid, clean_email, clean_tid, clean_role, now, now),
        )


def update_user_workspace_membership_role(email: str, tenant_id: str, role: str) -> None:
    """Update a user's stored workspace membership role when team permissions change."""
    clean_email = (email or "").strip().lower()
    clean_tid = (tenant_id or "").strip()
    clean_role = (role or "member").strip() or "member"
    if not clean_email or not clean_tid:
        return
    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    with DBConnectionContext() as db:
        _ensure_workspace_memberships_table(db)
        db.execute(
            """
            UPDATE user_workspace_memberships
            SET role = ?, updated_at = ?
            WHERE LOWER(email) = ? AND tenant_id = ?
            """,
            (clean_role, now, clean_email, clean_tid),
        )


def revoke_user_workspace_membership(email: str, tenant_id: str) -> None:
    """Delete a user's membership row when removed from a workspace."""
    clean_email = (email or "").strip().lower()
    clean_tid = (tenant_id or "").strip()
    if not clean_email or not clean_tid:
        return
    with DBConnectionContext() as db:
        _ensure_workspace_memberships_table(db)
        db.execute(
            "DELETE FROM user_workspace_memberships WHERE LOWER(email) = ? AND tenant_id = ?",
            (clean_email, clean_tid),
        )


def _ensure_clerk_org_membership(
    clerk_org_id: str,
    clerk_user_id: str,
    role: str = "Member",
) -> bool:
    """Best-effort sync of an invited member into the Clerk Organization so it appears in OrganizationSwitcher."""
    clean_org = (clerk_org_id or "").strip()
    clean_uid = (clerk_user_id or "").strip()
    if not clean_org.startswith("org_") or not clean_uid.startswith("user_"):
        return False
    secret = os.getenv("CLERK_SECRET_KEY", "").strip()
    if not secret or os.getenv("OFFLINE_AI_ONLY") == "1" or os.getenv("PYTEST_CURRENT_TEST"):
        return False
    norm_role = (role or "Member").strip().lower()
    clerk_role = "org:admin" if norm_role in {"owner", "admin", "org:admin"} else "org:member"
    try:
        import httpx

        headers = {"Authorization": f"Bearer {secret}", "Content-Type": "application/json"}
        resp = httpx.post(
            f"https://api.clerk.com/v1/organizations/{clean_org}/memberships",
            headers=headers,
            json={"user_id": clean_uid, "role": clerk_role},
            timeout=5.0,
        )
        return resp.status_code in (200, 201, 409, 422)
    except Exception:
        return False


def activate_pending_team_invites(
    user_id: str,
    email: str,
    clerk_user_id: str = "",
) -> list[Dict[str, Any]]:
    """Activate any pending workspace team invites matching ``email`` and grant memberships."""
    clean_uid = (user_id or "").strip()
    clean_email = (email or "").strip().lower()
    clean_clerk_id = (clerk_user_id or "").strip()
    if not clean_uid or not clean_email:
        return []

    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    activated: list[Dict[str, Any]] = []
    with DBConnectionContext() as db:
        try:
            rows = db.execute(
                """
                SELECT * FROM workspace_team_members
                WHERE LOWER(email) = ?
                  AND LOWER(COALESCE(status, 'pending')) NOT IN ('revoked', 'removed', 'suspended')
                ORDER BY created_at DESC
                """,
                (clean_email,),
            ).fetchall()
        except Exception:
            conn = getattr(db, "conn", None)
            if conn is not None:
                try:
                    conn.rollback()
                except Exception:
                    pass
            return []

        for row in rows:
            item = dict(row)
            status_val = (item.get("status") or "").strip()
            just_accepted = status_val.lower() == "pending"
            if just_accepted or (clean_clerk_id and not item.get("clerk_user_id")):
                try:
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
                        (clean_clerk_id, clean_clerk_id, now, item["id"]),
                    )
                except Exception:
                    conn = getattr(db, "conn", None)
                    if conn is not None:
                        try:
                            conn.rollback()
                        except Exception:
                            pass
                    db.execute(
                        "UPDATE workspace_team_members SET status = 'Active', last_active = 'Active now' WHERE id = ?",
                        (item["id"],),
                    )

            tenant_id = (item.get("tenant_id") or "").strip()
            clerk_org_id = (item.get("clerk_org_id") or "").strip()
            assigned_role = (item.get("role") or "Member").strip() or "Member"
            workspace_name = (item.get("workspace_name") or "").strip()

            activated.append(
                {
                    "tenant_id": tenant_id,
                    "workspace_name": workspace_name,
                    "role": assigned_role,
                    "department": (item.get("department") or "Operations").strip() or "Operations",
                    "clerk_org_id": clerk_org_id or None,
                    "just_accepted": just_accepted,
                }
            )

    for entry in activated:
        tenant_id = entry["tenant_id"]
        clerk_org_id = entry["clerk_org_id"] or ""
        assigned_role = entry["role"]
        if not entry["workspace_name"] and tenant_id:
            try:
                t = get_tenant(tenant_id)
                if t and t.get("business_name"):
                    entry["workspace_name"] = str(t["business_name"])
            except Exception:
                pass
        if not entry["workspace_name"]:
            entry["workspace_name"] = tenant_id
        if tenant_id:
            grant_user_workspace_membership(clean_uid, clean_email, tenant_id, role=assigned_role)
        if clerk_org_id and clerk_org_id != tenant_id:
            grant_user_workspace_membership(clean_uid, clean_email, clerk_org_id, role=assigned_role)
        target_clerk_org = clerk_org_id if clerk_org_id.startswith("org_") else (tenant_id if tenant_id.startswith("org_") else "")
        if target_clerk_org and clean_clerk_id.startswith("user_"):
            _ensure_clerk_org_membership(target_clerk_org, clean_clerk_id, assigned_role)
    return activated


def list_user_member_workspaces(user_id: str, email: str) -> list[Dict[str, Any]]:
    """Return real Clerk organizations (org_*) the user belongs to from user_workspace_memberships."""
    clean_uid = (user_id or "").strip()
    clean_email = (email or "").strip().lower()
    if not clean_uid and not clean_email:
        return []

    is_founder_user = is_platform_founder_email(clean_email)
    if is_founder_user:
        try:
            backfill_default_founder_memberships()
        except Exception:
            pass

    memberships: list[Dict[str, Any]] = []
    seen_tenants: set[str] = set()
    try:
        with DBConnectionContext() as db:
            rows = db.execute(
                """
                SELECT tenant_id, role, created_at
                FROM user_workspace_memberships
                WHERE (? != '' AND user_id = ?) OR (? != '' AND LOWER(email) = ?)
                ORDER BY created_at ASC
                """,
                (clean_uid, clean_uid, clean_email, clean_email),
            ).fetchall() or []
    except Exception:
        return []

    for row in rows:
        item = dict(row)
        tid = (item.get("tenant_id") or "").strip()
        # Only expose real Clerk organizations (org_*); never leak internal/legacy
        # tenant_* placeholders or slugified duplicate rows into the org switcher.
        if not tid or not tid.startswith("org_") or tid in seen_tenants:
            continue
        seen_tenants.add(tid)
        role_val = PLATFORM_FOUNDER_ROLE if is_founder_user else ((item.get("role") or "Owner").strip() or "Owner")
        ws_name = ""
        try:
            tenant_row = get_tenant(tid)
            if tenant_row and tenant_row.get("business_name"):
                ws_name = str(tenant_row["business_name"]).strip()
        except Exception:
            ws_name = ""
        memberships.append(
            {
                "tenant_id": tid,
                "workspace_name": ws_name or tid,
                "role": role_val,
                "clerk_org_id": tid,
                "just_accepted": False,
            }
        )
    return memberships


def user_has_workspace_access(user: Dict[str, Any], tenant_id: str) -> bool:
    """Check whether an authenticated user owns or holds membership in ``tenant_id``."""
    target = (tenant_id or "").strip()
    if not target:
        return True

    if is_platform_founder_email(user.get("email")):
        try:
            ensure_default_founder_membership(target)
        except Exception:
            pass
        return True

    own = (user.get("tenant_id") or "").strip()
    if own and target == own:
        return True

    session_tid = (user.get("_session_tenant_id") or "").strip()
    if session_tid and target == session_tid:
        return True

    session_oid = (user.get("_session_org_id") or "").strip()
    if session_oid and (target == session_oid or target.lower() == session_oid.lower()):
        return True

    user_id = (user.get("id") or "").strip()
    email = (user.get("email") or "").strip().lower()
    target_lower = target.lower()

    if user_id or email:
        with DBConnectionContext() as db:
            _ensure_workspace_memberships_table(db)
            db.execute(
                """
                SELECT 1 AS allowed FROM user_workspace_memberships
                WHERE (
                    (? != '' AND user_id = ? AND (tenant_id = ? OR LOWER(tenant_id) = ?))
                    OR (? != '' AND LOWER(email) = ? AND (tenant_id = ? OR LOWER(tenant_id) = ?))
                )
                LIMIT 1
                """,
                (user_id, user_id, target, target_lower, email, email, target, target_lower),
            )
            if db.fetchone() is not None:
                return True

            if email:
                try:
                    db.execute(
                        """
                        SELECT 1 AS allowed FROM workspace_team_members
                        WHERE LOWER(email) = ? AND tenant_id = ?
                          AND LOWER(COALESCE(status, 'active')) NOT IN ('revoked', 'suspended', 'removed')
                        LIMIT 1
                        """,
                        (email, target),
                    )
                    if db.fetchone() is not None:
                        return True
                except Exception:
                    conn = getattr(db, "conn", None)
                    if conn is not None:
                        try:
                            conn.rollback()
                        except Exception:
                            pass

    return False


def resolve_user_workspace_tenant(
    user: Dict[str, Any],
    requested_tenant: Optional[str] = None,
    default_tenant: str = "default",
    require_user_tenant: bool = False,
) -> str:
    """Resolve and verify that ``user`` is authorized for ``requested_tenant``."""
    clean_req = (requested_tenant or "").strip()
    fallback_tenant = (user.get("_session_tenant_id") or user.get("tenant_id") or "").strip()
    if clean_req:
        if not user_has_workspace_access(user, clean_req):
            raise HTTPException(status_code=403, detail="Tenant access denied")
        return clean_req
    if require_user_tenant and not fallback_tenant:
        raise HTTPException(status_code=403, detail="Tenant access denied")
    return fallback_tenant or default_tenant


def _get_session_secret() -> bytes:
    secret = (
        os.getenv("AUTH_SESSION_SECRET")
        or os.getenv("CLERK_SECRET_KEY")
        or os.getenv("SALON_ADMIN_KEY")
        or "omnivoice-local-session-secret"
    )
    return secret.encode("utf-8")


def _issue_clerk_session_token(
    user_id: str,
    active_tenant_id: Optional[str] = None,
    org_id: Optional[str] = None,
) -> str:
    token_payload: Dict[str, Any] = {"uid": user_id, "nonce": secrets.token_hex(8)}
    if active_tenant_id:
        token_payload["tid"] = active_tenant_id
    if org_id:
        token_payload["oid"] = org_id
    payload = base64.urlsafe_b64encode(
        json.dumps(token_payload, separators=(",", ":")).encode("utf-8")
    ).decode("ascii").rstrip("=")
    sig = hmac.new(_get_session_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()[:32]
    return f"clerk_sess_{payload}.{sig}"


def _verify_clerk_session_claims(token: str) -> Optional[Dict[str, Any]]:
    if not token.startswith("clerk_sess_") or "." not in token:
        return None
    body = token[len("clerk_sess_"):]
    payload, _, sig = body.partition(".")
    if not payload or not sig:
        return None
    expected = hmac.new(_get_session_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()[:32]
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        padded = payload + "=" * (-len(payload) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        uid = data.get("uid")
        if not isinstance(uid, str) or not uid:
            return None
        return data
    except Exception:
        return None


def _verify_clerk_session_token(token: str) -> Optional[str]:
    claims = _verify_clerk_session_claims(token)
    return str(claims["uid"]) if claims else None


def _resolve_tenant_payload(tenant_id: str) -> Dict[str, Any]:
    """Resolve tenant metadata from in-memory registry or DB without losing custom tenants across cold starts."""
    clean_id = (tenant_id or "salon").strip() or "salon"
    reg_tenant = tenant_registry.tenants.get(clean_id.lower())
    if reg_tenant is not None:
        return reg_tenant.model_dump()
    db_tenant = get_tenant(clean_id)
    if db_tenant and db_tenant.get("id") == clean_id:
        return db_tenant
    fallback = tenant_registry.get_tenant(clean_id)
    return fallback.model_dump() if fallback else {}


class SignupRequest(BaseModel):
    email: str
    password: str
    company_name: str
    first_name: Optional[str] = ""
    last_name: Optional[str] = ""
    vertical: Optional[str] = "salon"
    phone_number: Optional[str] = ""
    reference_code: Optional[str] = ""
    credential_social_account: Optional[Any] = None
    plan: Optional[str] = "growth"
    role: Optional[str] = "user"  # "user" (Client/Guest) or "admin" (Salon Owner)
    admin_key: Optional[str] = None


class LoginRequest(BaseModel):
    email: str
    password: str


class ClerkSyncRequest(BaseModel):
    clerk_user_id: Optional[str] = ""
    email: Optional[str] = ""
    phone: Optional[str] = ""
    name: Optional[str] = ""
    first_name: Optional[str] = ""
    last_name: Optional[str] = ""
    company_name: Optional[str] = ""
    reference_code: Optional[str] = ""
    credential_social_account: Optional[Any] = None
    role: Optional[str] = "user"
    admin_key: Optional[str] = None
    org_id: Optional[str] = ""
    org_name: Optional[str] = ""
    org_slug: Optional[str] = ""
    org_role: Optional[str] = ""


class ReferenceCodeCheckRequest(BaseModel):
    reference_code: str = ""


class UpgradeRoleRequest(BaseModel):
    role: str
    admin_key: Optional[str] = None


class ChangePlanRequest(BaseModel):
    tenant_id: str
    plan: str


class UpdateIntegrationsRequest(BaseModel):
    tenant_id: str
    whatsapp_phone_number_id: Optional[str] = ""
    whatsapp_business_account_id: Optional[str] = ""
    meta_page_id: Optional[str] = ""
    instagram_account_id: Optional[str] = ""
    google_calendar_id: Optional[str] = "primary"
    telegram_bot_token: Optional[str] = ""
    telegram_chat_id: Optional[str] = ""
    twitter_api_key: Optional[str] = ""
    twitter_bearer_token: Optional[str] = ""
    linkedin_client_id: Optional[str] = ""
    linkedin_access_token: Optional[str] = ""
    tiktok_client_key: Optional[str] = ""
    tiktok_access_token: Optional[str] = ""


_DEFAULT_PLATFORM_ADMIN_EMAILS = (
    "kishor.ruet.cse@gmail.com",
    "kishor@kishor.tech",
    "riley@luxesaloon.com",
    "admin@luxesaloon.com",
)


def _platform_admin_emails() -> set[str]:
    """Return lowercase platform/owner admin emails from defaults plus ADMIN_EMAILS env."""
    emails = {e.strip().lower() for e in _DEFAULT_PLATFORM_ADMIN_EMAILS if e.strip()}
    extra = os.getenv("ADMIN_EMAILS", "")
    for item in extra.split(","):
        cleaned = item.strip().lower()
        if cleaned:
            emails.add(cleaned)
    return emails


def _is_owner_or_admin_role(role: Optional[str], org_role: Optional[str] = None) -> bool:
    """True when role or Clerk org_role represents a Business Owner, Founder, or Admin."""
    owner_roles = {"founder", "admin", "owner", "org:admin", "org:owner"}
    return (role or "").strip().lower() in owner_roles or (org_role or "").strip().lower() in owner_roles


def _is_valid_admin_key(admin_key: Optional[str]) -> bool:
    """Validate that a non-empty admin_key matches the configured SALON_ADMIN_KEY."""
    expected_key = os.getenv("SALON_ADMIN_KEY", "").strip()
    if not expected_key or not admin_key:
        return False
    return secrets.compare_digest(admin_key.strip(), expected_key)


def get_current_user_from_token(authorization: Optional[str] = Header(None)) -> Optional[Dict[str, Any]]:
    if not authorization:
        return None
    raw_auth = authorization.strip()
    scheme, _, remainder = raw_auth.partition(" ")
    if scheme.lower() == "bearer":
        token = remainder.strip()
    elif raw_auth.startswith(("tok_", "clerk_sess_")):
        token = raw_auth
    else:
        return None
    if not token:
        return None
    claims = _verify_clerk_session_claims(token) if token.startswith("clerk_sess_") else None
    user_id = ACTIVE_SESSIONS.get(token) or (str(claims["uid"]) if claims else None)
    if user_id:
        user = get_user_by_id(user_id)
        if not user:
            return None
        enriched = dict(user)
        if claims:
            if isinstance(claims.get("tid"), str) and claims["tid"]:
                enriched["_session_tenant_id"] = claims["tid"]
            if isinstance(claims.get("oid"), str) and claims["oid"]:
                enriched["_session_org_id"] = claims["oid"]
        return enriched
    return None


_INTERNAL_SESSION_PREFIXES = ("tok_", "clerk_sess_")


def is_internal_session_authorization(authorization: Optional[str]) -> bool:
    """True when the Authorization value carries an OmniVoice-issued session token (tok_/clerk_sess_)."""
    if not authorization:
        return False
    raw_auth = authorization.strip()
    scheme, _, remainder = raw_auth.partition(" ")
    if scheme.lower() == "bearer":
        token = remainder.strip()
    else:
        token = raw_auth
    return bool(token) and token.startswith(_INTERNAL_SESSION_PREFIXES)


def resolve_authenticated_workspace_tenant(
    authorization: Optional[str] = None,
    x_workspace_id: Optional[str] = None,
    x_tenant_id: Optional[str] = None,
    query_tenant_id: Optional[str] = None,
    explicit_tenant_id: Optional[str] = None,
    default_tenant: str = "default",
    strict_bearer_without_issuer: bool = False,
) -> str:
    """Resolve the workspace tenant for logged-in sessions, Clerk RS256 JWTs, verified Founder impersonation, or header/query scoping.

    - Verified Founder impersonation tokens (``X-OmniVoice-Impersonation`` set by ``kishor.ruet.cse@gmail.com``)
      take precedence so the Platform Founder can configure any customer's agents, website, CRM,
      knowledge base, messaging, and Agent Brain on their behalf.
    - Internal session tokens (``tok_`` / ``clerk_sess_``) are validated against the session store;
      forged or expired tokens are rejected with 401.
    - Other Bearer tokens are verified as Clerk RS256 JWTs when ``OMNI_CLERK_ISSUER`` is configured.
    - Without an Authorization header, explicit/header/query scoping applies (local/SQLite mode).
    """
    try:
        from backend.routers.workspace_suite import (
            _CURRENT_IMPERSONATION_TOKEN,
            _extract_caller_email_for_impersonation,
        )

        active_imp_token = _CURRENT_IMPERSONATION_TOKEN.get()
        if active_imp_token:
            from backend.routers.founder_support import verify_impersonation_token

            caller_email = _extract_caller_email_for_impersonation(authorization)
            imp_claims = verify_impersonation_token(
                active_imp_token,
                expected_founder_email=caller_email or None,
            )
            if imp_claims and imp_claims.get("target_tenant_id"):
                return str(imp_claims["target_tenant_id"]).strip()
    except Exception:
        pass

    if authorization and is_internal_session_authorization(authorization):
        user = get_current_user_from_token(authorization)
        if user is None:
            raise HTTPException(
                status_code=401,
                detail="Invalid or expired session token",
                headers={"WWW-Authenticate": "Bearer"},
            )
        requested = explicit_tenant_id or x_workspace_id or x_tenant_id or query_tenant_id
        return resolve_user_workspace_tenant(
            user,
            requested_tenant=requested,
            default_tenant=default_tenant,
        )
    if authorization:
        if os.getenv("OMNI_CLERK_ISSUER"):
            from backend.routers.customer_care import require_care_tenant

            return require_care_tenant(authorization)
        if strict_bearer_without_issuer:
            raise HTTPException(
                status_code=401,
                detail="Invalid or unconfigured Bearer token",
                headers={"WWW-Authenticate": "Bearer"},
            )
    candidate = explicit_tenant_id or x_workspace_id or x_tenant_id or query_tenant_id or default_tenant
    return str(candidate).strip() or default_tenant


@router.post("/signup")
@router.post("/register")
def customer_signup(payload: SignupRequest):
    """
    Registers a new business customer, creates their tenant workspace,
    and returns an authenticated session.
    """
    if not payload.email or "@" not in payload.email:
        raise HTTPException(status_code=400, detail="Invalid email address.")

    existing = get_user_by_email(str(payload.email))
    if existing:
        raise HTTPException(status_code=400, detail="An account with this email already exists.")

    if len(payload.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    # Determine authorization role (user vs admin) before tenant provisioning
    desired_role = (payload.role or "user").strip().lower()
    if desired_role == "admin":
        if not _is_valid_admin_key(payload.admin_key):
            raise HTTPException(status_code=403, detail="Invalid Admin Security Passkey for Salon Owner OS.")
        role_to_set = "admin"
    else:
        role_to_set = "user"

    # Generate clean, collision-free tenant ID
    clean_company = (payload.company_name or "").strip() or "My Business Workspace"
    base_tenant_id = clean_company.lower().replace(" ", "_").replace("&", "and")
    base_tenant_id = "".join(c for c in base_tenant_id if c.isalnum() or c == "_")[:32]
    if not base_tenant_id:
        base_tenant_id = f"tenant_{secrets.token_hex(4)}"
    clean_tenant_id = base_tenant_id
    existing_tenant = get_tenant(clean_tenant_id)
    if existing_tenant and existing_tenant.get("id") == clean_tenant_id:
        clean_tenant_id = f"{base_tenant_id[:23]}_{secrets.token_hex(4)}"

    # Auto-provision tenant manifest
    tenant = tenant_registry.onboard_custom_tenant(
        tenant_id=clean_tenant_id,
        business_name=clean_company,
        vertical=payload.vertical or "salon",
        phone_number=payload.phone_number or "+18005550199",
        address="Commercial Center",
        primary_accent="general_american"
    )

    # Create user (legacy users.plan kept for backward-compat; authoritative tier lives in billing_plan/tenant_entitlements)
    clean_first = (payload.first_name or "").strip() or clean_company.split()[0]
    clean_last = (payload.last_name or "").strip()
    clean_phone = (payload.phone_number or "").strip()
    clean_ref = (payload.reference_code or "").strip().upper()
    billing_plan = apply_reference_code_trial(clean_tenant_id, clean_ref, actor="signup")

    user = create_user(
        email=str(payload.email),
        password=payload.password,
        company_name=clean_company,
        tenant_id=clean_tenant_id,
        plan=payload.plan or "growth",
        role=role_to_set
    )
    grant_user_workspace_membership(user["id"], str(payload.email), clean_tenant_id, role=role_to_set)
    try:
        ensure_default_founder_membership(clean_tenant_id, workspace_name=clean_company)
    except Exception:
        pass

    social_info = payload.credential_social_account or {
        "auth_method": "email_password",
        "providers": ["email_password"],
        "email": str(payload.email).strip().lower(),
        "phone": clean_phone,
    }
    user_db_record = upsert_user_database_signup_record(
        first_name=clean_first,
        last_name=clean_last,
        phone_number=clean_phone,
        gmail=str(payload.email).strip().lower(),
        reference_code=clean_ref,
        credential_social_account=social_info,
        credentials_options=social_info,
        tenant_id=clean_tenant_id,
    )

    # Auto-assign a dedicated phone number + default AI Receptionist immediately on signup (pool-first, carrier fallback)
    auto_assigned_number: Dict[str, Any] | None = None
    try:
        from backend.phone_auto_assign import auto_assign_number_to_tenant

        auto_assigned_number = auto_assign_number_to_tenant(
            clean_tenant_id,
            business_name=clean_company,
            actor="signup",
        )
    except Exception:
        auto_assigned_number = None

    # Issue session token
    token = f"tok_{secrets.token_hex(16)}"
    ACTIVE_SESSIONS[token] = user["id"]

    return {
        "status": "success",
        "message": f"Account created for {payload.company_name} as {role_to_set.upper()}!",
        "token": token,
        "tenant_id": clean_tenant_id,
        "user": user,
        "role": role_to_set,
        "tenant": tenant.model_dump(),
        "user_database_record": user_db_record,
        "billing_plan": billing_plan,
        "auto_assigned_number": auto_assigned_number,
    }


@router.post("/login")
def customer_login(payload: LoginRequest):
    """Authenticates existing business customer or salon owner."""
    user = get_user_by_email(str(payload.email))
    if not user:
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    if not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    grant_user_workspace_membership(
        user["id"],
        user.get("email", ""),
        user.get("tenant_id", ""),
        role=user.get("role") or "user",
    )

    token = f"tok_{secrets.token_hex(16)}"
    ACTIVE_SESSIONS[token] = user["id"]

    safe_user = {k: v for k, v in user.items() if k != "password_hash"}
    email_clean = (safe_user.get("email") or "").strip().lower()
    if email_clean == PLATFORM_FOUNDER_EMAIL:
        safe_user["role"] = PLATFORM_FOUNDER_ROLE
    elif email_clean in _platform_admin_emails() or _is_owner_or_admin_role(safe_user.get("role")):
        safe_user["role"] = "admin"
    elif not safe_user.get("role"):
        safe_user["role"] = "user"

    return {
        "status": "success",
        "message": "Welcome back!",
        "token": token,
        "user": safe_user,
        "role": safe_user.get("role", "user"),
        "tenant": _resolve_tenant_payload(user.get("tenant_id", "salon")),
    }


def require_admin_user(user: Optional[Dict[str, Any]] = Depends(get_current_user_from_token)) -> Dict[str, Any]:
    """
    Authorization Guard: Ensures the authenticated user has 'admin' privileges
    required to access the Salon Owner OS, executive financials, and operational command tools.
    """
    if not user:
        raise HTTPException(
            status_code=401,
            detail="Authentication required. Please sign in as Salon Owner (Admin)."
        )
    role = (user.get("role") or "").strip().lower()
    email = (user.get("email") or "").strip().lower()
    if not _is_owner_or_admin_role(role) and email not in _platform_admin_emails():
        raise HTTPException(
            status_code=403,
            detail="Forbidden: Admin privileges required to access Salon Owner OS. Current account is registered as VIP Client (User)."
        )
    return user


@router.get("/verify-owner-access")
def verify_owner_access(admin: Dict[str, Any] = Depends(require_admin_user)):
    """Validates that the authenticated session holds active administrative clearance for Salon Owner OS."""
    return {
        "status": "success",
        "authorized": True,
        "role": "admin",
        "user_id": admin.get("id"),
        "email": admin.get("email"),
        "company_name": admin.get("company_name", "Salon Owner"),
        "tenant_id": admin.get("tenant_id", "salon")
    }


@router.post("/set-role")
def set_user_role_endpoint(
    payload: UpgradeRoleRequest,
    user: Optional[Dict[str, Any]] = Depends(get_current_user_from_token)
):
    """Allows upgrading or switching roles with valid Admin Passkey."""
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    desired_role = payload.role.strip().lower()
    if desired_role not in ("admin", "user"):
        raise HTTPException(status_code=400, detail="Role must be either 'admin' or 'user'.")
    if desired_role == "admin":
        if not _is_valid_admin_key(payload.admin_key):
            raise HTTPException(status_code=403, detail="Invalid Admin Security Passkey.")
    from backend.database import update_user_role
    update_user_role(user["id"], desired_role)
    user["role"] = desired_role
    safe_user = {k: v for k, v in user.items() if k != "password_hash" and not k.startswith("_session_")}
    return {
        "status": "success",
        "message": f"Role updated to {desired_role.upper()}",
        "user": safe_user
    }


@router.get("/me")
def get_current_user_profile(user: Optional[Dict[str, Any]] = Depends(get_current_user_from_token)):
    """Retrieves authenticated customer profile and connected omnichannel channels."""
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")

    safe_user = {k: v for k, v in user.items() if k != "password_hash" and not k.startswith("_session_")}
    email_clean = (safe_user.get("email") or "").strip().lower()
    if email_clean == PLATFORM_FOUNDER_EMAIL:
        safe_user["role"] = PLATFORM_FOUNDER_ROLE
    elif email_clean in _platform_admin_emails() or _is_owner_or_admin_role(safe_user.get("role")):
        safe_user["role"] = "admin"
    elif not safe_user.get("role"):
        safe_user["role"] = "user"
    tenant_id = user.get("_session_tenant_id") or user.get("tenant_id", "salon")
    billing_summary = get_billing_and_unit_economics(tenant_id)
    return {
        "authenticated": True,
        "user": safe_user,
        "role": safe_user.get("role", "user"),
        "is_admin": _is_owner_or_admin_role(safe_user.get("role")),
        "tenant": _resolve_tenant_payload(tenant_id),
        "integrations": get_tenant_integrations(tenant_id),
        "billing_plan": billing_summary,
    }


@router.post("/change-plan")
def update_subscription_plan(payload: ChangePlanRequest):
    """Changes customer subscription tier: starter ($99/mo), growth ($249/mo), enterprise ($599/mo)."""
    valid_plans = {
        "starter": "$99/mo",
        "growth": "$249/mo",
        "enterprise": "$599/mo"
    }
    plan_key = payload.plan.lower()
    if plan_key not in valid_plans:
        raise HTTPException(status_code=400, detail=f"Invalid plan. Must be one of {list(valid_plans.keys())}")

    updated = update_tenant_plan(payload.tenant_id, plan_key)
    return {
        "status": "success",
        "tenant_id": payload.tenant_id,
        "plan": plan_key,
        "monthly_fee": valid_plans[plan_key],
        "updated": updated
    }


@router.post("/integrations")
def update_tenant_integrations_endpoint(payload: UpdateIntegrationsRequest):
    """Updates connected omnichannel social accounts for a tenant."""
    saved = save_tenant_integrations(
        tenant_id=payload.tenant_id,
        whatsapp_phone_number_id=payload.whatsapp_phone_number_id or "",
        whatsapp_business_account_id=payload.whatsapp_business_account_id or "",
        meta_page_id=payload.meta_page_id or "",
        instagram_account_id=payload.instagram_account_id or "",
        google_calendar_id=payload.google_calendar_id or "primary",
        telegram_bot_token=payload.telegram_bot_token or "",
        telegram_chat_id=payload.telegram_chat_id or "",
        twitter_api_key=payload.twitter_api_key or "",
        twitter_bearer_token=payload.twitter_bearer_token or "",
        linkedin_client_id=payload.linkedin_client_id or "",
        linkedin_access_token=payload.linkedin_access_token or "",
        tiktok_client_key=payload.tiktok_client_key or "",
        tiktok_access_token=payload.tiktok_access_token or ""
    )
    return {"status": "success", "integrations": saved}


@router.get("/clerk-config")
def get_clerk_config():
    """Provides frontend with Clerk publishable key and feature flags."""
    prod_pub_key = (
        os.getenv("CLERK_PUBLISHABLE_KEY")
        or os.getenv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY")
        or "pk_live_Y2xlcmsub21uaXZvaWNlLmNoYXQk"
    ).strip()
    dev_pub_key = (
        os.getenv("CLERK_DEV_PUBLISHABLE_KEY")
        or "pk_test_cmVsYXRpdmUtZHVja2xpbmctNzk3Mi5jbGVyay5hY2NvdW50cy5kZXYk"
    ).strip()
    return {
        "enabled": bool(prod_pub_key),
        "publishableKey": prod_pub_key,
        "devPublishableKey": dev_pub_key,
        "organizationsEnabled": True,
        "phoneAuthEnabled": True,
        "referenceTrialMinutes": 10,
        "oauthProviders": ["oauth_google", "oauth_linkedin_oidc", "oauth_facebook"],
    }


@router.post("/validate-reference-code")
def check_reference_code(payload: ReferenceCodeCheckRequest):
    """Validate an optional signup reference code for the 10-minute Free Premium trial."""
    return {"status": "success", **validate_reference_code(payload.reference_code)}


@router.post("/clerk-sync")
def sync_clerk_session(payload: ClerkSyncRequest, background_tasks: BackgroundTasks = None):
    """
    Synchronizes an authenticated Clerk user with tenant workspace,
    persisting email and phone into Neon PostgreSQL for future bookings and omnichannel messaging.
    """
    clean_clerk_id = (payload.clerk_user_id or "").strip()
    clean_email = (payload.email or "").strip().lower()
    if not clean_email and not clean_clerk_id:
        raise HTTPException(status_code=400, detail="Either email or clerk_user_id is required.")

    lookup_email = clean_email or f"{clean_clerk_id}@clerk.omnivoice.local"

    try:
        first_name = (payload.first_name or "").strip()
        last_name = (payload.last_name or "").strip()
        full_name = (payload.name or "").strip() or f"{first_name} {last_name}".strip()
        org_id = (payload.org_id or "").strip()
        org_name = (payload.org_name or "").strip()
        org_slug = (payload.org_slug or "").strip()
        org_role = (payload.org_role or "").strip()
        company_input = (payload.company_name or "").strip()

        raw_role = (payload.role or "").strip().lower()
        desired_role = raw_role or "user"
        if clean_email in _platform_admin_emails():
            desired_role = "admin"
        elif desired_role == "admin":
            if not _is_valid_admin_key(payload.admin_key):
                desired_role = "user"
        elif _is_owner_or_admin_role(None, org_role) or raw_role == "owner":
            # Self-serve B2B SaaS Clerk org owner/admin inside their isolated workspace
            desired_role = "admin"

        default_workspace_name = f"{first_name}'s Workspace" if first_name else "My Workspace"
        resolved_company = org_name or company_input or full_name or default_workspace_name

        with _CLERK_SYNC_LOCK:
            try:
                user = get_or_create_clerk_user(
                    clerk_user_id=clean_clerk_id,
                    email=lookup_email,
                    company_name=resolved_company,
                    role=desired_role,
                )
            except Exception:
                existing_user = get_user_by_email(lookup_email)
                if not existing_user:
                    raise
                user = existing_user

            if desired_role == "admin" and not _is_owner_or_admin_role(user.get("role")):
                from backend.database import update_user_role

                update_user_role(user["id"], "admin")
                user = dict(user)
                user["role"] = "admin"

            active_tenant_id = user.get("tenant_id") or "salon"
            if org_id:
                clean_org_tenant_id = (org_slug or org_id).lower().replace("-", "_").replace(" ", "_")
                clean_org_tenant_id = "".join(c for c in clean_org_tenant_id if c.isalnum() or c == "_")[:32]
                if clean_org_tenant_id:
                    active_tenant_id = clean_org_tenant_id

            # Ensure the user's tenant exists in both tenant_registry and DB (handles cold starts and legacy DBs)
            existing_db_tenant = get_tenant(active_tenant_id)
            if (
                active_tenant_id.lower() not in tenant_registry.tenants
                or not existing_db_tenant
                or existing_db_tenant.get("id") != active_tenant_id
            ):
                tenant_registry.onboard_custom_tenant(
                    tenant_id=active_tenant_id,
                    business_name=org_name or resolved_company,
                    vertical="salon",
                    phone_number=(payload.phone or "").strip() or "+18005550199",
                    address="Commercial Center",
                    primary_accent="general_american",
                )

            # Persist customer contact details (phone, email, name) for future use
            customer = save_customer_profile(
                email=clean_email,
                phone=(payload.phone or "").strip(),
                full_name=full_name,
                clerk_id=clean_clerk_id,
                tenant_id=active_tenant_id,
            )

            # Canonical workspace tenant ID matches frontend Clerk org ID when org_id is present
            canonical_workspace_id = org_id or active_tenant_id

            # Persist customer profile, reference_code & credential/social account into User_database
            clean_ref_code = (payload.reference_code or "").strip().upper()
            social_account_info = payload.credential_social_account
            if not social_account_info:
                social_account_info = {
                    "auth_provider": "clerk",
                    "clerk_user_id": clean_clerk_id,
                    "email": clean_email,
                    "phone": (payload.phone or "").strip(),
                    "external_accounts": [],
                }
            user_db_record = upsert_user_database_signup_record(
                first_name=first_name or (full_name.split()[0] if full_name else "Customer"),
                last_name=last_name or (" ".join(full_name.split()[1:]) if full_name and len(full_name.split()) > 1 else ""),
                phone_number=(payload.phone or "").strip(),
                gmail=clean_email,
                reference_code=clean_ref_code,
                credential_social_account=social_account_info,
                credentials_options=social_account_info,
                clerk_user_id=clean_clerk_id,
                tenant_id=canonical_workspace_id,
            )

            # Apply 10-min Free Premium trial for approved reference_code, else default to Free Tier
            billing_plan = apply_reference_code_trial(
                canonical_workspace_id,
                clean_ref_code,
                actor=clean_clerk_id or "clerk_signup",
            )

        membership_email = clean_email or lookup_email
        base_tenant = user.get("tenant_id") or active_tenant_id
        grant_user_workspace_membership(
            user["id"],
            membership_email,
            base_tenant,
            role=user.get("role") or desired_role,
        )
        if active_tenant_id and active_tenant_id != base_tenant:
            grant_user_workspace_membership(
                user["id"],
                membership_email,
                active_tenant_id,
                role=org_role or desired_role,
            )
        if org_id:
            grant_user_workspace_membership(
                user["id"],
                membership_email,
                org_id,
                role=org_role or desired_role,
            )
        try:
            ensure_default_founder_membership(
                canonical_workspace_id,
                clerk_org_id=org_id or None,
                workspace_name=org_name or resolved_company,
            )
            if active_tenant_id and active_tenant_id != canonical_workspace_id:
                ensure_default_founder_membership(
                    active_tenant_id,
                    clerk_org_id=org_id or None,
                    workspace_name=org_name or resolved_company,
                )
        except Exception:
            pass

        storage_folder: Dict[str, Any] = {"provisioned": False, "skipped": True, "reason": "missing_clerk_user_id"}
        if clean_clerk_id:
            if background_tasks is not None:
                background_tasks.add_task(
                    ensure_user_folder,
                    clerk_user_id=clean_clerk_id,
                    email=clean_email or lookup_email,
                    tenant_id=active_tenant_id,
                    org_id=org_id,
                )
                storage_folder = {"provisioned": True, "deferred": True}
            else:
                storage_folder = ensure_user_folder(
                    clerk_user_id=clean_clerk_id,
                    email=clean_email or lookup_email,
                    tenant_id=active_tenant_id,
                    org_id=org_id,
                )

        invited_workspaces = (
            activate_pending_team_invites(user["id"], clean_email, clean_clerk_id)
            if clean_email
            else []
        )
        token = _issue_clerk_session_token(
            user["id"],
            active_tenant_id=active_tenant_id,
            org_id=org_id or None,
        )
        ACTIVE_SESSIONS[token] = user["id"]

        tenant = _resolve_tenant_payload(active_tenant_id)
        integrations = get_tenant_integrations(active_tenant_id) or {}

        active_role = user.get("role") or desired_role
        is_platform_founder = (
            is_platform_founder_email(clean_email)
            or is_platform_founder_email(lookup_email)
        )
        if is_platform_founder:
            active_role = PLATFORM_FOUNDER_ROLE
            from backend.platform_ops import update_tenant_entitlement

            update_tenant_entitlement(
                canonical_workspace_id,
                "premium",
                0,
                actor="platform_founder_lock",
                mark_paid=True,
                requested_tier="premium",
            )
            if active_tenant_id and active_tenant_id != canonical_workspace_id:
                update_tenant_entitlement(
                    active_tenant_id,
                    "premium",
                    0,
                    actor="platform_founder_lock",
                    mark_paid=True,
                    requested_tier="premium",
                )
            billing_plan = {
                **(billing_plan or {}),
                "plan_tier": "premium",
                "is_trial_active": False,
                "trial_expired": False,
                "trial_remaining_seconds": 0,
                "subscription_status": "Active",
            }
        effective_plan = "premium" if is_platform_founder else (billing_plan.get("plan_tier") or "free")
        if clean_clerk_id:
            if background_tasks is not None:
                background_tasks.add_task(sync_clerk_user_org_limit, clean_clerk_id, effective_plan)
            else:
                sync_clerk_user_org_limit(clean_clerk_id, effective_plan)
        org_quota = get_organization_quota(
            canonical_workspace_id,
            user_id=user["id"],
            email=clean_email or lookup_email,
        )
        member_workspaces = list_user_member_workspaces(
            user["id"],
            clean_email or lookup_email,
        )
        # Idempotently auto-assign a phone number + default AI Receptionist on first workspace sync
        auto_assigned_number: Dict[str, Any] | None = None
        try:
            from backend.phone_auto_assign import auto_assign_number_to_tenant

            auto_assigned_number = auto_assign_number_to_tenant(
                canonical_workspace_id,
                business_name=org_name or resolved_company,
                actor=clean_clerk_id or "clerk_signup",
            )
        except Exception:
            auto_assigned_number = None
        return {
            "status": "success",
            "token": token,
            "is_platform_founder": is_platform_founder,
            "auto_assigned_number": auto_assigned_number,
            "user": {
                "id": user["id"],
                "email": clean_email or ("" if user.get("email", "").endswith("@clerk.omnivoice.local") else user.get("email", "")),
                "phone": (payload.phone or "").strip(),
                "name": full_name,
                "first_name": first_name,
                "last_name": last_name,
                "company_name": resolved_company,
                "tenant_id": active_tenant_id,
                "billing_tenant_id": canonical_workspace_id,
                "plan": effective_plan,
                "role": active_role,
                "org_id": org_id,
                "org_name": org_name,
                "org_slug": org_slug,
                "org_role": org_role,
                "reference_code": clean_ref_code,
            },
            "role": active_role,
            "is_admin": active_role in {"admin", "FOUNDER", "Founder"},
            "is_founder": is_platform_founder,
            "is_super_admin": is_platform_founder,
            "customer": customer,
            "user_database_record": user_db_record,
            "billing_plan": billing_plan,
            "organization_quota": org_quota,
            "tenant": tenant,
            "integrations": integrations,
            "storage": storage_folder,
            "invited_workspaces": invited_workspaces,
            "member_workspaces": member_workspaces,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.exception(f"Unhandled error in sync_clerk_session: {e}")
        raise HTTPException(status_code=500, detail=f"Clerk sync failed: {str(e)}")


def _verify_clerk_webhook_signature(
    raw_body: bytes,
    svix_id: str,
    svix_timestamp: str,
    svix_signature: str,
    secret: str,
) -> bool:
    """Verify Clerk/Svix webhook HMAC-SHA256 signature within a 300s tolerance."""
    if not (svix_id and svix_timestamp and svix_signature and secret):
        return False
    try:
        ts_val = int(svix_timestamp)
    except ValueError:
        return False
    now_ts = int(datetime.now(timezone.utc).timestamp())
    if abs(now_ts - ts_val) > 300:
        return False

    raw_secret = secret[len("whsec_"):] if secret.startswith("whsec_") else secret
    try:
        key_bytes = base64.b64decode(raw_secret)
    except Exception:
        return False

    signed_payload = f"{svix_id}.{svix_timestamp}.".encode("utf-8") + raw_body
    expected_b64 = base64.b64encode(
        hmac.new(key_bytes, signed_payload, hashlib.sha256).digest()
    ).decode("ascii")

    for part in svix_signature.split():
        if "," not in part:
            continue
        version, sig = part.split(",", 1)
        if version == "v1" and hmac.compare_digest(expected_b64, sig):
            return True
    return False


@router.post("/clerk-webhook")
async def handle_clerk_webhook(request: Request):
    """Handle Clerk user lifecycle webhooks and provision per-user Neon S3 folders."""
    raw_body = await request.body()
    webhook_secret = (os.getenv("CLERK_WEBHOOK_SECRET") or "").strip()
    if webhook_secret:
        valid = _verify_clerk_webhook_signature(
            raw_body=raw_body,
            svix_id=request.headers.get("svix-id", ""),
            svix_timestamp=request.headers.get("svix-timestamp", ""),
            svix_signature=request.headers.get("svix-signature", ""),
            secret=webhook_secret,
        )
        if not valid:
            raise HTTPException(status_code=401, detail="Invalid Clerk webhook signature.")

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON webhook payload.")

    event_type = (event.get("type") or "").strip()
    if event_type != "user.created":
        return {"status": "ignored", "event": event_type}

    data = event.get("data") or {}
    clerk_user_id = (data.get("id") or "").strip()
    if not clerk_user_id:
        raise HTTPException(status_code=400, detail="Missing user id in Clerk webhook.")

    email_addresses = data.get("email_addresses") or []
    primary_email_id = data.get("primary_email_address_id")
    primary_email = ""
    for entry in email_addresses:
        if entry.get("id") == primary_email_id and entry.get("email_address"):
            primary_email = entry["email_address"].strip().lower()
            break
    if not primary_email and email_addresses:
        primary_email = (email_addresses[0].get("email_address") or "").strip().lower()

    first_name = (data.get("first_name") or "").strip()
    last_name = (data.get("last_name") or "").strip()
    full_name = f"{first_name} {last_name}".strip()
    lookup_email = primary_email or f"{clerk_user_id}@clerk.omnivoice.local"
    company_name = full_name or (f"{first_name}'s Workspace" if first_name else "My Workspace")

    user = get_or_create_clerk_user(
        clerk_user_id=clerk_user_id,
        email=lookup_email,
        company_name=company_name,
        role="admin",
    )
    storage_folder = ensure_user_folder(
        clerk_user_id=clerk_user_id,
        email=primary_email or lookup_email,
        tenant_id=user.get("tenant_id", ""),
    )
    return {
        "status": "ok",
        "event": event_type,
        "clerk_user_id": clerk_user_id,
        "storage": storage_folder,
    }
