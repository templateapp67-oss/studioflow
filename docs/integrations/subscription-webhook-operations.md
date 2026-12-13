# NEXORA subscription webhook operations

The subscription ingress uses the existing `studioflow-subscriptions` Edge Function. The current URL is `https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-subscriptions`. Verify the exact configured URL and mode in Razorpay before any change. The marketplace webhook uses its own endpoint and secret.

## Release verification

- Confirm the exact migration version in the managed production migration history. Use the repository's protected Supabase release workflow for migration and Edge Function deployment. Capture a schema-only backup of the affected objects and the current Edge Function bundle before applying the migration.
- Provision `SUBSCRIPTION_WEBHOOK_WORKER_TOKEN` in Edge Function Secrets and the same random value as `studioflow_subscription_webhook_worker` in Vault. Use at least 32 characters from a cryptographically secure generator. Keep the value out of migration history, logs, and the repository. The scheduled dispatch returns without posting until the Vault entry exists.
- Use the active gateway mode and its matching API keys and webhook secret. To rotate the subscription webhook secret, retain the previous signing key temporarily in `SUBSCRIPTION_RAZORPAY_WEBHOOK_PREVIOUS_SECRET` for Razorpay redelivery. Remove the previous secret once its replay window closes.
- Checkout currently creates Razorpay Orders. Validate `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed`, and `refund.failed` against the merchant account. A Razorpay recurring contract requires a verified workspace and plan mapping before any of its events can affect a paid entitlement. Until then, the worker holds unmapped recurring events in the review state.
- Use a controlled, matching Razorpay Test Mode webhook and a QA account before reactivating Live. Capture the first acceptance, duplicate acknowledgement, worker completion, and financial evidence. Test Mode payment attempts remain isolated from live entitlements, invoices, and email. Verify live document and mail delivery separately using an authorized QA transaction or a suitable existing payment.
- Compare Razorpay delivery logs and authoritative payment, order, and refund records starting 9 December 2026 IST. Link the provider references to existing commercial records before a replay. Payments with partial or full refunds before the first verified local capture require review before applying an entitlement. Use the existing financial RPCs for any approved recovery.

## Monitoring and recovery

- Compare Razorpay delivery results with the Edge Function's `Razorpay webhook durably acknowledged` and rejection logs. The fields include duration, status and mode. Look for non-2xx responses, repeated signature rejections, and requests approaching Razorpay's five-second timeout.
- A Cron HTTP response alone does not confirm processing. Check the existing subscription dispatcher job, the worker result, and the service-role-only `subscription_webhook_queue_health` RPC. Its metrics cover pending backlog, oldest pending age, expired leases, dead-letter count and last completion. A missing worker completion log across scheduled ticks requires investigation even when Cron itself reports success.
- Set `SUBSCRIPTION_WEBHOOK_ALERT_EMAIL` to an approved internal operations mailbox to use the existing transactional email outbox. These alerts contain aggregate counts only and are deduplicated once per gateway mode per UTC day. Confirm the existing email retry worker is authorized and functioning before treating the alerts as operational.
- Investigate dead letters using restricted database access. After resolving the cause, an authenticated app administrator can request audited requeue through the Edge Function action `requeue_subscription_webhook`. Supply the matching mode, provider event ID and a supported reason code. Check the resulting completion and the capture, invoice or email record before closing the incident.
- Payload purging requires an approved cutoff. `studioflow_commercial.purge_processed_subscription_webhook_payloads` is database-operator-only and removes up to 1,000 raw bodies per call. It preserves replay identifiers and hashes. Pending and dead-letter bodies remain available for recovery.

## Rollback

1. Disable only the subscription webhook in Razorpay and pause only the subscription webhook dispatcher job. Wait for active leases to finish or expire and record the queue counts.
2. Re-deploy the previous verified `studioflow-subscriptions` bundle, including its shared dependencies and original gateway JWT setting. Verify the deployed version and run the owner checkout auth smoke test.
3. Keep the additive migration and both webhook ledgers. Preserve raw bodies and all financial history from the rollout. To recover queued events, restore the reviewed queue worker, verify its credentials, and drain in the matching mode before enabling delivery again.
