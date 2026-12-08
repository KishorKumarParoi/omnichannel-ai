# GEMINI.md

Gemini-specific working notes for `salon-voice-ai-receptionist`:

- **Read economically:** Use `grep_search` / `rg -n` to locate symbols before reading; read targeted line ranges rather than full 100KB+ files like `backend/database.py` or `backend/app.py`.
- **Voice latency sensitivity:** `core/latency.py`, `backend/app.py` (`/webhook/vapi-tools`), and `core/tools_catalog.py` are on the sub-500ms call path—avoid blocking I/O or extra round-trips in mid-call handlers.
- **Subagent routing (token-aware):**
  - Handle routine 1–2 file edits and targeted test runs directly in one thread (do not spawn subagents for simple tasks).
  - Use `planner` / `implementer` / `verifier` only for large multi-file or schema changes (`backend/database.py`).
  - Use `motion-designer` only for UI/animation polish in `web/` and `public/`.
- **Cross-agent handoff:** Read `PROGRESS.md` at session start and update it before stopping (shared across Codex, Claude Code via `CLAUDE.md`, and Antigravity).
