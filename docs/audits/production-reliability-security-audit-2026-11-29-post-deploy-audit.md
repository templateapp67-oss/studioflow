# StudioFlow — Post-Deploy Verification Audit

## Current production state — 30 Nov 2026 (supersedes 29 Nov live-state rows)

Production now reports 228 applied migrations through \`20261129120003\`; \`studioflow-payments\` is ACTIVE **v110** and \`submit-landing-lead\` is ACTIVE **v51**. The payment worker has one active cron, one worker row and one Vault secret. Authenticated schema USAGE is true and anon is false. Health at 08:16:59 UTC: \`agedCreatedOrders: 15\`, \`agedRefundRequired: 0\`, \`agedRefunding: 0\`.

Accordingly, the historical v97/401 and "deploy function" statements below are superseded. The remaining owner actions are the Vercel Production site key/redeploy and live lead checks, the six Razorpay Test-mode scenarios, alert routing, and review of the aged created orders.


**Historical audit date:** 29 Nov 2026 · **Branch:** `arena/27785be6-studioflow` · **Base at audit time:** `main@35bc75d`
**Historical naming note (29 Nov):** "post-deploy" referred to the code-deploy preparation stage. The remaining statements below are retained as a dated snapshot; use the 30 Nov status block above for current Production state.

## PR #207 CI resolution (29 Nov 2026, head `9964673`)

Initial PR state was **CONFLICTING** — `main` had advanced via PR #206 (`327d1e1`, reconciling `20261128195000` as applied, matching the live connector check), touching the same `release-pending-migrations.json`. Because GitHub could not build a merge commit, PR-triggered workflows (CI, security scans) never started and the push-event Vercel Preview failed in that stale state. Fixes pushed to this branch (same PR, no new branch/PR):
- Merged `origin/main`; resolved the ledger to contain **only** `20261129120000` (223 applied / 1 pending — verifiers PASS).
- `TurnstileWidget`: reset-event listener now removed on **all** unmount paths (two cleanups missed it).

**CI on head `9964673`: ALL CHECKS PASS, PR MERGEABLE.** Lint/typecheck/test/build ✅, TypeScript+offline suite ✅, **Windows PowerShell release-mode ✅**, **PostgreSQL booking concurrency ✅** (previously sandbox-skipped — now proven in CI), Supabase Free Plan migration validation ✅, Playwright Preview E2E ✅, Deploy preview ✅, Semgrep ✅, Gitleaks ✅, dependency audit ✅, Supabase Preview ✅. (This report update is documentation-only on top of that head; CI re-runs on it.)

## Bugs/gaps fixed in THIS pass

| # | Gap | Fix | Files |
|---|---|---|---|
| 1 | `reconcileStaleOrders` polled `orders/{id}/payments` for **payment-link orders**, whose `order_id` is a synthetic key (`paymentLinkOrderKey`) — every tick wasted Razorpay calls and inflated `unpaid` counts; link captures reconcile via `payment_link.paid`, not Orders API | Stale scan now filters `.is('payment_link_id', null)` | `supabase/functions/studioflow-payments/index.ts` |
| 2 | `workerTick` returned early when Razorpay unconfigured, suppressing `paymentHealth` alerts — exactly when aged rows most need visibility | Early return now includes `health: await paymentHealth()` | same |
| 3 | Turnstile token consumed on submit; widget stayed "completed", so a failed submission stranded the user with *"complete verification"* and no way to get a fresh token | Widget listens for `nexora-turnstile-reset`, calls `turnstile.reset()`; DemoProvider dispatches it after consuming a token (SSR/test-guarded) | `src/components/TurnstileWidget.tsx`, `src/components/nexora-pricing/DemoProvider.tsx` |
| 4 | `/api/client-error` existed only in Express (`server.ts`) — on Vercel it 404'd (swallowed, but reporting silently dead) | Handler extracted to `server/clientError.ts`; new Vercel shim `api/client-error.ts`; `server.ts` now imports it | `server/clientError.ts` (new), `api/client-error.ts` (new), `server.ts` |
| 5 | Regression caught by suite: guarded `window.dispatchEvent` broke `verify-demo-antispam-ui` (test renderer has no `dispatchEvent`) | `typeof window.dispatchEvent === 'function'` guard; suite passes | `DemoProvider.tsx` |

## Live environment — actually inspected (Supabase connector, read-only)

Project **`zilwgiuiygqqardzutxi`** ("NEW FINAL TEMLETE APP", ACTIVE_HEALTHY):

| Check | Live result |
|---|---|
| Migration history | `20261128195000` applied; **`20261129120000` applied live 29 Nov 2026 via connector** (see next row) |
| `cron.job` payment/refund jobs | ✅ `studioflow-payment-worker` `* * * * *`, **active** (created by the applied migration) |
| `studioflow_payment_health()` / `verify_worker` / `dispatch_payment_worker()` | ✅ **APPLIED LIVE 29 Nov 2026 via Supabase connector** (`create_migration`, name `studioflow_payment_worker_schedule`, outer `begin/commit` stripped for the connector): `cron.job` has `studioflow-payment-worker` `* * * * *` **active**, Vault secret `studioflow_payment_refund_worker` created, 1 worker row, migration recorded, `studioflow_payment_health()` returns `{agedCreatedOrders: 15, agedRefundRequired: 0, agedRefunding: 0}`, `verify_worker('invalid')=false`. The v97/401 observation was from the 29 Nov snapshot and is superseded: Production now runs `studioflow-payments` ACTIVE v110. Health still reports 15 aged `created` orders. |
| Edge secrets present | `RAZORPAY_KEY_ID/SECRET/WEBHOOK_SECRET` ✅ — **`TURNSTILE_SECRET_KEY` ✅ VERIFIED LIVE** via connector re-check 29 Nov 2026 (`updated_at 2026-11-29T05:04:19Z`, project `zilwgiuiygqqardzutxi`). `VITE_TURNSTILE_SITE_KEY` was also set as an Edge secret (05:05:22Z) — harmless there, but it only takes effect as a **Vercel build env** var followed by a frontend rebuild/redeploy |
| `studioflow-payments` function | Historical 29 Nov: ACTIVE v97. Current 30 Nov verification: ACTIVE **v110** with worker actions deployed. |
| GitHub | Branch protection query: **403 (integration lacks permission)** — owner must verify manually. No PR/runs exist for this branch (`gh pr/run list` empty); branch is unpushed |

## Verification actually executed

| Command | Result |
|---|---|
| `npm ci` | ✅ (prior pass, lockfile unchanged) |
| `npm run lint` (tsc) / `npm run lint:edge` | ✅ / ✅ |
| `npm run build` | ✅ |
| `npm test` (lint+edge+build+suites+unit) | First run: **209/210** (demo-antispam regression, fixed); after fix: `run-all-verifications` **210/210 ✅**, unit tests **12 pass / 0 fail** |
| `verify-http-validation` / `verify-payment-reliability` / `verify-supabase-migration-history` / `verify-demo-antispam-ui` | ✅ all (migration PGlite double-apply test in prior pass still valid — migration unchanged) |
| Supabase connector read-only checks | ✅ (above) |
| **Could not run:** Windows PowerShell CI job (no Windows runner), live PG concurrency suite (needs disposable PG/Docker), browser E2E (6 skipped suites), Razorpay live/test API calls (would need owner test-mode session from the deployed function), GitHub settings (403) | — |

## Status table (code/test vs live)

| # | Area | Code/Test | Live |
|---|---|---|---|
| 1 | Payment failure | **PASS** — webhook HMAC/replay, `payment.failed`, settle, stale reconciler | **PARTIAL** — payment worker is deployed and active; failed→retry→capture and webhook-loss reconciliation still require owner Test-mode QA |
| 2 | Refund/cancellation | **PASS** — amount ledger, partial, idempotency, aged alerts | **PARTIAL** — queue drains only on manual/opportunistic calls |
| 3 | Slot races | **PASS** — advisory locks (CI PG suite) | **PASS** — migrations live incl. cross-ledger |
| 4 | Crash resilience | **PASS** — boundaries, dev-only stacks, `client_error_report` pipeline (Express+Vercel) | PARTIAL — alerts not yet routed |
| 5 | Timeouts | **PASS** — all external calls bounded | PASS |
| 6 | Idempotency | **PASS** — canonical order, claim ledgers, idempotent tick | PASS |
| 7 | Security/abuse | **PASS** — Turnstile widget+fail-closed Edge, no IDOR/secrets | **PARTIAL** — Turnstile **secret verified live in Supabase**; remaining: frontend rebuild with `VITE_TURNSTILE_SITE_KEY` in build env, missing-token 403 + real-lead test (sandbox egress to `*.supabase.co` blocked — HTTP 000 from here). Repo visibility/branch protection still unverified |

## Owner runbook (copy-paste, in order)

### 1. Merge + GitHub hardening
```bash
git push origin arena/27785be6-studioflow
gh pr create --base main --head arena/27785be6-studioflow --title "Production reliability & security closure"
gh pr merge <PR#> --merge   # after ALL checks green incl. Windows job
```
GitHub → Repo → Settings → General → **Visibility: Private**; Settings → Branches → Add rule for `main`: require PR, require status checks (CI, security scans, migration ledger), block force-push/direct-push.

### 2. Migration + function deploy (Supabase CLI, project `zilwgiuiygqqardzutxi`)
```bash
supabase link --project-ref zilwgiuiygqqardzutxi
supabase migration list            # DONE: 20261129120000 applied via connector 29 Nov 2026
# (db push no longer needed for this migration; keep the CLI linked for the deploy below)
# No payment Edge deploy is pending: Production is ACTIVE v110.
# Verify (SQL editor):
select jobname, schedule, active from cron.job where jobname='studioflow-payment-worker';
select public.studioflow_payment_health();
select studioflow_private.dispatch_payment_worker();  -- then check Edge logs for workerTick + health
```

### 3. Turnstile — ✅ SECRET VERIFIED LIVE (29 Nov 2026) · end-to-end verification pending
`TURNSTILE_SECRET_KEY` confirmed present in Supabase Edge secrets for `zilwgiuiygqqardzutxi` via connector re-check (`updated_at 2026-11-29T05:04:19Z`). Note: `VITE_TURNSTILE_SITE_KEY` set as an Edge secret does nothing there — it must be in the **frontend build env (Vercel)**. Remaining verification (configuration ≠ enforcement):
```bash
# 0) DONE — secret verified in Supabase (above). No further secret action needed.
# 1) Missing-token request must fail closed (run from any unrestricted shell;
#    this audit's sandbox cannot reach *.supabase.co — curl returned HTTP 000):
curl -s -X POST https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/submit-landing-lead \
  -H 'Content-Type: application/json' -d '{"lead_type":"demo_request"}'   # expect 403, nothing stored
