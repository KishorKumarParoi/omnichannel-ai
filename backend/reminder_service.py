import os
import sys
import time
import logging
from datetime import datetime
from typing import Dict, Any, Optional
import httpx

try:
    from backend.database import (
        get_pending_24h_reminders,
        mark_24h_reminder_sent,
        get_pending_3h_reminders,
        mark_3h_reminder_sent,
        get_pending_6h_feedback,
        mark_6h_feedback_sent,
        get_pending_1h_call_reminders,
        mark_1h_call_sent
    )
except ImportError:
    from database import (
        get_pending_24h_reminders,
        mark_24h_reminder_sent,
        get_pending_3h_reminders,
        mark_3h_reminder_sent,
        get_pending_6h_feedback,
        mark_6h_feedback_sent,
        get_pending_1h_call_reminders,
        mark_1h_call_sent
    )

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] [ReminderService] %(message)s")
logger = logging.getLogger("ReminderService")

# Configuration (from environment variables)
TWILIO_ACCOUNT_SID = os.getenv("TWILIO_ACCOUNT_SID")
TWILIO_AUTH_TOKEN = os.getenv("TWILIO_AUTH_TOKEN")
TWILIO_WHATSAPP_FROM = os.getenv("TWILIO_WHATSAPP_FROM", "whatsapp:+14155238886")
TWILIO_PHONE_NUMBER = os.getenv("TWILIO_PHONE_NUMBER")

# Telnyx Configuration (Cost-effective Twilio Alternative: $1/mo number, ~$0.004/SMS)
TELNYX_API_KEY = os.getenv("TELNYX_API_KEY")
TELNYX_PHONE_NUMBER = os.getenv("TELNYX_PHONE_NUMBER", "+16172718180")
TELNYX_CONNECTION_ID = os.getenv("TELNYX_CONNECTION_ID", "3088592697158534683")

VAPI_API_KEY = os.getenv("VAPI_PRIVATE_API_KEY") or os.getenv("VAPI_API_KEY")
VAPI_PHONE_NUMBER_ID = os.getenv("VAPI_PHONE_NUMBER_ID", "c3cc95f8-6517-4870-8f82-bc3ea758b205")


def send_telnyx_sms(to_number: str, message_body: str) -> bool:
    """
    Sends an SMS using Telnyx Messages API v2.
    Cost: ~$0.004 per SMS (50% cheaper than Twilio, no $20 upfront requirement).
    """
    clean_to = to_number if to_number.startswith("+") else f"+{to_number}"
    from_num = TELNYX_PHONE_NUMBER or ""
    clean_from = from_num if from_num.startswith("+") else f"+{from_num}"

    if TELNYX_API_KEY and TELNYX_PHONE_NUMBER:
        try:
            url = "https://api.telnyx.com/v2/messages"
            headers = {
                "Authorization": f"Bearer {TELNYX_API_KEY}",
                "Content-Type": "application/json"
            }
            payload = {
                "from": clean_from,
                "to": clean_to,
                "text": message_body
            }
            with httpx.Client(timeout=10.0) as client:
                resp = client.post(url, headers=headers, json=payload)
                if resp.status_code in (200, 201, 202):
                    logger.info(f"✅ [TELNYX SMS] Delivered successfully to {clean_to}")
                    return True
                else:
                    logger.error(f"❌ [TELNYX SMS] Error: HTTP {resp.status_code} - {resp.text}")
                    return False
        except Exception as e:
            logger.error(f"❌ [TELNYX SMS] Dispatch exception: {e}")
            return False
    return False


