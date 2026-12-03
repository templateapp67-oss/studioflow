# NEXORA Subscription Phase 02 — Staging verification record

## Environment
- Isolated Supabase Free staging project: `nuwhwhlbhirzcrwzquzg`
- Project URL: `https://nuwhwhlbhirzcrwzquzg.supabase.co`
- Production project `zilwgiuiygqqardzutxi` was not altered.
- No staging branch/compute upgrade was created.
- No production customer, workspace, booking or payment rows were copied.

## Schema replay and reconciliation
All timestamped repository migrations in the Phase 02 branch were replayed in chronological order into the isolated staging database. The two Phase 02 commercial migrations and the shared-schema manual reconciliation migration were then applied. The staging replay exposed historical objects that were manually added in production but not present in the timestamped repository sequence. The reconciliation migration records the associated schema/function definitions without copying their data.

The staged reconciliation covers:
- Paid/trial plan versions, pricing/policy versions, billing profiles, subscription orders and their server-only operations.
- Webhook delivery claims, payment attempts, refund ledger, lifecycle/cancellation events, notifications, invoice counters, invoices and credit notes.
- Customer preference and reward-claim objects, private template backup, growth partner status columns, shared service catalogue columns/functions and manual workspace helper functions.

The migration file list was checked against staging migration names; the three new timestamped migrations are in the release-pending ledger. Matching row counts alone are not treated as schema proof.

## Database-level staging assertions
The staging database was queried for:
- The 10 paid/trial plan versions.
- RLS on billing profiles, subscription orders, invoice and credit-note tables.
- No direct anonymous/authenticated SELECT grants on order/invoice/credit-note ledgers.
- Authenticated-only owner billing/trial RPC grants and service-role-only webhook/refund RPC grants.
- Private `subscription-invoices` bucket.
- Append-only invoice and credit-note triggers.
- Expiry-notification cron schedule.
- Reconciled manual functions/tables.

A transaction-scoped synthetic webhook-ledger test exercised first claim, duplicate-in-progress response, stale-claim reclaim, conflicting payload rejection, processed-event replay short-circuit and unique invoice number reservations. The synthetic event and counters were rolled back after the test.

## Test coverage in CI
The full verification runner includes dedicated subscription tests for:
- Active Supabase session and owner authorization boundary.
- Razorpay order receipt recovery and idempotent retry.
- GST inclusive calculations in integer paise.
- PDF structure/xref and invoice/credit note generation helper.
- Lifecycle schema, durable webhooks, cancellation, notifications and immutable documents.
- Manual production schema reconciliation.

## Remaining live-only acceptance
The following checks require external credentials or identity facts not exposed to the connected project API in this run:
- A signed-in real salon-owner browser session exercising the Owner Billing UI against its production Auth identity.
- Test-mode Razorpay create/capture/API lookup and signed webhook delivery against staging.
- Refund processed webhook and provider reconciliation against staging.
- Verification that the production Edge Function has both the staging URL and dedicated server-only staging service-role key. The repository code fails closed without them; this run did not read or expose secret values.
- Supplier legal name/GSTIN/address and tax-classification approval before production invoice issuance. Invoice code is gated on explicit server-side verification flags; it does not invent supplier details or issue speculative tax invoices.

Production checkout remains disabled. No production Edge Function deploy, schema apply, payment, refund, invoice issue or Vercel production deploy was performed.


## Production migration order reconciliation

The eight Phase 02 migration sources were retimestamped after the recorded production booking migrations ending at `20261203092000`. The active production-pending filenames and original staging filenames are mapped in `docs/integrations/release-pending-migrations.json`; original SQL is preserved byte-for-byte in `supabase/reconciled-migrations/`. Existing staging application evidence refers to the original timestamps. Do not replay the renamed migrations on that staging database or mark new versions applied solely on the basis of this rename. An authorized staging administrator must compare actual ledger entries and SQL identities and reconcile the history before any hosted staging apply. Fresh staging databases must exercise the complete new ordered chain. No live database history was changed by this repository reconciliation.
