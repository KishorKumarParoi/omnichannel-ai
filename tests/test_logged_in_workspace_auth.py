"""
Logged-in session token auth across workspace routers.

OmniVoice-issued session tokens (``clerk_sess_...`` from ``/api/auth/clerk-sync`` and
``tok_...`` from ``/api/auth/signup`` / ``/api/auth/login``) must authenticate every
workspace dashboard route, with or without ``OMNI_CLERK_ISSUER`` configured, while forged
internal tokens are rejected with 401. Uses an isolated temporary SQLite DB only.
"""

import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

os.environ.setdefault("SALON_DB_PATH", "test_logged_in_workspace_auth_init.db")

from backend.app import app
from backend.database import init_db
from backend.routers import auth as auth_router

client = TestClient(app)

WORKSPACE_ROUTES = [
    "/api/enterprise/erp/overview",
    "/api/enterprise/payments/links",
    "/api/enterprise/brand-context",
    "/api/enterprise/voice-squad",
    "/api/enterprise/insights",
    "/api/platform/billing/summary",
    "/api/platform/billing/features",
    "/api/workspace/posts",
    "/api/workspace/kanban/board",
    "/api/workspace/collaboration/notes",
    "/api/workspace/agents",
    "/api/knowledge/sources",
    "/api/mcp/tokens",
    "/api/voice/call-logs",
    "/api/owner/call-reports",
]

FORGED_TOKENS = ["clerk_sess_999.999.bad", "tok_doesnotexist"]


@pytest.fixture(autouse=True)
def isolated_env(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "")
    monkeypatch.setenv("NEON_DATABASE_URL", "")
    monkeypatch.setenv("BACKUP_DATABASE_URL", "")
    monkeypatch.setenv("NEON_BACKUP_DATABASE_URL", "")
    monkeypatch.setenv("SALON_DB_PATH", str(tmp_path / "logged_in_auth.db"))
    monkeypatch.setenv("SALON_EXCEL_PATH", str(tmp_path / "logged_in_auth.xlsx"))
    monkeypatch.setenv("SALON_ADMIN_KEY", "test-secret-admin-key")
    monkeypatch.setenv("OMNI_VAPI_REPORT_STORAGE_KEY", "synthetic-storage-key-for-test-only")
    monkeypatch.delenv("VAPI_PRIVATE_API_KEY", raising=False)
    monkeypatch.delenv("VAPI_API_KEY", raising=False)
    for name in (
        "OMNI_CLERK_ISSUER",
        "OMNI_CLERK_JWT_PUBLIC_KEY",
        "OMNI_CLERK_AUTHORIZED_PARTIES",
        "OMNI_CLERK_ORG_TENANTS",
    ):
        monkeypatch.delenv(name, raising=False)
    auth_router.ACTIVE_SESSIONS.clear()
    init_db()
    yield
    auth_router.ACTIVE_SESSIONS.clear()
    if os.path.exists("test_logged_in_workspace_auth_init.db"):
        try:
            os.remove("test_logged_in_workspace_auth_init.db")
        except OSError:
            pass


def _clerk_sync_session() -> tuple[str, str]:
    res = client.post(
        "/api/auth/clerk-sync",
        json={"clerk_user_id": "user_logged_in_001", "email": "logged.in@example.com"},
    )
    assert res.status_code == 200, res.text
    data = res.json()
    token = data["token"]
    assert token.startswith("clerk_sess_")
    return token, data["user"]["tenant_id"]


def _signup_login_session() -> tuple[str, str]:
    signup = client.post(
        "/api/auth/signup",
        json={
            "email": "owner.login@example.com",
            "password": "s3cret-pass",
            "company_name": "Login Test Studio",
        },
    )
    assert signup.status_code == 200, signup.text
    assert signup.json()["token"].startswith("tok_")
    login = client.post(
        "/api/auth/login",
        json={"email": "owner.login@example.com", "password": "s3cret-pass"},
    )
    assert login.status_code == 200, login.text
    data = login.json()
    token = data["token"]
    assert token.startswith("tok_")
    return token, data["user"]["tenant_id"]


SESSION_FACTORIES = {
    "clerk_sess": _clerk_sync_session,
    "tok": _signup_login_session,
}


def _configure_clerk_issuer(monkeypatch, enabled: bool) -> None:
    if enabled:
        # Issuer set but RS256 public key/org map intentionally absent: internal session tokens
        # must never be routed through Clerk JWT verification (which would 503 here).
        monkeypatch.setenv("OMNI_CLERK_ISSUER", "https://clerk.example.test")


