"""End-to-end tests for OmniVoice Zero-Touch Phone Auto-Assignment & Number Pool."""

from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.app import app  # noqa: E402
from backend.database import get_tenant_integrations, init_db  # noqa: E402
from backend.phone_auto_assign import (  # noqa: E402
    add_numbers_to_pool,
    auto_assign_number_to_tenant,
    delete_pool_number,
    init_number_pool_table,
    list_pool_numbers,
    normalize_e164,
    release_pool_number,
)
from backend.platform_ops import PLATFORM_FOUNDER_EMAIL, init_platform_ops_tables  # noqa: E402
from backend.routers.auth import ACTIVE_SESSIONS  # noqa: E402
from backend.workspace_suite import init_workspace_suite_tables, list_workspace_agents  # noqa: E402

client = TestClient(app)


def _setup_isolated_db(tmp_path, monkeypatch):
    db_file = tmp_path / "test_phone_auto_assign.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    init_db()
    init_platform_ops_tables()
    init_workspace_suite_tables()
    init_number_pool_table()
    return db_file


def _seed_founder_token():
    from backend.database import DBConnectionContext

    with DBConnectionContext() as db:
        db.execute(
            """INSERT OR REPLACE INTO users
               (id, email, password_hash, company_name, tenant_id, role, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (
                "usr_founder_pool",
                PLATFORM_FOUNDER_EMAIL,
                "hash",
                "OmniVoice HQ",
                "org_3NDgic1J1wgbalBcsUxzP3MMkgd",
                "owner",
                "2026-12-13T00:00:00Z",
            ),
        )
    tok = "tok_founder_pool_test_999"
    ACTIVE_SESSIONS[tok] = "usr_founder_pool"
    return tok


def test_e164_normalization_and_pool_crud(tmp_path, monkeypatch):
    _setup_isolated_db(tmp_path, monkeypatch)

    assert normalize_e164("(415) 555-0199") == "+14155550199"
    assert normalize_e164("+44 20 7946 0199") == "+442079460199"
    assert normalize_e164("not-a-phone") == ""

    res = add_numbers_to_pool(
        [
            {"phone_number": "+14155550101", "country": "US", "notes": "Batch 1"},
            {"phone_number": "+14155550102", "country": "US", "notes": "Batch 1"},
            {"phone_number": "+14155550101", "country": "US"},  # duplicate skipped
            {"phone_number": "bad", "country": "US"},  # invalid skipped
        ]
    )
    assert res["added_count"] == 2
    assert res["skipped_count"] == 2
    assert res["summary"]["available"] == 2

    listing = list_pool_numbers()
    assert len(listing["numbers"]) == 2
    pool_id = listing["numbers"][0]["id"]
    del_res = delete_pool_number(pool_id)
    assert del_res["deleted"] is True
    assert list_pool_numbers()["summary"]["available"] == 1


def test_auto_assign_claims_pool_creates_default_agent_and_is_idempotent(tmp_path, monkeypatch):
    _setup_isolated_db(tmp_path, monkeypatch)

    add_numbers_to_pool(
        [
            {"phone_number": "+14155550201", "country": "US", "area_code": "415"},
            {"phone_number": "+12125550202", "country": "US", "area_code": "212"},
        ]
    )

    # First assignment to tenant_a prefers matching area code 212
    first = auto_assign_number_to_tenant(
        "org_alpha",
        business_name="Alpha MedSpa",
        country="US",
        area_code="212",
    )
    assert first["assigned"] is True
    assert first["already_assigned"] is False
    assert first["source"] == "pool"
    assert first["phone_number"] == "+12125550202"
    assert first["agent_auto_created"] is True
    assert "Alpha MedSpa" in first["assigned_agent"]

    # Verify default AI agent & tenant_integrations were wired
    agents = list_workspace_agents("org_alpha")
    assert len(agents) == 1
    assert agents[0]["assigned_number"] == "+12125550202"
    integ = get_tenant_integrations("org_alpha")
    assert integ.get("telephony_number") == "+12125550202"

    # Idempotency: calling again for org_alpha MUST NOT claim the second pool number!
    repeat = auto_assign_number_to_tenant("org_alpha", business_name="Alpha MedSpa")
    assert repeat["assigned"] is True
    assert repeat["already_assigned"] is True
    assert repeat["phone_number"] == "+12125550202"
    assert list_pool_numbers()["summary"]["available"] == 1

    # Second tenant gets the remaining number (+14155550201)
    second = auto_assign_number_to_tenant("org_beta", business_name="Beta Dental")
    assert second["assigned"] is True
    assert second["phone_number"] == "+14155550201"
    assert list_pool_numbers()["summary"]["available"] == 0

    # Third tenant when pool is empty (and no live carrier creds in pytest) gets honest pool_empty
    third = auto_assign_number_to_tenant("org_gamma", business_name="Gamma Clinic")
    assert third["assigned"] is False
    assert third["status"] == "pool_empty"

    # Releasing org_beta's number returns it to available pool for org_gamma
    rel = release_pool_number(second["pool_id"])
    assert rel["released"] is True
    assert list_pool_numbers()["summary"]["available"] == 1

    third_retry = auto_assign_number_to_tenant("org_gamma", business_name="Gamma Clinic")
    assert third_retry["assigned"] is True
    assert third_retry["phone_number"] == "+14155550201"


def test_signup_automatically_assigns_number_from_pool(tmp_path, monkeypatch):
    _setup_isolated_db(tmp_path, monkeypatch)
    add_numbers_to_pool([{"phone_number": "+13105550333", "country": "US"}])

    res = client.post(
        "/api/auth/signup",
        json={
            "email": "newowner@glowstudio.example",
            "password": "StrongPassword123!",
            "company_name": "Glow Studio",
            "vertical": "salon",
        },
    )
    assert res.status_code == 200
    body = res.json()
    auto = body.get("auto_assigned_number") or {}
    assert auto["assigned"] is True
    assert auto["phone_number"] == "+13105550333"
    assert auto["agent_auto_created"] is True

    # Verify /api/provisioning/numbers returns the auto-assigned number for the new tenant
    tok = body["token"]
    nums_res = client.get(
        "/api/provisioning/numbers",
        headers={"Authorization": f"Bearer {tok}", "X-Workspace-ID": body["tenant_id"]},
    )
    assert nums_res.status_code == 200
    nums = nums_res.json()["numbers"]
    assert len(nums) == 1
    assert nums[0]["phone_number"] == "+13105550333"


def test_founder_pool_api_rbac_and_bulk_upload(tmp_path, monkeypatch):
    _setup_isolated_db(tmp_path, monkeypatch)
    founder_tok = _seed_founder_token()
    try:
        # Non-founder gets 403
        denied = client.get(
            "/api/provisioning/pool/numbers",
            headers={"X-Actor-Email": "random@customer.example"},
        )
        assert denied.status_code == 403

        headers = {
            "Authorization": f"Bearer {founder_tok}",
            "X-Actor-Email": PLATFORM_FOUNDER_EMAIL,
            "X-Workspace-ID": "org_3NDgic1J1wgbalBcsUxzP3MMkgd",
        }
        add_res = client.post(
            "/api/provisioning/pool/numbers",
            headers=headers,
            json={
                "raw_numbers": "+16505550401\n+16505550402",
                "country": "US",
                "notes": "Founder seed",
            },
        )
        assert add_res.status_code == 200
        assert add_res.json()["added_count"] == 2

        assign_res = client.post(
            "/api/provisioning/pool/auto-assign-tenant",
            headers=headers,
            json={
                "target_tenant_id": "org_customer_xyz",
                "business_name": "XYZ Studio",
                "country": "US",
            },
        )
        assert assign_res.status_code == 200
        assert assign_res.json()["assigned"] is True
        assert assign_res.json()["phone_number"] in {"+16505550401", "+16505550402"}

        # Customer workspace self-trigger endpoint is idempotent
        ws_res = client.post(
            "/api/provisioning/numbers/auto-assign?tenant_id=org_customer_xyz",
            json={"tenant_id": "org_customer_xyz", "business_name": "XYZ Studio"},
        )
        assert ws_res.status_code == 200
        assert ws_res.json()["already_assigned"] is True
    finally:
        ACTIVE_SESSIONS.pop(founder_tok, None)
