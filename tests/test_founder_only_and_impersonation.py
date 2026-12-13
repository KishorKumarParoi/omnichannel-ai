"""End-to-end tests verifying:
1. Platform Founder access is strictly restricted to kishor.ruet.cse@gmail.com (and hidden/403 for every other user).
2. Founder Master Impersonation gives kishor.ruet.cse@gmail.com full write access to set up any customer's
   AI Voice Agent, Website, CRM, and MCP/Agent Brain memory without leaking data into Kishor's own workspace.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.database import init_db
from backend.platform_ops import init_platform_ops_tables
from backend.routers import auth as auth_router
from backend.routers import founder_support
from backend.workspace_suite import init_workspace_suite_tables

client = TestClient(app)


@pytest.fixture
def isolated_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    db_file = tmp_path / "founder_only_imp.db"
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
    # Even if someone sets PLATFORM_SUPER_ADMINS to another email, ONLY kishor.ruet.cse@gmail.com is Founder
    monkeypatch.setenv("PLATFORM_SUPER_ADMINS", "sneaky.other@example.com")
    auth_router.ACTIVE_SESSIONS.clear()
    founder_support._TABLES_READY = False
    init_db(force=True)
    init_platform_ops_tables()
    init_workspace_suite_tables()
    yield db_file
    auth_router.ACTIVE_SESSIONS.clear()
    founder_support._TABLES_READY = False


def _clerk_login(clerk_user_id: str, email: str, first_name: str, org_id: str) -> dict:
    resp = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": clerk_user_id,
            "email": email,
            "first_name": first_name,
            "last_name": "User",
            "org_id": org_id,
            "org_name": f"{first_name} Business",
            "org_slug": org_id,
            "org_role": "org:admin",
        },
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_founder_strictly_kishor_only_and_universal_customer_setup(isolated_env):
    # 1. Sign in Platform Founder (kishor.ruet.cse@gmail.com) and Customer B (owner of org_customer_b)
    founder_sync = _clerk_login("user_founder_kishor", "kishor.ruet.cse@gmail.com", "Kishor", "org_founder_kishor")
    customer_sync = _clerk_login("user_cust_b", "sneaky.other@example.com", "Acme", "org_customer_b")

    founder_tid = founder_sync["user"]["tenant_id"]
    customer_tid = customer_sync["user"]["tenant_id"]
    founder_headers = {"Authorization": f"Bearer {founder_sync['token']}", "X-Workspace-ID": founder_tid}
    customer_headers = {"Authorization": f"Bearer {customer_sync['token']}", "X-Workspace-ID": customer_tid}

    # 2. Customer B (even though listed in PLATFORM_SUPER_ADMINS env & Owner of their org) is NOT Platform Founder
    r_cust_me = client.get("/api/workspace/founder/me", headers=customer_headers)
    assert r_cust_me.status_code == 200
    assert r_cust_me.json()["is_platform_founder"] is False
    assert r_cust_me.json()["super_admin_scope"] == "tenant_only"

    for method, path, body in [
        ("GET", "/api/workspace/founder/platform-overview", None),
        ("GET", "/api/workspace/founder/customers", None),
        ("POST", "/api/workspace/founder/impersonate", {"target_tenant_id": founder_tid}),
    ]:
        r = client.request(method, path, headers=customer_headers, json=body)
        assert r.status_code == 403, f"Expected 403 for customer on {path}, got {r.status_code}: {r.text}"

    # 3. Platform Founder (kishor.ruet.cse@gmail.com) is verified and sees Customer B in directory
    r_founder_me = client.get("/api/workspace/founder/me", headers=founder_headers)
    assert r_founder_me.status_code == 200
    assert r_founder_me.json()["is_platform_founder"] is True

    r_list = client.get("/api/workspace/founder/customers", headers=founder_headers)
    assert r_list.status_code == 200, r_list.text
    listed_tids = {c["tenant_id"] for c in r_list.json()["customers"]}
    assert customer_tid in listed_tids

    # 4. Founder starts audited impersonation into Customer B
    r_imp = client.post(
        "/api/workspace/founder/impersonate",
        headers=founder_headers,
        json={
            "target_tenant_id": customer_tid,
            "target_customer_email": "sneaky.other@example.com",
            "target_workspace_name": "Acme Business",
            "reason": "White-glove setup of Agent, Website, CRM, and Memory",
        },
    )
    assert r_imp.status_code == 200, r_imp.text
    imp_token = r_imp.json()["impersonation_token"]

    imp_headers = {
        "Authorization": f"Bearer {founder_sync['token']}",
        "X-Workspace-ID": customer_tid,
        "X-OmniVoice-Impersonation": imp_token,
    }

    # 5a. Setup Customer B's AI Voice Agent
    r_agent = client.post(
        "/api/workspace/agents",
        headers=imp_headers,
        json={"name": "Acme Receptionist", "role": "Front Desk", "instructions": "Book appointments for Acme."},
    )
    assert r_agent.status_code == 200, r_agent.text

    # 5b. Setup Customer B's Website
    r_site = client.post(
        "/api/provisioning/website",
        headers=imp_headers,
        json={
            "business_name": "Acme Dental Studio",
            "slug": "acme-dental-studio",
            "tagline": "Modern care",
            "hero_headline": "Book your visit in 30 seconds",
        },
    )
    assert r_site.status_code == 200, r_site.text

    # 5c. Setup Customer B's CRM contact
    r_crm = client.post(
        "/api/workspace/crm/customers",
        headers=imp_headers,
        json={"name": "Jane Lead", "email": "jane@acme.test", "phone": "+15551234567", "stage": "qualified"},
    )
    assert r_crm.status_code == 200, r_crm.text

    # 5d. Setup Customer B's Shared Memory (via resolve_authenticated_workspace_tenant in knowledge.py)
    r_mem = client.post(
        "/api/knowledge/memory",
        headers=imp_headers,
        json={"category": "policy", "title": "Acme Hours", "content": "Open 9am-6pm Mon-Fri"},
    )
    assert r_mem.status_code == 200, r_mem.text

    # 6. Verify Customer B owns all 4 items and Kishor's own workspace has NONE of them
    cust_agents = client.get("/api/workspace/agents", headers=customer_headers).json()
    assert any(a.get("name") == "Acme Receptionist" for a in cust_agents.get("agents", []))

    founder_agents = client.get("/api/workspace/agents", headers=founder_headers).json()
    assert not any(a.get("name") == "Acme Receptionist" for a in founder_agents.get("agents", []))

    cust_site = client.get("/api/provisioning/website", headers=customer_headers).json()
    assert (cust_site.get("website") or {}).get("business_name") == "Acme Dental Studio"

    founder_site = client.get("/api/provisioning/website", headers=founder_headers).json()
    assert (founder_site.get("website") or {}).get("business_name") != "Acme Dental Studio"

    cust_crm = client.get("/api/workspace/crm/customers", headers=customer_headers).json()
    assert any(c.get("name") == "Jane Lead" for c in cust_crm.get("customers", []))

    founder_crm = client.get("/api/workspace/crm/customers", headers=founder_headers).json()
    assert not any(c.get("name") == "Jane Lead" for c in founder_crm.get("customers", []))

    cust_mem = client.get("/api/knowledge/memory", headers=customer_headers).json()
    assert any("Open 9am-6pm Mon-Fri" in str(m.get("content") or "") for m in cust_mem.get("memories", []))

    founder_mem = client.get("/api/knowledge/memory", headers=founder_headers).json()
    assert not any("Open 9am-6pm Mon-Fri" in str(m.get("content") or "") for m in founder_mem.get("memories", []))


def test_founder_account_is_permanently_premium(isolated_env):
    """Platform Founder (kishor.ruet.cse@gmail.com / org_3NDgic1J1wgbalBcsUxzP3MMkgd)
    must ALWAYS resolve to active Premium tier (30 orgs), while normal tenants remain Free."""

    from backend.platform_ops import (
        PLATFORM_FOUNDER_ORG_ID,
        _resolve_effective_entitlement,
        get_organization_quota,
        update_tenant_entitlement,
    )

    # Even with no entitlement row, Founder org resolves to Premium (Active)
    ent = _resolve_effective_entitlement(PLATFORM_FOUNDER_ORG_ID)
    assert ent["plan_tier"] == "premium"
    assert ent["subscription_status"] == "Active"
    assert ent["is_trial_active"] is False

    # Even if someone writes 'free' into tenant_entitlements, Founder org auto-heals to Premium
    update_tenant_entitlement(PLATFORM_FOUNDER_ORG_ID, "free", 0, actor="test_downgrade")
    healed = _resolve_effective_entitlement(PLATFORM_FOUNDER_ORG_ID)
    assert healed["plan_tier"] == "premium"
    assert healed["subscription_status"] == "Active"

    # Org quota for Founder is 30 (Premium), while normal customer org stays 1 (Free)
    founder_quota = get_organization_quota(
        PLATFORM_FOUNDER_ORG_ID, email="kishor.ruet.cse@gmail.com"
    )
    assert founder_quota["plan_tier"] == "premium"
    assert founder_quota["max_organizations"] == 30

    normal_quota = get_organization_quota("org_normal_customer_1", email="buyer@example.com")
    assert normal_quota["plan_tier"] == "free"
    assert normal_quota["max_organizations"] == 3

    # /api/auth/clerk-sync for Founder returns is_platform_founder=True and permanent Premium
    res = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_founder_premium_test",
            "email": "kishor.ruet.cse@gmail.com",
            "name": "Kishor Kumar Paroi",
            "org_id": PLATFORM_FOUNDER_ORG_ID,
            "org_name": "Kishor Kumar's Organization",
            "org_role": "org:admin",
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["is_platform_founder"] is True
    assert body["user"]["plan"] == "premium"
    assert body["billing_plan"]["plan_tier"] == "premium"
    assert body["organization_quota"]["max_organizations"] == 30


def test_founder_customer_directory_finds_db_and_clerk_customers(isolated_env, monkeypatch):
    """Founder customer directory must resolve customers from tenants (no slug), tenant_entitlements,
    User_database.tenant_id, and live Clerk directory fallback."""
    from backend.database import DBConnectionContext
    from backend.platform_ops import update_tenant_entitlement

    # Seed a tenant + entitlement directly in DB
    with DBConnectionContext() as db:
        db.execute(
            "INSERT OR REPLACE INTO tenants (id, name, phone_number, address, currency, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            ("org_josephite_db", "Josephite Studio", "+15550001111", "Austin, TX", "USD", "2026-12-12T00:00:00Z"),
        )
    update_tenant_entitlement("org_josephite_db", "standard", 0, actor="test", mark_paid=True)

    # Mock Clerk directory fallback returning kishor.josephite@gmail.com
    monkeypatch.setattr(
        founder_support,
        "_fetch_clerk_directory_customers",
        lambda q="": [
            {
                "tenant_id": "org_josephite_clerk",
                "workspace_name": "Kishor Josephite Org",
                "customer_email": "kishor.josephite@gmail.com",
                "phone_number": "",
                "plan_tier": "free",
                "source": "clerk_org",
                "created_at": "2026-12-12T00:00:00Z",
            }
        ],
    )

    founder_sync = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_founder_dir_test",
            "email": "kishor.ruet.cse@gmail.com",
            "name": "Kishor Kumar Paroi",
            "org_id": "org_3NDgic1J1wgbalBcsUxzP3MMkgd",
            "org_name": "Kishor Kumar's Organization",
            "org_role": "org:admin",
        },
    )
    assert founder_sync.status_code == 200
    founder_token = founder_sync.json()["token"]
    headers = {
        "Authorization": f"Bearer {founder_token}",
        "X-Workspace-ID": "org_3NDgic1J1wgbalBcsUxzP3MMkgd",
    }

    # Search for kishor.josephite@gmail.com finds the Clerk customer
    res_q = client.get("/api/workspace/founder/customers?q=kishor.josephite@gmail.com", headers=headers)
    assert res_q.status_code == 200, res_q.text
    rows = res_q.json()["customers"]
    assert any(r["customer_email"] == "kishor.josephite@gmail.com" and r["tenant_id"] == "org_josephite_clerk" for r in rows)

    # Full list includes DB tenant with enriched plan_tier from tenant_entitlements
    res_all = client.get("/api/workspace/founder/customers", headers=headers)
    assert res_all.status_code == 200, res_all.text
    all_rows = res_all.json()["customers"]
    db_row = next((r for r in all_rows if r["tenant_id"] == "org_josephite_db"), None)
    assert db_row is not None
    assert db_row["workspace_name"] == "Josephite Studio"
    assert db_row["plan_tier"] == "standard"

    # Platform overview counts tenant_entitlements properly
    res_ov = client.get("/api/workspace/founder/platform-overview", headers=headers)
    assert res_ov.status_code == 200, res_ov.text
    assert res_ov.json()["platform"]["plan_breakdown"]["standard"] >= 1
