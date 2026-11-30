# StudioFlow — Production Reliability & Security Audit (Re-check)

## Post-apply verification — 30 Nov 2026

Production lists 228 applied migrations through \`20261129120003\`. \`studioflow-payments\` is ACTIVE v110; \`submit-landing-lead\` is ACTIVE v51. The payment worker is present once and active; authenticated private-schema USAGE is true and anon false. Health is \`agedCreatedOrders: 15\`, \`agedRefundRequired: 0\`, \`agedRefunding: 0\`.

The Turnstile widget now ships in the main application and its 403 retry wording is guarded by \`verify-nexora-lead-fail-closed.mjs\`. Vercel Production \`VITE_TURNSTILE_SITE_KEY\`, redeploy, and live 201/403 checks remain pending; the six Razorpay Test-mode scenarios remain owner QA.


**Date:** 29 Nov 2026 · **Base:** `main@35bc75d` (PR #205 merged) · **Branch:** `arena/27785be6-studioflow`
**Scope:** `src/`, `server.ts`+`server/`, `api/`, `supabase/functions/`, `supabase/migrations/`, `vercel.json`, `middleware.js`
**Method:** line-level grep/manual inspection. No live payment, no prod DB, no deploy performed.
**Note:** This re-audits current `main`; it supersedes the status claims in `production-reliability-audit-2026-11-29.md` where they differ. Fixes marked **[FIXED in this branch]** are in the working tree diff; everything else is a production-ready snippet to apply.

## Summary

| # | Area | Status |
|---|---|---|
| 1 | Payment failure handling | **PARTIAL** |
| 2 | Refund & cancellation | **PARTIAL** |
| 3 | Stock / slot race conditions | **PASS** |
| 4 | Crash resilience | **PARTIAL** |
| 5 | API timeouts & fallbacks | **PARTIAL → improved in this branch** |
| 6 | Duplicate requests / idempotency | **PASS (1 residual)** |
| 7 | Security & abuse | **PARTIAL** |

---

## 1. Payment Failure Handling — PARTIAL

**Evidence (good):**
- Signature + replay: `supabase/functions/studioflow-payments/index.ts:50` reads `x-razorpay-signature`; `:276-300` verifies HMAC (`payment-security.ts:signatureMatches`), rejects stale/missing `created_at`, claims event in idempotency ledger, duplicates return `{duplicate:true}`.
- `payment.captured` → `settle()` (`:253` re-fetches payment from Razorpay, checks `status==='captured'`, amount, currency, 25% deposit before `studioflow_settle_payment` RPC).
- `payment.failed` (`:342-365`) records attempt via `studioflow_record_payment_failure` (migration `20261128195000…sql:70-138`), order stays `created`/retryable — browser-close-mid-payment is reconciled by webhook, not by the tab.
- Browser-close recovery for the user who returns: `action:'reconcile'` (`:610-618`) finds captured payment under the order and settles; UI exposes it (`BookingFlow.tsx:314`, `BookingModal.tsx:1329` "Recheck payment status").
- Webhook processing failure returns **500** (not 400) so Razorpay retries (`:377-385`).

**Failure scenario (residual):** If Razorpay's webhook is *never* delivered (endpoint down > retry window, secret rotated wrongly) and the customer never returns, a captured payment sits unsettled forever: no in-repo scheduled reconciler exists. `studioflow_expire_unpaid_holds` is only called opportunistically at `index.ts:139` (inside refund-queue processing). Holds likewise expire only when some unrelated request touches the function.

**Exact fix:** schedule the existing worker actions (pg_cron + `pg_net`, or Vercel Cron → authenticated POST) every minute — the endpoints already exist and are worker-token guarded (`index.ts:503-512`):

```sql
-- Run in Supabase SQL editor (owner action); vault holds the worker token.
select cron.schedule('studioflow-payment-worker','* * * * *', $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/studioflow-payments',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-worker-token', (select decrypted_secret from vault.decrypted_secrets where name='studioflow_worker_token')),
    body := '{"action":"refunds"}'::jsonb, timeout_milliseconds := 20000);
