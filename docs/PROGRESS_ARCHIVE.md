# PROGRESS_ARCHIVE.md — Historical Completed Scope

Archived from `PROGRESS.md` on 2026-12-08 to keep per-session context lean.

## Merged PR Branches
- **PR #46** (`feat/aisoln-omnivoice-public` `be6e5f5`): AISOLN (`company-landing-page/`) and OmniVoice (`workspace-ui/`) public sites + Dockerfiles + release docs.
- **PR #31 + PR #45** (`feat/secure-omnichannel-services` + `feat/aisoln-omnivoice-recovery` `d0c6d3e`): Split & secured omnichannel ingress (`services/`), verified Clerk-org call reports, server-side coupon quotes/redemption, P0 customer recovery loop, adaptive voice fallback, and Owner Recovery UI.

## Completed & Verified Engineering Scope (Master Prompt Tasks 1–100 + P0 Addendum + OmniVoice.chat Roadmap)
1. **Adaptive Voice Failover (Issue #11):** `core/notifications.py`, `backend/routers/voice.py`, `backend/routers/messaging.py` (`tests/test_whatsapp_to_telnyx_fallback.py` passing, zero live PSTN/SMS calls).
2. **Confirmation-Triggered Review Delivery (Issue #37):** `backend/review_delivery.py`, `backend/routers/reviews.py` (sentiment-neutral, `(tenant_id, appointment_id, channel)` dedup, cancel/opt-out suppression).
3. **Recovery Cases, Private Video, Atomic Coupons & Outbound Auth (Issues #39, #40, #44):** `backend/coupon_redemption_store.py`, `backend/recovery_video_store.py`, `backend/routers/recovery_cases.py`, `backend/outbound_auth.py`.
4. **Claude Apology/Remedy Drafting & Opt-In Promotions (Issue #42):** `core/recovery_assistant.py`, `backend/routers/recovery_campaigns.py` (`ReviewGatedRemedyError` forbids review-conditioned remedies).
5. **Platform Operations (Master Prompt Tasks 21–100):** `backend/platform_ops.py` & `backend/routers/platform_ops.py` (`tests/test_platform_ops.py`) — tenant website builder drafts/publish/rollback, custom domain DNS verification + anti-hijack, agent config versioning/rollback, staff takeover AI guard, Standard/Advanced entitlements + prepaid Vapi ledger + GMV/revenue separation + Langfuse correlation IDs, staff RBAC invite/revoke/audit, rollout flags, and Master Prompt register.
6. **OmniVoice.chat Roadmap Gaps Closed (2026-12-07 Swarm):**
   - **API-Native Social OAuth & Persistence:** `backend/social_connections.py`, `backend/routers/oauth.py` (Facebook, Instagram, WhatsApp Business, LinkedIn, X start/callback/connections/disconnect).
   - **Owner Takeover Guard, Telnyx WA & Customer Self-Serve:** Wired `guard_ai_reply` into `backend/routers/messaging.py`, `backend/routers/chat.py`, `core/inbox_manager.py`; set `prefer_telnyx=True` + Clerk `first_name`/`last_name` in `core/notifications.py` & `backend/routers/auth.py`; added `backend/routers/appointments.py` (`/api/appointments/{lookup,cancel,reschedule,inbound-email-call-request}`).
   - **Billing 20% Vapi Commission & Workspace Suite:** Added 20% Vapi top-up commission, Standard/Advanced feature gating, and ClickHouse/payment-link metadata in `backend/platform_ops.py` & `backend/routers/platform_ops.py`; added `backend/workspace_suite.py` & `backend/routers/workspace_suite.py`; upgraded `gohighlevel_sync` in `backend/routers/voice.py` and LLM lead scoring in `core/salon_owner_os.py`.
   - **OmniVoice.chat & aisol.biz UI:** Added `workspace-ui/src/data/apiClient.ts`, `CustomerPortalView.tsx`, `JiraKanbanView.tsx`, `CollaborationView.tsx`, `ExecutiveAssistantView.tsx`, `EnterpriseSuiteView.tsx`, and `RealtimeCallModal.tsx`; upgraded `AccountViews.tsx`, `IntegrationsSection.tsx`, `MarketingHubView.tsx`, `CrmView.tsx`, `App.tsx`, `workspace-ui/index.html`, and `company-landing-page/src/data/landingData.ts`.
   - **All Feature Branches Integrated & Deployed:** Merged `feat/company-landing-page-2` (`1ba74ef`), `KishorKumarParoi/jev-cost-routing`, and all `swarm-*` branches into `main`; deployed to `https://omnivoice.chat`.
7. **Enterprise Suite & WhatsApp Executive Assistant Routing (2026-12-07):**
   - Added `backend/enterprise_suite.py` & `backend/routers/enterprise_suite.py` (`/api/enterprise/*`, mounted in `backend/app.py`).
   - Wired owner & executive-assistant WhatsApp command routing in `backend/routers/messaging.py` (`_maybe_handle_executive_assistant_whatsapp`).
8. **GitHub Agents, CI/CD, Security & Quality, Pre-Commit:**
   - Cross-agent rules: `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `PROGRESS.md`, `.github/copilot-instructions.md`, `.github/CODEOWNERS`, `.github/PULL_REQUEST_TEMPLATE.md`.
   - Security & quality: `.github/dependabot.yml`, `.github/workflows/security-and-quality.yml`, `.github/workflows/omnichannel.yml`, `.github/workflows/production.yml`, `.pre-commit-config.yaml`, `.githooks/pre-commit`.

## Verification Results (Latest)
- **Offline Backend Suite (`PYTHON_DOTENV_DISABLED=1 .venv/bin/python -m pytest tests/ -v`):** **241 passed, 4 skipped (live Vapi key tests), 0 failed** (`14.60s`).
- **Python Lint (`ruff check --select E9,F63,F7,F82 backend/ core/ integrations/ tests/`):** **0 errors**.
- **Frontend (`workspace-ui/` & `company-landing-page/`):** `npm run lint` (`tsc --noEmit`) and `npm run build` **0 errors**.
- **Vercel Production Build (`vercel build --prod`):** Completed in `.vercel/output [11s]`.

## External Founder Gates (Master Prompt Tasks 101–1000)
Follow `docs/pilot-onboarding-and-investor-pack.md` for real-world actions requiring founder credentials/execution.

## Salon receptionist agent memory (2026-12-07)
- Captured the 25-answer interview in `brain/AGENTS.md`, `brain/me.md`, `brain/voice.md`, `brain/facts.md`, `brain/decisions.md`, `brain/taste.md`, and `brain/inbox.md`.
- Created `.agents/skills/booking-callback-testing/SKILL.md:1` and updated `brain/inbox.md:3` to track the ten-case eval as the next step.
