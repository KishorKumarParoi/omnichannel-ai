"""Unit tests verifying core dispatchers resolve valid NotificationDispatcher methods."""

from unittest.mock import MagicMock, patch

from core.inbox_manager import OmnichannelInboxManager
from core.notifications import notification_dispatcher
from core.salon_owner_os import SalonOwnerOS


def test_inbox_facebook_reply_uses_send_messenger():
    manager = OmnichannelInboxManager()
    with (
        patch.object(
            notification_dispatcher,
            "send_messenger",
            wraps=notification_dispatcher.send_messenger,
        ) as mock_send,
        patch.object(notification_dispatcher, "meta_access_token", ""),
    ):
        result = manager.send_direct_reply(
            thread_id="thread-fb-1",
            channel="facebook",
            recipient_id="psid-12345",
            reply_text="Hello from Sofia!",
        )

    mock_send.assert_called_once_with("psid-12345", "Hello from Sofia!")
    assert result["status"] == "dispatched"
    assert result["channel"] == "facebook"
    assert result["delivery"]["channel"] == "messenger"
    assert result["delivery"]["recipient"] == "psid-12345"


def test_salon_owner_os_outbound_calls_use_trigger_vapi_outbound_call(monkeypatch):
    monkeypatch.delenv("VAPI_PRIVATE_API_KEY", raising=False)
    monkeypatch.delenv("VAPI_API_KEY", raising=False)
    owner_os = SalonOwnerOS()

    with patch.object(
        notification_dispatcher,
        "trigger_vapi_outbound_call",
        wraps=notification_dispatcher.trigger_vapi_outbound_call,
    ) as mock_vapi_call:
        warm_res = owner_os.execute_outbound_warm_lead_call(
            phone="6175550101",
            name="Alice",
            service="Signature Balayage",
        )
        day1_res = owner_os.trigger_day1_review_call(
            phone="6175550102",
            name="Bella",
            service="Balayage",
            stylist="Marcus",
        )
        day15_res = owner_os.trigger_day15_rebook_call(
            phone="6175550103",
            name="Clara",
            service="Signature Balayage",
            stylist="Marcus",
        )

    assert mock_vapi_call.call_count == 3
    assert warm_res["provider"] == "vapi_simulation"
    assert day1_res["provider"] == "vapi_simulation"
    assert day15_res["provider"] == "vapi_simulation"

    calls = mock_vapi_call.call_args_list
    assert calls[0].kwargs["to_phone"] == "6175550101"
    assert calls[0].kwargs["customer_name"] == "Alice"
    assert "Signature Balayage" in calls[0].kwargs["first_message"]

    assert calls[1].kwargs["to_phone"] == "6175550102"
    assert calls[1].kwargs["customer_name"] == "Bella"
    assert "Balayage" in calls[1].kwargs["first_message"]

    assert calls[2].kwargs["to_phone"] == "6175550103"
    assert calls[2].kwargs["customer_name"] == "Clara"
    assert "Signature Balayage" in calls[2].kwargs["first_message"]


def test_booking_confirmation_falls_back_to_sms_when_whatsapp_fails(monkeypatch):
    from core.notifications import NotificationDispatcher

    dispatcher = NotificationDispatcher()
    wa_mock = MagicMock(return_value={"status": "simulated", "channel": "whatsapp", "live_failed": True})
    sms_mock = MagicMock(return_value={"status": "sent", "channel": "sms"})
    monkeypatch.setattr(dispatcher, "send_whatsapp", wa_mock)
    monkeypatch.setattr(dispatcher, "send_sms", sms_mock)

    res = dispatcher.dispatch_booking_confirmation({
        "id": "bk_1",
        "caller_phone": "+16175550101",
        "service": "Balayage",
        "stylist": "Elena",
        "start_time": "2026-11-10T14:00:00",
    })
    assert wa_mock.call_count == 1
    assert sms_mock.call_count == 1
    assert res["sms"]["status"] == "sent"


def test_booking_confirmation_skips_sms_when_whatsapp_sent(monkeypatch):
    from core.notifications import NotificationDispatcher

    dispatcher = NotificationDispatcher()
    wa_mock = MagicMock(return_value={"status": "sent", "channel": "whatsapp"})
    sms_mock = MagicMock(return_value={"status": "sent", "channel": "sms"})
    monkeypatch.setattr(dispatcher, "send_whatsapp", wa_mock)
    monkeypatch.setattr(dispatcher, "send_sms", sms_mock)

    res = dispatcher.dispatch_booking_confirmation({
        "id": "bk_2",
        "caller_phone": "+16175550102",
        "service": "Haircut",
        "stylist": "Marcus",
        "start_time": "2026-11-10T15:00:00",
    })
    assert wa_mock.call_count == 1
    assert sms_mock.call_count == 0
    assert "sms" not in res
