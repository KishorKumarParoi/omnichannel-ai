import json
import time
from unittest.mock import Mock

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from backend.app import app
from backend.call_report_store import find_verified_call_report, save_verified_call_report
from backend.database import save_call_log

ISSUER = "https://sessions.example"
ORIGIN = "https://app.example"
client = TestClient(app)


@pytest.fixture
def owner_headers(monkeypatch):
    monkeypatch.setenv("OMNI_VAPI_REPORT_STORAGE_KEY", "synthetic-storage-key-for-test-only")
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    ).decode()
    monkeypatch.setenv("OMNI_CLERK_JWT_PUBLIC_KEY", public_key)
    monkeypatch.setenv("OMNI_CLERK_ISSUER", ISSUER)
    monkeypatch.setenv("OMNI_CLERK_AUTHORIZED_PARTIES", ORIGIN)
    monkeypatch.setenv("OMNI_CLERK_ORG_TENANTS", json.dumps({"org_a": "salon", "org_b": "hospital"}))

    def make_headers(**overrides):
        now = int(time.time())
        token = jwt.encode({
            "sub": "user_a", "sid": "session_a",
            "iat": now - 5, "nbf": now - 5, "exp": now + 60,
            "iss": ISSUER, "azp": ORIGIN, "v": 2, "o": {"id": "org_a", "rol": "admin"},
        } | overrides, key, algorithm="RS256")
        return {"Authorization": f"Bearer {token}"}

    return make_headers


@pytest.mark.parametrize(("overrides", "status"), [
    ({"azp": "https://elsewhere.example"}, 403),
    ({"iss": "https://elsewhere.example"}, 401),
    ({"o": {"id": "org_a", "rol": "member"}}, 403),
    ({"o": {"id": "org_unknown", "rol": "admin"}}, 403),
    ({"exp": 1}, 401),
    ({"sid": ""}, 401),
    ({"v": 1}, 403),
    ({"sts": "pending"}, 403),
])
def test_report_rejects_unauthorized_sessions(owner_headers, overrides, status):
    assert client.get("/api/owner/call-reports", headers=owner_headers(**overrides)).status_code == status


def test_owner_reports_use_signed_organization_and_hide_raw_call_data(owner_headers):
    save_verified_call_report({
        "structured_data": {}, "call_id": "care-a", "tenant_id": "salon", "caller_name": "Test Guest",
        "caller_phone": "+12025550114", "caller_email": "test@example.com",
        "summary": "Customer asked a question.", "transcript": "Private transcript.",
        "recording_url": "https://recordings.example/private", "sentiment": "negative",
    })
    save_verified_call_report({"structured_data": {}, "call_id": "care-b", "tenant_id": "hospital", "sentiment": "positive"})
    save_call_log({"call_id": "unverified-report", "tenant_id": "salon", "summary": "Unverified provenance."})
    save_verified_call_report({"structured_data": {}, "call_id": "care-a", "tenant_id": "hospital", "sentiment": "positive"})

    assert client.get("/api/owner/call-reports").status_code == 401
    assert client.get("/admin/call-logs").status_code == 401
    headers = owner_headers()
    response = client.get("/api/owner/call-reports?tenant_id=hospital&limit=100", headers=headers)
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "private, no-store"
    reports = {item["call_id"]: item for item in response.json()["reports"]}
    assert "care-b" not in reports
    assert "unverified-report" not in reports
    assert client.get("/admin/call-logs/unverified-report", headers=headers).status_code == 404
    assert reports["care-a"]["needs_follow_up"] is True
    assert reports["care-a"]["sentiment_source"] == "provider_analysis"
    assert {"caller_phone", "caller_email", "transcript", "recording_url"}.isdisjoint(reports["care-a"])
    assert client.get("/admin/call-logs/care-b", headers=headers).status_code == 404
    assert client.get("/admin/call-logs/care-a", headers=headers).status_code == 200
    assert client.get("/api/owner/call-reports?limit=101", headers=headers).status_code == 422


