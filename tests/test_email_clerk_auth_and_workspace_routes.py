"""
Unit tests for email-authenticated Clerk signup/login flows, tenant provisioning,
stateless session resolution, and /workspace.html + /assets static serving.
Uses isolated temporary SQLite databases only (never prod).
"""

from concurrent.futures import ThreadPoolExecutor
import os
import sys
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

os.environ.setdefault("SALON_DB_PATH", "test_email_clerk_auth_init.db")

from backend import app as app_module
from backend.app import app
from backend.database import get_tenant, init_db
from backend.routers import auth as auth_router
from core.blueprint.tenant_manager import tenant_registry

client = TestClient(app)


@pytest.fixture(autouse=True)
def isolated_env(tmp_path, monkeypatch):
    db_file = tmp_path / "test_email_clerk_auth.db"
    excel_file = tmp_path / "test_email_clerk_auth.xlsx"
    monkeypatch.setenv("DATABASE_URL", "")
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    monkeypatch.setenv("SALON_EXCEL_PATH", str(excel_file))
    monkeypatch.setenv("SALON_ADMIN_KEY", "test-secret-admin-key")
    auth_router.ACTIVE_SESSIONS.clear()
    init_db()
    yield
    auth_router.ACTIVE_SESSIONS.clear()
    if os.path.exists("test_email_clerk_auth_init.db"):
        try:
            os.remove("test_email_clerk_auth_init.db")
        except OSError:
            pass


def test_clerk_sync_email_signup_provisions_real_tenant_not_salon_fallback():
    res = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_email_otp_001",
            "email": "jane.doe@example.com",
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["status"] == "success"
    tenant_id = data["user"]["tenant_id"]
    assert tenant_id == "tenant_jane_doe"
    assert data["tenant"]["id"] == tenant_id
    assert data["tenant"]["id"] != "salon"
    assert get_tenant(tenant_id)["id"] == tenant_id


def test_multiple_email_signups_preserve_prior_tenants_in_sqlite():
    res_a = client.post(
        "/api/auth/clerk-sync",
        json={"clerk_user_id": "user_a", "email": "alpha@example.com"},
    )
    res_b = client.post(
        "/api/auth/clerk-sync",
        json={"clerk_user_id": "user_b", "email": "beta@example.com"},
    )
    assert res_a.status_code == 200
    assert res_b.status_code == 200
    tid_a = res_a.json()["user"]["tenant_id"]
    tid_b = res_b.json()["user"]["tenant_id"]
    assert tid_a != tid_b
    assert get_tenant(tid_a)["id"] == tid_a
    assert get_tenant(tid_b)["id"] == tid_b


def test_cross_domain_same_local_part_emails_get_distinct_tenants():
    res_1 = client.post(
        "/api/auth/clerk-sync",
        json={"clerk_user_id": "user_acme", "email": "alex@acme.com"},
    )
    res_2 = client.post(
        "/api/auth/clerk-sync",
        json={"clerk_user_id": "user_beta", "email": "alex@beta.com"},
    )
    assert res_1.status_code == 200
    assert res_2.status_code == 200
    tid_1 = res_1.json()["user"]["tenant_id"]
    tid_2 = res_2.json()["user"]["tenant_id"]
    assert tid_1 != tid_2
    assert get_tenant(tid_1)["id"] == tid_1
    assert get_tenant(tid_2)["id"] == tid_2


def test_concurrent_clerk_sync_for_same_new_email_user_does_not_500():
    payload = {
        "clerk_user_id": "user_concurrent_01",
        "email": "concurrent.signup@example.com",
        "phone": "+16175550144",
        "first_name": "Connie",
    }

    def _call():
        return client.post("/api/auth/clerk-sync", json=payload)

    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(pool.map(lambda _: _call(), range(4)))

    assert all(r.status_code == 200 for r in responses), [r.text for r in responses]
    user_ids = {r.json()["user"]["id"] for r in responses}
    assert len(user_ids) == 1


