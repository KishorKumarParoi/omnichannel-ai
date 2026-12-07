import json
import time
from unittest.mock import Mock

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI
from fastapi.testclient import TestClient
import jwt
import pytest

from backend.review_delivery import (
    AdapterResult,
    UnsupportedReviewTriggerError,
    dispatch_review_email,
    dispatch_review_whatsapp,
    list_review_deliveries,
    process_appointment_completed_event,
)
from backend.routers.reviews import router as reviews_router

ISSUER = "https://sessions.example"
ORIGIN = "https://app.example"


def _build_test_client() -> TestClient:
    test_app = FastAPI()
    test_app.include_router(reviews_router)
    return TestClient(test_app)


@pytest.fixture(autouse=True)
def isolated_review_env(tmp_path, monkeypatch):
    db_file = tmp_path / "test_reviews.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    for pg_var in ("DATABASE_URL", "NEON_DATABASE_URL", "POSTGRES_URL"):
        monkeypatch.delenv(pg_var, raising=False)
    monkeypatch.setenv(
        "OMNI_REVIEW_LINKS",
        json.dumps({
            "salon": "https://reviews.example/salon",
            "hospital": "https://reviews.example/hospital",
        }),
    )
    monkeypatch.delenv("OMNI_DEFAULT_REVIEW_URL", raising=False)
    monkeypatch.delenv("OMNI_REVIEW_EMAIL_ENABLED", raising=False)
    monkeypatch.delenv("OMNI_REVIEW_WHATSAPP_ENABLED", raising=False)
    monkeypatch.delenv("OMNI_REVIEW_EVENT_SECRET", raising=False)


@pytest.fixture
def owner_headers(monkeypatch):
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
        token = jwt.encode(
            {
                "sub": "user_a",
                "sid": "session_a",
                "iat": now - 5,
                "nbf": now - 5,
                "exp": now + 60,
                "iss": ISSUER,
                "azp": ORIGIN,
                "v": 2,
                "o": {"id": "org_a", "rol": "admin"},
            }
            | overrides,
            key,
            algorithm="RS256",
        )
        return {"Authorization": f"Bearer {token}"}

    return make_headers


@pytest.mark.parametrize("bad_event", ["call_ended", "appointment_booked", "appointment_canceled"])
def test_only_appointment_completed_triggers_reviews(bad_event):
    with pytest.raises(UnsupportedReviewTriggerError):
        process_appointment_completed_event(
            event_type=bad_event,
            tenant_id="salon",
            appointment_id="appt-bad-1",
            customer_email="guest@example.com",
            email_opted_in=True,
        )
    assert list_review_deliveries("salon") == []


@pytest.mark.parametrize("sentiment", ["positive", "negative", "angry", "neutral", None])
def test_sentiment_neutral_policy_treats_all_sentiments_identically(sentiment):
    email_mock = Mock(return_value=AdapterResult(ok=True, provider="resend"))
    wa_mock = Mock(return_value=AdapterResult(ok=True, provider="meta"))

    result = process_appointment_completed_event(
        event_type="appointment_completed",
        tenant_id="salon",
        appointment_id=f"appt-sent-{sentiment}",
        customer_name="Alex",
        customer_email="alex@example.com",
        customer_phone="+16175550101",
        email_opted_in=True,
        whatsapp_opted_in=True,
        sentiment=sentiment,
        email_sender=email_mock,
        whatsapp_sender=wa_mock,
    )

    assert result["sentiment_neutral_policy"] is True
    by_channel = {d["channel"]: d for d in result["deliveries"]}
    assert by_channel["email"]["status"] == "sent"
    assert by_channel["email"]["review_link"] == "https://reviews.example/salon"
    assert by_channel["whatsapp"]["status"] == "sent"
    assert by_channel["whatsapp"]["review_link"] == "https://reviews.example/salon"
    email_mock.assert_called_once()
    wa_mock.assert_called_once()


def test_channel_opt_in_and_contact_validation():
    email_mock = Mock(return_value=AdapterResult(ok=True, provider="resend"))
    wa_mock = Mock(return_value=AdapterResult(ok=True, provider="meta"))

    res1 = process_appointment_completed_event(
        event_type="appointment_completed",
        tenant_id="salon",
        appointment_id="appt-opt-1",
        customer_email="valid@example.com",
        customer_phone="+16175550102",
        email_opted_in=True,
        whatsapp_opted_in=False,
        email_sender=email_mock,
        whatsapp_sender=wa_mock,
    )
    d1 = {d["channel"]: d for d in res1["deliveries"]}
    assert d1["email"]["status"] == "sent"
    assert d1["whatsapp"]["status"] == "suppressed"
    assert d1["whatsapp"]["suppression_reason"] == "channel_not_opted_in"
    wa_mock.assert_not_called()

    res2 = process_appointment_completed_event(
        event_type="appointment_completed",
        tenant_id="salon",
        appointment_id="appt-opt-2",
        customer_email="not-an-email",
        customer_phone="123",
        email_opted_in=True,
        whatsapp_opted_in=True,
        email_sender=email_mock,
        whatsapp_sender=wa_mock,
    )
    d2 = {d["channel"]: d for d in res2["deliveries"]}
    assert d2["email"]["status"] == "suppressed"
    assert d2["email"]["suppression_reason"] == "invalid_email_contact"
    assert d2["whatsapp"]["status"] == "suppressed"
    assert d2["whatsapp"]["suppression_reason"] == "invalid_whatsapp_contact"


