"""End-to-end tests for Founder Console (P&L, Members Report, AI Agent Report, Agent Brain unlock),
Owner-only team invite & role assignment RBAC, no self-role-assignment, and working Jira Kanban assignment.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.database import init_db
from backend.platform_ops import init_platform_ops_tables, record_ledger_entry
from backend.routers import auth as auth_router
from backend.workspace_suite import create_workspace_agent, init_workspace_suite_tables

client = TestClient(app)


@pytest.fixture
def isolated_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    db_file = tmp_path / "founder_rbac_jira.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    for var in (
        "DATABASE_URL",
        "NEON_POSTGRES_CONNECTION_URL",
        "NEON_DATABASE_URL",
        "POSTGRES_URL",
        "POSTGRESQL_URL",
        "OMNI_CLERK_ISSUER",
        "CLERK_SECRET_KEY",
    ):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("OFFLINE_AI_ONLY", "1")
    auth_router.ACTIVE_SESSIONS.clear()
    init_db(force=True)
    init_platform_ops_tables()
    init_workspace_suite_tables()
    yield db_file
    auth_router.ACTIVE_SESSIONS.clear()


def _clerk_login(
    clerk_user_id: str,
    email: str,
    first_name: str,
    last_name: str,
    *,
    org_id: str = "",
    org_slug: str = "",
    org_role: str = "",
) -> dict:
    resp = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": clerk_user_id,
            "email": email,
            "first_name": first_name,
            "last_name": last_name,
            "org_id": org_id,
            "org_name": "Founder Clinic",
            "org_slug": org_slug,
            "org_role": org_role,
        },
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_owner_only_invites_roles_founder_console_and_admin_jira_assignment(isolated_env):
    # 1. Main signed-up business owner creates workspace
    owner_sync = _clerk_login(
        "user_owner_founder_1",
        "founder.owner@gmail.com",
        "Kishor",
        "Founder",
        org_id="org_founder_1",
        org_slug="founder_clinic",
        org_role="org:admin",
    )
    owner_token = owner_sync["token"]
    tenant_id = owner_sync["user"]["tenant_id"]
    owner_headers = {"Authorization": f"Bearer {owner_token}", "X-Workspace-ID": tenant_id}

    # Verify Owner role & capabilities
    me_owner = client.get(f"/api/workspace/me/role?tenant_id={tenant_id}", headers=owner_headers)
    assert me_owner.status_code == 200
    assert me_owner.json()["role"] == "Owner"
    assert me_owner.json()["can_invite_members"] is True
    assert me_owner.json()["can_assign_roles"] is True
    assert me_owner.json()["can_access_founder"] is True

    # 2. Owner invites Admin, Manager, and Member
    inv_admin = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=owner_headers,
        json={"name": "Alex Admin", "email": "alex.admin@gmail.com", "role": "Admin", "department": "Operations"},
    )
    assert inv_admin.status_code == 200
    admin_member_id = inv_admin.json()["member"]["id"]

    inv_manager = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=owner_headers,
        json={"name": "Morgan Manager", "email": "morgan.mgr@gmail.com", "role": "Manager", "department": "Care"},
    )
    assert inv_manager.status_code == 200

    inv_member = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=owner_headers,
        json={"name": "Sam Member", "email": "sam.member@gmail.com", "role": "Member", "department": "Support"},
    )
    assert inv_member.status_code == 200
    member_id = inv_member.json()["member"]["id"]

    # 3. Invited Admin, Manager, and Member sign in -> auto-activated with exact Owner-assigned roles
    admin_sync = _clerk_login("user_admin_2", "alex.admin@gmail.com", "Alex", "Admin")
    admin_headers = {"Authorization": f"Bearer {admin_sync['token']}", "X-Workspace-ID": tenant_id}

    mgr_sync = _clerk_login("user_mgr_3", "morgan.mgr@gmail.com", "Morgan", "Manager")
    mgr_headers = {"Authorization": f"Bearer {mgr_sync['token']}", "X-Workspace-ID": tenant_id}

    member_sync = _clerk_login("user_mem_4", "sam.member@gmail.com", "Sam", "Member")
    member_headers = {"Authorization": f"Bearer {member_sync['token']}", "X-Workspace-ID": tenant_id}

    assert client.get(f"/api/workspace/me/role?tenant_id={tenant_id}", headers=admin_headers).json()["role"] == "Admin"
    assert client.get(f"/api/workspace/me/role?tenant_id={tenant_id}", headers=mgr_headers).json()["role"] == "Manager"
    assert client.get(f"/api/workspace/me/role?tenant_id={tenant_id}", headers=member_headers).json()["role"] == "Member"

    # 4. Non-owners CANNOT invite users, change roles (no self-assignment!), or open Founder Console
    for hdrs, label in ((admin_headers, "Admin"), (mgr_headers, "Manager"), (member_headers, "Member")):
        assert client.post(
            f"/api/workspace/team/invite?tenant_id={tenant_id}",
            headers=hdrs,
            json={"name": "Rogue", "email": f"rogue.{label.lower()}@gmail.com", "role": "Owner"},
        ).status_code == 403
        assert client.patch(
            f"/api/workspace/team/members/{admin_member_id}?tenant_id={tenant_id}",
            headers=hdrs,
            json={"role": "Owner"},
        ).status_code == 403
        assert client.delete(
            f"/api/workspace/team/members/{member_id}?tenant_id={tenant_id}",
            headers=hdrs,
        ).status_code == 403
        assert client.get(
            f"/api/workspace/founder/overview?tenant_id={tenant_id}",
            headers=hdrs,
        ).status_code == 403
        assert client.post(
            f"/api/workspace/founder/agent-brain-policy?tenant_id={tenant_id}",
            headers=hdrs,
            json={"agent_brain_unlocked": True, "agent_brain_mode": "byo_ai"},
        ).status_code == 403

    # 5. Admin assigns a Jira task to Member on the working Jira Kanban board
    create_task = client.post(
        f"/api/workspace/jira/tasks?tenant_id={tenant_id}",
        headers=admin_headers,
        json={
            "tenant_id": tenant_id,
            "title": "Follow up VIP callback requests",
            "description": "Call back all 5 missed VIP callers before 4 PM.",
            "column": "backlog",
            "priority": "high",
            "assignee": "Sam Member",
            "assignee_member_id": member_id,
            "assignee_email": "sam.member@gmail.com",
            "points": 5,
            "label": "VIP Care",
        },
    )
    assert create_task.status_code == 200, create_task.text
    task_id = create_task.json()["task"]["id"]
    assert create_task.json()["task"]["assignee"] == "Sam Member"
    assert create_task.json()["task"]["assignee_email"] == "sam.member@gmail.com"

    # Member CANNOT create, reassign, or delete tasks
    assert client.post(
        f"/api/workspace/jira/tasks?tenant_id={tenant_id}",
        headers=member_headers,
        json={"tenant_id": tenant_id, "title": "Unauthorized task"},
    ).status_code == 403
    assert client.patch(
        f"/api/workspace/jira/tasks/{task_id}?tenant_id={tenant_id}",
        headers=member_headers,
        json={"tenant_id": tenant_id, "assignee": "Alex Admin"},
    ).status_code == 403
    assert client.delete(
        f"/api/workspace/jira/tasks/{task_id}?tenant_id={tenant_id}",
        headers=member_headers,
    ).status_code == 403

    # Member CAN move their own assigned task across columns to Done
    move_res = client.patch(
        f"/api/workspace/jira/tasks/{task_id}?tenant_id={tenant_id}",
        headers=member_headers,
        json={"tenant_id": tenant_id, "column": "done", "status": "done"},
    )
    assert move_res.status_code == 200
    assert move_res.json()["task"]["column"] == "done"

    # 6. Founder unlocks Agent Brain for own Claude/Codex/Antigravity & checks P&L + Members + AI Agent Reports
    record_ledger_entry(tenant_id, "salon_gmv", "measured", 120000, actor="owner", bookings_count=8, note="Weekly bookings")
    record_ledger_entry(tenant_id, "vapi_prepaid_usage", "measured", 15000, actor="owner", calls_count=20, note="Voice usage")
    create_workspace_agent(tenant_id, name="Sophia Receptionist", role_title="AI Receptionist", channels=["Voice", "WhatsApp"])

    # Default policy is Centralized AI Agent
    pol_default = client.get(f"/api/workspace/founder/agent-brain-policy?tenant_id={tenant_id}", headers=owner_headers)
    assert pol_default.status_code == 200
    assert pol_default.json()["policy"]["agent_brain_unlocked"] is False
    assert pol_default.json()["policy"]["agent_brain_mode"] == "centralized"

    # Founder unlocks own Claude / Codex / Antigravity
    pol_unlock = client.post(
        f"/api/workspace/founder/agent-brain-policy?tenant_id={tenant_id}",
        headers=owner_headers,
        json={
            "agent_brain_unlocked": True,
            "agent_brain_mode": "byo_ai",
            "allowed_providers": ["claude", "codex", "antigravity"],
        },
    )
    assert pol_unlock.status_code == 200
    assert pol_unlock.json()["policy"]["agent_brain_unlocked"] is True
    assert pol_unlock.json()["policy"]["agent_brain_mode"] == "byo_ai"
    assert pol_unlock.json()["policy"]["allowed_providers"] == ["claude", "codex", "antigravity"]

    # Unauthenticated & forged-Bearer calls to Founder endpoints MUST return 401
    assert client.get(f"/api/workspace/founder/overview?tenant_id={tenant_id}").status_code == 401
    assert client.get(
        f"/api/workspace/founder/overview?tenant_id={tenant_id}",
        headers={"Authorization": "Bearer forged_invalid_token"},
    ).status_code == 401
    assert client.post(
        f"/api/workspace/founder/agent-brain-policy?tenant_id={tenant_id}",
        json={"agent_brain_unlocked": True, "agent_brain_mode": "byo_ai"},
    ).status_code == 401

    # Founder Overview aggregates Profit/Loss, Detailed Members Working Report, and AI Agent Working Report
    founder_resp = client.get(f"/api/workspace/founder/overview?tenant_id={tenant_id}", headers=owner_headers)
    assert founder_resp.status_code == 200
    founder = founder_resp.json()["founder"]

    pl = founder["profit_loss"]
    assert pl["total_revenue_usd"] == 1200.0
    assert pl["total_cost_usd"] == 150.0
    assert pl["net_profit_usd"] == 1050.0
    assert pl["is_profit"] is True

    sam_report = next(m for m in founder["members_report"] if m["email"] == "sam.member@gmail.com")
    assert sam_report["tasks_assigned"] == 1
    assert sam_report["tasks_done"] == 1
    assert sam_report["points_completed"] == 5
    assert sam_report["completion_rate_pct"] == 100.0

    assert len(founder["ai_agents_report"]) >= 1
    assert founder["ai_agents_report"][0]["name"] == "Sophia Receptionist"
    assert founder["agent_brain_policy"]["agent_brain_unlocked"] is True
    assert founder["agent_brain_policy"]["agent_brain_mode"] == "byo_ai"


def test_organization_count_limits_per_tier(isolated_env):
    """Every subscription tier strictly enforces max organization counts:
    Free: 3, Standard: 3, Advanced: 10, Premium: 30.
    """
    from backend.platform_ops import TIER_MAX_ORGANIZATIONS, update_tenant_entitlement

    owner_sync = _clerk_login(
        "user_tier_owner",
        "owner.tier@gmail.com",
        "Tier",
        "Owner",
        org_id="org_tier_limits_test",
        org_slug="org_tier_limits_test",
        org_role="org:admin",
    )
    owner_token = owner_sync["token"]
    tenant_id = owner_sync["user"]["tenant_id"]
    headers = {"Authorization": f"Bearer {owner_token}", "X-Workspace-ID": tenant_id}

    expected_limits = [
        ("free", 3),
        ("standard", 3),
        ("advanced", 10),
        ("premium", 30),
    ]
    assert TIER_MAX_ORGANIZATIONS == dict(expected_limits)

    for tier, max_orgs in expected_limits:
        update_tenant_entitlement(tenant_id, tier, 0, "test_owner", mark_paid=(tier != "free"))

        if max_orgs > 1:
            # Below limit -> allowed (200)
            quota_below = client.get(
                f"/api/workspace/organizations/quota?tenant_id={tenant_id}&current_org_count={max_orgs - 1}",
                headers=headers,
            )
            assert quota_below.status_code == 200, quota_below.text
            q_data = quota_below.json()["quota"]
            assert q_data["plan_tier"] == tier
            assert q_data["max_organizations"] == max_orgs
            assert q_data["can_create_organization"] is True
            assert q_data["remaining_organizations"] == 1

            ok_check = client.post(
                f"/api/workspace/organizations/check-create?tenant_id={tenant_id}",
                headers=headers,
                json={"current_org_count": max_orgs - 1},
            )
            assert ok_check.status_code == 200, ok_check.text
            assert ok_check.json()["allowed"] is True
        else:
            # Free tier (max 1): user already owns 1 workspace -> 0 remaining, cannot create 2nd
            quota_free = client.get(
                f"/api/workspace/organizations/quota?tenant_id={tenant_id}&current_org_count=1",
                headers=headers,
            )
            assert quota_free.status_code == 200, quota_free.text
            q_data = quota_free.json()["quota"]
            assert q_data["plan_tier"] == "free"
            assert q_data["max_organizations"] == 1
            assert q_data["can_create_organization"] is False
            assert q_data["remaining_organizations"] == 0

        # At limit -> blocked (403)
        blocked_check = client.post(
            f"/api/workspace/organizations/check-create?tenant_id={tenant_id}",
            headers=headers,
            json={"current_org_count": max_orgs},
        )
        assert blocked_check.status_code == 403, blocked_check.text
        assert f"{max_orgs}/{max_orgs}" in blocked_check.json()["detail"]


def test_manager_role_clerk_mapping_fallback_and_resolution(isolated_env, monkeypatch: pytest.MonkeyPatch):
    """Manager maps to Clerk org:manager, falls back to org:member when Clerk rejects custom roles
    (422), and resolves org:manager back to workspace role Manager.
    """
    from backend.database import get_db_connection
    from backend.routers import workspace_suite as ws_router

    assert ws_router._clerk_role_for_workspace("Owner") == "org:admin"
    assert ws_router._clerk_role_for_workspace("Admin") == "org:admin"
    assert ws_router._clerk_role_for_workspace("Manager") == "org:manager"
    assert ws_router._clerk_role_for_workspace("Member") == "org:member"

    # Verify fallback to org:member when Clerk Free prod returns 422 for org:manager
    sent_roles: list[str] = []

    class _FakeResp:
        def __init__(self, status_code: int, payload: dict):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    def _fake_post(url: str, headers: dict, json: dict, timeout: float):
        sent_roles.append(json["role"])
        if json["role"] == "org:manager":
            return _FakeResp(422, {"errors": [{"code": "unsupported_subscription_plan_features"}]})
        return _FakeResp(201, {"id": "orginv_fallback_123", "url": "https://omnivoice.chat/invite"})

    monkeypatch.setenv("CLERK_SECRET_KEY", "sk_test_dummy")
    monkeypatch.setenv("OFFLINE_AI_ONLY", "0")
    monkeypatch.setattr(ws_router.httpx, "post", _fake_post)

    invite_result = ws_router._try_clerk_org_invite(
        email="ops.manager@gmail.com",
        role="Manager",
        clerk_org_id="org_test_123",
        public_metadata={"workspace_role": "Manager"},
    )
    assert sent_roles == ["org:manager", "org:member"]
    assert invite_result["invited"] is True
    assert invite_result["invitation_id"] == "orginv_fallback_123"

    # Verify org:manager stored in user_workspace_memberships resolves to Manager via /me/role
    monkeypatch.setenv("OFFLINE_AI_ONLY", "1")
    owner_mgr_sync = _clerk_login(
        "user_owner_mgr",
        "owner.mgr@gmail.com",
        "Org",
        "Owner",
        org_id="org_manager_resolve_test",
        org_slug="org_manager_resolve_test",
        org_role="org:admin",
    )
    tenant_id = owner_mgr_sync["user"]["tenant_id"]
    mgr_sync = _clerk_login(
        "user_mgr_1",
        "morgan.mgr@gmail.com",
        "Morgan",
        "Manager",
        org_id="org_manager_resolve_test",
        org_slug="org_manager_resolve_test",
        org_role="org:manager",
    )
    mgr_token = mgr_sync["token"]
    with get_db_connection() as conn:
        conn.execute(
            "UPDATE user_workspace_memberships SET role = 'org:manager' WHERE tenant_id = ? AND user_id = ?",
            (tenant_id, mgr_sync["user"]["id"]),
        )
        conn.commit()
    role_resp = client.get(
        f"/api/workspace/me/role?tenant_id={tenant_id}",
        headers={"Authorization": f"Bearer {mgr_token}", "X-Workspace-ID": tenant_id},
    )
    assert role_resp.status_code == 200, role_resp.text
    assert role_resp.json()["role"] == "Manager"


def test_strict_role_hierarchy_owner_manager_admin_member_and_no_owner_assignment(isolated_env):
    """Strict hierarchy: Owner (4) > Manager (3) > Admin (2) > Member (1).
    - Owner can assign Manager, Admin, or Member to anyone, NEVER Owner (403).
    - Manager is one level down from Owner and can delete Jira tasks; Admin cannot delete Jira tasks (403).
    """
    owner_sync = _clerk_login(
        "user_hier_owner",
        "hier.owner@gmail.com",
        "Hier",
        "Owner",
        org_id="org_hier_test",
        org_slug="org_hier_test",
        org_role="org:admin",
    )
    tenant_id = owner_sync["user"]["tenant_id"]
    owner_headers = {"Authorization": f"Bearer {owner_sync['token']}", "X-Workspace-ID": tenant_id}

    # Owner metadata reflects strict hierarchy and assignable_roles excluding Owner
    me_owner = client.get(f"/api/workspace/me/role?tenant_id={tenant_id}", headers=owner_headers).json()
    assert me_owner["role"] == "Owner"
    assert me_owner["role_rank"] == 4
    assert me_owner["hierarchy"] == ["Owner", "Manager", "Admin", "Member"]
    assert me_owner["assignable_roles"] == ["Manager", "Admin", "Member"]
    assert "Owner" not in me_owner["assignable_roles"]

    # Owner CANNOT invite someone as Owner (403)
    assert client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=owner_headers,
        json={"name": "Second Owner", "email": "second.owner@gmail.com", "role": "Owner"},
    ).status_code == 403

    # Owner invites Manager and Admin
    mgr_inv = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=owner_headers,
        json={"name": "Maya Manager", "email": "maya.manager@gmail.com", "role": "Manager"},
    )
    assert mgr_inv.status_code == 200
    mgr_member_id = mgr_inv.json()["member"]["id"]

    adm_inv = client.post(
        f"/api/workspace/team/invite?tenant_id={tenant_id}",
        headers=owner_headers,
        json={"name": "Alex Admin", "email": "alex.admin@gmail.com", "role": "Admin"},
    )
    assert adm_inv.status_code == 200
    adm_member_id = adm_inv.json()["member"]["id"]

    # Owner CANNOT promote Manager or Admin to Owner (403)
    assert client.patch(
        f"/api/workspace/team/members/{mgr_member_id}?tenant_id={tenant_id}",
        headers=owner_headers,
        json={"role": "Owner"},
    ).status_code == 403

    # Owner CAN reassign between Manager, Admin, and Member
    assert client.patch(
        f"/api/workspace/team/members/{adm_member_id}?tenant_id={tenant_id}",
        headers=owner_headers,
        json={"role": "Member"},
    ).status_code == 200
    assert client.patch(
        f"/api/workspace/team/members/{adm_member_id}?tenant_id={tenant_id}",
        headers=owner_headers,
        json={"role": "Admin"},
    ).status_code == 200

    # Log in Manager & Admin and verify rank order: Manager (3) > Admin (2)
    mgr_sync = _clerk_login("user_hier_mgr", "maya.manager@gmail.com", "Maya", "Manager", org_id=tenant_id)
    adm_sync = _clerk_login("user_hier_adm", "alex.admin@gmail.com", "Alex", "Admin", org_id=tenant_id)
    mgr_headers = {"Authorization": f"Bearer {mgr_sync['token']}", "X-Workspace-ID": tenant_id}
    adm_headers = {"Authorization": f"Bearer {adm_sync['token']}", "X-Workspace-ID": tenant_id}

    me_mgr = client.get(f"/api/workspace/me/role?tenant_id={tenant_id}", headers=mgr_headers).json()
    me_adm = client.get(f"/api/workspace/me/role?tenant_id={tenant_id}", headers=adm_headers).json()
    assert me_mgr["role"] == "Manager" and me_mgr["role_rank"] == 3 and me_mgr["can_delete_jira_tasks"] is True
    assert me_adm["role"] == "Admin" and me_adm["role_rank"] == 2 and me_adm["can_delete_jira_tasks"] is False

    # Admin can create Jira task, cannot delete it (403); Manager (higher rank) CAN delete it (200)
    t_res = client.post(
        f"/api/workspace/jira/tasks?tenant_id={tenant_id}",
        headers=adm_headers,
        json={"tenant_id": tenant_id, "title": "Hierarchy test task"},
    )
    assert t_res.status_code == 200
    tid = t_res.json()["task"]["id"]
    assert client.delete(f"/api/workspace/jira/tasks/{tid}?tenant_id={tenant_id}", headers=adm_headers).status_code == 403
    assert client.delete(f"/api/workspace/jira/tasks/{tid}?tenant_id={tenant_id}", headers=mgr_headers).status_code == 200

