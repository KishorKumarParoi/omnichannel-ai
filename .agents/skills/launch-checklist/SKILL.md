---
name: launch-checklist
description: Pre-release verification checklist for salon-voice-ai-receptionist before deploying or syncing Vapi.
---
# Salon Launch Checklist

Run these checks before any release or `deploy.sh` / `sync_to_vapi.py` (do NOT deploy unless explicitly asked):

1. Run full test suite: `.venv/bin/python -m pytest tests/ -v`
2. Run quick smoke check: `./test_quick.sh`
3. Verify `.env.example` documents any new environment variables (without reading `.env`).
4. Confirm `git status` has no untracked `.db` files, `credentials/`, or `.env*` changes.
5. Hand off to `@verifier [done]` for final `[accepted]` sign-off.
