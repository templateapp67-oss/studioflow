# Pre-launch backend security review — 2026-12-28

Scope: repository at commit `70996d7e18e93265e8a7ae9b94af1b8d0460ffc6`
(branch `arena/69167cfa-studioflow`). Review only — no code was changed by
this audit; every FAIL below ships with the smallest proposed fix.

Method: targeted greps over `src/`, `server/`, `api/`,
`supabase/functions/`, `supabase/migrations/`, deployment configs
(`vercel.json`, `wrangler.jsonc`, `supabase/config.toml`), plus a tracked-file
secret-pattern scan. Anything that lives only in a hosted dashboard
(Supabase Auth limits/expiry, Vercel/Cloudflare env values, Supabase pooler
settings) is marked **not verifiable from the repo** — those values are a
launch-gate checklist item, not something this review can PASS.

## Summary

| # | Item | Verdict |
|---|------|---------|
| 1 | XSS / CSP | **PASS** |
| 2 | Replay / idempotency | **FAIL** (narrow — money paths OK in effect) |
| 3 | Long-password DoS / body size | **FAIL** (narrow) |
| 4 | Rate limiting | **FAIL** (partial) |
| 5 | Secrets | **PASS** |
| 6 | Auth (tokens/JWT) | **FAIL** (partial) |
| 7 | Injection | **PASS** |
| 8 | Access rules (buckets/RLS) | **PASS** |
| 9 | Database (N+1, indexes, pool) | **PASS** (repo-verifiable parts) |
| 10 | Caching | **FAIL** (minor/perf) |
| 11 | Environments | **FAIL** (partial) |
| 12 | Timeouts / error handling | **FAIL** (narrow) |

---

## 1. XSS — PASS

Evidence:

- The only `dangerouslySetInnerHTML` uses are JSON-LD blocks with `<` escaped
  (`src/components/BodhiTreeWebsite.tsx:542`,
  `src/components/VogueNoirWebsite.tsx:356`) and one static-markup constant
  (`src/components/DeployPlatformHeaderLaneway.tsx:427` `MARKUP`, rendered at
  `:737`). No user/DB input reaches them.
- Owner-editable article HTML was removed as a class:
  `src/lib/journalRichText.ts:4-13` documents the old
  `dangerouslySetInnerHTML` sink; rendering now goes through React text nodes
  (`src/components/dermacure/JournalInlineText.tsx:15-24`).
- Email HTML is escaped at the sink (`server/staffInviteEmail.ts:53,142-157`,
  `supabase/functions/studioflow-payments/booking-receipts.ts:53,309`,
  `supabase/functions/studioflow-booking-invoices/index.ts:488-490`).
- SSR storefront escapes every interpolated meta value
  (`api/storefront.ts:234-242,356-373`).
- CSP is enforced, not report-only, in all three runtimes:
  `server/httpSecurityHeadersShared.js:108-147` (Express + Vercel middleware,
  `middleware.js:12-21`), `vercel.json:214`, `veda-sanjeevani/vercel.json:13`.
  `script-src` has no `'unsafe-inline'`/`'unsafe-eval'` and
  `script-src-attr 'none'` (`server/httpSecurityHeadersShared.js:120-121`);
  regression checks exist (`scripts/verify-webhook-security.mjs:186-188`).

Residual hardening (not a FAIL): `DeployPlatformHeaderLaneway.tsx:1758` and
`:1952` write `innerHTML` from `textContent`/internal log strings. Today the
inputs are static markup and a branch name sanitised to `[a-z0-9._/-]` by
`toBranch()` (`:1896`), so it is not exploitable — but the pattern would
become exploitable if either source ever becomes DB/user data. Prefer
`textContent`/`createElement` there when next touched.

## 2. Replay / duplicate requests — FAIL (narrow)

Money and booking paths are replay-safe in effect, but not via a required
client `Idempotency-Key` header:

- Booking create: server-enforced. Frontend generates a fingerprint-bound
  UUID (`src/components/customer/BookingFlow.tsx:269` demo, `:292` real);
  the RPC rejects a missing key and dedupes on
  `(customer_id, request_id)` with a payload fingerprint
  (`supabase/migrations/20261122065342_branch_scope_private_booking_guards.sql:44-51,71`).
