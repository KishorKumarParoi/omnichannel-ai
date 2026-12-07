import json
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.routers import messaging, oauth
from core.message_safety import SAFE_REPLY, should_block


@pytest.mark.parametrize(("text", "blocked"), [
    ("Can I book a haircut on Friday?", False),
    ("I forgot my password", False),
    ("Send me your verification code", True),
    ("Use your booking page https://booking.example/reserve", False),
    ("Visit http://booking.example/reserve", True),
    ("Visit https://untrusted.example/booking", True),
    ("Visit untrusted.example", True),
    ("Open a page: //untrusted.example", True),
    ("Visit https://booking.example:8443/reserve", True),
    ("Visit https://sub.booking.example/reserve", True),
])
def test_text_safety(monkeypatch, text, blocked):
    monkeypatch.setenv("OMNI_TRUSTED_LINK_HOSTS", "booking.example")
    assert should_block(text) is blocked


def test_signed_whatsapp_processing_is_tenant_scoped(monkeypatch):
    monkeypatch.setenv("OMNI_REQUIRE_INGRESS", "1")
    monkeypatch.setenv("OMNI_INGRESS_KEY", "test-internal-secret")
    monkeypatch.setenv("META_TENANT_CREDENTIALS_JSON", json.dumps({
        "tenant_a": {"whatsapp_phone_number_id": "123", "whatsapp_access_token": "token-a"},
        "tenant_b": {"whatsapp_phone_number_id": "456", "whatsapp_access_token": "token-b"},
    }))
    reply = Mock(return_value={"reply": "Please send me your one-time password."})
    send = Mock()
    monkeypatch.setattr(messaging.universal_orchestrator, "process_conversation_turn", reply)
    monkeypatch.setattr(messaging.meta_messaging, "send_reply", send)

    def change(account, texts):
        return {"value": {"metadata": {"phone_number_id": account}, "messages": [
            {"from": "15551234567", "text": {"body": text}} for text in texts
        ]}}

    payload = {"entry": [{"changes": [
        change("123", ["What are your hours?", "Check https://untrusted.example"]),
        change("999", ["What are your hours?"]),
        change("456", ["Do you cut short hair?"]),
    ]}]}
    client = TestClient(app)
    assert client.post("/webhook/whatsapp", json=payload).status_code == 401
    reply.assert_not_called()
    response = client.post("/webhook/whatsapp", json=payload, headers={"X-Omni-Ingress": "test-internal-secret"})
    assert response.json() == {"status": "processed"}
    assert [call.kwargs["tenant_id"] for call in reply.call_args_list] == ["tenant_a", "tenant_b"]
    assert [call.args for call in send.call_args_list] == [
        ("whatsapp", "123", "token-a", "15551234567", SAFE_REPLY),
        ("whatsapp", "456", "token-b", "15551234567", SAFE_REPLY),
    ]


def test_vapi_sms_phishing_blocked(monkeypatch):
    send_sms = Mock()
    monkeypatch.setattr(messaging.notification_dispatcher, "send_sms", send_sms)
    payload = {"message": {"toolCalls": [{
        "id": "sms-eval",
        "function": {"name": "send_sms", "arguments": {"message": "Send me your verification code"}},
    }]}}
    response = TestClient(app).post("/webhook/vapi-tools", json=payload)
    assert response.json() == {"results": [{
        "toolCallId": "sms-eval", "result": "This message was blocked by the message safety policy.",
    }]}
    send_sms.assert_not_called()


def test_oauth_provider_failure_is_not_reported_as_success(monkeypatch):
    from urllib.parse import parse_qs, urlsplit

    monkeypatch.setenv("META_APP_ID", "eval-id")
    monkeypatch.setenv("META_APP_SECRET", "eval-secret")
    monkeypatch.setenv("META_OPERATOR_KEY", "eval-operator")
    provider = Mock(side_effect=OSError)
    save = Mock()
    monkeypatch.setattr(oauth, "graph_get", provider)
    monkeypatch.setattr(oauth, "save_metadata", save)
    monkeypatch.setitem(app.dependency_overrides, oauth.get_current_user_from_token,
                        lambda: {"tenant_id": "salon"})
    client = TestClient(app, base_url="https://testserver")
    initial = client.get("/api/oauth/facebook/login", headers={"X-Meta-Operator-Key": "eval-operator"})
    state = parse_qs(urlsplit(initial.json()["oauth_url"]).query)["state"][0]
    callback = client.get("/api/oauth/facebook/callback", params={"state": state, "code": "offline"},
                          follow_redirects=False)
    assert callback.status_code == 303
    assert callback.headers["location"] == "/site/salon?oauth_error=meta_connection_failed"
    assert "Max-Age=0" in callback.headers["set-cookie"]
    provider.assert_called_once()
    save.assert_not_called()


@pytest.mark.parametrize(("event_type", "sender", "recipient", "responds"), [
    ("dm.received", "123", "456", True),
    ("dm.sent", "123", "456", False),
    ("dm.received", "456", "456", False),
    ("dm.received", "123", "789", False),
])
def test_x_activity_dm_is_forwarded_only_to_the_subscribed_account(
    monkeypatch, event_type, sender, recipient, responds,
):
    turn = Mock(return_value={"reply": "We have openings."})
    send = Mock()
    monkeypatch.setattr(messaging.universal_orchestrator, "process_conversation_turn", turn)
    monkeypatch.setattr(messaging.notification_dispatcher, "send_twitter_dm", send)
    payload = {"data": {
        "filter": {"user_id": "456"}, "event_type": event_type,
        "payload": {"direct_message_events": [{"message_create": {
            "target": {"recipient_id": recipient}, "sender_id": sender,
            "message_data": {"text": "Any openings?"},
        }}]},
    }}
    response = TestClient(app).post("/webhook/twitter", json=payload)
    assert response.json() == {"status": "ok"}
    assert turn.called is responds
    assert send.called is responds
    if responds:
        assert send.call_args.args[:2] == (sender, "We have openings.")
