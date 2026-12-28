import assert from 'node:assert/strict';
import test from 'node:test';
import { lowestKnownPrice } from '../src/lib/customerServicePrice';

const rows = (prices: Array<number | null>) => prices.map(price => ({price}));
test('customer starting prices do not advertise an unknown price as free', () => {
  assert.equal(lowestKnownPrice(rows([null])), null);
  assert.equal(lowestKnownPrice(rows([null, 400, 200])), 200);
  assert.equal(lowestKnownPrice(rows([null, 0, 200])), 0);
  assert.equal(lowestKnownPrice(rows([Infinity, NaN, 200])), 200);
});
