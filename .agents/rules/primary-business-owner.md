# Primary Business Owner & Multi-Tenant SaaS Rule

- **Primary Business Owner:** `kishor.ruet.cse@gmail.com` (`Kishor Kumar's Organization`, `org_3NDgic1J1wgbalBcsUxzP3MMkgd`).
- **Live Authenticated App:** `https://omnivoice.chat/workspace`.
- **Never Use Sample Workspace:** All QA, browser verification, and agent sessions must target the real authenticated workspace (`org_3NDgic1J1wgbalBcsUxzP3MMkgd`) or another real signed-in tenant—never Sample Workspace mode.
- **Scalable Multi-Tenant B2B SaaS Design:** Every capability built for `kishor.ruet.cse@gmail.com` (owner access, MCP token provisioning, `Antigravity`/`Codex`/`Claude` configs, shared memory, and workspace rules) must be parameterized dynamically by `tenant_id` / Clerk `org_id` and `owner_email` so any B2B SaaS customer organization gets identical isolated provisioning automatically.
- **White-Label Strictness:** Never expose underlying vendor names (`Vapi`, `Telnyx`, `Twilio`, `Cartesia`, `Deepgram`) in UI strings or MCP outputs.
