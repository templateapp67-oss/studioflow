import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildBookingInvoicePdf } from '../supabase/functions/_shared/bookingInvoicePdf.ts';
import { buildBookingInvoiceLineItems } from '../supabase/functions/_shared/bookingInvoiceLineItems.ts';
import {
  calculateBookingInvoiceGst,
  formatBookingPaise,
  rupeesToPaise,
} from '../supabase/functions/_shared/bookingInvoiceTax.ts';

const intra = calculateBookingInvoiceGst(100000, 'intra_state', 1800);
assert.equal(intra.grossPaise, intra.taxablePaise + intra.cgstPaise + intra.sgstPaise);
assert.equal(intra.igstPaise, 0);
assert.equal(intra.taxablePaise, 84746);
assert.equal(intra.cgstPaise, 7627);
assert.equal(intra.sgstPaise, 7627);

const inter = calculateBookingInvoiceGst(799000, 'inter_state', 1800);
assert.equal(inter.grossPaise, inter.taxablePaise + inter.igstPaise);
assert.equal(inter.cgstPaise, 0);
assert.equal(inter.sgstPaise, 0);
assert.equal(inter.igstPaise, inter.taxPaise);

assert.equal(rupeesToPaise(123.45), 12345);
assert.equal(formatBookingPaise(12345), '123.45');
assert.throws(() => calculateBookingInvoiceGst(0, 'intra_state', 1800), /positive safe integer/);
assert.throws(() => calculateBookingInvoiceGst(100, 'inter_state', 0), /rateBps/);
assert.throws(() => rupeesToPaise(-1), /invalid rupee amount/);

const multiService = buildBookingInvoiceLineItems({
  serviceItems: [
    { id: 'cut', name: 'Hair cut', price: 500, durationMinutes: 30 },
    { id: 'colour', name: 'Hair colour', price: 1000, durationMinutes: 60 },
  ],
  couponCode: 'SAVE-10',
}, 135000);
assert.deepEqual(multiService.items.map(item => item.description), [
  'Hair cut',
  'Hair colour',
  'Discount / coupon SAVE-10',
]);
assert.deepEqual(multiService.items.map(item => item.amount_paise), [50000, 100000, -15000]);
assert.equal(multiService.items.reduce((sum, item) => sum + item.amount_paise, 0), 135000);
assert.equal(multiService.discountPaise, 15000);

const noDiscount = buildBookingInvoiceLineItems({
  serviceItems: [{ id: 'spa', name: 'Head spa', price: 799 }],
}, 79900);
assert.equal(noDiscount.items.length, 1);
assert.equal(noDiscount.items[0].amount_paise, 79900);
assert.equal(noDiscount.discountPaise, 0);

const legacyBooking = buildBookingInvoiceLineItems({ serviceName: 'Legacy booking service' }, 25000);
assert.deepEqual(legacyBooking.items, [{
  description: 'Legacy booking service',
  quantity: 1,
  amount_paise: 25000,
}]);

const pdf = buildBookingInvoicePdf([
  'TEST SALON',
  'PROFORMA / ESTIMATE - NOT A TAX INVOICE',
  'Document number: E26-27/000001',
  'Service: Haircut',
  'CGST: INR 7.50',
  'SGST: INR 7.50',
]);
const pdfText = new TextDecoder().decode(pdf);
assert.ok(pdfText.startsWith('%PDF-1.4'));
assert.ok(pdfText.endsWith('%%EOF\n'));
assert.match(pdfText, /\/Type \/Catalog/);
assert.match(pdfText, /xref\n0 6\n/);
const xrefOffset = Number(pdfText.match(/startxref\n(\d+)/)?.[1]);
assert.ok(Number.isInteger(xrefOffset) && pdfText.slice(xrefOffset).startsWith('xref\n'));
assert.ok(pdfText.includes('(PROFORMA / ESTIMATE - NOT A TAX INVOICE) Tj'));

const migration = readFileSync('supabase/migrations/20261207143000_studioflow_booking_invoice_documents.sql', 'utf8');
const edge = readFileSync('supabase/functions/studioflow-booking-invoices/index.ts', 'utf8');
const ownerUi = readFileSync('src/components/OwnerBookingInvoicesPanel.tsx', 'utf8');
const workspace = readFileSync('src/components/OwnerWorkspace.tsx', 'utf8');
const queueMigration = readFileSync('supabase/migrations/20261207143200_booking_invoice_auto_queue.sql', 'utf8');
const recipientMigration = readFileSync('supabase/migrations/20261207143300_booking_invoice_recipient_details.sql', 'utf8');
const paymentWorker = readFileSync('supabase/functions/studioflow-payments/index.ts', 'utf8');