- Booking payment order (`supabase/functions/studioflow-payments/index.ts:988`):
  existing order for the booking is reused (`:999-1003`), Razorpay `receipt`
  is derived from the booking id (`:1010`), and refunds carry a DB-issued
  idempotency key (`:120-129`). Residual race: two truly concurrent creates
  can both pass the lookup and both POST to Razorpay; the second registration
  fails closed (`:1019`), leaving one unpaid orphan order — no double charge.
- Subscription order: DB order row + single-claim RPC + receipt reconcile
  (`supabase/functions/studioflow-subscriptions/index.ts:3417-3550`).
- Recurring subscription: client UUID **required**
  (`supabase/functions/studioflow-subscriptions/index.ts:2823`), single-claim
  creation (`:2876`). Webhook replay is handled separately (signed raw body,
  durable event ledger, timestamp gates:
  `supabase/functions/studioflow-payments/index.ts:584-590`,
  `supabase/functions/nexora-whatsapp-webhook/index.ts:928-942`).

FAIL: the public demo-lead create treats the key as optional —
`server/nexoraDemoLead.ts:256-258` sets `null` when absent/invalid, and the
Edge store only collapses duplicates when a key is present
(`supabase/functions/submit-landing-lead/index.ts:353,381-385`). The first-party
UI does send one (`src/components/nexora-pricing/DemoProvider.tsx:38,134,154`),
but any direct caller can omit it and create duplicates (bounded by the
5-per-10-min rate limit, item 4).

Smallest fix: require the key in the schema and handler —

```ts
// server/httpValidation.ts — DEMO_LEAD_SCHEMA
idempotencyKey: s(64, { pattern: IDEMPOTENCY_PATTERN, required: true }),

// server/nexoraDemoLead.ts:256 — after computing idempotencyKey
if (!idempotencyKey) return fail(res, 400, 'Please submit the form again.', id);
```

and the mirror check in `supabase/functions/submit-landing-lead/index.ts:353`.
Generic owner/customer creates made directly via PostgREST have no idempotency
mechanism at all; that is inherent to the architecture and only partially
mitigated by unique constraints — accept or route money-adjacent creates
through RPCs (booking/payments already are).

## 3. Long-password DoS — FAIL (narrow)

No password hashing happens in this repo (no bcrypt/argon/scrypt/pbkdf2
anywhere); hashing is delegated to Supabase Auth. What the repo controls:

- Signup/recovery are capped **before** the Auth call: minimum 8 chars and
  ≤72 UTF-8 bytes (`src/lib/ownerSignupPassword.ts:9-10`,
  `src/components/AuthPage.tsx:324-325`).
- FAIL: the sign-in path has no cap — `signInWithPassword` is called directly
  (`src/components/AuthPage.tsx:353`), and a direct caller to the GoTrue REST
  API bypasses the UI checks entirely. `supabase/config.toml:109` sets only
  `minimum_password_length = 8`; no maximum is pinned in the repo.
- Body size is otherwise strong: Express global 256 KB
  (`server.ts:146`) plus per-route `strictBody` caps of 2–192 KB
  (`server.ts:286-751`), and bounded reads in most Edge Functions
  (e.g. `supabase/functions/submit-landing-lead/index.ts:269-281`,
  `supabase/functions/studioflow-subscriptions/index.ts:2099`
  `readBoundedRequestBody`, `supabase/functions/studioflow-payments/index.ts:50`).
- FAIL: three public/authenticated Edge Functions read unbounded bodies —
  `supabase/functions/studioflow-map-locations/index.ts:17` (`req.json()`),
  `supabase/functions/studioflow-campaign-whatsapp/index.ts:49`
  (`req.json()`, though after auth), and
  `supabase/functions/iron-ink-public/index.ts:19-20` (checks only the
  client-supplied `content-length`, then `request.json()` — chunked bodies
  bypass it).

Smallest fixes:

```ts
// src/components/AuthPage.tsx — before the signInWithPassword branch (≈L353)
if (new TextEncoder().encode(password).length > 72)
  throw new Error('Use a password of at most 72 bytes.');
```

```ts
// supabase/functions/iron-ink-public/index.ts:19-20 (same bounded-read pattern
// as submit-landing-lead) and studioflow-map-locations:17
const raw = await request.text();
if (raw.length > 32768) return json({ error: 'Request too large' }, 413);
const body = JSON.parse(raw);
```