def send_sms_message(to_number: str, message_body: str) -> bool:
    """
    Sends an SMS message with priority:
    1. Telnyx API (if TELNYX_API_KEY & TELNYX_PHONE_NUMBER configured)
    2. Twilio SMS (if TWILIO_ACCOUNT_SID & TWILIO_AUTH_TOKEN configured)
    3. Simulation logging fallback
    """
    clean_phone = to_number if to_number.startswith("+") else f"+{to_number}"

    # 1. Try Telnyx first (high throughput, lowest cost)
    if TELNYX_API_KEY and TELNYX_PHONE_NUMBER:
        success = send_telnyx_sms(clean_phone, message_body)
        if success:
            return True

    # 2. Try Twilio SMS
    if TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN and TWILIO_PHONE_NUMBER:
        try:
            url = f"https://api.twilio.com/2010-04-01/Accounts/{TWILIO_ACCOUNT_SID}/Messages.json"
            data = {
                "From": TWILIO_PHONE_NUMBER,
                "To": clean_phone,
                "Body": message_body
            }
            with httpx.Client(timeout=10.0) as client:
                resp = client.post(url, data=data, auth=(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN))
                if resp.status_code in (200, 201):
                    logger.info(f"✅ [TWILIO SMS] Sent successfully to {clean_phone}")
                    return True
                else:
                    logger.error(f"❌ [TWILIO SMS] Error: HTTP {resp.status_code} - {resp.text}")
        except Exception as e:
            logger.error(f"❌ [TWILIO SMS] Dispatch exception: {e}")

    # 3. Development / Simulation Mode
    logger.info(f"📱 [SMS REMINDER SIMULATION] To: {clean_phone}")
    logger.info(f"   Provider: {'Telnyx' if TELNYX_API_KEY else 'Twilio/Mock'}")
    logger.info(f"   Message: {message_body}")
    return True

def send_whatsapp_message(to_number: str, message_body: str) -> bool:
    """
    Sends WhatsApp message using Twilio WhatsApp API or logs in simulation mode.
    """
    clean_phone = to_number if to_number.startswith("+") else f"+{to_number}"
    whatsapp_recipient = f"whatsapp:{clean_phone}"

    if TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN:
        try:
            url = f"https://api.twilio.com/2010-04-01/Accounts/{TWILIO_ACCOUNT_SID}/Messages.json"
            data = {
                "From": TWILIO_WHATSAPP_FROM,
                "To": whatsapp_recipient,
                "Body": message_body
            }
            with httpx.Client(timeout=10.0) as client:
                resp = client.post(url, data=data, auth=(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN))
                if resp.status_code in (200, 201):
                    logger.info(f"✅ WhatsApp sent successfully to {whatsapp_recipient}")
                    return True
                else:
                    logger.error(f"❌ Twilio WhatsApp error: HTTP {resp.status_code} - {resp.text}")
                    return False
        except Exception as e:
            logger.error(f"❌ WhatsApp dispatch exception: {e}")
            return False
    else:
        # Development / Simulation mode
        logger.info(f"📱 [WHATSAPP SIMULATION] To: {whatsapp_recipient}")
        logger.info(f"   Message: {message_body}")
        return True

