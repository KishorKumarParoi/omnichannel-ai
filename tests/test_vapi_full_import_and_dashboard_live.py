"""Tests for Codex/Claude Founder provider keys, live connectivity probing,
full Vapi account import (assistants, numbers, paginated calls, appointments),
and realtime dashboard logs + appointment time & teammate/agent assignment.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.database import DBConnectionContext, init_db
from backend.founder_access import PLATFORM_FOUNDER_EMAIL
from backend.platform_ops import init_platform_ops_tables
from backend.routers import auth as auth_router
from backend.routers import founder_support
from backend.tenant_provider_keys import (
    resolve_tenant_claude_credentials,
    resolve_tenant_codex_credentials,
    resolve_tenant_vapi_credentials,
)
from backend.workspace_suite import init_workspace_suite_tables

client = TestClient(app)


@pytest.fixture
def isolated_vapi_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    db_file = tmp_path / "vapi_full_import.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    for var in (
        "DATABASE_URL",
        "NEON_POSTGRES_CONNECTION_URL",
        "NEON_DATABASE_URL",
        "POSTGRES_URL",
        "POSTGRESQL_URL",
        "OMNI_CLERK_ISSUER",
        "CLERK_SECRET_KEY",
        "OMNI_VAPI_REPORT_TENANTS",
        "OMNI_VAPI_REPORT_SINGLE_TENANT",
        "OMNI_VAPI_REPORT_ALLOW_UNMAPPED",
        "VAPI_API_KEY",
        "VAPI_PRIVATE_API_KEY",
    ):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("OFFLINE_AI_ONLY", "1")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-platform-codex-9999")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-platform-claude-9999")
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaPlatformGemini9999")
    monkeypatch.setenv("TELNYX_API_KEY", "KEY0_PLATFORM_TELNYX_9999")

    auth_router.ACTIVE_SESSIONS.clear()
    founder_support._TABLES_READY = False
    founder_support._TABLES_READY_KEY = None
    init_db(force=True)
    init_platform_ops_tables()
    init_workspace_suite_tables()
    yield db_file
    auth_router.ACTIVE_SESSIONS.clear()
    founder_support._TABLES_READY = False
    founder_support._TABLES_READY_KEY = None


def _login_user(clerk_id: str, email: str, org_id: str, org_name: str, org_role: str = "org:admin") -> dict[str, Any]:
    res = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": clerk_id,
            "email": email,
            "first_name": email.split("@")[0].title(),
            "last_name": "Tester",
            "org_id": org_id,
            "org_name": org_name,
            "org_slug": org_id,
            "org_role": org_role,
        },
    )
    assert res.status_code == 200, res.text
    return res.json()


def test_codex_and_claude_provider_keys_and_live_connection_test(isolated_vapi_env, monkeypatch: pytest.MonkeyPatch):
    cust = _login_user("user_cust_1", "owner.one@example.com", "org_cust_one", "Studio One")
    tid = cust["user"]["org_id"]
    founder = _login_user("user_founder", PLATFORM_FOUNDER_EMAIL, "org_founder_hq", "OmniVoice HQ")
    founder_headers = {
        "Authorization": f"Bearer {founder['token']}",
        "X-Workspace-ID": tid,
        "X-Actor-Email": PLATFORM_FOUNDER_EMAIL,
    }

    # Save custom Codex, Claude, Vapi, Telnyx & Antigravity keys for org_cust_one
    codex_secret = "sk-proj-customer-codex-secret-1234"
    claude_secret = "sk-ant-customer-claude-secret-5678"
    vapi_secret = "vapi_priv_customer_one_4321"
    put_res = client.put(
        f"/api/workspace/founder/provider-keys/{tid}",
        headers=founder_headers,
        json={
            "vapi_api_key": vapi_secret,
            "codex_api_key": codex_secret,
            "codex_model": "gpt-4.1",
            "claude_api_key": claude_secret,
            "claude_model": "claude-3-7-sonnet-20250219",
            "antigravity_api_key": "AIzaCustomerAgKey9876",
            "antigravity_model": "gemini-4-neon",
        },
    )
    assert put_res.status_code == 200, put_res.text
    cfg = put_res.json()["config"]
    assert cfg["codex_configured"] is True
    assert cfg["claude_configured"] is True
    assert cfg["vapi_configured"] is True
    assert cfg["codex_model"] == "gpt-4.1"
    assert cfg["claude_model"] == "claude-3-7-sonnet-20250219"
    # Plaintext secrets must NEVER leak in responses
    raw_text = put_res.text
    assert codex_secret not in raw_text
    assert claude_secret not in raw_text
    assert vapi_secret not in raw_text

    # Runtime resolvers return customer's keys for org_cust_one and platform defaults for org_other
    resolved_codex = resolve_tenant_codex_credentials(tid)
    assert resolved_codex["source"] == "tenant_custom"
    assert resolved_codex["api_key"] == codex_secret
    assert resolved_codex["model"] == "gpt-4.1"

    resolved_claude = resolve_tenant_claude_credentials(tid)
    assert resolved_claude["source"] == "tenant_custom"
    assert resolved_claude["api_key"] == claude_secret
    assert resolved_claude["model"] == "claude-3-7-sonnet-20250219"

    other_codex = resolve_tenant_codex_credentials("org_other_unconfigured")
    assert other_codex["source"] == "platform_default"
    assert other_codex["api_key"] == "sk-platform-codex-9999"

    # Mock httpx.AsyncClient for the live connection test endpoint
    probed: list[tuple[str, dict[str, str]]] = []

    class _MockResp:
        def __init__(self, status_code: int, text: str = "{}"):
            self.status_code = status_code
            self.text = text

    class _MockAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def get(self, url: str, params=None, headers=None):
            probed.append((url, dict(headers or {})))
            if "api.openai.com" in url:
                assert headers["Authorization"] == f"Bearer {codex_secret}"
                return _MockResp(200)
            if "api.anthropic.com" in url:
                assert headers["x-api-key"] == claude_secret
                return _MockResp(200)
            if "api.vapi.ai" in url:
                assert headers["Authorization"] == f"Bearer {vapi_secret}"
                return _MockResp(200)
            if "api.telnyx.com" in url:
                return _MockResp(401, f"bad token {vapi_secret}")
            return _MockResp(200)

    monkeypatch.setattr(httpx, "AsyncClient", _MockAsyncClient)

    test_res = client.post(
        f"/api/workspace/founder/provider-keys/{tid}/test",
        headers=founder_headers,
        json={"provider": "all"},
    )
    assert test_res.status_code == 200, test_res.text
    results = test_res.json()["results"]
    assert results["vapi"]["ok"] is True
    assert results["codex"]["ok"] is True
    assert results["claude"]["ok"] is True
    assert results["antigravity"]["ok"] is True
    assert results["telnyx"]["ok"] is False
    assert vapi_secret not in test_res.text
    assert len(probed) == 5


def test_full_vapi_account_import_paginates_all_calls_and_shows_realtime_dashboard_assignments(
    isolated_vapi_env,
    monkeypatch: pytest.MonkeyPatch,
):
    cust_a = _login_user("user_a", "salon.a@example.com", "org_salon_a", "Luxe Hair A")
    tid_a = cust_a["user"]["org_id"]
    cust_a_headers = {"Authorization": f"Bearer {cust_a['token']}", "X-Workspace-ID": tid_a}

    cust_b = _login_user("user_b", "dental.b@example.com", "org_dental_b", "Smile Clinic B")
    tid_b = cust_b["user"]["org_id"]
    cust_b_headers = {"Authorization": f"Bearer {cust_b['token']}", "X-Workspace-ID": tid_b}

    founder = _login_user("user_founder", PLATFORM_FOUNDER_EMAIL, "org_founder_hq", "OmniVoice HQ")
    founder_headers = {
        "Authorization": f"Bearer {founder['token']}",
        "X-Workspace-ID": tid_a,
        "X-Actor-Email": PLATFORM_FOUNDER_EMAIL,
    }

    # Add a CRM customer with an assigned human teammate in org_salon_a
    crm_res = client.post(
        f"/api/workspace/crm/customers?tenant_id={tid_a}",
        headers=cust_a_headers,
        json={
            "name": "Maya Patel",
            "phone": "+15552223344",
            "email": "maya@example.com",
            "assignedMemberId": "tm-aria",
            "assignedMemberName": "Aria Vance",
        },
    )
    assert crm_res.status_code == 200, crm_res.text

    # Founder sets custom Vapi keys for Tenant A & Tenant B
    vapi_key_a = "vapi_custom_account_key_salon_a"
    vapi_key_b = "vapi_custom_account_key_dental_b"
    assert (
        client.put(
            f"/api/workspace/founder/provider-keys/{tid_a}",
            headers=founder_headers,
            json={"vapi_api_key": vapi_key_a},
        ).status_code
        == 200
    )
    assert (
        client.put(
            f"/api/workspace/founder/provider-keys/{tid_b}",
            headers=founder_headers,
            json={"vapi_api_key": vapi_key_b},
        ).status_code
        == 200
    )
    assert resolve_tenant_vapi_credentials(tid_a)["source"] == "tenant_custom"

    # Build 102 calls across 2 Vapi pages (100 + 2) for Tenant A to prove full paginated import
    page1_calls = [
        {
            "id": f"vapi-a-call-{i:03d}",
            "assistantId": "asst-a-concierge",
            "phoneNumberId": "vnum-a-1",
            "status": "ended",
            "endedReason": "customer-ended-call",
            "createdAt": f"2026-12-13T12:{i // 60:02d}:{i % 60:02d}Z",
            "startedAt": f"2026-12-13T12:{i // 60:02d}:{i % 60:02d}Z",
            "endedAt": f"2026-12-13T12:{i // 60:02d}:59Z",
            "durationSeconds": 95,
            "customer": {"name": f"Guest {i}", "number": f"+1555000{i:04d}"},
            "analysis": {"summary": f"Handled call {i}", "structuredData": {"call_outcome": "Info Provided"}},
        }
        for i in range(100, 0, -1)
    ]
    page2_calls = [
        {
            "id": "vapi-a-call-booked-maya",
            "assistantId": "asst-a-concierge",
            "phoneNumberId": "vnum-a-1",
            "status": "ended",
            "endedReason": "customer-ended-call",
            "createdAt": "2026-12-12T15:30:00Z",
            "startedAt": "2026-12-12T15:30:00Z",
            "endedAt": "2026-12-12T15:33:00Z",
            "durationSeconds": 180,
            "recordingUrl": "https://cdn.example.com/rec/maya.mp3",
            "customer": {"name": "Maya Patel", "number": "+15552223344"},
            "analysis": {
                "summary": "Booked balayage for Maya Patel tomorrow at 2:00 PM.",
                "structuredData": {
                    "call_outcome": "Appointment Booked",
                    "sentiment": "Positive",
                    "service_name": "Balayage & Gloss",
                    "appointment_time": "2026-12-14 14:00",
                    "end_time": "2026-12-14 15:30",
                },
            },
        },
        {
            "id": "shared-vapi-call-id-001",
            "assistantId": "asst-a-concierge",
            "phoneNumberId": "vnum-a-1",
            "status": "ended",
            "createdAt": "2026-12-11T09:15:00Z",
            "startedAt": "2026-12-11T09:15:00Z",
            "durationSeconds": 120,
            "customer": {"name": "Liam Carter", "number": "+15558889900"},
            "artifact": {
                "messages": [
                    {
                        "toolCalls": [
                            {
                                "function": {
                                    "name": "book_appointment",
                                    "arguments": json.dumps(
                                        {
                                            "customer_name": "Liam Carter",
                                            "start_time": "2026-12-15 10:30",
                                            "service_name": "Executive Haircut",
                                            "assigned_teammate": "Devon Brooks",
                                        }
                                    ),
                                }
                            }
                        ]
                    }
                ]
            },
        },
    ]

    class _FakeResp:
        def __init__(self, payload: Any, status_code: int = 200):
            self._payload = payload
            self.status_code = status_code
            self.text = ""

        def json(self):
            return self._payload

    class _FakeVapiClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def get(self, url: str, params=None, headers=None):
            auth = (headers or {}).get("Authorization", "")
            params = params or {}
            if auth == f"Bearer {vapi_key_a}":
                if url == "https://api.vapi.ai/assistant":
                    return _FakeResp([{"id": "asst-a-concierge", "name": "Luxe Concierge AI", "firstMessage": "Welcome to Luxe Hair!"}])
                if url == "https://api.vapi.ai/phone-number":
                    return _FakeResp([{"id": "vnum-a-1", "number": "+16175550101", "assistantId": "asst-a-concierge"}])
                if url == "https://api.vapi.ai/call":
                    if params.get("createdAtLt"):
                        return _FakeResp(page2_calls)
                    return _FakeResp(page1_calls)
            elif auth == f"Bearer {vapi_key_b}":
                if url == "https://api.vapi.ai/assistant":
                    return _FakeResp([{"id": "asst-b-dental", "name": "Smile Intake AI"}])
                if url == "https://api.vapi.ai/phone-number":
                    return _FakeResp([{"id": "vnum-b-1", "number": "+14155550909", "assistantId": "asst-b-dental"}])
                if url == "https://api.vapi.ai/call":
                    return _FakeResp(
                        [
                            {
                                "id": "shared-vapi-call-id-001",
                                "assistantId": "asst-b-dental",
                                "status": "ended",
                                "createdAt": "2026-12-12T11:00:00Z",
                                "startedAt": "2026-12-12T11:00:00Z",
                                "durationSeconds": 65,
                                "customer": {"name": "Tenant B Patient", "number": "+14151112222"},
                                "analysis": {
                                    "summary": "Teeth cleaning inquiry",
                                    "structuredData": {
                                        "call_outcome": "Appointment Booked",
                                        "appointment_time": "2026-12-16 09:00",
                                        "assigned_teammate": "Dr. Lee",
                                    },
                                },
                            }
                        ]
                    )
            return _FakeResp([], 401)

    monkeypatch.setattr(httpx, "AsyncClient", _FakeVapiClient)

    # 1. Founder triggers full Vapi import for Tenant A
    sync_a = client.post(
        f"/api/workspace/founder/provider-keys/{tid_a}/sync-vapi?max_calls=250",
        headers=founder_headers,
    )
    assert sync_a.status_code == 200, sync_a.text
    sync_a_data = sync_a.json()
    assert sync_a_data["status"] == "success"
    assert sync_a_data["credential_source"] == "tenant_custom"
    assert sync_a_data["imported_assistants"] == 1
    assert sync_a_data["imported_phone_numbers"] == 1
    assert sync_a_data["imported_calls"] == 102
    assert sync_a_data["imported_appointments"] == 2

    # 2. Tenant B imports its own Vapi account via customer endpoint (including colliding call ID)
    sync_b = client.post(
        f"/api/voice/vapi-import?tenant_id={tid_b}&max_calls=100",
        headers=cust_b_headers,
    )
    assert sync_b.status_code == 200, sync_b.text
    assert sync_b.json()["imported_calls"] == 1
    assert sync_b.json()["imported_appointments"] == 1

    # 3. Tenant A fetches realtime dashboard feed -> sees all 102 calls, booking times, agent & teammate
    live_a = client.get(
        f"/api/voice/dashboard-live?tenant_id={tid_a}&limit=200",
        headers=cust_a_headers,
    )
    assert live_a.status_code == 200, live_a.text
    live_a_json = live_a.json()
    assert live_a_json["vapi_connected"] is True
    assert live_a_json["credential_source"] == "tenant_custom"
    assert live_a_json["total_calls"] == 102
    assert live_a_json["total_appointments"] == 2
    assert any(ag["name"] == "Luxe Concierge AI" for ag in live_a_json["agents"])
    assert any(pn["phone_number"] == "+16175550101" for pn in live_a_json["phone_numbers"])

    appts_by_caller = {a["caller_name"]: a for a in live_a_json["appointments"]}
    assert appts_by_caller["Maya Patel"]["booking_time"] == "2026-12-14 14:00"
    assert appts_by_caller["Maya Patel"]["assigned_agent"] == "Luxe Concierge AI"
    assert appts_by_caller["Maya Patel"]["assigned_teammate"] == "Aria Vance"
    assert appts_by_caller["Liam Carter"]["booking_time"] == "2026-12-15 10:30"
    assert appts_by_caller["Liam Carter"]["assigned_agent"] == "Luxe Concierge AI"
    assert appts_by_caller["Liam Carter"]["assigned_teammate"] == "Devon Brooks"
    assert "Tenant B Patient" not in appts_by_caller

    # 4. Also verify Tenant B stays isolated even on shared Vapi call ID
    live_b = client.get(
        f"/api/voice/dashboard-live?tenant_id={tid_b}&limit=50",
        headers=cust_b_headers,
    )
    assert live_b.status_code == 200, live_b.text
    live_b_json = live_b.json()
    assert live_b_json["total_calls"] == 1
    assert live_b_json["call_logs"][0]["call_id"] == "shared-vapi-call-id-001"
    assert live_b_json["call_logs"][0]["caller_name"] == "Tenant B Patient"
    assert live_b_json["call_logs"][0]["agent_name"] == "Smile Intake AI"
    assert live_b_json["call_logs"][0]["assigned_teammate"] == "Dr. Lee"
    assert live_b_json["appointments"][0]["booking_time"] == "2026-12-16 09:00"
