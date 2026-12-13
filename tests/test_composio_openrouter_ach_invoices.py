"""Unit & integration tests for Composio v3 Connect Links, OpenRouter PKCE OAuth,
and US ACH Payment Receiving + Automatic PDF/HTML Invoice Generation.
"""

from __future__ import annotations

import urllib.parse
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from backend.app import app

client = TestClient(app)


def _headers(tenant_id: str) -> dict[str, str]:
    return {
        "X-Tenant-ID": tenant_id,
        "X-Workspace-ID": tenant_id,
    }


def test_composio_connect_link_and_callback_persists_connection(monkeypatch):
    tenant = "tenant_composio_t1"
    monkeypatch.setenv("COMPOSIO_API_KEY", "ak_test_composio_123")
    monkeypatch.setenv("APP_BASE_URL", "https://omnivoice.chat")

    mock_list_resp = MagicMock(status_code=200)
    mock_list_resp.json.return_value = {"items": [{"id": "ac_github_mock"}]}

    mock_link_resp = MagicMock(status_code=201)
    mock_link_resp.json.return_value = {
        "link_token": "lk_mock_123",
        "redirect_url": "https://connect.composio.dev/link/lk_mock_123",
        "connected_account_id": "ca_mock_456",
        "expires_at": "2026-12-12T12:00:00Z",
    }

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.get.return_value = mock_list_resp
    mock_client.post.return_value = mock_link_resp

    with patch("backend.routers.connections_assistant.httpx.AsyncClient", return_value=mock_client):
        resp = client.post(
            "/api/workspace/connections/composio/connect",
            json={"app_key": "github"},
            headers=_headers(tenant),
        )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["via"] == "composio"
    assert body["oauth_url"] == "https://connect.composio.dev/link/lk_mock_123"
    assert body["connected_account_id"] == "ca_mock_456"

    # Extract signed state from the callback_url passed to Composio link endpoint
    posted_json = mock_client.post.call_args.kwargs["json"]
    parsed_cb = urllib.parse.urlparse(posted_json["callback_url"])
    state_val = urllib.parse.parse_qs(parsed_cb.query)["state"][0]

    cb_resp = client.get(
        "/api/workspace/connections/composio/callback",
        params={"state": state_val, "status": "success", "connectedAccountId": "ca_mock_456"},
    )
    assert cb_resp.status_code == 200
    assert "omnivoice_social_oauth" in cb_resp.text

    hub_resp = client.get("/api/workspace/connections/hub", headers=_headers(tenant))
    assert hub_resp.status_code == 200
    hub = hub_resp.json()
    assert hub["composio_configured"] is True
    gh = next(a for a in hub["developer_connections"] if a["key"] == "github")
    assert gh["connected"] is True
    assert gh["credential_hint"] == "Composio OAuth Verified"


def test_openrouter_pkce_oauth_start_and_callback_saves_live_model_account(monkeypatch):
    tenant = "tenant_openrouter_t1"
    monkeypatch.setenv("APP_BASE_URL", "https://omnivoice.chat")

    start_resp = client.get(
        "/api/workspace/connections/openrouter/oauth/start",
        params={"model_id": "anthropic/claude-opus-4.6"},
        headers=_headers(tenant),
    )
    assert start_resp.status_code == 200, start_resp.text
    start_data = start_resp.json()
    assert start_data["oauth_configured"] is True
    assert start_data["oauth_url"].startswith("https://openrouter.ai/auth?")

    parsed_or = urllib.parse.urlparse(start_data["oauth_url"])
    qs = urllib.parse.parse_qs(parsed_or.query)
    assert qs["code_challenge_method"] == ["S256"]
    cb_url = qs["callback_url"][0]
    state_val = urllib.parse.parse_qs(urllib.parse.urlparse(cb_url).query)["state"][0]

    mock_ex_resp = MagicMock(status_code=200)
    mock_ex_resp.json.return_value = {"key": "sk-or-v1-testkey1234567890"}

    mock_meta_resp = MagicMock(status_code=200)
    mock_meta_resp.json.return_value = {
        "data": {"label": "Kishor OpenRouter", "limit": 20.0, "usage": 4.0, "is_free_tier": False}
    }

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = mock_ex_resp
    mock_client.get.return_value = mock_meta_resp

    with patch("backend.routers.connections_assistant.httpx.AsyncClient", return_value=mock_client):
        cb_resp = client.get(
            "/api/workspace/connections/openrouter/oauth/callback",
            params={"code": "or_auth_code_999", "state": state_val},
        )
    assert cb_resp.status_code == 200
    assert "omnivoice_openrouter_oauth" in cb_resp.text

    hub_resp = client.get("/api/workspace/connections/hub", headers=_headers(tenant))
    assert hub_resp.status_code == 200
    hub = hub_resp.json()
    active = hub["active_model_account"]
    assert active is not None
    assert active["provider"] == "openrouter"
    assert active["model_id"] == "anthropic/claude-opus-4.6"
    assert active["weekly_remaining_pct"] == 80
    assert "$16.00 / $20.00" in active["reset_label"]


