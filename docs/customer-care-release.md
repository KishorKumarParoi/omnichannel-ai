# Customer care release

Set these names in the operator's managed environment for each FastAPI deployment that accepts Vapi reports or serves owner reports.

| Name | Purpose |
| --- | --- |
| `OMNI_VAPI_REPORT_STORAGE_KEY` | Stable private key, at least 32 bytes, shared by the API and webhook deployments. Protect it and plan a migration before changing it because the key controls access to new report IDs. |
| `OMNI_VAPI_REPORT_TENANTS` | JSON map from Vapi phone number ID to tenant ID. Preferred for all installations. |
| `OMNI_VAPI_REPORT_SINGLE_TENANT` | Explicit fallback for a dedicated single-tenant ingress when the map is empty. |
| `VAPI_WEBHOOK_SECRET` | Credential used by a direct Vapi report callback, or on the voice ingress for the split deployment. |
| `OMNI_CLERK_ISSUER`, `OMNI_CLERK_JWT_PUBLIC_KEY` | Clerk instance issuer and trusted RS256 public key. Validate key rollover before replacing the active key. |
| `OMNI_CLERK_AUTHORIZED_PARTIES` | Space-separated list of allowed browser origins. |
| `OMNI_CLERK_ORG_TENANTS` | JSON map from verified Clerk organization ID to tenant ID. |
| `OMNI_COUPON_QUOTE_RULES` | Optional tenant-keyed JSON with currency, allowed service IDs, basis points, minimum subtotal and expiry per code. Quote-only. |
| `CRON_SECRET` | Scheduler bearer credential for the reminders endpoint. |
| `SALON_ADMIN_KEY` | Explicit credential for legacy admin enrollment where it is still used. |

New verified call reports are isolated from legacy records. See GitHub #37, #39, #40, #41 and #42 for the outstanding service-completion outbox, private video delivery, atomic coupon redemption, rollout verification and Claude follow-up. Leave live customer actions disabled until their release gates pass.
