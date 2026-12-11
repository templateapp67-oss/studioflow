# Subscription Razorpay webhook ingress — Phase 03 work-in-progress

## Safety status

This branch hardens the existing multipurpose `studioflow-subscriptions` request boundary, but it is **not a production-ready durable-ingestion release**. Do not deploy or enable an ingestion-only acknowledgement path until the Phase 02 database contract and a verified processing worker exist.

The live `zilwgiuiygqqardzutxi` project was queried read-only during this work. The production and test webhook event tables exist, but their payload-related columns expose only `payload_sha256`; neither `public.enqueue_subscription_webhook(...)` nor `studioflow_commercial.enqueue_subscription_webhook(...)` exists. No raw payload column was found. The function currently calls the legacy `claim_subscription_webhook_event` / `claim_subscription_test_webhook_event` RPCs and executes the existing payment/refund business logic synchronously after claim. That legacy behavior is retained; this change does not acknowledge a newly received event before its existing processing finishes.

The deployed function was previously observed as active version 44. This branch is not deployed. The dashboard API returned a bundled ESZIP artifact, not readable TypeScript, so a line-by-line deployed/source comparison was not possible.

## Implemented in this branch

- A bounded 64 KiB request-body reader with sanitized read/size errors.
- Strict UTF-8 decoding and JSON-object parsing.
- HMAC-SHA256 verification against the exact original request bytes, using Web Crypto and constant-time digest comparison; crypto failures reject safely.
- Webhook event ID/type and supported payment/refund payload validation, deterministic SHA-256 fallback IDs, and exact-byte SHA-256 payload hashing.
- Handler wiring that authenticates signed webhook bytes before decoding/parsing while retaining the existing owner bearer, MFA, and email-retry worker paths.
- A 200 acknowledgement for already-persisted duplicates, including an event currently claimed by another delivery; conflicting IDs/payload hashes map to 409 when reported by the legacy RPC.
- Isolated helper verification via `npm run test:subscription-webhook-ingress`.

## Still required before Phase 03 can complete

1. Complete and verify Phase 01 authorization/configuration gaps, especially safe worker-secret provisioning and the authorized Vault/Cron management path. No secret values belong in source control, logs, or chat.
2. Implement and review Phase 02's durable RPC contract (including raw-payload persistence, conflict-safe idempotency, receipt confirmation, and an event claim/read interface) using the existing production/test ledgers rather than creating parallel tables.
3. Add a separately authenticated worker operation that reuses the existing payment/refund business logic, then test recovery/idempotency and the receipt-to-worker boundary in an isolated Edge runtime and database.
4. Verify Razorpay Dashboard Test Mode webhook settings, delivery/replay capability, and server-side mode configuration without a live financial transaction.
5. Run Deno formatting/runtime tests and the full release checks in an authorized runner. Do not deploy this branch as part of Phase 03.
