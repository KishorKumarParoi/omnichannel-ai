# GEMINI.md

Gemini-specific working notes for `salon-voice-ai-receptionist`:

- **Read economically:** Use `grep_search` / `rg -n` to locate symbols before reading; read targeted line ranges rather than full 100KB+ files like `backend/database.py` or `backend/app.py`.
- **Voice latency sensitivity:** `core/latency.py`, `backend/app.py` (`/webhook/vapi-tools`), and `core/tools_catalog.py` are on the sub-500ms call path—avoid blocking I/O or extra round-trips in mid-call handlers.
- **Subagent routing:**
  - Use `planner` for multi-file architecture or schema changes before editing.
  - Use `implementer` for scoped code changes within `backend/`, `core/`, `integrations/`, or `tests/`.
  - Use `motion-designer` for UI/animation polish in `web/` and `public/`.
  - Always finish with `verifier` (`@verifier [done]`) before accepting any change.
- **Cross-agent handoff:** Read `PROGRESS.md` at session start and update it before stopping (shared across Codex, Claude Code via `CLAUDE.md`, and Antigravity).
