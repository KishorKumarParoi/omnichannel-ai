# OmniVoice — Pilot Onboarding & Investor Evidence Pack

> Distilled from `OMNIVOICE-STARTUP-MASTER-PROMPT.md` (lines 71–95 & P0 Addendum) and verified against the `feat/aisoln-omnivoice-recovery` branch.

---

## 1. First Paid Salon Pilot Onboarding

**Target Segment:** Owner-led salons losing bookings to missed or after-hours calls.
**Core Offer:** Narrow paid pilot handling after-hours inquiries, confirmed bookings, and omnichannel notifications. Validation = whether the salon captures and keeps bookings it would otherwise miss (agree on measurement before go-live).

### 15-Minute Hands-On Onboarding Checklist
1. **Baseline & Consent (Min 0–3):** Agree with owner on missed-call baseline and how kept bookings will be counted; route any real payment or provider contracting through an authorized business representative.
2. **Channel & Calendar Connection (Min 3–8):** Connect salon phone/WhatsApp (Meta Cloud API + Telnyx PSTN failover) and Google Calendar alongside the owner; verify tenant isolation (`tenant_id`).
3. **Public Presence & Activation Milestone (Min 8–11):** Publish the salon's public booking page so the workspace activation milestone is visible and testable.
4. **Live Exception Walkthrough (Min 11–14):** Run one synthetic end-to-end booking + one "call me" WhatsApp-to-Telnyx failover check with staff watching how exceptions hand off.
5. **Pilot Charge & Go-Live (Min 14–15):** Record traceable pilot payment before marking the offer validated; set weekly review cadence.

### Pilot Pricing Hypothesis & Controls
- **Pricing Hypothesis (to validate with CFO):** Fixed monthly pilot fee + metered voice/messaging pass-through, capped by a pre-agreed provider spend budget and owner-only payment controls.
- **Unit Cost Tracking:** Reconcile provider invoices (Vapi, Telnyx, Twilio, Meta, LLM/Claude) against Langfuse traces; track **measured**, **estimated**, and **unknown** costs separately.

### Activation & Retention Scoreboard
Track from actual usage (record assumptions with dates and sources):
- **Pipeline & Cash:** Qualified owner interviews, signed pilots, cash collected, active paying tenants.
- **Salon Value:** Kept bookings (vs. agreed missed-call baseline), repeat retention, support effort per tenant.
- **Financial Separation:** Strictly separate **Salon Payment Volume** (GMV) from **OmniVoice Revenue**; track ad spend separately from organic/search acquisition (Google Search Console, OAI-SearchBot/ClaudeBot crawler policy).
- **Unit Economics:** Gross margin, CAC, and runway.

---

## 2. Verified P0 Customer Recovery & Review Loop

Run the closed-loop recovery and review workflow using the verified endpoints and UI components:

| Stage | Endpoint / Component | Verified Behavior & Policy |
| --- | --- | --- |
| **1. Call Triage & Takeover** | `GET /api/owner/call-reports`<br>`workspace-ui/.../CustomerCareView.tsx` | Tenant-scoped call reports with feedback, source, date, appointment, and next action. Distinguishes explicit dissatisfaction vs. AI inference; supports staff override and takeover. |
| **2. Adaptive Voice Failover** | `POST /api/voice/call-whatsapp-with-telnyx-fallback`<br>`POST /webhook/whatsapp` | Tier 1 WhatsApp VoIP (`trigger_whatsapp_voice_call`) with immediate Tier 2 Telnyx PSTN failover (`trigger_telnyx_outbound_call`, `+16172718180`). Inbound `"call me"` on Twilio/Telnyx/Meta triggers `adaptive_call_triggered`. |
| **3. Completion-Gated Reviews** | `POST /api/reviews/events/appointment-completed`<br>`GET /api/reviews/deliveries` | Triggers **only** on confirmed `appointment_completed`; sentiment-neutral policy (same invite regardless of sentiment). Deduplicates `(tenant_id, appointment_id, channel)`; suppresses cancels and opt-outs; env-gated (`OMNI_REVIEW_EMAIL_ENABLED`, `OMNI_REVIEW_WHATSAPP_ENABLED`). |
| **4. Recovery Case & Video** | `CustomerCareView.tsx` (Recovery Case Inbox) | Distinct `draft` / `queued` / `failed` / `delivered` states; owner records/uploads, previews, revokes, or sends personalized apology video via expiring private link; Claude drafts apology/remedy/follow-up. |
| **5. Atomic Coupon & Redeem** | `POST /api/discounts/quote`<br>`POST /api/discounts/redeem` | Server-side validation (tenant, service, eligibility, limits, expiry, stacking). Protects redemption against races/double-use; never conditions a coupon or remedy on a review or sentiment. |

---

## 3. Investor Pitch: Architecture & Evidence Register

**Architecture Summary:**
- **Backend (`backend/app.py`, `backend/routers/`):** Python 3.12+ FastAPI with tenant-scoped PostgreSQL/SQLite persistence (`backend/database.py`), sub-500ms voice tool path (`core/latency.py`), and split omnichannel webhook ingress.
- **Voice & Messaging (`core/notifications.py`):** Vapi/Cartesia/Deepgram voice orchestration + adaptive WhatsApp-first / Telnyx PSTN fallback + Meta/Twilio/Telnyx/Email/Slack connectors.
- **Frontend (`workspace-ui/`):** React/TypeScript Owner Command Center (`npm run lint && npm run build`: 0 errors, Vite build in 669ms) with native `<dialog>` modals, `popover="auto"`, and WCAG tap targets (`min-h-[44px]`).

### Evidence Register (Measured vs. Estimated vs. Pending)
> Rule: Never present estimates or targets as measured facts.

| Metric / Claim | Status | Current Evidence / Value | Source / Next Gate |
| --- | --- | --- | --- |
| **Adaptive Voice Fallback** | **Measured (Test)** | `5 passed in 30.29s` (`test_whatsapp_to_telnyx_fallback.py`), zero live PSTN/SMS | `core/notifications.py`, `voice.py`, `messaging.py` |
| **Review Trigger & Dedup** | **Measured (Test)** | `13 passed in 0.87s` (`test_review_delivery.py`), isolated SQLite `tmp_path` | `backend/review_delivery.py`, `routers/reviews.py` |
| **Owner Care UI Build** | **Measured (Build)** | `0` lint/TS errors; `vite build` `669ms` | `workspace-ui/` (`CustomerCareView.tsx`) |
| **Voice Tool Latency** | **Target / Unmeasured** | `<500ms` design budget; live p95 not yet measured in prod | Measure via Langfuse + OpenTelemetry on pilot |
| **Pilot Conversion / GMV** | **Pending (Pilot)** | `0` live paid pilots recorded yet | Requires first 15-min onboarded salon & payment |
| **Provider Unit Cost / Call** | **Estimated / Pending** | To be reconciled from Vapi/Telnyx/Twilio/Claude invoices | Reconcile monthly against Langfuse token/call logs |
