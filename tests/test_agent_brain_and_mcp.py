"""
Comprehensive tests for Agent Brain (#25), Sub-500ms Real-Time Shared Memory (#31),
AI Account Connections (#29), MCP Token SHA-256 Security (#21), and the Built-In
OmniVoice JSON-RPC 2.0 MCP Server (#33).
"""

import hashlib
import io
import json
import os
import re
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

from backend.app import app
from backend.database import (
    DBConnectionContext,
    book_new_appointment,
    create_tenant,
    init_db,
    save_customer_profile,
)
import backend.routers.knowledge as knowledge_router
from core.shared_memory import (
    clear_shared_memory_cache,
    recall_customer_context_fast,
    record_shared_interaction,
)

client = TestClient(app)

FORBIDDEN_VENDORS_RE = re.compile(r"\b(telnyx|vapi|twilio|cartesia|deepgram)\b", re.IGNORECASE)


@pytest.fixture(autouse=True)
def isolated_brain_mcp_db(tmp_path, monkeypatch):
    db_path = tmp_path / "test_agent_brain_mcp.db"
    excel_path = tmp_path / "test_agent_brain_mcp.xlsx"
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


def test_agent_brain_pdf_sync_memory_crud_and_training(monkeypatch):
    create_tenant(
        tenant_id="tenant_aurora",
        name="Aurora Wellness Clinic",
        phone="+16175551001",
        address="100 Beacon St",
        services=[("IV Hydration", 45, 190)],
        stylists=["Dr. Maya"],
    )
    create_tenant(
        tenant_id="tenant_other",
        name="Other Studio",
        phone="+16175551002",
        address="200 Boylston St",
        services=[("Cut", 30, 50)],
        stylists=["Alex"],
    )

    # 1. White-labelled PDF upload into Agent Brain
    fake_reader = SimpleNamespace(
        pages=[
            SimpleNamespace(
                extract_text=lambda: "Cancellation Policy: 24 hours notice required. VIP memberships include monthly IV Hydration."
            )
        ]
    )
    monkeypatch.setattr(knowledge_router, "PdfReader", lambda _stream: fake_reader)

    pdf_res = client.post(
        "/api/knowledge/upload-pdf",
        headers={"X-Workspace-ID": "tenant_aurora"},
        files={"file": ("clinic_handbook.pdf", io.BytesIO(b"%PDF-1.4\n%%EOF"), "application/pdf")},
    )
    assert pdf_res.status_code == 200
    pdf_data = pdf_res.json()
    assert pdf_data["status"] == "success"
    assert "Luxe Salon" not in pdf_data["message"]
    assert FORBIDDEN_VENDORS_RE.search(json.dumps(pdf_data)) is None

    # 2. Seed a booking & call log, then run sync-sources
    book_new_appointment(
        caller_name="Clara Oswald",
        caller_phone="+16175558888",
        service_name="IV Hydration",
        appointment_datetime="2026-12-12T11:00:00",
        stylist_name="Dr. Maya",
        tenant_id="tenant_aurora",
    )
    with DBConnectionContext() as db:
        db.execute(
            """
            INSERT INTO call_logs (call_id, tenant_id, caller_name, caller_phone, duration_seconds, summary, sentiment, call_outcome, created_at)
            VALUES ('call_aur_1', 'tenant_aurora', 'Clara Oswald', '+16175558888', 95, 'Asked about VIP IV Hydration membership', 'positive', 'booked', '2026-12-09T10:00:00Z')
            """
        )

    sync_res = client.post(
        "/api/knowledge/sync-sources",
        headers={"X-Workspace-ID": "tenant_aurora"},
        json={},
    )
    assert sync_res.status_code == 200
    sync_body = sync_res.json()
    assert sync_body["tenant_id"] == "tenant_aurora"
    assert set(sync_body["breakdown"].keys()) == {"call_logs", "marketing", "social_messages"}
    assert sync_body["breakdown"]["call_logs"] >= 2

    sources_res = client.get("/api/knowledge/sources", headers={"X-Workspace-ID": "tenant_aurora"})
    assert sources_res.status_code == 200
    assert sources_res.json()["count"] >= 4  # 1 pdf + 3 synced sources

    # Other tenant sees zero sources from tenant_aurora
    other_sources = client.get("/api/knowledge/sources", headers={"X-Workspace-ID": "tenant_other"})
    assert other_sources.status_code == 200
    assert other_sources.json()["count"] == 0

    # 3. Persistent Memory & Skills CRUD + cross-tenant delete protection
    mem_create = client.post(
        "/api/knowledge/memory",
        headers={"X-Workspace-ID": "tenant_aurora"},
        json={
            "title": "First-Visit Greeting Skill",
            "content": "Always offer complimentary electrolyte water on arrival.",
            "scope": "skill",
        },
    )
    assert mem_create.status_code == 200
    mem_id = mem_create.json()["memory"]["id"]

    mem_list = client.get(
        "/api/knowledge/memory",
        headers={"X-Workspace-ID": "tenant_aurora"},
        params={"query": "electrolyte"},
    )
    assert mem_list.status_code == 200
    assert any("electrolyte" in m["content"] for m in mem_list.json()["memories"])

    # Tenant B cannot delete Tenant A's memory
    cross_del = client.delete(
        f"/api/knowledge/memory/{mem_id}",
        headers={"X-Workspace-ID": "tenant_other"},
    )
    assert cross_del.status_code == 404

    # 4. Connect Claude account and train agents across Voice + AI accounts
    conn_res = client.post(
        "/api/mcp/ai-connections",
        headers={"X-Workspace-ID": "tenant_aurora"},
        json={"provider": "claude", "account_email": "owner@auroraclinic.com"},
    )
    assert conn_res.status_code == 201

    train_res = client.post(
        "/api/knowledge/train-agents",
        headers={"X-Workspace-ID": "tenant_aurora"},
        json={"custom_instructions": "Prioritize warm clinical clarity on all calls."},
    )
    assert train_res.status_code == 200
    train_data = train_res.json()
    assert train_data["sources_indexed"] >= 4
    assert train_data["memories_synced"] >= 2
    assert train_data["connected_ai_agents_synced"][0]["provider"] == "claude"

    own_del = client.delete(
        f"/api/knowledge/memory/{mem_id}",
        headers={"X-Workspace-ID": "tenant_aurora"},
    )
    assert own_del.status_code == 200


