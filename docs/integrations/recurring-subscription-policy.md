# Recurring subscription implementation status

## Approved behavior and activation gate

Recurring checkout/mandate consent is approved for implementation and Test Mode validation. The customer policy decisions for this run are: automatic renewal has no fixed cycle count (subject to a verified Razorpay-supported representation), and cancellation is requested for the end of the current paid billing period. Payment-failure retries and application grace enforcement remain disabled. These decisions do **not** authorize a production rollout, live customer charges, or merging PR #319; required release review and the `release-gate-reviewed` label remain external governance steps.

The current branch is still a fail-closed catalog/preview scaffold. It does not create Razorpay Subscriptions or persist consent. Provider plan IDs remain unset. Do not enable checkout until all provider configuration and database-consent/state flows are implemented and verified. The pricing catalog is not a substitute for the Razorpay Plan objects.

Plan prices and tier features mirror the published INR catalog in `src/lib/nexoraPricing.ts` and `src/lib/nexoraPlanEntitlements.ts`. Server selection must use `(plan_key, interval)` and compare the provider's canonical plan amount, currency, and interval. The browser must never choose a charge amount or grant entitlement.

## Mandate, retries, and entitlement behavior

- Authorization must use Razorpay-hosted mandate authorization. The application must not collect card/UPI credentials.
- Application-initiated payment retries and grace-based entitlement suspension are explicitly disabled. Failed payment events alone must not remove already-paid entitlement. Only a verified provider lifecycle state may update the subscription status; do not issue a second payment attempt from webhook processing.
- Razorpay's exact API support for a no-fixed-cycle/indefinite subscription must be verified against the account's supported API contract before constructing a request. Do not substitute an arbitrary `total_count`, maximum-cycle count, or undocumented sentinel.
- Cancellation is intended to take effect at the end of the current paid period. A customer-facing cancellation action must first verify the provider's supported cancel-at-cycle-end semantics and persist the request/audit before reporting success.

## Lifecycle and customer audit requirements

Before checkout can be enabled, persist consent server-side with the authenticated actor, timestamp, catalog plan key and interval, exact INR amount, provider plan ID, consent/disclosure version and affirmative acknowledgement. Bind that record to the created provider subscription idempotently. Failed/ambiguous provider calls must be recoverable without creating duplicate subscriptions or losing the consent audit.

Status/management data must be derived from the service-side subscription mapping and verified provider state, never from checkout callbacks or customer-supplied notes. Display mandate/lifecycle status and provider billing-period dates. Only expose cancel-at-period-end when supported and record the resulting request.

## Verification boundary and remaining external work

The offline catalog verifier checks published-price parity, provider mapping validation, disabled retry/grace enforcement, consent gating, and lifecycle transitions. It does not prove Razorpay's no-fixed-cycle support or exercise a provider subscription. Test Mode still requires approved provider plan IDs and credentials, a configured isolated database target, and a non-production end-to-end test. No production migration, Edge Function deployment, Vault change, or Cron change is authorized in this PR task. Live checkout remains behind release governance and must not be enabled by this code change.
