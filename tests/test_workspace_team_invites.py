"""Offline E2E tests for Gmail teammate invitations, role sync, and revocation."""

from __future__ import annotations

import os
import sys
import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

os.environ.setdefault("SALON_DB_PATH", "test_workspace_team_invites_init.db")

from backend.app import app
from backend.database import DBConnectionContext, init_db
from backend.routers import auth as auth_router
from backend.routers import workspace_suite

client = TestClient(app)


@pytest.fixture(autouse=True)
def isolated_env(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "")
    monkeypatch.setenv("NEON_DATABASE_URL", "")
    monkeypatch.setenv("BACKUP_DATABASE_URL", "")
    monkeypatch.setenv("NEON_BACKUP_DATABASE_URL", "")
    monkeypatch.setenv("SALON_DB_PATH", str(tmp_path / "team_invites.db"))
    monkeypatch.setenv("SALON_EXCEL_PATH", str(tmp_path / "team_invites.xlsx"))
    monkeypatch.setenv("SALON_ADMIN_KEY", "test-secret-admin-key")
    monkeypatch.setenv("APP_BASE_URL", "https://omnivoice.chat")
    monkeypatch.setenv("OFFLINE_AI_ONLY", "1")
    monkeypatch.delenv("CLERK_SECRET_KEY", raising=False)
    monkeypatch.delenv("OMNI_CLERK_ISSUER", raising=False)
    auth_router.ACTIVE_SESSIONS.clear()
    init_db()
    yield
    auth_router.ACTIVE_SESSIONS.clear()
    if os.path.exists("test_workspace_team_invites_init.db"):
        try:
            os.remove("test_workspace_team_invites_init.db")
        except OSError:
            pass


def _create_owner_session(email: str = "owner.boss@gmail.com") -> tuple[str, str]:
    res = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_owner_001",
            "email": email,
            "first_name": "Kishor",
            "last_name": "Paroi",
            "org_id": "org_team_test_01",
            "org_name": "Apex MedSpa",
            "org_slug": "apex_medspa",
            "org_role": "org:admin",
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    return data["token"], data["user"]["tenant_id"]


def test_gmail_invite_persists_calls_clerk_and_sends_email(monkeypatch):
    token, tenant_id = _create_owner_session()
    headers = {"Authorization": f"Bearer {token}", "X-Workspace-ID": tenant_id}

    monkeypatch.setenv("CLERK_SECRET_KEY", "sk_test_synthetic")
    monkeypatch.setenv("OFFLINE_AI_ONLY", "0")

    clerk_calls: list[dict] = []
    email_calls: list[dict] = []

    def fake_httpx_post(url, headers=None, json=None, timeout=None):
        clerk_calls.append({"url": url, "json": json})
        return SimpleNamespace(
            status_code=201,
            json=lambda: {
                "id": "orginv_123",
                "url": "https://accounts.omnivoice.chat/accept?ticket=abc",
            },
        )

    def fake_send_invite_email(**kwargs):
        email_calls.append(kwargs)
        return {"status": "sent", "channel": "resend", "recipient": kwargs["to_email"]}

    monkeypatch.setattr(workspace_suite.httpx, "post", fake_httpx_post)
    monkeypatch.setattr(
        workspace_suite.notification_dispatcher,
        "send_workspace_invite_email",
        fake_send_invite_email,
    )

    res = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=headers,
        json={
            "name": "",
            "email": "Alex.Morgan@gmail.com",
            "role": "manager",
            "department": "Front Desk",
            "clerk_org_id": "org_team_test_01",
            "inviter_user_id": "user_owner_001",
            "inviter_name": "Kishor Paroi",
            "inviter_email": "owner.boss@gmail.com",
            "workspace_name": "Apex MedSpa",
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["clerk_invited"] is True
    assert body["email_sent"] is True
    assert body["email_channel"] == "clerk+email"
    assert body["invite_url"].startswith("https://omnivoice.chat/workspace?invite=")
    assert body["member"]["email"] == "alex.morgan@gmail.com"
    assert body["member"]["name"] == "Alex Morgan"
    assert body["member"]["role"] == "Manager"
    assert body["member"]["status"] == "Pending"

    assert len(clerk_calls) == 1
    assert clerk_calls[0]["url"].endswith("/organizations/org_team_test_01/invitations")
    assert clerk_calls[0]["json"]["inviter_user_id"] == "user_owner_001"
    assert clerk_calls[0]["json"]["role"] == "org:manager"
    assert clerk_calls[0]["json"]["redirect_url"].startswith("https://omnivoice.chat/workspace?invite=")
    assert clerk_calls[0]["json"]["public_metadata"] == {
        "tenant_id": tenant_id,
        "workspace_role": "Manager",
    }

    assert len(email_calls) == 1
    assert email_calls[0]["to_email"] == "alex.morgan@gmail.com"
    assert email_calls[0]["role"] == "Manager"
    assert email_calls[0]["invite_url"] == "https://accounts.omnivoice.chat/accept?ticket=abc"


def test_duplicate_gmail_invite_returns_409():
    token, tenant_id = _create_owner_session()
    headers = {"Authorization": f"Bearer {token}", "X-Workspace-ID": tenant_id}

    first = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=headers,
        json={"email": "teammate.one@gmail.com", "role": "Member"},
    )
    assert first.status_code == 200, first.text

    dup = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=headers,
        json={"email": "TEAMMATE.ONE@gmail.com", "role": "Admin"},
    )
    assert dup.status_code == 409, dup.text


