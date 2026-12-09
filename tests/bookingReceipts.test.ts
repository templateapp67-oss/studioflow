import assert from 'node:assert/strict';
import test from 'node:test';
import { isBookingWithin24Hours } from '../src/lib/bookingDates.ts';
import { sendBookingReceipts } from '../supabase/functions/studioflow-payments/booking-receipts.ts';

type Job = {
  booking_id: string;
  channel: 'customer_email' | 'admin_email' | 'whatsapp';
  attempts: number;
  details?: Record<string, unknown> | null;
};

function serviceFor(jobs: Job[], failWrite = false) {
  const updates: Array<Record<string, unknown>> = [];
  const service = {
    rpc: async (name: string) => {
      if (name === 'studioflow_reconcile_booking_confirmation_receipts') return { data: 0, error: null };
      assert.equal(name, 'studioflow_claim_booking_receipts');
      return { data: jobs, error: null };
    },
    from: (table: string) => {
      assert.equal(table, 'studioflow_booking_receipts');
      const builder: any = {
        update(values: Record<string, unknown>) {
          updates.push(values);
          return builder;
        },
        eq() { return builder; },
        then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
          return Promise.resolve({ error: failWrite ? { code: 'XX000' } : null }).then(resolve, reject);
        },
      };
      return builder;
    },
  };
  return { service: service as any, updates };
}

const emailJob = (overrides: Partial<Job> = {}): Job => ({
  booking_id: 'booking-123',
  channel: 'customer_email',
  channel: 'admin_email',
  attempts: 1,
  details: {
    method: 'online',
    email: 'customer@example.com',
    phone: '919876543210',
    service: 'Haircut',
    date: '2026-12-08',
    time: '11:30',
    paid: 250,
    total: 1000,
    remainingBalance: 750,
    transaction: 'pay_test123',
  },
  ...overrides,
});

const liveEmailEnv = (name: string) => ({
  BOOKING_RAZORPAY_MODE: 'live',
  BOOKING_ADMIN_EMAIL: 'admin@example.com',
  RESEND_API_KEY: 'resend_test_key',
  RESEND_FROM_EMAIL: 'receipts@example.com',
}[name] ?? '');

