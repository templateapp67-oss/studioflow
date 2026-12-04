# Razorpay Live UPI / QR for NEXORA SalonOS subscriptions

## What caused the production UPI failure

The production-facing subscription UI was hard-wired to require an `rzp_test_` key and display a Test Mode checkout label. The production subscription Edge Function also accepted the isolated Test ledger from the public website. That made a sandbox payment path available on the real production domain. Test Mode is suitable for simulated payments; it is not a route for a customer's real UPI app or production QR payment. The actual deployed secret values are not exposed by this source audit, so the live/test key pair must still be verified by its secret name/configuration and Razorpay Dashboard before release.

The subscription flow already uses Razorpay Standard Checkout. The server creates the Razorpay Order and the browser passes its returned `key_id`, `order_id`, integer-paise `amount`, and `currency` to the Razorpay Checkout SDK. The subscription checkout modules audited here do not construct a custom `upi://pay` URL or hardcode `random@razorpay`; Razorpay owns the UPI Intent / QR payload and merchant identity in hosted checkout. The displayed merchant name is not controlled by the browser code. Verify that the Razorpay Live account is owned by the correct NEXORA legal entity and displays the expected verified merchant name before accepting a real payment. If UPI continues to display `MeriPahalFastHelp` or another unexpected merchant identity after switching to the correct Live account, stop and resolve the merchant profile/account mapping with Razorpay before collecting payment.

## Required production secrets

In Supabase Dashboard → project `zilwgiuiygqqardzutxi` → Edge Functions → Secrets, configure the following server-side values for the subscription gateway:

| Secret | Production value / requirement |
| --- | --- |
| `SUBSCRIPTION_RAZORPAY_MODE` | `LIVE` |
| `SUBSCRIPTION_RAZORPAY_KEY_ID` | Live key ID beginning `rzp_live_` |
| `SUBSCRIPTION_RAZORPAY_KEY_SECRET` | Matching Live key secret from the same Razorpay account/mode |
| `SUBSCRIPTION_RAZORPAY_WEBHOOK_SECRET` | Signing secret for the configured subscription webhook |
| `SUBSCRIPTION_CHECKOUT_ENABLED` | `true` after acceptance checks |
| `SUBSCRIPTION_LIVE_RELEASE_APPROVED` | `true` only after the commercial / payment release owner approves Live billing |

The existing Live checkout tax readiness gate must also pass:

- `SUBSCRIPTION_INVOICE_ISSUANCE_ENABLED=true`
- `SUBSCRIPTION_SUPPLIER_DETAILS_VERIFIED=true`
- `SUBSCRIPTION_TAX_CLASSIFICATION_VERIFIED=true`
- Valid supplier GSTIN, matching two-digit state code, legal name, address, SAC code and GST rate basis points.

Never add the Razorpay key secret or webhook secret to Vercel, any `VITE_*` browser variable, Git, SQL, screenshots, or support tickets. The browser receives only the public Live key ID as part of the server-created Standard Checkout response. Check secret names/configuration without printing their values.

## Order and Checkout contract

For the Standard annual plan at ₹24,990, the order amount must be `2499000` (paise), and currency must be `INR`. The server must create the order through Razorpay's Orders API using the selected server-priced subscription record; it must validate the returned provider order ID, amount, currency, receipt and owner/order metadata before binding the order.

The browser must pass the server response to Razorpay Standard Checkout:

- `key: order.key_id` — must begin `rzp_live_` on the production website.
- `order_id: order.order_id` — the verified Razorpay Order ID returned by the server.
- `amount: order.amount` — integer paise, exactly equal to the selected server-priced plan total.
- `currency: order.currency` — `INR`.

The signed payment callback is verified server-side against the matching Live key secret and provider order/payment records. Browser-supplied prices, VPAs, payment status, and mode are never authoritative.

## Environment guardrails

- `nexorasalon.online` and `www.nexorasalon.online` are Live-only for new subscription orders. The Edge Function rejects a production-origin `create_order` request unless it is configured for `LIVE` with an `rzp_live_` key.
- The frontend independently rejects a Test mode order/key on those production hostnames.
- Scoped Vercel preview builds may continue using `rzp_test_` and the isolated `subscription_test_*` ledger. They must not create live subscription terms or invoices.
- Provider webhooks without a browser Origin may continue reconciling signed events; the new origin guard is for browser checkout creation, not a blanket webhook rejection.
- No custom UPI intent URL, VPA, payee name, or QR data belongs in application source.

## Acceptance checks before turning on Live checkout

1. Confirm the exact production Supabase project and that the gateway mode/key ID pairing is `LIVE` + `rzp_live_`.
2. Confirm the Razorpay account is Live Mode, the merchant account is verified/activated for UPI, and UPI Intent plus QR are enabled for that merchant. If UPI is not enabled on the Razorpay account, code changes alone cannot enable it.
3. Check the Standard Checkout response uses the correct Live public key ID, provider order ID, exact paise amount and INR currency.
4. Run one owner-approved, controlled Live transaction at the intended amount and confirm the UPI app displays the expected verified merchant/payee identity. Do not test with an unknown VPA or payee.
5. Confirm the server verifies the captured payment, activates the matching subscription term once, and creates the single matching GST invoice / receipt flow.
6. Confirm the signed Live webhook and duplicate callback are idempotent. Keep Test-mode browser tests on a preview origin.

This runbook does not change production secrets, deploy functions, turn on Live billing, or initiate a charge. Those actions require the separately approved release/configuration process.
