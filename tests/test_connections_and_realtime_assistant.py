"""Tests for Connections & Models Hub and Realtime Multi-Agent AI Assistant."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from backend.app import app

client = TestClient(app)


def _headers(tenant_id: str) -> dict[str, str]:
    return {"X-Workspace-ID": tenant_id}


def test_connections_hub_bootstraps_centralized_antigravity_and_catalog():
    tid = f"test_hub_{uuid.uuid4().hex[:8]}"
    resp = client.get("/api/workspace/connections/hub", headers=_headers(tid))
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["execution_mode"] == "centralized"
    assert data["active_model_account"]["is_centralized"] is True
    assert data["active_model_account"]["provider"] == "centralized_antigravity"
    assert len(data["developer_connections"]) == 1
    assert data["developer_connections"][0]["key"] == "github"
    social_keys = {s["key"] for s in data["social_connections"]}
    assert {"whatsapp", "instagram", "facebook", "tiktok", "x", "linkedin", "youtube", "telegram"}.issubset(
        social_keys
    )


def test_github_and_social_media_connect_test_and_disconnect():
    tid = f"test_apps_{uuid.uuid4().hex[:8]}"

    # Connect GitHub with secret token -> must mask credential hint
    r_gh = client.post(
        "/api/workspace/connections/apps/github/connect",
        headers=_headers(tid),
        json={
            "handle": "github.com/omnivoice-org",
            "access_token": "ghp_supersecret1234567890",
        },
    )
    assert r_gh.status_code == 200, r_gh.text
    gh_conn = r_gh.json()["hub"]["developer_connections"][0]
    assert gh_conn["connected"] is True
    assert gh_conn["handle"] == "github.com/omnivoice-org"
    assert "supersecret" not in gh_conn["credential_hint"]
    assert gh_conn["credential_hint"].startswith("ghp_")

    # Connect Instagram & WhatsApp
    r_ig = client.post(
        "/api/workspace/connections/apps/instagram/connect",
        headers=_headers(tid),
        json={"handle": "@omnivoice.ai"},
    )
    assert r_ig.status_code == 200
    r_wa = client.post(
        "/api/workspace/connections/apps/whatsapp/connect",
        headers=_headers(tid),
        json={"handle": "+1-555-0199"},
    )
    assert r_wa.status_code == 200
    assert r_wa.json()["hub"]["summary"]["connected_social"] == 2
    assert r_wa.json()["hub"]["summary"]["github_connected"] is True

    # Test GitHub link
    r_test = client.post("/api/workspace/connections/apps/github/test", headers=_headers(tid))
    assert r_test.status_code == 200
    assert r_test.json()["latency_ms"] > 0

    # Disconnect GitHub
    r_disc = client.post("/api/workspace/connections/apps/github/disconnect", headers=_headers(tid))
    assert r_disc.status_code == 200
    assert r_disc.json()["hub"]["summary"]["github_connected"] is False


def test_byom_multi_account_switching_and_centralized_fallback():
    tid = f"test_byom_{uuid.uuid4().hex[:8]}"

    # Switching to BYOM before adding any account returns 400
    r_fail = client.post(
        "/api/workspace/connections/mode",
        headers=_headers(tid),
        json={"mode": "byom"},
    )
    assert r_fail.status_code == 400

    # Connect Google/Antigravity BYOM account
    r1 = client.post(
        "/api/workspace/connections/models",
        headers=_headers(tid),
        json={
            "provider": "google_antigravity",
            "account_email": "owner.one@gmail.com",
            "model_id": "gemini-4-neon",
            "auth_mode": "oauth",
            "weekly_remaining_pct": 81,
            "five_hour_remaining_pct": 94,
            "set_active": True,
        },
    )
    assert r1.status_code == 200, r1.text
    acc1_id = r1.json()["account_id"]
    assert r1.json()["hub"]["execution_mode"] == "byom"
    assert r1.json()["hub"]["active_model_account"]["id"] == acc1_id

    # Connect Claude BYOM account with API key (masked)
    r2 = client.post(
        "/api/workspace/connections/models",
        headers=_headers(tid),
        json={
            "provider": "anthropic_claude",
            "account_email": "claude-ops@omnivoice.chat",
            "model_id": "claude-sonnet-4.6",
            "auth_mode": "api_key",
            "api_key": "sk-ant-secretkey-99887766",
            "set_active": False,
        },
    )
    assert r2.status_code == 200
    acc2_id = r2.json()["account_id"]
    accounts = r2.json()["hub"]["model_accounts"]
    claude_acc = next(a for a in accounts if a["id"] == acc2_id)
    assert "secretkey" not in claude_acc["credential_hint"]
    assert claude_acc["has_api_key"] is True

    # Switch active account to Claude
    r_act = client.post(f"/api/workspace/connections/models/{acc2_id}/activate", headers=_headers(tid))
    assert r_act.status_code == 200
    assert r_act.json()["hub"]["active_model_account"]["id"] == acc2_id

    # Switch back to Centralized Antigravity
    r_cent = client.post(
        "/api/workspace/connections/mode",
        headers=_headers(tid),
        json={"mode": "centralized"},
    )
    assert r_cent.status_code == 200
    assert r_cent.json()["hub"]["execution_mode"] == "centralized"
    central_id = r_cent.json()["hub"]["active_model_account"]["id"]

    # Deleting Centralized Antigravity must be blocked
    r_del_cent = client.delete(f"/api/workspace/connections/models/{central_id}", headers=_headers(tid))
    assert r_del_cent.status_code == 400

    # Activate BYOM account then delete it -> auto-falls back to Centralized Antigravity
    client.post(f"/api/workspace/connections/models/{acc1_id}/activate", headers=_headers(tid))
    r_del = client.delete(f"/api/workspace/connections/models/{acc1_id}", headers=_headers(tid))
    assert r_del.status_code == 200
    assert r_del.json()["hub"]["execution_mode"] == "centralized"


def test_realtime_multi_agent_assistant_chat_stream_and_usage_tracking():
    tid = f"test_asst_{uuid.uuid4().hex[:8]}"

    # Connect GitHub + WhatsApp so specialist agents pick them up
    client.post(
        "/api/workspace/connections/apps/github/connect",
        headers=_headers(tid),
        json={"handle": "github.com/acme/salon"},
    )
    client.post(
        "/api/workspace/connections/apps/whatsapp/connect",
        headers=_headers(tid),
        json={"handle": "+1-555-0101"},
    )

    # Check assistant state
    st = client.get("/api/workspace/assistant/state", headers=_headers(tid))
    assert st.status_code == 200
    st_data = st.json()
    code_agent = next(a for a in st_data["agents"] if a["id"] == "code_github")
    assert "GitHub" in code_agent["linked_connections"]

    # Run JSON chat and check usage deduction
    r_chat = client.post(
        "/api/workspace/assistant/chat",
        headers=_headers(tid),
        json={
            "message": "Summarize GitHub issues and draft a WhatsApp update",
            "agent_ids": ["coordinator", "code_github", "social_growth", "ops_receptionist"],
        },
    )
    assert r_chat.status_code == 200, r_chat.text
    chat_data = r_chat.json()
    assert len(chat_data["message"]["steps"]) == 4
    assert chat_data["active_model_account"]["requests_count"] == 1
    assert chat_data["active_model_account"]["tokens_used"] > 0

    # Run SSE streaming endpoint
    r_stream = client.post(
        "/api/workspace/assistant/stream",
        headers=_headers(tid),
        json={
            "message": "Coordinate a release announcement across social channels",
            "agent_ids": ["coordinator", "social_growth"],
        },
    )
    assert r_stream.status_code == 200
    assert "text/event-stream" in r_stream.headers.get("content-type", "")
    body = r_stream.text
    assert "event: agent_step" in body
    assert "event: token" in body
    assert "event: usage" in body
    assert "event: done" in body

    # Clear history
    r_clr = client.delete("/api/workspace/assistant/history", headers=_headers(tid))
    assert r_clr.status_code == 200
    st2 = client.get("/api/workspace/assistant/state", headers=_headers(tid)).json()
    assert st2["messages"] == []


def test_gmail_antigravity_live_test_and_google_oauth_start():
    tid = f"test_gmail_{uuid.uuid4().hex[:8]}"

    # Connect another Gmail account for Google / Antigravity
    r_add = client.post(
        "/api/workspace/connections/models",
        headers=_headers(tid),
        json={
            "provider": "google_antigravity",
            "account_email": "second.gmail@gmail.com",
            "model_id": "gemini-4-carbon",
            "auth_mode": "api_key",
            "api_key": "AIzaFakeTestKey1234567890",
            "set_active": True,
        },
    )
    assert r_add.status_code == 200, r_add.text
    acc_id = r_add.json()["account_id"]

    # Run realtime model test endpoint
    r_test = client.post(f"/api/workspace/connections/models/{acc_id}/test", headers=_headers(tid))
    assert r_test.status_code == 200, r_test.text
    test_data = r_test.json()
    assert test_data["account_email"] == "second.gmail@gmail.com"
    assert test_data["model_id"] == "gemini-4-carbon"
    assert test_data["latency_ms"] >= 12
    assert test_data["active_model_account"]["requests_count"] == 1

    # Check Google OAuth start route returns structured response
    r_oauth = client.get("/api/workspace/connections/google/oauth/start", headers=_headers(tid))
    assert r_oauth.status_code == 200
    assert "oauth_configured" in r_oauth.json()


def test_social_oauth_popup_hub_sync_and_disconnect():
    from urllib.parse import parse_qs, urlsplit

    tid = f"test_soc_sync_{uuid.uuid4().hex[:8]}"
    for provider in ("facebook", "instagram", "whatsapp", "linkedin", "x"):
        start = client.post(
            f"/api/oauth/{provider}/start",
            headers=_headers(tid),
            json={"tenant_id": tid, "popup": True},
        )
        assert start.status_code == 200, start.text
        sdata = start.json()
        assert sdata["popup"] is True
        assert sdata["state"]
        assert "oauth_configured" in sdata
        assert sdata["oauth_url"].startswith("https://")

        cb = client.get(
            f"/api/oauth/{provider}/callback",
            params={"code": f"code_{provider}", "state": sdata["state"]},
        )
        assert cb.status_code == 200, cb.text
        assert "text/html" in cb.headers.get("content-type", "")
        assert "omnivoice_social_oauth" in cb.text
        assert '"ok": true' in cb.text

        hub = client.get("/api/workspace/connections/hub", headers=_headers(tid)).json()
        app_row = next(s for s in hub["social_connections"] if s["key"] == provider)
        assert app_row["connected"] is True
        assert app_row["oauth_supported"] is True
        assert app_row["oauth_start_endpoint"] == f"/api/oauth/{provider}/start"

        # Verify Facebook /api/oauth/facebook/callback route collision does not break state routing
        if provider == "facebook":
            qs = parse_qs(urlsplit(sdata["oauth_url"]).query)
            assert qs["state"][0] == sdata["state"]

        disc = client.post(f"/api/workspace/connections/apps/{provider}/disconnect", headers=_headers(tid))
        assert disc.status_code == 200
        app_after = next(s for s in disc.json()["hub"]["social_connections"] if s["key"] == provider)
        assert app_after["connected"] is False

        oauth_conns = client.get("/api/oauth/connections", headers=_headers(tid)).json()["connections"]
        oauth_row = next(c for c in oauth_conns if c["provider"] == provider)
        assert oauth_row["connected"] is False


def test_social_oauth_popup_error_returns_html():
    tid = f"test_soc_err_{uuid.uuid4().hex[:8]}"
    start = client.post(
        "/api/oauth/x/start",
        headers=_headers(tid),
        json={"tenant_id": tid, "popup": True},
    )
    assert start.status_code == 200
    state = start.json()["state"]

    cb = client.get(
        "/api/oauth/x/callback",
        params={"error": "access_denied", "state": state},
    )
    assert cb.status_code == 200
    assert "text/html" in cb.headers.get("content-type", "")
    assert "omnivoice_social_oauth" in cb.text
    assert '"ok": false' in cb.text
    assert "access_denied" in cb.text


def test_reddit_github_oauth_metadata_and_web3_wallets():
    tid = f"test_extra_{uuid.uuid4().hex[:8]}"
    hub = client.get("/api/workspace/connections/hub", headers=_headers(tid)).json()
    social_keys = {s["key"] for s in hub["social_connections"]}
    assert "reddit" in social_keys

    r_gh = client.get("/api/workspace/connections/apps/github/oauth/start", headers=_headers(tid))
    assert r_gh.status_code == 200
    gh_data = r_gh.json()
    assert gh_data["provider"] == "github"
    assert "/api/workspace/connections/apps/github/oauth/callback" in gh_data["redirect_uri"]
    assert "GITHUB_CLIENT_ID" in gh_data["required_env_vars"]

    # Reject seed phrase pasted as wallet address
    r_bad_seed = client.post(
        "/api/workspace/connections/wallets/metamask/connect",
        headers=_headers(tid),
        json={"address": "abandon ability able about above absent absorb abstract absurd abuse access accident"},
    )
    assert r_bad_seed.status_code == 400

    # Connect & disconnect MetaMask + Solana public addresses
    r_mm = client.post(
        "/api/workspace/connections/wallets/metamask/connect",
        headers=_headers(tid),
        json={"address": "0x742d35Cc6634C0532925a3b844Bc454e4438f44e", "network": "polygon"},
    )
    assert r_mm.status_code == 200, r_mm.text
    mm_wallet = next(w for w in r_mm.json()["hub"]["wallet_connections"] if w["rail"] == "metamask")
    assert mm_wallet["connected"] is True
    assert mm_wallet["network"] == "polygon"

    r_sol = client.post(
        "/api/workspace/connections/wallets/solana/connect",
        headers=_headers(tid),
        json={"address": "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", "network": "solana"},
    )
    assert r_sol.status_code == 200, r_sol.text
    assert r_sol.json()["hub"]["summary"]["connected_wallets"] == 2

    r_disc_mm = client.post("/api/workspace/connections/wallets/metamask/disconnect", headers=_headers(tid))
    assert r_disc_mm.status_code == 200
    assert r_disc_mm.json()["hub"]["summary"]["connected_wallets"] == 1