def test_invalid_email_and_invalid_role_return_400():
    token, tenant_id = _create_owner_session()
    headers = {"Authorization": f"Bearer {token}", "X-Workspace-ID": tenant_id}

    bad_email = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=headers,
        json={"email": "not-an-email", "role": "Member"},
    )
    assert bad_email.status_code == 400

    bad_role = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=headers,
        json={"email": "valid.user@gmail.com", "role": "SuperGod"},
    )
    assert bad_role.status_code == 400


def test_resend_invite_rotates_token():
    token, tenant_id = _create_owner_session()
    headers = {"Authorization": f"Bearer {token}", "X-Workspace-ID": tenant_id}

    inv = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=headers,
        json={"email": "resend.user@gmail.com", "role": "Admin"},
    )
    assert inv.status_code == 200, inv.text
    member_id = inv.json()["member"]["id"]
    first_url = inv.json()["invite_url"]

    resend = client.post(
        f"/api/workspace/team/members/{member_id}/resend?tenant_id={tenant_id}",
        headers=headers,
    )
    assert resend.status_code == 200, resend.text
    resend_data = resend.json()
    assert resend_data["invite_url"] != first_url
    assert resend_data["member"]["lastActive"] == "Re-invited just now"


def test_role_change_updates_membership_and_syncs_clerk(monkeypatch):
    token, tenant_id = _create_owner_session()
    headers = {"Authorization": f"Bearer {token}", "X-Workspace-ID": tenant_id}

    inv = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=headers,
        json={
            "email": "role.sync@gmail.com",
            "role": "Member",
            "clerk_org_id": "org_team_test_01",
        },
    )
    assert inv.status_code == 200, inv.text
    member_id = inv.json()["member"]["id"]
    invite_token = inv.json()["invite_url"].split("invite=")[1].split("&")[0]

    acc = client.post(
        "/api/workspace/team/accept-invite",
        json={
            "invite_token": invite_token,
            "email": "role.sync@gmail.com",
            "clerk_user_id": "user_role_sync_99",
        },
    )
    assert acc.status_code == 200, acc.text

    monkeypatch.setenv("CLERK_SECRET_KEY", "sk_test_synthetic")
    monkeypatch.setenv("OFFLINE_AI_ONLY", "0")
    patch_calls: list[dict] = []

    def fake_httpx_patch(url, headers=None, json=None, timeout=None):
        patch_calls.append({"url": url, "json": json})
        return SimpleNamespace(status_code=200, json=lambda: {})

    monkeypatch.setattr(workspace_suite.httpx, "patch", fake_httpx_patch)

    upd = client.patch(
        f"/api/workspace/team/members/{member_id}?tenant_id={tenant_id}",
        headers=headers,
        json={"role": "Admin"},
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["clerk_synced"] is True
    assert upd.json()["member"]["role"] == "Admin"

    assert len(patch_calls) == 1
    assert patch_calls[0]["url"].endswith(
        "/organizations/org_team_test_01/memberships/user_role_sync_99"
    )
    assert patch_calls[0]["json"] == {"role": "org:admin"}

    with DBConnectionContext() as db:
        row = db.execute(
            "SELECT role FROM user_workspace_memberships WHERE LOWER(email) = ? AND tenant_id = ?",
            ("role.sync@gmail.com", tenant_id),
        ).fetchone()
    assert row is not None
    assert dict(row)["role"] == "Admin"


def test_sole_active_owner_cannot_be_demoted_or_deleted():
    from backend.database import get_db_connection

    token, tenant_id = _create_owner_session()
    headers = {"Authorization": f"Bearer {token}", "X-Workspace-ID": tenant_id}

    # Owner role can NEVER be assigned via invite (403)
    inv_owner = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=headers,
        json={"email": "sole.owner@gmail.com", "role": "Owner"},
    )
    assert inv_owner.status_code == 403, inv_owner.text
    assert "Owner role cannot be assigned" in inv_owner.json()["detail"]

    # Seed an active Owner member row directly to verify it is locked against demotion or deletion
    owner_member_id = "tm-locked-owner-01"
    with get_db_connection() as conn:
        conn.execute(
            """
            INSERT INTO workspace_team_members (id, tenant_id, name, email, role, department, status, last_active, created_at)
            VALUES (?, ?, 'Sole Owner', 'sole.owner@gmail.com', 'Owner', 'Executive', 'Active', 'Just now', '2026-12-11T00:00:00Z')
            """,
            (owner_member_id, tenant_id),
        )
        conn.commit()

    demote = client.patch(
        f"/api/workspace/team/members/{owner_member_id}?tenant_id={tenant_id}",
        headers=headers,
        json={"role": "Member"},
    )
    assert demote.status_code == 403
    assert "Owner role is locked" in demote.json()["detail"]

    delete_res = client.delete(
        f"/api/workspace/team/members/{owner_member_id}?tenant_id={tenant_id}",
        headers=headers,
    )
    assert delete_res.status_code == 403
    assert "Cannot remove the workspace Owner" in delete_res.json()["detail"]


