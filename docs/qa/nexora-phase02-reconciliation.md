# Phase 02 reconciliation

The malformed pending migration ledger came from a hand-resolved merge on #298. The applied status and Git blob of `20261209000100_studioflow_booking_reference_reconciliation.sql` match main. Its booking reference guard remains in the executable chain.

The forward migration `20261210120500_studioflow_slot_pass_ownership_history.sql` captures owner and customer IDs on the existing revisioned pass rows. It backfills older rows from the current booking associations. At issuance the snapshot records the current IDs, and subsequent reassignment leaves prior pass revisions intact. Browser clients continue to use the existing authenticated booking-pass RPCs. Raw history stays private.

The existing revisioned pass format, booking deletion behavior and receipt/outbox contracts carry forward from Phase 08. A six-digit rollout, a separate issuer and changes to deletion behavior would require a separate product and compatibility review.

The migration remains pending owner approval for production apply. The disposable test checks new issuance, backfill, migration replay, customer reassignment, reschedule, cancellation and browser table/function permissions.
