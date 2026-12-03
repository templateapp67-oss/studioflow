// Phase 03 D01 policy vectors only.
// These tests freeze the arithmetic and refund contract. They do NOT claim that
// Marketplace Partner commission/refunds are wired to production ledger events.
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const commissionBundle = await build({
  entryPoints: ['src/lib/nexoraMarketplaceCommission.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const commissionUrl = `data:text/javascript;base64,${Buffer.from(commissionBundle.outputFiles[0].text).toString('base64')}`;
const commission = await import(commissionUrl);
assert.equal(commission.MARKETPLACE_PARTNER_COMMISSION_BPS, 1000);

// Half-up rounding is deterministic in integer paise, including half-paise boundaries.
assert.equal(commission.calculateMarketplacePartnerFeePaise(5), 1);
assert.equal(commission.calculateMarketplacePartnerFeePaise(15), 2);

// ₹1,000 eligible completed service value -> ₹100 total Marketplace Partner fee.
assert.equal(commission.calculateMarketplacePartnerFeePaise(100000), 10000);

// ₹200 eligible service refund: remaining base ₹800, fee ₹80, reverse ₹20.
assert.deepEqual(commission.calculateMarketplacePartnerRefundAdjustmentPaise(100000, 20000), {
  originalFeePaise: 10000,
  remainingEligibleServiceValuePaise: 80000,
  revisedFeePaise: 8000,
  reversalPaise: 2000,
});

// Full ₹1,000 eligible refund: fee falls to zero and the full ₹100 is reversed.
assert.deepEqual(commission.calculateMarketplacePartnerRefundAdjustmentPaise(100000, 100000), {
  originalFeePaise: 10000,
  remainingEligibleServiceValuePaise: 0,
  revisedFeePaise: 0,
  reversalPaise: 10000,
});

// Negative, fractional, unsafe and over-refund inputs must fail closed.
assert.throws(() => commission.calculateMarketplacePartnerFeePaise(-1), RangeError);
assert.throws(() => commission.calculateMarketplacePartnerFeePaise(1.5), RangeError);
assert.throws(() => commission.calculateMarketplacePartnerFeePaise(Number.MAX_SAFE_INTEGER + 1), RangeError);
assert.throws(() => commission.calculateMarketplacePartnerRefundAdjustmentPaise(100, 101), RangeError);

// Exercise the actual shared tax helper used by the deployed subscription Edge
// Function. 18% is an illustrative vector only; the CA-approved rate is a gate.
const taxBundle = await build({
  entryPoints: ['supabase/functions/_shared/subscriptionTax.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const taxUrl = `data:text/javascript;base64,${Buffer.from(taxBundle.outputFiles[0].text).toString('base64')}`;
const taxModule = await import(taxUrl);
const intra = taxModule.calculateSubscriptionGst(10000, 'intra_state', 1800);
assert.deepEqual(intra, {
  grossPaise: 10000,
  taxablePaise: 8475,
  taxPaise: 1525,
  cgstPaise: 762,
  sgstPaise: 763,
  igstPaise: 0,
  rateBps: 1800,
  supplyKind: 'intra_state',
});
const inter = taxModule.calculateSubscriptionGst(10000, 'inter_state', 1800);
assert.deepEqual(inter, {
  grossPaise: 10000,
  taxablePaise: 8475,
  taxPaise: 1525,
  cgstPaise: 0,
  sgstPaise: 0,
  igstPaise: 1525,
  rateBps: 1800,
  supplyKind: 'inter_state',
});
assert.equal(intra.taxablePaise + intra.cgstPaise + intra.sgstPaise, 10000);
assert.equal(inter.taxablePaise + inter.igstPaise, 10000);
assert.equal(taxModule.formatPaise(intra.grossPaise), '100.00');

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