def test_accept_invite_and_clerk_sync_auto_activate_and_grant_access():
    token, tenant_id = _create_owner_session()
    headers = {"Authorization": f"Bearer {token}", "X-Workspace-ID": tenant_id}

    inv_a = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=headers,
        json={"email": "teammate.a@gmail.com", "role": "Manager", "workspace_name": "Apex MedSpa"},
    )
    assert inv_a.status_code == 200, inv_a.text
    token_a = inv_a.json()["invite_url"].split("invite=")[1].split("&")[0]

    # Wrong email rejected on explicit accept-invite
    wrong_email = client.post(
        "/api/workspace/team/accept-invite",
        json={"invite_token": token_a, "email": "other@gmail.com"},
    )
    assert wrong_email.status_code == 403

    # Explicit accept activates row
    ok_accept = client.post(
        "/api/workspace/team/accept-invite",
        json={
            "invite_token": token_a,
            "email": "teammate.a@gmail.com",
            "clerk_user_id": "user_teammate_a",
        },
    )
    assert ok_accept.status_code == 200, ok_accept.text
    assert ok_accept.json()["member"]["status"] == "Active"
    assert ok_accept.json()["workspace"]["role"] == "Manager"

    # Second teammate gets auto-activated simply by signing in via /api/auth/clerk-sync
    inv_b = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=headers,
        json={"email": "teammate.b@gmail.com", "role": "Admin", "workspace_name": "Apex MedSpa"},
    )
    assert inv_b.status_code == 200, inv_b.text

    sync_b = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_teammate_b",
            "email": "teammate.b@gmail.com",
            "first_name": "Teammate",
            "last_name": "Beta",
        },
    )
    assert sync_b.status_code == 200, sync_b.text
    sync_data = sync_b.json()
    assert len(sync_data["invited_workspaces"]) == 1
    invited_ws = sync_data["invited_workspaces"][0]
    assert invited_ws["tenant_id"] == tenant_id
    assert invited_ws["role"] == "Admin"
    assert invited_ws["just_accepted"] is True

    # Teammate B can immediately access the owner's workspace via Bearer token + X-Workspace-ID
    agents_res = client.get(
        "/api/workspace/agents",
        headers={
            "Authorization": f"Bearer {sync_data['token']}",
            "X-Workspace-ID": tenant_id,
        },
    )
    assert agents_res.status_code == 200, agents_res.text
    assert agents_res.json()["tenant_id"] == tenant_id


