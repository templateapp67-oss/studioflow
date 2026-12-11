# Phases 02–05 live reconciliation and release gates

**Project:** `zilwgiuiygqqardzutxi`
**Observation date:** 2026-12-11
**Branch:** `arena/90912979-studioflow`, PR #319

This is a read-only production inventory plus an offline-verified migration plan. No live migration, Cron change, secret update, Edge deployment, provider charge, or financial-record mutation was performed.

## Read-only production observations

- Recorded migration history ends at `20261210120500_studioflow_slot_pass_ownership_history`. The four Phase 02–05 migration versions below are not present in the returned history. The live database nevertheless contains some untracked/partially reconciled webhook objects, so schema presence is not proof that the versioned migrations ran.
- Both existing webhook ledgers already have `raw_payload`, `retry_count`, `next_retry_at`, `dispatch_status`, dispatch token/lease/error/completion fields. Their observed `dispatch_status` default is `legacy`; `processing_result` was not present in the column inventory. The Phase 05 migration backfills raw-payload rows in `legacy` to `queued`/`retry`/`completed` as appropriate, adds missing columns, and changes the default to `queued`.
- Live has a unified five-argument `public.enqueue_subscription_webhook(mode,event_id,event_type,payload_hash,raw_payload)`, a tokenized `claim_subscription_webhook_dispatch(text)`, a five-argument `finish_subscription_webhook_dispatch(text,uuid,uuid,text,text)`, and a two-argument `requeue_subscription_webhook(text,text)`. Live also exposes older singular tokenless claim/finalize functions to `service_role`.
- The Phase 05 migration preserves the five-argument enqueue and finish entry points as compatibility adapters to the new mode-specific durable write/finalize logic. It disables the old tokenless singular claims/finalizers and the unaudited two-argument requeue, while retaining the active Cron role's ability to call the dispatcher. Existing rows and event identities are not deleted or rewritten.
- `studioflow-subscription-webhook-retry` is active each minute; the retention job is active daily. The current live dispatcher targets the wrong Edge URL/action/header. The existing dispatcher is Vault-gated. The requested Vault secret and Edge secret were absent from the last metadata checks. These facts do not prove worker delivery.
- The recurring-mapping tables and `register_razorpay_subscription_mapping` RPC were absent from live. The current deployed Edge Function is `studioflow-subscriptions`; deployed source parity was not verified.

## Versioned migration order and verification

Apply these files in exact timestamp order through the authorized release path:

1. `20261211100000_subscription_webhook_durable_ingress.sql`
2. `20261211103000_subscription_event_idempotency.sql`
3. `20261211110000_razorpay_subscription_event_processing.sql`
4. `20261211113000_subscription_webhook_dispatch_claims.sql`

The offline PGlite chain applies the four migrations in order and reapplies them. A separate live-drift fixture models the existing `legacy` default, legacy overloads, and service-role grants; it verifies backfill, the compatibility enqueue adapter, and removal of old claim/requeue access. This is not a substitute for hosted branch integration tests.

`docs/integrations/release-pending-migrations.json` records each migration's SHA-256. Recompute those checksums after any SQL edit.

## Trusted recurring subscription mapping provisioner

`studioflow-subscriptions` exposes `provision_razorpay_subscription_mapping` only to a verified app administrator with MFA enrolled and satisfied. The server fetches the canonical Razorpay subscription and plan, checks their identities/status/currency/amount, then calls the service-role-only `register_razorpay_subscription_mapping` RPC. The RPC binds the mapping to the selected existing owner, plan version, policy version, and exact INR plan amount; uniqueness conflicts fail closed. A Test-mode provisioner writes only a Test mapping. This operation creates no charge or entitlement. It can be retried idempotently and does not require direct database edits.

The existing customer checkout still creates Razorpay **Orders**, not Razorpay Subscriptions. The repository has no approved provider-plan catalog, renewal-count policy, recurring mandate UI/consent flow, or provider-subscription creation endpoint. Therefore this admin provisioning route can safely register an already-created and provider-verified subscription, but it does not introduce or activate a new recurring checkout flow. No plan IDs, `total_count`, or consent policy were invented. Do not enable recurring customer checkout until those product/provider settings are explicitly configured and tested in Test Mode.

## Phase 07 secret-parity procedure (not run)

1. Deploy the reviewed Edge Function and migration only in the approved sequence; keep the existing one-minute schedule (do not create a duplicate).
2. Generate one new high-entropy worker token in a secure operator environment. Set the exact same value as Edge secret `SUBSCRIPTION_WEBHOOK_WORKER_TOKEN` and Vault secret `studioflow_subscription_webhook_worker` using secure secret-management channels; never put it in SQL literals, logs, PR comments, or chat.
3. From a privileged SQL session, call `studioflow_commercial.verify_subscription_webhook_worker_token()` and retain only its returned `net` request ID. Check the corresponding `net._http_response` status/body for HTTP 200 and `{"authorized":true}`. This probe sends the Vault value only as the authentication header and does not claim or process a receipt.
4. Only after parity succeeds, inspect the already-active retry Cron's subsequent delivery/worker result and exercise Test Mode with a non-financial fixture. Do not use a Live charge. If either secret is missing or mismatched, the verifier/worker returns failure and Cron must not process an event.

No production secret value or response header is stored in this repository. Migration and production activation remain gated for Phase 07.