def test_sub_500ms_shared_memory_and_fast_customer_recall():
    create_tenant(
        tenant_id="tenant_fast",
        name="Fast Recall Studio",
        phone="+16175553000",
        address="500 Newbury St",
        services=[("Signature Facial", 60, 140)],
        stylists=["Elena"],
    )
    save_customer_profile(
        email="nora@example.com",
        phone="+16175557711",
        full_name="Nora Allen",
        tenant_id="tenant_fast",
    )
    book_new_appointment(
        caller_name="Nora Allen",
        caller_phone="+16175557711",
        service_name="Signature Facial",
        appointment_datetime="2026-12-15T14:00:00",
        stylist_name="Elena",
        tenant_id="tenant_fast",
        caller_email="nora@example.com",
    )
    record_shared_interaction(
        tenant_id="tenant_fast",
        content="Prefers fragrance-free skincare products.",
        customer_name="Nora Allen",
        customer_phone="+16175557711",
        customer_email="nora@example.com",
    )

    t0 = time.perf_counter()
    first = recall_customer_context_fast(tenant_id="tenant_fast", phone="+16175557711")
    miss_ms = (time.perf_counter() - t0) * 1000.0
    assert miss_ms < 500.0
    assert first["cache_hit"] is False
    assert first["known_customer"] is True
    assert first["verified_name"] == "Nora Allen"
    assert first["past_bookings"][0]["service_name"] == "Signature Facial"
    assert "fragrance-free" in first["context_summary"]

    t1 = time.perf_counter()
    second = recall_customer_context_fast(tenant_id="tenant_fast", phone="+16175557711")
    hit_ms = (time.perf_counter() - t1) * 1000.0
    assert hit_ms < 50.0
    assert second["cache_hit"] is True

    # Real-time write immediately invalidates TTL cache so next recall sees new note
    record_shared_interaction(
        tenant_id="tenant_fast",
        content="Requested morning reminder text before visit.",
        customer_phone="+16175557711",
    )
    third = recall_customer_context_fast(tenant_id="tenant_fast", phone="+16175557711")
    assert third["cache_hit"] is False
    assert "morning reminder" in third["context_summary"]


