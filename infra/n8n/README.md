# OmniVoice Centralized Automation Engine (Self-Hosted VPS)

Run one \$6–\$12/mo VPS (Hetzner CX22 / DigitalOcean) behind OmniVoice's white-label API — zero per-task pricing across 1,000+ tenant workspaces.

## 5-Step Setup

1. Point DNS `A` record (`auto-engine.yourdomain.com`) to your VPS IP.
2. Copy `infra/n8n/` onto the VPS and create `.env` (never commit `.env`):
   ```env
   AUTOMATION_DOMAIN=auto-engine.yourdomain.com
   N8N_ADMIN_USER=admin
   N8N_ADMIN_PASSWORD=<strong-password>
   N8N_ENCRYPTION_KEY=<32-byte-random-hex>
   ```
3. Start the stack:
   ```bash
   docker compose up -d
   ```
4. Import/create webhook workflows matching each `recipe_id` (`/webhook/morning_whatsapp_blast`, `/webhook/missed_call_whatsapp_followup`, `/webhook/new_lead_to_crm_and_callback`, `/webhook/booking_confirmation_and_reminder`, `/webhook/pdf_brain_sync_pipeline`), validating `X-OmniVoice-Engine-Key`.
5. Set two env vars on your OmniVoice backend / Vercel project:
   - `OMNI_AUTOMATION_ENGINE_URL=https://auto-engine.yourdomain.com`
   - `OMNI_AUTOMATION_ENGINE_KEY=<shared-secret>`
