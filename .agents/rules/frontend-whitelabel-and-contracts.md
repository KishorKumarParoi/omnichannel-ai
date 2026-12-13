---
trigger: glob
globs: "workspace-ui/**, web/**, public/**"
description: White-label UI copy rules and API contract normalization invariants for OmniVoice frontend code.
---
# Frontend White-Label & API Contract Rules

- **Strict white-label copy:** Never display internal vendor or telephony/voice provider names (`Telnyx`, `Vapi`, `Twilio`, `Cartesia`, `Deepgram`) in user-facing labels, headings, descriptions, placeholders, badges, or toasts. Use neutral OmniVoice terms ("Voice Agents", "Connect a Number", "OmniVoice Voice Engine", "Cloud Telephony").
- **Normalize every live API payload:** Never cast raw `fetch()` / `requestWithFallback()` JSON straight into camelCase UI types. Write explicit normalizer functions in `workspace-ui/src/data/apiClient.ts` that map `snake_case` backend payloads and default missing arrays/numbers safely.
- **Isolate view crashes:** Keep every workspace section wrapped in a keyed `<ErrorBoundary>` so a runtime error in one tab cannot take down the sidebar or workspace shell.
- **Verify TypeScript & build:** Run `npm run lint --prefix workspace-ui` before declaring frontend work done.