def test_remove_member_revokes_membership_and_calls_clerk(monkeypatch):
    token, tenant_id = _create_owner_session()
    headers = {"Authorization": f"Bearer {token}", "X-Workspace-ID": tenant_id}

    monkeypatch.setenv("CLERK_SECRET_KEY", "sk_test_synthetic")
    monkeypatch.setenv("OFFLINE_AI_ONLY", "0")
    post_calls: list[str] = []

    monkeypatch.setattr(
        workspace_suite.httpx,
        "post",
        lambda url, headers=None, json=None, timeout=None: (
            post_calls.append(url)
            or SimpleNamespace(status_code=200, json=lambda: {"id": "orginv_rev"})
        ),
    )
    monkeypatch.setattr(
        workspace_suite.notification_dispatcher,
        "send_workspace_invite_email",
        lambda **kwargs: {"status": "skipped", "reason": "test"},
    )

    # 1. Pending member removal calls Clerk invitation revoke
    inv_pending = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=headers,
        json={
            "email": "pending.remove@gmail.com",
            "role": "Member",
            "clerk_org_id": "org_team_test_01",
        },
    )
    assert inv_pending.status_code == 200, inv_pending.text
    pending_id = inv_pending.json()["member"]["id"]

    del_pending = client.delete(
        f"/api/workspace/team/members/{pending_id}?tenant_id={tenant_id}",
        headers=headers,
    )
    assert del_pending.status_code == 200, del_pending.text
    assert del_pending.json()["clerk_revoked"] is True
    assert any("/invitations/orginv_rev/revoke" in u for u in post_calls)

    # 2. Active member removal calls Clerk DELETE membership & revokes DB access
    inv = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=headers,
        json={
            "email": "removable.user@gmail.com",
            "role": "Member",
            "clerk_org_id": "org_team_test_01",
        },
    )
    assert inv.status_code == 200, inv.text
    member_id = inv.json()["member"]["id"]

    # Sign in so invite auto-activates and membership row is created
    sync_res = client.post(
        "/api/auth/clerk-sync",
        json={"clerk_user_id": "user_rem_1", "email": "removable.user@gmail.com"},
    )
    assert sync_res.status_code == 200
    rem_token = sync_res.json()["token"]

    allowed = client.get(
        "/api/workspace/agents",
        headers={"Authorization": f"Bearer {rem_token}", "X-Workspace-ID": tenant_id},
    )
    assert allowed.status_code == 200

    delete_calls: list[str] = []
    monkeypatch.setattr(
        workspace_suite.httpx,
        "delete",
        lambda url, headers=None, timeout=None: (
            delete_calls.append(url) or SimpleNamespace(status_code=204)
        ),
    )

    rem_res = client.delete(
        f"/api/workspace/team/members/{member_id}?tenant_id={tenant_id}",
        headers=headers,
    )
    assert rem_res.status_code == 200, rem_res.text
    assert rem_res.json()["clerk_revoked"] is True
    assert any("/memberships/user_rem_1" in u for u in delete_calls)

    # user_rem_1's access to tenant_id must now be 403!
    denied = client.get(
        "/api/workspace/agents",
        headers={"Authorization": f"Bearer {rem_token}", "X-Workspace-ID": tenant_id},
    )
    assert denied.status_code == 403, denied.text


def test_clerk_org_invite_resolves_admin_inviter_and_retries_redirect_url(monkeypatch):
    monkeypatch.setenv("CLERK_SECRET_KEY", "sk_test_synthetic")
    monkeypatch.setenv("OFFLINE_AI_ONLY", "0")

    get_calls: list[str] = []
    post_payloads: list[dict] = []

    def fake_get(url, headers=None, params=None, timeout=None):
        get_calls.append(url)
        return SimpleNamespace(
            status_code=200,
            json=lambda: {
                "data": [
                    {"role": "org:member", "public_user_data": {"user_id": "user_mem_1"}},
                    {"role": "org:admin", "public_user_data": {"user_id": "user_admin_1"}},
                ]
            },
        )

    def fake_post(url, headers=None, json=None, timeout=None):
        post_payloads.append(dict(json or {}))
        if "redirect_url" in (json or {}):
            return SimpleNamespace(
                status_code=422,
                text='{"errors":[{"message":"redirect_url is invalid"}]}',
                json=lambda: {"errors": [{"message": "redirect_url is invalid"}]},
            )
        return SimpleNamespace(
            status_code=201,
            text="{}",
            json=lambda: {"id": "orginv_retry_1", "url": "https://clerk.test/accept/1"},
        )

    monkeypatch.setattr(workspace_suite.httpx, "get", fake_get)
    monkeypatch.setattr(workspace_suite.httpx, "post", fake_post)

    res = workspace_suite._try_clerk_org_invite(
        email="kishor.josephite@gmail.com",
        role="Manager",
        clerk_org_id="org_3NDgic1J1wgbalBcsUxzP3MMkgd",
        inviter_user_id=None,
        redirect_url="https://omnivoice.chat/workspace?invite=abc",
    )

    assert res["invited"] is True
    assert res["invitation_id"] == "orginv_retry_1"
    assert len(get_calls) == 1
    assert "/organizations/org_3NDgic1J1wgbalBcsUxzP3MMkgd/memberships" in get_calls[0]
    assert len(post_payloads) == 3
    assert post_payloads[0]["role"] == "org:manager"
    assert post_payloads[0]["inviter_user_id"] == "user_admin_1"
    assert "redirect_url" in post_payloads[0]
    assert post_payloads[1]["role"] == "org:member"
    assert "redirect_url" in post_payloads[1]
    assert post_payloads[2]["role"] == "org:member"
    assert "redirect_url" not in post_payloads[2]