def test_mcp_tokens_sha256_jsonrpc_tools_tenant_isolation_and_whitelabel():
    create_tenant(
        tenant_id="tenant_alpha",
        name="Alpha MedSpa",
        phone="+16175554001",
        address="1 Alpha Way",
        services=[("Laser Facial", 45, 250)],
        stylists=["Dr. Lin"],
    )
    create_tenant(
        tenant_id="tenant_beta",
        name="Beta Dental",
        phone="+16175554002",
        address="2 Beta Blvd",
        services=[("Teeth Whitening", 60, 300)],
        stylists=["Dr. Cole"],
    )
    book_new_appointment(
        caller_name="Beta Secret Patient",
        caller_phone="+16175559090",
        service_name="Teeth Whitening",
        appointment_datetime="2026-12-09T13:00:00",
        stylist_name="Dr. Cole",
        tenant_id="tenant_beta",
    )

    # 1. Create token -> verify ov_live_ prefix & SHA-256 storage only
    tok_res = client.post(
        "/api/mcp/tokens",
        headers={"X-Workspace-ID": "tenant_alpha"},
        json={"label": "Claude Desktop Alpha", "scopes": ["*"]},
    )
    assert tok_res.status_code == 201
    tok_body = tok_res.json()
    plaintext = tok_body["plaintext_token"]
    token_id = tok_body["token"]["id"]
    assert plaintext.startswith("ov_live_")
    assert "claude" in tok_body["mcp_config"]

    expected_hash = hashlib.sha256(plaintext.encode("utf-8")).hexdigest()
    with DBConnectionContext() as db:
        db.execute("SELECT token_prefix, token_hash FROM tenant_mcp_tokens WHERE id = ?", (token_id,))
        db_row = db.fetchone()
    assert db_row["token_hash"] == expected_hash
    assert db_row["token_prefix"] == plaintext[:15]
    assert plaintext not in json.dumps(db_row)

    # GET /api/mcp/tokens never leaks plaintext or hash
    list_res = client.get("/api/mcp/tokens", headers={"X-Workspace-ID": "tenant_alpha"})
    assert list_res.status_code == 200
    assert plaintext not in json.dumps(list_res.json())
    assert expected_hash not in json.dumps(list_res.json())

    # 2. Unauthenticated MCP JSON-RPC call rejected with 401
    unauth = client.post("/api/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    assert unauth.status_code == 401

    auth_headers = {"Authorization": f"Bearer {plaintext}"}

    # 3. initialize, tools/list, resources/list, resources/read
    init_rpc = client.post(
        "/api/mcp",
        headers=auth_headers,
        json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
    )
    assert init_rpc.status_code == 200
    assert init_rpc.json()["result"]["workspace"]["tenant_id"] == "tenant_alpha"

    tools_rpc = client.post(
        "/api/mcp",
        headers=auth_headers,
        json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
    )
    assert tools_rpc.status_code == 200
    tools_payload_str = json.dumps(tools_rpc.json())
    assert FORBIDDEN_VENDORS_RE.search(tools_payload_str) is None
    tool_names = {t["name"] for t in tools_rpc.json()["result"]["tools"]}
    expected_tools = {
        "get_workspace_overview",
        "query_agent_brain",
        "write_shared_memory",
        "search_crm_customers",
        "write_crm_customer_insight",
        "list_call_logs",
        "get_bookings_and_sales",
        "get_enterprise_financials",
        "send_customer_message",
        "manage_website_config",
    }
    assert expected_tools.issubset(tool_names)

    # 4. Execute tools and verify strict tenant isolation (attempted tenant_beta override ignored!)
    def _call_tool(name: str, arguments: dict) -> dict:
        r = client.post(
            "/api/mcp",
            headers=auth_headers,
            json={
                "jsonrpc": "2.0",
                "id": f"call_{name}",
                "method": "tools/call",
                "params": {"name": name, "arguments": arguments},
            },
        )
        assert r.status_code == 200
        body = r.json()
        assert body["result"]["isError"] is False
        assert FORBIDDEN_VENDORS_RE.search(json.dumps(body)) is None
        return body["result"]["structuredContent"]

    overview = _call_tool("get_workspace_overview", {"tenant_id": "tenant_beta"})
    assert overview["tenant_id"] == "tenant_alpha"
    assert overview["business_name"] == "Alpha MedSpa"

    sales = _call_tool("get_bookings_and_sales", {"period": "all", "tenant_id": "tenant_beta"})
    assert sales["tenant_id"] == "tenant_alpha"
    assert sales["total_bookings_count"] == 0  # Zero leakage of Beta Secret Patient!

    _call_tool(
        "write_shared_memory",
        {"content": "Alpha offers 10% loyalty discount on Laser Facial packages.", "scope": "skill"},
    )
    brain_q = _call_tool("query_agent_brain", {"query": "Laser Facial loyalty"})
    assert any("10% loyalty discount" in m["content"] for m in brain_q["memories"])

    crm_write = _call_tool(
        "write_crm_customer_insight",
        {
            "customer_name": "Liam Harper",
            "phone": "+16175556161",
            "email": "liam@alpha.example",
            "insight": "High LTV candidate interested in quarterly Laser Facial plan.",
            "tags": ["Potential", "Future Opportunity"],
        },
    )
    assert crm_write["tenant_id"] == "tenant_alpha"
    assert "Potential" in crm_write["tags"]

    crm_search = _call_tool("search_crm_customers", {"tag": "Potential"})
    assert crm_search["count"] == 1
    assert crm_search["customers"][0]["name"] == "Liam Harper"

    calls = _call_tool("list_call_logs", {"limit": 5})
    assert calls["tenant_id"] == "tenant_alpha"

    fin = _call_tool("get_enterprise_financials", {})
    assert fin["tenant_id"] == "tenant_alpha"
    assert "net_profit_cents" in fin

    msg_out = _call_tool(
        "send_customer_message",
        {"to_phone": "+16175556161", "message": "Hi Liam, your consultation slot is confirmed!"},
    )
    assert msg_out["from_number"] == "+16175554001"
    assert msg_out["to_phone"] == "+16175556161"

    site_cfg = _call_tool(
        "manage_website_config",
        {"action": "publish", "business_name": "Alpha MedSpa", "slug": "alpha-medspa"},
    )
    assert site_cfg["website"]["subdomain_url"] == "https://alpha-medspa.omnivoice.chat"

    res_list = client.post(
        "/api/mcp",
        headers=auth_headers,
        json={"jsonrpc": "2.0", "id": 9, "method": "resources/list"},
    )
    assert res_list.status_code == 200
    assert len(res_list.json()["result"]["resources"]) >= 4

    res_read = client.post(
        "/api/mcp",
        headers=auth_headers,
        json={
            "jsonrpc": "2.0",
            "id": 10,
            "method": "resources/read",
            "params": {"uri": "omnivoice://workspace/website"},
        },
    )
    assert res_read.status_code == 200
    assert "alpha-medspa.omnivoice.chat" in res_read.json()["result"]["contents"][0]["text"]

    # 5. Revoke token -> immediate 401 on subsequent MCP calls
    rev_res = client.delete(
        f"/api/mcp/tokens/{token_id}",
        headers={"X-Workspace-ID": "tenant_alpha"},
    )
    assert rev_res.status_code == 200

    after_revoke = client.post(
        "/api/mcp",
        headers=auth_headers,
        json={"jsonrpc": "2.0", "id": 11, "method": "tools/list"},
    )
    assert after_revoke.status_code == 401
