---
name: booking-callback-testing
description: Test the salon voice receptionist’s appointment booking and staff callback flows offline. Use for booking or callback regressions, transcript reviews, and booking release checks.
---

# Test booking and callback flows

1. Read the project instructions and the expected behavior in [facts](../../../brain/facts.md), [decisions](../../../brain/decisions.md), and [voice](../../../brain/voice.md). Use the booking and callback eval under `brain/evals/` when available. Start with the preferred slot taken and the caller choosing the next available slot.
2. Use synthetic callers and fixed appointment slots. Simulate Google Calendar and staff availability, then stub booking writes and callback delivery. Capture the conversation, tool call order and arguments, and tool results or isolated database state. Keep provider traffic offline.
3. For booking success, verify the caller chooses an available slot and confirms name, phone, service, date, and time before the write. Verify the write succeeds for that slot and the receptionist then says it is booked and repeats the service, date, and time. For unavailable calendars or failed writes, check the receptionist explains the failure and offers a callback. Any claim that an unbooked appointment is booked blocks release.
4. For callback intake, simulate a request for staff with nobody available. Verify the saved message has the caller’s name, phone number, and reason for calling, and verify the caller is told someone will call back. A callback offer alone does not verify message intake.
5. Run the existing webhook smoke tests for tool behavior. They do not exercise conversational ordering or callback message intake. Score those separately using observed dialogue and tool evidence. Mark cases without that evidence as unverified.

From the repository root, run the booking and transfer smoke tests in a temporary working directory so fixed test database filenames stay outside the checkout:

```sh
repo="$PWD"
scratch="$(mktemp -d)"
(
  cd "$scratch" &&
    env -i PATH="$PATH" PYTHON_DOTENV_DISABLED=1 TESTING=true \
      "$repo/.venv/bin/python" -m pytest -v \
      "$repo/tests/test_webhook.py::test_book_and_lookup_and_cancel_lifecycle" \
      "$repo/tests/test_webhook.py::test_reschedule_and_transfer_lifecycle"
)
```

Report the command, exit status, last 20 lines, and the case outcomes you actually observed. For each failure, give the case name, expected behavior, and actual behavior. Call out any false booking confirmation as a release blocker.
