# NEXORA Subscription Confirmation — release-readiness final audit (2026-12-26)

> **2026-12-27 reconciliation (supersedes the earlier candidate snapshot below):** Main `e7d97db2c247aa4cbbdbe3d7d8a09a139a356f9d` was deployed successfully by [Production run 51978421304](https://github.com/templateapp67-oss/studioflow/actions/runs/51978421304). The actual hosted production database dry-run, 336 migration version matches, zero genuinely pending migrations and 17/17 strict schema parity checks passed; the [exact-commit Cloudflare live audit 51981120757](https://github.com/templateapp67-oss/studioflow/actions/runs/51981120757) also passed. PR #388 had already recorded the four legacy applied versions in the observed ledger; `salon_wa_hub` was already accounted for in `restored-supabase-history.json`. Keep the verified main ledgers unchanged; this PR preserves the earlier read-only evidence as a historical snapshot, not a competing ledger or a new approval. Migration version observations do not attest executed SQL bytes. Provider-backed Razorpay/Resend/WhatsApp delivery, two-owner runtime isolation, exact source attestation where required, and independent exhaustive release review remain unverified. Do not infer full launch readiness or use older CI results as evidence for a newer PR head.


**Verdict: NO-GO for production release.** Local implementation and automated gates are clean, the parent migrations are applied in production, the owner Expense Management issue `S12-P2-001` is closed, and **hosted CI for PR #389 is green at `924db29`** — 17 checks pass (the only non-pass line is a duplicate dashboard `Supabase Preview` integration reporting `skipping`), including the exact-SHA Cloudflare build, the three-engine (Chromium/Firefox/WebKit) browser job, hosted PostgreSQL booking concurrency, a Supabase preview-database migration dry-run and the Release gate. What remains is not code: provider-backed delivery (Razorpay Test Mode run, Resend delivery, WhatsApp template), two-owner runtime isolation with a revoked session, the live Cloudflare hostname revision, and owner attestation for four already-applied-but-unreviewed migrations. Those are mandatory, so the release verdict stays **NO-GO**.

This audit is read-only apart from documentation and evidence files. This session **opened PR #389 and ran its hosted CI** (explicitly authorized in the task) but performed no merge, production migration, production write, provider charge/delivery, Edge Function deployment or Worker deployment.

## 1. Candidate identity and method

| Item | Value |
|---|---|
| Repository | `templateapp67-oss/studioflow` |
| Branch | `arena/ff1b3c47-studioflow` (active) |
| Base commit | `0ec4c3228c81ad5a6828c073ca2b4ddfabbbfbc8` (`main`) |
| Audited head | `924db2937f50885c0d15baf4abd326eca8e8c5de` |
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
| Hosted exact-SHA checks | **PASS** | PR #389 head `924db29`: 17 checks pass and the duplicate dashboard `Supabase Preview` integration reports `skipping` — Gitleaks, Semgrep SAST, dependency audit, Cloudflare Bun, Supabase Preview (with preview-database dry-run), Supabase Free Plan migration validation, PostgreSQL booking concurrency, Windows PowerShell release-mode contract, Lint/typecheck/test/build, Full QA matrix, Cloudflare required build and regression, Cloudflare exact-commit browser and health, **Release gate** ([run 51935783285](https://github.com/templateapp67-oss/studioflow/actions/runs/51935783285)). Snapshot: [`2026-12-26-hosted-ci-pr389.json`](../testing/evidence/2026-12-26-hosted-ci-pr389.json). |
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

### 4.1 Ledger reconciliation (2026-12-26)

`docs/integrations/release-pending-migrations.json` listed four migrations as `pending_owner_review` although production history and live objects show they ran. This session reconciled what can be reconciled without inventing an approval:

| Version | Name | Production ledger (read-only) | Live object check |
|---|---|---|---|
| `20261217110000` | `staff_public_projection_and_owner_payroll` | applied, 17 statements | `public.staff_payroll_owner_staff()` present |
| `20261217120000` | `customer_profile_conflict_count_projection` | applied, 6 statements | `studioflow_android_private` schema/functions present |
| `20261217130000` | `studioflow_save_booking_message` | applied, 6 statements | `public.studioflow_save_booking_message()` present |
| `20261217140000` | `studioflow_whatsapp_booking_reminders` | applied, 37 statements | `public.studioflow_booking_whatsapp_reminders` + claim/finish/preference functions present |

What changed in this pass:

- **Missing observation recorded.** `20261221130000 salon_wa_hub` (51 statements, `wa_*` tables live) was added to [`observed-production-migration-applications.json`](../integrations/observed-production-migration-applications.json) with its `git_blob_sha` (`7cd71a97…20cf8`), statement count, table list and the evidence pointer. The observed ledger now holds **42** applications. Version parity is unchanged: **329** local executable sources ↔ **329** production-applied versions, zero diff in either direction.
- **Per-record application evidence.** Each of the four now carries a `production_application_observed` block (state, applied version, statement count, live object, evidence file) and an `owner_sign_off_required` field list. Their `status`/`owner_review` values were **not** changed: recorded application is not review.
- **Explicit sign-off schema.** `review_2026_12_26.owner_attestation` lists the exact fields a human must supply — `reconciliation_status`, `reconciled_by`, `reconciled_at`, `approval_reference`, `approved_source_sha256`, `evidence` — plus the hash definition (sha256 over the LF-normalized executable file) and the reason the move is not mechanical.
- **Why the four were not moved unilaterally.** Two verifier invariants fail closed exactly as designed if an unattested legacy pre-hotfix record leaves the pending ledger: the `legacy_pre_hotfix` guard in `verify-supabase-migration-history.mjs` and the profile-projection gate in `verify-unified-customer-identity.mjs`. Relaxing them requires an attested source, not a ledger edit.
- **Coordination.** [PR #388](https://github.com/templateapp67-oss/studioflow/pull/388) (`fix: reconcile production ledger and restore 17 missing dependencies`) already proposes the full move of these four into the observed ledger, together with the dependent verifier rewrites and seven forward dependency-repair migrations (336 sources = 329 applied + 7 pending owner review). That PR is open and unmerged; this branch records the evidence and the sign-off schema and **does not duplicate or pre-empt** its rewrite.

After the edit, every ledger-consuming verifier passes locally on `924db29`: `verify-supabase-migration-history`, `verify-supabase-applied-history`, `verify-whatsapp-release-plan`, `verify-unified-customer-identity`, `verify-cloudflare-production-gating`, `verify-production-release-modes`, `verify-studioflow-subscriptions-contract`, `verify-staff-payroll`, `verify-audit-dependency-sources` — and the hosted Release gate passes on the same commit.

**Still blocking (bookkeeping):** owner attestation for the four applied-but-unreviewed SQL sources. The runbook in [`docs/testing/runbooks/2026-12-26-provider-two-owner-and-live-host-proof.md`](../testing/runbooks/2026-12-26-provider-two-owner-and-live-host-proof.md) §6 contains the copy-paste hash command and the JSON shape.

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
| Production deploy path is Cloudflare-only; Render removed from deploy | **PASS (static + hosted)** | `production.yml` assertions; both `Cloudflare …` and legacy `Render …` required checks now exercise the Cloudflare build only |
| Hosted build + exact-commit health of the reviewed commit | **PASS (hosted)** | [`Cloudflare required build and regression`](https://github.com/templateapp67-oss/studioflow/actions/runs/51935783246/job/160574877494) and [`Cloudflare exact-commit local browser and health`](https://github.com/templateapp67-oss/studioflow/actions/runs/51935783246/job/160574877161) success on `924db29`; the job asserts `git rev-parse HEAD == GITHUB_SHA` and `/api/health` returns that commit |
| `https://nexorasalon.online/api/health` reports the deployed commit | **BLOCKED** | Host unreachable from sandbox (`curl 000`); no authorized deploy or production revision in this session |
| TLS/DNS for apex + `www` custom domains | **BLOCKED** | Same egress restriction; only DNS resolution observed |

Transitional note: the required check identities `Render Preview CI` and `Render Bun verification` still exist in branch protection, but the workflows behind them validate the Cloudflare build or a local Node preview and deploy nothing to Render. Renaming them is a separate reviewed change; it is not a hosting dependency.

## 8. Provider-backed evidence

A read-only secret inventory on 2026-12-26 (connector returns SHA-256 digests only; no plaintext was read) shows the provider credentials **are configured** in the production Edge Function environment. Two digests resolve to known literals: `SUBSCRIPTION_RAZORPAY_MODE` → `test` and `SUBSCRIPTION_CHECKOUT_ENABLED` → `true`. The blocker is therefore execution and capture, not configuration.

| Provider | Configured (names only) | Still missing (mandatory) |
|---|---|---|
| Razorpay Test Mode checkout → webhook → refund → reconciliation | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `SUBSCRIPTION_RAZORPAY_KEY_ID`, `SUBSCRIPTION_RAZORPAY_KEY_SECRET`, `SUBSCRIPTION_RAZORPAY_WEBHOOK_SECRET`; mode `test`, checkout enabled | An owner-authorized Test Mode payer; a `payment.captured` webhook with HTTP 200 and event id; a refund id and reconciliation row; `api.razorpay.com` is unreachable here (`curl 000`) |
| Resend test delivery + delivery webhook | `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_REPLY_TO`, `RESEND_WEBHOOK_SECRET`; `resend-webhook` function deployed → `public.studioflow_resend_webhook_events` | An owner-authorized recipient mailbox; one `email.delivered` webhook with HTTP 200 and event id; a real subscription receipt delivery; `api.resend.com` unreachable here |
| WhatsApp sandbox / approved template / callbacks | `WHATSAPP_API_TOKEN`, `NEXORA_WA_ACCESS_TOKEN`, `NEXORA_WA_PHONE_NUMBER_ID`, `NEXORA_WA_GRAPH_VERSION`, `NEXORA_WA_WELCOME_TEMPLATE`, `NEXORA_WA_TEMPLATE_LANGUAGE`, `BOOKING_WHATSAPP_*`; `nexora-whatsapp-webhook` deployed | Template-approval confirmation from Graph API; an owner-authorized recipient with consent; `sent`/`delivered` callbacks and resulting `wa_messages` rows; `graph.facebook.com` unreachable here |

Offline contract suites for all three pass (`verify-razorpay-*`, `verify-resend-*`, `verify-nexora-whatsapp-*`, `verify-subscription-webhook-*`, and the hosted `provider-webhook-concurrency` gate), but mocks cannot certify delivery. Copy-paste runbooks, including the exact read-only SQL to capture after each run, are in [`docs/testing/runbooks/2026-12-26-provider-two-owner-and-live-host-proof.md`](../testing/runbooks/2026-12-26-provider-two-owner-and-live-host-proof.md).

## 9. Section 01–12 status summary

- Sections 01–10: repository-local implementation and regression coverage pass as previously recorded (328 suites), and hosted CI at `924db29` reproduces them (Lint/typecheck/test/build, Full QA matrix, Release gate).
- Section 11: 35 rows — **23 PASS** (isolated/local or hosted browser fixture) and **12 BLOCKED**; 0 product-assertion failures. The 2026-12-26 hosted three-engine run re-executed the confirmation, responsive, interaction, SEO, 16-template booking, cross-browser and webhook-concurrency suites on the exact commit, upgrading `UI-01`, `UI-02`, `UI-03`, `MSG-01`, `INV-02` and `OPS-02` from historical/local-only or blocked to hosted evidence.
- Section 12: independent full-application audit remains **incomplete** — no independent reviewer, no exhaustive route/role matrix, no assistive-technology audit, and no live provider/two-owner run.
- Issue accounting: baseline unique confirmed issues, deduplicated totals, P0–P3 distribution and independent verification counts remain **UNKNOWN** (no authoritative ledger). `S12-P2-001` is the one issue closed in this pass; the ledger attestation gap in §4.1 remains bookkeeping debt.

## 10. Go / No-Go

**NO-GO.** Rationale: the browser-engine, hosted exact-SHA and PostgreSQL blockers are now closed with hosted evidence, but mandatory provider delivery (Razorpay Test Mode, Resend, WhatsApp), two-owner runtime isolation with a revoked session, the live Cloudflare hostname revision and owner attestation for four applied-but-unreviewed migrations are still absent. Green local and hosted CI is necessary but not sufficient.

Exact remaining manual blockers (owner actions):

1. **Razorpay Test Mode run** — checkout, webhook capture, refund, reconciliation; capture provider IDs and redacted callbacks (runbook §1).
2. **Resend run** — test delivery to an authorized mailbox plus a captured delivery webhook (runbook §2).
3. **WhatsApp run** — approved template, authorized recipient, delivery status callbacks (runbook §3).
4. **Two-owner isolation run** — disposable authenticated owners; Realtime inbox delivery, signed invoice download, cross-tenant denial, revoked/expired session rejection (runbook §4).
5. **Cloudflare live host verification** — after an authorized deploy, confirm `/api/health` reports the deployed commit and apex/`www` TLS/redirects behave (runbook §5).
6. **Owner attestation for the four applied migrations** — supply `reconciliation_status`, `reconciled_by`, `reconciled_at`, `approval_reference`, `approved_source_sha256`, `evidence`; then adopt PR #388's ledger move (runbook §6).

Exit criteria for GO: the six items above produce PASS evidence bound to the release commit, with no new confirmed P0/P1 defect and an independent reviewer sign-off. Until then this candidate is **not release-ready**.
