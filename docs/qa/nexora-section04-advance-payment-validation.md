# Section 04 — Advance Payment & Booking Payment Verification

**Repository:** templateapp67-oss/studioflow  
**Workstream:** Stage 4, Phase 14 — Advance payment  
**PR:** https://github.com/templateapp67-oss/studioflow/pull/398    
**Scope:** Booking-specific advance collection, provider verification, duplicate/retry recovery, late capture handling and direct salon balance accounting.

> Numbering note: the supplemental Subscription Confirmation addendum also has its own Section 04 (“Native Welcome & Subscription Confirmation UI”). This document records the next section in the active booking sequence (after booking availability and appointment lifecycle), mapping to Stage 4 / Phase 14 of the master roadmap. It does not rewrite the subscription addendum.

## Implemented contract

### 25% provider-verified advance

- Continue using the existing booking-specific Razorpay Order + Checkout path for website online bookings.
- The backend computes the advance from the saved booking price in integer paise using the existing 25% ceiling rule. The browser-supplied price, notes or displayed amount are not authoritative.
- The saved order must match the booking, INR currency and exact expected advance amount.
- The booking is confirmed only by the existing server-side settlement routine after the provider payment has been fetched and verified as captured, with exact order ID, amount and currency checks.
- The existing webhook signature validation, durable webhook-event ledger and idempotent settlement RPC remain authoritative.

### Captured payment recovery / no duplicate checkout

- Before returning a previously registered order to the browser, the server checks whether Razorpay already has a captured payment for that order.
- If a capture exists, the server runs the existing row-locked settlement path first. It never returns a second Checkout payload for a captured order.
- A database order already marked captured returns an explicit already-paid response. The browser reloads the owner-authorized canonical booking state instead of opening Razorpay again.
- Unknown order state, captured amount/currency mismatch or missing verified-capture metadata fail closed. The customer is told to check status/support and not pay again.

### Hold expiry and late capture

- An on-time capture discovered after a delayed browser/webhook response continues through the existing capture-time-aware settlement path.
- A capture after hold expiry, or one that conflicts with a newly committed booking, is not allowed to confirm the expired slot; it enters the existing refund-required path.
- The existing refund worker, provider refund-list reconciliation and persisted idempotency key remain responsible for refund retries. No second refund or new charge is created by a retry.

### Marketplace Partner attribution

- Every eligible website online checkout now calls the service-role-only marketplace attribution RPC in both Test and Live key modes.
- The RPC records/verifies internal booking provenance and the immutable financial snapshot. It returns false for a regular salon with no marketplace reservation.
- This attribution call is not a Razorpay transfer and does not enable Razorpay Route, QR payouts or automatic settlement.
- Existing accounting remains: 10% platform allocation / 90% owner share from eligible advance accounting, with the remaining 75% balance collected directly by the salon. Actual Route transfers and bank credit remain separately approval/provider-dependent.

### Remaining 75% balance

- The remaining amount continues to be calculated from the canonical total less verified amount paid, using paise/rupee rounding already defined in the booking contract.
- Salon collection remains on the existing authorized `studioflow_collect_balance` RPC with cash, UPI or card methods and owner/branch staff permission checks.
- This is a direct salon-side balance record, not another customer gateway charge or a Nexora stored-value wallet.

## Verification added / required

The CI regression entry point `npm run test:booking-advance-payment` runs:

- `scripts/verify-razorpay-checkout-readiness.mjs` — booking checkout readiness, 25% amount, captured-order recovery, marketplace attribution mode, frontend no-reopen behavior and direct balance RPC.
- `scripts/verify-marketplace-checkout-origin.mjs` — marketplace reservation provenance, tenant/role boundaries and idempotent attribution.
- `scripts/verify-marketplace-booking-accounting.mjs` — 10% allocation, completion/capture gates and refund reversal replay.
- `scripts/verify-payment-reliability.mjs` — payment failure attempts, amount-aware refunds, worker reclaim and capped retry behavior.

The existing CI PostgreSQL booking-concurrency suite remains required for real disposable-PostgreSQL coverage of duplicate bookings, exact 25% settlement, hold expiry, cross-ledger conflict and late-capture races. Full regression/browser and Release Gate evidence must be attached to this PR's exact head SHA before acceptance.

## Not claimed / release boundaries

- No real Razorpay Test or Live API call, customer charge, provider webhook delivery, refund credit or bank transfer was executed while authoring this change.
- No new QR-code or Payment Link creation flow was introduced for website checkout. Website checkout remains the existing booking-specific Razorpay Orders/Checkout integration; the separate WhatsApp Payment Link flow is unchanged.
- Razorpay Route / live transfers remain disabled unless separately authorized and approved.
- No new Supabase migration was required for this Section 04 change. Existing booking-payment, marketplace attribution/accounting and refund ledgers are reused.
- Existing pending migrations were not applied. No production Supabase data was read or written. No Edge Function deployment, Render/Cloudflare/Vercel deployment, DNS or hosting configuration changed.
- Provider/device/manual acceptance remains **NOT VERIFIED** until performed in an authorized isolated Test Mode environment and, separately, through the protected production release process.

## Rollback

Revert only the Section 04 Edge Function, frontend recovery, verifier, package-script and this QA document changes. Do not delete or rewrite payment, refund, marketplace or invoice ledgers. No production rollback or migration is part of this PR.
