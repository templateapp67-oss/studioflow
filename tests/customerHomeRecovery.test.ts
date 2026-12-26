import {test} from 'node:test';
import assert from 'node:assert/strict';
import {customerHomePath, customerBookingReturnPath, resolveOwnedBooking} from '../src/lib/bookingDeepLink';

test('home navigation rejects unsafe or ambiguous site values', () => {
  assert.equal(customerHomePath(''), '/');
  assert.equal(customerHomePath('?site=glow-studio'), '/?site=glow-studio');
  assert.equal(customerHomePath('?site=https%3A%2F%2Fevil.test'), '/');
  assert.equal(customerHomePath('?site=a&site=b'), '/');
});
test('auth redirects preserve validated navigation, not credentials or booking access', () => {
  const id = 'be2ceff9-25bd-445f-bbfe-6477202d38b3';
  assert.equal(customerBookingReturnPath(`?tab=bookings&booking=${id}&site=glow&code=secret`), `/customer-app?tab=bookings&booking=${id}&site=glow`);
  assert.equal(customerBookingReturnPath(`?tab=bookings&booking=${id}&booking=${id}`), '');
  assert.equal(customerBookingReturnPath(`?tab=bookings&booking=${id}&demo=1`), '');
  assert.equal(resolveOwnedBooking([], id, true), undefined);
  assert.equal(resolveOwnedBooking([{id}], id, false), undefined);
  assert.equal(resolveOwnedBooking([{id}], id, true)?.id, id);
});

test('password reset preserves customer booking context without accepting arbitrary redirects', async () => {
  const {customerBookingRecoveryPath} = await import('../src/lib/bookingDeepLink');
  const {resolveSelectedRole} = await import('../src/lib/authRole');
  const id = 'be2ceff9-25bd-445f-bbfe-6477202d38b3';
  const callback = customerBookingRecoveryPath(`/customer-app?tab=bookings&booking=${id}&site=glow`);
  assert.equal(callback, `/customer-app?tab=bookings&booking=${id}&site=glow&role=customer&recovery=1`);
  const url = new URL(callback, 'https://nexora.invalid');
  assert.equal(resolveSelectedRole({search:url.search}), 'customer');
  assert.equal(customerBookingReturnPath(url.search), `/customer-app?tab=bookings&booking=${id}&site=glow`);
  assert.equal(customerBookingRecoveryPath(`//evil.test/customer-app?tab=bookings&booking=${id}`), '');
  assert.equal(customerBookingRecoveryPath(`/customer-app?tab=bookings&booking=${id}&booking=${id}`), '');
});

test('customer recovery route keeps the validated booking through password completion', async () => {
  const {readFileSync} = await import('node:fs');
  const route = readFileSync('src/components/CustomerAppRoute.tsx', 'utf8');
  const auth = readFileSync('src/components/AuthPage.tsx', 'utf8');
  assert.match(route, /useAuthSession\(onRecovery\)/);
  assert.match(route, /<AuthPage recovery customerMode[\s\S]*redirectPathOverride=\{customerBookingReturnPath\(location\.search\)/);
  assert.match(auth, /customer && customerBookingRecoveryPath\(redirectPath\)/);
  assert.match(auth, /location\.assign\(`\$\{redirectPath\}\$\{redirectPath\.includes\('\?'\) \? '&' : '\?'\}passwordUpdated=1`\)/);
});
