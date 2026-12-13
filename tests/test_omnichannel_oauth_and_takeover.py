"""Unit tests for API-native social OAuth, AI takeover guard, Clerk/Telnyx notifications, and self-serve appointments."""

from __future__ import annotations

from datetime import datetime, timedelta
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend import database, platform_ops, social_connections
from backend.routers import appointments, auth, chat, messaging, oauth
from core.inbox_manager import inbox_manager
from core.notifications import NotificationDispatcher


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    db_file = tmp_path / "test_omnichannel_oauth.db"
    monkeypatch.setenv("SALON_DB_PATH", str(db_file))
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)
    monkeypatch.delenv("NEON_DATABASE_URL", raising=False)
    for env_key in (
        "META_APP_ID",
        "FACEBOOK_APP_ID",
        "META_APP_SECRET",
        "FACEBOOK_APP_SECRET",
        "META_OAUTH_REDIRECT_URI",
        "FACEBOOK_OAUTH_REDIRECT_URI",
        "INSTAGRAM_APP_ID",
        "INSTAGRAM_APP_SECRET",
        "INSTAGRAM_OAUTH_REDIRECT_URI",
        "WHATSAPP_APP_ID",
        "WHATSAPP_APP_SECRET",
        "WHATSAPP_OAUTH_REDIRECT_URI",
        "LINKEDIN_CLIENT_ID",
        "LINKEDIN_CLIENT_SECRET",
        "LINKEDIN_OAUTH_REDIRECT_URI",
        "X_CLIENT_ID",
        "TWITTER_CLIENT_ID",
        "X_CLIENT_SECRET",
        "TWITTER_CLIENT_SECRET",
        "X_OAUTH_REDIRECT_URI",
        "TWITTER_OAUTH_REDIRECT_URI",
    ):
        monkeypatch.delenv(env_key, raising=False)
    monkeypatch.setenv("OAUTH_STATE_SECRET", "test-oauth-state-secret")
    database.init_db()
    platform_ops.init_platform_ops_tables()
    social_connections.init_social_connections_table()
    return db_file


def _build_test_client() -> TestClient:
    app = FastAPI()
    app.include_router(oauth.router)
    app.include_router(chat.router)
    app.include_router(messaging.router)
    app.include_router(auth.router)
    app.include_router(appointments.router)
    return TestClient(app)


# --- 1. API-Native Social OAuth & Per-Tenant Connection Store ---


@pytest.mark.parametrize("provider", ["facebook", "instagram", "whatsapp", "linkedin", "x"])
def test_social_oauth_start_callback_status_and_disconnect(isolated_db, provider):
    client = _build_test_client()

    # Initially disconnected
    initial = client.get("/api/oauth/connections", params={"tenant_id": "tenant-alpha"})
    assert initial.status_code == 200
    by_provider = {c["provider"]: c for c in initial.json()["connections"]}
    assert set(by_provider.keys()) == {"facebook", "instagram", "whatsapp", "linkedin", "x"}
    assert by_provider[provider]["connected"] is False

    # Start OAuth
    start = client.get(f"/api/oauth/{provider}/start", params={"tenant_id": "tenant-alpha"})
    assert start.status_code == 200
    start_data = start.json()
    assert start_data["provider"] == provider
    assert start_data["tenant_id"] == "tenant-alpha"
    assert start_data["oauth_url"].startswith("https://")
    assert start_data["state"]

    # Callback persists token in DB
    cb = client.post(
        f"/api/oauth/{provider}/callback",
        json={"code": f"auth_code_{provider}", "state": start_data["state"]},
    )
    assert cb.status_code == 200
    cb_data = cb.json()
    assert cb_data["status"] == "connected"
    assert cb_data["connection"]["connected"] is True
    assert cb_data["connection"]["tenant_id"] == "tenant-alpha"

    # Status list shows connected, without leaking raw tokens, and isolated per tenant
    after = client.get("/api/oauth/connections", params={"tenant_id": "tenant-alpha"})
    after_item = {c["provider"]: c for c in after.json()["connections"]}[provider]
    assert after_item["connected"] is True
    assert "access_token" not in after_item
    assert "refresh_token" not in after_item

    other_tenant = client.get("/api/oauth/connections", params={"tenant_id": "tenant-beta"})
    other_item = {c["provider"]: c for c in other_tenant.json()["connections"]}[provider]
    assert other_item["connected"] is False

    # Disconnect clears token
    disc = client.post(f"/api/oauth/{provider}/disconnect", json={"tenant_id": "tenant-alpha"})
    assert disc.status_code == 200
    assert disc.json()["status"] == "disconnected"
    assert disc.json()["connected"] is False

    stored = social_connections.get_social_connection("tenant-alpha", provider, include_secrets=True)
    assert stored is not None
    assert stored["connected"] is False
    assert stored["access_token"] == ""


