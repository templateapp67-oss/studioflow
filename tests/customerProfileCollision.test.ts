import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { customerHomePath, customerBookingReturnPath, requestedBookingId, resolveOwnedBooking } from '../src/lib/bookingDeepLink';

const migration = readFileSync('supabase/migrations/20261216120000_customer_profile_collision_recovery.sql', 'utf8');
test('profile read avoids contact upsert for existing users and quarantines only known collisions', () => {
  assert.match(migration, /if not exists \(select 1 from public\.studioflow_android_profiles where customer_id = uid\) then/);
  assert.match(migration, /exception when unique_violation then[\s\S]*if sqlerrm not like[\s\S]*raise;/);
  assert.match(migration, /values \(uid, v_name, '', dob, v_shared_photo\)/);
  assert.match(migration, /phone_identity_status = 'ambiguous'/);
  assert.match(migration, /\^0091\[6-9\]/);
});
test('booking link is only a navigation hint for already-owned bookings', () => {
  const id = 'be2ceff9-25bd-445f-bbfe-6477202d38b3';
  assert.equal(requestedBookingId(`?tab=bookings&booking=${id}`), id);
  assert.equal(requestedBookingId(`?tab=bookings&booking=${id}&booking=${id}`), '');
  assert.equal(requestedBookingId(`?tab=bookings&booking=${id}&demo=1`), '');
  assert.equal(resolveOwnedBooking([], id, true), undefined);
  assert.equal(resolveOwnedBooking([{id}], id, false), undefined);
  assert.equal(resolveOwnedBooking([{id}], id, true)?.id, id);
});
test('recovery and auth redirect preserve valid booking hints without giving access', () => {
  const app = readFileSync('src/components/CustomerApp.tsx', 'utf8');
  const signin = readFileSync('src/components/customer/EmailSignIn.tsx', 'utf8');
  const hook = readFileSync('src/components/customer/useCustomerProfile.ts', 'utf8');
  assert.match(app, /phone_identity_status==='ambiguous'/);
  assert.match(app, /Switch account/);
  assert.match(app, /Booking reference/);
  assert.match(signin, /redirectPathOverride=\{customerBookingReturnPath\(location\.search\)/);
  assert.match(signin, /emailRedirectTo: location\.origin \+ customerBookingReturnPath/);
  assert.match(app, /href=\{customerHomePath\(location\.search\)\}>Go to Home/);
  assert.match(hook, /\[reload,revision,session\?\.access_token\]/);
});

test('home and authentication return paths retain only safe navigation context', () => {
  const id = 'be2ceff9-25bd-445f-bbfe-6477202d38b3';
  assert.equal(customerHomePath(''), '/');
  assert.equal(customerHomePath('?site=glow-studio&tab=bookings'), '/?site=glow-studio');
  assert.equal(customerHomePath('?site=https%3A%2F%2Fevil.example'), '/');
  assert.equal(customerHomePath('?site=first&site=second'), '/');
  assert.equal(customerBookingReturnPath(`?tab=bookings&booking=${id}&site=glow-studio&code=secret`), `/customer-app?tab=bookings&booking=${id}&site=glow-studio`);
  assert.equal(customerBookingReturnPath(`?tab=bookings&booking=${id}&booking=${id}`), '');
  assert.equal(customerBookingReturnPath('?tab=bookings&booking=invalid'), '');
});
