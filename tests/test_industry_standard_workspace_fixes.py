"""Regression tests for industry-standard workspace persistence, bootstrap hydration,
customer care 503 fix, honest email dispatch, and Founder entitlement resolution."""

from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.app import app  # noqa: E402
from backend.database import DBConnectionContext, init_db, save_call_log  # noqa: E402
from backend.platform_ops import (  # noqa: E402
    PLATFORM_FOUNDER_EMAIL,
    init_platform_ops_tables,
    is_platform_founder_tenant,
)
from backend.routers.auth import ACTIVE_SESSIONS  # noqa: E402
from backend.workspace_suite import (  # noqa: E402
    create_workspace_agent,
    init_workspace_suite_tables,
)

client = TestClient(app)


def _setup_temp_db(tmp_path, monkeypatch):
    db_file = tmp_path / "test_industry_fixes.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    init_db()
    init_platform_ops_tables()
    init_workspace_suite_tables()
    return db_file


def test_business_settings_persist_and_isolate_tenants(tmp_path, monkeypatch):
    _setup_temp_db(tmp_path, monkeypatch)

    save_a = client.post(
        "/api/owner/settings?tenant_id=org_alpha",
        json={
            "business_name": "Alpha Dental Studio",
            "industry": "Dental",
            "owner_email": "owner@alpha.example",
            "contact_phone": "+14155550101",
            "owner_whatsapp": "+14155550102",
            "timezone": "America/Los_Angeles",
            "company_bio": "Boutique cosmetic dentistry",
            "ghl_location_id": "loc_alpha_01",
            "ghl_webhook_url": "https://hooks.example/ghl",
            "zapier_webhook_url": "https://hooks.example/zapier",
        },
    )
    assert save_a.status_code == 200
    assert save_a.json()["settings"]["business_name"] == "Alpha Dental Studio"

    # Reload via GET /api/owner/settings and GET /api/workspace/settings/profile
    get_a = client.get("/api/owner/settings?tenant_id=org_alpha")
    assert get_a.status_code == 200
    data_a = get_a.json()["settings"]
    assert data_a["business_name"] == "Alpha Dental Studio"
    assert data_a["owner_phone"] == "+14155550101"
    assert data_a["owner_whatsapp"] == "+14155550102"
    assert data_a["company_bio"] == "Boutique cosmetic dentistry"
    assert data_a["ghl_location_id"] == "loc_alpha_01"
    assert data_a["configured"] is True

    # Tenant isolation: org_beta must NOT see org_alpha's settings
    get_b = client.get("/api/workspace/settings/profile?tenant_id=org_beta")
    assert get_b.status_code == 200
    assert get_b.json()["settings"]["configured"] is False
    assert get_b.json()["settings"]["business_name"] == ""

    # Partial PUT merge preserves existing fields
    put_a = client.put(
        "/api/workspace/settings/profile?tenant_id=org_alpha",
        json={"industry": "Healthcare"},
    )
    assert put_a.status_code == 200
    assert put_a.json()["settings"]["industry"] == "Healthcare"
    assert put_a.json()["settings"]["business_name"] == "Alpha Dental Studio"


def test_workspace_bootstrap_returns_tenant_scoped_real_data(tmp_path, monkeypatch):
    _setup_temp_db(tmp_path, monkeypatch)

    create_workspace_agent(
        "org_alpha",
        name="Alpha Front Desk",
        role_title="Receptionist",
    )
    create_workspace_agent(
        "org_beta",
        name="Beta Secret Agent",
        role_title="Sales",
    )
    save_call_log(
        {
            "call_id": "boot-call-1",
            "tenant_id": "org_alpha",
            "caller_name": "Jordan Lee",
            "call_outcome": "Appointment Booked",
            "sentiment": "Positive",
            "duration_seconds": 95,
            "structured_data": {},
        }
    )

    res = client.get("/api/workspace/bootstrap?tenant_id=org_alpha")
    assert res.status_code == 200
    body = res.json()
    assert body["tenant_id"] == "org_alpha"
    assert len(body["agents"]) == 1
    assert body["agents"][0]["name"] == "Alpha Front Desk"
    assert len(body["call_logs"]) == 1
    assert body["call_logs"][0]["caller_name"] == "Jordan Lee"
    assert "plan_summary" in body
    assert "business_settings" in body


