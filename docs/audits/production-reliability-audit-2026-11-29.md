# StudioFlow Production Reliability & Security Audit

## Production re-check — 30 Nov 2026

Live Supabase reports 228 applied migrations (newest \`20261129120003\`), no pending migration gate, \`studioflow-payments\` ACTIVE v110, and \`submit-landing-lead\` ACTIVE v51. The worker has one active cron, one worker row and one Vault secret; authenticated schema USAGE is true and anon is false. Latest health snapshot: \`agedCreatedOrders: 15\`, \`agedRefundRequired: 0\`, \`agedRefunding: 0\`.

The old release-boundary and CI statements below are dated 29 Nov history. Current owner actions are the Vercel site key + redeploy + 201/403 lead verification, six Razorpay Test-mode scenarios, alert routing and review of the 15 aged created orders.

**Audit date:** 29 November 2026  
**Repository:** [templateapp67-oss/studioflow](https://github.com/templateapp67-oss/studioflow)  
**Base:** `main` at `c61bffcbceaf38061efc2f044ef4a9655cf74c1d`  
**Working branch:** [`fix/production-reliability-audit-7-scenarios`](https://github.com/templateapp67-oss/studioflow/tree/fix/production-reliability-audit-7-scenarios)  
**Code changes:** isolated working branch; see the branch link above for the live revision.

## Executive result

This is a **code-level repair in an isolated branch, not a production-ready release**. Payment-failure handling, amount-aware refund tracking, diagnostic privacy, and one missing external-call timeout have been changed and committed. The booking concurrency and duplicate-submit controls were already present and were not replaced.

Two release blockers remain:

1. The new migration and Edge Function changes have **not passed a fresh CI run on the current branch head**. A previous PR run (head `72f1f40d3b976ad5122f038a64c7215949da8b09`) failed the Supabase migration-ledger check because the new migration was not listed. A supplemental owner-review pending ledger and verifier update were added afterward, but no new workflow result exists for the current head. The previous run also had a failing Windows release-mode job; it has not been re-verified.
2. GitHub repository metadata reports **visibility = public** and the `main` branch is **not protected**. This audit did not change repository settings. Treat source privacy and main-branch protection as critical owner actions.

No Production database migration was applied. No Edge Function was deployed. No Vercel deployment was performed. No merge was performed. The work remains outside `main`.

## Seven-scenario status

| # | Failure scenario | Status | Result |
|---|---|---|---|
| 1 | Payment fails after checkout | **Code fix committed; CI unverified** | Added `payment.failed` webhook handling and a service-role-only payment-attempt ledger. Failed attempts leave the registered order retryable. |
| 2 | Refund/cancellation is partial, repeated or interrupted | **Code fix + migration committed; current CI pending; Production pending owner review** | Added amount-aware refund event accounting, partial-refund states, provider reconciliation, documented Razorpay idempotency-key reuse, provider-failed refund retry and stale worker-claim recovery. |
| 3 | Two customers book the same stylist/time | **Existing protection verified in source/history** | Advisory locks, overlap checks and cross-ledger triggers are present. The cross-ledger migration is recorded in the repository's observed Production migration history. |
| 4 | Runtime/rendering error exposes internals or leaves a broken screen | **Code fix committed; CI unverified** | Production UI and console diagnostics now suppress raw stack traces and component details; development retains diagnostics. |
| 5 | Email/CRM/payment provider or external API hangs | **Code fix committed; CI unverified** | Added a 5-second timeout to the optional CRM delivery-state PATCH. Payment and other major provider calls already use bounded timeouts. |
| 6 | Double-click, refresh or duplicate checkout request | **Existing controls verified in source** | Frontend in-flight/submission guards and stable booking request IDs exist; database payment registration returns the one canonical booking order. |
| 7 | Tenant/security boundary or source exposure | **Critical unresolved repository settings** | Application auth/RLS/rate-limit controls were reviewed; new refund tables are service-role only. However, repository visibility is public and `main` has no branch protection. |

## Detailed findings and changed files

### 1. Payment failure after checkout

**Finding:** Before this branch, the payment webhook handled `payment.captured` but had no dedicated `payment.failed` path. The handler's outer catch also returned HTTP 400 for unexpected provider/database processing failures, obscuring retryable server failures.

**Changes committed:**
- `supabase/functions/studioflow-payments/index.ts`:
  - `L330`: existing captured event path.
  - `L336-L357`: new `payment.failed` event handler; it resolves the registered Razorpay order and records the failed attempt.
  - `L587-L590`: malformed JSON gets 400; unexpected processing failures are logged without exposing provider details and return 503.
- `supabase/migrations/20261128195000_studioflow_payment_attempts_refund_ledger.sql`:
  - `L37-L52`: payment attempts table, RLS and browser-role revocation.
  - `L70-L138`: `studioflow_record_payment_failure` validates order, amount and INR currency, stores the provider payment attempt idempotently, and leaves the payment order in its retryable `created` state.

**Remaining proof:** the new Edge Function and migration still need the current-head CI run and a Razorpay test-mode lifecycle test. Do not treat this branch change as live payment verification.

### 2. Partial, duplicate or interrupted refunds

**Finding:** The earlier refund completion RPC accepted a Boolean success flag and marked the entire payment order refunded without accounting for the provider refund amount. The queue migration claimed `refund_required` jobs but did not reclaim a worker abandoned in `refunding`.

**Changes committed:**
- `supabase/migrations/20261128195000_studioflow_payment_attempts_refund_ledger.sql`:
  - `L54-L67`: refund event table and service-role-only access.
  - `L140-L221`: amount-aware refund preparation; records a stable idempotency key, tracks pending refunds and avoids issuing a duplicate while a prior refund is pending.
  - `L223-L350`: provider refund event ledger; computes processed/pending totals, rejects cumulative over-refunds, marks partial refunds as `partially_refunded`, and marks `refunded` only when the full captured amount has been processed.
  - `L351-L420`: bounded queue claim, provider-failed (`refund_failed`) re-claiming, and stale `refunding` lease recovery after 10 minutes.
- `scripts/verify-payment-reliability.mjs` now includes a regression case proving a provider-failed refund is claimable again, alongside abandoned-lease recovery.
- `supabase/functions/studioflow-payments/index.ts`:
  - `L66-L81`: records provider refund events.
  - `L83-L129`: reconciles existing provider refunds, prepares only the remaining refundable balance, calls the singular Razorpay refund endpoint, and reuses the stored idempotency key after retries.
  - `L358-L371`: refund webhooks now store the actual provider refund amount/status rather than passing a Boolean full-refund result.
- `scripts/verify-payment-reliability.mjs`:
  - Adds offline PostgreSQL contract tests for failed attempts, duplicate delivery, pending/partial/full refunds, refund amount overrun, stale worker recovery and RLS grants. This test file has **not been executed in a fresh current-head CI run**.

**Release boundary (superseded 2026-11-29):** at the time of this audit `20261128195000` was listed in `docs/integrations/release-pending-migrations.json` as `pending_owner_review` and had not been applied. It is now **applied and recorded in production history**
(`docs/integrations/restored-supabase-history.json` → `post_export_applied_versions`), and that ledger's `migrations` list is empty. Current live status — 228 applied, newest `20261129120003` — lives in `docs/runbooks/production-verification-runbook-2026-11-29.md`.

### 3. Double-booking and slot collisions

**Existing controls verified:**
- `supabase/migrations/20261127143001_booking_slot_availability_repair.sql`:
  - `L264-L291`: booking conflict trigger validates the slot and takes an advisory transaction lock before checking overlapping pending/confirmed bookings.
- `supabase/migrations/20261127143200_cross_ledger_booking_conflicts.sql`:
  - `L295-L321`: migration locks writer tables and refuses unsafe historical states rather than inventing booking identities.
  - `L374-L380`: installs the normalized cross-ledger guard trigger.
- `docs/integrations/restored-supabase-history.json:L2582-L2584` records `20261127143200` as present in observed Production migration history. This is history evidence, not a new live load test.

**Status:** no replacement booking-lock code was necessary. Existing PostgreSQL concurrency verification passed in an earlier workflow run, but that result is not a fresh run on this branch head.

### 4. Runtime failure and diagnostic disclosure

**Finding:** Customer-facing render error fallbacks included raw error message/stack details. The root DebugBoundary also allowed production query/localStorage flags to enable its raw debug overlay.

**Changes committed:**
- `src/components/AppErrorBoundary.tsx:L13-L24`: detailed logs are development-only.
- `src/components/AppErrorBoundary.tsx:L60-L69`: technical error details render only in development.
- `src/components/DebugBoundary.tsx:L25-L34`: raw exception/component-stack diagnostics are development-only; production emits a generic event.
- `src/components/DebugBoundary.tsx:L95-L99`: `?debug` and localStorage can no longer turn on production stack output.
- `src/components/DebugBoundary.tsx:L115-L123`: global browser error and rejection handlers emit generic production messages.
- `scripts/verify-debug-boundary.mjs` and `scripts/verify-debug-boundary.tsx`: updated to build/test production and development variants separately, checking production stack privacy and development recovery. These changes are **not yet CI-verified**.

### 5. External provider timeout

**Finding:** Most primary payment, WhatsApp and email provider calls already have bounded timeouts. One awaited but optional Supabase CRM-delivery-state PATCH in the public demo-lead flow had no timeout, even though the lead had already been stored.

**Change committed:**
- `server/nexoraDemoLead.ts:L181-L210`: `recordCrmDeliveryState` now bounds this optional PATCH to 5 seconds. Its failure does not remove the already-stored lead.

### 6. Double-clicks and duplicate booking/payment requests

**Existing controls verified:**
- `src/components/customer/BookingFlow.tsx:L190-L199` and `L252`: in-flight gate, stable request fingerprint/UUID and reset in `finally`.
- `src/components/BookingModal.tsx:L508-L510` and `L587`: submission guard and state reset.
- Database payment registration uses a unique booking-to-order ledger and row-locked registration, so concurrent callers resolve to one canonical payment order.

**Residual edge case:** concurrent calls can create an unused external Razorpay Order before the database registration returns the already-canonical order. The database does not return both orders to the customer checkout, so this is an orphan-provider-order cleanup risk rather than evidence of two canonical orders being charged. A fresh multi-tab/payment E2E test remains desirable.

### 7. Security and source confidentiality

**Good controls observed in source:** manual authentication on selected `verify_jwt=false` Edge endpoints, signed webhook verification/replay claims, tenant-scoped RLS/RPC checks, shared rate-limit infrastructure, and GitHub security scans.

**Critical settings still unresolved:**
- GitHub repository metadata currently reports `visibility: public`.
- GitHub reports `main.protected: false` with no required status checks.
- This audit did not find a tracked `.env` file in the inspected file inventory, but that is not proof that no credential ever existed in Git history. Run history secret scanning and rotate any credential found.

**Required owner actions:** set repository visibility to Private and enable main-branch protection/rules requiring CI, security scans and dependency audit before merge. These settings were not changed by this audit.

## Validation record

| Check | Observed result | Interpretation |
|---|---|---|
| Security scans | PASS on earlier PR head `72f1f40d...` | Not a run on the final branch head. |
| Dependency audit | PASS on earlier PR head `72f1f40d...` | Not a run on the final branch head. |
| Supabase Preview | PASS on earlier PR head `72f1f40d...` | PR preview workflow only; does not apply Production schema. |
| PostgreSQL booking concurrency | PASS on earlier PR head `72f1f40d...` | Existing booking concurrency suite passed on that earlier head. |
| Supabase migration-ledger check | **FAIL on earlier PR head `72f1f40d...`; fix committed afterward** | The earlier failure was the missing `20261128195000` pending entry. That earlier CI failure was fixed in the then-current revision. The current migration ledger is intentionally unchanged by this PR; its executable pending list is empty, and live Production confirms 228 applied versions through `20261129120003`. |
| Windows release-mode contract | **FAIL on earlier PR head `72f1f40d...`; fix committed afterward** | The captured failure was the same missing pending-migration ledger assertion; the Windows job stopped before its Windows build. Fresh run still required. |
| Required lint/typecheck/build/full npm test | **FAIL on earlier PR head `72f1f40d...`** | The earlier run completed 204/210 offline verification suites. Six failures were in test/release harnesses: payment-test SQL fixture quoting, DebugBoundary test Vite env injection, AppErrorBoundary `import.meta.env` access in the Node test runtime, and the migration-pending ledger being ignored by the WhatsApp release verifier. Fixes are committed on the current branch, but not yet re-run. |
| Vercel Preview | In progress on earlier PR run when inspected | No confirmed result for the final branch head. |
| Current branch-head checks | **No status records** | PR #203 is closed and its recorded head SHA is stale (`72f1f40d...`); the working branch has advanced. No fresh CI workflow is attached to the current branch head. |

The local environment used for this session could not resolve `github.com`, so a local clone and `npm ci` could not be run. The regression suites and release verifiers have been patched based on the prior CI logs, but must not be represented as passing until a current-head CI run proves them.

## Top five actions before production

1. **Close the source exposure:** switch GitHub repository visibility to Private.
2. **Protect `main`:** require passing CI, security scans and dependency audit; disallow direct pushes.
3. **Get current-head CI evidence:** execute lint, TypeScript, Edge TypeScript, build, all offline verifiers, the new payment/refund PGlite tests and Windows release checks on the latest branch SHA.
4. **Run payment/refund QA only:** use test Razorpay credentials and a separate QA Supabase project to prove failed attempts, duplicate webhook delivery, pending/partial/full refund, provider timeout/retry and stale worker recovery. Never use a real customer payment for this validation.
5. **Historical 29 Nov action, now completed:** the protected Production workflow has since applied the release-pending migrations and deployed the reviewed Edge Functions. Live history on 30 Nov reports 228 applied through `20261129120003`; no migration apply or payment Edge deploy remains. Continue only with the explicit owner QA listed in the current production runbook.

## Release decision

**NOT READY FOR PRODUCTION.** The code changes are committed on the isolated working branch; current-head CI, payment-provider QA, repository privacy and main-branch protection are still release gates. No merge, Production migration apply, Edge Function deployment or Vercel deployment has been performed.
