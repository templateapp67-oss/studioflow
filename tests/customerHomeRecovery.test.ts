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
