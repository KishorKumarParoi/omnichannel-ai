"""
Tests for real-time AI account MCP connection, live verification handshake,
external JSON-RPC telemetry, SSE streaming, token revocation detection, and
multi-tenant B2B isolation.
"""

import json
import re
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

from backend.app import app
from backend.database import create_tenant, init_db
from core.shared_memory import clear_shared_memory_cache

client = TestClient(app)

FORBIDDEN_VENDORS_RE = re.compile(r"\b(telnyx|vapi|twilio|cartesia|deepgram)\b", re.IGNORECASE)


@pytest.fixture(autouse=True)
def isolated_realtime_mcp_db(tmp_path, monkeypatch):
    db_path = tmp_path / "test_realtime_mcp.db"
    excel_path = tmp_path / "test_realtime_mcp.xlsx"
    monkeypatch.setenv("SALON_DB_PATH", str(db_path))
    monkeypatch.setenv("SALON_EXCEL_PATH", str(excel_path))
    monkeypatch.setenv("TESTING", "true")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("NEON_DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)
    monkeypatch.delenv("OMNI_CLERK_ISSUER", raising=False)
    clear_shared_memory_cache()
    init_db()
    yield
    clear_shared_memory_cache()


def _seed_two_tenants():
    create_tenant(
        tenant_id="org_3NDgic1J1wgbalBcsUxzP3MMkgd",
        name="Kishor Kumar Salon & Spa",
        phone="+16175551100",
        address="100 Main St",
        services=[("Signature Cut", 45, 95)],
        stylists=["Aria"],
    )
    create_tenant(
        tenant_id="tenant_other_clinic",
        name="Other Dental Studio",
        phone="+16175552200",
        address="200 Market St",
        services=[("Whitening", 60, 180)],
        stylists=["Dr. Kim"],
    )


def test_connect_verify_live_and_sse_stream():
    _seed_two_tenants()
    tenant_id = "org_3NDgic1J1wgbalBcsUxzP3MMkgd"
    headers = {"X-Workspace-ID": tenant_id}

    # 1. Connect AI account -> auto-issues ov_live_ token and starts in awaiting_handshake
    conn_res = client.post(
        "/api/mcp/ai-connections",
        headers=headers,
        json={
            "tenant_id": tenant_id,
            "provider": "antigravity",
            "account_email": "kishor.ruet.cse@gmail.com",
            "memory_sync_enabled": True,
        },
    )
    assert conn_res.status_code == 201
    conn_json = conn_res.json()
    assert conn_json["plaintext_token"].startswith("ov_live_")
    assert conn_json["connection"]["status"] == "pending_verification"
    assert conn_json["connection"]["live_status"] == "awaiting_handshake"
    conn_id = conn_json["connection"]["id"]

    list_before = client.get(f"/api/mcp/ai-connections?tenant_id={tenant_id}", headers=headers)
    assert list_before.status_code == 200
    before_item = list_before.json()["connections"][0]
    assert before_item["id"] == conn_id
    assert before_item["status"] == "pending_verification"
    assert before_item["live_status"] == "awaiting_handshake"
    assert before_item["token_prefix"].startswith("ov_live_")

    # 2. Verify live handshake -> updates status to live_verified + writes & recalls shared memory
    verify_res = client.post(
        f"/api/mcp/ai-connections/{conn_id}/verify?tenant_id={tenant_id}",
        headers=headers,
    )
    assert verify_res.status_code == 200
    vjson = verify_res.json()
    assert vjson["verified"] is True
    assert vjson["live_status"] == "live_verified"
    assert vjson["protocol_version"] == "2024-11-05"
    assert vjson["latency_ms"] >= 1
    assert vjson["tools_count"] >= 8
    assert vjson["shared_memory_verified"] is True
    assert not FORBIDDEN_VENDORS_RE.search(json.dumps(vjson))

    # 3. GET reflects live_verified and recent_events
    list_after = client.get(f"/api/mcp/ai-connections?tenant_id={tenant_id}", headers=headers)
    assert list_after.status_code == 200
    after_data = list_after.json()
    after_item = after_data["connections"][0]
    assert after_item["status"] == "connected"
    assert after_item["live_status"] == "live_verified"
    assert after_item["last_latency_ms"] >= 1
    assert after_item["last_verified_at"]
    assert len(after_data["recent_events"]) >= 1
    assert not FORBIDDEN_VENDORS_RE.search(json.dumps(after_data))

    # 4. SSE stream emits initial snapshot event cleanly
    with client.stream(
        "GET",
        f"/api/mcp/ai-connections/stream?tenant_id={tenant_id}",
        headers=headers,
    ) as stream_res:
        assert stream_res.status_code == 200
        assert "text/event-stream" in stream_res.headers.get("content-type", "")
        chunk_lines = []
        for line in stream_res.iter_lines():
            chunk_lines.append(line)
            if line.startswith("data: "):
                break
        joined = "\n".join(chunk_lines)
        assert "event: snapshot" in joined
        data_line = next(l for l in chunk_lines if l.startswith("data: "))
        snap_payload = json.loads(data_line.removeprefix("data: "))
        assert snap_payload["tenant_id"] == tenant_id
        assert snap_payload["connections"][0]["live_status"] == "live_verified"


def test_external_mcp_jsonrpc_updates_live_status_and_events():
    _seed_two_tenants()
    tenant_id = "org_3NDgic1J1wgbalBcsUxzP3MMkgd"
    headers = {"X-Workspace-ID": tenant_id}

    conn_res = client.post(
        "/api/mcp/ai-connections",
        headers=headers,
        json={
            "tenant_id": tenant_id,
            "provider": "claude",
            "account_email": "kishor.ruet.cse@gmail.com",
            "memory_sync_enabled": True,
        },
    )
    assert conn_res.status_code == 201
    token = conn_res.json()["plaintext_token"]
    mcp_headers = {"Authorization": f"Bearer {token}"}

    # External initialize + tools/list + tools/call using issued ov_live_ Bearer token
    init_res = client.post(
        "/api/mcp",
        headers=mcp_headers,
        json={"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
    )
    assert init_res.status_code == 200
    assert init_res.json()["result"]["workspace"]["tenant_id"] == tenant_id

    list_tools_res = client.post(
        "/api/mcp",
        headers=mcp_headers,
        json={"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
    )
    assert list_tools_res.status_code == 200
    assert len(list_tools_res.json()["result"]["tools"]) >= 8

    write_res = client.post(
        "/api/mcp",
        headers=mcp_headers,
        json={
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "write_shared_memory",
                "arguments": {
                    "scope": "business_skill",
                    "entity_key": "vip_rule",
                    "content": "Always confirm VIP appointments by WhatsApp.",
                    "agent_name": "claude-external",
                },
            },
        },
    )
    assert write_res.status_code == 200
    assert write_res.json()["result"]["isError"] is False

    overview_res = client.post(
        "/api/mcp",
        headers=mcp_headers,
        json={
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {"name": "get_workspace_overview", "arguments": {}},
        },
    )
    assert overview_res.status_code == 200
    assert overview_res.json()["result"]["isError"] is False

    # Connection is now automatically live_verified because Bearer token updated last_used_at
    snap = client.get(f"/api/mcp/ai-connections?tenant_id={tenant_id}", headers=headers).json()
    assert snap["connections"][0]["live_status"] == "live_verified"
    assert snap["connections"][0]["last_used_at"]
    event_summaries = " | ".join(ev["summary"] for ev in snap["recent_events"])
    assert "get_workspace_overview" in event_summaries or "VIP appointments" in event_summaries


def test_cross_tenant_isolation_and_revoked_token_handling():
    _seed_two_tenants()
    tenant_a = "org_3NDgic1J1wgbalBcsUxzP3MMkgd"
    tenant_b = "tenant_other_clinic"

    conn_res = client.post(
        "/api/mcp/ai-connections",
        headers={"X-Workspace-ID": tenant_a},
        json={
            "tenant_id": tenant_a,
            "provider": "codex",
            "account_email": "kishor.ruet.cse@gmail.com",
        },
    )
    assert conn_res.status_code == 201
    conn_a = conn_res.json()["connection"]
    conn_id_a = conn_a["id"]
    token_id_a = conn_a["mcp_token_id"]

    # Tenant B cannot view Tenant A's connection or verify it
    list_b = client.get(
        f"/api/mcp/ai-connections?tenant_id={tenant_b}",
        headers={"X-Workspace-ID": tenant_b},
    ).json()
    assert list_b["connections"] == []
    assert list_b["recent_events"] == []

    verify_b = client.post(
        f"/api/mcp/ai-connections/{conn_id_a}/verify?tenant_id={tenant_b}",
        headers={"X-Workspace-ID": tenant_b},
    )
    assert verify_b.status_code == 404

    # Revoking Tenant A's token marks live_status as token_revoked and verify returns 409
    revoke_res = client.delete(
        f"/api/mcp/tokens/{token_id_a}?tenant_id={tenant_a}",
        headers={"X-Workspace-ID": tenant_a},
    )
    assert revoke_res.status_code == 200

    list_a_after_revoke = client.get(
        f"/api/mcp/ai-connections?tenant_id={tenant_a}",
        headers={"X-Workspace-ID": tenant_a},
    ).json()
    assert list_a_after_revoke["connections"][0]["live_status"] == "token_revoked"
    assert list_a_after_revoke["connections"][0]["token_revoked"] is True

    verify_revoked = client.post(
        f"/api/mcp/ai-connections/{conn_id_a}/verify?tenant_id={tenant_a}",
        headers={"X-Workspace-ID": tenant_a},
    )
    assert verify_revoked.status_code == 409


def test_api_key_and_hybrid_verify_respects_upstream_result(monkeypatch):
    _seed_two_tenants()
    tenant_id = "org_3NDgic1J1wgbalBcsUxzP3MMkgd"
    headers = {"X-Workspace-ID": tenant_id}

    # 1. Create api_key connection (auto_issue_token=False, deferred upstream verify)
    create_res = client.post(
        "/api/mcp/ai-connections",
        headers=headers,
        json={
            "tenant_id": tenant_id,
            "provider": "claude",
            "account_email": "apikey@example.com",
            "auth_mode": "api_key",
            "api_key": "sk-ant-invalid-test-key",
            "auto_issue_token": False,
            "verify_upstream": False,
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()["connection"]
    conn_id = created["id"]
    assert created["status"] == "pending_verification"
    assert created["live_status"] == "awaiting_handshake"

    snap_initial = client.get(f"/api/mcp/ai-connections?tenant_id={tenant_id}", headers=headers).json()
    assert snap_initial["connections"][0]["status"] == "pending_verification"
    assert snap_initial["connections"][0]["live_status"] == "awaiting_handshake"

    # 2. Failing upstream verification MUST NOT mark connected or live_verified
    monkeypatch.setattr(
        "backend.routers.mcp_server._verify_upstream_provider_api",
        lambda provider, api_key, base_url="": {
            "verified": False,
            "http_status": 401,
            "latency_ms": 15,
            "error": "invalid x-api-key",
        },
    )
    fail_verify = client.post(
        f"/api/mcp/ai-connections/{conn_id}/verify?tenant_id={tenant_id}",
        headers=headers,
    )
    assert fail_verify.status_code == 422
    fail_json = fail_verify.json()
    assert fail_json["verified"] is False
    assert fail_json["status"] == "verification_failed"
    assert fail_json["live_status"] == "awaiting_handshake"
    assert "invalid x-api-key" in fail_json["error"]
    assert "invalid x-api-key" in fail_json["detail"]

    snap_failed = client.get(f"/api/mcp/ai-connections?tenant_id={tenant_id}", headers=headers).json()
    assert snap_failed["connections"][0]["status"] == "verification_failed"
    assert snap_failed["connections"][0]["live_status"] == "awaiting_handshake"

    # 3. Succeeding upstream verification transitions api_key mode (even with no MCP token) to connected + live_verified
    monkeypatch.setattr(
        "backend.routers.mcp_server._verify_upstream_provider_api",
        lambda provider, api_key, base_url="": {
            "verified": True,
            "http_status": 200,
            "latency_ms": 22,
            "models": ["claude-sonnet-4-5"],
            "models_count": 1,
            "verified_at": "2026-12-13T04:20:00Z",
        },
    )
    ok_verify = client.post(
        f"/api/mcp/ai-connections/{conn_id}/verify?tenant_id={tenant_id}",
        headers=headers,
    )
    assert ok_verify.status_code == 200
    ok_json = ok_verify.json()
    assert ok_json["verified"] is True
    assert ok_json["live_status"] == "live_verified"

    snap_ok = client.get(f"/api/mcp/ai-connections?tenant_id={tenant_id}", headers=headers).json()
    assert snap_ok["connections"][0]["status"] == "connected"
    assert snap_ok["connections"][0]["live_status"] == "live_verified"

    # 4. Hybrid mode with failing upstream must not update last_used_at or become connected
    hybrid_res = client.post(
        "/api/mcp/ai-connections",
        headers=headers,
        json={
            "tenant_id": tenant_id,
            "provider": "codex",
            "account_email": "hybrid@example.com",
            "auth_mode": "hybrid",
            "api_key": "sk-openai-bad-key",
            "auto_issue_token": True,
            "verify_upstream": False,
        },
    )
    assert hybrid_res.status_code == 201
    hybrid_id = hybrid_res.json()["connection"]["id"]

    monkeypatch.setattr(
        "backend.routers.mcp_server._verify_upstream_provider_api",
        lambda provider, api_key, base_url="": {
            "verified": False,
            "http_status": 401,
            "latency_ms": 12,
            "error": "Incorrect API key provided",
        },
    )
    hybrid_fail = client.post(
        f"/api/mcp/ai-connections/{hybrid_id}/verify?tenant_id={tenant_id}",
        headers=headers,
    )
    assert hybrid_fail.status_code == 422
    assert hybrid_fail.json()["verified"] is False
    assert hybrid_fail.json()["live_status"] == "awaiting_handshake"

    snap_hybrid = client.get(f"/api/mcp/ai-connections?tenant_id={tenant_id}", headers=headers).json()
    hybrid_conn = next(c for c in snap_hybrid["connections"] if c["id"] == hybrid_id)
    assert hybrid_conn["status"] == "verification_failed"
    assert hybrid_conn["live_status"] == "awaiting_handshake"
    assert hybrid_conn["last_used_at"] == ""
