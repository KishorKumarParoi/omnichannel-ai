"""Isolated unit & API tests for Master Prompt Tasks 21-100 platform operations."""

from __future__ import annotations

import json
import os
import time
from pathlib import Path

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from backend.app import app

client = TestClient(app)


def _mint_clerk_token(private_pem: bytes, org_id: str = "org_alpha", role: str = "admin") -> str:
    now = int(time.time())
    payload = {
        "v": 2,
        "sts": "active",
        "iss": "https://clerk.omnivoice.test",
        "sub": "user_owner_1",
        "sid": "sess_owner_1",
        "azp": "https://omnivoice.chat",
        "iat": now - 10,
        "nbf": now - 10,
        "exp": now + 600,
        "o": {"id": org_id, "rol": role},
    }
    return jwt.encode(payload, private_pem, algorithm="RS256")


@pytest.fixture
def isolated_platform_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    db_file = tmp_path / "platform_ops.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    public_pem = key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("utf-8")
    monkeypatch.setenv("OMNI_CLERK_ISSUER", "https://clerk.omnivoice.test")
    monkeypatch.setenv("OMNI_CLERK_JWT_PUBLIC_KEY", public_pem)
    monkeypatch.setenv("OMNI_CLERK_AUTHORIZED_PARTIES", "https://omnivoice.chat")
    monkeypatch.setenv("OMNI_CLERK_ORG_TENANTS", json.dumps({"org_alpha": "salon_alpha", "org_beta": "salon_beta"}))

    return {
        "alpha": {"Authorization": f"Bearer {_mint_clerk_token(private_pem, 'org_alpha', 'admin')}"},
        "beta": {"Authorization": f"Bearer {_mint_clerk_token(private_pem, 'org_beta', 'admin')}"},
    }


def test_site_builder_draft_publish_rollback_and_isolation(isolated_platform_env):
    h_a = isolated_platform_env["alpha"]
    h_b = isolated_platform_env["beta"]

    r1 = client.post("/api/platform/sites/draft", headers=h_a, json={"subdomain": "luxe-boston", "sections": {"hero": "v1"}})
    assert r1.status_code == 200
    rev1 = r1.json()["revision"]
    assert rev1["version"] == 1

    pub1 = client.post("/api/platform/sites/publish", headers=h_a, json={"revision_id": rev1["id"]})
    assert pub1.status_code == 200
    assert pub1.json()["published"]["published_url"] == "https://luxe-boston.omnivoice.chat"

    # Second draft + publish, then rollback to v1 without deleting draft v2
    r2 = client.post("/api/platform/sites/draft", headers=h_a, json={"subdomain": "luxe-boston", "sections": {"hero": "v2"}})
    assert r2.status_code == 200
    rev2 = r2.json()["revision"]
    assert rev2["version"] == 2
    assert client.post("/api/platform/sites/publish", headers=h_a, json={"revision_id": rev2["id"]}).status_code == 200

    # New draft v3 remains untouched by rollback
    r3 = client.post("/api/platform/sites/draft", headers=h_a, json={"subdomain": "luxe-boston", "sections": {"hero": "v3-draft"}})
    assert r3.status_code == 200

    rb = client.post("/api/platform/sites/rollback", headers=h_a, json={"target_version": 1})
    assert rb.status_code == 200
    assert rb.json()["published"]["version"] == 1

    revisions = client.get("/api/platform/sites", headers=h_a).json()["revisions"]
    by_ver = {r["version"]: r["status"] for r in revisions}
    assert by_ver[1] == "published"
    assert by_ver[3] == "draft"

    # Cross-tenant subdomain reservation blocked
    conflict = client.post("/api/platform/sites/draft", headers=h_b, json={"subdomain": "luxe-boston", "sections": {}})
    assert conflict.status_code == 409


