---
trigger: always_on
description: Secrets, credentials, and live-channel safety rules.
---
# Security & Live-Channel Safety

- Never read, print, modify, or commit `.env`, `.env.test`, or files in `credentials/`.
- Never modify or delete `salon_bookings.db` during development or testing.
- Never run `deploy.sh`, `sync_to_vapi.py`, `capture_otp_call.py`, or `git push` unless explicitly instructed by the user.
- Never trigger live Twilio PSTN calls, SMS/WhatsApp sends, or production webhooks from tests.