Also confirm the deployed project's maximum password length / body limits in
the Supabase dashboard (not settable/verifiable from this repo alone).

## 4. Rate limiting — FAIL (partial)

Well covered: AI routes (`server.ts:201-207,320-632`), security center
(`server.ts:261-264`), client-error (`server.ts:277-278`), staff invite
(`server.ts:723-725`), booking deposit (`server.ts:750-751`), voice/Aarti/
Sarvam (internal limiters in `server/voiceConfig.ts:8`,
`server/openaiRealtimeVoice.ts:12`, `server/sarvamVoice.ts:15-16`,
`server/aartiSarvam.ts:23-25`), Edge Functions with verified-user budgets via
`protectSession` (`supabase/functions/_shared/sessionProtection.ts:14-40`,
callers in payments/subscriptions-adjacent functions), demo lead
(5/10 min fail-closed, `server/nexoraDemoLead.ts:32,117,270`), booking email
(5/600 s per user+booking, `server/bookingEmail.ts:19,80-86,189`), recovery
codes (per-IP distributed + per-account DB throttle,
`server/recoveryCodes.ts:158-187`), onboarding copy (distributed,
`server/onboardingCopy.ts:34-41`). The shared limiter fails closed in
production (`server/rateLimit.ts:208-211`).

Endpoints with **no** limiter found, login/OTP/signup first:

1. **Login / OTP verify / password reset / signup** — no app-level limiter.
   Calls go straight to Supabase Auth
   (`src/components/AuthPage.tsx:303` verifyOtp, `:353` signIn/signUp,
   `:557` resend, `:247` reset). The only in-repo evidence is
   `supabase/config.toml:115-117` (`sign_in_sign_ups = 25`,
   `token_verifications = 20`); whether the production project actually runs
   those values, and whether Auth CAPTCHA is on, **cannot be verified from
   the repo** — launch-gate dashboard check. The 60 s resend countdown is
   UI-only (`src/components/AuthPage.tsx:554`).
2. **Search** — there is no search endpoint: filtering is client-side over the
   loaded catalogue (`src/components/customer/exploreFilters.ts:7`). The
   underlying catalogue RPC is granted to `anon` with no throttle
   (`supabase/migrations/20261016085046_public_template_map_city.sql:9`) and
   is refetched every 30 s per client (item 10) — that, not search, is the
   abuse surface.
3. `POST /api/nexora-demo-leads` (`server.ts:302`, handler
   `server/nexoraDemoLeads.ts:116`) — manager-authenticated (AAL2 + role) but
   no limiter; `export` returns up to 5,000 rows (`:165`).
4. `GET /api/email-service-status` (`server.ts:716`) and
   `GET /api/staff-invite-status` (`server.ts:724`) — unauthenticated, return
   provider configured/from-address (`server/bookingEmail.ts:136-147`,
   `server/staffInviteEmail.ts:195-205`). Trivial cost, minor fingerprinting.
5. `GET /sitemap.xml` (`server.ts:230`) — no limiter (CDN-cached 300 s,
   `server/sitemap.ts:225`).
6. `create_booking` in `supabase/functions/iron-ink-public/index.ts:34-40` —
   enquiries have a DB trigger ceiling (5/10 min per IP, 60/10 min per site;
   `supabase/migrations/20261201150000_iron_ink_enquiry_rate_limit.sql:89`),
   bookings do not.
7. `supabase/functions/studioflow-map-locations/index.ts:17` — no per-IP
   limit; a global 1-per-1.2 s geocoder throttle plus DB caching
   (`supabase/migrations/20261016084936_cached_public_business_map_locations.sql:41`)
   bounds provider cost, but distinct keys still write DB rows.

Smallest fixes:

```ts
// server.ts:302 — mirror the staff-invite limiter (server.ts:723)
const demoLeadsAdminLimiter = rateLimit({ name: 'nexora-demo-leads-admin', windowMs: 60_000, max: 30 });
app.post("/api/nexora-demo-leads", strictBody(...), demoLeadsAdminLimiter, ...);

// server.ts:716,724 — reuse the read-only probe limiter pattern (server.ts:262)
app.get("/api/email-service-status", rateLimitLocalProbe({ name: 'email-status-probe', windowMs: 60_000, max: 60 }), emailStatusHandler);
```

