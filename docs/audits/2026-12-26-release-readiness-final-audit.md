# NEXORA Subscription Confirmation — release-readiness final audit (2026-12-26)

**Verdict: NO-GO for production release.** Local implementation and automated gates are clean, the parent migrations are applied in production, and the owner Expense Management issue `S12-P2-001` is closed. Provider-backed delivery, two-owner runtime isolation, browser engines and the hosted exact-SHA release gate remain unverified, and the release ledger disagrees with production history.

This audit is read-only apart from documentation and evidence files. No merge, production migration, production write, provider charge/delivery, Edge Function deployment, Worker deployment or pull request was performed.

## 1. Candidate identity and method

| Item | Value |
|---|---|
| Repository | `templateapp67-oss/studioflow` |
| Branch | `arena/ff1b3c47-studioflow` (active) |
| Base / head commit | `0ec4c3228c81ad5a6828c073ca2b4ddfabbbfbc8` |
| Worktree | clean at start; this audit adds documentation/evidence only |
| Local environment | sandbox Linux, Node v22.22.3, npm 10.9.8, `npm ci` lockfile install |
| Database access | Arena Supabase connector, **read-only** SELECTs against production project `zilwgiuiygqqardzutxi`; role/claim probes wrapped in `BEGIN … ROLLBACK` |
| Network | HTTPS egress only to GitHub/npm/PyPI; Razorpay, Resend, Meta, live Supabase REST and `nexorasalon.online` all unreachable (`curl` code `000`) |
| Browser | unavailable (Chromium fails on missing `libnspr4.so`; no apt packages) |

Machine-readable evidence:

- [`docs/testing/evidence/2026-12-26-local-verification-run.json`](../testing/evidence/2026-12-26-local-verification-run.json)
- [`docs/testing/evidence/2026-12-26-supabase-production-read-only.json`](../testing/evidence/2026-12-26-supabase-production-read-only.json)
- [`docs/testing/evidence/2026-12-26-provider-and-host-blocking-evidence.json`](../testing/evidence/2026-12-26-provider-and-host-blocking-evidence.json)
- Section 11 matrix: [`docs/testing/nexora-section11-test-matrix.md`](../testing/nexora-section11-test-matrix.md)

## 2. Gate results (exact)

| Gate | Result | Detail |
|---|---|---|
| `npm test` | **PASS** (exit 0) | 328 verification suites passed, 10 skipped, 0 failed; 483.7 s |
| Node test groups | **PASS** | 76/76, 32/32 (subscription webhook endpoint), 7/7 (recurring catalogue), 19/19 (voice), 6/6 (phone receptionist), 8/8 (NEXORA contracts), 2/2 (link reveal) |
| `npm run typecheck` | **PASS** (exit 0) | app + edge `tsc --noEmit` |
| `npm run build` | **PASS** | 3 302 modules, prerender, server bundle, storefront SSR |
| `git diff --check` | **PASS** (exit 0) | no whitespace/conflict errors |
| `release-gate-fixtures.mjs` | **PASS** | 29 scenarios |
| `verify-supabase-migration-history.mjs` | **PASS** | 329 local migration sources match the reviewed ledger |
| `verify-subscription-pending-migration-chain.mjs` | **PASS** | 6-migration chain applies and reapplies cleanly |
| `verify-production-schema-parity.mjs` | **BLOCKED** | exit 2, `SUPABASE_DB_URL` unset (deliberate cannot-verify) |
| `verify-supabase.mjs` | **BLOCKED** | disposable staging ref/key/DB URL unset |
| `verify-postgres-booking-concurrency.mjs` | **BLOCKED** | no disposable PostgreSQL |
| Playwright suites (6) | **BLOCKED** | no runnable browser; `PLAYWRIGHT_PACKAGE_ROOT`/`PREVIEW_URL` unset |
| `cloudflare-worker-smoke.mjs` | **PASS** | real local `workerd` via Wrangler 4.153.0; `/api/health` 200, local-audit header, SSR GET/HEAD/404 on loopback |
| `verify-cloudflare-live-contract.mjs` / `verify-cloudflare-startup.mjs` | **PASS** | Cloudflare-only production deploy, exact-SHA health wait, no Render deploy |
| Hosted exact-SHA checks | **BLOCKED** | no PR/run for this branch |

