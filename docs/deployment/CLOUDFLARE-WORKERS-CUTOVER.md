# StudioFlow production hosting — Cloudflare Workers

**Target:** `nexora-studioflow-production`  
**Canonical origin:** `https://nexorasalon.online`  
**Aliases:** `https://www.nexorasalon.online`  
**Supabase production project:** `zilwgiuiygqqardzutxi`

This migration replaces the retired Render production deployment with one Cloudflare Worker. The existing Vite/Express application remains the application runtime; `cloudflare:node` adapts its Node HTTP server to the Workers request handler, while the `ASSETS` binding serves the generated `dist/` files. The CJS renderer and Node server bundle are excluded from public static assets. The asset binding uses `html_handling: "none"` deliberately: Express chooses the exact HTML file for each app route (`/staff/accept`, `/notifications`, `/pricing`, etc.), and Cloudflare must return that file without rewriting the browser URL. The root path is explicitly mapped to `/index.html`.

## Do not change the registrar nameservers

Hostinger remains the domain registrar. Cloudflare remains the authoritative DNS and proxy provider. Do not switch the domain back to Hostinger nameservers. The Wrangler configuration uses Cloudflare **Custom Domains** for the apex and `www` hosts; Cloudflare manages the Worker DNS target and TLS certificate for those hostnames. It does not require a Render origin.

Before the first production deployment, inspect Cloudflare DNS for existing web records on the apex and `www` names. Custom Domain activation can conflict with an existing A, AAAA, or CNAME record for the same hostname. Remove or replace only the conflicting website records after confirming their current purpose. Preserve MX, SPF, DKIM, DMARC, verification TXT, and all other mail/service records.

## Create the Worker and scope the deploy token

Create the Worker shell first in **Cloudflare Dashboard → Workers & Pages** with this exact name:

`nexora-studioflow-production`

Do not attach the production domains yet. Creating a new Worker requires Cloudflare Workers product-level **Admin** permission. After the shell exists, the deployment token can be restricted to **Editor** for this Worker rather than retaining account-wide Admin rights.

Create an account-owned API token for CI/CD with:
- **Workers Editor** scoped to the existing `nexora-studioflow-production` Worker.
- **Zone → Workers Routes → Write** scoped only to the `nexorasalon.online` zone, because Wrangler will attach the apex and `www` Custom Domains.
- Account/user metadata read only where Wrangler's authentication flow requires it.

Cloudflare's current Workers role model distinguishes creating a Worker from updating an existing one: create requires product Admin, deploying an existing Worker requires Worker Editor, and changing Routes/Custom Domains also requires Workers Routes Write. Do not leave product-wide Admin on the CI token after the Worker shell has been created.

In **GitHub → Settings → Environments → production → Environment secrets**, save the token under:

- `CLOUDFLARE_API_TOKEN`

Never put this token in repository files or chat.

Before the first production deploy, configure the Worker runtime secrets in the Cloudflare dashboard while the shell is not yet receiving production traffic. This ensures the first deploy can attach domains with the shared rate-limit credential already present.

The production workflow:
1. Runs the existing required CI and Supabase migration-history / dry-run gates.
2. Builds the app and the private storefront renderer.
3. Deploys the Worker with the exact Git commit embedded as `STUDIOFLOW_GIT_COMMIT`.
4. Waits for `/api/health` to report that exact SHA.
5. Runs the public SEO/redirect checks.
6. Triggers a separate live route/browser audit only after the deployment step succeeds.

A missing Cloudflare token fails the deployment step explicitly; it is not treated as a successful release.

## Worker runtime secrets

Configure secrets on the Cloudflare Worker (Dashboard → Workers & Pages → `nexora-studioflow-production` → Settings → Variables and Secrets), or using `wrangler secret put NAME`. Add only the secrets for production features that are enabled and tested:

**Core server/API**
- `SUPABASE_SERVICE_ROLE_KEY` (or the repository-supported `SUPABASE_SECRET_KEY` alias). Required for shared Postgres-backed API rate limiting and privileged server-side routes. The Worker fails closed with HTTP 503 when the shared store is unconfigured.
- `RESEND_API_KEY` for the Node email handlers that send booking and staff-invite messages.
- `LANDING_LEAD_RATE_LIMIT_SALT` for the landing-lead fallback limiter.

**AI and voice integrations**
- `GEMINI_API_KEY` (optional `GEMINI_TEXT_MODEL`) for Gemini-backed server endpoints.
- `OPENAI_API_KEY` (optional `OPENAI_REALTIME_MODEL`) for OpenAI voice endpoints.
- `SARVAM_API_KEY` and, only when the configured Sarvam tool flow uses it, `SARVAM_TOOL_API_KEY`.
- `NEXORA_TAWK_BOOKING_API_KEY` for the Tawk booking tool gateway.
- `NEXORA_AARTI_SCOPE_SIGNING_SECRET` and `NEXORA_AARTI_TOOL_API_KEY` for the Aarti runtime/tool surface.