def test_social_oauth_rejects_invalid_state_and_unknown_provider(isolated_db):
    client = _build_test_client()

    bad_provider = client.get("/api/oauth/myspace/start", params={"tenant_id": "salon"})
    assert bad_provider.status_code == 400

    bad_state = client.post(
        "/api/oauth/linkedin/callback",
        json={"code": "abc", "state": "tampered.signature"},
    )
    assert bad_state.status_code == 400


# --- 2. AI Takeover Guard across chat.py, messaging.py, inbox_manager.py ---


def test_chat_router_suppresses_ai_when_taken_over(isolated_db, monkeypatch):
    client = _build_test_client()
    calls = []

    def fake_turn(**kwargs):
        calls.append(kwargs)
        return {"reply": "Hello from AI!", "action_performed": None}

    monkeypatch.setattr(chat.universal_orchestrator, "process_conversation_turn", fake_turn)

    platform_ops.set_conversation_takeover(
        tenant_id="salon",
        thread_id="web-thread-1",
        ai_paused=True,
        actor="owner@salon.com",
        reason="Owner handling VIP",
    )

    paused_res = client.post(
        "/api/chat/message",
        json={"message": "Hi there", "tenant_id": "salon", "session_id": "web-thread-1"},
    )
    assert paused_res.status_code == 200
    assert paused_res.json()["status"] == "ai_paused"
    assert paused_res.json()["ai_paused"] is True
    assert len(calls) == 0

    platform_ops.set_conversation_takeover(
        tenant_id="salon",
        thread_id="web-thread-1",
        ai_paused=False,
        actor="owner@salon.com",
        reason="Resume AI",
    )

    resumed_res = client.post(
        "/api/chat/message",
        json={"message": "Hi again", "tenant_id": "salon", "session_id": "web-thread-1"},
    )
    assert resumed_res.status_code == 200
    assert resumed_res.json()["reply"] == "Hello from AI!"
    assert len(calls) == 1


def test_messaging_router_suppresses_ai_when_taken_over(isolated_db, monkeypatch):
    client = _build_test_client()
    ai_calls = []
    wa_sends = []

    def fake_turn(**kwargs):
        ai_calls.append(kwargs)
        return {"reply": "Automated reply"}

    def fake_wa(to_phone, text, **kwargs):
        wa_sends.append((to_phone, text))
        return {"status": "simulated"}

    monkeypatch.setattr(messaging.universal_orchestrator, "process_conversation_turn", fake_turn)
    monkeypatch.setattr(messaging.notification_dispatcher, "send_whatsapp", fake_wa)

    platform_ops.set_conversation_takeover(
        tenant_id="salon",
        thread_id="+16175550199",
        ai_paused=True,
        actor="owner@salon.com",
    )

    paused = client.post(
        "/webhook/whatsapp",
        data={"Body": "Can I book a haircut?", "From": "whatsapp:+16175550199"},
    )
    assert paused.status_code == 200
    assert paused.json()["status"] == "ai_paused"
    assert len(ai_calls) == 0
    assert len(wa_sends) == 0

    platform_ops.set_conversation_takeover(
        tenant_id="salon",
        thread_id="+16175550199",
        ai_paused=False,
        actor="owner@salon.com",
    )

    resumed = client.post(
        "/webhook/whatsapp",
        data={"Body": "Can I book a haircut?", "From": "whatsapp:+16175550199"},
    )
    assert resumed.status_code == 200
    assert resumed.json()["status"] == "success"
    assert len(ai_calls) == 1
    assert len(wa_sends) == 1


def test_inbox_manager_suppresses_autopilot_but_allows_manual_reply(isolated_db, monkeypatch):
    dispatched = []

    def fake_wa(to_phone, text, **kwargs):
        dispatched.append((to_phone, text))
        return {"status": "simulated"}

    monkeypatch.setattr("core.inbox_manager.notification_dispatcher.send_whatsapp", fake_wa)

    platform_ops.set_conversation_takeover(
        tenant_id="salon",
        thread_id="wa_6175550111",
        ai_paused=True,
        actor="owner@salon.com",
    )

    auto_res = inbox_manager.send_direct_reply(
        thread_id="wa_6175550111",
        channel="whatsapp",
        recipient_id="+16175550111",
        reply_text="AI auto-reply",
        is_ai_autopilot=True,
        tenant_id="salon",
    )
    assert auto_res["status"] == "suppressed"
    assert auto_res["ai_paused"] is True
    assert len(dispatched) == 0

    manual_res = inbox_manager.send_direct_reply(
        thread_id="wa_6175550111",
        channel="whatsapp",
        recipient_id="+16175550111",
        reply_text="Owner manual reply",
        is_ai_autopilot=False,
        tenant_id="salon",
    )
    assert manual_res["status"] == "dispatched"
    assert len(dispatched) == 1
    assert dispatched[0][1] == "Owner manual reply"


# --- 3. Notifications (prefer_telnyx + Clerk first_name/last_name) & ClerkSyncRequest ---


