# Phases 02–05 live reconciliation and release gates

**Project:** `zilwgiuiygqqardzutxi`
**Observation date:** 2026-12-11
**Branch:** `arena/90912979-studioflow`, PR #319

This document records a read-only production inventory plus an offline-verified migration plan. In the latest setup attempt, one high-entropy worker token was generated inside PostgreSQL and stored in Vault as `studioflow_subscription_webhook_worker`; only a boolean presence result was returned, and its value was never read back or logged. No live migration, Cron change, Edge secret update/deployment, provider charge, or financial-record mutation was performed.

## Latest release-source gap (2026-12-11)

A fresh read-only reconciliation still finds zero history rows for the four webhook migration versions. The Vault secret exists exactly once; do not retrieve its value. The worker-token verifier and Test Mode enqueue RPCs are absent, and no Edge/Vault parity verification has occurred. Jobs 10, 12, and 13 remain unchanged; jobs 12 and 13 are active on their intended schedules, but neither command contains the expected worker URL, action, header, or Vault secret reference. A read-only `cron.job_run_details` aggregate for the last 24 hours reports job 10: 96/96 scheduled SQL runs succeeded, job 12: 1038/1038, and job 13: 1/1. This confirms Cron SQL command execution only—not successful Edge HTTP delivery, worker authentication, or webhook processing. No worker HTTP verification or Test Mode event was run.

PR #319 is currently OPEN and UNMERGED, and GitHub reports it MERGEABLE at head `d205dc6380b2cae269c54685dd893c74da4c394c`; no review has been submitted and the reviewer request remains outstanding. The observed `origin/main` revision `fd12bfc421833ac91a8114cf3d9ceb8fbfdef507` lacks the four migration files and does not contain the `process_subscription_webhook_events` action. Therefore a deployment from `main` cannot supply this branch's webhook worker implementation. Resolve that source/release discrepancy through the protected review path before applying production changes; do not bypass the workflow or write migration-history rows manually. If the release remains authorized after that review, paste the Vault value directly in Supabase Dashboard under Edge secret name `SUBSCRIPTION_WEBHOOK_WORKER_TOKEN` and verify only status/authorization booleans.

**Cron semantics:** job 12 is the retry dispatcher; job 13 is the retention purge. They intentionally perform different tasks. Keep their current schedules and one-job-per-purpose invariant. Do not redirect the retention job to the webhook processing action unless a separately reviewed replacement still performs payload retention. Job 10 handles subscription notifications and is outside this webhook reconciliation.

A byte-for-byte ordered manual SQL bundle is at `docs/integrations/manual-rollout/subscription-webhook-migrations.bundle.sql` for authorized operator review if the protected runner cannot apply these versions. It does not write migration history. Do not execute it to bypass the protected release gate; if an approved out-of-band apply is authorized, use the official migration repair procedure only after verifying effects, and never insert history rows manually.

## Read-only production observations

- A fresh read-only exact-version query of `supabase_migrations.schema_migrations` confirms `20261210120300_harden_public_social_video_publication`, `20261210120400_staff_attendance`, `20261210120500_studioflow_slot_pass_ownership_history`, and `20261211000100_customer_booking_optional_receipt_email` are recorded as applied; the latest recorded version is `20261211000100_customer_booking_optional_receipt_email`. `release-pending-migrations.json` has been reconciled to exclude those four verified-applied versions. This is migration-history bookkeeping only and does not imply approval to apply other migrations. The same exact-version query found none of the four Phase 02–05 webhook versions (`20261211100000` through `20261211113000`), which remain listed as pending. The live database also contains untracked/partially reconciled webhook objects, so schema presence is not proof that a versioned migration ran.
- Both existing webhook ledgers already have `raw_payload`, `retry_count`, `next_retry_at`, `dispatch_status`, dispatch token/lease/error/completion fields. Their observed `dispatch_status` default is `legacy`; `processing_result` was not present in the column inventory. The Phase 05 migration backfills raw-payload rows in `legacy` to `queued`/`retry`/`completed` as appropriate, adds missing columns, and changes the default to `queued`.
- Live has a unified five-argument `public.enqueue_subscription_webhook(mode,event_id,event_type,payload_hash,raw_payload)`, a tokenized `claim_subscription_webhook_dispatch(text)`, a five-argument `finish_subscription_webhook_dispatch(text,uuid,uuid,text,text)`, and a two-argument `requeue_subscription_webhook(text,text)`. Live also exposes older singular tokenless claim/finalize functions to `service_role`.
- The Phase 05 migration preserves the five-argument enqueue and finish entry points as compatibility adapters to the new mode-specific durable write/finalize logic. It disables the old tokenless singular claims/finalizers and the unaudited two-argument requeue, while retaining the active Cron role's ability to call the dispatcher. Existing rows and event identities are not deleted or rewritten.
- A fresh read-only Cron inventory finds exactly two active matching jobs: `studioflow-subscription-webhook-retry` (`* * * * *`) and `studioflow-subscription-webhook-retention` (`30 21 * * *`). A boolean-only command audit confirms neither targets `/functions/v1/studioflow-subscriptions`, invokes `process_subscription_webhook_events`, sends the worker-token header, reads Vault, or references `studioflow_subscription_webhook_worker`. The Vault secret is now present exactly once, but the existing Cron commands do not reference it. The retry and retention jobs remain the only matching jobs; no duplicate was created or changed. Do not add a third job until an authorized operator reconciles the existing Cron definitions and approves the worker plan.
- The deployed `studioflow-subscriptions` Edge Function was last observed active at version 44; exact source parity with the PR head is not established. The last Edge-secret metadata listing did not include `SUBSCRIPTION_WEBHOOK_WORKER_TOKEN`; no Edge secret was changed. The Vault value was generated and stored server-side, never returned. A secure Supabase Dashboard paste of the Vault value into the Edge secret is still required before token parity can be verified. These observations do not prove worker delivery.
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

## Phase 07 secret-parity and activation procedure (partial; Edge sync pending)

1. The Vault token is already generated and stored under `studioflow_subscription_webhook_worker`; its value was not returned. Do not generate a second token unless an authorized operator explicitly chooses rotation.
2. A privileged operator must copy the Vault value directly into the Supabase Dashboard Edge secret `SUBSCRIPTION_WEBHOOK_WORKER_TOKEN`, without routing it through chat, repository files, SQL output, or logs.
3. Apply the reviewed migrations and deploy the reviewed Edge Function through the approved production release path. The current branch's protected Production workflow permits `apply_and_deploy` only from `main`; do not bypass it or use an alternate migration-history write. Keep the existing one-minute retry schedule and do not create a duplicate job.
4. After migration and Edge deployment, call `studioflow_commercial.verify_subscription_webhook_worker_token()` and retain only its returned `net` request ID. Check only `net._http_response.status_code` and the boolean `body->>'authorized'`; require HTTP 200 and `true`. This probe sends the Vault value only as an authentication header and does not claim or process a receipt.
5. Only after token parity succeeds, inspect the existing retry Cron delivery and run a non-financial Test Mode fixture. Do not use a Live charge. If token parity fails, fix the Edge secret in the Dashboard before enabling worker processing.

No production secret value or response header is stored in this repository. The four webhook migrations remain pending until the approved migration runner applies them; production activation and Test Mode verification are not yet complete.