**Conditional CRM and Security Center features**
- `NEXORA_CRM_LEAD_ENDPOINT` and `NEXORA_CRM_LEAD_TOKEN` only when CRM lead forwarding is enabled.
- `SECURITY_CENTER_WRITER_DATABASE_URL` and `SECURITY_CENTER_DNS_RESOLVERS` only when the restricted DNS-writer workflow is enabled; use a least-privilege database login. `SECURITY_CENTER_DATABASE_CA` is optional when the database requires a custom CA.
- `SECURITY_CENTER_PENTAGI_ENABLED` is a non-secret feature flag; keep it unset/false unless that integration is deliberately enabled and reviewed.

Do not configure `NEXORA_VOICE_PHONE_FIXTURE_TOKEN` in production; it is for dedicated phone/voice test fixtures. Do not copy a secret into `wrangler.jsonc`, Git, a build artifact, or a browser-facing `VITE_*` variable. Supabase Edge Function secrets (including Razorpay, Meta/WhatsApp, Resend webhook and other Edge-only credentials) remain configured in Supabase; they are not copied into the Worker unless the corresponding Node handler actually needs them.

The reviewed non-secret Supabase URL and `STUDIOFLOW_RUNTIME_TARGET=cloudflare` are already in `wrangler.jsonc`. The GitHub production build reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from **repository Actions variables**; keep these set to the same reviewed production URL and the project's public publishable key. The key is public browser configuration, not a service-role credential. Do not put it into `wrangler.jsonc`, workflow source or any `VITE_*` service-role field. Production SQL, migrations, and Supabase Edge Functions are not changed by this hosting cutover.

## Cloudflare plan capacity check

The Cloudflare zone overview currently shows `nexorasalon.online` on the **Free zone plan**. That badge is the domain/zone plan; it does not, by itself, prove which Workers compute plan is active. Check **Account → Workers plans** separately before deployment.

This Worker config sets `limits.cpu_ms=30000`, which requires the Workers **Paid / Standard** usage model. Cloudflare Workers Free is capped at 10 ms CPU per HTTP request; Cloudflare documents that heavier workloads such as authentication and server-side rendering commonly use 10–20 ms. StudioFlow uses Express routing, React storefront SSR and authenticated API handlers, so the 10 ms Free limit is not a safe production assumption. The Workers Paid plan starts at $5 USD/account/month and has a 30-second default CPU budget; this repo explicitly sets that 30-second budget. Do not remove the limit to force a Free-plan deployment. Review Cloudflare's [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [pricing](https://developers.cloudflare.com/workers/platform/pricing/) before enabling production traffic.

## Supabase Auth URL configuration

In **Supabase Dashboard → Authentication → URL Configuration** for project `zilwgiuiygqqardzutxi`, set:

- **Site URL:** `https://nexorasalon.online`
- **Additional Redirect URLs:** `https://nexorasalon.online/**`, `https://www.nexorasalon.online/**`

Keep any existing mobile deep-link callback URLs that the Android/iOS applications use. Add local development callbacks only if needed; do not remove other verified redirects as part of this cutover. Supabase Auth must continue using the same project and existing user/session data.

## Deployment and verification order

1. Confirm `CLOUDFLARE_API_TOKEN` is saved in the protected GitHub `production` environment.
2. Configure the verified Worker runtime secrets above in Cloudflare. In particular, do not activate production API routes without the shared Supabase service credential.
3. Review the apex and `www` DNS records for custom-domain conflicts, preserving mail and verification records.
4. Merge the reviewed PR only after CI and review pass.
5. Let the guarded Production workflow deploy the Worker and verify the exact commit.
6. Confirm Cloudflare shows both Custom Domains connected and that `https://nexorasalon.online/api/health` reports the deployed commit.
7. Complete the separate public/auth/storefront browser audit.
8. Update Supabase Auth Site URL and Additional Redirect URLs as above, then verify login, OTP, password-reset, Google OAuth, customer booking and published salon storefronts.
9. Keep the old hosting service and DNS targets intact until the new Worker passes the complete live smoke test. Do not apply database migrations as part of this hosting-only change.

**Not performed by this PR:** Cloudflare account secrets, DNS conflict resolution, Supabase Dashboard Auth URL changes, production deploy, or production SQL. Those require the account's protected credentials and a controlled first production cutover.
