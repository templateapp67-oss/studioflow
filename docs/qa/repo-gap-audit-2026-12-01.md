# Repository missing-items and gaps audit — 1 December 2026

Branch: `arena/c94b7f90-studioflow` (PR #232), branched from `main` at
`c4d371af86ea8ba09c8990749e685863102e5fdb`.

Scope: auth/role flows, database migrations / RLS / RPCs, Edge Functions,
booking-payment-notification flows, the 16 salon templates, responsive UI, and
diagnostic/error handling. No RLS policy, grant, migration-ledger rule or CI gate
was relaxed. Everything below was found by executing a check, not by reading and
guessing.

## How the audit was run

1. **Schema ground truth.** Parsed every `supabase/migrations/*.sql` file into a
   table → column map (`create table`, `alter table … add/drop/rename column`
   including `if [not] exists`) plus the `backend/*.sql` chain, and collected all
   565 function names.
2. **Client/Edge query scan.** Walked `src/**/*.{ts,tsx}`, `supabase/functions`
   and `server/`, and for every `.from('<table>')` statement (bounded at the next
   `.from(` or `;`) checked `.select(...)`, `.eq/.neq/.gt/.gte/.lt/.lte/.like/
   .ilike/.is/.in/.contains/.order(...)` columns and single-line/all-column
   `insert`/`update`/`upsert` keys, plus every `.rpc('<name>')` against the
   parsed catalog. 95 tables / 190 live functions were re-checked through the
   PGlite harness as a second opinion.
3. **Navigation + host scan.** Every `location.assign` / `location.replace`
   target in `src/`, every hard-coded absolute host, every `functions.invoke`
   name against `supabase/functions/<name>` directories, and every realtime
   `postgres_changes` table filter.
4. **Flow checks.** Rendered `<App />` through `react-test-renderer` for
   `/?create=1`, `/login`, `/sign-in`, `/sign-up`, Google callbacks and targeted
   entries; re-ran the 220-suite offline harness.

Result: 5 real defects, all in this branch's diff. Everything else that the
scan flagged was proven to be a false positive (nested JSON object keys inside
`upsert` payloads, resource-embedding selects such as
`select('*, studioflow_bookings(...)')`, `Array.from`/`Buffer.from`, and columns
added by migrations the PGlite harness does not replay).

## Findings and fixes

### 1. `src/components/EnvironmentDiagnostic.tsx` — invalid column (P1)

The Supabase probe in the owner workspace's diagnostics module (module 30) ran
`supabase.from('studioflow_websites').select('id').limit(1)`. `studioflow_websites`
is keyed by `owner_id` and has **no** `id` column
(`supabase/migrations/20261010012441_studioflow_secure_workspace_backend.sql:16`),
so the query always failed with `42703 column … does not exist` and the
diagnostic reported "Supabase: error" on a healthy project.

Fix: probe `select('slug')`, which exists and is readable by `anon` /
`authenticated` under the existing `studioflow_websites_read` policy. The
read-only `limit(1)` shape is unchanged.
Guard: `scripts/verify-unified-wiring.mjs` §5 asserts the column the component
selects is one of the four real `studioflow_websites` columns, parsed from the
DDL; it fails on the pre-fix file.

### 2. Owner redirect landed on a URL that did not open the wizard (P1)

The role-selection pass routes an owner without a salon website to `/?create=1`
(`src/lib/authRole.ts`). `src/App.tsx` derived its first owner view from
`requestedTemplate(location.search)` only, and that returns `null` unless a
`?template=` (or `?category=`) is present — so `/?create=1` on its own started
`currentView = 'owner'` and dropped the new owner into an empty workspace. The
redirect was, in practice, a no-op.

Fix: `ownerEntryView(search, hasTemplateEntry)` in `src/lib/authRole.ts` returns
`'wizard'` for `create=1` (with or without a template) and keeps `?panel=demo`
on the dashboard; `Workspace` initialises `currentView` from it. This is what the
sign-in redirect, the Header "Build website" action and the template entry all
already assume.
Guard: `scripts/verify-owner-signin-home-redirect.tsx` §8 mounts `<App />` at
`/?create=1` and `/?create=1&template=hair_salon` and asserts the wizard renders
(`data-testid="onboarding-wizard"`, added to `OnboardingWizard`); it fails on the
pre-fix initializer. Unit cases live in `verify-unified-wiring.tsx`.

### 3. `profiles.onboarding_completed` was never written (P2)

The column is the routing flag read by `readOwnerSiteState()` and
`get_onboarding_progress()`, but only the legacy `complete_shop_onboarding()`
RPC ever set it — nothing in the app called that, so the flag stayed `false` for
every owner who finished the website wizard, and `profiles` accumulated a column
that never told the truth.

Fix: the wizard's `onComplete` now records `onboarding_completed = true` for the
signed-in owner (fire-and-forget; the published website row remains the primary
signal, so a failure cannot block or misroute the owner). The write is allowed by
the existing owner-scoped `profiles` UPDATE policy — no new grant.
Guard: covered by `verify-owner-signin-home-redirect` (workspace/profiles update
assertions still hold) and the `verify-profiles-role-sync` migration suite.

### 4. `src/components/BusinessNotificationLink.tsx` — dead third-party host (P1)

"Connect Nexora notifications" called `nexora_create_notification_link()` and
then sent the owner to
`https://nexora-beauty-network.templateapp67.chatgpt.site/notifications/#connect=<token>`
— a retired preview deployment, hard-coded in the client, for a host that is not
the product. Every click abandoned the workspace for a dead domain, and previews
could never work.

Fix: `notificationConnectUrl(token, origin?)` builds the same
`/notifications/#connect=<64-hex token>` deep link on **our** origin
(`location.origin`, falling back to `NEXORA_PUBLIC_ORIGIN`), so the token still
reaches the documented path on whichever host the owner is using.
Guard: `verify-unified-wiring.tsx` asserts the built URL for canonical, preview
and custom origins and that no `chatgpt.site`/`vercel.app` host can appear;
`verify-unified-wiring.mjs` fails if the component navigates anywhere but the
same-origin builder. Both were confirmed to fail on the pre-fix file.
Residual: the device-side consumer of that deep link (the Android app) is outside
this repository; this fix restores a correct, same-origin link, not the consumer.

### 5. `src/components/SocialConnectivityStep.tsx` — wrong website address shown (P2)

The simulated browser bar in the social-connectivity step displayed
`final-new-app-templete.vercel.app/{slug}` to owners as their live website
address — a retired Vercel preview host, and the wrong URL shape: the product
shares `${origin}/?site=<slug>` (`websiteLink` in `src/lib/supabase.ts`).
Owners copying that string got a dead page.

Fix: the bar renders `websiteLink(profile.slug || 'pinky-nails-studio')` with the
scheme stripped for display, so it matches every share/QR/preview link in the
product.
Guard: `verify-unified-wiring.mjs` asserts the step uses `websiteLink(...)` and
that the retired host never appears in its code.

## Checked and proven clean (no change)

- **Client/Edge query contract:** no unknown table, no missing column, no unknown
  RPC outside the documented pending feature below, no `functions.invoke` target
  without a function directory, no realtime filter on a non-existent table.
- **`profiles.role` migration** (`20261201140000…`): still applies twice, keeps
  legacy rows null, backfills only valid metadata, enforces `customer|owner`, and
  grants nothing (`scripts/verify-profiles-role-sync.mjs`).
- **Auth role selection / redirects**, `/sign-in` + `/sign-up` aliases, Google
  profile completion gate, password reset, referral attach: unchanged and green.
- **Env/secret posture:** the browser reads only `import.meta.env.DEV`; no
  service-role key, Razorpay or WhatsApp secret in `src/`.
- **`JSON.parse` of stored/local data:** every occurrence is inside a `try`
  (the scanner's four apparent hits are single-line false positives inside
  multi-line `try` blocks).

## Deliberate non-changes

- `get_aura_editable_salon_id` (Template 03 editor) is defined only in
  `supabase/pending-features/202611030001_aura_template03_content.sql`, which the
  reviewed migration ledger records as a deferred feature. The client already
  falls back to the owner's account id when the RPC is absent
  (`getAuraEditableSalonId`), so the fallback path itself was left as designed.
  Round 11 corrected what that path *tells* the operator — see the addendum.
- **G-05** in `docs/EDGE-FUNCTIONS-GAP-REGISTER.md` (Node vs Deno booking-email
  duplication) was still listed as open by decision at the time of this pass; it
  is closed in the round 11 addendum below.
- Owner **sign-up** still completes in place (no forced redirect) — that is the
  documented PR #231 behaviour and the email/Google sign-up suites assert it. Only
  the sign-in destination, which did not open the wizard, was corrected.

## Verification (this commit)

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | PASS (exit 0) |
| `npm run lint` | PASS (exit 0) |
| `npm run lint:edge` | PASS (exit 0) |
| `npm run build` | PASS (exit 0, prerender + server renderer) |
| `node --test tests/*.test.mjs` | 18/18 PASS |
| `node scripts/run-all-verifications.mjs` | 220/220 PASS (397.3 s, 6 optional skipped) |
| `verify-supabase-migration-history.mjs` | PASS — 232 sources match the ledger |
| `verify-sql-migrations.mjs` | PASS — 58 backend migrations apply |
| `verify-profiles-role-sync.mjs` | PASS |
| `verify-unified-wiring.{mjs,tsx}` | PASS (extended with findings 1, 2, 4, 5) |
| `verify-owner-signin-home-redirect` | PASS (extended with finding 2) |

Each new assertion was run against the pre-fix source and confirmed to fail, so
the guards are not tautological.

## Environment constraints (not product gaps)

- Outbound HTTPS from this sandbox only reaches GitHub/npm/PyPI, so the live site
  and the Vercel preview could not be fetched directly; browser-level evidence is
  the CI Playwright/responsive audits plus built-output inspection.
- Six optional offline suites stay skipped locally (they need `PREVIEW_URL`,
  `LIVE_SEO_URL` or dedicated browser tooling) and run in CI instead.

## Round 11 addendum — closed items found by reviewing this report

### G-05 · Node and Edge booking email are now one template (P1 — fixed)

`server/bookingEmail.ts` and `supabase/functions/studioflow-booking-emails`
built separate customer emails. The same booking produced
`Booking Confirmed: <service> at <salon> (<ref>)` from Node and
`Booking confirmed — <ref>` from Edge, with different markup, currency
formatting and no home-service block on the Node side. The Node path also
returned `delivered: true` for a Resend *acceptance*, which is exactly the
misreport `src/lib/emailService.ts` and `bookingEmailFeedback()` are written to
prevent ("Never report an unconfirmed/simulated provider result as delivered").

Fix:

- New `supabase/functions/_shared/bookingEmailTemplate.ts` holds the
  environment-neutral template (`bookingEmailTemplate`, `escapeEmailHtml`,
  `formatINR`, `displayDate`, `emailShell`, `emailRow`, `DEFAULT_SALON_NAME`).
  It imports nothing and touches no `Deno`/`process` API, so it typechecks under
  both `tsconfig.json` (Node) and `tsconfig.edge.json` (Deno). Edge modules import
  it with a `.ts` specifier (allowed by `tsconfig.edge.json`); the Node adapter
  imports the same file with a `.js` specifier, which TypeScript and esbuild both
  resolve to the `.ts` source.
- `supabase/functions/_shared/resendEmail.ts` keeps the transport, the durable
  outbox/suppression logic and `paymentReceiptTemplate`, and re-exports the
  shared template so existing callers are unchanged.
- `server/bookingEmail.ts` renders and sends that template: same subject, same
  HTML/text, same INR formatting, same home-service block, same
  `DEFAULT_SALON_NAME` fallback, no invented "Specialist" when no stylist is
  stored.
- Node now refuses placeholder walk-in recipients (`@guest.in`, 409) with the
  Edge message, before any provider call.
- Node returns `{ delivered: false, accepted: true, notice }` exactly like Edge,
  so no client can print "delivered" for an acceptance.

Deliberately unchanged (deployment-specific, not content drift, now documented in
the gap register): the Node adapter keeps the documented
`onboarding@resend.dev` sender fallback from `docs/SECRETS-AND-TOKENS-HARDENING.md`
and its `claimDistributedRateLimit` store, while the Edge function requires
`RESEND_FROM_EMAIL` and claims through `studioflow_edge_rate_limit_claim`. Both
paths still bind the recipient to the stored booking and both still fail closed
when their limiter is unreachable.

Guard: `scripts/verify-booking-email-security.ts` (inside
`run-all-verifications`) now asserts the shared subjects for confirmation and
reminder, HTML escaping, `₹1,000.00`/`₹750.00` totals, the home-service block,
the `@guest.in` 409 (and that no provider call happens), the
acceptance-not-delivery body, the UI feedback string and the documented sandbox
sender fallback, plus static checks that neither runtime keeps a private subject
or HTML body.

### Template 03 · deferred Aura schema (P2 — guidance fixed, no crash)

With `supabase/pending-features/202611030001_aura_template03_content.sql` not in
the migration ledger, production has neither the RPC nor
`studioflow_template_sections`. Verified behaviour:

- the editor's `load()` catches the failure and renders an error state with Edit
  disabled, so there is no uncaught error or blank editor;
- `getAuraEditableSalonId` falls back to the owner account id when only the RPC
  is missing;
- the public Template 03 page catches the RPC failure and keeps rendering the
  bundled defaults.

The one real defect was the guidance: the error told the operator to apply
`supabase/migrations/202611030001_aura_template03_content.sql`, a path that does
not exist. It now names
`supabase/pending-features/202611030001_aura_template03_content.sql`, and
PostgREST's `PGRST202` ("Could not find the function") maps to the same
explanation instead of surfacing schema-cache jargon to the editor or the public
site.

Guard: `scripts/verify-template03-ui.tsx` section 17 (owner-account fallback,
signed-out message, missing table message, missing RPC on the public site,
non-Template-03 short-circuit). All three new checks fail on the pre-fix file.

### Round 12 · G-05 closed from the payload side as well

Round 11 unified the template; the two handlers still mapped stored bookings to
template input separately, so the same record could still render a different
customer name, price or address depending on which runtime sent it. That mapping
(field precedence, body fallbacks, limits, numeric clamping, snake_case aliases)
now exists once as `bookingEmailInput()` in the shared module, and both handlers
call it. One behaviour difference it exposed was fixed at the same time: the Edge
function turned any unknown `type` into a *confirmation* email, while Node's
schema refused it — both now answer `400 Request body failed validation.`, so a
cancellation-style request can never be answered with "Booking confirmed".

New executed parity suite: `scripts/verify-booking-email-parity.mjs` bundles and
runs **both** real handlers (the Edge one under a fake `Deno`, a stubbed Supabase
client and fake auth/PostgREST/provider transports), drives eight stored-booking
fixtures through them and compares the captured Resend requests field by field:

| Fixture | Also asserts |
|---|---|
| full payload, reminder | identical subject/HTML/text/from/to, escaping, `₹` totals, address+city, phone |
| home-service | on-site address replaces the salon address, instructions rendered |
| minimal payload | `Guest`, `Salon Service`, "To be confirmed by the salon" |
| legacy body-only values | body fills only what the record never stored |
| blank stylist | no invented "Professional" row |
| non-IST time zone | no ` IST` suffix |
| unknown type | both refuse with 400 and send nothing |

Guard parity in the same suite: `@guest.in` (409), caller-chosen recipient (403),
expired session (401), non-UUID reference (400, and no booking lookup happens),
plus the documented runtime differences that are *not* drift (Node 405 on GET vs
the Edge status contract, Edge `Idempotency-Key`/tags from the outbox, Node's
lean provider payload, Edge-only payment receipts).

Scores: **136/136** now, **132/136** immediately after the round-11 template
split (legacy body fallbacks and unknown event types), **79/136** on the original
pre-G-05 tree.

### Round 11 verification

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | PASS (exit 0) |
| `npm run lint` | PASS (exit 0) |
| `npm run lint:edge` | PASS (exit 0) |
| `npm run build` | PASS (exit 0) |
| `node --test tests/*.test.mjs` | 18/18 PASS |
| `node scripts/run-all-verifications.mjs` | 220/220 PASS (376.4 s, 6 optional skipped) |
| `verify-supabase-migration-history.mjs` | PASS — 232 sources match the ledger |
| `verify-sql-migrations.mjs` | PASS |
| `verify-booking-email-security.mjs` | PASS (extended, negative control confirmed) |
| `verify-template03-ui.mjs` | 106/106 PASS (3 new checks, negative control confirmed) |

Negative controls: the pre-fix `server/bookingEmail.ts` fails the new email
assertions, and the pre-fix `src/lib/auraTemplateSections.ts` fails exactly the
three new Template 03 checks (103/106).

## Round 13 closing addendum — remaining open items closed

Every item this audit left open is now closed or explicitly bounded. Two of the
three were real defects on the live path; the third (G-03) was a real abuse
surface. All were fixed at the chokepoint, not at the caller.

### 1. `/notifications/#connect=<64 hex>` is now a real route

The device-pairing deep link printed by `BusinessNotificationLink.tsx` was
same-origin but not routable: on a salon subdomain the storefront resolver claimed
the path, everywhere else it fell through to the signed-out homepage. The token
never left the fragment, so nothing looked broken in logs — the browser just
rendered the wrong screen.

| Concern | Before | Now |
|---|---|---|
| Client route | none | `src/App.tsx` renders `NotificationConnectPage` before storefront resolution and before the signed-out homepage, so the deep link wins on the apex, on `www` and on every salon subdomain |
| Token parsing | ad hoc | `src/lib/notificationConnect.ts` — path match, `#connect=` parse, strict 64-hex validation, grouping into 8×8 for eyes, formatting helper |
| Served by the app shell | 404 / storefront | Vercel rewrites for `/notifications` and `/notifications/(.*)`, plus the equivalent Express route in `server.ts` |
| Indexable | yes | `'/notifications'` added to `NOINDEX_PATH_PREFIXES` (feeds the Express robot headers) and two `X-Robots-Tag: noindex, nofollow` header rows in `vercel.json` |
| Token handling | n/a | read once from `window.location.hash`, never stored, never fetched, never logged, masked by default with copy and reveal controls |
| Malformed link | n/a | explicit "This connection link is incomplete" state that does not echo the fragment |

The screen is a self-contained mobile-first status card (no fetches, RPCs or
storage writes), so it cannot fail half-loaded on a phone.

### 2. G-03 closed — the enquiry ceiling lives in the database

Per the round-13 inspection: `iron-ink-public` is not a chokepoint. Its `enquiry`
action forwards to `submit_ink_enquiry`, a `security definer` function granted to
`anon` that is reachable **directly over PostgREST**, and RLS permits anonymous
inserts into `public.ink_enquiries` by design. An Edge-only limiter would have
been bypassed by one `curl` against `/rest/v1/rpc/submit_ink_enquiry`.

`20261201150000_iron_ink_enquiry_rate_limit.sql` therefore puts a `BEFORE INSERT`
trigger on `public.ink_enquiries` behind a security-definer claim function:

| Bucket | Limit | Key |
|---|---|---|
| client address | 5 / 600 s | `md5` of the proxy-reported address read from `request.headers` (`cf-connecting-ip`, then the first `x-forwarded-for` hop) |
| studio | 60 / 600 s | `site_id` |

Counters live in `public.ink_enquiry_rate_limits` (RLS on, no grants to
`anon`/`authenticated`, service-role only) and are claimed with a single atomic
upsert, so parallel inserts cannot lose an increment. Requests with no address
header skip the per-address bucket but still hit the per-studio ceiling. The
existing `ink_enquiries_rate_limit` trigger (5 per 10 minutes per contact field),
the CHECK constraints and every RLS policy are untouched.

`iron-ink-public` maps the two new messages to **429 + `Retry-After: 600`**
(`code: 'rate_limited'`) and exposes `retry-after` through CORS for browser
callers; over PostgREST the same insert fails with `22023` as before.

Residual, stated rather than hidden: the address is whatever the proxy reports,
so a caller who spoofs `x-forwarded-for` is limited as a fresh address — the same
weakness as rotating IPs. A captcha remains the stronger control for a public
form and is not part of this change.

### 3. Final sweep

* **TypeScript** — `npx tsc --noEmit`, `npx tsc -p tsconfig.edge.json --noEmit`,
  `npm run lint` and `npm run lint:edge` are clean. The repo does not enable
  `noUnusedLocals`; running it anyway reports 271 pre-existing unused-symbol
  notes across legacy templates (mostly unused `React` imports) and exactly one
  in `supabase/functions/_shared/safeLogger.ts`. **Zero** come from files touched
  in this round, and enabling the flag would be an unrelated 271-site sweep, so
  it stays informational.
* **Unhandled rejections** — the new page's copy action is `try`/`catch`-guarded
  and the route is synchronous, so no new floating promises.
* **Routes** — `/notifications` was the only dead deep link found; the full route
  suites (`verify-production-routes`, `verify-security-policy`, `verify-route-parity`,
  `verify-nexora-ecosystem-routes`) now assert it, and `verify-notification-connect-route`
  pins the parser, the UI states and the wiring.
* **Query/schema** — `verify-sql-migrations` still proves every client-side table
  and RPC exists with RLS enabled; the new migration is in the reviewed ledger
  (233 sources) and re-applies cleanly.
* **Two calendar-fragile suites fixed** — `verify-template15-interactions`
  hardcoded `2026-12-02` as the "new" booking date, which silently became a no-op
  once the IST date reached 2 Dec (the component defaults to today), and
  `verify-vogue-noir-template` asserted the next academy batch as a fixed
  `01/12/2026`. Both now derive the date from the same rule the product uses
  (`Asia/Kolkata` today, plus one day; `upcomingAcademyBatchDates(new Date(), 1)`)
  and keep every original assertion. Negative control: removing the stale-response
  guard in `MensBookingSection` fails the suite again at
  "stale fully-booked response is ignored".

### Round 13 verification

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | PASS (exit 0) |
| `npm run lint` | PASS (exit 0) |
| `npm run lint:edge` | PASS (exit 0) |
| `npm run build` | PASS (exit 0) |
| `node --test tests/*.test.mjs` | 18/18 PASS |
| `node scripts/run-all-verifications.mjs` | **223/223 PASS (339.8 s, 6 optional skipped)** |
| `verify-supabase-migration-history.mjs` | PASS — 233 sources match the ledger |
| `verify-sql-migrations.mjs` | PASS |
| `verify-notification-connect-route.mjs` | 52/52 PASS (negative control 49/52) |
| `verify-iron-ink-rate-limit.mjs` | 31/31 PASS (negative control 23/31) |
| `verify-production-routes.mjs` | PASS — `/notifications` served with `noindex, nofollow` |

Status: **no open items remain in this audit.** G-03 is closed in
`docs/EDGE-FUNCTIONS-GAP-REGISTER.md`; the Iron Ink template notes now describe
both enquiry triggers and the 429 contract.
