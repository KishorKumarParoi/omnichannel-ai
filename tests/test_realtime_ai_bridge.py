"""Tests for Realtime AI Accounts Bridge (Antigravity, Codex, Claude, OpenCode, ChatGPT Pro/Business)."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from fastapi.testclient import TestClient

os.environ.setdefault("ALLOW_DEV_AUTH_BYPASS", "true")
os.environ.setdefault("DATABASE_URL", "")

from backend.app import app  # noqa: E402
from backend.routers.connections_assistant import init_connections_assistant_tables  # noqa: E402

SCRIPTS_DIR = Path(__file__).resolve().parent.parent / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import omnivoice_ai_bridge  # noqa: E402

client = TestClient(app)
TENANT = "org_test_realtime_bridge"
HEADERS = {"X-Tenant-ID": TENANT}


def test_provider_catalog_includes_chatgpt_pro_and_opencode():
    init_connections_assistant_tables()
    resp = client.get("/api/workspace/connections/hub", headers=HEADERS)
    assert resp.status_code == 200
    data = resp.json()
    providers = {p["provider"] for p in data["provider_catalog"]}
    assert "google_antigravity" in providers
    assert "openai_codex" in providers
    assert "chatgpt_pro_business" in providers
    assert "anthropic_claude" in providers
    assert "opencode" in providers


def test_bridge_sync_registers_and_updates_idempotently():
    init_connections_assistant_tables()
    payload = {
        "bridge_url": "https://demo-tunnel.trycloudflare.com",
        "bridge_token": "ov_bridge_testtoken123456",
        "account_email": "kishor.ruet.cse@gmail.com",
        "providers": [
            "google_antigravity",
            "openai_codex",
            "chatgpt_pro_business",
            "anthropic_claude",
            "opencode",
        ],
        "set_active_provider": "chatgpt_pro_business",
    }
    first = client.post("/api/workspace/connections/models/bridge/sync", headers=HEADERS, json=payload)
    assert first.status_code == 200
    d1 = first.json()
    assert d1["status"] == "success"
    assert d1["bridge_base_url"] == "https://demo-tunnel.trycloudflare.com/v1"
    assert len(d1["synced_accounts"]) == 5
    active = d1["hub"]["active_model_account"]
    assert active["provider"] == "chatgpt_pro_business"
    assert active["auth_mode"] == "local_bridge"

    # Re-sync updates in place rather than duplicating rows
    payload["bridge_url"] = "https://updated-tunnel.trycloudflare.com/v1"
    second = client.post("/api/workspace/connections/models/bridge/sync", headers=HEADERS, json=payload)
    assert second.status_code == 200
    d2 = second.json()
    bridge_rows = [
        a for a in d2["hub"]["model_accounts"] if a["auth_mode"] == "local_bridge"
    ]
    assert len(bridge_rows) == 5
    assert all(a["base_url"] == "https://updated-tunnel.trycloudflare.com/v1" for a in bridge_rows)


def test_local_bridge_model_routing_helpers():
    assert omnivoice_ai_bridge._resolve_provider("bridge/openai_codex:gpt-5.3-codex") == (
        "openai_codex",
        "gpt-5.3-codex",
    )
    assert omnivoice_ai_bridge._resolve_provider("bridge/chatgpt_pro_business:gpt-5.4") == (
        "chatgpt_pro_business",
        "gpt-5.4",
    )
    assert omnivoice_ai_bridge._resolve_provider("bridge/anthropic_claude:claude-sonnet-4.6") == (
        "anthropic_claude",
        "claude-sonnet-4.6",
    )
    assert omnivoice_ai_bridge._resolve_provider("bridge/opencode:opencode/big-pickle") == (
        "opencode",
        "opencode/big-pickle",
    )
    assert omnivoice_ai_bridge._resolve_provider("bridge/google_antigravity:gemini-4-neon") == (
        "google_antigravity",
        "gemini-4-neon",
    )