test('booking confirmation email records provider acceptance', async () => {
test('admin receipt email records provider acceptance', async () => {
  const { service, updates } = serviceFor([emailJob()]);
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL) =>
    new Response(JSON.stringify({ id: 're_accepted_123' }), { status: 200 })) as typeof fetch;
  try {
    assert.equal(await sendBookingReceipts(service, liveEmailEnv), 1);
    assert.equal(updates.length, 1);
    assert.equal(updates[0].status, 'accepted');
    assert.equal(updates[0].provider_message_id, 're_accepted_123');
    assert.equal(typeof updates[0].accepted_at, 'string');
    assert.equal(updates[0].last_error_code, null);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('missing appointment details are moved to review instead of crashing the worker', async () => {
  const { service, updates } = serviceFor([emailJob({
    details: { email: 'customer@example.com', service: 'Haircut' },
  })]);
  let fetchCalled = false;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  try {
    assert.equal(await sendBookingReceipts(service, liveEmailEnv), 1);
    assert.equal(fetchCalled, false);
    assert.equal(updates[0].status, 'review');
    assert.equal(updates[0].last_error_code, 'missing_appointment_datetime');
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('test-mode recipients outside the explicit allowlist are not sent', async () => {
  const { service, updates } = serviceFor([emailJob()]);
  const env = (name: string) => ({
    BOOKING_RAZORPAY_MODE: 'test',
    BOOKING_ADMIN_EMAIL: 'admin@example.com',
    RESEND_API_KEY: 'resend_test_key',
    RESEND_FROM_EMAIL: 'receipts@example.com',
  }[name] ?? '');
  let fetchCalled = false;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    return new Response(JSON.stringify({ id: 'unexpected' }), { status: 200 });
  }) as typeof fetch;
  try {
    await sendBookingReceipts(service, env);
    assert.equal(fetchCalled, false);
    assert.equal(updates[0].status, 'review');
    assert.equal(updates[0].last_error_code, 'test_recipient_not_allowlisted');
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('ambiguous WhatsApp timeout is not retried and does not block other receipts', async () => {
  const whatsappJob: Job = {
    booking_id: 'booking-456',
    channel: 'whatsapp',
    attempts: 1,
    details: {
      method: 'online',
      phone: '919876543210',
      service: 'Haircut',
      date: '2026-12-08',
      time: '11:30',
      paid: 250,
      total: 1000,
      remainingBalance: 750,
    },
  };
  const { service, updates } = serviceFor([whatsappJob, emailJob({ booking_id: 'booking-789' })]);
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes('graph.facebook.com')) throw new Error('network timeout');
    return new Response(JSON.stringify({ id: 're_second_email' }), { status: 200 });
  }) as typeof fetch;
  const env = (name: string) => ({
    BOOKING_RAZORPAY_MODE: 'live',
  BOOKING_ADMIN_EMAIL: 'admin@example.com',
    RESEND_API_KEY: 'resend_test_key',
    RESEND_FROM_EMAIL: 'receipts@example.com',
    WHATSAPP_API_TOKEN: 'test-token',
    BOOKING_WHATSAPP_PHONE_NUMBER_ID: '123456789',
    BOOKING_WHATSAPP_GRAPH_VERSION: 'v27.0',
    BOOKING_WHATSAPP_TEMPLATE: 'booking_confirmation',
  }[name] ?? '');
  try {
    assert.equal(await sendBookingReceipts(service, env), 2);
    assert.equal(updates.length, 2);
    assert.ok(updates.some(update => update.status === 'review' && update.last_error_code === 'ambiguous_whatsapp_send'));
    assert.ok(updates.some(update => update.status === 'accepted' && update.provider_message_id === 're_second_email'));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('retryable Resend failures remain queued with a bounded retry count', async () => {
  const { service, updates } = serviceFor([emailJob({ attempts: 2 })]);
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ name: 'rate_limit' }), { status: 429 })) as typeof fetch;
  try {
    await sendBookingReceipts(service, liveEmailEnv);
    assert.equal(updates[0].status, 'pending');
    assert.equal(updates[0].last_error_code, 'resend_http_429_rate_limit');
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('canonical Resend key takes precedence and actual paid amount is retained', async () => {
  const job = emailJob();
  job.details = { ...job.details, advancePaid: 250, paid: 1000, remainingBalance: 0 };
  const { service, updates } = serviceFor([job]);
  const previousFetch = globalThis.fetch;
  let authorization = '';
  let payload = '';
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    authorization = new Headers(init?.headers).get('Authorization') || '';
    payload = String(init?.body);
    return new Response(JSON.stringify({ id: 're_paid' }), { status: 200 });
  }) as typeof fetch;
  try {
    await sendBookingReceipts(service, name => name === 'EMAIL_API_KEY' ? 'legacy_key' : liveEmailEnv(name));
    assert.equal(authorization, 'Bearer resend_test_key');
    assert.match(JSON.parse(payload).text, /Amount paid: INR 1000\.00/);
    assert.equal(updates[0].status, 'accepted');
  } finally { globalThis.fetch = previousFetch; }
});

test('provider rejection records only a safe error identifier', async () => {
  const { service, updates } = serviceFor([emailJob()]);
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    name: 'validation_error', message: 'private recipient customer@example.com',
  }), { status: 403 })) as typeof fetch;
  try {
    await sendBookingReceipts(service, liveEmailEnv);
    assert.equal(updates[0].status, 'review');
    assert.equal(updates[0].last_error_code, 'resend_http_403_validation_error');
    assert.ok(!JSON.stringify(updates).includes('customer@example.com'));
  } finally { globalThis.fetch = previousFetch; }
});