def test_customer_care_owner_reports_no_503_when_storage_key_unset(tmp_path, monkeypatch):
    _setup_temp_db(tmp_path, monkeypatch)
    monkeypatch.delenv("OMNI_VAPI_REPORT_STORAGE_KEY", raising=False)

    # Seed a real logged-in user and session token
    with DBConnectionContext() as db:
        db.execute(
            """INSERT OR REPLACE INTO users
               (id, email, password_hash, company_name, tenant_id, role, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            ("usr_care_1", "careowner@example.com", "hash", "Care Org", "org_care", "admin", "2026-12-13T00:00:00Z"),
        )
    tok = "tok_test_care_session_12345"
    ACTIVE_SESSIONS[tok] = "usr_care_1"
    try:
        save_call_log(
            {
                "call_id": "care-live-1",
                "tenant_id": "org_care",
                "caller_name": "Sam Patel",
                "call_outcome": "Escalated",
                "sentiment": "negative",
                "duration_seconds": 140,
                "structured_data": {},
            }
        )
        res = client.get(
            "/api/owner/call-reports?limit=10",
            headers={"Authorization": f"Bearer {tok}", "X-Workspace-ID": "org_care"},
        )
        assert res.status_code == 200
        reports = res.json()["reports"]
        assert len(reports) == 1
        assert reports[0]["call_id"] == "care-live-1"
        assert reports[0]["needs_follow_up"] is True
        # Ensure PII is still scrubbed
        assert "caller_phone" not in reports[0]
        assert "transcript" not in reports[0]
    finally:
        ACTIVE_SESSIONS.pop(tok, None)


def test_support_chat_history_persists_and_honest_email_flags(tmp_path, monkeypatch):
    _setup_temp_db(tmp_path, monkeypatch)

    # Support ticket under pytest must NOT fabricate email_notified=True
    t_res = client.post(
        "/api/workspace/support/tickets?tenant_id=org_sup",
        json={
            "subject": "Routing check",
            "description": "Verify phone routing rules.",
            "priority": "High",
            "requester_email": "owner@sup.example",
        },
    )
    assert t_res.status_code == 200
    ticket = t_res.json()["ticket"]
    assert ticket["email_notified"] is False
    assert ticket["email_delivery_status"] == "queued_for_smtp"

    # Support AI chat persists history
    c_res = client.post(
        "/api/workspace/support/ai-chat?tenant_id=org_sup",
        json={"message": "Check my billing plan please"},
    )
    assert c_res.status_code == 200

    h_res = client.get("/api/workspace/support/ai-chat/history?tenant_id=org_sup")
    assert h_res.status_code == 200
    msgs = h_res.json()["messages"]
    assert len(msgs) >= 2
    assert msgs[0]["sender"] == "user"
    assert msgs[1]["sender"] == "ai"

    # Cold email returns honest delivery_mode and persists for listing
    camp_res = client.post(
        "/api/workspace/campaigns/cold-email?tenant_id=org_sup",
        json={
            "campaign_name": "Spring Reactivation",
            "subject_template": "Hi {{name}}",
            "body_template": "Come back soon!",
            "recipients": [{"email": "lead@example.com", "name": "Lead"}],
            "dry_run": False,
        },
    )
    assert camp_res.status_code == 200
    camp = camp_res.json()["campaign"]
    assert camp["delivery_mode"] == "queued_no_provider"
    assert camp["sent_count"] == 0

    list_res = client.get("/api/workspace/campaigns/cold-email?tenant_id=org_sup")
    assert list_res.status_code == 200
    assert any(c["campaign_name"] == "Spring Reactivation" for c in list_res.json()["campaigns"])


def test_founder_tenant_resolved_from_user_database(tmp_path, monkeypatch):
    _setup_temp_db(tmp_path, monkeypatch)
    with DBConnectionContext() as db:
        db.execute(
            """INSERT OR REPLACE INTO "User_database"
               (id, tenant_id, clerk_user_id, first_name, last_name, phone_number, gmail, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                "usr_founder_extra",
                "org_founder_secondary",
                "user_founder_1",
                "Kishor",
                "Kumar",
                "+15550101010",
                PLATFORM_FOUNDER_EMAIL,
                "2026-12-13T00:00:00Z",
                "2026-12-13T00:00:00Z",
            ),
        )
    assert is_platform_founder_tenant("org_founder_secondary") is True
    assert is_platform_founder_tenant("org_random_customer") is False


def test_workspace_suite_ddl_uses_postgres_safe_if_not_exists():
    source = (ROOT / "backend" / "workspace_suite.py").read_text(encoding="utf-8")
    # Ensure no bare ALTER TABLE ... ADD COLUMN without IF NOT EXISTS or helper
    for line in source.splitlines():
        stripped = line.strip()
        if "ALTER TABLE" in stripped and "ADD COLUMN" in stripped and "IF NOT EXISTS" not in stripped:
            assert "ALTER TABLE {table} ADD COLUMN {column}" in stripped, (
                f"Unsafe raw ALTER TABLE for Postgres transaction: {stripped}"
            )