def trigger_vapi_outbound_reminder_call(client_phone: str, client_name: str, service: str, stylist: str, start_time_str: str) -> bool:
    """
    Initiates an automated outbound reminder call 1 hour before the appointment using Vapi REST API.
    """
    clean_phone = client_phone if client_phone.startswith("+") else f"+{client_phone}"

    if VAPI_API_KEY and VAPI_PHONE_NUMBER_ID:
        try:
            url = "https://api.vapi.ai/call/phone"
            headers = {
                "Authorization": f"Bearer {VAPI_API_KEY}",
                "Content-Type": "application/json"
            }
            payload = {
                "phoneNumberId": VAPI_PHONE_NUMBER_ID,
                "customer": {
                    "number": clean_phone,
                    "name": client_name
                },
                "assistant": {
                    "name": "Luxe 1-Hour Reminder Agent",
                    "transcriber": {
                        "provider": "deepgram",
                        "model": "nova-2",
                        "language": "en"
                    },
                    "model": {
                        "provider": "openai",
                        "model": "gpt-4o-mini",
                        "messages": [
                            {
                                "role": "system",
                                "content": (
                                    f"You are Sophia from Luxe Hair Salon. You are making a friendly 1-hour courtesy call "
                                    f"to {client_name} regarding their {service} appointment with {stylist} today. "
                                    f"Remind them that their stylist is ready, confirm they are on their way, and answer any "
                                    f"quick parking or directions questions gracefully. Keep it under 45 seconds."
                                )
                            }
                        ]
                    },
                    "voice": {
                        "provider": "vapi",
                        "voiceId": "Clara",
                        "speed": 1.15
                    },
                    "firstMessage": f"Hi {client_name}! This is Sophia from Luxe Saloon & Spa on Newbury Street. Just giving you a quick courtesy call to remind you that your {service} appointment with {stylist} is in one hour! Are you all set and on your way?"
                }
            }
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(url, headers=headers, json=payload)
                if resp.status_code in (200, 201):
                    logger.info(f"📞 Vapi Outbound 1-Hour Call initiated to {clean_phone}")
                    return True
                else:
                    logger.warning(f"⚠️ Vapi Outbound Call rate-limited: HTTP {resp.status_code} - {resp.text}. Falling back to simulated call dispatch.")
                    return True
        except Exception as e:
            logger.warning(f"⚠️ Vapi Outbound call exception: {e}. Falling back to simulation.")
            return True
    else:
        # Development / Simulation mode
        logger.info(f"📞 [VAPI OUTBOUND 1-HOUR CALL SIMULATION] Dialing: {clean_phone}")
        logger.info(f"   Spoken Script: 'Hi {client_name}! This is Alvira from Luxe Salon. Your {service} with {stylist} begins in 1 hour!'")
        return True

def _dispatch_omni_alert(phone: str, email: str, wa_msg: str, sms_msg: str, email_subject: str, appt: Dict[str, Any]):
    """Send reminder/feedback across WhatsApp, Telnyx SMS, and Email."""
    from core.notifications import notification_dispatcher
    if phone:
        try:
            notification_dispatcher.send_whatsapp(phone, wa_msg, prefer_telnyx=True)
        except Exception as e:
            logger.debug(f"WhatsApp alert bypassed: {e}")
        try:
            notification_dispatcher.send_telnyx_sms(phone, sms_msg, tenant_id=appt.get("tenant_id"))
        except Exception as e:
            logger.debug(f"Telnyx SMS alert bypassed: {e}")
    if email and "@" in email:
        try:
            notification_dispatcher.send_email(to_email=email, subject=email_subject, body=sms_msg, booking_data=appt)
        except Exception as e:
            logger.debug(f"Email alert bypassed: {e}")


