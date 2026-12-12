# Phases 02–05 live reconciliation and release gates

**Project:** `zilwgiuiygqqardzutxi`
**Observation date:** 2026-12-12
**Branch:** `arena/90912979-studioflow`, PR #319

This is a read-only production inventory plus an offline-verified migration plan. No live migration, Cron change, secret update, Edge deployment, provider charge, or financial-record mutation was performed.

## Read-only production observations

- A fresh read-only exact-version query of `supabase_migrations.schema_migrations` on 2026-12-12 confirms `20261210120300_harden_public_social_video_publication`, `20261210120400_staff_attendance`, `20261210120500_studioflow_slot_pass_ownership_history`, and `20261211000100_customer_booking_optional_receipt_email` are recorded as applied; the latest recorded version is `20261211000100_customer_booking_optional_receipt_email`. This conflicts with `release-pending-migrations.json`, which still lists those four versions as pending. Do not change the manifest or infer approval from this discrepancy; an authorized code owner must reconcile the migration ledger and release record. The same exact-version query found none of the four Phase 02–05 webhook versions (`20261211100000` through `20261211113000`). The live database also contains untracked/partially reconciled webhook objects, so schema presence is not proof that a versioned migration ran.
- Both existing webhook ledgers already have `raw_payload`, `retry_count`, `next_retry_at`, `dispatch_status`, dispatch token/lease/error/completion fields. Their observed `dispatch_status` default is `legacy`; `processing_result` was not present in the column inventory. The Phase 05 migration backfills raw-payload rows in `legacy` to `queued`/`retry`/`completed` as appropriate, adds missing columns, and changes the default to `queued`.
- Live has a unified five-argument `public.enqueue_subscription_webhook(mode,event_id,event_type,payload_hash,raw_payload)`, a tokenized `claim_subscription_webhook_dispatch(text)`, a five-argument `finish_subscription_webhook_dispatch(text,uuid,uuid,text,text)`, and a two-argument `requeue_subscription_webhook(text,text)`. Live also exposes older singular tokenless claim/finalize functions to `service_role`.
- The Phase 05 migration preserves the five-argument enqueue and finish entry points as compatibility adapters to the new mode-specific durable write/finalize logic. It disables the old tokenless singular claims/finalizers and the unaudited two-argument requeue, while retaining the active Cron role's ability to call the dispatcher. Existing rows and event identities are not deleted or rewritten.
- A fresh read-only Cron inventory finds exactly two active matching jobs: `studioflow-subscription-webhook-retry` (`* * * * *`) and `studioflow-subscription-webhook-retention` (`30 21 * * *`). A boolean-only command audit confirms neither targets `/functions/v1/studioflow-subscriptions`, invokes `process_subscription_webhook_events`, sends the worker-token header, reads Vault, or references `studioflow_subscription_webhook_worker`. The separate metadata-only Vault existence check returns false for that worker-secret name. Do not add a third job until an authorized operator reconciles the existing Cron definitions and approves the worker plan.
- The deployed `studioflow-subscriptions` Edge Function is active at version 44; exact source parity with the PR head is not established. The Edge secret listing did not include `SUBSCRIPTION_WEBHOOK_WORKER_TOKEN`, and a metadata-only Vault query found no `studioflow_subscription_webhook_worker` row. No secret values were retrieved or changed. These observations do not prove worker delivery.
- The unrecorded `20261211110000_razorpay_subscription_event_processing.sql` migration is the migration that creates the recurring-mapping schema and `register_razorpay_subscription_mapping` RPC. This read-only pass did not re-query individual table/function presence, so no stronger live-schema claim is made. Deployed source parity remains unverified.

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
