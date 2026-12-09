# Phase 01 owner/staff lifecycle and live catalog audit

Read-only production catalog inspection, project zilwgiuiygqqardzutxi. No customer records, secrets, notifications or mutations.

## Live evidence
- studioflow_bookings, studioflow_booking_receipts, studioflow_payment_orders and studioflow_refund_events have RLS enabled. Anonymous SELECT denied for all four. Authenticated SELECT granted only on bookings; authenticated table UPDATE denied on all four; no authenticated booking INSERT/UPDATE column grants found.
- Booking SELECT policies: owner/customer identity, active branch membership and assigned staff scope. Booking UPDATE policy has both USING and WITH CHECK; current browser grants deny direct updates. Verified MFA booking policy is RESTRICTIVE. Payment order MFA policy is PERMISSIVE but browser SELECT/UPDATE grants absent; keep grants denied and review future grant changes.
- Public studioflow_android_reschedule(uuid,date,text,text) is invoker, authenticated only; private implementation locks customer-owned confirmed row, enforces cancellation window and checks availability/unchanged duration.
- Public studioflow_update_booking(uuid,text) delegates to private locked function. Owner can cancel/complete subject to state checks; customer cancellation only; active staff completion requires own assigned stylist and branch plus complete_own_bookings permission. Pending confirmation denied; past confirmed completion only; cancellation queues captured refund.
- studioflow_claim_booking_receipts and studioflow_settle_payment_capture denied to anon/authenticated. Slot-pass table/issuer absent from production because migration not applied. Current confirmed booking aggregate: 4, zero without customer identity.
- StaffWorkspacePage reads booking rows and invokes collectBookingBalance for cash with role/own-booking UI guard; CustomerBookings calls studioflow_update_booking for cancellation. SaaSDashboard updateAppointmentStatus only changes local state; do not treat it as authoritative owner mutation without tracing route/callers.
- Production booking triggers inspected: conflict/branch/identity guards, complete_web_checkout, coupon and reward lifecycle, push notifications and payment column sync.

## Finding fixed in pending migrations
Actual customer reschedule uses a temporary cancelled status with transaction-local studioflow.android_temporary_move=yes before restoring confirmed and new times. New slot-pass and lifecycle triggers must ignore this temporary transition; otherwise a false cancellation and duplicate confirmation are possible. Added guard and regression for temporary move, with real final reschedule event. Fresh CI required.

## Remaining acceptance blockers
- Full owner/staff settlement RPC and UI caller tracing, staff branch read policy overlap, MFA behavior inside security-definer RPCs, independent role impersonation tests on disposable database.
- Legacy web checkout receipt trigger must be reconciled with new composite outbox key and #284 receipt coverage migration before release.
- Pending slot-pass schema requires owner-managed bookings without customer identity to be handled explicitly; current live aggregate does not prove future owner POS compatibility.
- No production DDL or provider tests. Catalog inspection is not runtime cross-tenant testing. Phase 01 remains PARTIAL until these gates close.
