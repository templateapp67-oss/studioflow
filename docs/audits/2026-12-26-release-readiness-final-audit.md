# NEXORA Subscription Confirmation — release-readiness final audit (2026-12-26)

> **2026-12-28 evening release authorization:** non-author review by `vijaysharma55` was submitted on source revision `4a452c6`; the review-triggered [Release Gate](https://github.com/templateapp67-oss/studioflow/actions/runs/52298284081) passed. The owner explicitly authorized the exact revoked-session guard migration for protected Production release. A fresh read-only production query still showed 337 applied migrations, zero instances of the guard migration, and no guard function. This authorizes only the reviewed security fix, not the unverified subscription/WhatsApp provider flows or full product launch. Deployment and live two-owner proof remain pending; the overall NO-GO verdict is unchanged.

> **2026-12-28 update (supersedes the earlier candidate snapshots below):** production records **337** applied versions and this branch now holds **338** local executable sources — the 2026-12-28 main sync added `20261222100000_customer_profile_verified_hydration` (5 statements, already applied). The observed ledger holds **54** entries and the pending ledger exactly one: `20261227181932_studioflow_revoked_session_guard.sql`. Branch head `b51d82f` (merge of main `9d970398`) is green on every hosted workflow (CI 52238734055, Cloudflare Preview CI 52238734646, Release gate 52238734094 PASS/0 blockers, Supabase Preview 52238734059, Security scans, dependency audit, Cloudflare Bun). Live `/api/health` on apex and `www` reports `afd3479…` — the deployed main line, not this PR. Read-only production counts are unchanged on the provider side: Resend 73 delivery webhooks/13 delivered receipts, **0 subscription orders**, **0 WhatsApp rows**, revoked-session guard absent. Approvals to apply the guard and to deploy the PR were not supplied, so both remain blocked. Evidence: [`2026-12-28-live-proof-attempt.json`](../testing/evidence/2026-12-28-live-proof-attempt.json).


**Verdict: NO-GO for production release.** Local and hosted gates are green on the merge commit `b51d82f463da16d99fd23f02f7bf6269a1b2b1a0` (CI, Cloudflare Preview CI, Security scans, dependency audit, Cloudflare Bun, Supabase Preview and Release gate all conclude success), the parent migrations are applied, `S12-P2-001` is closed, both release ledgers are reconciled and the four legacy migrations carry owner attestation from the PR #388 merge. What keeps the verdict at **NO-GO** is live behaviour, not code: the Razorpay **subscription** checkout has never run (0 orders, 0 refunds, 0 webhook events), WhatsApp has never sent a message (0 rows in every WhatsApp table), the revoked-session guard that this PR adds is not deployed, and the live host serves `main 24cf831f`, not this PR. Each requires an owner-run provider action or an authorized production deploy.

This audit is read-only apart from documentation and evidence files. This session **opened PR #389 and ran its hosted CI** (explicitly authorized in the task) but performed no merge, production migration, production write, provider charge/delivery, Edge Function deployment or Worker deployment.

## 1. Candidate identity and method

| Item | Value |
|---|---|
| Repository | `templateapp67-oss/studioflow` |
| Branch | `arena/ff1b3c47-studioflow` (active) |
| Base commit | `0ec4c3228c81ad5a6828c073ca2b4ddfabbbfbc8` (`main`) |
| Audited head | `b51d82f463da16d99fd23f02f7bf6269a1b2b1a0` (merge of `main` `9d970398`; adds `20261222100000` and keeps the reconciled ledgers) |
| Pull request | [#389](https://github.com/templateapp67-oss/studioflow/pull/389) — **open, unmerged**, target `main` |
| Worktree | clean at each commit; changes are documentation, evidence and migration-ledger records only |
| Local environment | sandbox Linux, Node v22.22.3, npm 10.9.8, `npm ci` lockfile install |
| Database access | Arena Supabase connector, **read-only** SELECTs against production project `zilwgiuiygqqardzutxi`; role/claim probes wrapped in `BEGIN … ROLLBACK` |
| Network | HTTPS egress only to GitHub/npm/PyPI; Razorpay, Resend, Meta, live Supabase REST and `nexorasalon.online` all unreachable (`curl` code `000`) |
| Browser (sandbox) | unavailable (Chromium fails on missing `libnspr4.so`; no apt packages) |
| Browser (hosted) | **PASS** — `ubuntu-24.04` runner, Playwright 1.65.1, Chromium + Firefox + WebKit installed with OS dependencies and executed against the exact commit |

Machine-readable evidence:

- [`docs/testing/evidence/2026-12-26-local-verification-run.json`](../testing/evidence/2026-12-26-local-verification-run.json)
- [`docs/testing/evidence/2026-12-26-supabase-production-read-only.json`](../testing/evidence/2026-12-26-supabase-production-read-only.json)
- [`docs/testing/evidence/2026-12-26-provider-and-host-blocking-evidence.json`](../testing/evidence/2026-12-26-provider-and-host-blocking-evidence.json)
- [`docs/testing/evidence/2026-12-26-hosted-ci-pr389.json`](../testing/evidence/2026-12-26-hosted-ci-pr389.json)
- Runbooks: [`docs/testing/runbooks/2026-12-26-provider-two-owner-and-live-host-proof.md`](../testing/runbooks/2026-12-26-provider-two-owner-and-live-host-proof.md)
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
| `verify-postgres-booking-concurrency.mjs` | **PASS (hosted)** | Hosted disposable PostgreSQL: `PostgreSQL booking concurrency` → [job 160574876972](https://github.com/templateapp67-oss/studioflow/actions/runs/51935783232/job/160574876972) success on `924db29`. The sandbox itself still has no PostgreSQL/Docker. |
| Playwright suites (6) | **PASS (hosted, offline fixtures)** | `Cloudflare exact-commit local browser and health` → [job 160574877161](https://github.com/templateapp67-oss/studioflow/actions/runs/51935783246/job/160574877161) success on `924db29`: subscription receipt/checkout/cancellation E2E, responsive 320–1440 px, interaction responsiveness, SSR SEO/canonical, 16 templates × Chromium/Firefox/WebKit, cross-browser mobile viewports, provider-webhook concurrency. No real provider, production write or deployed host. |
| `cloudflare-worker-smoke.mjs` | **PASS** | real local `workerd` via Wrangler 4.153.0; `/api/health` 200, local-audit header, SSR GET/HEAD/404 on loopback |
| `verify-cloudflare-live-contract.mjs` / `verify-cloudflare-startup.mjs` | **PASS** | Cloudflare-only production deploy, exact-SHA health wait, no Render deploy |
| Hosted exact-SHA checks | **PASS** | Every workflow on the merge head `b51d82f` concludes success: CI 52238734055, Cloudflare Preview CI 52238734646 (three engines), Release gate 52238734094 (PASS, 0 blockers), Supabase Preview 52238734059, Security scans 52238734050, dependency audit 52238734080, Cloudflare Bun 52238734104. Earlier snapshot, PR #389 head `924db29`: 17 checks pass and the duplicate dashboard `Supabase Preview` integration reports `skipping` — Gitleaks, Semgrep SAST, dependency audit, Cloudflare Bun, Supabase Preview (with preview-database dry-run), Supabase Free Plan migration validation, PostgreSQL booking concurrency, Windows PowerShell release-mode contract, Lint/typecheck/test/build, Full QA matrix, Cloudflare required build and regression, Cloudflare exact-commit browser and health, **Release gate** ([run 51935783285](https://github.com/templateapp67-oss/studioflow/actions/runs/51935783285)). Snapshot: [`2026-12-26-hosted-ci-pr389.json`](../testing/evidence/2026-12-26-hosted-ci-pr389.json). |
| Supabase Preview (dashboard integration duplicate) | **SKIPPED** | `https://supabase.com/dashboard/project/zilwgiuiygqqardzutxi/settings/integrations` is not enabled for this ref; the workflow run above is the authoritative preview result. This is a configuration note, not a failure. |

The 10 local skips are prerequisite-gated, not passes: `verify-supabase`, `verify-booking-preview-browser`, `verify-live-seo-http`, `verify-nexora-interaction-responsiveness`, `verify-nexora-responsive-browser`, `verify-nexora-subscription-browser-e2e`, `verify-postgres-booking-concurrency`, `verify-preview-browser-e2e`, `verify-production-schema-parity`, `verify-qa-cross-browser`. Nine of them now execute in hosted CI (see above); `verify-supabase` (disposable project) and `verify-production-schema-parity` (read-only `SUPABASE_DB_URL`) still have no environment and remain blocked by design.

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

### 4.1 Ledger reconciliation (2026-12-27, final state)

Two kinds of drift existed. Both are now reconciled with read-only evidence and an explicit provenance record.

**A. Four applied-but-unattested legacy migrations.** PR #388 (merged by `vijaysharma55`, merge commit `1b082a2e…`) already moved them into the observed ledger. This branch completes the attestation field set on each record:

| Version | Statements | `reconciled_by` | `approval_reference` | `approved_source_sha256` |
|---|---|---|---|---|
| `20261217110000` | 17 | `vijaysharma55` | PR #388 merge | `511bb88b…93e309` |
| `20261217120000` | 6 | `vijaysharma55` | PR #388 merge | `1ca4515a…fedf11` |
| `20261217130000` | 6 | `vijaysharma55` | PR #388 merge | `4dadfd38…f80f9a1` |
| `20261217140000` | 37 | `vijaysharma55` | PR #388 merge | `fe26807a…10d45d92` |

Each record also carries `reconciled_at: 2026-12-26`, `evidence: docs/testing/evidence/2026-12-27-live-proof-and-parity-attempt.json`, and an explicit `attestation_basis`: the merge authorizes the **ledger reconciliation** and pins the current executable source hash; it does **not** assert that the bytes executed in production were independently diffed against this file.

**B. Seven applied dependency repairs plus a missing observation.** Read-only production history on 2026-12-27 shows 336 applied versions, including all seven `20261226…` dependency repairs (29/54/87/45/37/14/12 statements). The published `main` ledger still listed them as pending. This branch:

- records the seven repairs in [`observed-production-migration-applications.json`](../integrations/observed-production-migration-applications.json) with version, name, `git_blob_sha`, `sha256`, statement count and evidence pointer;
- adds the previously missing `20261221130000 salon_wa_hub` (51 statements, 11 live `wa_*` tables) and, after the 2026-12-28 main sync, `20261222100000_customer_profile_verified_hydration` (5 statements), taking the observed ledger to **54** entries;
- removes the seven repairs from [`release-pending-migrations.json`](../integrations/release-pending-migrations.json), leaving exactly **one** candidate — `20261227181932_studioflow_revoked_session_guard.sql` — because it is the only local source without a production migration row;
- leaves `main` untouched and adds a `reconciliation_2026_12_27` block that names the applied repairs, the attestation table and the single remaining candidate.

**Parity:** 338 local executable sources = 337 production-applied versions + 1 pending candidate, zero diff in either direction. The 2026-12-28 sync recorded `20261222100000` (5 statements) after main advanced.

**Fixture maintenance:** `verify-production-schema-parity-selftest.mjs` previously assumed the repairs were always pending. It now resolves each repair from whichever ledger records it and hands the parity verifier an isolated observed copy without them, so the unapproved→approved transition is still exercised in both worlds. Assertions are unchanged and all 18 checks pass; the parity verifier itself already accepted observed-ledger evidence before this change.

Every ledger-consuming verifier passes locally at this head: `verify-supabase-migration-history`, `verify-supabase-applied-history`, `verify-whatsapp-release-plan`, `verify-unified-customer-identity`, `verify-cloudflare-production-gating`, `verify-production-release-modes`, `verify-studioflow-subscriptions-contract`, `verify-staff-payroll`, `verify-audit-dependency-sources`, `verify-sql-migrations`, `verify-public-trigger-acls`, `verify-revoked-session-guard`, `verify-production-schema-parity-selftest` (18/18) and `release-gate-fixtures` (29/29).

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

### 5.1 Provider and live-host observations (2026-12-27, read-only)

These come from aggregate SELECTs on production tables (no row payloads, no PII) plus an out-of-band HTTPS GET of the public host. Raw record: [`docs/testing/evidence/2026-12-27-live-proof-and-parity-attempt.json`](../testing/evidence/2026-12-27-live-proof-and-parity-attempt.json).

| Observation | Result | Meaning |
|---|---|---|
| Resend delivery webhooks | 73 `email.delivered`, all processed; latest `2026-12-27T05:57:41Z` | The Resend → `resend-webhook` → database pipeline works in production |
| Email outbox | `payment_receipt`: 13 delivered, 1 sent; `booking_reminder`: 10 pending; 0 suppressions | Real receipts were delivered to real recipients |
| Subscription receipt jobs | **0 rows** | The subscription confirmation email has never been sent because no subscription payment exists |
| Razorpay booking payments | 32 orders, 14 captured, range 2026-10-16 → 2026-12-27 | Razorpay integration is live for booking payments |
| Razorpay subscriptions | 0 orders, 0 refunds, 0 webhook events, 0 lifecycle events, 0 invoices | The subscription checkout → webhook → refund → reconciliation scenario has never executed |
| WhatsApp | 0 messages, 0 provider-status rows, 0 message-log rows, 0 webhook events; reminders 1 pending / 1 skipped | No WhatsApp send has ever been attempted or acknowledged |
| Revoked-session guard | `studioflow_private.auth_session_is_active()` absent; `studioflow_check_rest_session()` has no session check | The guard this PR adds (`20261227181932`) is not deployed; only its isolated replay passes |
| Live Worker revision | `24cf831f…` on apex and `www`, status `ok` | Host is healthy but serves `main`, not this PR head |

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
| Production deploy path is Cloudflare-only; Render removed from deploy | **PASS (static + hosted)** | `production.yml` assertions; both `Cloudflare …` and legacy `Render …` required checks now exercise the Cloudflare build only |
| Hosted build + exact-commit health of the reviewed commit | **PASS (hosted)** | [`Cloudflare required build and regression`](https://github.com/templateapp67-oss/studioflow/actions/runs/51935783246/job/160574877494) and [`Cloudflare exact-commit local browser and health`](https://github.com/templateapp67-oss/studioflow/actions/runs/51935783246/job/160574877161) success on `924db29`; the job asserts `git rev-parse HEAD == GITHUB_SHA` and `/api/health` returns that commit |
| `https://nexorasalon.online/api/health` reports a known deployed commit | **PASS (live, `main`)** | Out-of-band HTTPS GET on 2026-12-27: apex and `www` both return `{"status":"ok","commit":"24cf831f9c06c1b586c95350f9b11c56193d885e"}` = current `main`; Production run 52147996005 succeeded for that SHA |
| The live revision equals **this PR head** `cc277699` | **FAIL / BLOCKED** | Live commit is `24cf831f` (main). Deploying the PR is not authorized; post-merge release is required before an exact-revision proof for this branch can exist |
| TLS/DNS for apex + `www` custom domains | **PASS (live)** | Both hostnames served valid HTTPS and returned the health JSON; redirect behaviour is handled by Cloudflare in front of the same Worker |

Transitional note: the required check identities `Render Preview CI` and `Render Bun verification` still exist in branch protection, but the workflows behind them validate the Cloudflare build or a local Node preview and deploy nothing to Render. Renaming them is a separate reviewed change; it is not a hosting dependency.

## 8. Provider-backed evidence

A read-only secret inventory on 2026-12-26 (connector returns SHA-256 digests only; no plaintext was read) shows the provider credentials **are configured** in the production Edge Function environment. Two digests resolve to known literals: `SUBSCRIPTION_RAZORPAY_MODE` → `test` and `SUBSCRIPTION_CHECKOUT_ENABLED` → `true`. The blocker is therefore execution and capture, not configuration.

| Provider | Configured (names only) | Still missing (mandatory) |
|---|---|---|
| Razorpay Test Mode checkout → webhook → refund → reconciliation | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `SUBSCRIPTION_RAZORPAY_*`; mode `test`, checkout enabled. Booking payments are live: 32 orders, 14 captured, through 2026-12-27 | The **subscription** flow has never run: 0 subscription orders, 0 refunds, 0 webhook events, 0 lifecycle events, 0 invoices. An owner-authorized subscription Test Mode payment plus refund is still required |
| Resend test delivery + delivery webhook | `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_REPLY_TO`, `RESEND_WEBHOOK_SECRET`; `resend-webhook` deployed | **Live-proven for payment receipts:** 73 processed `email.delivered` webhooks, 13 `payment_receipt` emails delivered + 1 sent, 0 suppressions, latest 2026-12-27T05:57:41Z. Still missing only the subscription receipt itself — `studioflow_subscription_payment_success_email_jobs` has 0 rows |
| WhatsApp sandbox / approved template / callbacks | `WHATSAPP_API_TOKEN`, `NEXORA_WA_ACCESS_TOKEN`, `NEXORA_WA_PHONE_NUMBER_ID`, `NEXORA_WA_GRAPH_VERSION`, `NEXORA_WA_WELCOME_TEMPLATE`, `NEXORA_WA_TEMPLATE_LANGUAGE`, `BOOKING_WHATSAPP_*`; `nexora-whatsapp-webhook` deployed | **Never exercised:** `wa_messages` 0, provider-status 0, message-log 0, webhook-events 0; booking reminders 1 pending / 1 skipped. Template approval, an authorized recipient and `sent`/`delivered` callbacks are all still missing |

Offline contract suites for all three pass (`verify-razorpay-*`, `verify-resend-*`, `verify-nexora-whatsapp-*`, `verify-subscription-webhook-*`, and the hosted `provider-webhook-concurrency` gate), but mocks cannot certify delivery. Copy-paste runbooks, including the exact read-only SQL to capture after each run, are in [`docs/testing/runbooks/2026-12-26-provider-two-owner-and-live-host-proof.md`](../testing/runbooks/2026-12-26-provider-two-owner-and-live-host-proof.md).

## 9. Section 01–12 status summary

- Sections 01–10: repository-local implementation and regression coverage pass as previously recorded (328 suites), and hosted CI at `924db29` reproduces them (Lint/typecheck/test/build, Full QA matrix, Release gate).
- Section 11: 35 rows — **23 PASS** (isolated/local, hosted browser fixture, or hosted exact-SHA CI) and **12 BLOCKED**; 0 product-assertion failures. The 2026-12-26 hosted three-engine run re-executed the confirmation, responsive, interaction, SEO, 16-template booking, cross-browser and webhook-concurrency suites on the exact commit. The 2026-12-27 read-only pass upgraded evidence quality for `MSG-03` (live Resend pipeline, subscription receipt unexercised) and `SEC-03` (isolated revoked-session guard PASS) without flipping them, because their live scenarios still cannot be completed from this environment.
- Section 12: independent full-application audit remains **incomplete** — no independent reviewer, no exhaustive route/role matrix, no assistive-technology audit, and no live provider/two-owner run.
- Issue accounting: baseline unique confirmed issues, deduplicated totals, P0–P3 distribution and independent verification counts remain **UNKNOWN** (no authoritative ledger). `S12-P2-001` is the one issue closed in this pass; the ledger attestation gap in §4.1 remains bookkeeping debt.

## 10. Go / No-Go

**NO-GO.** Rationale: every code and CI gate is green, both ledgers are reconciled, and four of the original six manual blockers are closed. What remains is live behaviour that cannot be produced from this environment and is not owned by code: the Razorpay **subscription** flow has never run, WhatsApp has never sent, the revoked-session guard is not deployed (so live JWT revocation is unprovable), and the live Worker serves `main`, not this PR. Green CI is necessary but not sufficient.

Closed since the previous audit revision:

- **Owner attestation** for the four applied migrations — fields recorded from the owner-authorized PR #388 merge (`reconciled_by: vijaysharma55`, merge commit `1b082a2e…`), with current source hashes pinned.
- **Ledger reconciliation** — seven applied dependency repairs and `salon_wa_hub` moved to the observed ledger; one candidate (`20261227181932` revoked-session guard) remains pending.
- **Hosted gates** — all workflows green on the current head; the three-engine browser job, hosted PostgreSQL and Supabase preview dry-run remain so.
- **Resend delivery + webhook** — proven live for payment receipts (73 processed delivery events, 13 delivered receipts).

Remaining mandatory owner actions:

1. **Razorpay subscription Test Mode run** — checkout → `payment.captured` webhook → refund → reconciliation; production currently has 0 subscription orders/refunds/events. Capturing the IDs plus the read-only SQL in runbook §1 closes `PAY-03`, `SUB-03`, `SUB-04` and the live half of `MSG-03`.
2. **WhatsApp approved-template run** — one send to an authorized recipient with `sent`/`delivered` callbacks; every WhatsApp table is currently empty (runbook §3).
3. **Deploy + live-prove the revoked-session guard and two-owner isolation** — the guard is the single pending migration; after a protected production release, run the two-owner Realtime/storage/revoked-JWT scenario (runbook §4). Applying the migration requires explicit owner authorization and is not performed here.
4. **Authorized production deploy of the merged commit**, then confirm `/api/health` reports that exact commit on apex and `www` (runbook §5). The live host currently reports `main 24cf831f`.

Exit criteria for GO: items 1–4 produce PASS evidence bound to the release commit, with no new confirmed P0/P1 defect and an independent reviewer sign-off. Until then this candidate is **not release-ready**.