@pytest.mark.parametrize("issuer_enabled", [False, True], ids=["no_issuer", "with_issuer"])
@pytest.mark.parametrize("session_kind", sorted(SESSION_FACTORIES))
def test_logged_in_session_tokens_authenticate_workspace_routes(monkeypatch, session_kind, issuer_enabled):
    _configure_clerk_issuer(monkeypatch, issuer_enabled)
    token, tenant_id = SESSION_FACTORIES[session_kind]()
    assert tenant_id
    headers = {"Authorization": f"Bearer {token}"}

    failures = {}
    for route in WORKSPACE_ROUTES:
        res = client.get(route, headers=headers)
        if res.status_code != 200:
            failures[route] = (res.status_code, res.text[:200])
    assert failures == {}


@pytest.mark.parametrize("issuer_enabled", [False, True], ids=["no_issuer", "with_issuer"])
@pytest.mark.parametrize("session_kind", sorted(SESSION_FACTORIES))
def test_logged_in_session_resolves_users_own_tenant(monkeypatch, session_kind, issuer_enabled):
    _configure_clerk_issuer(monkeypatch, issuer_enabled)
    token, tenant_id = SESSION_FACTORIES[session_kind]()
    headers = {"Authorization": f"Bearer {token}"}

    agents = client.get("/api/workspace/agents", headers=headers)
    assert agents.status_code == 200, agents.text
    assert agents.json()["tenant_id"] == tenant_id

    # Cross-tenant X-Workspace-ID without DB membership is denied
    forbidden = client.get("/api/workspace/agents", headers={**headers, "X-Workspace-ID": "foreign_ws"})
    assert forbidden.status_code == 403, forbidden.text
    forbidden_care = client.get("/api/owner/call-reports", headers={**headers, "X-Workspace-ID": "foreign_ws"})
    assert forbidden_care.status_code == 403, forbidden_care.text

    # Grant DB membership and verify scoped X-Workspace-ID access succeeds
    user = auth_router.get_current_user_from_token(headers["Authorization"])
    assert user is not None
    auth_router.grant_user_workspace_membership(
        user["id"],
        user.get("email", ""),
        "scoped_ws",
        role="member",
    )
    scoped = client.get("/api/workspace/agents", headers={**headers, "X-Workspace-ID": "scoped_ws"})
    assert scoped.status_code == 200, scoped.text
    assert scoped.json()["tenant_id"] == "scoped_ws"
    scoped_care = client.get("/api/owner/call-reports", headers={**headers, "X-Workspace-ID": "scoped_ws"})
    assert scoped_care.status_code == 200, scoped_care.text


def test_clerk_org_session_allows_oauth_and_workspace_across_cold_starts():
    org_id = "org_3NDgic1J1wgbalBcsUxzP3MMkgd"
    sync_res = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_clerk_org_01",
            "email": "org.owner@example.com",
            "org_id": org_id,
            "org_name": "Kishor Kumar's Organization",
            "org_slug": "kishor-org",
            "org_role": "org:admin",
        },
    )
    assert sync_res.status_code == 200, sync_res.text
    data = sync_res.json()
    token = data["token"]
    user_id = data["user"]["id"]
    headers = {"Authorization": f"Bearer {token}"}

    conn = client.get(f"/api/oauth/connections?tenant_id={org_id}", headers=headers)
    assert conn.status_code == 200, conn.text
    assert conn.json()["tenant_id"] == org_id

    # Simulate serverless cold start: clear in-memory ACTIVE_SESSIONS
    auth_router.ACTIVE_SESSIONS.clear()

    conn_cold = client.get(f"/api/oauth/connections?tenant_id={org_id}", headers=headers)
    assert conn_cold.status_code == 200, conn_cold.text
    assert conn_cold.json()["tenant_id"] == org_id

    start_get = client.get(f"/api/oauth/facebook/start?tenant_id={org_id}", headers=headers)
    assert start_get.status_code == 200, start_get.text
    assert start_get.json()["tenant_id"] == org_id

    start_post = client.post(
        "/api/oauth/facebook/start",
        json={"tenant_id": org_id},
        headers=headers,
    )
    assert start_post.status_code == 200, start_post.text
    assert start_post.json()["tenant_id"] == org_id

    disc_post = client.post(
        "/api/oauth/facebook/disconnect",
        json={"tenant_id": org_id},
        headers=headers,
    )
    assert disc_post.status_code == 200, disc_post.text

    disc_del = client.delete(f"/api/oauth/facebook?tenant_id={org_id}", headers=headers)
    assert disc_del.status_code == 200, disc_del.text

    agents_org = client.get("/api/workspace/agents", headers={**headers, "X-Workspace-ID": org_id})
    assert agents_org.status_code == 200, agents_org.text
    assert agents_org.json()["tenant_id"] == org_id

    # Legacy clerk_sess_ token without tid/oid claims still resolves org access via DB membership
    legacy_token = auth_router._issue_clerk_session_token(user_id)
    legacy_headers = {"Authorization": f"Bearer {legacy_token}"}
    legacy_conn = client.get(f"/api/oauth/connections?tenant_id={org_id}", headers=legacy_headers)
    assert legacy_conn.status_code == 200, legacy_conn.text
    assert legacy_conn.json()["tenant_id"] == org_id

    # Cross-tenant access must remain forbidden
    assert client.get("/api/oauth/connections?tenant_id=other_tenant", headers=headers).status_code == 403
    assert client.get("/api/workspace/agents", headers={**headers, "X-Workspace-ID": "other_tenant"}).status_code == 403


