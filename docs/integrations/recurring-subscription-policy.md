# Recurring subscription policy scaffold

## Status and activation gate

This document defines a **Test-Mode-only implementation scaffold**. It does not authorize a live recurring checkout, create a Razorpay mandate, or change an existing one-time Order flow. The browser pricing selection remains informational. The Edge Function may return the server-authoritative recurring catalog, but `recurring_checkout_enabled` remains `false` until the renewal-count, cancellation/plan-change, and mandate policies receive approval and provider mappings are configured. No production rollout is performed by this PR.

Plan prices and tier features mirror the approved public catalog in `src/lib/nexoraPricing.ts` and `src/lib/nexoraPlanEntitlements.ts`. Only INR monthly and annual prices are represented. Provider plan IDs are intentionally `null`; no external plan ID or unapproved price is invented. Server selection must be resolved by `(plan_key, interval)` and the provider plan must match the exact catalog amount, currency, and interval before use.

## Renewal and failure handling

- Razorpay owns mandate authorization and any payment retry attempts. The application must not issue a second charge or payment retry in response to a failed renewal webhook.
- The configurable application retry checkpoints default to days 1, 3, and 5 after a failed renewal. They are reconciliation/check-in windows, not instructions to issue a charge.
- Preserve the already-paid entitlement during a 7-day grace window after a renewal failure. If a verified successful renewal arrives, restore `active`; once grace expires without recovery, transition to `paused`. Never create entitlement solely from a client return URL or checkout success callback.
- The configurable retry policy accepts 1–5 strictly increasing checkpoints (1–14 days) and a grace period from the last checkpoint through 30 days. Invalid settings fail closed.
- Renewal count (`total_count`), whether auto-renew is indefinite or fixed-term, cancellation timing, plan changes, refunds, and final grace policy remain **approval-pending**. The current implementation does not create a recurring subscription while these terms are unresolved.

## Lifecycle state model

`pending_mandate -> authenticated -> active -> renewal_due -> grace -> paused/halted`

A successful verified charge or authenticated provider resume returns a non-terminal state to `active`. Provider cancellation, expiry, and completion are terminal; stale events cannot reactivate them. Provider event IDs and subscription IDs still require the existing idempotency and exact environment/plan mapping checks before any state update.

## Mandate and customer consent

When separately approved, customer consent must name the plan, exact INR amount, monthly/annual billing frequency, renewal count, cancellation/plan-change rules, and the fact that the mandate authorizes future automatic debits. Razorpay-hosted authorization alone must present the payment methods and applicable limits supported for the configured account; the application must not claim or bypass unsupported UPI AutoPay/card limits. The customer must affirm consent before the server creates a provider subscription. No consent is recorded by the current pricing preview because final terms are not approved.

## Test expectations and remaining approval

The local catalog/state tests verify published-price parity, server-side mapping checks, retry/grace defaults, explicit-consent gating, and terminal-state monotonicity. They are offline tests and do not prove provider authorization. Before enabling any Test Mode checkout, configure approved Razorpay Test plan IDs, the approved renewal count and mandate terms, and a non-production integration environment. Live checkout stays disabled until separately authorized by product, legal, and release owners.