def test_dispatch_booking_confirmation_uses_prefer_telnyx_and_clerk_names(monkeypatch):
    dispatcher = NotificationDispatcher()
    captured_wa = {}

    def fake_send_whatsapp(to_phone, text, quick_replies=None, prefer_telnyx=False):
        captured_wa["to_phone"] = to_phone
        captured_wa["text"] = text
        captured_wa["prefer_telnyx"] = prefer_telnyx
        return {"status": "sent", "channel": "whatsapp_telnyx"}

    monkeypatch.setattr(dispatcher, "send_whatsapp", fake_send_whatsapp)

    res = dispatcher.dispatch_booking_confirmation(
        booking_record={
            "booking_id": "LUXE-TEST-001",
            "caller_name": "Guest",
            "first_name": "Aria",
            "last_name": "Montgomery",
            "caller_phone": "+16175550123",
            "service_name": "Balayage",
            "stylist_name": "Marcus",
            "start_time": "Friday, Dec 11 at 02:00 PM",
        },
        channel="voice",
    )
    assert res["whatsapp"]["status"] == "sent"
    assert captured_wa["prefer_telnyx"] is True
    assert "Aria Montgomery" in captured_wa["text"]


def test_clerk_sync_accepts_first_name_and_last_name(isolated_db):
    client = _build_test_client()
    res = client.post(
        "/api/auth/clerk-sync",
        json={
            "clerk_user_id": "user_clerk_123",
            "email": "aria@example.com",
            "phone": "+16175550123",
            "first_name": "Aria",
            "last_name": "Montgomery",
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "success"
    assert data["user"]["first_name"] == "Aria"
    assert data["user"]["last_name"] == "Montgomery"
    assert data["user"]["name"] == "Aria Montgomery"


# --- 4. Customer Self-Serve Appointments & Inbound Email Call-Request ---


def test_appointments_lookup_reschedule_and_cancel(isolated_db):
    client = _build_test_client()
    start_iso = (datetime.now() + timedelta(days=2)).replace(hour=14, minute=0, second=0, microsecond=0).isoformat()
    booking = database.book_new_appointment(
        caller_name="Elena Gilbert",
        caller_phone="+16175550177",
        caller_email="elena@example.com",
        service_name="Luxury Blowout",
        stylist_name="Marcus",
        appointment_datetime=start_iso,
        tenant_id="salon",
    )
    booking_id = booking["booking_id"]

    # Lookup GET by booking_id
    lookup_get = client.get("/api/appointments/lookup", params={"booking_id": booking_id, "tenant_id": "salon"})
    assert lookup_get.status_code == 200
    assert lookup_get.json()["appointment"]["booking_id"] == booking_id

    # Lookup POST by email
    lookup_post = client.post(
        "/api/appointments/lookup",
        json={"email": "elena@example.com", "tenant_id": "salon"},
    )
    assert lookup_post.status_code == 200
    assert len(lookup_post.json()["appointments"]) >= 1

    # Reschedule
    new_iso = (datetime.now() + timedelta(days=3)).replace(hour=16, minute=30, second=0, microsecond=0).isoformat()
    resched = client.post(
        "/api/appointments/reschedule",
        json={"booking_id": booking_id, "new_datetime": new_iso, "tenant_id": "salon"},
    )
    assert resched.status_code == 200
    assert resched.json()["status"] == "rescheduled"
    assert resched.json()["appointment"]["booking_id"] == booking_id

    # Cancel
    cancel = client.post(
        "/api/appointments/cancel",
        json={"booking_id": booking_id, "tenant_id": "salon", "reason": "Schedule conflict"},
    )
    assert cancel.status_code == 200
    assert cancel.json()["status"] == "cancelled"


def test_inbound_email_call_request_triggers_adaptive_voice_call(isolated_db, monkeypatch):
    client = _build_test_client()
    triggered_calls = []

    def fake_dispatch_call(**kwargs):
        triggered_calls.append(kwargs)
        return {"status": "success", "tier_selected": "telnyx_pstn", "fallback_engaged": True}

    monkeypatch.setattr(appointments.notification_dispatcher, "dispatch_adaptive_voice_call", fake_dispatch_call)

    # Email with callback intent and phone in body
    res = client.post(
        "/api/appointments/inbound-email-call-request",
        json={
            "from_email": "vip@example.com",
            "caller_name": "Elena",
            "subject": "Question about bridal package",
            "body": "Hi team, please call me back at (617) 555-0188 when you have a moment.",
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "success"
    assert data["call_intent_detected"] is True
    assert data["action"] == "adaptive_call_triggered"
    assert data["phone"] == "+16175550188"
    assert len(triggered_calls) == 1
    assert triggered_calls[0]["to_phone"] == "+16175550188"

    # Email without callback intent
    ignored = client.post(
        "/api/appointments/inbound-email-call-request",
        json={
            "from_email": "vip@example.com",
            "subject": "Receipt",
            "body": "Thank you for the appointment confirmation!",
        },
    )
    assert ignored.status_code == 200
    assert ignored.json()["status"] == "ignored"
    assert ignored.json()["call_intent_detected"] is False
    assert len(triggered_calls) == 1
