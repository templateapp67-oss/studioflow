// Phase 03 D01 policy vectors only.
// These tests freeze the arithmetic and refund contract. They do NOT claim that
// Marketplace Partner commission/refunds are wired to production ledger events.
import assert from 'node:assert/strict';

const BPS = 1000n;
const BASIS = 10000n;

function roundHalfUp(numerator, denominator) {
  return (numerator + denominator / 2n) / denominator;
}

function marketplaceFeePaise(eligibleServiceValuePaise) {
  if (!Number.isSafeInteger(eligibleServiceValuePaise) || eligibleServiceValuePaise < 0) {
    throw new RangeError('eligibleServiceValuePaise must be a non-negative safe integer');
  }
  return Number(roundHalfUp(BigInt(eligibleServiceValuePaise) * BPS, BASIS));
}

function feeReversalPaise(originalEligiblePaise, eligibleRefundPaise) {
  if (!Number.isSafeInteger(eligibleRefundPaise) || eligibleRefundPaise < 0 ||
      eligibleRefundPaise > originalEligiblePaise) {
    throw new RangeError('eligible refund must be within the original eligible service value');
  }
  const before = marketplaceFeePaise(originalEligiblePaise);
  const remaining = originalEligiblePaise - eligibleRefundPaise;
  const after = marketplaceFeePaise(remaining);
  return { remainingEligiblePaise: remaining, feeAfterPaise: after, reversalPaise: before - after };
}

// ₹1,000 eligible completed service value -> ₹100 total Marketplace Partner fee.
assert.equal(marketplaceFeePaise(100000), 10000);

// ₹200 eligible service refund: remaining base ₹800, fee ₹80, reverse ₹20.
assert.deepEqual(feeReversalPaise(100000, 20000), {
  remainingEligiblePaise: 80000,
  feeAfterPaise: 8000,
  reversalPaise: 2000,
});

// Full ₹1,000 eligible refund: fee falls to zero and the full ₹100 is reversed.
assert.deepEqual(feeReversalPaise(100000, 100000), {
  remainingEligiblePaise: 0,
  feeAfterPaise: 0,
  reversalPaise: 10000,
});

// The fee's GST is carved out of its inclusive total, not added on top.
// 18% is an illustrative vector only; the CA-approved rate remains a gate.
const grossFeePaise = 10000;
const illustrativeRateBps = 1800n;
const taxablePaise = Number(roundHalfUp(
  BigInt(grossFeePaise) * BASIS,
  BASIS + illustrativeRateBps,
));
const totalTaxPaise = grossFeePaise - taxablePaise;
const cgstPaise = Math.floor(totalTaxPaise / 2);
const sgstPaise = totalTaxPaise - cgstPaise;
const igstPaise = totalTaxPaise;
assert.equal(taxablePaise, 8475);
assert.equal(cgstPaise + sgstPaise, 1525);
assert.equal(igstPaise, 1525);
assert.equal(taxablePaise + cgstPaise + sgstPaise, grossFeePaise);
assert.equal(taxablePaise + igstPaise, grossFeePaise);

// Event-ID de-duplication requirement: applying the same provider event twice
// must produce one contract entry. This in-memory vector is not a live webhook test.
const appliedEventIds = new Set();
const entries = [];
function applyOnce(eventId, entry) {
  if (appliedEventIds.has(eventId)) return false;
  appliedEventIds.add(eventId);
  entries.push(entry);
  return true;
}
assert.equal(applyOnce('evt_capture_example', { kind: 'commission', paise: 10000 }), true);
assert.equal(applyOnce('evt_capture_example', { kind: 'commission', paise: 10000 }), false);
assert.equal(applyOnce('evt_refund_example', { kind: 'credit', paise: 2000 }), true);
assert.equal(applyOnce('evt_refund_example', { kind: 'credit', paise: 2000 }), false);
assert.equal(entries.length, 2);

console.log('PASS Phase 03 D01 policy vectors: integer-paise 10% fee, partial/full refund reversals, GST-inclusive fee arithmetic, and in-memory event de-duplication. Runtime ledger acceptance remains separately gated.');
