# StudioFlow centralized Razorpay setup

The Supabase `studioflow-payments` function is deployed. Set these secrets in Supabase → Edge Functions → Secrets:

- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET`
- `BOOKING_RAZORPAY_MODE` — optional `test` or `live`; when omitted, the server derives it from the Razorpay key prefix.

The public checkout-capability GET reports whether the key/secret pair is configured and whether the key prefix matches the expected mode. A missing/mismatched configuration is shown in the booking UI instead of silently hiding checkout. `VITE_RAZORPAY_KEY_ID` is not sufficient to enable server-side checkout.

Use matching test credentials for a test payment first. Enable automatic capture in the Razorpay dashboard. Register the webhook URL `https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-payments` for `payment.captured` (plus `payment.failed`, `refund.processed`, `refund.failed` for ledger accuracy), using the same webhook secret. WhatsApp Payment Link bookings also require `payment_link.paid`, `payment_link.expired` and `payment_link.cancelled`. Enable live credentials only after real test checkout and webhook verification succeed. Never put the secret in frontend environment variables or source.

The checkout charges the mandatory 25% deposit, rounded up to the smallest INR unit. New Razorpay orders are created with `payment_capture: 1` so authorized payments are captured without a dashboard toggle. Booking price is taken from the published services by the backend; caller amounts/payment status are ignored. A 15-minute unpaid reservation prevents overlapping bookings. Captured payments must pass order/amount/currency verification; a browser success callback alone cannot confirm a booking. Webhooks and the customer “Recheck payment status” action recover interrupted callbacks. Repeated payment notifications are idempotent. Edge secrets are trimmed (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`); missing webhook secret does not block order creation.

If a payment arrives after a reservation expires or is cancelled, settlement flags `refund_required` and the edge function immediately calls the Razorpay refunds API for that captured payment. Cancelling a booking through `studioflow_update_booking` (including customer self-cancellation) queues a captured 25% advance automatically through `studioflow_private.queue_captured_refund`; owner/POS refund actions are idempotent against that same queue state.

The one-minute `workerTick` performs recovery before expiry: it reconciles aged orders and WhatsApp Payment Links with Razorpay, then expires unpaid holds, then processes refunds. The stale-order scan covers web/UPI-QR orders (`orders/{id}/payments` or the QR payments endpoint) and the Payment Link scan covers WhatsApp link orders through the link-specific settlement RPC; a lost `payment_link.paid` webhook therefore cannot strand a paid booking. Because a booking hold starts before its payment order, the worker also scans pending bookings whose hold expires within five minutes, with rotating windows so they cannot starve; this discovers captures made late in the hold before expiry can cancel the booking. Provider capture timestamps, not discovery time, decide whether an in-hold capture is honored. A browser-closed checkout or QR payment is discovered the same way.

Each claimed refund job is isolated: one provider failure is recorded and left in the retryable `refund_failed` state while later refunds, reconciliation and health checks continue in the same tick. A one-minute worker retries leftover refund jobs. Refunds are never invented when Razorpay credentials are missing.

The function gateway JWT verification is disabled to support Supabase's current JWT keys and Razorpay webhooks. The function validates every customer token with Auth `getUser` and verifies signed webhooks. Only the service role can call database payment settlement; tenants cannot certify payment.

Owner dashboard and customer booking lists subscribe to RLS-protected realtime events, with manual refresh retained. Account edits share one profile/services/stylists state and persist through revision-checked autosave. Cross-tab edits never overwrite unsaved local changes silently.

Unpublished owners must publish their current salon before accepting real payments/bookings. Template gallery demonstrations do not create real customer bookings.

Verification completed: frontend and Edge TypeScript checks; frontend service/slot/details/checkout/confirmation flow with isolated API fixtures; 14-template content-preservation and inline-edit tests; real Supabase rollback tests for deposit certification, privilege denial, exact amounts, idempotency, expiration and privacy. Production Edge deployment succeeded. Browser automation is unavailable. An HTTP readiness probe timed out through the workspace proxy, so the actual configured Razorpay secrets and a real payment cannot be verified here.

Supabase advisors also report existing shared-project warnings on older functions, unrelated to these new service-only payment RPCs. Payment settlement privileges are explicitly denied to customers; payment-order RLS denies browser roles. See [Supabase advisor explanations](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable). These warnings were not concealed by revoking existing application APIs.