def test_suppresses_canceled_appointments_and_customer_opt_outs():
    email_mock = Mock(return_value=AdapterResult(ok=True, provider="resend"))
    wa_mock = Mock(return_value=AdapterResult(ok=True, provider="meta"))

    canceled_res = process_appointment_completed_event(
        event_type="appointment_completed",
        tenant_id="salon",
        appointment_id="appt-cancel-1",
        appointment_status="canceled",
        canceled=True,
        customer_email="guest@example.com",
        customer_phone="+16175550103",
        email_opted_in=True,
        whatsapp_opted_in=True,
        email_sender=email_mock,
        whatsapp_sender=wa_mock,
    )
    for item in canceled_res["deliveries"]:
        assert item["status"] == "suppressed"
        assert item["suppression_reason"] == "appointment_canceled"

    opt_out_res = process_appointment_completed_event(
        event_type="appointment_completed",
        tenant_id="salon",
        appointment_id="appt-optout-1",
        customer_email="guest@example.com",
        customer_phone="+16175550104",
        email_opted_in=True,
        whatsapp_opted_in=True,
        customer_opted_out=True,
        email_sender=email_mock,
        whatsapp_sender=wa_mock,
    )
    for item in opt_out_res["deliveries"]:
        assert item["status"] == "suppressed"
        assert item["suppression_reason"] == "customer_opted_out"

    email_mock.assert_not_called()
    wa_mock.assert_not_called()


def test_persistent_deduplication_per_tenant_appointment_channel():
    email_mock = Mock(return_value=AdapterResult(ok=True, provider="resend"))
    wa_mock = Mock(return_value=AdapterResult(ok=True, provider="meta"))

    first = process_appointment_completed_event(
        event_type="appointment_completed",
        tenant_id="salon",
        appointment_id="appt-dup-1",
        customer_email="dup@example.com",
        customer_phone="+16175550105",
        email_opted_in=True,
        whatsapp_opted_in=True,
        email_sender=email_mock,
        whatsapp_sender=wa_mock,
    )
    assert all(d["deduplicated"] is False and d["status"] == "sent" for d in first["deliveries"])

    duplicate = process_appointment_completed_event(
        event_type="appointment_completed",
        tenant_id="salon",
        appointment_id="appt-dup-1",
        customer_email="dup@example.com",
        customer_phone="+16175550105",
        email_opted_in=True,
        whatsapp_opted_in=True,
        email_sender=email_mock,
        whatsapp_sender=wa_mock,
    )
    assert all(d["deduplicated"] is True and d["status"] == "sent" for d in duplicate["deliveries"])
    assert email_mock.call_count == 1
    assert wa_mock.call_count == 1

    other_tenant = process_appointment_completed_event(
        event_type="appointment_completed",
        tenant_id="hospital",
        appointment_id="appt-dup-1",
        customer_email="dup@example.com",
        customer_phone="+16175550105",
        email_opted_in=True,
        whatsapp_opted_in=True,
        email_sender=email_mock,
        whatsapp_sender=wa_mock,
    )
    assert all(d["deduplicated"] is False and d["status"] == "sent" for d in other_tenant["deliveries"])
    assert email_mock.call_count == 2
    assert wa_mock.call_count == 2