def test_us_ach_config_checkout_invoice_html_and_mark_paid():
    tenant = "tenant_ach_billing_t1"

    # 1. Save US ACH receiving bank account
    cfg_resp = client.post(
        "/api/platform/billing/ach-config",
        json={
            "tenant_id": tenant,
            "account_holder_name": "Kishor Kumar Paroi",
            "bank_name": "First Century Bank",
            "routing_number": "061120084",
            "account_number": "401988271654",
            "account_type": "checking",
            "memo_prefix": "OV-ACH",
            "billing_email": "billing@omnivoice.chat",
            "company_name": "OmniVoice AI",
        },
        headers=_headers(tenant),
    )
    assert cfg_resp.status_code == 200, cfg_resp.text
    ach_cfg = cfg_resp.json()["ach_config"]
    assert ach_cfg["configured"] is True
    assert ach_cfg["account_number_last4"] == "1654"
    assert "40198827" not in ach_cfg["account_number_masked"]

    # 2. Generate US ACH checkout invoice
    chk_resp = client.post(
        "/api/platform/billing/ach/checkout",
        json={
            "tenant_id": tenant,
            "plan_tier": "advanced",
            "customer_name": "Acme Dental LLC",
            "customer_email": "owner@acmedental.com",
        },
        headers=_headers(tenant),
    )
    assert chk_resp.status_code == 200, chk_resp.text
    inv = chk_resp.json()["invoice"]
    assert inv["invoice_number"].startswith("OV-INV-")
    assert inv["total_cents"] == 6600
    assert inv["status"] == "pending_ach"
    assert inv["ach_reference_memo"].startswith("OV-ACH-")

    # 3. Render printable PDF/HTML invoice
    html_resp = client.get(inv["html_url"])
    assert html_resp.status_code == 200
    assert "First Century Bank" in html_resp.text
    assert "061120084" in html_resp.text
    assert inv["ach_reference_memo"] in html_resp.text
    assert "$66.00 USD" in html_resp.text

    # 4. Mark invoice paid
    paid_resp = client.post(
        f"/api/platform/billing/invoices/{inv['id']}/mark-paid",
        json={"tenant_id": tenant, "payment_ref": "ACH-SETTLED-001"},
        headers=_headers(tenant),
    )
    assert paid_resp.status_code == 200, paid_resp.text
    paid_inv = paid_resp.json()["invoice"]
    assert paid_inv["status"] == "paid"
    assert paid_inv["payment_ref"] == "ACH-SETTLED-001"

    # 5. List tenant invoices
    list_resp = client.get(f"/api/platform/billing/invoices?tenant_id={tenant}", headers=_headers(tenant))
    assert list_resp.status_code == 200
    items = list_resp.json()["invoices"]
    assert any(i["id"] == inv["id"] and i["status"] == "paid" for i in items)


