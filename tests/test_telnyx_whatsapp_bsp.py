import json
from io import BytesIO
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from backend.app import app
import backend.routers.messaging as messaging_router
from core.notifications import NotificationDispatcher

client = TestClient(app)


def test_telnyx_whatsapp_bsp_inbound_webhook_replies_via_telnyx(monkeypatch):
    """POST /webhook/whatsapp handles Telnyx WhatsApp BSP payloads and dispatches via Telnyx."""
    orch_mock = MagicMock(return_value={"reply": "We have 3:00 PM open tomorrow!"})
    send_mock = MagicMock(return_value={"status": "sent", "channel": "whatsapp_telnyx"})
    monkeypatch.setattr(messaging_router.universal_orchestrator, "process_conversation_turn", orch_mock)
    monkeypatch.setattr(messaging_router.notification_dispatcher, "send_whatsapp", send_mock)

    payload = {
        "data": {
            "event_type": "message.received",
            "payload": {
                "direction": "inbound",
                "from": {"phone_number": "+16175550199"},
                "text": "Hi, I want to book a haircut tomorrow",
            },
        }
    }

    resp = client.post("/webhook/whatsapp", json=payload)
    assert resp.status_code == 200
    assert resp.json() == {"status": "processed", "channel": "whatsapp_telnyx"}
    orch_mock.assert_called_once()
    send_mock.assert_called_once_with(
        "+16175550199",
        "We have 3:00 PM open tomorrow!",
        prefer_telnyx=True,
    )


def test_meta_whatsapp_interactive_button_reply_extracted(monkeypatch):
    """POST /webhook/whatsapp extracts interactive.button_reply.title when text.body is absent."""
    orch_mock = MagicMock(return_value={"reply": "Confirmed for 2:00 PM!", "suggested_slots": []})
    send_mock = MagicMock(return_value={"status": "sent", "channel": "whatsapp"})
    monkeypatch.setattr(messaging_router.universal_orchestrator, "process_conversation_turn", orch_mock)
    monkeypatch.setattr(messaging_router.notification_dispatcher, "send_whatsapp", send_mock)
    monkeypatch.setattr(messaging_router, "lookup_tenant_by_integration_id", lambda *_args: "salon")

    payload = {
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "metadata": {"phone_number_id": "1505612242626549"},
                            "messages": [
                                {
                                    "from": "16175550122",
                                    "type": "interactive",
                                    "interactive": {
                                        "type": "button_reply",
                                        "button_reply": {"id": "confirm_1", "title": "Confirm"},
                                    },
                                }
                            ],
                        }
                    }
                ]
            }
        ]
    }

    resp = client.post("/webhook/whatsapp", json=payload)
    assert resp.status_code == 200
    assert resp.json() == {"status": "processed"}
    assert orch_mock.call_args.kwargs["user_message"] == "Confirm"
    send_mock.assert_called_once()


def test_send_whatsapp_prefer_telnyx_calls_telnyx_api(monkeypatch):
    """NotificationDispatcher.send_whatsapp(..., prefer_telnyx=True) calls Telnyx WhatsApp API."""
    monkeypatch.setenv("TELNYX_API_KEY", "test_telnyx_key")
    monkeypatch.setenv("TELNYX_PHONE_NUMBER", "+16172718180")

    captured = {}

    class FakeResp:
        def read(self):
            return json.dumps({"data": {"id": "wa_msg_123"}}).encode("utf-8")

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def fake_urlopen(req, timeout=8):
        captured["url"] = req.full_url
        captured["body"] = json.loads(req.data.decode("utf-8"))
        return FakeResp()

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)

    dispatcher = NotificationDispatcher()
    res = dispatcher.send_whatsapp("+16175550148", "Booking confirmed!", prefer_telnyx=True)
    assert res["status"] == "sent"
    assert res["channel"] == "whatsapp_telnyx"
    assert captured["url"] == "https://api.telnyx.com/v2/whatsapp/messages"
    assert captured["body"]["from"] == "+16172718180"
    assert captured["body"]["to"] == "+16175550148"
    assert captured["body"]["whatsapp_message"]["text"]["body"] == "Booking confirmed!"
