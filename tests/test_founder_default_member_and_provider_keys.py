"""Comprehensive tests for:
1. Default Platform FOUNDER (`kishor.ruet.cse@gmail.com`) automatic workspace membership & SUPER ADMIN Master access.
2. Strict zero-count exclusion of the default FOUNDER across team members, manager/owner reports, bootstrap, and org quotas.
3. Founder-only per-tenant Vapi, Telnyx, and Antigravity API key setup + encrypted storage + runtime resolver isolation.
"""

from __future__ import annotations

import json
from pathlib import Path
import uuid

import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.database import DBConnectionContext, init_db
from backend.founder_access import (
    PLATFORM_FOUNDER_EMAIL,
    PLATFORM_FOUNDER_ROLE,
    backfill_default_founder_memberships,
)
from backend.platform_ops import get_organization_quota, init_platform_ops_tables
from backend.routers import auth as auth_router
from backend.routers import founder_support
from backend.tenant_provider_keys import (
    resolve_tenant_antigravity_credentials,
    resolve_tenant_telnyx_credentials,
    resolve_tenant_vapi_credentials,
)
from backend.workspace_suite import get_workspace_bootstrap, init_workspace_suite_tables

client = TestClient(app)


@pytest.fixture
def isolated_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    db_file = tmp_path / "founder_default_keys.db"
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
    monkeypatch.setenv("VAPI_API_KEY", "vapi_plat_secret_9999")
    monkeypatch.setenv("VAPI_PUBLIC_KEY", "pub_platform_default_0001")
    monkeypatch.setenv("VAPI_ASSISTANT_ID", "asst_platform_default_0001")
    monkeypatch.setenv("VAPI_PHONE_NUMBER_ID", "ph_platform_default_0001")
    monkeypatch.setenv("VAPI_SQUAD_ID", "sq_platform_default_0001")
    monkeypatch.setenv("TELNYX_API_KEY", "KEY0_PLATFORM_DEFAULT_9999")
    monkeypatch.setenv("TELNYX_PHONE_NUMBER", "+16172718180")
    monkeypatch.setenv("TELNYX_CONNECTION_ID", "conn_platform_default")
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaPlatformDefaultKey9999")

    auth_router.ACTIVE_SESSIONS.clear()
    founder_support._TABLES_READY = False
    init_db(force=True)
    init_platform_ops_tables()
    init_workspace_suite_tables()
    yield db_file
    auth_router.ACTIVE_SESSIONS.clear()
    founder_support._TABLES_READY = False