def test_linkedin_unipile_unilogin_start_callback_and_webhook(monkeypatch):
    tenant = "tenant_unipile_li_t1"
    monkeypatch.setenv("UNIPILE_API_KEY", "unipile_test_key_123")
    monkeypatch.setenv("UNIPILE_DSN", "api1.unipile.com:13111")
    monkeypatch.setenv("APP_BASE_URL", "https://omnivoice.chat")

    mock_resp = MagicMock(status_code=201)
    mock_resp.json.return_value = {
        "object": "HostedAuthUrl",
        "url": "https://api1.unipile.com:13111/connect/unilogin-abc123",
    }

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = mock_resp

    with patch("backend.routers.connections_assistant.httpx.AsyncClient", return_value=mock_client):
        start_resp = client.post(
            "/api/workspace/connections/linkedin/unilogin/start",
            headers=_headers(tenant),
        )
    assert start_resp.status_code == 200, start_resp.text
    sdata = start_resp.json()
    assert sdata["via"] == "unipile_unilogin"
    assert sdata["unipile_configured"] is True
    assert sdata["oauth_url"] == "https://api1.unipile.com:13111/connect/unilogin-abc123"

    posted_body = mock_client.post.call_args.kwargs["json"]
    assert posted_body["providers"] == ["LINKEDIN"]
    assert posted_body["name"] == f"omnivoice_{tenant}"

    # Trigger webhook with Unipile CREATION_SUCCESS
    wh_resp = client.post(
        "/api/workspace/connections/unipile/webhook",
        json={"status": "CREATION_SUCCESS", "account_id": "uni_li_998877", "name": f"omnivoice_{tenant}"},
    )
    assert wh_resp.status_code == 200
    assert wh_resp.json()["account_id"] == "uni_li_998877"

    hub_resp = client.get("/api/workspace/connections/hub", headers=_headers(tenant))
    assert hub_resp.status_code == 200
    hub = hub_resp.json()
    assert hub["unipile_configured"] is True
    li = next(a for a in hub["social_connections"] if a["key"] == "linkedin")
    assert li["connected"] is True
    assert li["credential_hint"] == "Unipile UniLogin Verified"
    assert li["handle"] == "unipile:uni_li_998877"


def test_social_funnel_webhooks_and_sync_connected_channels():
    tenant = "tenant_social_funnel_t1"

    # 1. Real-time Unipile LinkedIn DM webhook -> Conversations Inbox
    uni_wh = client.post(
        "/api/messaging/funnel/unipile-message-webhook",
        json={
            "event": "message_received",
            "account_type": "LINKEDIN",
            "account_name": f"omnivoice_{tenant}",
            "chat_id": "chat_li_555",
            "sender": {"attendee_name": "Sarah Chen"},
            "message": "Hi! Can we book a demo for 3 salon branches?",
        },
    )
    assert uni_wh.status_code == 200, uni_wh.text
    assert uni_wh.json()["channel"] == "LinkedIn"

    # 2. Real-time Composio trigger webhook (YouTube / Reddit / Instagram) -> Conversations Inbox
    comp_wh = client.post(
        "/api/messaging/funnel/composio-trigger-webhook",
        json={
            "user_id": f"omnivoice_{tenant}",
            "toolkit": "youtube",
            "data": {
                "sender_id": "yt_user_42",
                "sender_name": "Alex Rivera",
                "comment": "Love this AI receptionist! What is pricing for Plus?",
            },
        },
    )
    assert comp_wh.status_code == 200, comp_wh.text
    assert comp_wh.json()["channel"] == "YouTube"

    # 3. Sync connected channels endpoint returns both threads + connected_channels pills
    sync_resp = client.post(
        f"/api/messaging/funnel/sync-connected?tenant_id={tenant}",
        headers=_headers(tenant),
    )
    assert sync_resp.status_code == 200, sync_resp.text
    sdata = sync_resp.json()
    assert len(sdata["connected_channels"]) >= 8
    channels_seen = {t["channel"] for t in sdata["threads"]}
    assert "LinkedIn" in channels_seen
    assert "YouTube" in channels_seen


def test_agent_brain_model_and_social_selections_persist_in_db():
    tenant = "tenant_brain_sel_t1"
    get1 = client.get("/api/workspace/agent-brain/selections", headers=_headers(tenant))
    assert get1.status_code == 200, get1.text
    gdata = get1.json()
    assert len(gdata["model_accounts"]) >= 1
    assert any(a["key"] == "gmail" for a in gdata["social_connections"])
    acc_id = gdata["model_accounts"][0]["id"]

    save_resp = client.post(
        "/api/workspace/agent-brain/selections",
        json={
            "selected_model_account_id": acc_id,
            "selected_model_id": "gemini-4-neon",
            "selected_social_channels": ["facebook", "linkedin", "youtube", "reddit", "gmail"],
            "auto_sync_conversations": True,
            "auto_reply_enabled": True,
        },
        headers=_headers(tenant),
    )
    assert save_resp.status_code == 200, save_resp.text
    saved = save_resp.json()["selection"]
    assert saved["selected_model_id"] == "gemini-4-neon"
    assert set(saved["selected_social_channels"]) == {"facebook", "linkedin", "youtube", "reddit", "gmail"}

    get2 = client.get("/api/workspace/agent-brain/selections", headers=_headers(tenant))
    assert get2.status_code == 200
    assert get2.json()["selection"]["selected_model_id"] == "gemini-4-neon"
    assert set(get2.json()["selection"]["selected_social_channels"]) == {"facebook", "linkedin", "youtube", "reddit", "gmail"}