# 2) Frontend: VITE_* keys are baked in at build time — if VITE_TURNSTILE_SITE_KEY
#    was added/changed, rebuild + redeploy the frontend, then hard-refresh and
#    confirm the Turnstile widget renders in the demo dialog.
# 3) Submit one real demo lead in the browser: expect success + a new row in
#    `landing_leads`; submit with the widget blocked/cleared: expect the
#    "complete the human verification" message and no stored row.
```

### 4. Razorpay TEST-mode lifecycle QA (test keys only, separate QA booking)
1. Pay with a failure card → booking stays retryable, `studioflow_payment_attempts` has 1 row; retry with success card → confirmed.
2. Close browser mid-checkout → webhook settles booking (check `studioflow_payment_orders.status='captured'`).
3. Pay then **never return + block webhook** (pause function 20 min) → within ≤16 min of restore, `workerTick` settles it (`stale.settled≥1` in logs).
4. Cancel captured booking → partial refund if already partially refunded, else full; totals in `studioflow_refund_events` never exceed captured; status reaches `refunded` only at 100%.
5. Resend the same webhook from Razorpay dashboard → `{duplicate:true}`, no double settle/refund.
6. Kill the function mid-refund (deploy restart) → stale `refunding` claim reclaimed after 10 min by next tick.

### 5. Alerting
Log-drain (Supabase Logs / Vercel) rules: event `studioflow_payment_health_alert` → notify ops; event `client_error_report` rate spike → notify dev. Dashboard SQL: `select public.studioflow_payment_health();`

## Remaining owner-only checklist (priority)

1. ✅ `20261128195000` and `20261129120000`–`20261129120003` are applied; `studioflow-payments` is ACTIVE v110. One worker cron, row and secret are present. No migration or payment Edge deploy remains; the 15 aged created orders and six Test-mode scenarios still need owner verification.
2. ✅ ~~Set `TURNSTILE_SECRET_KEY`~~ — **verified live in Supabase secrets 29 Nov 2026**. Still required: `VITE_TURNSTILE_SITE_KEY` in the **Vercel build env** + frontend rebuild/redeploy (Edge-secret copy is ineffective), then the 403 + real-lead verification (§3 steps 1–3).
3. 🔴 Repo Private + protect `main` (couldn't verify — connector 403).
4. 🟠 Razorpay test-mode QA (§4 above) before any live-mode reliance on the reconciler.
5. 🟠 Wire alerts (§5); confirm Windows CI job green on the PR.
6. 🟡 Optional: point `reportError` at Sentry if adopted; audit git history for ever-committed secrets (current tree clean).
