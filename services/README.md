# Omnichannel webhook services

The public webhook gateway runs on Express. It validates X and TikTok events and routes
Vapi callbacks to Rust and carrier and Meta callbacks to Go. The Python app owns bookings,
Vapi tool execution, and conversation state. Its webhook routes require the internal
ingress key when `OMNI_REQUIRE_INGRESS=1`. The Compose stack publishes the gateway
only on loopback for use behind an HTTPS terminator. Run the dashboard and landing
page independently from `workspace-ui/` and `company-landing-page/`. The existing
Vercel/static dashboard uses `web/` and `public/`. This stack serves webhook URLs.
The existing application deployment serves dashboard, OAuth and general API URLs.

| Service | Boundary | Routes and authentication |
| --- | --- | --- |
| Rust voice ingress (`:8081`) | Voice | Vapi tool and end-of-call routes and their legacy aliases. Configure a Vapi server credential for header `X-Vapi-Secret` with no bearer prefix. Set `VAPI_WEBHOOK_SECRET` to its value. |
| Go Meta & carrier ingress (`:8082`) | Messaging | WhatsApp Cloud API, Messenger and Instagram use app-secret signatures and `META_VERIFY_TOKEN` for verification challenges. Threads uses `THREADS_APP_SECRET` and `THREADS_VERIFY_TOKEN`. Twilio uses `TWILIO_AUTH_TOKEN` and `PUBLIC_WEBHOOK_ORIGIN`. Telnyx verifies Ed25519 with `TELNYX_PUBLIC_KEY`. |
| Express social gateway (`:8080`) | Messaging | X supports legacy `TWITTER_API_SECRET` or `TWITTER_OAUTH2_CLIENT_SECRET` signature headers. Sending uses `TWITTER_USER_ACCESS_TOKEN` with DM permissions. TikTok uses `TIKTOK_CLIENT_SECRET` and `TIKTOK_VERIFY_TOKEN`. |
| Python analytics service (`:8083`) | Analytics | Standalone FastAPI service for ClickHouse event ingestion (`POST/GET /v1/analytics/events`), Vapi call-minute tracking (`POST/GET /v1/analytics/call-minutes`), automated daily/monthly audit reports (`POST /v1/analytics/reports/generate`), and lead-scoring metrics. Protected by `X-Omni-Ingress-Key` when `OMNI_REQUIRE_INGRESS=1`; `/health` is open. |
| Python billing service (`:8084`) | Billing | Standalone FastAPI service for Standard vs Advanced plan entitlements (`GET/PUT /v1/billing/entitlements/{tenant_id}`), 20% Vapi commission top-up ledger (`POST/GET /v1/billing/vapi-topup`), and salon customer payment links/invoices (`POST/GET /v1/billing/payment-links`). Protected by `X-Omni-Ingress-Key` when `OMNI_REQUIRE_INGRESS=1`; `/health` is open. |

Supply `OMNI_INGRESS_KEY` from your secret manager, with the same value across the
four containers. Use distinct values for it and each provider credential. For local
startup, use `docker compose --env-file /dev/null -f compose.services.yml up --build`
after exporting the needed settings. Register the signed provider URLs on the gateway.
Keep FastAPI private for these routes. The existing direct deployment needs its own
ingress enforcement until callbacks move over.

Meta onboarding requires a session for the tenant and `X-Meta-Operator-Key`
matching `META_OPERATOR_KEY`. OAuth can discover one linked Page and Instagram
account. The callback reports discovery separately from activation. Phone Number
IDs and Business Account IDs can be recorded manually. The existing database schema
does not store the provider credentials needed for Meta sending. In the split stack,
provision them through `META_TENANT_CREDENTIALS_JSON` in the secret manager. Each
tenant object can contain `whatsapp_phone_number_id`, `whatsapp_access_token`,
`meta_page_id`, `instagram_account_id`, and `page_access_token`. Configure the Meta
app's subscriptions and permissions separately. The handler ignores unprovisioned
and ambiguous account IDs. Rotate existing Meta verification tokens before cutover.

The automated text policy blocks credential requests and links outside
`OMNI_TRUSTED_LINK_HOSTS`. Use a comma-separated list of exact, controlled HTTPS hosts.
Keep redirector URLs off the trusted domains. Incoming suspected text is ignored and
unsafe generated replies use a plain-text fallback. The policy covers supported
automated text paths and cannot classify arbitrary attachments, spoken content, or
every form of social engineering.

## Local verification

From the repository root, after installing Python requirements into the local virtual
environment, build the services and run the comparison in a clean environment.

```sh
npm --prefix services/social-gateway ci --ignore-scripts
cargo build --manifest-path services/voice-ingress/Cargo.toml --locked --release
(cd services/meta-ingress && go build -o /tmp/omnivoice-meta-ingress .)
eval_home="$(mktemp -d)"
env -i PATH="$PATH" HOME="$eval_home" PYTHON_DOTENV_DISABLED=1 \
  .venv/bin/python evals/compare_ingress.py \
  --voice services/voice-ingress/target/release/voice-ingress \
  --meta /tmp/omnivoice-meta-ingress --runs 60
```

The comparison spins up two isolated FastAPI processes and all three ingress
services on loopback. It checks response parity, measures request p50 and p95, and
verifies the authorization and signature gates. It uses a real Vapi webhook handler
and synthetic messaging providers. The benchmark covers local ingress with no
provider round trips or concurrent traffic.

## Cutover gaps

- The older WhatsApp-to-Telnyx automatic voice fallback declared in
  `tests/test_whatsapp_to_telnyx_fallback.py:18` is absent from the current backend.
  Telnyx WhatsApp message transport is a separate code path.
- X accepts Account Activity and X Activity unencrypted DM payloads
  (`integrations/twitter_x.py:94`). Validate X and TikTok product entitlements and live
  delivery in staging. Encrypted XChat events require their own integration.
  Use a single DM subscription format per X account during cutover to avoid duplicate replies.
- LinkedIn, Telegram and Reddit use legacy handlers and have no verified ingress
  in this stack. The gateway returns 404 on those paths.
- The service boundary is synchronous. Durable event deduplication and retry
  isolation for multi-message batches are still required before high-volume cutover.
- The new workflow builds and smoke-tests deployment images locally on the GitHub
  runner. It has no release or production deployment job.
