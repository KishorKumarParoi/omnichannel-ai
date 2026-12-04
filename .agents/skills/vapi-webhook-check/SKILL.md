---
name: vapi-webhook-check
description: Verify Vapi mid-call tool schemas and webhook handlers locally without touching live Vapi assistants.
---
# Vapi Webhook Check

When modifying voice tools or webhook handlers:

1. Inspect tool definitions in `core/tools_catalog.py` and `vapi/`.
2. Inspect webhook routing in `backend/app.py` and `backend/routers/`.
3. Verify request/response JSON shapes (`{ "results": [...] }`) via `pytest` against FastAPI `TestClient`.
4. Do NOT run `sync_to_vapi.py` unless the user explicitly asks to push changes to Vapi.