def test_clerk_sync_handles_null_or_empty_email_and_rejects_empty_identity():
    res_null = client.post(
        "/api/auth/clerk-sync",
        json={"clerk_user_id": "user_phone_only_1", "email": None, "phone": "+16175550111"},
    )
    assert res_null.status_code == 200, res_null.text
    assert res_null.json()["user"]["email"] == ""
    assert res_null.json()["user"]["tenant_id"].startswith("tenant_")

    res_empty = client.post(
        "/api/auth/clerk-sync",
        json={"clerk_user_id": "user_phone_only_2", "email": ""},
    )
    assert res_empty.status_code == 200, res_empty.text
    assert res_empty.json()["user"]["id"] != res_null.json()["user"]["id"]
    assert res_empty.json()["user"]["tenant_id"] != res_null.json()["user"]["tenant_id"]

    res_invalid = client.post(
        "/api/auth/clerk-sync",
        json={"clerk_user_id": "", "email": ""},
    )
    assert res_invalid.status_code == 400


def test_auth_me_survives_serverless_cold_start_and_rejects_forged_tokens():
    sync_res = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_cold_start",
            "email": "coldstart@example.com",
            "company_name": "Cold Start Studio",
        },
    )
    assert sync_res.status_code == 200
    token = sync_res.json()["token"]
    tenant_id = sync_res.json()["user"]["tenant_id"]

    # Simulate serverless cold start: in-memory sessions & tenant registry cleared
    auth_router.ACTIVE_SESSIONS.clear()
    tenant_registry.tenants.pop(tenant_id.lower(), None)

    me_res = client.get("/api/auth/me", headers={"Authorization": f"bearer {token}"})
    assert me_res.status_code == 200, me_res.text
    me_data = me_res.json()
    assert me_data["authenticated"] is True
    assert me_data["user"]["email"] == "coldstart@example.com"
    assert me_data["tenant"]["id"] == tenant_id

    forged = client.get("/api/auth/me", headers={"Authorization": "Bearer clerk_sess_fake"})
    assert forged.status_code == 401


def test_blueprint_sync_workspace_accepts_blank_org_name():
    res = client.post(
        "/api/blueprint/sync-workspace",
        json={"org_id": "org_12345", "org_name": ""},
    )
    assert res.status_code == 200
    assert res.json()["status"] == "success"
    assert res.json()["tenant_id"] == "org_12345"


def test_workspace_html_and_assets_serving(tmp_path, monkeypatch):
    dist_dir = tmp_path / "dist"
    (dist_dir / "app-assets").mkdir(parents=True)
    (dist_dir / "workspace.html").write_text("<html><body><div id='root'></div></body></html>", encoding="utf-8")
    (dist_dir / "app-assets" / "workspace.js").write_text("console.log('ok');", encoding="utf-8")

    monkeypatch.setattr(app_module, "_resolve_workspace_dist_dir", lambda: dist_dir)

    html_res = client.get("/workspace.html")
    assert html_res.status_code == 200
    assert "<div id='root'></div>" in html_res.text

    route_res = client.get("/workspace")
    assert route_res.status_code == 200

    bundle_res = client.get("/app-assets/workspace.js")
    assert bundle_res.status_code == 200
    assert "console.log('ok');" in bundle_res.text

    traversal_res = client.get("/app-assets/%2e%2e/workspace.html")
    assert traversal_res.status_code == 404

    pub_asset_res = client.get("/assets/system.css")
    assert pub_asset_res.status_code == 200

    # Unbuilt dist returns 503 with clear diagnostic HTML rather than 404
    monkeypatch.setattr(app_module, "_resolve_workspace_dist_dir", lambda: tmp_path / "missing-dist")
    missing_res = client.get("/workspace.html")
    assert missing_res.status_code == 503
    assert "Workspace console bundle not built" in missing_res.text
