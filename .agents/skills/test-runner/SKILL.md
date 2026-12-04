---
name: test-runner
description: Run the salon-voice-ai-receptionist pytest suite safely using the local .venv and isolated test environment.
---
# Test Runner

Run the test suite from `salon-voice-ai-receptionist/`:

1. Full suite:
   ```bash
   .venv/bin/python -m pytest tests/ -v
   ```
2. Quick smoke check:
   ```bash
   ./test_quick.sh
   ```

Rules:
- Always report the exact command run, exit code, and the last 20 lines of output.
- Never relax assertions, skip failing tests, or point tests at production Neon DB or live Twilio/Vapi endpoints.
