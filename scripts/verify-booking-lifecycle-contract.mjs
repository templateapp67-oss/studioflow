import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const migration = read('supabase/migrations/20261228103000_studioflow_booking_progress_lifecycle.sql');
const action = read('src/components/BookingLifecycleActions.tsx');
const owner = read('src/components/SaaSDashboard.tsx');
const staff = read('src/components/staff/StaffWorkspacePage.tsx');
const customer = read('src/components/customer/Appointments.tsx');
const customerBookings = read('src/components/CustomerBookings.tsx');
const modal = read('src/components/BookingModal.tsx');
const types = read('src/types.ts');

assert.match(migration, /status in \('pending','confirmed','in_progress','completed','cancelled'\)/,
  'database status constraint includes in_progress');
assert.match(migration, /kind in \('confirmed','in_progress','rescheduled','cancelled','completed'\)/,
  'lifecycle audit accepts the in_progress event');
assert.match(migration, /new\.status not in \(''pending'',''confirmed''\)'[\s\S]*?'new\.status not in \(''pending'',''confirmed'',''in_progress''\)'/,
  'write-time conflict guard replacement includes in-progress bookings');
assert.match(migration, /booking_slots_updated[\s\S]*?conflict_guard_updated/,
  'migration fails closed unless both canonical slot calculation and booking-write guards were patched');
assert.match(migration, /studioflow_private\.canonical_owner_conflict[\s\S]*?b\.status in \('pending','confirmed','in_progress'\)/,
  'cross-ledger availability treats in-progress bookings as active');
assert.match(migration, /studioflow_current_staff_can\(b\.owner_id,'complete_own_bookings'\)/,
  'assigned staff require the existing completion permission');
assert.match(migration, /b\.stylist_id=public\.studioflow_current_staff_id\(b\.owner_id\)/,
  'staff can only transition their own assigned specialist bookings');
assert.match(migration, /b\.starts_at>now\(\)/,
  'service cannot start before scheduled time');
assert.match(migration, /b\.ends_at>now\(\)/,
  'service cannot be completed before scheduled end');
assert.match(migration, /Service has started\. Contact the salon/,
  'in-progress booking cannot be cancelled through the standard booking status RPC');
assert.match(migration, /b\.status='in_progress' and p_status<>'completed'/,
  'in-progress bookings cannot be reset to confirmed or any other non-terminal state');
assert.match(migration, /record_booking_in_progress/,
  'start transition is recorded in lifecycle audit');

assert.match(action, /supabase\.rpc\('studioflow_update_booking'/,
  'shared UI action uses the server status RPC');
assert.match(action, /'in_progress'/, 'shared action exposes service start');
assert.match(owner, /BookingLifecycleActions bookingId=\{apt\.id\}/,
  'owner appointment cards expose persisted lifecycle actions');
assert.match(staff, /BookingLifecycleActions bookingId=\{booking\.id\}/,
  'staff booking table exposes lifecycle actions');
assert.match(staff, /can\(role, 'manage_checkins'\) \|\| \(can\(role, 'complete_own_bookings'\) && booking\.stylistId === context\.staffId\)/,
  'front desk can manage check-ins while service providers remain assignment-scoped');
assert.match(migration, /studioflow_current_staff_can\(b\.owner_id,'manage_checkins'\)/,
  'branch-authorized receptionists may start/complete bookings across the salon team');
assert.match(customer, /b\.status==='in_progress'/,
  'customer booking list recognises in-progress appointments');
assert.match(customer, /filter==='In Progress'/,
  'customer can filter in-progress appointments');
assert.match(customerBookings, /status === 'in_progress' \? 'In Progress'/,
  'embedded customer booking list shows a human-readable in-progress status');
assert.match(types, /status: 'confirmed' \| 'in_progress' \| 'completed'/,
  'shared appointment types include the persisted in-progress state');

assert.doesNotMatch(modal, /const refNum\s*=|refCode:\s*refNum/,
  'booking UI must not invent an independent reference');
assert.match(modal, /saved\.bookingReference \|\| reservedBooking\.current\?\.bookingReference \|\| saved\.id/,
  'booking toast uses the canonical database reference');
assert.match(modal, /setBookingRef\(saved\.bookingReference \|\| saved\.id\)/,
  'confirmation screen uses canonical reference with a safe fallback');

console.log('PASS: Section 03 booking lifecycle contract — database state, active slot locking, owner/staff authorization, customer visibility and canonical booking references.');
