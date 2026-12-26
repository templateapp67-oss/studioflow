import assert from 'node:assert/strict';
import test from 'node:test';
import {hasBookablePrice, summarizeBookingServices} from '../src/lib/bookingSelection';
import type {SalonService} from '../src/types';

const service = (price: number | null): SalonService => ({id: 'consult', name: 'Consultation', category: 'Care', description: '', price, durationMinutes: 30, icon: 'spa'});
test('booking totals require known finite prices, while an explicit zero remains valid', () => {
  assert.equal(hasBookablePrice(service(null)), false);
  assert.equal(hasBookablePrice(service(NaN)), false);
  assert.equal(hasBookablePrice(service(-1)), false);
  const priced = [service(null), service(0), service(200)].filter(hasBookablePrice);
  assert.equal(summarizeBookingServices(priced).subtotal, 200);
});