def test_custom_domain_verification_and_takeover_prevention(isolated_platform_env):
    h_a = isolated_platform_env["alpha"]
    h_b = isolated_platform_env["beta"]

    reg = client.post(
        "/api/platform/domains/register",
        headers=h_a,
        json={"domain": "luxesalon.example", "registrar_renewal_usd": 12.5, "owner_approved": True},
    )
    assert reg.status_code == 200
    txt_record = next(r for r in reg.json()["domain"]["required_dns_records"] if r["type"] == "TXT")

    # Competing tenant claim blocked
    steal = client.post("/api/platform/domains/register", headers=h_b, json={"domain": "luxesalon.example"})
    assert steal.status_code == 409

    # Wrong TXT rejected, valid TXT activates domain
    bad_ver = client.post("/api/platform/domains/verify", headers=h_a, json={"domain": "luxesalon.example", "txt_token": "wrong-token"})
    assert bad_ver.status_code == 403

    good_ver = client.post(
        "/api/platform/domains/verify",
        headers=h_a,
        json={"domain": "luxesalon.example", "txt_token": txt_record["value"]},
    )
    assert good_ver.status_code == 200
    assert good_ver.json()["domain"]["status"] == "verified_active"


def test_agent_version_rollback_and_staff_takeover_recheck(isolated_platform_env):
    h_a = isolated_platform_env["alpha"]
    h_b = isolated_platform_env["beta"]

    v1 = client.post("/api/platform/agents/versions", headers=h_a, json={"agent_name": "sophia", "config": {"accent": "boston"}})
    v2 = client.post("/api/platform/agents/versions", headers=h_a, json={"agent_name": "sophia", "config": {"accent": "uk"}})
    assert v1.status_code == 200 and v2.status_code == 200

    rb = client.post("/api/platform/agents/rollback", headers=h_a, json={"agent_name": "sophia", "target_version": 1})
    assert rb.status_code == 200
    assert rb.json()["version"]["config"]["accent"] == "boston"

    # Staff takeover blocks AI reply until explicitly resumed; cross-tenant takeover fails 403
    tk = client.post("/api/platform/conversations/wa_100/takeover", headers=h_a, json={"ai_paused": True, "reason": "VIP escalation"})
    assert tk.status_code == 200
    assert client.get("/api/platform/conversations/wa_100/ai-allowed", headers=h_a).json()["policy"]["allowed"] is False
    assert client.get("/api/platform/conversations/wa_100/ai-allowed", headers=h_b).json()["policy"]["reason"] == "tenant_mismatch"
    assert client.post("/api/platform/conversations/wa_100/takeover", headers=h_b, json={"ai_paused": False}).status_code == 403

    resumed = client.post("/api/platform/conversations/wa_100/takeover", headers=h_a, json={"ai_paused": False, "reason": "resolved"})
    assert resumed.status_code == 200
    assert client.get("/api/platform/conversations/wa_100/ai-allowed", headers=h_a).json()["policy"]["allowed"] is True


