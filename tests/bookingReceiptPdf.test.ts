import assert from 'node:assert/strict';
import test from 'node:test';
import type { Booking, Salon } from '../src/components/customer/model.ts';
import {
  buildBookingReceiptModel,
  buildRasterPdf,
  createSlotPassQrMatrix,
} from '../src/lib/bookingReceiptPdf.ts';

const booking = (): Booking => ({
  id: 'f36e5843-fc5e-4a0f-983a-a0c5cc9ace2e',
  owner_id: 'owner-1',
  status: 'confirmed',
  booking_reference: 'F36E5843FC5E4A0F983AA0C5CC9ACE2E',
  slot_pass_code: 'NX-F36E5843FC5E4A0F983AA0C5CC9ACE2E-R1',
  slot_revision: 1,
  branch_id: 'branch-1',
  starts_at: '2026-12-16T04:00:00.000Z',
  ends_at: '2026-12-16T05:15:00.000Z',
  total_amount: 1350,
  paid_amount: 337.5,
  remaining_amount: 1012.5,
  payment_status: 'partial_paid',
  web_checkout_method: 'online',
  payload: {
    serviceName: 'Maharaja Grooming Ritual',
    servicePrice: 1350,
    stylistName: 'rAm kIsHaN sAiN',
    serviceItems: [{ id: 'service-1', name: 'Maharaja Grooming Ritual', price: 1350, quantity: 1 }],
    paymentId: 'pay_UDv8cnsEwTxRt1',
    date: '2026-12-16',
    time: '09:30',
  },
});

const salon = (withGstin = true): Salon => ({
  slug: 'star-salon',
  content: {
    profile: {
      businessName: 'Star Salon',
      logoUrl: 'https://example.com/star-logo.png',
      phone: '+91 98765 43210',
      whatsapp: '+91 98765 43210',
      gstin: withGstin ? '08ABCDE1234F1Z5' : '',
      address: 'Main Road, Building 4',
      city: 'Jaipur',
      branches: [{
        id: 'branch-1',
        name: 'C-Scheme Branch',
        address: 'Shop 12, Tonk Road',
        areaLocality: 'C-Scheme',
        city: 'Jaipur',
        state: 'Rajasthan',
        postalCode: '302001',
        phone: '+91 99887 76655',
      }],
    },
  },
});

test('appointment receipt model uses the booked branch and persisted booking identifiers', () => {
  const model = buildBookingReceiptModel(booking(), salon(), Date.parse('2026-12-15T00:00:00.000Z'));
  assert.equal(model.salonName, 'Star Salon');
  assert.equal(model.branchName, 'C-Scheme Branch');
  assert.equal(model.address, 'Shop 12, Tonk Road, C-Scheme, Jaipur, Rajasthan, 302001');
  assert.equal(model.phone, '+91 99887 76655');
  assert.equal(model.whatsapp, '+91 98765 43210');
  assert.equal(model.gstin, '08ABCDE1234F1Z5');
  assert.equal(model.bookingReference, 'F36E5843FC5E4A0F983AA0C5CC9ACE2E');
  assert.equal(model.slotPassCode, 'NX-F36E5843FC5E4A0F983AA0C5CC9ACE2E-R1');
  assert.equal(model.appointmentDate, '16 Dec 2026');
  assert.equal(model.appointmentWindow, '09:30 AM – 10:45 AM IST');
  assert.equal(model.stylistName, 'Ram Kishan Sain');
  assert.equal(model.paymentLabel, 'Amount Paid Online (Razorpay)');
  assert.equal(model.transactionId, 'pay_UDv8cnsEwTxRt1');
  assert.equal(model.totalAmount, 1350);
  assert.equal(model.paidAmount, 337.5);
  assert.equal(model.balanceDue, 1012.5);
  assert.equal(model.manageUrl, 'https://nexorasalon.online/customer-app?tab=bookings&booking=' + booking().id);
  assert.deepEqual(model.serviceItems, [{ description: 'Maharaja Grooming Ritual', quantity: 1, amount: 1350 }]);
});

test('receipt omits empty GSTIN and deactivates the QR for non-active bookings', () => {
  const row = booking();
  const model = buildBookingReceiptModel({ ...row, status: 'cancelled' }, salon(false), Date.parse('2026-12-15T00:00:00.000Z'));
  assert.equal(model.gstin, '');
  assert.equal(model.slotPassCode, '');
  assert.equal(model.balanceDue, 0);
  assert.equal(model.status, 'CANCELLED');
});

test('an unresolved booking branch never falls back to salon headquarters address', () => {
  const row = booking();
  const model = buildBookingReceiptModel(row, {
    slug: 'star-salon',
    content: { profile: { businessName: 'Star Salon', address: 'Head Office Road', city: 'Jaipur', branches: [] } },
  }, Date.parse('2026-12-15T00:00:00.000Z'));
  assert.equal(model.address, '');
});

test('slot pass QR matrix has a fixed 33 by 33 QR symbol and finder patterns', () => {
  const matrix = createSlotPassQrMatrix('NX-F36E5843FC5E4A0F983AA0C5CC9ACE2E-R1');
  assert.equal(matrix.length, 33);
  assert.ok(matrix.every(row => row.length === 33 && row.every(value => typeof value === 'boolean')));
  assert.equal(matrix[0][0], true);
  assert.equal(matrix[3][3], true);
  assert.equal(matrix[1][1], false); // Finder inner white ring, not the outer border.
  assert.equal(matrix[3][1], false);
  assert.equal(matrix[0][7], false);
  // Version 4, error correction L, mask 0: BCH-protected format word 0x77c4.
  const first = [...Array.from({length: 6}, (_, i) => matrix[i][8]), matrix[7][8], matrix[8][8], matrix[8][7], ...Array.from({length: 6}, (_, i) => matrix[8][5 - i])];
  const second = [...Array.from({length: 8}, (_, i) => matrix[8][32 - i]), ...Array.from({length: 7}, (_, i) => matrix[26 + i][8])];
  const formatWord = (bits: boolean[]) => bits.reduce((word, bit, i) => word | (Number(bit) << i), 0);
  assert.equal(formatWord(first), 0x77c4);
  assert.equal(formatWord(second), 0x77c4);
  assert.equal(matrix[25][8], true);
  assert.throws(() => createSlotPassQrMatrix('x'.repeat(79)), /too long/);
});

test('raster PDF contains A4 page geometry, embedded JPEG image and clickable manage link', () => {
  const pdf = buildRasterPdf([{
    jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    annotations: [{
      x: 100, y: 200, width: 120, height: 18,
      url: 'https://nexorasalon.online/customer-app?tab=bookings&booking=' + booking().id,
    }],
  }]);
  const text = new TextDecoder().decode(pdf);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.match(text, /\/MediaBox \[0 0 595 842\]/);
  assert.match(text, /\/Filter \/DCTDecode/);
  assert.match(text, /\/Subtype \/Link/);
  assert.match(text, /\/S \/URI/);
  assert.match(text, /\/Count 1/);
  assert.ok(text.endsWith('%%EOF\n'));
});