def test_legacy_session_cannot_read_reports():
    response = client.get("/api/owner/call-reports", headers={"Authorization": "Bearer not-a-clerk-jwt"})
    assert response.status_code in (401, 503)


def test_vapi_reports_require_provisioned_phone_route_and_never_dispatch(monkeypatch, owner_headers):
    from core.notifications import notification_dispatcher

    monkeypatch.setenv("VAPI_WEBHOOK_SECRET", "synthetic-vapi-report-key")
    monkeypatch.setenv("OMNI_VAPI_REPORT_TENANTS", '{"phone_test_a":"salon"}')
    dispatch = Mock(side_effect=AssertionError("Call reports must not trigger messaging"))
    monkeypatch.setattr(notification_dispatcher, "send_slack_alert", dispatch)
    monkeypatch.setattr(notification_dispatcher, "send_post_call_review_whatsapp", dispatch)
    monkeypatch.setattr(notification_dispatcher, "send_retention_cold_email", dispatch)

    headers = {"X-Vapi-Secret": "synthetic-vapi-report-key"}
    payload = {"tenant_id": "hospital", "message": {
        "type": "end-of-call-report",
        "call": {"id": "care-vapi", "phoneNumberId": "phone_test_a"},
        "analysis": {"structuredData": {"sentiment": "upset", "caller_email": "guest@example.com"}},
    }}
    assert client.post("/webhook/vapi-end-of-call", json=payload).status_code == 401
    result = client.post("/api/vapi-tools", json=payload, headers=headers)
    assert result.json() == {"results": []}
    assert find_verified_call_report("salon", "care-vapi")["tenant_id"] == "salon"
    payload["message"]["call"]["phoneNumberId"] = "unknown"
    assert client.post("/webhook/vapi-end-of-call", json=payload, headers=headers).status_code == 403
    dispatch.assert_not_called()


def test_coupon_quote_uses_server_price_and_eligibility(monkeypatch):
    from backend.routers import coupon_quotes
    from datetime import datetime, timedelta, timezone

    end = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
    monkeypatch.setenv("OMNI_COUPON_QUOTE_RULES", json.dumps({"salon": {
        "currency": "USD",
        "codes": {"RECOVERY": {"discount_bps": 1250, "expires_at": end, "service_ids": ["trim"]}},
    }}))
    provider = Mock(return_value=[{"id": "trim", "price": 29}])
    monkeypatch.setattr(coupon_quotes, "get_tenant_services", provider)
    payload = {"tenant_id": "salon", "service_id": "trim", "coupon_code": "recovery", "price": 1}
    response = client.post("/api/discounts/quote", json=payload)
    assert response.status_code == 200
    assert response.json() | {"expires_at": None} == {
        "kind": "quote", "currency": "USD", "subtotal_cents": 2900,
        "discount_cents": 363, "total_cents": 2537, "expires_at": None,
    }
    provider.assert_called_once_with("salon")
    assert client.post("/api/discounts/quote", json=payload | {"tenant_id": "other"}).status_code == 404
    assert client.post("/api/discounts/quote", json=payload | {"service_id": "other"}).status_code == 404


def test_reminder_scheduler_requires_a_bearer(monkeypatch):
    from importlib import import_module

    app_module = import_module("backend.app")
    reminders = Mock(return_value={"processed": 0})
    monkeypatch.setattr(app_module, "run_reminder_cycle", reminders)
    monkeypatch.delenv("CRON_SECRET", raising=False)
    assert client.get("/api/cron/reminders").status_code == 503
    monkeypatch.setenv("CRON_SECRET", "synthetic-schedule-key")
    assert client.get("/api/cron/reminders").status_code == 401
    assert client.post("/api/reminders/trigger", headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert client.post("/admin/trigger-reminders").status_code == 401
    reminders.assert_not_called()
    response = client.get("/api/cron/reminders", headers={"Authorization": "Bearer synthetic-schedule-key"})
    assert response.json()["stats"] == {"processed": 0}
    reminders.assert_called_once_with()
