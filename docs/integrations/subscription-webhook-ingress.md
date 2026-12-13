# Razorpay subscription webhook ingress — Phase 03 implementation

For production/branch schema reconciliation, the trusted recurring mapping provisioner, and the gated Phase 07 Vault/Edge token-parity procedure, see [the Phase 02–05 reconciliation runbook](phase02-05-live-reconciliation.md).

## Implementation status

The code path in this branch implements durable, asynchronous webhook ingestion in the existing multipurpose `studioflow-subscriptions` Edge Function. Production readiness is **not verified**. A fresh read-only check on 2026-12-11 confirmed none of the four Phase 02–05 migration versions in production history; the Vault worker secret exists exactly once, but the Edge secret parity is unverified. Jobs 12 and 13 remain active and unchanged, and their current commands do not satisfy the requested worker URL/action/header/Vault-reference checks. The production function is active at version 44, but deployed-source parity is unknown. No migration, function deployment, Cron change, worker-token probe, Test Mode enqueue, or financial operation was performed.

There is also a release-source blocker: GitHub reports PR #319 OPEN, UNMERGED, and CONFLICTING. The observed `origin/main` revision `fd12bfc421833ac91a8114cf3d9ceb8fbfdef507` does not contain the four webhook migration files or the `process_subscription_webhook_events` worker action. The protected Production release workflow operates from `main`; do not deploy the branch source by bypassing that path. Restore/review the feature on the authorized mainline and resolve the PR/release gate before production rollout. A maintainer must paste the Vault-held value directly into the Supabase Dashboard Edge secret `SUBSCRIPTION_WEBHOOK_WORKER_TOKEN`; never route the value through chat, SQL output, logs, or repository files.

The retry and retention schedules have distinct responsibilities: job 12 (`* * * * *`) dispatches due webhook work; job 13 (`30 21 * * *`) purges retained payloads. Keep exactly one of each and do not repoint retention to the processing action unless a separately reviewed retention action replaces its current purge behavior. Do not modify unrelated job 10 (subscription notifications).

## Implemented in the branch

- `supabase/functions/_shared/subscriptionWebhook.ts` bounds reads to 64 KiB, rejects invalid UTF-8/JSON and malformed event metadata, validates HMAC-SHA256 over the exact original bytes before parsing, and hashes those same bytes. The supported-event allowlist is explicit: three payment events, `order.paid`, ten Razorpay subscription events, and three refund events. Razorpay documents the subscription event catalog [here](https://razorpay.com/docs/webhooks/subscriptions) and `order.paid` in its [webhook event list](https://razorpay.com/docs/webhooks).
- The payment/order worker fetches Razorpay's canonical payment/order records before recording payment attempts or activation. `order.paid` resolves exactly one captured INR payment for the verified StudioFlow order. Captured events from `payment.captured` and `order.paid` converge on the existing locked/idempotent commercial activation RPC.
- The Phase 04 idempotency migration makes payment-attempt/refund states monotonic under stale deliveries, rejects a provider payment ID reused against a different order, and adds a service-role-only existing-credit-note lookup so refund replays do not reserve another number or upload another document. Existing unique keys enforce one capture per provider payment, one invoice per payment event, one email job per payment, one refund row per provider refund, and one credit note per refund.
- **Recurring subscription events remain safely blocked, not financially processed.** The repository provisions Razorpay Orders, not Razorpay Subscription objects; it has no persisted provider-subscription-to-workspace mapping or transactional recurring-period activation RPC. The worker verifies the canonical Razorpay subscription (and the canonical captured payment for `subscription.charged`) and then leaves the durable receipt failed with `SUBSCRIPTION_MAPPING_OR_RENEWAL_LEDGER_NOT_CONFIGURED`. It does not infer an owner from webhook notes, activate a term, issue an invoice, or send a payment email. Phase 04 cannot be declared complete until that mapping and atomic renewal workflow exist and are tested.

- The signed webhook path verifies the raw bytes with HMAC-SHA256 before decoding or parsing, then invokes a mode-specific durable enqueue RPC with the original UTF-8 payload and SHA-256 hash. PostgREST is abort-bounded at 1.6 seconds; timeout/error returns retryable 503, event-ID/payload conflict returns 409, and only a confirmed receipt gets HTTP 200 with the exact body `{"status":"ok"}`. Accepted duplicates use the same response.
- `supabase/migrations/20261211100000_subscription_webhook_durable_ingress.sql` extends the existing production and Test Mode ledgers, adds conflict-safe enqueue and `SKIP LOCKED` worker-claim RPCs, and never creates a second ledger. Old rows remain valid; a duplicate delivery cannot rewrite the event's identity/hash.
- The dispatch/retry migration retains original raw payloads through successful processing, retry, dead-lettering, and authorized manual requeue; retention must be handled by the separately reviewed retention policy. Raw payloads are never added to application logs or worker responses.
- The separate `process_subscription_webhook_events` action requires `SUBSCRIPTION_WEBHOOK_WORKER_TOKEN` via `x-subscription-webhook-worker-token`. It claims one receipt per call, re-hashes and re-validates it, then reuses the existing provider-verified payment/refund business logic and finishes the same ledger row. Worker claim, finalize, and manual-requeue PostgREST calls are abort-bounded at ten seconds and fail closed on timeout; Razorpay API calls are bounded at 15 seconds. Claims use token-bound ten-minute leases and expired leases are reclaimable; the queue caps attempts at 20, exponentially backs off to one hour, and routes exhausted/review-required events to dead-letter/review states.
- Dead-letter/review reprocessing is exposed only through the authenticated `requeue_subscription_webhook` action after verified app-admin and MFA checks (when enrolled); the action is pinned to the currently configured Live/Test mode and records actor plus a restricted reason code in a service-only audit table. The requeue mutates the queue state, not the original receipt payload.
- The Phase 05 migration reconciles the existing Cron dispatcher URL, action, and token header with the deployed function contract. It deliberately does not schedule, enable, disable, or otherwise mutate Cron; Phase 07 owns activation and secure secret provisioning.
- Test Mode uses its own existing `subscription_test_webhook_events` ledger and payment-verification path. It cannot activate live access or issue live invoices. Live payment/refund verification, checkout, owner authorization, MFA, email retries, CORS and method restrictions remain in the existing function.

## Required before activation or a completion verdict

1. Review and apply the additive migration through the authorized release path to the existing project; verify live/Test RPC signatures and the raw-payload column afterward. This branch does not apply it automatically.
2. Provision `SUBSCRIPTION_WEBHOOK_WORKER_TOKEN` securely in the function's secret store. Do not commit or share the value.
3. For Phase 07, first resolve the active Cron/dispatcher mismatch documented above. Confirm that the reviewed Phase 05 dispatcher migration is applied, then securely provision the exact matching worker token in Vault and Edge secrets and verify parity without exposing its value. Do not activate or alter production Cron as part of Phase 05; avoid creating a duplicate schedule because a one-minute job already exists.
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
