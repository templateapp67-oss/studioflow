# StudioFlow production hosting — Cloudflare Workers

**Target:** `nexora-studioflow-production`  
**Canonical origin:** `https://nexorasalon.online`  
**Aliases:** `https://www.nexorasalon.online`  
**Supabase production project:** `zilwgiuiygqqardzutxi`

This migration replaces the retired Render production deployment with one Cloudflare Worker. The existing Vite/Express application remains the application runtime; `cloudflare:node` adapts its Node HTTP server to the Workers request handler, while the `ASSETS` binding serves the generated `dist/` files. The CJS renderer and Node server bundle are excluded from public static assets. The asset binding uses `html_handling: "none"` deliberately: Express chooses the exact HTML file for each app route (`/staff/accept`, `/notifications`, `/pricing`, etc.), and Cloudflare must return that file without rewriting the browser URL. The root path is explicitly mapped to `/index.html`. The binding uses a fixed HTTPS origin even when the local Node adapter passes an absolute HTTP loopback URL; no public canonical-host redirect is disabled. Wrangler 4.44.0 supports compatibility date 2025-10-11, so the deployed config uses that same date instead of silently falling back in local CI.

## Retired hosting and transitional CI identities

The production workflow deploys only to Cloudflare. The primary workflows and required-check manifest now use Cloudflare Bun Verification and Cloudflare Preview CI. Three legacy job-name aliases remain temporarily to satisfy the reviewed base gate and any repository rules requiring the previous exact job names; they fail unless the corresponding primary job succeeds. No Render deployment is performed. The repository administrator must update the actual ruleset to the new required-check manifest after reviewing the transition; remove aliases only once the new base and ruleset no longer require them. Historical run names and workflow file paths are unchanged.

The separate Cloudflare Git integration for the older `studioflow` Worker must be disconnected (including preview builds) so it does not try to deploy this repository to the wrong Worker. GitHub Actions remains the only production deployment path.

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

The selected deployment plan is **Workers Free ($0)**. The Wrangler configuration deliberately does not request a custom CPU budget. Workers Free allows 100,000 Worker requests/day and 10 ms CPU per invocation. It is not sufficient to remove a paid-only configuration setting: the existing Express runtime and dynamic storefront SSR still require real Free-plan CPU and error-rate validation before binding production domains. Preserve all application security middleware, rate limits, migration approval and exact-commit checks. Do not treat a local smoke test or successful bundle as evidence that production SSR/API traffic fits the Free quota. If measured routes exceed the free CPU ceiling (error 1102), keep production cutover blocked and move or optimize those routes rather than upgrading the plan without approval. See [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).

The Worker-only asset preparation step also restores the Node stream modules in locked iconv-lite 0.4.24 before Wrangler bundles Express (upstream issue [#9309](https://github.com/cloudflare/workers-sdk/issues/9309)). The lockfile and body-parser behavior remain unchanged. Local runtime smoke checks must pass on the exact head. Wrangler local mode infers the custom-domain hostname from routes and can rewrite the canonical HTTP-to-HTTPS redirect back to loopback. CI therefore uses HTTPS with a generated, one-run loopback certificate and verifies that certificate explicitly, rather than disabling canonical redirects or TLS verification. The hosted audit remains separate and must check the real public certificate and commit.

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