assert.match(migration, /environment text not null check \(environment = 'test'\)/);
assert.match(migration, /document_number text not null check \(char_length\(document_number\) between 1 and 16\)/);
assert.match(migration, /unique \(owner_id,document_number\)/);
assert.doesNotMatch(migration, /document_number text not null unique/);
assert.match(migration, /return v_prefix\|\|substr\(v_fy,3\)\|\|/);
assert.match(migration, /booking_invoice_documents_immutable_row/);
assert.match(migration, /booking_invoice_documents_immutable_truncate/);
assert.equal((migration.match(/^commit;$/gm) || []).length, 1);
assert.match(migration, /postal_code','') !~ '\^\[1-9\]\[0-9\]\{5\}\
assert.match(migration, /grant all on studioflow_commercial\.%I to service_role/);
assert.match(migration, /p_tax_details_confirmed/);
assert.match(queueMigration, /booking_invoice_jobs/);
assert.match(queueMigration, /FOR UPDATE SKIP LOCKED/i);
assert.match(queueMigration, /after update of payment_status/);
assert.match(paymentWorker, /functions.invoke\('studioflow-booking-invoices'/);
assert.match(migration, /FULL_PAYMENT_AND_NO_REFUND_REQUIRED/);
assert.match(migration, /INVOICE_LINE_ITEM_TOTAL_MISMATCH/);
assert.match(migration, /INVOICE_PAYMENT_SNAPSHOT_MISMATCH/);
assert.match(migration, /CREDIT_NOTE_DATA_DOES_NOT_MATCH_REFUND_ORIGINAL/);
assert.match(migration, /v_booking_row.status='cancelled' and v_type<>'credit_note'/);
assert.match(queueMigration, /queue_verified_booking_tax_invoices/);
assert.match(recipientMigration, /studioflow_save_booking_invoice_recipient/);
assert.match(recipientMigration, /recipient_state_code/);
assert.match(recipientMigration, /booking_invoice_jobs/);
assert.equal((recipientMigration.match(/^commit;$/gm) || []).length, 1);
assert.match(recipientMigration, /FINAL_TAX_INVOICE_ALREADY_ISSUED/);
assert.match(recipientMigration, /final_invoice_queued/);
assert.match(edge, /action === 'save_recipient'/);
assert.match(edge, /recipientFor\(payload, context\.preference \|\| null\)/);
assert.match(edge, /RECIPIENT_DETAILS_REQUIRED/);
assert.match(ownerUi, /Customer tax details · required for Final Tax Invoice/);
assert.match(ownerUi, /Save customer invoice details/);
assert.match(migration, /o\.refund_status in \('required','pending','partial','processed','failed'\)/);
assert.match(migration, /PROCESSED_REFUND_EVENT_REQUIRED/);
assert.match(migration, /CREDIT_NOTE_DATA_DOES_NOT_MATCH_REFUND_ORIGINAL/);
assert.match(edge, /studioflow_get_booking_invoice_original/);
assert.match(edge, /from\('studioflow_refund_events'\)/);
assert.match(edge, /action === 'issue_credit_note'/);
assert.match(ownerUi, /Generate Credit Note/);
assert.match(edge, /'required','pending','partial','processed','failed'/);
assert.match(edge, /buildBookingInvoiceLineItems\(payload, totalPaise\)/);
assert.match(edge, /BOOKING_INVOICE_ISSUANCE_ENABLED/);
assert.match(edge, /BOOKING_INVOICE_MODE\) === 'test'/);
assert.match(edge, /db\.auth\.getUser\(token\)/);
assert.match(edge, /paymentStatus !== 'paid_full'/);
assert.match(edge, /PROFORMA_ONLY_WHILE_UNPAID/);
assert.match(migration, /v_booking_row.payment_status='paid_full'/);
assert.match(edge, /context\.preference\?\.auto_enabled === true/);
assert.doesNotMatch(edge, /settings\.auto_issue_enabled === true/);
assert.match(edge, /settings\.tax_details_confirmed !== true/);
assert.match(edge, /declaredState.*: ''/);
assert.doesNotMatch(edge, /supplierState/);
assert.match(edge, /!== '%PDF-'/);
assert.match(ownerUi, /Generate Proforma \/ Estimate/);
assert.match(ownerUi, /Generate Final Tax Invoice/);
assert.match(ownerUi, /Download PDF/);
assert.match(ownerUi, /WhatsApp/);
assert.match(ownerUi, /Email/);
assert.match(ownerUi, /tax_details_confirmed/);
assert.match(workspace, /OwnerBookingInvoicesPanel/);

console.log('PASS: booking GST-inclusive rounding, paise conversion, PDF structure, tenant/test-only ledger guards, payment/refund checks, owner confirmation, place-of-supply requirement and shared owner UI integration.');
/);

