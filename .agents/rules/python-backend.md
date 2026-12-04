---
trigger: glob
globs: "backend/**, core/**, integrations/**"
description: Backend Python, FastAPI, and database conventions for salon-voice-ai-receptionist.
---
# Python & FastAPI Rules

- Use `.venv/bin/python` for all Python, `uvicorn`, and `pytest` invocations.
- Keep Pydantic v2 models in `backend/models.py` and route handlers in `backend/routers/` or `backend/app.py`.
- Any change to `backend/database.py` (PostgreSQL/SQLite query translation or schema) requires `@verifier` sign-off.
- Avoid blocking synchronous network calls inside async Vapi webhook endpoints (`/webhook/vapi-tools`).
- Tests must use isolated SQLite/test fixtures (`tests/`) and never connect to production Neon DB.
