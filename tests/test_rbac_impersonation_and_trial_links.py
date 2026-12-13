"""Tests for industry-standard Clerk RBAC 404 fallback, Founder customer impersonation,
and 1-hour shareable Premium testing upgrade links.
"""

from __future__ import annotations

from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from backend.app import app
from backend.routers.workspace_suite import _try_clerk_org_invite, _try_clerk_org_update_role

client = TestClient(app)


def _headers(tenant_id: str, email: str = "kishor.ruet.cse@gmail.com") -> dict[str, str]:
    return {
        "X-Tenant-ID": tenant_id,
        "X-Workspace-ID": tenant_id,
        "X-Actor-Email": email,
    }


def test_clerk_manager_invite_and_update_retries_on_404_role_not_found(monkeypatch):
    monkeypatch.setenv("CLERK_SECRET_KEY", "sk_test_mock_123")
    monkeypatch.delenv("OFFLINE_AI_ONLY", raising=False)

    resp_404 = MagicMock(status_code=404, text='{"errors":[{"message":"Organization role not found"}]}')
    resp_201 = MagicMock(status_code=201)
    resp_201.json.return_value = {"id": "orginv_123", "url": "https://accounts.omnivoice.chat/accept"}

    with patch("backend.routers.workspace_suite.httpx.post", side_effect=[resp_404, resp_201]) as mock_post:
        res = _try_clerk_org_invite(
            email="tasnim.works@gmail.com",
            role="Manager",
            clerk_org_id="org_3NDgic1J1wgbalBcsUxzP3MMkgd",
            inviter_user_id="user_owner_1",
            public_metadata={"omnivoice_role": "Manager"},
        )
    assert res["invited"] is True
    assert res["invitation_id"] == "orginv_123"
    assert res["error"] is None
    # First call tried org:manager, second retried with least-privilege org:member
    assert mock_post.call_count == 2
    assert mock_post.call_args_list[0].kwargs["json"]["role"] == "org:manager"
    assert mock_post.call_args_list[1].kwargs["json"]["role"] == "org:member"

    resp_ok = MagicMock(status_code=200)
    with patch("backend.routers.workspace_suite.httpx.patch", side_effect=[resp_404, resp_ok]) as mock_patch:
        ok = _try_clerk_org_update_role("org_3NDgic1J1wgbalBcsUxzP3MMkgd", "user_member_1", "Manager")
    assert ok is True
    assert mock_patch.call_count == 2
    assert mock_patch.call_args_list[1].kwargs["json"]["role"] == "org:member"


def test_founder_impersonation_start_audit_and_exit():
    founder_tenant = "org_founder_test_1"
    customer_tenant = "org_customer_salon_99"

    # 1. Start audited impersonation
    start_resp = client.post(
        "/api/workspace/founder/impersonate",
        json={
            "target_tenant_id": customer_tenant,
            "target_customer_email": "owner@glowsalon.com",
            "target_workspace_name": "Glow Salon & Spa",
            "reason": "Setup AI Voice Receptionist on behalf of customer",
        },
        headers=_headers(founder_tenant),
    )
    assert start_resp.status_code == 200, start_resp.text
    sdata = start_resp.json()
    assert sdata["target_tenant_id"] == customer_tenant
    assert sdata["impersonation_token"]
    audit_id = sdata["audit_id"]

    # 2. Audit log records active session
    audit_resp = client.get("/api/workspace/founder/impersonate/audit", headers=_headers(founder_tenant))
    assert audit_resp.status_code == 200
    logs = audit_resp.json()["logs"]
    assert any(l["id"] == audit_id and l["status"] == "active" for l in logs)

    # 3. Exit impersonation marks audit ended
    exit_resp = client.post(
        "/api/workspace/founder/impersonate/exit",
        json={"audit_id": audit_id},
        headers=_headers(founder_tenant),
    )
    assert exit_resp.status_code == 200

    audit_resp2 = client.get("/api/workspace/founder/impersonate/audit", headers=_headers(founder_tenant))
    logs2 = audit_resp2.json()["logs"]
    assert any(l["id"] == audit_id and l["status"] == "ended" for l in logs2)


def test_founder_1hr_premium_trial_link_create_redeem_and_revoke():
    founder_tenant = "org_founder_trial_1"
    customer_tenant = "org_customer_trial_42"

    # 1. Generate 1-hour (60 min) Premium trial link
    create_resp = client.post(
        "/api/workspace/founder/trial-links",
        json={
            "target_email": "prospect@clinic.com",
            "plan_tier": "premium",
            "duration_minutes": 60,
            "max_uses": 1,
            "note": "1-Hour Premium Demo",
        },
        headers=_headers(founder_tenant),
    )
    assert create_resp.status_code == 200, create_resp.text
    link = create_resp.json()["link"]
    token = link["token"]
    assert token.startswith("ov_prem_")
    assert f"?premium_trial={token}" in link["share_url"]
    assert link["duration_minutes"] == 60
    assert link["status"] == "active"

    # 2. Wrong customer email rejected (403)
    wrong_email = client.post(
        f"/api/workspace/trial/redeem/{token}",
        json={"tenant_id": customer_tenant, "customer_email": "someoneelse@other.com"},
        headers=_headers(customer_tenant),
    )
    assert wrong_email.status_code == 403

    # 3. Correct customer redeems -> Premium unlocked!
    redeem_resp = client.post(
        f"/api/workspace/trial/redeem/{token}",
        json={"tenant_id": customer_tenant, "customer_email": "prospect@clinic.com"},
        headers=_headers(customer_tenant),
    )
    assert redeem_resp.status_code == 200, redeem_resp.text
    rdata = redeem_resp.json()
    assert rdata["plan_tier"] == "premium"
    assert rdata["duration_minutes"] == 60

    # 4. Second redemption rejected (410 Already redeemed)
    second_resp = client.post(
        f"/api/workspace/trial/redeem/{token}",
        json={"tenant_id": customer_tenant, "customer_email": "prospect@clinic.com"},
        headers=_headers(customer_tenant),
    )
    assert second_resp.status_code == 410

    # 5. Create another link & revoke it -> 410 on redeem
    c2 = client.post(
        "/api/workspace/founder/trial-links",
        json={"plan_tier": "premium", "duration_minutes": 60, "max_uses": 5},
        headers=_headers(founder_tenant),
    )
    tok2 = c2.json()["link"]["token"]
    rev = client.post(f"/api/workspace/founder/trial-links/{tok2}/revoke", headers=_headers(founder_tenant))
    assert rev.status_code == 200
    r2 = client.post(
        f"/api/workspace/trial/redeem/{tok2}",
        json={"tenant_id": customer_tenant},
        headers=_headers(customer_tenant),
    )
    assert r2.status_code == 410
