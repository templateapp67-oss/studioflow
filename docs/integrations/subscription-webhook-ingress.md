# Razorpay subscription webhook ingress — Phase 03 implementation

## Implementation status

The code path in this branch now implements durable, asynchronous webhook ingestion in the existing multipurpose `studioflow-subscriptions` Edge Function. The implementation is **not production-active**: the database migration is not applied to the live project, the worker secret/scheduler are not configured, and the Edge Function is not deployed. Keep Razorpay ingestion disabled until the operational gates below are completed and verified.

The existing Supabase project `zilwgiuiygqqardzutxi` was queried read-only. At the time of verification, its production and Test Mode webhook ledgers contained payload hashes but no `raw_payload` column; the new enqueue/claim RPCs were absent. The live migration history also did not include `20261211100000_subscription_webhook_durable_ingress`. A fresh function metadata query reports `studioflow-subscriptions` ACTIVE at version 44 with JWT gateway verification disabled. Supabase's function-source response is an ESZIP binary bundle (not source text), so a textual deployed-source diff could not be independently established from that response. No live schema mutation or function deployment was performed.

## Implemented in the branch

- `supabase/functions/_shared/subscriptionWebhook.ts` bounds reads to 64 KiB, rejects invalid UTF-8/JSON and malformed event metadata, validates HMAC-SHA256 over the exact original bytes before parsing, and hashes those same bytes. The supported-event allowlist is explicit: three payment events, `order.paid`, ten Razorpay subscription events, and three refund events. Razorpay documents the subscription event catalog [here](https://razorpay.com/docs/webhooks/subscriptions) and `order.paid` in its [webhook event list](https://razorpay.com/docs/webhooks).
- The payment/order worker fetches Razorpay's canonical payment/order records before recording payment attempts or activation. `order.paid` resolves exactly one captured INR payment for the verified StudioFlow order. Captured events from `payment.captured` and `order.paid` converge on the existing locked/idempotent commercial activation RPC.
- The Phase 04 idempotency migration makes payment-attempt/refund states monotonic under stale deliveries, rejects a provider payment ID reused against a different order, and adds a service-role-only existing-credit-note lookup so refund replays do not reserve another number or upload another document. Existing unique keys enforce one capture per provider payment, one invoice per payment event, one email job per payment, one refund row per provider refund, and one credit note per refund.
- **Recurring subscription events remain safely blocked, not financially processed.** The repository provisions Razorpay Orders, not Razorpay Subscription objects; it has no persisted provider-subscription-to-workspace mapping or transactional recurring-period activation RPC. The worker verifies the canonical Razorpay subscription (and the canonical captured payment for `subscription.charged`) and then leaves the durable receipt failed with `SUBSCRIPTION_MAPPING_OR_RENEWAL_LEDGER_NOT_CONFIGURED`. It does not infer an owner from webhook notes, activate a term, issue an invoice, or send a payment email. Phase 04 cannot be declared complete until that mapping and atomic renewal workflow exist and are tested.

- The signed webhook path verifies the raw bytes with HMAC-SHA256 before decoding or parsing, then invokes a mode-specific durable enqueue RPC with the original UTF-8 payload and SHA-256 hash. PostgREST is abort-bounded at 1.6 seconds; timeout/error returns retryable 503, event-ID/payload conflict returns 409, and only a confirmed receipt gets HTTP 200 with the exact body `{"status":"ok"}`. Accepted duplicates use the same response.
- `supabase/migrations/20261211100000_subscription_webhook_durable_ingress.sql` extends the existing production and Test Mode ledgers, adds conflict-safe enqueue and `SKIP LOCKED` worker-claim RPCs, and never creates a second ledger. Old rows remain valid; a duplicate delivery cannot rewrite the event's identity/hash.
- Successful processing clears raw payload text while preserving the SHA-256, event metadata and status. Failed events retain their payload for retry. Raw payloads are never added to application logs or worker responses.
- The separate `process_subscription_webhook_events` action requires `SUBSCRIPTION_WEBHOOK_WORKER_TOKEN` via `x-subscription-webhook-worker-token`. It claims one receipt per call, re-hashes and re-validates it, then reuses the existing provider-verified payment/refund business logic and finishes the same ledger row. A stale processing lease can be recovered after five minutes.
- Test Mode uses its own existing `subscription_test_webhook_events` ledger and payment-verification path. It cannot activate live access or issue live invoices. Live payment/refund verification, checkout, owner authorization, MFA, email retries, CORS and method restrictions remain in the existing function.

## Required before activation or a completion verdict

1. Review and apply the additive migration through the authorized release path to the existing project; verify live/Test RPC signatures and the raw-payload column afterward. This branch does not apply it automatically.
2. Provision `SUBSCRIPTION_WEBHOOK_WORKER_TOKEN` securely in the function's secret store. Do not commit or share the value.
3. Set up an authorized scheduler to call the worker action on the function's URL with the token header. The function does not self-schedule; do not enable Cron or an external scheduler until its authentication and ownership have been approved.
4. Verify Razorpay Dashboard Test Mode endpoint, secret, delivery configuration and replay capability. Do not use real transactions or replay historical financial events.
5. Run Deno/Edge runtime and isolated database integration tests, verify a fresh Test Mode event is durably acknowledged before worker processing, and measure acknowledgement latency and crash/retry behavior. Existing local Node/PGlite tests do not prove hosted Edge runtime latency.
6. Re-run release checks and have the authorized reviewer resolve the PR release gate. Do not deploy or enable production ingestion as part of this branch task.

## Local verification

- `npm run test:subscription-webhook-ingress`
- `npm run test:subscription-webhook-queue`
- `npx deno fmt --check supabase/functions/_shared/subscriptionWebhook.ts tests/subscriptionWebhook.deno.test.ts`
- `npx deno check --node-modules-dir=auto supabase/functions/studioflow-subscriptions/index.ts tests/subscriptionWebhook.deno.test.ts`
- `npx deno test tests/subscriptionWebhook.deno.test.ts`
- `npm run lint:edge`
- Existing subscription lifecycle, webhook-security, payment, refund and invoice verifiers.

These prove source and offline database behavior only, not production configuration or deployment readiness.