The 10 skips are prerequisite-gated, not passes: `verify-supabase`, `verify-booking-preview-browser`, `verify-live-seo-http`, `verify-nexora-interaction-responsiveness`, `verify-nexora-responsive-browser`, `verify-nexora-subscription-browser-e2e`, `verify-postgres-booking-concurrency`, `verify-preview-browser-e2e`, `verify-production-schema-parity`, `verify-qa-cross-browser`.

## 3. Issue closure — `S12-P2-001` (owner Expense Management)

The 2026-12-17 independent audit found the owner Expense UI present but the live database missing `public.studioflow_owner_expenses` and `studioflow_owner_has_expense_access()`. The task offered two resolutions; the **implementation option** is retained and now matches production.

Closed, with evidence in [`docs/nexora-expense-management.md`](../nexora-expense-management.md):

| Requirement | Evidence |
|---|---|
| Module/route | `OwnerWorkspace.tsx` mounts `OwnerExpensesPanel` for `active === 39 && actorRole === 'owner'`; all 14 templates expose the Expenses tool (`verify-owner-modules.mjs` PASS) |
| CRUD | Panel + `verify-owner-expenses-ui.tsx` PASS: create/edit/delete integer-paise records, owner-filtered, read-only history without entitlement, fail-closed when dependencies are missing |
| API/table integration | Supabase PostgREST on `studioflow_owner_expenses` under RLS; no separate Express/Edge surface by design; production read-only confirms table, RLS, owner policy, grants |
| Grow/Standard/Premium entitlement | `nexoraPlanEntitlements.ts` `expenses: [F, T, T, T]`; `nexoraPricing.ts` copy; live `plan_access` returns `lite: null`, `grow/standard/premium: included`; trigger `assert_plan_feature(owner,'expenses')`; RPC gate returns `false` for a non-owner |
| Owner approval provenance | `NEXORA-PLAN-ENTITLEMENTS-2026-11-07` for the published matrix; migration version `20261218135538` approved 2026-12-17 with `approved_source_sha256 = bc772140…518d25`, identical to the current file hash |

Residual limits are explicit: no receipts/GST/accounting, no browser walk-through in this sandbox, and no separate Edge test because the database is the security boundary.

## 4. Migration review — the three named files and the ledger drift

Naming note: the request refers to `20261214100000_subscription_order_status_lookup.sql`. No such file exists in this branch; `20261214100000` is the customer-identity migration, and the release registry alias for the order-status lookup is `20261214105000_subscription_order_status_lookup.sql`, whose applied successor is `20261218135530`.

Requested files and their actual production status (read-only ledger, 2026-12-26):

| Requested (release registry alias) | Applied production version | Evidence |
|---|---|---|
| `20261214100000_subscription_order_status_lookup.sql` (registry lists `20261214105000`) | `20261218135530` — 9 statements | version/name match; git blob `f0cd27fd…cfd39` equals local file and observed-ledger record |
| `20261214120000_subscription_activation_contract.sql` | `20261218135533` — 11 statements | git blob `e7c25d80…45dbf4` equals local file |
| `20261214180000_subscription_operational_alerts.sql` | `20261218135537` — 5 statements | git blob `7eb219b7…7adaa2` equals local file |
| (related) `20261214200000_studioflow_owner_expense_records.sql` | `20261218135538` — 17 statements | owner-approved source hash matches |

The archived originals under `supabase/reconciled-migrations/` hash to the sha256 values recorded in `restored-supabase-history.retimestamped_applied_migrations`. **No SQL is pending for these four; nothing was applied by this audit.**

Whole-chain parity: the repository contains **329** executable migration files and production records **329** applied versions, with **zero** versions in either direction missing. This is version-level parity; it does not by itself prove stored SQL text equality.

### 4.1 Confirmed ledger drift (release blocker for bookkeeping, not runtime)

`docs/integrations/release-pending-migrations.json` still lists four migrations as `pending_owner_review`, but the production history and live objects say they ran:

| Version | Name | Production ledger | Live object check |
|---|---|---|---|
| `20261217110000` | `staff_public_projection_and_owner_payroll` | applied, 17 statements | `public.staff_payroll_owner_staff()` present |
| `20261217120000` | `customer_profile_conflict_count_projection` | applied, 6 statements | `studioflow_android_private` schema/functions present |
| `20261217130000` | `studioflow_save_booking_message` | applied, 6 statements | `public.studioflow_save_booking_message()` present |
| `20261217140000` | `studioflow_whatsapp_booking_reminders` | applied, 37 statements | `public.studioflow_booking_whatsapp_reminders` + claim/finish/preference functions present |

Additionally, `20261221130000 salon_wa_hub` (51 statements) is applied and its `wa_*` tables exist, but it has no entry in `observed-production-migration-applications.json`.

**This review deliberately changed no status and claims no approval.** Marking those rows applied would imply an owner review that this audit cannot certify, and the live ledger row alone does not prove the reviewed SQL text is what executed. The release owner must confirm authorization, then reconcile the registry and the observed-ledger file together. A `review_2026_12_26` block with the raw observations has been added to the registry JSON without altering any status field.

## 5. Live read-only Supabase evidence (production `zilwgiuiygqqardzutxi`)

Verified present and correctly configured:

- `public.studioflow_owner_expenses`: RLS enabled, one `ALL` policy `owner_id = auth.uid()` + account-membership check, `anon` has no privilege, `authenticated` has select/insert/update/delete.
- `studioflow_owner_has_expense_access()` (SECURITY DEFINER, pinned `search_path`); `studioflow_commercial.assert_plan_feature` present.
- Subscription functions: `studioflow_subscription_order_status`, `studioflow_owner_billing`, `get_subscription_payment_receipt_context`, `queue_subscription_operational_alert` are SECURITY DEFINER with pinned `search_path`; `studioflow_activate_paid_subscription` is intentionally invoker-rights with a pinned `search_path` and `EXECUTE` granted only to `service_role`.
- `in_app_notifications`: in the `supabase_realtime` publication; owner-only SELECT and UPDATE (`read_at IS NULL`) policies.
- Storage: `subscription-invoices` private with **no** authenticated object policy (server/signed-URL only); `studioflow-media`/`salon-media` public reads with owner-scoped write policies.

Behavioural probes (inside `BEGIN … ROLLBACK`, no rows created):

| Probe | Result |
|---|---|
| Authenticated synthetic non-owner reads expenses | 0 rows |
| Same identity calls `studioflow_owner_has_expense_access()` | `false` |
| Same identity reads `in_app_notifications` | 0 rows |
| Same identity reads `storage.objects` in `subscription-invoices` | 0 objects |
| `anon` reads expenses | `ERROR 42501 permission denied` |

Not proven by these probes: two **real** owner accounts, Realtime socket delivery, signed-URL download, and revoked/expired session rejection. Those remain blocked (Section 6).

## 6. Two-owner RLS / Realtime / Storage and stale-session checks

| Check | Status | Why |
|---|---|---|
| Cross-tenant row visibility (configuration) | **PASS (live read-only)** | Policies and non-owner probes above |
| Two real owners A/B driving the UI and API | **BLOCKED** | Requires disposable authenticated owners; writing production identities is not authorized |
| Realtime inbox event delivery | **BLOCKED** | No WebSocket egress; no test session |
| Signed invoice download / storage isolation at runtime | **BLOCKED** | No live signed URL fetch; no owner session |
| Stale/revoked session rejection | **BLOCKED (live)** / **PASS (isolated)** | Endpoint and PGlite suites reject stale/revoked sessions; no live JWT mint/revoke |

## 7. Cloudflare Worker / hostname (replacing Render health and revision checks)

