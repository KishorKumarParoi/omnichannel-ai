"""Tests for Clerk/fallback signup -> User_database persistence, 10-min Premium reference trial,
Free Tier fallback/expiry, payment-method-gated upgrade & discount coupon flow, and requested tier activation.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from backend import database as db_mod
from backend.app import app
from backend.database import (
    DBConnectionContext,
    init_db,
    list_user_database_records,
    upsert_user_database_signup_record,
)
from backend.platform_ops import init_platform_ops_tables

client = TestClient(app)


@pytest.fixture
def isolated_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    db_file = tmp_path / "signup_tiers.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    for var in (
        "DATABASE_URL",
        "NEON_POSTGRES_CONNECTION_URL",
        "NEON_DATABASE_URL",
        "POSTGRES_URL",
        "POSTGRESQL_URL",
        "OMNI_CLERK_ISSUER",
        "STRIPE_SECRET_KEY",
    ):
        monkeypatch.delenv(var, raising=False)
    init_db(force=True)
    init_platform_ops_tables()
    return db_file


def test_clerk_config_exposes_phone_auth_and_reference_trial(isolated_env):
    resp = client.get("/api/auth/clerk-config")
    assert resp.status_code == 200
    body = resp.json()
    assert body["phoneAuthEnabled"] is True
    assert body["referenceTrialMinutes"] == 10


def test_clerk_sync_saves_user_database_with_phone_ref_and_social_and_grants_10min_premium(isolated_env):
    # Pre-check approved reference code
    check_ok = client.post("/api/auth/validate-reference-code", json={"reference_code": "OMNI-PREMIUM10"})
    assert check_ok.status_code == 200
    assert check_ok.json()["valid"] is True
    assert check_ok.json()["trial_tier"] == "premium"
    assert check_ok.json()["trial_minutes"] == 10

    # Sync a new Clerk customer with phone, reference_code, and social/credential info
    sync_resp = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_clerk_trial_001",
            "email": "maya.patel@gmail.com",
            "phone": "+16175551234",
            "first_name": "Maya",
            "last_name": "Patel",
            "reference_code": "OMNI-PREMIUM10",
            "credential_social_account": {
                "auth_provider": "clerk",
                "providers": ["google", "phone", "email"],
                "external_accounts": [{"provider": "google", "emailAddress": "maya.patel@gmail.com"}],
            },
            "company_name": "Maya Wellness",
            "org_id": "org_maya_001",
            "org_name": "Maya Wellness",
            "org_slug": "maya_wellness",
            "org_role": "org:admin",
        },
    )
    assert sync_resp.status_code == 200
    data = sync_resp.json()
    tenant_id = data["user"]["billing_tenant_id"]
    assert tenant_id == "org_maya_001"
    token = data["token"]

    # 1. Verify User_database record captured all required columns
    records = list_user_database_records(tenant_id=tenant_id)
    assert len(records) == 1
    rec = records[0]
    assert rec["first_name"] == "Maya"
    assert rec["last_name"] == "Patel"
    assert rec["phone_number"] == "+16175551234"
    assert rec["gmail"] == "maya.patel@gmail.com"
    assert rec["reference_code"] == "OMNI-PREMIUM10"
    assert rec["clerk_user_id"] == "user_clerk_trial_001"
    assert "google" in rec["credential_social_account"]["providers"]

    # 2. Verify active 10-minute Free Premium Trial
    bp = data["billing_plan"]
    assert bp["approved"] is True
    assert bp["plan_tier"] == "premium"
    assert bp["is_trial_active"] is True
    assert 500 <= bp["trial_remaining_seconds"] <= 600
    assert bp["subscription_status"] == "Trial"

    # 3. Simulate 10 minutes elapsing -> Active Plan automatically drops to Free Tier
    past_iso = (datetime.now(timezone.utc) - timedelta(seconds=5)).replace(microsecond=0).isoformat()
    with DBConnectionContext() as db:
        db.execute(
            "UPDATE tenant_entitlements SET trial_expires_at = ? WHERE tenant_id = ?",
            (past_iso, tenant_id),
        )

    summary_resp = client.get(
        f"/api/platform/billing/summary?tenant_id={tenant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert summary_resp.status_code == 200
    summary = summary_resp.json()["summary"]
    assert summary["plan_tier"] == "free"
    assert summary["subscription_status"] == "Free"
    assert summary["is_trial_active"] is False
    assert summary["trial_expired"] is True
    assert summary["trial_remaining_seconds"] == 0


def test_signup_without_approved_reference_starts_on_free_tier_and_upgrades_after_payment_method_and_coupon(isolated_env):
    # Sign up with an unapproved reference code -> Active Plan must be Free Tier
    sync_resp = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_clerk_free_002",
            "email": "david.kim@gmail.com",
            "phone": "+14155559876",
            "first_name": "David",
            "last_name": "Kim",
            "reference_code": "INVALID-CODE",
            "credential_social_account": {
                "auth_provider": "clerk",
                "providers": ["linkedin_oidc", "email"],
            },
            "org_id": "org_david_002",
            "org_name": "Kim Dental Studio",
            "org_slug": "kim_dental",
            "org_role": "org:admin",
        },
    )
    assert sync_resp.status_code == 200
    data = sync_resp.json()
    tenant_id = data["user"]["billing_tenant_id"]
    assert tenant_id == "org_david_002"
    token = data["token"]
    headers = {"Authorization": f"Bearer {token}", "X-Workspace-ID": tenant_id}

    assert data["billing_plan"]["approved"] is False
    assert data["billing_plan"]["plan_tier"] == "free"
    assert data["billing_plan"]["subscription_status"] == "Free"

    # Verify User_database still recorded profile + attempted reference code + social provider
    records = list_user_database_records(tenant_id=tenant_id)
    assert len(records) == 1
    assert records[0]["first_name"] == "David"
    assert records[0]["last_name"] == "Kim"
    assert records[0]["phone_number"] == "+14155559876"
    assert records[0]["reference_code"] == "INVALID-CODE"
    assert "linkedin_oidc" in records[0]["credential_social_account"]["providers"]

    # Attempting to validate coupon BEFORE connecting payment method must fail (400)
    coupon_before = client.post(
        "/api/platform/billing/validate-coupon",
        headers=headers,
        json={"tenant_id": tenant_id, "plan_tier": "standard", "promo_code": "OMNI20"},
    )
    assert coupon_before.status_code == 400

    # Attempting to checkout with require_payment_method=True BEFORE connecting payment method must fail (402)
    checkout_before = client.post(
        "/api/platform/billing/checkout-session",
        headers=headers,
        json={
            "tenant_id": tenant_id,
            "checkout_type": "subscription",
            "plan_tier": "standard",
            "require_payment_method": True,
            "apply_immediately": True,
        },
    )
    assert checkout_before.status_code == 402

    # Connect payment method
    pm_resp = client.post(
        "/api/provisioning/payment-methods",
        headers=headers,
        json={
            "brand": "visa",
            "last4": "4242",
            "exp_month": 12,
            "exp_year": 2028,
            "billing_email": "david.kim@gmail.com",
            "cardholder_name": "David Kim",
            "is_default": True,
        },
    )
    assert pm_resp.status_code == 200
    pm_id = pm_resp.json()["payment_method"]["id"]

    # Now discount coupon validation succeeds!
    coupon_after = client.post(
        "/api/platform/billing/validate-coupon",
        headers=headers,
        json={"tenant_id": tenant_id, "plan_tier": "standard", "promo_code": "OMNI20"},
    )
    assert coupon_after.status_code == 200
    c_body = coupon_after.json()["coupon"]
    assert c_body["valid"] is True
    assert c_body["discount_pct"] == 20
    assert c_body["gross_cents"] == 2900
    assert c_body["discount_cents"] == 580
    assert c_body["net_charge_cents"] == 2320

    # Complete payment to upgrade to Standard tier with coupon applied
    checkout_after = client.post(
        "/api/platform/billing/checkout-session",
        headers=headers,
        json={
            "tenant_id": tenant_id,
            "checkout_type": "subscription",
            "plan_tier": "standard",
            "promo_code": "OMNI20",
            "payment_method_id": pm_id,
            "require_payment_method": True,
            "apply_immediately": True,
        },
    )
    assert checkout_after.status_code == 200
    sess = checkout_after.json()["session"]
    assert sess["payment_completed"] is True
    assert sess["payment_method_connected"] is True
    assert sess["requested_tier"] == "standard"
    assert sess["promo_code"] == "OMNI20"
    assert sess["discount_pct"] == 20
    assert sess["amount_cents"] == 2320
    assert sess["tier_details"]["name"] == "Standard"
    assert sess["tier_details"]["included_minutes"] == 75
    assert sess["tier_details"]["overage_rate_cents_per_min"] == 40

    from backend.platform_ops import calculate_minute_overage_cents

    assert calculate_minute_overage_cents("standard", 85)["overage_charge_cents"] == 400
    assert calculate_minute_overage_cents("advanced", 285)["overage_charge_cents"] == 320
    assert calculate_minute_overage_cents("premium", 1010)["overage_charge_cents"] == 220

    # Verify billing summary reflects Active Standard requested tier + connected payment method
    summary_after = client.get(
        f"/api/platform/billing/summary?tenant_id={tenant_id}",
        headers=headers,
    ).json()["summary"]
    assert summary_after["plan_tier"] == "standard"
    assert summary_after["subscription_status"] == "Active"
    assert summary_after["requested_tier"] == "standard"
    assert summary_after["has_payment_method"] is True
    assert summary_after["payment_method"]["last4"] == "4242"
    assert summary_after["last_promo_code"] == "OMNI20"
    assert summary_after["last_discount_cents"] == 580


def test_cross_tenant_body_spoofing_is_blocked_with_403(isolated_env):
    sync_a = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_tenant_a",
            "email": "owner.a@example.com",
            "first_name": "Alice",
            "last_name": "Alpha",
            "org_id": "org_alpha_sec",
            "org_name": "Alpha Org",
            "org_slug": "alpha_org",
            "org_role": "org:admin",
        },
    ).json()
    token_a = sync_a["token"]
    auth_only = {"Authorization": f"Bearer {token_a}"}

    for endpoint, body in (
        ("/api/platform/billing/validate-coupon", {"tenant_id": "org_beta_sec", "plan_tier": "standard", "promo_code": "OMNI20"}),
        ("/api/platform/billing/apply-reference-code", {"tenant_id": "org_beta_sec", "reference_code": "OMNI-PREMIUM10"}),
        (
            "/api/platform/billing/checkout-session",
            {
                "tenant_id": "org_beta_sec",
                "checkout_type": "subscription",
                "plan_tier": "standard",
                "apply_immediately": True,
            },
        ),
    ):
        resp = client.post(endpoint, headers=auth_only, json=body)
        assert resp.status_code == 403, f"Expected 403 for cross-tenant {endpoint}, got {resp.status_code}"


def test_upsert_user_database_does_not_overwrite_different_clerk_user_sharing_phone(isolated_env):
    first = upsert_user_database_signup_record(
        first_name="Sarah",
        last_name="One",
        phone_number="+16175550001",
        gmail="sarah@clinic.com",
        reference_code="OMNI-PREMIUM10",
        clerk_user_id="user_clerk_A",
        tenant_id="org_shared_office",
    )
    second = upsert_user_database_signup_record(
        first_name="Tom",
        last_name="Two",
        phone_number="+16175550001",
        gmail="tom@clinic.com",
        reference_code="",
        clerk_user_id="user_clerk_B",
        tenant_id="org_shared_office",
    )
    assert first["id"] != second["id"]
    rows = list_user_database_records(tenant_id="org_shared_office")
    assert len(rows) == 2
    by_clerk = {r["clerk_user_id"]: r for r in rows}
    assert by_clerk["user_clerk_A"]["first_name"] == "Sarah"
    assert by_clerk["user_clerk_A"]["reference_code"] == "OMNI-PREMIUM10"
    assert by_clerk["user_clerk_B"]["first_name"] == "Tom"


def test_platform_ops_postgres_ddl_uses_add_column_if_not_exists_without_rollback(monkeypatch):
    executed: list[str] = []
    rollbacks = {"count": 0}

    class FakePgCursor:
        def execute(self, query, params=()):
            executed.append(query)

        def fetchone(self):
            return None

        def fetchall(self):
            return []

        def close(self):
            pass

    class FakePgConn:
        def __init__(self):
            self.cur = FakePgCursor()

        def cursor(self):
            return self.cur

        def commit(self):
            pass

        def rollback(self):
            rollbacks["count"] += 1

        def close(self):
            pass

    fake_psycopg2 = SimpleNamespace(connect=lambda *_a, **_kw: FakePgConn())
    monkeypatch.setattr(db_mod, "psycopg2", fake_psycopg2)
    monkeypatch.setattr(db_mod, "PSYCOPG2_AVAILABLE", True)
    monkeypatch.setattr(db_mod, "_pg_initialized", True)
    monkeypatch.setenv("SALON_DB_PATH", "salon_pg_mock.db")
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@ep-test.neon.tech/neondb?sslmode=require")

    init_platform_ops_tables()

    assert rollbacks["count"] == 0
    assert any("CREATE TABLE IF NOT EXISTS tenant_entitlements" in q for q in executed)
    alters = [q for q in executed if "ALTER TABLE tenant_entitlements" in q]
    assert len(alters) == 8
    assert all("ADD COLUMN IF NOT EXISTS" in q for q in alters)
