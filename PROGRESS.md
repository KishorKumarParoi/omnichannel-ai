# PROGRESS.md — Active Session Context

> Keep this file under 20 lines. Historical details are in `docs/PROGRESS_ARCHIVE.md`.

- **Branch:** `main` (local `6dd2ed5` ahead of `origin/main`; push blocked on `workflow` OAuth scope / SSH passphrase).
- **Latest Verified State:** 241 passed, 4 skipped, 0 failed (`pytest`); `ruff` 0 errors; `workspace-ui` & `company-landing-page` builds 0 errors.
- **Active Next Steps:**
  - Run `gh auth refresh -s workflow && git push origin main` when ready to trigger CI/CD.
  - Run the 10-case booking/callback conversational eval (`brain/inbox.md:3`).
- **Session Update (2026-12-08):** Archived `PROGRESS.md` history to `docs/PROGRESS_ARCHIVE.md` and tuned `AGENTS.md` / `GEMINI.md` to reduce token burn (quiet `pytest -q --tb=short`, direct edits instead of unnecessary subagent spawning).
