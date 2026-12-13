# GEMINI.md

Gemini-specific working notes for `salon-voice-ai-receptionist`:

- **Read economically:** Use `grep_search` / `rg -n` to locate symbols before reading; read targeted line ranges rather than full 100KB+ files like `backend/database.py` or `backend/app.py`.
- **Voice latency sensitivity:** `core/latency.py`, `backend/app.py` (`/webhook/vapi-tools`), and `core/tools_catalog.py` are on the sub-500ms call path—avoid blocking I/O or extra round-trips in mid-call handlers.
- **Subagent routing (token-aware):**
  - Handle routine 1–2 file edits and targeted test runs directly in one thread (do not spawn subagents for simple tasks).
  - Use `planner` / `implementer` / `verifier` only for large multi-file or schema changes (`backend/database.py`).
  - Use `motion-designer` only for UI/animation polish in `web/` and `public/`.
- **Cross-agent handoff:** Read `PROGRESS.md` at session start and update it before stopping (shared across Codex, Claude Code via `CLAUDE.md`, and Antigravity).
- **Primary Business Owner:** `kishor.ruet.cse@gmail.com` (`Kishor Kumar's Organization`, `org_3NDgic1J1wgbalBcsUxzP3MMkgd`) at `https://omnivoice.chat/workspace` — never fall back to Sample Workspace mode.
- **Multi-tenant B2B SaaS replicability:** Parameterize all owner features, MCP kits, and agent configs dynamically by `tenant_id`/`org_id` and `owner_email` so every B2B SaaS customer scales identically with strict tenant isolation.
- **GitHub Branch, PR, Review & Dual-Issue Policy (Always Follow):**
  - Always sync local & remote immediately when creating any branch (`git push -u origin <branch>`).
  - Never push feature work directly to `main`: push to the feature branch, open a Pull Request (`gh pr create`), post a code review comment/review, and merge via PR (`gh pr merge`).
  - Whenever an issue occurs during work, create it in BOTH remote GitHub (`gh issue create`) and local `docs/ISSUES.md`, and write a review note when resolved.