$$);
-- Add a second job calling {"action":"reconcileStale"} once implemented:
-- orders in status='created' older than 15 min -> fetch orders/{id}/payments,
-- settle if captured (reuse settle()), else mark expired + release hold.
```
Until `reconcileStale` exists, alert on `select count(*) from studioflow_payment_orders where status='created' and created_at < now()-interval '1 hour'`.

---

## 2. Refund & Cancellation Flows — PARTIAL

**Evidence (good):** Amount-aware ledger, not boolean: `recordRefundEvent` (`index.ts:66-81`), provider reconciliation before refunding (`:86-98` lists existing Razorpay refunds), remaining-balance preparation + persisted idempotency key reused on retry (`:100-129`, `X-Refund-Idempotency`), `refund.processed/refund.failed` webhooks store real amount/status (`:367-376`), partial → `partially_refunded`, full only at 100% (migration `20261128195000…sql:223-350`), stale `refunding` lease reclaimed after 10 min (`:351-420`). Cancellation gate: refunds only for cancelled/expired bookings (`index.ts:565-577`).

**Failure scenario (was CRITICAL, [FIXED in this branch]):** Both owner cancellation paths swallowed refund failure and still announced success:
- `src/components/OwnerPosPanel.tsx:95` — `await paymentRequest('refundBooking',…).catch(()=>{})` then *"Online advances are refunded automatically"*.
- `src/App.tsx:615` — same `.catch(()=>{})` pattern in workspace status sync.

Front desk tells the customer "refunded" while no refund was even queued → chargebacks, manual reconciliation with no audit trail in UI.

**Fix applied:**
```ts
// OwnerPosPanel.tsx (applied)
const refundError = await paymentRequest('refundBooking',{bookingId:apt.id}).then(()=>null,(e:unknown)=>e);
setNotice(refundError ? 'Appointment cancelled. The online-advance refund could not be started — it remains queued; recheck Payments or contact support before telling the customer it is refunded.'
                      : 'Appointment cancelled. Online advances are refunded automatically when captured.');