def test_billing_separation_rbac_revocation_and_master_checklist(isolated_platform_env):
    h_a = isolated_platform_env["alpha"]

    assert client.post("/api/platform/billing/entitlement", headers=h_a, json={"plan_tier": "advanced", "prepaid_topup_cents": 5000}).status_code == 200
    assert client.post("/api/platform/billing/ledger", headers=h_a, json={"category": "salon_gmv", "cost_basis": "measured", "amount_cents": 25000, "bookings_count": 2}).status_code == 200
    assert client.post("/api/platform/billing/ledger", headers=h_a, json={"category": "omnivoice_subscription", "cost_basis": "invoiced", "amount_cents": 19900}).status_code == 200
    assert client.post("/api/platform/billing/ledger", headers=h_a, json={"category": "vapi_prepaid_usage", "cost_basis": "measured", "amount_cents": 600, "calls_count": 4}).status_code == 200

    summary = client.get("/api/platform/billing/summary", headers=h_a).json()["summary"]
    assert summary["plan_tier"] == "advanced"
    assert summary["vapi_prepaid_cents"] == 4400
    assert summary["totals"]["salon_gmv_cents"] == 25000
    assert summary["totals"]["omnivoice_revenue_cents"] == 19900
    assert summary["cost_per_booking_cents"] == 300.0
    assert summary["cost_per_completed_call_cents"] == 150.0

    inv = client.post("/api/platform/team/invite", headers=h_a, json={"email": "stylist@luxe.example", "role": "staff"})
    assert inv.status_code == 200
    mem_id = inv.json()["membership"]["id"]
    rev = client.post(f"/api/platform/team/{mem_id}/revoke", headers=h_a)
    assert rev.status_code == 200 and rev.json()["membership"]["status"] == "revoked"
    assert client.post("/api/platform/flags", headers=h_a, json={"flag_key": "recovery_video_v1", "enabled": True}).status_code == 200

    audit = client.get("/api/platform/team/audit", headers=h_a).json()["events"]
    actions = {e["action"] for e in audit}
    assert {"team.invited", "team.revoked", "rollout.flag_updated", "billing.entitlement_updated"} <= actions

    reg = client.get("/api/platform/master-checklist", headers=h_a).json()["register"]
    assert reg["tasks_1_to_100_engineering"]["status"] == "implemented_and_tested_offline"


def test_premium_plan_checkout_session_payment_setup_and_takeover_alias(isolated_platform_env, monkeypatch):
    import httpx

    h_a = isolated_platform_env["alpha"]
    monkeypatch.delenv("STRIPE_SECRET_KEY", raising=False)

    # 1. Switch to premium tier & persist sandbox checkout session
    prem = client.post("/api/platform/billing/entitlement", headers=h_a, json={"plan_tier": "premium", "prepaid_topup_cents": 1500})
    assert prem.status_code == 200
    assert prem.json()["entitlement"]["plan_tier"] == "premium"

    sbx_chk = client.post(
        "/api/platform/billing/checkout-session",
        headers=h_a,
        json={"checkout_type": "subscription", "plan_tier": "advanced", "apply_immediately": True},
    )
    assert sbx_chk.status_code == 200
    sess = sbx_chk.json()["session"]
    assert sess["mode"] == "sandbox"
    assert sess["status"] == "completed"
    assert sess["applied"]["plan_tier"] == "advanced"

    # 2. Real Stripe Checkout path (mocked httpx.post)
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_mock_key")

    class _MockStripeResp:
        status_code = 200

        def json(self):
            return {"id": "cs_live_mock_123", "url": "https://checkout.stripe.com/c/pay/cs_live_mock_123", "status": "open"}

    monkeypatch.setattr(httpx, "post", lambda *args, **kwargs: _MockStripeResp())
    live_chk = client.post(
        "/api/platform/billing/checkout-session",
        headers=h_a,
        json={"checkout_type": "topup", "amount_cents": 5000},
    )
    assert live_chk.status_code == 200
    assert live_chk.json()["session"]["mode"] == "stripe_live"
    assert live_chk.json()["session"]["stripe_session_id"] == "cs_live_mock_123"

    # 3. Payment setup persistence & /api/platform/takeover alias
    setup_res = client.post(
        "/api/platform/billing/payment-setup",
        headers=h_a,
        json={"paymentProvider": "stripe", "paymentLinkUrl": "https://pay.omnivoice.chat/t/alpha", "clickhouseEnabled": True},
    )
    assert setup_res.status_code == 200
    assert setup_res.json()["paymentProvider"] == "stripe"

    tk_alias = client.post(
        "/api/platform/takeover",
        headers=h_a,
        json={"thread_id": "wa_alias_99", "action": "pause", "reason": "VIP owner takeover"},
    )
    assert tk_alias.status_code == 200
    assert tk_alias.json()["takeover"]["ai_paused"] is True
    assert client.get("/api/platform/conversations/wa_alias_99/ai-allowed", headers=h_a).json()["policy"]["allowed"] is False

