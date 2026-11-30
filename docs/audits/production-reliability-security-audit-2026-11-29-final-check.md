# StudioFlow — Production Reliability & Security Audit (Final Check)

## Production post-apply status — 30 Nov 2026

This 29 Nov final-check audit is historical where it describes an unapplied worker migration. Live Supabase now reports 228 applied migrations through \`20261129120003\`, \`studioflow-payments\` ACTIVE v110, \`submit-landing-lead\` ACTIVE v51, one active worker cron/row/Vault secret, authenticated private-schema USAGE true and anon false. Health is \`agedCreatedOrders: 15\`, \`agedRefundRequired: 0\`, \`agedRefunding: 0\`.

The migration apply and payment Edge deployment are complete. Remaining owner actions: Vercel Production \`VITE_TURNSTILE_SITE_KEY\` + redeploy + live 201/403 lead evidence, and all six Razorpay Test-mode scenarios.


**Date:** 29 Nov 2026 · **Base:** `main@35bc75d` · **Branch:** `arena/27785be6-studioflow` (includes prior re-check fixes)
**Verified by actually running:** `npm ci`, `npm run lint`, `npm run lint:edge`, `npm run build`, all offline verifiers, PGlite migration tests (see §Validation). No prod DB, no live Razorpay, no deploy.

## What changed in this pass

| Task | Files |
|---|---|
| 1-min worker + stale reconciler + alerting | `supabase/functions/studioflow-payments/index.ts` (`reconcileStaleOrders`, `paymentHealth`, `workerTick`/`paymentHealth` actions), **new** `supabase/migrations/20261129120000_studioflow_payment_worker_schedule.sql`, `docs/integrations/release-pending-migrations.json` |
| Turnstile enforcement (frontend) | **new** `src/components/TurnstileWidget.tsx`, `src/components/nexora-pricing/DemoProvider.tsx`, `src/lib/nexoraLandingData.ts` (`turnstile_token`), `.env.example` (`VITE_TURNSTILE_SITE_KEY`) |
| Error reporting | **new** `src/lib/reportError.ts`, `server.ts` (`POST /api/client-error`, rate-limited, safeLogger), `src/components/AppErrorBoundary.tsx`, `src/components/SectionErrorBoundary.tsx`, `src/main.tsx` (global rejection/error hooks) |
| CI regression fix | `scripts/verify-http-validation.ts` (guard-line contract updated for the timeout change — was the **only** failing suite, 209/210 → 210/210) |
| Prior re-check fixes (still in branch) | silent-refund surfacing (`App.tsx`, `OwnerPosPanel.tsx`), 6 fetch timeouts, iron-ink error-leak/body-cap |

---

## 1. Payment Failure Handling — PARTIAL (code PASS, deployment pending)

- **Refs:** webhook HMAC+replay `studioflow-payments/index.ts:276-300`; `payment.captured`→`settle()` re-verifies provider/amount/currency `:253`; `payment.failed` ledger `:342-365` + migration `20261128195000:70-138`; user `reconcile` `:646+`.
- **New:** `reconcileStaleOrders()` — every worker tick scans `status='created'` orders >15 min (limit 10), fetches `orders/{id}/payments` from Razorpay, settles if captured. Concurrency-safe: `settle()` re-verifies and the settle RPC row-locks the order, so webhook-vs-worker races cannot double-settle. Unpaid stale holds are released by `studioflow_expire_unpaid_holds` inside `processRefundQueue`.
- **Failure scenario closed:** webhook never delivered + customer never returns → previously unsettled forever; now settled within ~16 min of capture.
- **Superseded 30 Nov:** migration `20261129120000` is applied and the payment worker is live; `studioflow-payments` is ACTIVE v110. No migration apply or Edge deploy remains. The 15 aged `created` orders still need Test-mode reconciliation QA.

## 2. Refund & Cancellation — PARTIAL (code PASS, deployment pending)

- **Refs:** amount-aware ledger `index.ts:66-129`, refund webhooks `:367-376`, migration `20261128195000:223-420` (partial states, stale-claim reclaim), silent-failure UI fix `OwnerPosPanel.tsx`, `App.tsx:615`.
- **New:** `paymentHealth()` counts aged `refund_required`/`refunding` (>15 min) and aged `created` (>60 min, ≥5) and emits structured `studioflow_payment_health_alert` via `safeLogger`; same counts exposed as worker-authenticated `paymentHealth` action and SQL `studioflow_payment_health()`. Wire a log-drain alert on that event name.
- **Failure scenario closed:** refund queue silently accumulating — now processed every minute (cron, §3 table) and alerted when aged.

## 3. Stock / Slot Race Conditions — PASS

- **Refs:** `20261127143001:278,458,556,630` advisory xact locks, `:661-668 FOR UPDATE`; cross-ledger `20261127143200:173,359-360`.
- **Verified:** `verify-postgres-booking-concurrency` is CI-gated (skipped offline here); offline SQL suite PASS. No change needed.

## 4. Crash Resilience — PARTIAL → PASS (in-app), alerting owner-wired

- **Refs:** boundaries `App.tsx:88,385,394,747`; dev-only stacks `AppErrorBoundary.tsx:14-24`; `asyncHandler`/`apiErrorHandler` `server/httpSafety.ts:29`, `server.ts:631+`.
- **New:** `reportError(kind)` — kind/path/timestamp only (no message/stack/PII), 1/min/kind dedupe, `keepalive`, 5 s timeout → `POST /api/client-error` (30/10 min/IP, always 204, `safeLogger.error('client_error_report')`). Wired: `AppErrorBoundary`, `SectionErrorBoundary`, `window.unhandledrejection`/`error` (`main.tsx`).
- **Residual:** on Vercel static hosting `/api/client-error` 404s (fetch swallowed — harmless); point the same payload at your log drain/Sentry DSN if adopted. Edge/worker paths already log via `safeLogger` + the new health alert.

## 5. API Timeouts & Fallbacks — PASS

- **Refs:** Razorpay/Meta 15 s, Resend 12 s, Turnstile 8 s (`submit-landing-lead:241`), GenAI 45 s (`server.ts:485`).
- **Fixed previously + this pass:** `safeOutboundFetch` 10 s default (`httpValidation.ts:226`), AI UI fetches 30/60 s, app-update poll 10 s. All degrade to local fallbacks. `verify-http-validation` (102 assertions) now also guards the timeout-bearing guard line.

## 6. Duplicate Requests / Idempotency — PASS

- **Refs:** `BookingFlow.tsx:36,194-273` in-flight + stable IDs; canonical order `index.ts:582-606`; webhook claim ledger; persisted refund `X-Refund-Idempotency` (`:115-129`); worker tick is itself idempotent (claim RPC `SKIP LOCKED`, settle row-lock, refund ledger caps at captured amount — re-running a tick is a no-op).
- **Residual (accepted):** concurrent first `create` can mint one orphan Razorpay order (never handed to checkout/charged); stale scan now surfaces aged `created` orders for cleanup visibility.

## 7. Security & Abuse — PARTIAL (owner settings remain)

- **Turnstile (was: Edge fail-closed but no widget existed → tokens could never be supplied):** `submit-landing-lead/index.ts:230-253,319-322` already rejected missing/invalid tokens fail-closed. **New frontend:** `TurnstileWidget` loads Cloudflare's script only when `VITE_TURNSTILE_SITE_KEY` is set, blocks submit without a token (`DemoProvider.tsx:98-100`), sends `turnstile_token` (primary) / `turnstileToken` (server fallback), clears after use (single-use). Honeypot + timing + rate-limit remain layered underneath. **Dev/local:** leave both env keys unset — widget hidden, behaviour unchanged; if the secret is set alone, Edge correctly 403s (documented in `.env.example`).
- **Verified clean:** no tracked `.env`, no live keys in source (grep sweep), `USING(true)` policies are service-role/public-read only, payments function scopes bookings by `customer_id`/`owner_id` (no IDOR), iron-ink no longer leaks DB errors + 32 KB cap.
- **Worker auth:** token is Vault-stored, SHA-256 hash only in `studioflow_private.payment_worker` (RLS on, browser roles revoked); dispatch no-ops without the secret; `studioflow_payments_verify_worker` is service-role-only.

## Validation (actually run in this sandbox)

| Command | Result |
|---|---|
| `npm ci` | PASS (264 pkgs) |
| `npm run lint` / `lint:edge` | PASS / PASS |
| `npm run build` | PASS |
| `verify-supabase-migration-history` | PASS (224 sources; new migration listed pending) |
| `verify-sql-migrations` | PASS (58 backend migrations, 108 RPCs, RLS) |
| `verify-payment-reliability` | PASS (incl. failed-attempt idempotency, partial refunds, stale-claim recovery) |
| New migration PGlite test (applied **twice**) | PASS — `studioflow_payment_health()` returns counts, `verify_worker('bad')=false` |
| `verify-whatsapp-release-plan`, `verify-edge-functions` | PASS |
| `run-all-verifications` | **210/210 PASS** (6 browser/live suites skipped — need a browser/disposable PG) |
| `node --test tests/*.test.mjs` | 12 pass / 0 fail |
| Not run | Windows PowerShell job (`ci.yml:73`) — no Windows runner here; the earlier failure mode (migration ledger) is exactly what now passes. Live Supabase/Razorpay — owner QA below. |

## Owner checklist (priority order)

1. **Merge this branch after CI green** (incl. Windows job) — then make the repo **private** and enable **`main` branch protection** (required: Lint/typecheck/build, migration-ledger, security scans; no direct pushes).
2. **Already applied and deployed (verified 30 Nov):** `20261128195000` and `20261129120000`–`20261129120003` are in Production history; `studioflow-payments` is ACTIVE v110. Use the current runbook's read-only worker/health queries; do not reapply migrations.
3. **Deploy `studioflow-payments` Edge Function** (new `workerTick`/`paymentHealth` actions) *before/with* step 2.
4. **Set Turnstile keys together:** `TURNSTILE_SECRET_KEY` (Edge secrets) + `VITE_TURNSTILE_SITE_KEY` (build env), redeploy, submit one real demo lead and one bot-style (no token → expect 403, nothing stored).
5. **Razorpay test-mode lifecycle QA:** failed payment → retry → captured; browser-close mid-payment (webhook settles); close + never return (stale reconciler settles ≤16 min); cancel captured booking → partial → full refund; duplicate webhook delivery (ledger dedupes); kill worker mid-refund (stale claim reclaimed in 10 min).
6. **Wire alerts:** log-drain rules on `studioflow_payment_health_alert` and `client_error_report`; dashboard query `select public.studioflow_payment_health();`.
7. Rotate any credential ever committed historically (run GitHub secret scanning) — none found in current tree, history not audited here.
