"""Tests for workspace-scoped Vapi call logs, cost report analysis, and audit reports."""

import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.app import app  # noqa: E402
from backend.database import init_db, save_call_log  # noqa: E402
from backend.platform_ops import init_platform_ops_tables, invite_staff_member  # noqa: E402
from backend.routers import vapi_reports  # noqa: E402

client = TestClient(app)


def test_vapi_call_logs_local_store_fallback_and_cost_report(tmp_path, monkeypatch):
    db_file = tmp_path / "vapi_reports_test.db"
    monkeypatch.setenv("DATABASE_PATH", str(db_file))
    monkeypatch.delenv("VAPI_API_KEY", raising=False)
    monkeypatch.delenv("VAPI_PRIVATE_API_KEY", raising=False)
    monkeypatch.delenv("OMNI_VAPI_REPORT_STORAGE_KEY", raising=False)

    init_db()
    save_call_log(
        {
            "call_id": "local-call-1",
            "tenant_id": "ws-alpha",
            "caller_name": "Maya Lin",
            "caller_phone": "+15550101111",
            "call_outcome": "Appointment Booked",
            "sentiment": "Positive",
            "summary": "Booked balayage for Friday 2pm.",
            "transcript": "Caller: Can I book balayage?\nAI Agent: Booked for Friday 2pm.",
            "duration_seconds": 120,
            "structured_data": {
                "cost": 0.32,
                "costBreakdown": {"vapi": 0.10, "llm": 0.09, "stt": 0.04, "tts": 0.06, "transport": 0.03},
            },
        }
    )
    save_call_log(
        {
            "call_id": "local-call-other",
            "tenant_id": "ws-beta",
            "caller_name": "Other Tenant",
            "caller_phone": "+15550109999",
            "call_outcome": "Info Provided",
            "sentiment": "Neutral",
            "duration_seconds": 60,
            "structured_data": {},
        }
    )

    logs_res = client.get("/api/vapi/call-logs?tenant_id=ws-alpha&limit=20")
    assert logs_res.status_code == 200
    body = logs_res.json()
    assert body["source"] == "local_store"
    assert body["vapi_configured"] is False
    assert body["total"] == 1
    assert body["call_logs"][0]["call_id"] == "local-call-1"
    assert body["call_logs"][0]["cost_breakdown"]["total_usd"] == 0.32

    cost_res = client.get("/api/vapi/cost-report?tenant_id=ws-alpha&period_days=30")
    assert cost_res.status_code == 200
    cost_body = cost_res.json()
    assert cost_body["totals"]["total_calls"] == 1
    assert cost_body["totals"]["total_cost_usd"] == 0.32
    assert len(cost_body["by_provider"]) == 5
    assert cost_body["per_call_costs"][0]["caller_name"] == "Maya Lin"


def test_vapi_call_logs_mocked_live_api_respects_tenant_mapping(tmp_path, monkeypatch):
    db_file = tmp_path / "vapi_live_mock.db"
    monkeypatch.setenv("DATABASE_PATH", str(db_file))
    monkeypatch.delenv("VAPI_PRIVATE_API_KEY", raising=False)
    monkeypatch.setenv("VAPI_API_KEY", "test-vapi-key-never-live")
    monkeypatch.setenv("OMNI_VAPI_REPORT_TENANTS", json.dumps({"pn-alpha": "ws-live-alpha", "pn-beta": "ws-live-beta"}))
    init_db()

    class _FakeResp:
        status_code = 200

        def json(self):
            return [
                {
                    "id": "vapi-call-alpha",
                    "phoneNumberId": "pn-alpha",
                    "status": "ended",
                    "endedReason": "customer-ended-call",
                    "startedAt": "2026-12-08T10:00:00Z",
                    "endedAt": "2026-12-08T10:03:00Z",
                    "cost": 0.45,
                    "costBreakdown": {"vapi": 0.15, "llm": 0.12, "stt": 0.05, "tts": 0.08, "transport": 0.05},
                    "customer": {"name": "Elena Vance", "number": "+15550102222"},
                    "analysis": {
                        "summary": "Rescheduled facial.",
                        "structuredData": {"call_outcome": "Rescheduled", "sentiment": "Positive"},
                    },
                },
                {
                    "id": "vapi-call-beta",
                    "phoneNumberId": "pn-beta",
                    "status": "ended",
                    "durationSeconds": 45,
                    "cost": 0.10,
                    "customer": {"name": "Beta Caller", "number": "+15550103333"},
                },
            ]

    class _FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def get(self, url, params=None, headers=None):
            assert url == "https://api.vapi.ai/call"
            assert headers["Authorization"] == "Bearer test-vapi-key-never-live"
            return _FakeResp()

    monkeypatch.setattr(vapi_reports.httpx, "AsyncClient", _FakeAsyncClient)

    res = client.get("/api/vapi/call-logs?tenant_id=ws-live-alpha")
    assert res.status_code == 200
    data = res.json()
    assert data["source"] == "vapi_api"
    assert data["vapi_configured"] is True
    assert data["total"] == 1
    assert data["call_logs"][0]["call_id"] == "vapi-call-alpha"
    assert data["call_logs"][0]["duration_seconds"] == 180
    assert data["call_logs"][0]["cost_breakdown"]["total_usd"] == 0.45


def test_vapi_audit_report_aggregates_workspace_categories(tmp_path, monkeypatch):
    db_file = tmp_path / "vapi_audit_test.db"
    monkeypatch.setenv("DATABASE_PATH", str(db_file))
    monkeypatch.delenv("VAPI_API_KEY", raising=False)
    init_db()
    init_platform_ops_tables()

    invite_staff_member("ws-audit", "owner@example.com", "Admin", actor="clerk_admin")
    save_call_log(
        {
            "call_id": "audit-call-1",
            "tenant_id": "ws-audit",
            "caller_name": "Noah Brooks",
            "caller_phone": "+15550104444",
            "call_outcome": "Appointment Booked",
            "sentiment": "Positive",
            "duration_seconds": 90,
            "structured_data": {},
        }
    )

    all_res = client.get("/api/vapi/audit-report?tenant_id=ws-audit&limit=50")
    assert all_res.status_code == 200
    all_data = all_res.json()
    assert all_data["total"] >= 2
    assert all_data["categories"]["org"] >= 1
    assert all_data["categories"]["call"] >= 1

    call_only = client.get("/api/vapi/audit-report?tenant_id=ws-audit&category=call")
    assert call_only.status_code == 200
    assert all(ev["category"] == "call" for ev in call_only.json()["events"])
