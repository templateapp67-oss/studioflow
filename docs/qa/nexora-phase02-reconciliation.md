# Phase 02 reconciliation

The archived Phase 02 source remains under `supabase/reconciled-migrations` for audit. Its historical receipt-primary-key replacement is deliberately not replayed because it conflicts with the current Phase 05 transactional outbox.

The active additive migration `20261209000100_studioflow_booking_reference_reconciliation.sql` provides:
- A non-null, unique, immutable customer-facing booking reference while retaining UUID as the internal booking key.
- A retained slot-pass history table with one active pass per booking and one active holder per code.
- Six-digit pass generation behind a private locked issuer, with a public wrapper executable only by `service_role`.
- Automatic issuance only for confirmed, non-demo bookings; pending, cancelled, completed and demo bookings cannot retain an active pass.
- Slot-revision invalidation on reschedule and pass invalidation on cancellation/status exit.
- Owner/customer SELECT access through RLS, with no browser INSERT/UPDATE/DELETE access.
- Historical owner/customer snapshots without cascading deletion; booking deletion is restricted while pass history exists.
- A compatibility projection in `studioflow_bookings.slot_pass_code` and the authenticated customer pass read RPC.

The Phase 05 receipt primary key and notification triggers are unchanged. The separate Phase 02 cancellation/reschedule/reminder event queue from the archived draft remains deferred.

The Phase 07 migration is recorded in restored history based on observed Local/Remote migration-ledger evidence only; that is not independent proof of runtime schema or pass issuance. The active Phase 02 reconciliation migration remains pending owner review. No production migration apply or deployment is performed by this PR.
