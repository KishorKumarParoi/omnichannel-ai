---
name: omnivoice-live-qa
description: >-
  Run live browser QA against https://omnivoice.chat or the local OmniVoice UI
  using the real authenticated workspace (never Sample Workspace mode). Use when
  verifying UI fixes, Enterprise Suite rendering, theme toggle, or white-label copy.
---

# OmniVoice Live Browser QA Runbook

## Rules
1. **Never audit Sample Workspace / demo mode.** Always inspect the real authenticated workspace at `https://omnivoice.chat/workspace.html` (or local equivalent).
2. **Owner account:** Use `kishor.ruet.cse@gmail.com` at the Clerk sign-in prompt. If Clerk requests a password, email OTP, or OAuth verification, pause immediately and ask the user to complete login in the visible browser pane, then resume the same browser tab via `send_message`.
3. **Never expose or leave vendor leaks:** Scan visible page text for `Telnyx`, `Vapi`, `Twilio`, `Cartesia`, and `Deepgram`.

## Verification Checklist
1. Open target URL and verify `0` uncaught console errors and `0` unexpected 4xx/5xx network responses.
2. Confirm no `ErrorBoundary` ("Workspace failed to render") appears when switching across tabs (especially **Enterprise Suite**, **Launch Builder**, **Call Logs**, **Agent Brain**, **Settings**).
3. Toggle Light / Dark mode and verify contrast and persistence across reload.
4. Capture host-verified screenshot evidence for each major verified view.