def _clerk_login(
    clerk_user_id: str,
    email: str,
    first_name: str,
    org_id: str,
    *,
    org_name: str = "",
) -> dict:
    resp = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": clerk_user_id,
            "email": email,
            "first_name": first_name,
            "last_name": "Owner",
            "org_id": org_id,
            "org_name": org_name or f"{first_name} Business",
            "org_slug": org_id,
            "org_role": "org:admin",
        },
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_default_founder_attached_across_workspaces_super_admin_and_never_counted(isolated_env):
    # 1. Business users create workspaces via Clerk Sync, Signup, and Blueprint Onboard
    cust_a = _clerk_login(
        "user_cust_alpha",
        "owner.alpha@example.com",
        "Alpha",
        "org_alpha_biz_01",
        org_name="Alpha MedSpa",
    )
    tid_a = cust_a["user"]["org_id"]
    headers_a = {"Authorization": f"Bearer {cust_a['token']}", "X-Workspace-ID": tid_a}

    signup_b = client.post(
        "/api/auth/signup",
        json={
            "email": "owner.beta@example.com",
            "password": "securepassword123",
            "company_name": "Beta Dental Clinic",
            "first_name": "Beta",
            "last_name": "Dentist",
        },
    )
    assert signup_b.status_code == 200, signup_b.text
    tid_b = signup_b.json()["tenant_id"]

    onboard_c = client.post(
        "/api/blueprint/onboard-customer",
        json={
            "business_name": "Gamma Hair Studio",
            "vertical": "salon",
            "phone_number": "+15550002233",
            "address": "100 Main St, Boston, MA",
        },
    )
    assert onboard_c.status_code == 200, onboard_c.text
    tid_c = onboard_c.json()["tenant_id"]

    # Seed a legacy tenant row and verify backfill attaches default founder
    with DBConnectionContext() as db:
        db.execute(
            "INSERT OR REPLACE INTO tenants (id, name, phone_number, address, currency, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            ("org_legacy_delta", "Delta Legacy Spa", "+15550001122", "Boston, MA", "USD", "2026-12-01T00:00:00Z"),
        )
    attached_count = backfill_default_founder_memberships()
    assert attached_count >= 4

    # 2. Platform Founder signs in -> role is FOUNDER & gets all org_* workspaces
    founder_sync = _clerk_login(
        "user_kishor_founder",
        PLATFORM_FOUNDER_EMAIL,
        "Kishor",
        "org_3NDgic1J1wgbalBcsUxzP3MMkgd",
        org_name="Kishor Master Org",
    )
    assert founder_sync["is_platform_founder"] is True
    assert founder_sync["is_founder"] is True
    assert founder_sync["is_super_admin"] is True
    assert founder_sync["role"] == PLATFORM_FOUNDER_ROLE
    founder_token = founder_sync["token"]

    member_orgs = {m["tenant_id"]: m["role"] for m in founder_sync["member_workspaces"]}
    assert member_orgs.get(tid_a) == PLATFORM_FOUNDER_ROLE
    assert member_orgs.get("org_legacy_delta") == PLATFORM_FOUNDER_ROLE

    # 3. Founder has SUPER ADMIN Master access inside Customer A, B, and C workspaces
    for target_tid in (tid_a, tid_b, tid_c):
        f_headers = {"Authorization": f"Bearer {founder_token}", "X-Workspace-ID": target_tid}
        me_role = client.get(f"/api/workspace/me/role?tenant_id={target_tid}", headers=f_headers)
        assert me_role.status_code == 200, me_role.text
        role_data = me_role.json()
        assert role_data["role"] == PLATFORM_FOUNDER_ROLE
        assert role_data["role_rank"] == 5
        assert role_data["is_founder"] is True
        assert role_data["is_super_admin"] is True
        assert role_data["is_platform_founder"] is True
        assert role_data["can_access_founder_console"] is True
        assert role_data["super_admin_scope"] == "platform_master"
        assert role_data["is_owner"] is True

        # Founder can read & manage customer workspace resources directly
        ag_res = client.get(f"/api/workspace/agents?tenant_id={target_tid}", headers=f_headers)
        assert ag_res.status_code == 200, ag_res.text
        ov_res = client.get(f"/api/workspace/founder/overview?tenant_id={target_tid}", headers=f_headers)
        assert ov_res.status_code == 200, ov_res.text

    # 4. Zero-count exclusion across team members, founder/manager overviews, bootstrap & quotas
    tm_empty = client.get(f"/api/workspace/team/members?tenant_id={tid_a}", headers=headers_a).json()
    assert tm_empty["members"] == []
    assert tm_empty["total_count"] == 0
    assert tm_empty["active_count"] == 0
    assert tm_empty["pending_count"] == 0
    assert tm_empty["platform_founder"]["email"] == PLATFORM_FOUNDER_EMAIL
    assert tm_empty["platform_founder"]["role"] == PLATFORM_FOUNDER_ROLE
    assert tm_empty["platform_founder"]["exclude_from_count"] is True

    # With include_founder=true, raw row is returned while counts stay 0
    tm_with_founder = client.get(
        f"/api/workspace/team/members?tenant_id={tid_a}&include_founder=true",
        headers=headers_a,
    ).json()
    assert len(tm_with_founder["members"]) == 1
    assert tm_with_founder["members"][0]["role"] == PLATFORM_FOUNDER_ROLE
    assert tm_with_founder["total_count"] == 0

    # Invite 2 real members -> counts must be 2 (NOT 3)
    inv_1 = client.post(
        f"/api/workspace/team/invite?tenant_id={tid_a}",
        headers=headers_a,
        json={"name": "Maya Manager", "email": "maya@alpha.example", "role": "Manager"},
    )
    assert inv_1.status_code == 200, inv_1.text
    inv_2 = client.post(
        f"/api/workspace/team/invite?tenant_id={tid_a}",
        headers=headers_a,
        json={"name": "Sam Staff", "email": "sam@alpha.example", "role": "Member"},
    )
    assert inv_2.status_code == 200, inv_2.text

    tm_two = client.get(f"/api/workspace/team/members?tenant_id={tid_a}", headers=headers_a).json()
    assert len(tm_two["members"]) == 2
    assert tm_two["total_count"] == 2
    assert tm_two["pending_count"] == 2
    assert tm_two["active_count"] == 0
    assert all(m["email"] != PLATFORM_FOUNDER_EMAIL for m in tm_two["members"])

    owner_ov = client.get(f"/api/workspace/founder/overview?tenant_id={tid_a}", headers=headers_a).json()["founder"]
    assert owner_ov["summary_counts"]["total_members"] == 2
    assert len(owner_ov["members_report"]) == 2
    assert all(m["email"] != PLATFORM_FOUNDER_EMAIL for m in owner_ov["members_report"])

    mgr_ov = client.get(f"/api/workspace/manager/overview?tenant_id={tid_a}", headers=headers_a).json()["manager"]
    assert mgr_ov["team_summary"]["total_members"] == 2
    assert len(mgr_ov["member_reports"]) == 2
    assert all(m["email"] != PLATFORM_FOUNDER_EMAIL for m in mgr_ov["member_reports"])

    boot = get_workspace_bootstrap(tid_a)
    assert boot["team_member_count"] == 2
    assert len(boot["team_members"]) == 2
    assert boot["platform_founder"]["role"] == PLATFORM_FOUNDER_ROLE

    # Customer A stays on Free tier (3 orgs), and Founder's org quota only counts owned org (1), NOT customer orgs!
    cust_quota = get_organization_quota(tid_a, email="owner.alpha@example.com")
    assert cust_quota["plan_tier"] == "free"
    assert cust_quota["max_organizations"] == 3

    founder_quota = get_organization_quota(
        "org_3NDgic1J1wgbalBcsUxzP3MMkgd",
        user_id=founder_sync["user"]["id"],
        email=PLATFORM_FOUNDER_EMAIL,
    )
    assert founder_quota["plan_tier"] == "premium"
    assert founder_quota["current_organizations"] == 1

    # Founder customers directory preserves Customer A's real email (not overwritten by Kishor's email)
    dir_res = client.get(
        "/api/workspace/founder/customers",
        headers={"Authorization": f"Bearer {founder_token}", "X-Workspace-ID": "org_3NDgic1J1wgbalBcsUxzP3MMkgd"},
    )
    assert dir_res.status_code == 200, dir_res.text
    row_a = next(c for c in dir_res.json()["customers"] if c["tenant_id"] == tid_a)
    assert row_a["customer_email"] == "owner.alpha@example.com"
    assert row_a["workspace_name"] == "Alpha MedSpa"

    # 5. Protections: cannot invite FOUNDER role, cannot invite Kishor again, cannot edit/delete default FOUNDER
    assert client.post(
        f"/api/workspace/team/invite?tenant_id={tid_a}",
        headers=headers_a,
        json={"email": "rogue@alpha.example", "role": "FOUNDER"},
    ).status_code == 403

    assert client.post(
        f"/api/workspace/team/invite?tenant_id={tid_a}",
        headers=headers_a,
        json={"email": PLATFORM_FOUNDER_EMAIL, "role": "Admin"},
    ).status_code == 409

    founder_member_id = tm_empty["platform_founder"]["id"]
    assert client.patch(
        f"/api/workspace/team/members/{founder_member_id}?tenant_id={tid_a}",
        headers=headers_a,
        json={"role": "Member"},
    ).status_code == 403
    assert client.delete(
        f"/api/workspace/team/members/{founder_member_id}?tenant_id={tid_a}",
        headers=headers_a,
    ).status_code == 403