// App.tsx (applied): invoke() result checked; refund.error -> setSyncError('…remains queued for retry…')
```
**Residual:** refund execution still depends on the externally-scheduled 1-minute worker (see §1 fix). If that worker is not actually configured in the Supabase project, `refund_required` rows accumulate silently. Add the §1 cron + an alert on `refund_required/refunding` age > 15 min.

---

## 3. Stock / Slot Mismatch (Concurrency) — PASS

**Evidence:** `supabase/migrations/20261127143001_booking_slot_availability_repair.sql:278,458,556,630` — `pg_advisory_xact_lock(hashtextextended(owner||stylist))` inside booking triggers/RPCs before overlap checks; `:661-668` `SELECT … FOR UPDATE` on branch rows. Cross-ledger guard: `20261127143200_cross_ledger_booking_conflicts.sql:173,359-360` advisory + shared locks across normalized/legacy ledgers. Payment registration is row-locked and returns one canonical order (`index.ts:582-606`; orphan Razorpay order created pre-registration is cancelled/reused-checked at `:470-500` for payment links).

**Failure scenario considered:** two simultaneous requests for same stylist/time — second blocks on advisory lock, then sees the first's pending/confirmed row and is rejected. No code change required. **Keep:** never bypass these RPCs with direct `studioflow_bookings` inserts from clients (RLS must keep insert via RPC only); add a CI concurrency test if `scripts/verify-payment-reliability.mjs` booking cases are extended.

---

## 4. Server & Runtime Crash Resilience — PARTIAL

**Evidence (good):** Root + per-view boundaries `src/App.tsx:88,385,394,747` (`AppErrorBoundary`), section boundary `SectionErrorBoundary.tsx`, dev-only stacks `AppErrorBoundary.tsx:14-24,60-69`, `DebugBoundary.tsx:25-34,95-99`. Express: every route wrapped in `asyncHandler` (`server/httpSafety.ts:29-38`), terminal `apiErrorHandler` (`server.ts:631`), process guards `httpSafety.ts:165+`, strict body schemas prevent the historical `.replace-on-object` process kills (`server.ts:233-235,379-382,512-516`). Payment function outer catch returns generic 503, logs via `safeLogger` (`index.ts:620-623`).

**Gaps fixed in this branch:** `SectionErrorBoundary.tsx:26` logged full `error + info.componentStack` unconditionally → now dev-only (mirrors AppErrorBoundary).

**Residual failure scenario:** no external error reporting (Sentry/etc.) anywhere — production render/API failures are only `console`/`safeLogger` lines nobody is alerted on. A broken template section can fail for days unnoticed.

**Exact fix (owner decision, snippet):**
```ts
// src/lib/reportError.ts — wire into AppErrorBoundary.componentDidCatch + window 'unhandledrejection'
export function reportError(kind: string) {
  if (import.meta.env.DEV) return;
  void fetch('/api/client-error', { method:'POST', keepalive:true,
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ kind, path: location.pathname, at: new Date().toISOString() }), // no message/stack/PII
    signal: AbortSignal.timeout(5000) }).catch(()=>{});
}
```
Rate-limit `/api/client-error` like `server.ts:602` (20/10 min/IP) and log server-side with `safeLogger`.

---

## 5. API Timeouts & Third-Party Fallbacks — PARTIAL → improved

**Evidence (good):** Razorpay/Meta/Resend/Turnstile all bounded: `studioflow-payments/index.ts:57,320` (15 s), `nexora-whatsapp-webhook/index.ts:73,200,252`, `_shared/resendEmail.ts:270` (12 s), `submit-landing-lead/index.ts:241` (8 s), CRM PATCH 5 s (`server/nexoraDemoLead.ts:181-210`), GenAI `withTimeout(…,45000)` (`server.ts:485`), staff invites `staffInvites.ts:214` already had `AbortSignal.timeout(15000)`.

**Gaps [FIXED in this branch]** — a hung `/api/*` or CDN pinned UI promises/spinners forever:
| File:Line (pre-fix) | Fix applied |
|---|---|
| `server/httpValidation.ts:223` `safeOutboundFetch` — **no timeout at all** (SSRF-safe but hang-prone) | default `AbortSignal.timeout(10_000)`, caller signal overrides |
| `src/components/AIBioModal.tsx:37` | `AbortSignal.timeout(30_000)` |
| `src/components/PromoStudio.tsx:190` (image) | `AbortSignal.timeout(60_000)` |
| `src/components/PromoStudio.tsx:226` (copy) | `AbortSignal.timeout(30_000)` |
| `src/components/customer/AIRecommendations.tsx:37` | `AbortSignal.timeout(30_000)` |
| `src/lib/appUpdates.ts:4` (45 s polling loop — hung fetch stacks) | `AbortSignal.timeout(10_000)` |

All call sites already `catch` → local fallback (bio/promo/recommendations), so timeouts degrade gracefully instead of hanging. Remaining unbounded fetches are `data:`-URL conversions (`PhotoGalleryManager.tsx:20`, `reviewPhoto.ts:7`) — local, not network; acceptable. Rule going forward: **no `fetch(` merges without `signal:`** — enforce with a grep check in `scripts/verify-*.mjs`.

---

## 6. Duplicate Requests (Idempotency) — PASS (1 residual)

**Evidence:** Frontend in-flight refs + stable request IDs: `BookingFlow.tsx:36,194-202,255,259-273` (`inFlight`, reset in `finally`), submit buttons disabled while busy (`BookingFlow.tsx:314-315`, `BookingModal.tsx:1581`), `BookingModal.tsx:508-510,587`. Backend: webhook claim ledger (§1), refund idempotency key persisted & reused (`index.ts:115-129`), payment-order registration returns canonical order (§3), receipt `eventKey: payment-receipt:${paymentId}` (`index.ts:~232`). Double-click cannot double-charge: Razorpay order is created once per booking row; second click reuses it (`index.ts:582-590`).

**Residual:** `create` creates the Razorpay order *before* DB registration (`index.ts:592-601`); two truly concurrent first-time calls can mint one orphan Razorpay order (never charged — only the registered one is handed to checkout). Cleanup: in `reconcileStale` (§1), close orders not registered after 1 h via `orders/{id}` fetch + report; no customer-facing fix needed.

---

## 7. Security & Abuse Protection — PARTIAL

**Evidence (good):** Webhook HMAC + replay window (§1); Meta `x-hub-signature-256` raw-body verify (`nexora-whatsapp-webhook/index.ts:862-866`); payments function requires Supabase user token, re-scopes booking by `customer_id`/`owner_id` (`index.ts:517,565,580` — no IDOR: booking fetched `.eq('customer_id', auth.user.id)`), worker actions need verified worker token/service key (`:503-509,388-395`); `verify_jwt=false` functions do manual auth (`supabase/config.toml` annotated per-function); RLS on new tables with browser roles revoked (migration `20261128195000…sql:37-67`); `USING(true)` policies found are all `TO service_role` or public-catalogue reads (`20261118185200…sql:171-195`, `20261113053925…sql:11-12`) — not anonymous write holes; CORS allowlist (`_shared/browserCors.ts:16-46`, payments rejects unknown origins `index.ts:26`); rate limits on AI/staff-invite/deposit/demo-lead (`server.ts:153-157,602,626`), honeypot + the shipped Turnstile widget (Vercel build key/redeploy still pending) (`server/nexoraDemoLead.ts:240-290`); no tracked `.env`, no live keys in source (`git ls-files | grep ^.env` → only `.env.example`; browser uses publishable key, `src/lib/nexoraEnv.ts:157,315` actively rejects `service_role` keys in browser env); React escapes by default — only two `dangerouslySetInnerHTML`, both JSON-LD with `<` escaped (`BodhiTreeWebsite.tsx:542`, `VogueNoirWebsite.tsx:356`).

**Gaps:**
1. **[FIXED] `supabase/functions/iron-ink-public/index.ts:45-47`** returned raw Postgres/RPC `error.message` to anonymous callers (schema/constraint disclosure) and had no body-size cap. Now: 413 over 32 KB; only known validation messages echo, unexpected errors return generic text. It is also `Access-Control-Allow-Origin: *` (`:6`) with **no rate limit** on `create_booking`/`enquiry` — public by design (anon key + validated RPCs), so add an Edge-level throttle:
```ts
// before create_booking/enquiry: reuse the studioflow_edge_rate_limit_claim RPC
// pattern from studioflow-booking-emails/index.ts:54, keyed by IP+action (e.g. 10/min).
```
2. **Repository settings (owner, unverifiable from code):** repo visibility / `main` branch protection flagged CRITICAL in the previous audit remain settings-side. Make repo private; require CI + security scans on `main`.
3. **Turnstile deployment verification remains incomplete:** the widget ships in the main app and the Edge endpoint remains fail-closed. Confirm `VITE_TURNSTILE_SITE_KEY` in Vercel Production, redeploy, and record a real token-backed 201 plus missing/invalid-token 403 with no row stored.

---

## Top 5 Immediate Action Items (financial → security)

1. **Schedule the payment/refund worker + stale-order reconciler (§1/§2).** Without it, captured-but-unsettled payments and `refund_required` rows depend on someone manually calling the function. *Financial: direct revenue/refund leakage.*
2. **Verify the refund worker exists in the real Supabase project and alert on aged `refund_required/refunding/created` rows (>15 min).** Code is correct; operations are unproven. Run Razorpay **test-mode** lifecycle: failed → retry → captured; cancel → partial → full refund; duplicate webhook delivery.
3. **Deploy this branch's fixes** (silent-refund surfacing, fetch timeouts, iron-ink error leak) and re-run full CI on the new head — previous head had failing migration-ledger/Windows jobs (see prior audit §Validation). No code here is prod-verified until CI is green.
4. **Make the GitHub repo private + protect `main`** (required checks, no direct pushes). Cheapest critical-risk closure; settings only.
5. **Add client-error reporting (§4) + confirm Turnstile live on public lead/booking forms (§7.3).** Silent production failures and unauthenticated form abuse are currently invisible.

**Validation performed for this recheck:** static inspection + `git diff` review of the 10 changed files. `npm ci`/typecheck/build were **not** run (dependencies not installed in this sandbox) — item 3 above gates release.
