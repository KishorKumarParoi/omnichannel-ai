"""Deterministic unit & route tests for tenant-scoped Composio integration."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.database import init_db

client = TestClient(app)


@pytest.fixture
def composio_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    db_path = tmp_path / "test_composio.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_path))
    monkeypatch.setenv("TESTING", "true")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("NEON_DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)
    init_db()
    yield


def test_composio_status_unconfigured_graceful(composio_env, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("COMPOSIO_API_KEY", raising=False)
    resp = client.get("/api/composio/status?tenant_id=tenant_demo")
    assert resp.status_code == 200
    body = resp.json()
    assert body["configured"] is False
    assert body["status"] == "unconfigured"
    assert body["composio_user_id"] == "omnivoice_tenant_demo"


def test_composio_session_link_search_execute_and_isolation(
    composio_env, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("COMPOSIO_API_KEY", "cmp_test_dummy_key")
    recorded_calls: list[dict[str, Any]] = []

    def fake_request(self, method: str, url: str, headers=None, json=None, params=None, **kwargs):
        req = httpx.Request(method, url)
        recorded_calls.append({"method": method, "url": url, "json": json, "params": params})
        if url.endswith("/tool_router/session"):
            uid = (json or {}).get("user_id", "")
            return httpx.Response(
                201,
                request=req,
                json={"session_id": f"sess_{uid}", "mcp": {"url": f"https://mcp.example/{uid}"}},
            )
        if "/toolkits" in url:
            return httpx.Response(
                200,
                request=req,
                json={
                    "items": [
                        {"slug": "gmail", "name": "Gmail", "connection": {"is_active": True}},
                        {"slug": "github", "name": "GitHub", "connection": {"is_active": False}},
                    ]
                },
            )
        if url.endswith("/link"):
            tk = (json or {}).get("toolkit", "gmail")
            return httpx.Response(
                200,
                request=req,
                json={
                    "redirect_url": f"https://connect.composio.dev/link/{tk}",
                    "connected_account_id": f"ca_{tk}_123",
                },
            )
        if url.endswith("/search"):
            return httpx.Response(
                200,
                request=req,
                json={"results": [{"primary_tool_slugs": ["GMAIL_FETCH_EMAILS"]}], "tool_schemas": {}},
            )
        if url.endswith("/execute"):
            return httpx.Response(
                200,
                request=req,
                json={"resultType": "completed", "data": {"emails": [{"subject": "Hello"}]}, "logId": "log_1"},
            )
        return httpx.Response(404, request=req, json={"error": "unexpected"})

    monkeypatch.setattr(httpx.Client, "request", fake_request)

    # Tenant A: status + connect + search + execute
    st_a = client.get("/api/composio/status?tenant_id=tenant_a")
    assert st_a.status_code == 200
    assert st_a.json()["session_id"] == "sess_omnivoice_tenant_a"
    assert st_a.json()["toolkits"][0]["is_connected"] is True

    conn_a = client.post(
        "/api/composio/connect?tenant_id=tenant_a",
        json={"toolkit": "github"},
    )
    assert conn_a.status_code == 200
    assert conn_a.json()["redirect_url"] == "https://connect.composio.dev/link/github"
    # Second call for tenant_a should reuse cached session_id without re-creating session
    session_creates_before_b = sum(1 for c in recorded_calls if c["url"].endswith("/tool_router/session"))
    assert session_creates_before_b == 1

    srch = client.post("/api/composio/search?tenant_id=tenant_a", json={"use_case": "read recent emails"})
    assert srch.status_code == 200
    assert srch.json()["results"][0]["primary_tool_slugs"] == ["GMAIL_FETCH_EMAILS"]

    exe = client.post(
        "/api/composio/execute?tenant_id=tenant_a",
        json={"tool_slug": "gmail_fetch_emails", "arguments": {"max_results": 2}},
    )
    assert exe.status_code == 200
    assert exe.json()["tool_slug"] == "GMAIL_FETCH_EMAILS"
    assert exe.json()["result_type"] == "completed"
    assert exe.json()["data"]["emails"][0]["subject"] == "Hello"

    # Tenant B gets its own isolated Composio user_id and session
    st_b = client.get("/api/composio/status?tenant_id=tenant_b")
    assert st_b.status_code == 200
    assert st_b.json()["composio_user_id"] == "omnivoice_tenant_b"
    assert st_b.json()["session_id"] == "sess_omnivoice_tenant_b"


def test_composio_sync_into_unified_inbox(composio_env, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("COMPOSIO_API_KEY", "cmp_test_dummy_key")

    def fake_request(self, method: str, url: str, headers=None, json=None, params=None, **kwargs):
        req = httpx.Request(method, url)
        if url.endswith("/tool_router/session"):
            return httpx.Response(201, request=req, json={"session_id": "sess_inbox", "mcp": {}})
        if "/toolkits" in url:
            return httpx.Response(
                200,
                request=req,
                json={
                    "items": [
                        {"slug": "gmail", "name": "Gmail", "connection": {"is_active": True}},
                        {"slug": "slack", "name": "Slack", "connection": {"is_active": True}},
                    ]
                },
            )
        if "/connected_accounts" in url:
            return httpx.Response(200, request=req, json={"items": []})
        if url.endswith("/execute"):
            slug = (json or {}).get("tool_slug", "")
            if slug == "GMAIL_FETCH_EMAILS":
                return httpx.Response(
                    200,
                    request=req,
                    json={
                        "resultType": "completed",
                        "data": {
                            "messages": [
                                {
                                    "sender": "Alex Rivera <alex@example.com>",
                                    "subject": "Booking Question",
                                    "messageText": "Do you have slots tomorrow at 2pm?",
                                }
                            ]
                        },
                    },
                )
            if slug == "SLACK_LIST_ALL_CHANNELS":
                return httpx.Response(
                    200,
                    request=req,
                    json={"resultType": "completed", "data": {"channels": [{"id": "C123", "name": "leads"}]}},
                )
            if slug == "SLACK_FETCH_CONVERSATION_HISTORY":
                return httpx.Response(
                    200,
                    request=req,
                    json={
                        "resultType": "completed",
                        "data": {"messages": [{"user": "U999", "text": "New VIP lead from web form"}]},
                    },
                )
        return httpx.Response(404, request=req, json={"error": "unexpected"})

    monkeypatch.setattr(httpx.Client, "request", fake_request)

    sync_resp = client.post("/api/messaging/funnel/sync-composio?tenant_id=tenant_inbox")
    assert sync_resp.status_code == 200
    body = sync_resp.json()
    assert body["synced_count"] == 2
    assert "gmail" in body["connected_toolkits"]
    assert "slack" in body["connected_toolkits"]

    funnel_resp = client.get("/api/messaging/funnel?tenant_id=tenant_inbox")
    assert funnel_resp.status_code == 200
    f_body = funnel_resp.json()
    channels = {t["channel"] for t in f_body["threads"]}
    assert "Gmail" in channels
    assert "Slack" in channels