def test_founder_per_user_vapi_telnyx_antigravity_keys_setup_and_isolation(isolated_env):
    # Sign in Customer A, Customer B, and Platform Founder
    cust_a = _clerk_login("user_a", "owner.a@clinic.test", "Clinic A", "org_clinic_a")
    cust_b = _clerk_login("user_b", "owner.b@salon.test", "Salon B", "org_salon_b")
    founder_sync = _clerk_login(
        "user_founder",
        PLATFORM_FOUNDER_EMAIL,
        "Kishor",
        "org_3NDgic1J1wgbalBcsUxzP3MMkgd",
    )

    tid_a = cust_a["user"]["org_id"]
    tid_b = cust_b["user"]["org_id"]
    cust_a_headers = {"Authorization": f"Bearer {cust_a['token']}", "X-Workspace-ID": tid_a}
    founder_headers = {
        "Authorization": f"Bearer {founder_sync['token']}",
        "X-Workspace-ID": "org_3NDgic1J1wgbalBcsUxzP3MMkgd",
    }

    # 1. Non-founder Owner gets 403 on ALL provider-keys Founder endpoints
    assert client.get("/api/workspace/founder/provider-keys", headers=cust_a_headers).status_code == 403
    assert client.get(f"/api/workspace/founder/provider-keys/{tid_a}", headers=cust_a_headers).status_code == 403
    assert (
        client.put(
            f"/api/workspace/founder/provider-keys/{tid_a}",
            headers=cust_a_headers,
            json={"vapi_api_key": "stolen"},
        ).status_code
        == 403
    )
    assert client.delete(f"/api/workspace/founder/provider-keys/{tid_a}", headers=cust_a_headers).status_code == 403

    # 2. Founder configures custom Vapi, Telnyx, and Antigravity API keys for Customer A
    vapi_secret = "vapi_priv_custom_clinicA_8877"
    telnyx_secret = "KEY0_CUSTOM_TELNYX_CLINICA_4455"
    ag_secret = "AIzaCustomAntigravityKeyClinicA1234"

    put_res = client.put(
        f"/api/workspace/founder/provider-keys/{tid_a}",
        headers=founder_headers,
        json={
            "vapi_api_key": vapi_secret,
            "vapi_public_key": "pub_custom_clinica_1111",
            "vapi_assistant_id": "asst_custom_clinica_2222",
            "vapi_phone_number_id": "ph_custom_clinica_3333",
            "vapi_squad_id": "sq_custom_clinica_4444",
            "use_custom_vapi": True,
            "telnyx_api_key": telnyx_secret,
            "telnyx_phone_number": "+14155550199",
            "telnyx_connection_id": "conn_custom_clinica_5555",
            "telnyx_messaging_profile_id": "msg_custom_clinica_6666",
            "use_custom_telnyx": True,
            "antigravity_api_key": ag_secret,
            "antigravity_model": "gemini-4-neon",
            "antigravity_base_url": "https://ag-gateway.clinic-a.example/v1",
            "use_custom_antigravity": True,
            "notes": "Clinic A owns dedicated Vapi/Telnyx/Antigravity billing",
        },
    )
    assert put_res.status_code == 200, put_res.text
    cfg = put_res.json()["config"]
    assert cfg["vapi_api_key_configured"] is True
    assert cfg["telnyx_api_key_configured"] is True
    assert cfg["antigravity_api_key_configured"] is True
    assert cfg["vapi_configured"] is True
    assert cfg["telnyx_configured"] is True
    assert cfg["antigravity_configured"] is True
    assert cfg["vapi_public_key"] == "pub_custom_clinica_1111"
    assert cfg["vapi_assistant_id"] == "asst_custom_clinica_2222"
    assert cfg["telnyx_phone_number"] == "+14155550199"
    assert cfg["antigravity_model"] == "gemini-4-neon"

    # Never leak plaintext secret keys in ANY API response!
    dumped_put = json.dumps(put_res.json())
    assert vapi_secret not in dumped_put
    assert telnyx_secret not in dumped_put
    assert ag_secret not in dumped_put

    get_res = client.get(f"/api/workspace/founder/provider-keys/{tid_a}", headers=founder_headers)
    assert get_res.status_code == 200
    dumped_get = json.dumps(get_res.json())
    assert vapi_secret not in dumped_get
    assert telnyx_secret not in dumped_get
    assert ag_secret not in dumped_get
    assert "••••" in get_res.json()["config"]["vapi_api_key_masked"]

    list_res = client.get("/api/workspace/founder/provider-keys", headers=founder_headers)
    assert list_res.status_code == 200
    assert any(item["tenant_id"] == tid_a for item in list_res.json()["items"])
    assert vapi_secret not in json.dumps(list_res.json())

    # Customer directory reflects custom key badges for Clinic A and false for Salon B
    cust_dir = client.get("/api/workspace/founder/customers", headers=founder_headers).json()["customers"]
    dir_a = next(c for c in cust_dir if c["tenant_id"] == tid_a)
    dir_b = next(c for c in cust_dir if c["tenant_id"] == tid_b)
    assert dir_a["provider_keys_status"]["vapi_configured"] is True
    assert dir_a["provider_keys_status"]["telnyx_configured"] is True
    assert dir_a["provider_keys_status"]["antigravity_configured"] is True
    assert dir_b["provider_keys_status"]["any_custom_configured"] is False

    # 3. Runtime resolvers use Clinic A's custom credentials and fall back to platform defaults for Salon B
    a_vapi = resolve_tenant_vapi_credentials(tid_a)
    assert a_vapi["source"] == "tenant_custom"
    assert a_vapi["api_key"] == vapi_secret
    assert a_vapi["public_key"] == "pub_custom_clinica_1111"
    assert a_vapi["assistant_id"] == "asst_custom_clinica_2222"
    assert a_vapi["phone_number_id"] == "ph_custom_clinica_3333"
    assert a_vapi["squad_id"] == "sq_custom_clinica_4444"

    a_telnyx = resolve_tenant_telnyx_credentials(tid_a)
    assert a_telnyx["source"] == "tenant_custom"
    assert a_telnyx["api_key"] == telnyx_secret
    assert a_telnyx["phone_number"] == "+14155550199"
    assert a_telnyx["connection_id"] == "conn_custom_clinica_5555"

    a_ag = resolve_tenant_antigravity_credentials(tid_a)
    assert a_ag["source"] == "tenant_custom"
    assert a_ag["api_key"] == ag_secret
    assert a_ag["model"] == "gemini-4-neon"
    assert a_ag["base_url"] == "https://ag-gateway.clinic-a.example/v1"

    b_vapi = resolve_tenant_vapi_credentials(tid_b)
    assert b_vapi["source"] == "platform_default"
    assert b_vapi["api_key"] == "vapi_plat_secret_9999"
    b_telnyx = resolve_tenant_telnyx_credentials(tid_b)
    assert b_telnyx["source"] == "platform_default"
    assert b_telnyx["api_key"] == "KEY0_PLATFORM_DEFAULT_9999"
    b_ag = resolve_tenant_antigravity_credentials(tid_b)
    assert b_ag["source"] == "platform_default"
    assert b_ag["api_key"] == "AIzaPlatformDefaultKey9999"

    # WebRTC config endpoint routes tenant_id=tid_a to Clinic A's custom Vapi config, and tid_b to platform default
    vc_a = client.get(f"/api/voice/vapi-config?tenant_id={tid_a}").json()
    assert vc_a["credential_source"] == "tenant_custom"
    assert vc_a["publicKey"] == "pub_custom_clinica_1111"
    assert vc_a["assistantId"] == "asst_custom_clinica_2222"
    assert vc_a["squadId"] == "sq_custom_clinica_4444"

    vc_b = client.get(f"/api/voice/vapi-config?tenant_id={tid_b}").json()
    assert vc_b["credential_source"] == "platform_default"
    assert vc_b["publicKey"] == "pub_platform_default_0001"

    # 4. Partial update preserves untouched encrypted secrets, and clear_telnyx_api_key clears ONLY Telnyx key
    partial = client.put(
        f"/api/workspace/founder/provider-keys/{tid_a}",
        headers=founder_headers,
        json={
            "clear_telnyx_api_key": True,
            "notes": "Updated notes without touching Vapi or Antigravity secrets",
        },
    )
    assert partial.status_code == 200
    pcfg = partial.json()["config"]
    assert pcfg["vapi_api_key_configured"] is True
    assert pcfg["antigravity_api_key_configured"] is True
    assert pcfg["telnyx_api_key_configured"] is False
    assert resolve_tenant_vapi_credentials(tid_a)["api_key"] == vapi_secret
    assert resolve_tenant_antigravity_credentials(tid_a)["api_key"] == ag_secret
    assert resolve_tenant_telnyx_credentials(tid_a)["api_key"] == "KEY0_PLATFORM_DEFAULT_9999"

    # 5. Disabling use_custom_vapi falls back to platform defaults without deleting custom config
    toggle_off = client.put(
        f"/api/workspace/founder/provider-keys/{tid_a}",
        headers=founder_headers,
        json={"use_custom_vapi": False},
    )
    assert toggle_off.status_code == 200
    assert resolve_tenant_vapi_credentials(tid_a)["source"] == "platform_default"
    assert resolve_tenant_vapi_credentials(tid_a)["api_key"] == "vapi_plat_secret_9999"

    # 6. DELETE resets everything back to platform defaults
    del_res = client.delete(f"/api/workspace/founder/provider-keys/{tid_a}", headers=founder_headers)
    assert del_res.status_code == 200
    assert del_res.json()["reset"] is True
    assert resolve_tenant_vapi_credentials(tid_a)["source"] == "platform_default"
    assert resolve_tenant_antigravity_credentials(tid_a)["source"] == "platform_default"