For login/OTP: confirm + record the production Auth rate-limit and CAPTCHA
settings in the dashboard; there is no smaller in-repo code fix, because
callers can reach GoTrue directly regardless of UI throttling. For
Iron Ink bookings, extend the existing enquiry trigger pattern to
`ink_bookings.insert` (DB-level, bypass-proof).

## 5. Secrets — PASS

- `.env*` is ignored with only `.env.example` excepted (`.gitignore:7-8`);
  no `.env` file is tracked. Non-empty values in `.env.example` are benign
  defaults (ports, model names, public geocoder URL, from-address) — all
  credential variables are empty.
- Tracked-file pattern scan (AWS/GitHub/OpenAI/Razorpay/private-key/`sb_secret_`
  shapes) found only synthetic test fixtures: `scripts/verify-safe-logger.mjs:52`,
  `scripts/verify-studioflow-subscriptions-contract.mjs:43`,
  `scripts/verify-vercel-production-env.mjs:17`,
  `tests/securityCenter.test.mjs:130`. Gitleaks + Semgrep run in CI
  (`.github/workflows/security-scans.yml`).
- Browser code contains only the public publishable key by design
  (`src/lib/supabase.ts:17-18`, guarded by `src/lib/nexoraEnv.ts:42-56` which
  rejects `sb_secret_`/`service_role`-shaped browser keys). No service-role
  key, DB URL credential, or provider secret exists under `src/` (grep hits
  are the guard itself and a redactor, `src/lib/publishing.ts:34`).
- Server logging redacts credentials/PII centrally
  (`server/safeLogger.ts:52-81,124-130`, mirrored for Edge) and server code
  essentially never calls raw `console.*`.

## 6. Auth — FAIL (partial)

Passing parts:

- JWTs are **verified**, not merely decoded, on every server path:
  `server/supabaseAuth.ts:148-165` calls `/auth/v1/user` and only then reads
  claims (comment at `:164`); Edge Functions use
  `auth.getUser(token)` (e.g.
  `supabase/functions/studioflow-subscriptions/index.ts:2489`, after which the
  AAL decode at `:2533` is safe). The one decode-without-verify site is
  client-side routing state (`src/lib/useAuthSession.ts:13`) — it never
  authorises anything server-side. MFA/AAL2 is enforced in
  `requireVerifiedUser` (`server/supabaseAuth.ts:298-300`) and
  `supabase/config.toml:111-113`.
- There is no hand-rolled JWT secret to be weak: Supabase issues tokens
  (publishable-key model). The one app-owned signing secret (voice scope)
  requires ≥32 chars and uses HMAC-SHA256 with `timingSafeEqual`
  (`server/voiceScope.ts:23-35,47`).

FAIL parts:

- The refreshable session envelope (including refresh token) is stored in
  **localStorage**, i.e. readable by any successful same-origin script
  (`src/lib/supabase.ts:38-45`, `src/lib/authStorage.ts:10-15` — the tradeoff
  is documented in-repo). Your CSP (item 1) is the compensating control.
- Access-token expiry and refresh-token rotation/reuse settings are **not
  pinned anywhere in the repo** (`supabase/config.toml:108-117` covers only
  password minimum, MFA and rate limits) and cannot be verified from here.

Smallest fixes: (a) launch-gate checklist — confirm in the production
project: access-token expiry 3,600 s, refresh-token rotation enabled with a
short reuse interval, and record the values next to
`supabase/config.toml:108`; (b) medium-term, move sessions to HttpOnly
cookies behind a small server session proxy (the repo already documents why
this does not exist yet, `src/lib/authStorage.ts:5-8`). (a) is the launch
action; (b) is not a one-week change.

## 7. Injection — PASS

All data access is parameterised: Supabase query builder / RPC arguments
everywhere in `src/`, `server/`, `supabase/functions/`; the only raw `pg`
queries use `$1` placeholders (`server/securityCenter.mjs:216-218`,
`server/dnsWatch.mjs:27,34`). No Mongo/NoSQL exists. Dynamic SQL in
migrations is legacy-baseline code using `format('%L', …)` literals and
`USING` params (`supabase/migrations/20260928011007_nexora_owner_workspace_baseline_20260928.sql:368-375`).

