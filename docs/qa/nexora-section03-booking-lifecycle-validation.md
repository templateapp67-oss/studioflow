# Section 03 — Central Booking & Appointment Lifecycle

**Repository:** templateapp67-oss/studioflow  
**Pull request:** https://github.com/templateapp67-oss/studioflow/pull/397  
**Scope:** persisted service lifecycle and authorized booking actions. This PR is stacked after Section 02; it does not replace or merge PR #394.

## Implemented contract

### Persisted states

The canonical booking row supports:

- `pending` — request/hold not yet verified as confirmed.
- `confirmed` — accepted/captured booking; payment confirmation remains controlled by the existing provider settlement path.
- `in_progress` — salon service has started and the appointment continues to occupy its slot.
- `completed` — service is finished.
- `cancelled` — appointment is cancelled under the existing cancellation policy.

The new state does not replace payment state. The existing provider settlement and refund flows remain authoritative.

### Permissions

- Salon owner: can perform allowed lifecycle transitions for bookings in their workspace.
- Assigned service provider: can start/complete only their own assigned booking with the existing `complete_own_bookings` permission.
- Receptionist / Manager: can start/complete bookings in the branch they are authorized to check into through `manage_checkins`.
- Customer: cannot mark service started/completed and cannot cancel after the service has started.
- Anonymous or unrelated tenant users: denied by the existing authenticated server RPC and tenant checks.
- Once a booking is `in_progress`, only the `completed` transition is allowed; owners cannot reset it to `confirmed` or cancel it. Repeated start requests remain idempotent and do not duplicate the audit event.

### Time and slot integrity

- Start is rejected before the scheduled start time.
- Completion is rejected before the scheduled end time.
- The booking row is locked while the transition is validated.
- In-progress bookings remain active conflicts in canonical slot readers and booking-write conflict guards.
- Start records an immutable lifecycle event and a server-generated timestamp.
- The customer UI exposes an In Progress filter and does not present standard cancel/reschedule controls after the service starts.
- The embedded customer booking list in the salon website also renders the status as “In Progress” and retains its existing no-cancel/no-reschedule behavior for non-pending/non-confirmed bookings.

### Booking references

The public booking flow uses the saved canonical server/database reference. It no longer invents a separate random display reference that may differ from the persisted booking.

## Verification inventory

The repository test chain includes:

```sh
node scripts/verify-booking-lifecycle-contract.mjs
node scripts/verify-postgres-booking-concurrency.mjs
npm test
```

The PostgreSQL concurrency runner is designed for a disposable local PostgreSQL instance and requires both `STUDIOFLOW_TEST_POSTGRES_URL` (loopback only) and `STUDIOFLOW_DISPOSABLE_POSTGRES=yes`. It must never point to production.

The disposable PostgreSQL lifecycle cases cover:
- service provider assigned to another stylist is denied;
- assigned provider can start and complete their own service;
- receptionist can start and complete an appointment in the authorized branch;
- customer cancellation after start is rejected;
- one lifecycle event is recorded for service start;
- owner cannot reset an in-progress booking or cancel it, and repeated start does not duplicate the lifecycle event;
- a booking in progress continues to block an overlapping booking.

## Migration and release safety

Migration `20261228103000_studioflow_booking_progress_lifecycle.sql` is recorded as `pending_owner_review` in `docs/integrations/release-pending-migrations.json`. It has not been applied to staging or production. Production application requires the protected release process and separate explicit approval.

No production deployment, live payment, external notification, DNS/hosting update or Telephony/Cloudonix/Plivo change is part of this PR.

## CI validation base

For this stacked PR, the temporary base branch `validation/section03-ci-base-20261228` is derived from the exact Section 02 PR #394 head. It adds only narrowly scoped pull-request workflow filters for this Section 03 validation branch. It does not modify PR #394, main, production workflows or deployment targets. The Vercel preview workflow remains unchanged. The temporary Cloudflare preview contract test accepts exactly `main` plus the named validation base; it does not allow wildcard preview targets.

## CI evidence rule

Only results attached to the current PR head SHA count. Missing or skipped workflows are not passes. This PR remains Draft and must not be merged without explicit approval.
