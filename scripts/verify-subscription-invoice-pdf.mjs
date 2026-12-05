import assert from 'node:assert/strict';
import { buildSubscriptionPdf } from '../supabase/functions/_shared/subscriptionPdf.ts';
import { calculateSubscriptionGst, formatPaise } from '../supabase/functions/_shared/subscriptionTax.ts';

const pdf = buildSubscriptionPdf([
  'NEXORA SUBSCRIPTION TAX INVOICE',
  'Invoice number: NEXORA/2026-27/000001',
  'Gross amount: INR 7990.00',
  'CGST: INR 609.66',
  'SGST: INR 609.66',
]);
const text = new TextDecoder().decode(pdf);
assert.ok(text.startsWith('%PDF-1.4'));
assert.ok(text.endsWith('%%EOF\n'));
assert.match(text, /\/Type \/Catalog/);
assert.match(text, /xref\n0 6\n/);
const xref = Number(text.match(/startxref\n(\d+)/)?.[1]);
assert.ok(Number.isInteger(xref) && text.slice(xref).startsWith('xref\n'));
assert.ok(text.includes('(NEXORA SUBSCRIPTION TAX INVOICE) Tj'));

const intra = calculateSubscriptionGst(799000, 'intra_state', 1800);
assert.equal(intra.grossPaise, intra.taxablePaise + intra.cgstPaise + intra.sgstPaise);
assert.equal(intra.igstPaise, 0);
const inter = calculateSubscriptionGst(1499000, 'inter_state', 1800);
assert.equal(inter.grossPaise, inter.taxablePaise + inter.igstPaise);
assert.equal(inter.cgstPaise, 0);
assert.equal(inter.sgstPaise, 0);
assert.equal(formatPaise(799000), '7990.00');

assert.throws(() => calculateSubscriptionGst(0, 'inter_state', 1800), /positive safe integer/);
assert.throws(() => calculateSubscriptionGst(100, 'inter_state', 0), /rateBps/);
console.log('PASS: valid PDF structure, byte-accurate xref, GST-inclusive intra/inter-state rounding and amount formatting.');