assert.match(migration, /grant all on studioflow_commercial\.%I to service_role/);
assert.match(migration, /p_tax_details_confirmed/);
assert.match(queueMigration, /booking_invoice_jobs/);
assert.match(queueMigration, /FOR UPDATE SKIP LOCKED/i);
assert.match(queueMigration, /after update of payment_status/);
assert.match(paymentWorker, /functions.invoke\('studioflow-booking-invoices'/);
assert.match(migration, /FULL_PAYMENT_AND_NO_REFUND_REQUIRED/);
assert.match(migration, /INVOICE_LINE_ITEM_TOTAL_MISMATCH/);
assert.match(migration, /INVOICE_PAYMENT_SNAPSHOT_MISMATCH/);
assert.match(migration, /CREDIT_NOTE_DATA_DOES_NOT_MATCH_REFUND_ORIGINAL/);
assert.match(migration, /v_booking_row.status='cancelled' and v_type<>'credit_note'/);
assert.match(queueMigration, /queue_verified_booking_tax_invoices/);
assert.match(recipientMigration, /studioflow_save_booking_invoice_recipient/);
assert.match(recipientMigration, /FINAL_TAX_INVOICE_ALREADY_ISSUED/);
assert.match(recipientMigration, /final_invoice_queued/);
assert.match(edge, /action === 'save_recipient'/);
assert.match(edge, /recipientFor\(payload, context\.preference \|\| null\)/);
assert.match(edge, /RECIPIENT_DETAILS_REQUIRED/);
assert.match(ownerUi, /Customer tax details · required for Final Tax Invoice/);
assert.match(ownerUi, /Save customer invoice details/);
assert.match(migration, /o\.refund_status in \('required','pending','partial','processed','failed'\)/);
assert.match(migration, /PROCESSED_REFUND_EVENT_REQUIRED/);
assert.match(migration, /CREDIT_NOTE_DATA_DOES_NOT_MATCH_REFUND_ORIGINAL/);
assert.match(edge, /studioflow_get_booking_invoice_original/);
assert.match(edge, /from\('studioflow_refund_events'\)/);
assert.match(edge, /action === 'issue_credit_note'/);
assert.match(ownerUi, /Generate Credit Note/);
assert.match(edge, /'required','pending','partial','processed','failed'/);
assert.match(edge, /buildBookingInvoiceLineItems\(payload, totalPaise\)/);
assert.match(edge, /BOOKING_INVOICE_ISSUANCE_ENABLED/);
assert.match(edge, /BOOKING_INVOICE_MODE\) === 'test'/);
assert.match(edge, /db\.auth\.getUser\(token\)/);
assert.match(edge, /paymentStatus !== 'paid_full'/);
assert.match(edge, /PROFORMA_ONLY_WHILE_UNPAID/);
assert.match(migration, /v_booking_row.payment_status='paid_full'/);
assert.match(edge, /context\.preference\?\.auto_enabled === true/);
assert.doesNotMatch(edge, /settings\.auto_issue_enabled === true/);
assert.match(edge, /settings\.tax_details_confirmed !== true/);
assert.match(edge, /declaredState.*: ''/);
assert.doesNotMatch(edge, /supplierState/);
assert.match(edge, /!== '%PDF-'/);
assert.match(ownerUi, /Generate Proforma \/ Estimate/);
assert.match(ownerUi, /Generate Final Tax Invoice/);
assert.match(ownerUi, /Download PDF/);
assert.match(ownerUi, /WhatsApp/);
assert.match(ownerUi, /Email/);
assert.match(ownerUi, /tax_details_confirmed/);
assert.match(workspace, /OwnerBookingInvoicesPanel/);

console.log('PASS: booking GST-inclusive rounding, paise conversion, PDF structure, tenant/test-only ledger guards, payment/refund checks, owner confirmation, place-of-supply requirement and shared owner UI integration.');