def test_org_tenant_invite_and_resend_fallback_to_tenant_org_id_and_surface_clerk_error(monkeypatch):
    org_tenant = f"org_{uuid.uuid4().hex[:10]}"
    owner_email = f"orgowner-{uuid.uuid4().hex[:6]}@example.com"
    sync_res = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_owner_org_1",
            "email": owner_email,
            "first_name": "Kishor",
            "last_name": "Paroi",
            "org_id": org_tenant,
            "org_name": "Org Fallback Test",
            "org_role": "org:admin",
        },
    )
    assert sync_res.status_code == 200, sync_res.text
    sync_data = sync_res.json()
    owner_token = sync_data["token"]
    org_tenant = sync_data["user"]["tenant_id"]
    assert org_tenant.startswith("org_")
    headers = {"Authorization": f"Bearer {owner_token}", "X-Workspace-ID": org_tenant}

    monkeypatch.setenv("CLERK_SECRET_KEY", "sk_test_synthetic")
    monkeypatch.setenv("OFFLINE_AI_ONLY", "0")

    monkeypatch.setattr(
        workspace_suite.notification_dispatcher,
        "send_workspace_invite_email",
        lambda **kwargs: {"status": "skipped", "reason": "no_smtp"},
    )

    post_urls: list[str] = []
    post_bodies: list[dict] = []

    def failing_post(url, headers=None, json=None, timeout=None):
        post_urls.append(url)
        post_bodies.append(dict(json or {}))
        return SimpleNamespace(
            status_code=422,
            text='{"errors":[{"long_message":"inviter_user_id is required"}]}',
            json=lambda: {"errors": [{"long_message": "inviter_user_id is required"}]},
        )

    monkeypatch.setattr(workspace_suite.httpx, "post", failing_post)

    inv_res = client.post(
        f"/api/workspace/team/invite?tenant_id={org_tenant}",
        headers=headers,
        json={"name": "kkp", "email": "kishor.josephite@gmail.com", "role": "Manager"},
    )
    assert inv_res.status_code == 200, inv_res.text
    inv_data = inv_res.json()
    assert inv_data["clerk_invited"] is False
    assert inv_data["clerk_error"] == "inviter_user_id is required"
    assert any(f"/organizations/{org_tenant}/invitations" in u for u in post_urls)
    assert post_bodies[0].get("inviter_user_id") == "user_owner_org_1"
    member_id = inv_data["member"]["id"]

    # Now make resend succeed via Clerk
    resend_bodies: list[dict] = []

    def ok_post(url, headers=None, json=None, timeout=None):
        resend_bodies.append(dict(json or {}))
        return SimpleNamespace(
            status_code=201,
            text="{}",
            json=lambda: {"id": "orginv_resent_1", "url": "https://clerk.test/accept/resent"},
        )

    monkeypatch.setattr(workspace_suite.httpx, "post", ok_post)
    resend_res = client.post(
        f"/api/workspace/team/members/{member_id}/resend?tenant_id={org_tenant}",
        headers=headers,
    )
    assert resend_res.status_code == 200, resend_res.text
    resend_data = resend_res.json()
    assert resend_data["clerk_invited"] is True
    assert resend_data["clerk_error"] is None
    assert resend_data["email_channel"] == "clerk"
    assert resend_bodies[0].get("inviter_user_id") == "user_owner_org_1"