def test_env_gated_adapters_never_send_when_disabled_and_record_failed_state(monkeypatch):
    from core.notifications import notification_dispatcher

    send_email_spy = Mock(side_effect=AssertionError("Must not call live email when disabled"))
    send_wa_spy = Mock(side_effect=AssertionError("Must not call live WhatsApp when disabled"))
    monkeypatch.setattr(notification_dispatcher, "send_email", send_email_spy)
    monkeypatch.setattr(notification_dispatcher, "send_post_call_review_whatsapp", send_wa_spy)

    disabled_res = process_appointment_completed_event(
        event_type="appointment_completed",
        tenant_id="salon",
        appointment_id="appt-disabled-1",
        customer_email="guest@example.com",
        customer_phone="+16175550106",
        email_opted_in=True,
        whatsapp_opted_in=True,
    )
    by_channel = {d["channel"]: d for d in disabled_res["deliveries"]}
    assert by_channel["email"]["status"] == "failed"
    assert by_channel["email"]["error_message"] == "email_adapter_disabled"
    assert by_channel["whatsapp"]["status"] == "failed"
    assert by_channel["whatsapp"]["error_message"] == "whatsapp_adapter_disabled"

    # When enabled and provider configured, adapters dispatch through notification_dispatcher.
    monkeypatch.setenv("OMNI_REVIEW_EMAIL_ENABLED", "true")
    monkeypatch.setenv("RESEND_API_KEY", "synthetic-resend-key")
    monkeypatch.setenv("OMNI_REVIEW_WHATSAPP_ENABLED", "true")
    monkeypatch.setenv("TELNYX_API_KEY", "synthetic-telnyx-key")
    monkeypatch.setattr(notification_dispatcher, "send_email", Mock(return_value={"status": "sent", "channel": "resend"}))
    monkeypatch.setattr(
        notification_dispatcher,
        "send_post_call_review_whatsapp",
        Mock(return_value={"status": "sent", "channel": "whatsapp_telnyx"}),
    )

    email_out = dispatch_review_email(
        to_email="guest@example.com",
        customer_name="Guest",
        review_link="https://reviews.example/salon",
        tenant_id="salon",
        appointment_id="appt-enabled-1",
    )
    wa_out = dispatch_review_whatsapp(
        to_phone="+16175550106",
        customer_name="Guest",
        review_link="https://reviews.example/salon",
        tenant_id="salon",
        appointment_id="appt-enabled-1",
    )
    assert email_out.ok is True
    assert wa_out.ok is True


def test_router_auth_trigger_and_delivery_listing(monkeypatch, owner_headers):
    from core.notifications import notification_dispatcher

    client = _build_test_client()
    monkeypatch.setenv("OMNI_REVIEW_EMAIL_ENABLED", "true")
    monkeypatch.setenv("RESEND_API_KEY", "synthetic-resend-key")
    monkeypatch.setattr(notification_dispatcher, "send_email", Mock(return_value={"status": "sent", "channel": "resend"}))

    payload = {
        "event_type": "appointment_completed",
        "tenant_id": "salon",
        "appointment_id": "appt-api-1",
        "customer_name": "Jordan",
        "customer_email": "jordan@example.com",
        "email_opted_in": True,
        "whatsapp_opted_in": False,
        "sentiment": "negative",
    }

    # Unauthenticated request is rejected.
    assert client.post("/api/reviews/events/appointment-completed", json=payload).status_code == 401
    assert client.get("/api/reviews/deliveries").status_code == 401

    # Cross-tenant Clerk session is rejected.
    hospital_headers = owner_headers(o={"id": "org_b", "rol": "admin"})
    assert client.post("/api/reviews/events/appointment-completed", json=payload, headers=hospital_headers).status_code == 403

    # Matching Clerk admin session succeeds.
    salon_headers = owner_headers()
    resp = client.post("/api/reviews/events/appointment-completed", json=payload, headers=salon_headers)
    assert resp.status_code == 200
    assert resp.headers["Cache-Control"] == "no-store"
    deliveries = {d["channel"]: d for d in resp.json()["deliveries"]}
    assert deliveries["email"]["status"] == "sent"
    assert deliveries["whatsapp"]["status"] == "suppressed"

    # Non-completion event returns 400.
    bad_resp = client.post(
        "/api/reviews/events/appointment-completed",
        json=payload | {"event_type": "call_ended", "appointment_id": "appt-api-2"},
        headers=salon_headers,
    )
    assert bad_resp.status_code == 400

    # Secret-authenticated webhook works for internal event emitters.
    monkeypatch.setenv("OMNI_REVIEW_EVENT_SECRET", "synthetic-review-secret")
    assert (
        client.post(
            "/api/reviews/events/appointment-completed",
            json=payload | {"appointment_id": "appt-api-3"},
            headers={"X-Review-Event-Secret": "wrong"},
        ).status_code
        == 401
    )
    secret_resp = client.post(
        "/api/reviews/events/appointment-completed",
        json=payload | {"appointment_id": "appt-api-3"},
        headers={"X-Review-Event-Secret": "synthetic-review-secret"},
    )
    assert secret_resp.status_code == 200

    # Tenant-scoped delivery listing.
    list_resp = client.get("/api/reviews/deliveries?appointment_id=appt-api-1&status=sent", headers=salon_headers)
    assert list_resp.status_code == 200
    assert list_resp.headers["Cache-Control"] == "private, no-store"
    rows = list_resp.json()["deliveries"]
    assert len(rows) == 1
    assert rows[0]["channel"] == "email"
    assert rows[0]["appointment_id"] == "appt-api-1"

    assert client.get("/api/reviews/deliveries", headers=hospital_headers).json()["deliveries"] == []
