# PROGRESS.md — Active Session Context

> Keep this file under 20 lines. Historical details are in `docs/PROGRESS_ARCHIVE.md`.

- **Branch & Primary Owner:** `agent-brain` | Owner: `kishor.ruet.cse@gmail.com` (`org_3NDgic1J1wgbalBcsUxzP3MMkgd`).
- **Centralized Telnyx ↔ Vapi Assignment & Webhooks (Verified):**
  - `backend/routers/provisioning.py`: Added `POST /api/provisioning/numbers/assign-central` (`assign_central_telnyx_number_to_customer`), `_resolve_tenant_by_customer_email`, `_ensure_telnyx_messaging_profile`, and `_bind_telnyx_number_in_vapi`.
  - `core/notifications.py`: Updated fallback `APP_BASE_URL` to `https://omnivoice.chat`; updated live Vapi phone numbers, assistants (6/6), and tools (12/12) to `https://omnivoice.chat/webhook/vapi-tools`.
  - **Verified:** `.venv/bin/python -m pytest tests/test_central_telnyx_vapi_assign.py -v --tb=short` (`2 passed`).
- **Sidebar Auto-Hiding Hover Account Dock (Verified):**
  - `workspace-ui/src/components/workspace/WorkspaceShell.tsx`: Replaced stacked footer with a compact trigger pill + glassmorphic `AnimatePresence` hover/click floating dock that auto-hides smoothly on mouse leave.
  - **Verified:** `cd workspace-ui && npx tsc --noEmit && npm run build` (`0` errors, `877ms`).
- **Next Steps:** Sync `TELNYX_API_KEY` on Vercel using `dotenv_values`, then wire BYO Vapi/Telnyx/Antigravity fetch & booking SMS.
