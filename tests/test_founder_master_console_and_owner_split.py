"""Tests for strict Platform Founder Master Console vs Business Owner Operations split
and HMAC-verified X-OmniVoice-Impersonation tenant resolution.
"""

from __future__ import annotations

import os
from fastapi.testclient import TestClient

os.environ.setdefault("OFFLINE_AI_ONLY", "1")

from backend.app import app
from backend.routers.founder_support import verify_impersonation_token

client = TestClient(app)


def test_founder_me_distinguishes_platform_founder_from_customer_owner():
    r_founder = client.get(
        "/api/workspace/founder/me",
        headers={"X-Actor-Email": "kishor.ruet.cse@gmail.com"},
    )
    assert r_founder.status_code == 200
    body_f = r_founder.json()
    assert body_f["is_platform_founder"] is True
    assert body_f["super_admin_scope"] == "platform_master"

    r_other = client.get(
        "/api/workspace/founder/me",
        headers={"X-Actor-Email": "owner@otherbusiness.com"},
    )
    assert r_other.status_code == 200
    body_o = r_other.json()
    assert body_o["is_platform_founder"] is False
    assert body_o["super_admin_scope"] == "tenant_only"


def test_non_founder_business_owner_blocked_from_master_console():
    headers = {"X-Actor-Email": "owner@otherbusiness.com", "X-Workspace-ID": "org_other_123"}
    assert client.get("/api/workspace/founder/platform-overview", headers=headers).status_code == 403
    assert client.get("/api/workspace/founder/customers", headers=headers).status_code == 403
    assert client.get("/api/workspace/founder/impersonate/audit", headers=headers).status_code == 403
    assert (
        client.post(
            "/api/workspace/founder/impersonate",
            headers=headers,
            json={"target_tenant_id": "org_victim_999"},
        ).status_code
        == 403
    )


def test_platform_founder_impersonation_token_and_owner_endpoints():
    founder_headers = {
        "X-Actor-Email": "kishor.ruet.cse@gmail.com",
        "X-Workspace-ID": "org_founder_master",
    }
    plat = client.get("/api/workspace/founder/platform-overview", headers=founder_headers)
    assert plat.status_code == 200
    assert "platform" in plat.json()

    imp = client.post(
        "/api/workspace/founder/impersonate",
        headers=founder_headers,
        json={
            "target_tenant_id": "org_customer_acme_42",
            "target_customer_email": "ceo@acme.io",
            "target_workspace_name": "Acme Dental Studio",
            "reason": "Connect customer website & AI models",
        },
    )
    assert imp.status_code == 200
    imp_data = imp.json()
    token = imp_data["impersonation_token"]
    assert token

    # Verify HMAC token succeeds for matching founder & tenant and rejects tampering
    claims = verify_impersonation_token(
        token,
        expected_founder_email="kishor.ruet.cse@gmail.com",
        expected_tenant_id="org_customer_acme_42",
    )
    assert claims is not None
    assert claims["target_tenant_id"] == "org_customer_acme_42"
    assert verify_impersonation_token(token + "tampered") is None
    assert (
        verify_impersonation_token(
            token,
            expected_founder_email="hacker@evil.com",
            expected_tenant_id="org_customer_acme_42",
        )
        is None
    )

    # Using X-OmniVoice-Impersonation routes /owner/overview directly to target customer's tenant
    owner_res = client.get(
        "/api/workspace/owner/overview",
        headers={
            "X-OmniVoice-Impersonation": token,
            "X-Workspace-ID": "org_founder_master",
        },
    )
    assert owner_res.status_code == 200
    assert owner_res.json()["founder"]["tenant_id"] == "org_customer_acme_42"

    # Exit impersonation cleanly
    exit_res = client.post(
        "/api/workspace/founder/impersonate/exit",
        headers=founder_headers,
        json={"audit_id": imp_data["audit_id"], "target_tenant_id": "org_customer_acme_42"},
    )
    assert exit_res.status_code == 200