def test_workspace_team_member_db_grants_and_revocations():
    token, _ = _clerk_sync_session()
    headers = {"Authorization": f"Bearer {token}"}

    # Invite user to workspace, activate membership -> allowed (200), then revoke -> denied (403)
    invite = client.post(
        "/api/workspace/team/invite",
        json={"name": "Logged In User", "email": "logged.in@example.com", "role": "Member"},
        headers={"X-Workspace-ID": "team_active_ws"},
    )
    assert invite.status_code == 200, invite.text
    member_id = invite.json()["member"]["id"]

    activate = client.patch(
        f"/api/workspace/team/members/{member_id}",
        json={"status": "Active"},
        headers={"X-Workspace-ID": "team_active_ws"},
    )
    assert activate.status_code == 200, activate.text

    allowed = client.get("/api/workspace/agents", headers={**headers, "X-Workspace-ID": "team_active_ws"})
    assert allowed.status_code == 200, allowed.text
    assert allowed.json()["tenant_id"] == "team_active_ws"

    revoke = client.patch(
        f"/api/workspace/team/members/{member_id}",
        json={"status": "Revoked"},
        headers={"X-Workspace-ID": "team_active_ws"},
    )
    assert revoke.status_code == 200, revoke.text

    denied = client.get("/api/workspace/agents", headers={**headers, "X-Workspace-ID": "team_active_ws"})
    assert denied.status_code == 403, denied.text


@pytest.mark.parametrize("forged", FORGED_TOKENS)
def test_forged_internal_session_tokens_rejected_on_oauth_connections(forged):
    res = client.get(
        "/api/oauth/connections?tenant_id=org_3NDgic1J1wgbalBcsUxzP3MMkgd",
        headers={"Authorization": f"Bearer {forged}"},
    )
    assert res.status_code == 401, res.text


def test_auth_me_does_not_leak_internal_session_claims():
    sync_res = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_me_claims",
            "email": "me.claims@example.com",
            "org_id": "org_me_123",
            "org_slug": "me-org",
        },
    )
    assert sync_res.status_code == 200, sync_res.text
    token = sync_res.json()["token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200, me.text
    user_obj = me.json()["user"]
    assert "_session_tenant_id" not in user_obj
    assert "_session_org_id" not in user_obj
    assert me.json()["tenant"]["id"] == "me_org"


@pytest.mark.parametrize("issuer_enabled", [False, True], ids=["no_issuer", "with_issuer"])
@pytest.mark.parametrize("forged", FORGED_TOKENS)
def test_forged_internal_session_tokens_are_rejected(monkeypatch, forged, issuer_enabled):
    _configure_clerk_issuer(monkeypatch, issuer_enabled)
    headers = {"Authorization": f"Bearer {forged}"}

    unexpected = {}
    for route in WORKSPACE_ROUTES:
        res = client.get(route, headers=headers)
        if res.status_code != 401:
            unexpected[route] = (res.status_code, res.text[:200])
    assert unexpected == {}


def test_internal_session_helpers_parse_bearer_and_raw_tokens():
    assert auth_router.is_internal_session_authorization("Bearer tok_abc")
    assert auth_router.is_internal_session_authorization("bearer clerk_sess_x.y")
    assert auth_router.is_internal_session_authorization("tok_abc")
    assert auth_router.is_internal_session_authorization("clerk_sess_x.y")
    assert not auth_router.is_internal_session_authorization("Bearer eyJhbGciOiJSUzI1NiJ9.x.y")
    assert not auth_router.is_internal_session_authorization("Bearer ")
    assert not auth_router.is_internal_session_authorization(None)
    assert not auth_router.is_internal_session_authorization("")


def test_non_internal_bearer_without_issuer_honours_strict_flag():
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as exc:
        auth_router.resolve_authenticated_workspace_tenant(
            authorization="Bearer some.jwt.value", strict_bearer_without_issuer=True
        )
    assert exc.value.status_code == 401
    assert (
        auth_router.resolve_authenticated_workspace_tenant(
            authorization="Bearer some.jwt.value", x_workspace_id="ws_a", default_tenant="salon"
        )
        == "ws_a"
    )
    assert auth_router.resolve_authenticated_workspace_tenant(default_tenant="salon") == "salon"
