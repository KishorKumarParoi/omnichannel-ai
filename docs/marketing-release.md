# AISOLN marketing site release

The marketing site is a separate static service. Its image builds only the explicitly copied source files and serves the compiled site with nginx. It does not include `.env` files, the local inquiry data, the Express server, or the voice application. Build using the allowlisted tar context below. A normal directory context can transmit files to the Docker daemon even when the Dockerfile never copies them; do not use the repository root or the whole landing directory as the context. Review the allowlist before adding files to these source directories.

## Lead handling

The OmniVoice inquiry link opens an email to `hello@aisoln.biz`. Verify that the mailbox is monitored and can receive mail before publishing. Visitors need a configured email application to use a `mailto:` link.

The general contact form prepares a `mailto:` draft addressed to the same mailbox. It includes the visitor's name, email, optional company, selected topic, and message, and leaves the entered details on the page. The visitor reviews and sends the email in their own email app; opening a draft is not proof of delivery. If no email app is configured, visitors can email the address directly. The container deliberately returns HTTP 503 for `/api/contact` and does not run the sample Express handler, which only writes local JSON and does not notify anyone.

## Build and check locally

From the repository root:

```sh
tar -C company-landing-page --exclude='*/.env*' --exclude='*/credentials' -cf - Dockerfile package.json package-lock.json index.html tsconfig.json vite.config.ts src public | docker build -t aisoln-marketing:local -
docker run --rm --name aisoln-marketing-check -p 127.0.0.1:8080:8080 aisoln-marketing:local
```

In another terminal, verify the server and the disabled form route without sending personal data:

```sh
curl -i http://127.0.0.1:8080/healthz
curl -i -X POST http://127.0.0.1:8080/api/contact
curl -I http://127.0.0.1:8080/
```

Expect HTTP 200 from health and the homepage, and HTTP 503 with the email instruction from the contact route. Check the image's Docker health status after its start period. Open the page and test navigation, the OmniVoice walkthrough and the email link at desktop and mobile sizes. Stop the local container with `docker stop aisoln-marketing-check`.

## Hosting checklist

- Route `aisoln.biz` to this service on its internal port 8080 through a TLS terminating reverse proxy or managed ingress. Set DNS records according to the hosting provider; configure and renew a certificate covering the hostname. Add a redirect for any additional hostname only after its DNS and certificate are configured.
- Use `/healthz` for readiness and health monitoring. The container itself has a health check. Restrict direct access to port 8080 if the ingress is the public entry point.
- Verify the public HTTPS homepage, assets, mobile layout, product link, email address, and the deliberate form failure response. Verify the contact form opens a correctly populated draft without sending it; confirm separately that the mailbox is monitored.
- The canonical and Open Graph URL are `https://aisoln.biz/`. Update the source metadata if the canonical hostname changes.

These are deployment instructions only; building the image does not configure DNS, TLS, or publish the service.

## OmniVoice public preview

The React frontend also has a standalone static image for product previews. Build it from the same narrow context, substituting the directory and image name.

```sh
tar -C workspace-ui --exclude='*/.env*' --exclude='*/credentials' -cf - Dockerfile package.json package-lock.json index.html tsconfig.json vite.config.ts src public | docker build -t omnivoice-web:local -
docker run --rm --name omnivoice-web-check -p 127.0.0.1:8080:8080 omnivoice-web:local
```

The static preview serves the product walkthrough and demo workspace. The live booking backend and provider callbacks are separate services. Keep their current routes and static SDK assets in place until an approved reverse proxy cutover verifies `/api/`, `/webhook/`, `/widget.js`, `/vapi-sdk.js`, `/call`, and authenticated owner flows. Both images are built and smoke-tested on pull requests by `.github/workflows/marketing-image.yml`.