test('receipt persistence failure is surfaced after the batch settles', async () => {
  const { service, updates } = serviceFor([emailJob()], true);
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ id: 're_accepted_but_not_recorded' }), { status: 200 })) as typeof fetch;
  try {
    await assert.rejects(sendBookingReceipts(service, liveEmailEnv), /could not persist their state/);
    assert.equal(updates.length, 1);
  } finally { globalThis.fetch = previousFetch; }
});

test('booking reminder window uses authoritative instant and IST legacy dates', () => {
  const now = Date.parse('2026-12-07T11:00:00Z');
  assert.equal(isBookingWithin24Hours('2026-12-08T11:00:00Z', null, null, now), true);
  assert.equal(isBookingWithin24Hours('2026-12-08T11:00:01Z', null, null, now), false);
  assert.equal(isBookingWithin24Hours(undefined, '2026-12-08', '16:30', now), true);
  assert.equal(isBookingWithin24Hours(undefined, '2026-12-08', '16:31', now), false);
  assert.equal(isBookingWithin24Hours(undefined, '2026-12-08', undefined, now), false);
  assert.equal(isBookingWithin24Hours('invalid', '2026-12-08', '10:00', now), false);
  assert.equal(isBookingWithin24Hours('2026-12-07T10:59:59Z', null, null, now), false);
});

import { requestedBookingId, resolveOwnedBooking } from '../src/lib/bookingDeepLink.ts';

test('booking links only accept a single full UUID in the authenticated booking route', () => {
  const id='11111111-1111-4111-8111-111111111111';
  assert.equal(requestedBookingId('?tab=bookings&booking='+id),id);
  for(const search of ['?booking='+id,'?tab=bookings&booking=11111111','?tab=bookings&demo=1&booking='+id,'?tab=bookings&booking='+id+'&booking='+id]) assert.equal(requestedBookingId(search),'');
  const row={id,payload:{demo:false}};
  assert.equal(resolveOwnedBooking([row],id,true),row);
  assert.equal(resolveOwnedBooking([row],id,false),undefined);
  assert.equal(resolveOwnedBooking([],id,true),undefined);
  assert.equal(resolveOwnedBooking([{id,payload:{demo:true}}],id,true),undefined);
import {bookingCalendar,bookingReceipt as customerReceipt,bookingDirections,activeBookingPass,bookingShareUrl} from '../src/components/customer/bookingExports.ts';
import type {Booking,Salon} from '../src/components/customer/model.ts';
test('phase 07 exports share the persisted active pass and booked branch, not HQ',()=>{
 const b:Booking={id:'ref-1',owner_id:'owner',status:'confirmed',slot_pass_code:'NX-PERSISTED',branch_id:'branch-b',starts_at:'2099-01-01T10:00:00Z',ends_at:'2099-01-01T10:45:00Z',total_amount:1000,paid_amount:250,remaining_amount:750,payload:{serviceName:'Haircut',stylistName:'Stylist'}};
 const s:Salon={slug:'salon',content:{profile:{businessName:'Salon',address:'HQ',city:'Jaipur',branches:[{id:'branch-b',name:'Branch B',address:'Branch Street',city:'Jaipur'}]}}};
 assert.equal(activeBookingPass(b),'NX-PERSISTED');assert.match(customerReceipt(b,s),/Slot Pass: NX-PERSISTED/);assert.match(customerReceipt(b,s),/Amount Paid: INR 250.00/);assert.match(bookingCalendar(b,s),/LOCATION:Branch Street/);assert.ok(decodeURIComponent(bookingDirections(b,s)).includes('Branch Street'));assert.ok(!bookingDirections(b,{...s,content:{profile:{address:'HQ'}}}));assert.ok(decodeURIComponent(bookingShareUrl(b,s)).includes('NX-PERSISTED'));assert.equal(activeBookingPass({...b,status:'cancelled'}),null);assert.equal(activeBookingPass(b,Date.parse('2100-01-01')),null);assert.throws(()=>bookingCalendar({...b,status:'cancelled'},s));
});
