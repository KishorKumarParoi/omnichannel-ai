# GitHub Copilot & Cross-Agent Instructions

Follow the repository instructions in `@AGENTS.md`, `@CLAUDE.md`, and `@GEMINI.md`, and always read and update `@PROGRESS.md` so work stays synchronized across GitHub Copilot, Codex, Claude Code, and Antigravity.

## Core Rules
- Keep `/webhook/vapi-tools`, `core/latency.py`, and `core/tools_catalog.py` free of blocking I/O.
- Never commit or read `.env*`, `credentials/`, or live `salon_bookings.db`.
- Verify offline tests with `PYTHON_DOTENV_DISABLED=1 .venv/bin/python -m pytest tests/ -v`.
- Update `PROGRESS.md` before ending any session or opening a PR.