| Check | Status | Evidence |
|---|---|---|
| Worker config: name, custom domains apex + `www`, assets binding, Supabase URL | **PASS (static)** | `wrangler.jsonc`; `verify-cloudflare-live-contract.mjs` |
| Worker runtime boots and serves health/SSR on loopback | **PASS (local workerd)** | `cloudflare-worker-smoke.mjs`, Wrangler 4.153.0, health 200, `x-nexora-worker-audit: local`, SSR GET/HEAD/404 |
| Production deploy path is Cloudflare-only; Render removed from deploy | **PASS (static)** | `production.yml` assertions; "no longer deploys to Render" |
| `https://nexorasalon.online/api/health` reports the reviewed commit | **BLOCKED** | Host unreachable from sandbox; no authorized deploy in this session |
| TLS/DNS for apex + `www` custom domains | **BLOCKED** | Same egress restriction; only DNS resolution observed |

Transitional note: the required check identities `Render Preview CI` and `Render Bun verification` still exist in branch protection, but the workflows behind them validate the Cloudflare build or a local Node preview and deploy nothing to Render. Renaming them is a separate reviewed change; it is not a hosting dependency.

## 8. Provider-backed evidence

| Provider | Status | Exact blocker |
|---|---|---|
| Razorpay Test Mode checkout / webhook / refund / reconciliation | **BLOCKED** | No test-mode keys or webhook secret provided; `api.razorpay.com` unreachable; no authorized test payer |
| Resend test inbox / delivery webhook | **BLOCKED** | No `RESEND_API_KEY`, verified test sender, authorized recipient or delivery-webhook endpoint; `api.resend.com` unreachable |
| WhatsApp sandbox / approved template / authorized recipient | **BLOCKED** | No connected sandbox sender, approved template, authorized recipient or status callbacks; `graph.facebook.com` unreachable |

Offline contract suites for all three pass (`verify-razorpay-*`, `verify-resend-*`, `verify-nexora-whatsapp-*`, `verify-subscription-webhook-*`, `verify-provider-webhook-concurrency`), but mocks cannot certify delivery.

## 9. Section 01–12 status summary

- Sections 01–10: repository-local implementation and regression coverage pass as previously recorded (328 suites). This is not independent certification.
- Section 11: 35 rows — 20 PASS (isolated/local) and 15 BLOCKED; 0 product-assertion failures. Two of the PASS rows depend on historical browser evidence that could not be re-run.
- Section 12: independent full-application audit remains **incomplete** — no independent reviewer, no exhaustive route/role matrix, Chromium-only historical evidence, no assistive-technology audit.
- Issue accounting: baseline unique confirmed issues, deduplicated totals, P0–P3 distribution and independent verification counts remain **UNKNOWN** (no authoritative ledger). `S12-P2-001` is the one issue closed in this pass; the release-ledger drift in §4.1 is newly confirmed bookkeeping debt.

## 10. Go / No-Go

**NO-GO.** Rationale: mandatory provider delivery evidence, two-owner runtime isolation, browser-engine certification and hosted exact-SHA release checks are absent, and the release ledger disagrees with production history. Local correctness gates are green, which is necessary but not sufficient.

Exact remaining manual blockers (owner actions):

1. **Razorpay Test Mode run** — checkout, webhook capture, refund, reconciliation; capture provider IDs and redacted callbacks.
2. **Resend run** — test delivery to an authorized mailbox plus a captured delivery webhook.
3. **WhatsApp run** — sandbox sender, approved template, authorized recipient, delivery status callbacks.
4. **Two-owner isolation run** — disposable authenticated owners; Realtime inbox delivery, signed invoice download, cross-tenant denial, revoked/expired session rejection.
5. **Browser E2E run** — Playwright suites on a host with real browsers (confirmation, responsive, cross-browser, preview E2E, accessibility pass).
6. **Hosted release gate** — open a PR for this branch (authorization required; no merge implied) and record the exact-SHA CI/Cloudflare Preview/release-gate run.
7. **Cloudflare live host verification** — after an authorized deploy, confirm `/api/health` reports the exact commit and apex/`www` TLS/redirects behave.
8. **Release ledger reconciliation** — owner confirms authorization for the four already-applied `pending_owner_review` migrations and updates `release-pending-migrations.json` plus `observed-production-migration-applications.json` (including `salon_wa_hub`).

Exit criteria for GO: all eight above produce PASS evidence bound to the release commit, with no new confirmed P0/P1 defect and an independent reviewer sign-off. Until then this candidate is **not release-ready**.
