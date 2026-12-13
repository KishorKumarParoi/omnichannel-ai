# AGENTS.md

## Project
Omnichannel AI Voice & Chat Receptionist (`salon-voice-ai-receptionist`): a Python 3.12+ FastAPI backend (`backend/app.py`) with Neon PostgreSQL + SQLite fallback (`backend/database.py`), Vapi/Cartesia/Deepgram/Twilio voice & SMS orchestration (`core/`, `vapi/`), Google Calendar & social integrations (`integrations/`), and static/Vercel web UI (`web/`, `public/`, `api/`). Run locally with `.venv/bin/python -m uvicorn backend.app:app --host 0.0.0.0 --port 8000 --reload` (or `make run`).

## Commands (agents may run these without asking)
- install: `.venv/bin/python -m pip install -r requirements.txt` (or `make install`)
- run server: `make run`
- test: `.venv/bin/python -m pytest tests/ -q --tb=short` (or `make test`)
- quick check: `./test_quick.sh`

## Ownership
- `backend/app.py`, `backend/routers/`, `backend/models.py` → FastAPI endpoints, webhooks, and request schemas
- `backend/database.py` → nobody edits DB schema/query translation without `@verifier` sign-off
- `core/`               → voice latency, notifications, inbox, and tool catalog logic
- `integrations/`       → Google Calendar and external messaging connectors
- `web/`, `public/`     → frontend dashboard and WebRTC studio assets
- `tests/`              → pytest unit/integration tests (use SQLite/test DB, never prod)

## Done means
- `.venv/bin/python -m pytest tests/ -q --tb=short` passes with no skipped or relaxed assertions
- no changes leak into `.env*`, `credentials/`, or live `salon_bookings.db`
- every claim in a report has a repo-relative path + 1-based line number
- post "@verifier [done]" with a summary under 15 lines
- update `PROGRESS.md` before stopping (completed work, exact verified tests/builds, modified files, blockers, and next steps) so Codex, Claude Code, and Antigravity share live context without starting from scratch

## Cross-Agent Handoff & Issue/PR Workflow (`PROGRESS.md` & `docs/ISSUES.md`)
- Read `PROGRESS.md` at the start of every session before planning or editing.
- Always update `PROGRESS.md` before ending a session or handing off to another agent platform.
- **Branch sync:** Whenever creating a branch locally, immediately push and set upstream (`git push -u origin <branch>`).
- **PR-only merges to `main`:** Never push feature work directly to `main` — create a Pull Request (`gh pr create`), write a code review summary, and merge via PR (`gh pr merge`).
- **Dual issues & review:** Whenever an issue happens while working, log it in BOTH remote GitHub (`gh issue create`) and local `docs/ISSUES.md`, and write a review note once fixed.

## Never
- push directly to `main`, run `deploy.sh` / `sync_to_vapi.py`, or touch `.env*`, `credentials/`, or `salon_bookings.db`
- trigger live PSTN calls, SMS, or external webhooks during tests
- rewrite files outside your owned paths
- invent numbers: if you did not measure it, say "not measured"
