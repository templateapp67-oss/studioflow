# Razorpay recurring subscriptions — Test Mode gate

The recurring flow is deliberately fail-closed and Test Mode only. It does not change the existing one-time Razorpay Orders flow. Do not run a live charge, enable Live Mode for recurring, apply migrations, or deploy as part of this setup note.

## Implementation boundary

The code now contains server-priced plan selection, owner-authenticated consent persistence, one-time creation claims (so an ambiguous provider timeout cannot create a second mandate), canonical provider plan/subscription validation, hosted authorization URL handling, lifecycle webhook synchronization, customer status refresh, and cancel-at-period-end controls. The consent table and RPCs are in pending migration `20261211120000_razorpay_subscription_customer_consent.sql`; the six-file manual SQL bundle and pending migration ledger are offline review artifacts only.

Checkout remains disabled until all required conditions are met. No Razorpay plan IDs or API unlimited-cycle semantics are supplied or assumed by this repository. The following must be confirmed and configured by the authorized operator in Razorpay Test Mode first:

1. Create/identify the eight provider Test plans corresponding exactly to the server catalog (four plans × monthly/yearly), and verify each plan's INR amount, `monthly`/`yearly` period, and interval `1`. Keep the provider IDs in the server-side mapping below; never copy them into browser config.
2. Confirm for the exact Razorpay API/account version the documented representation of *unlimited* subscription cycles. Only the explicit configured value `0` currently passes the implementation's indefinite-cycle gate. Do not set it unless that meaning is independently verified against the provider account/API version.
3. Confirm Test Mode recurring authorization supports the customer-facing payment methods expected for the account (UPI AutoPay/card where available). The app only redirects to Razorpay-hosted authorization and does not collect mandate/payment credentials.
4. Review and explicitly approve the pending consent migration and policy version through the protected owner release process. Do not apply this file with ad-hoc SQL or use a migration bundle to bypass release gates.
5. Configure the server-only values on the existing Edge Function only after the above review. Never put secret values in Git, browser configuration, or this document:

   - `SUBSCRIPTION_RECURRING_TEST_CHECKOUT_ENABLED=true`
   - `SUBSCRIPTION_RAZORPAY_INDEFINITE_TOTAL_COUNT=0` (only after verified as above)
   - `SUBSCRIPTION_RAZORPAY_RECURRING_PLAN_IDS` as a JSON object with these eight keys: `lite.monthly`, `lite.annual`, `grow.monthly`, `grow.annual`, `standard.monthly`, `standard.annual`, `premium.monthly`, `premium.annual`; values must be the real Razorpay **Test** plan IDs.

   Existing Test Mode Razorpay, same-project Supabase, webhook, and Edge Function settings must independently be valid. The consent migration also expects the server-side commercial plan versions and `nexora_subscription` policy version to match the authoritative INR catalog.

Until every check passes, `recurring_catalog` should report checkout disabled and `OwnerPlanBilling` must not submit consent or initiate recurring authorization. A configured-but-unverified provider plan is not a test fixture. Do not use fabricated plan IDs in an environment.

## Customer-visible policy

Recurring renewal is indefinite until cancellation. Cancellation is requested with the provider's period-end flag and the recorded effective time must equal the verified current period end; paid access continues through that time. An unstarted mandate can be cancelled immediately before authorization. The consent closes after Razorpay confirms cancellation. There is no mid-cycle proration or refund. Razorpay-hosted authorization owns any provider-supported retry behavior; application-managed retries and grace-based suspension remain disabled. Existing one-time Orders checkout and its payment verification remain separate and unchanged.

## Offline verification performed by code

Run `npm run test:recurring-checkout`, `npm run test:recurring-subscriptions`, `node scripts/verify-razorpay-recurring-event-processing.mjs`, and `npm run test:subscription-pending-migrations`. These do not contact Razorpay or create subscriptions/charges. Provider Test Mode verification, owner-approved migration application, and Edge Function deployment are external/manual steps and are not implied by these tests.