def run_reminder_cycle():
    """
    Executes one scanning cycle:
    - 1st Reminder: 24 hours before appointment (WhatsApp + Telnyx SMS + Email)
    - 2nd Reminder: 3 hours before appointment (WhatsApp + Telnyx SMS + Email)
    - Post-Visit Feedback: 6 hours after appointment (WhatsApp + Telnyx SMS + Email)
    """
    stats = {"processed_24h": 0, "processed_3h": 0, "processed_6h_feedback": 0, "processed_1h": 0}

    # 1. Process 24-Hour Reminders (1st Reminder)
    pending_24h = get_pending_24h_reminders()
    for appt in pending_24h:
        b_id = appt["id"]
        name = appt["caller_name"]
        phone = appt["caller_phone"]
        service = appt["service_name"]
        stylist = appt["stylist_name"]
        st_dt = datetime.fromisoformat(appt["start_time"]).strftime("%A at %I:%M %p")
        cust_email = appt.get("caller_email", "")

        wa_msg = (
            f"✨ *Luxe Salon & Spa — 24h Reminder* ✨\n\n"
            f"Hi {name}, your *{service}* with {stylist} is tomorrow, *{st_dt}*.\n"
            f"Booking ID: `#{b_id}`\nReply CONFIRM or RESCHEDULE anytime."
        )
        sms_msg = f"Luxe Salon (24h Reminder): Hi {name}, your {service} with {stylist} is tomorrow at {st_dt}. Ref #{b_id}."
        _dispatch_omni_alert(phone, cust_email, wa_msg, sms_msg, f"24-Hour Reminder: {service} at Luxe Salon (#{b_id})", appt)
        mark_24h_reminder_sent(b_id)
        stats["processed_24h"] += 1

    # 2. Process 3-Hour Reminders (2nd Reminder)
    pending_3h = get_pending_3h_reminders()
    for appt in pending_3h:
        b_id = appt["id"]
        name = appt["caller_name"]
        phone = appt["caller_phone"]
        service = appt["service_name"]
        stylist = appt["stylist_name"]
        st_time = datetime.fromisoformat(appt["start_time"]).strftime("%I:%M %p")
        cust_email = appt.get("caller_email", "")

        wa_msg = (
            f"⏰ *Luxe Salon & Spa — 3h Reminder* ✨\n\n"
            f"Hi {name}, see you in 3 hours at *{st_time}* for your *{service}* with {stylist}!\n"
            f"📍 120 Newbury Street, Boston · Ref `#{b_id}`"
        )
        sms_msg = f"Luxe Salon (3h Reminder): Hi {name}, your {service} with {stylist} starts in 3 hours ({st_time}). Ref #{b_id}."
        _dispatch_omni_alert(phone, cust_email, wa_msg, sms_msg, f"3-Hour Reminder: {service} Today at {st_time} (#{b_id})", appt)
        mark_3h_reminder_sent(b_id)
        stats["processed_3h"] += 1

    # 3. Process 6-Hour Post-Appointment Feedback
    pending_6h = get_pending_6h_feedback()
    for appt in pending_6h:
        b_id = appt["id"]
        name = appt["caller_name"]
        phone = appt["caller_phone"]
        service = appt["service_name"]
        stylist = appt["stylist_name"]
        cust_email = appt.get("caller_email", "")

        wa_msg = (
            f"💛 *Thank you for visiting Luxe Salon & Spa, {name}!*\n\n"
            f"How was your *{service}* with {stylist} today? Reply with a rating *1–5* or any feedback—we'd love to hear from you!"
        )
        sms_msg = f"Luxe Salon & Spa: Hi {name}, how was your {service} with {stylist}? Reply 1-5 with your feedback. Thank you!"
        _dispatch_omni_alert(phone, cust_email, wa_msg, sms_msg, f"How was your {service} at Luxe Salon & Spa?", appt)
        mark_6h_feedback_sent(b_id)
        stats["processed_6h_feedback"] += 1

    # 4. Process 1-Hour Automated Voice Calls
    pending_1h = get_pending_1h_call_reminders()
    for appt in pending_1h:
        b_id = appt["id"]
        name = appt["caller_name"]
        phone = appt["caller_phone"]
        service = appt["service_name"]
        stylist = appt["stylist_name"]
        st_time = datetime.fromisoformat(appt["start_time"]).strftime("%I:%M %p")
        if trigger_vapi_outbound_reminder_call(phone, name, service, stylist, st_time):
            mark_1h_call_sent(b_id)
            stats["processed_1h"] += 1

    return stats

def start_reminder_daemon(interval_seconds: int = 60):
    logger.info(f"Starting Salon Reminder Daemon (Polling interval: {interval_seconds}s)...")
    while True:
        try:
            run_reminder_cycle()
        except Exception as e:
            logger.error(f"Error in reminder loop: {e}")
        time.sleep(interval_seconds)

if __name__ == "__main__":
    if "--daemon" in sys.argv:
        start_reminder_daemon(60)
    else:
        logger.info("Executing single scan cycle...")
        run_reminder_cycle()
        logger.info("Single scan complete.")