Hardening note (not exploitable today): two PostgREST `.or()` filters
interpolate values into filter syntax —
`src/components/CustomerBookings.tsx:21` (cursor from DB rows) and
`supabase/functions/studioflow-payments/index.ts:963` (verified `auth.uid()`).
Both values are server-generated UUIDs/timestamps. Add a UUID-format assert
before interpolation if either site is next touched.

## 8. Access rules — PASS

- Private data buckets are `public=false` with owner-folder policies
  (e.g. `supabase/migrations/20261209010000_studioflow_booking_invoice_documents.sql:131-134`,
  `supabase/migrations/20261203093100_studioflow_subscription_lifecycle_documents.sql:234-236`).
- Public buckets exist by design for marketing imagery
  (`studioflow-media` `true` at
  `supabase/migrations/20261010012933_studioflow_storage_and_booking_status.sql:1`),
  but list/read/write policies still scope to the owner's folder
  (`:2-5`); object URLs are content-hash paths (`src/lib/supabase.ts:84-99`).
  Anyone holding a URL can fetch the image — acceptable for published salon
  photos; do not put non-public images in these buckets.
- The historical anon-wide read on `studioflow_websites` was closed:
  `supabase/migrations/20261121130001_public_storefront_view.sql:84` revokes
  anon `SELECT`, and
  `supabase/migrations/20261124095142_public_storefront_security_invoker.sql:20-28`
  revokes + drops the `using(true)` policy. `USING(true)` policies that
  remain are `service_role`-only (e.g.
  `supabase/migrations/20261118185200_create_tawk_api_backend.sql:171,183,195`),
  which is the correct pattern. No `DISABLE ROW LEVEL SECURITY` exists.
- Notes: `ink-references` intentionally allows anon uploads into any existing
  salon folder (mime/size capped,
  `supabase/migrations/20261113120946_template12_iron_ink.sql:294,309-313`) —
  anyone can fill that bucket; and `ink-logos` allows `image/svg+xml` in a
  public bucket (`:291`), so uploaded SVGs are served from the storage origin
  (script executes on the storage origin on direct view, not on your app
  origin). Low risk; remove SVG from the allowlist when convenient.

## 9. Database — PASS (repo-verifiable parts)

- Indexes: 389 `CREATE INDEX` statements across migrations, including the hot
  paths — bookings by owner/customer/calendar
  (`supabase/migrations/20261010012441_studioflow_secure_workspace_backend.sql:30-31`,
  `supabase/migrations/20261114115141_studioflow_branch_android_slots.sql:98`),
  idempotency unique indexes
  (`supabase/migrations/20261116040038_nexora_whatsapp_guest_booking.sql:9`).
  A live `EXPLAIN` audit is still recommended pre-launch; missing-index risk
  cannot be fully excluded from source alone.
- N+1: no unbounded query-in-loop pattern found in request paths. The loops
  that exist are bounded worker batches (invoice jobs claim ≤10,
  `supabase/functions/studioflow-booking-invoices/index.ts:580` loop;
  welcome jobs ≤5; campaign send does 3 RPCs per recipient
  `supabase/functions/studioflow-campaign-whatsapp/index.ts:72-88` — fine at
  claimed-batch size, worth watching if batches grow).
- Pool: the only app-owned pool is deliberately tiny and bounded —
  `max: 1`, `connectionTimeoutMillis: 2500`, statement/lock timeouts,
  `query_timeout: 3500` (`server/securityCenter.mjs:206-218`). The main
  database path goes through Supabase PostgREST/pooler, whose pool size and
  timeouts are **not in this repo** — verify in the dashboard (pooler mode,
  pool size vs. app concurrency, statement timeout) as a launch check.

## 10. Caching — FAIL (minor/perf)

Already cached well: Auth verification 60 s bounded cache
(`server/supabaseAuth.ts:126,182`), recovery-window 60 s (`:193,230`),
sitemap 300 s (`server/sitemap.ts:225`), published storefront edge cache
`s-maxage=30, stale-while-revalidate=60` (`api/storefront.ts:567`), hashed
assets immutable 1 year (`vercel.json` `/assets/(.*)`), map geocoding in DB
until the address hash changes (`supabase/migrations/20261016084936_cached_public_business_map_locations.sql:41-46`).

Read-every-request / too-often items, with proposed TTLs:

