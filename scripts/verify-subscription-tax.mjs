import assert from 'node:assert/strict';
import { calculateGstInclusive } from '../src/lib/subscriptionTax.ts';

const intra = calculateGstInclusive(100000, 'intra_state');
assert.equal(intra.grossPaise, 100000);
assert.equal(intra.taxablePaise + intra.cgstPaise + intra.sgstPaise, 100000);
assert.equal(intra.igstPaise, 0);
assert.equal(intra.taxPaise, 15254);
assert.equal(intra.cgstPaise, 7627);
assert.equal(intra.sgstPaise, 7627);

const inter = calculateGstInclusive(799000, 'inter_state');
assert.equal(inter.taxablePaise + inter.igstPaise, 799000);
assert.equal(inter.cgstPaise, 0);
assert.equal(inter.sgstPaise, 0);
assert.equal(inter.igstPaise, inter.taxPaise);

assert.throws(() => calculateGstInclusive(0, 'intra_state'), /positive safe integer/);
assert.throws(() => calculateGstInclusive(-1, 'intra_state'), /positive safe integer/);
assert.throws(() => calculateGstInclusive(1.5, 'intra_state'), /positive safe integer/);
assert.throws(() => calculateGstInclusive(100, 'intra_state', -1), /rateBps/);
assert.throws(() => calculateGstInclusive(100, 'intra_state', 10001), /rateBps/);

const zeroRate = calculateGstInclusive(12345, 'inter_state', 0);
assert.equal(zeroRate.taxablePaise, 12345);
assert.equal(zeroRate.taxPaise, 0);
assert.equal(zeroRate.igstPaise, 0);

console.log('PASS: GST-inclusive integer-paise rounding, intra-state CGST/SGST, inter-state IGST and invalid input rejection.');