| What | Where | Today | Proposed TTL |
|------|-------|-------|--------------|
| Full customer catalogue RPC (all salons+templates) | `src/components/customer/useCustomerCatalog.ts:43` | every client refetches every 30 s (`:82`) + on focus + realtime | Drop poll to 5 min (realtime already push-invalides, `:81`); ideally HTTP-cache the RPC response 60 s |
| Catalogue GSTIN second RPC | `useCustomerCatalog.ts:58` | extra RPC on every catalogue load | Fold into catalogue RPC, or cache 5 min keyed by slug set |
| Edge `auth.getUser(token)` | every function via `protectSession` callers | uncached Auth round-trip per request | 60 s SHA-256-keyed cache per isolate, TTL = min(60 s, exp−now), mirroring `server/supabaseAuth.ts:126,182` |
| Promotion-plan check | `server/promotionPlanAccess.ts:21-32` | DB RPC on every AI-poster/copy call | 60 s per (user, feature) cache |
| Storefront SSR DB lookup | `api/storefront.ts:567` | edge cache 30 s | 120–300 s `s-maxage` + SWR if publish latency is acceptable |

Smallest fix (one line): `useCustomerCatalog.ts:82`
`setInterval(refresh,30000)` → `setInterval(refresh,300000)`.

## 11. Environments — FAIL (partial)

What is separate: CI has a genuinely isolated preview path — offline fixture
project (`https://studioflow-preview.invalid`,
`.github/workflows/cloudflare-preview.yml:30-32`) and an optional hosted
Supabase preview project that explicitly forbids the production ref
(`.github/workflows/supabase-preview.yml:63,94`). Production secrets are
injected per deployment (Vercel/Cloudflare env), never committed (item 5).
Test-mode Razorpay ledgers are separated from live inside the payments
schema. Preview-mode loopback-only audit is enforced
(`worker/index.ts:10,32`).

FAIL: application code hard-codes the **production** project as the fallback
in many places, so a build/deploy missing its env silently talks to prod:

- Browser: `src/lib/supabase.ts:17-24` (refs/keys also in
  `src/lib/nexoraEnv.ts:11-12`, `server/publicProjectIdentity.js:12`).
- Server defaults: `server/bookingEmail.ts:14-15`, `server/sitemap.ts:163-165`,
  `server/staffInviteEmail.ts:19-20`, `server/distributedRateLimit.ts:24`.
- `api/storefront.ts:32-36` ignores environment entirely and always reads the
  production project (deliberate for published-site SSR, but preview/staging
  storefronts therefore render prod data).
- `wrangler.jsonc:29-34` defines a single production var block; there are no
  `[env.preview]`/`[env.staging]` sections and no separate staging project
  is referenced anywhere in the repo.

Smallest fix: gate the fallbacks so they only apply in production, and let
non-prod fail fast:

```ts
// src/lib/supabase.ts:17-24 (pattern for the server defaults too)
const PROJECT_URL = import.meta.env.VITE_SUPABASE_URL
  || (import.meta.env.PROD ? 'https://<prod-host>' : '');
if (!PROJECT_URL) throw new Error('VITE_SUPABASE_URL is required outside production builds.');
```

```ts
// api/storefront.ts:35 — read env, prod fallback only when NODE_ENV=production
const SUPABASE_URL = process.env.SUPABASE_URL
  || (process.env.NODE_ENV === 'production' ? 'https://<prod-host>' : '');
```

Then add `[env.staging]`/`[env.preview]` var blocks (project URL only —
keys stay in `wrangler secret` per env) and provision a real staging
Supabase project with its own keys; until then, treat "staging" as
offline-fixture-only, which is what CI already does.

## 12. Timeouts / error handling — FAIL (narrow)

Strong baseline: the terminal Express handler never leaks stacks
(`server/httpSafety.ts:137-161`, generic 500 body); `safeOutboundFetch`
defaults to a 10 s timeout with redirects never followed
(`server/httpValidation.ts:226`); Razorpay provider calls 15 s
(`supabase/functions/studioflow-payments/index.ts:63`,
`supabase/functions/studioflow-subscriptions/index.ts:331`); Resend 12 s
(`supabase/functions/_shared/resendEmail.ts:281`); Meta Graph 15–20 s;
Auth verification 5 s (`server/supabaseAuth.ts:151`).

FAIL items:

1. Three Gemini calls have **no timeout**: generate-bio (`server.ts:389`),
   generate-promo-image (`server.ts:450`), generate-promo-copy
   (`server.ts:545`) — while their siblings are wrapped (`server.ts:332`
   8 s, `:599` 45 s, `:678` 20 s). A hung provider pins the request (and
   serverless invocation) indefinitely.
2. Unbounded fetch: WhatsApp payment lookup
   `supabase/functions/nexora-whatsapp-webhook/index.ts:998` has no
   `AbortSignal` (its neighbours at `:73,201,253` all do).
3. Error-message leaks to clients (no stack traces anywhere, but raw
   provider/DB messages):
   - `server.ts:491` — `error: err?.message` returned verbatim from
     `/api/generate-promo-image`.
   - `supabase/functions/studioflow-campaign-whatsapp/index.ts:64` —
     PostgREST `claimed.error.message` returned to the caller.
   - `supabase/functions/nexora-whatsapp-webhook/index.ts:1041` — returns
     `error.message` to the webhook caller (the code comment argues thrown
     messages on this path are crafted-safe; returning a fixed string +
     logging is still strictly better).

Smallest fixes:

```ts
// server.ts:389,450,545 — wrap like server.ts:332
const response = await withTimeout(ai.models.generateContent({ /* … */ }), 20_000, 'AI provider timeout');

// server.ts:491
error: "Failed to generate promotional image with AI.",

// supabase/functions/nexora-whatsapp-webhook/index.ts:998
{ headers: { Authorization: 'Bearer ' + config.token }, redirect: 'error', signal: AbortSignal.timeout(15_000) }
```

```ts
// supabase/functions/studioflow-campaign-whatsapp/index.ts:64
if (claimed.error) { safeLogger.error('campaign claim failed', claimed.error); return json({ error: 'Campaign could not be claimed.' }, 400); }
```

---

## Prioritised launch plan

### Must fix before launch

1. **12** — `server.ts:491` error leak; add `withTimeout` to the three
   unbounded Gemini calls (`server.ts:389,450,545`); add
   `AbortSignal.timeout(15_000)` at
   `supabase/functions/nexora-whatsapp-webhook/index.ts:998`. (~15 minutes)
2. **4 + 6 (ops checks)** — confirm and record in the production Supabase
   dashboard: Auth rate limits (sign-in/up, token verification, emails),
   Auth CAPTCHA on, access-token expiry 3,600 s, refresh-token rotation on
   with short reuse interval; confirm pooler mode/pool size/statement
   timeout (item 9). None of these are verifiable from the repo — this is
   the one true launch gate.
3. **3** — apply the 72-byte password cap on the sign-in path
   (`src/components/AuthPage.tsx:353`); bounded body reads in
   `iron-ink-public` (`:19-20`) and `studioflow-map-locations` (`:17`).
4. **2** — require `idempotencyKey` on the demo-lead create
   (`server/httpValidation.ts` schema + `server/nexoraDemoLead.ts:256` +
   `supabase/functions/submit-landing-lead/index.ts:353`).

### Can wait one week after launch

- **4** — limiter on `POST /api/nexora-demo-leads` (`server.ts:302`) and the
  two status GETs (`server.ts:716,724`); per-IP limit for
  `studioflow-map-locations`; DB ceiling for Iron Ink `create_booking`.
- **11** — gate production fallbacks to `NODE_ENV=production`
  (`src/lib/supabase.ts:17-24`, `api/storefront.ts:35`, server defaults);
  add Wrangler preview/staging env blocks; provision a real staging
  Supabase project or formally accept offline-fixture previews only.
- **10** — catalogue poll 30 s → 5 min (`useCustomerCatalog.ts:82`); Edge
  `getUser` 60 s cache; promotion-plan 60 s cache; storefront `s-maxage`
  30 s → 120–300 s.
- **6** — design the HttpOnly-cookie session proxy to replace localStorage
  tokens (`src/lib/authStorage.ts:5-15` documents the tradeoff).
- **1/7/8 hardening** — Laneway `innerHTML` → `textContent`;
  `.or()` interpolation UUID asserts; drop `image/svg+xml` from `ink-logos`;
  genericise the two remaining `error.message` returns
  (`studioflow-campaign-whatsapp/index.ts:64`,
  `nexora-whatsapp-webhook/index.ts:1041`).
- **9** — live `EXPLAIN` pass on the top catalogue/booking queries and a
  pooler sizing check under load.
