import assert from 'node:assert/strict';
import test from 'node:test';
import { isBookingWithin24Hours } from '../src/lib/bookingDates.ts';
import { sendBookingReceipts } from '../supabase/functions/studioflow-payments/booking-receipts.ts';

type Job = {
  booking_id: string;
  channel: 'customer_email' | 'admin_email' | 'whatsapp' | 'admin_lifecycle' | 'customer_reschedule' | 'customer_cancellation';
  attempts: number;
  revision?: number;
  details?: Record<string, unknown> | null;
};

function serviceFor(jobs: Job[], failWrite = false, booking?: Record<string, unknown>) {
  const updates: Array<Record<string, unknown>> = [];
  const service = {
    rpc: async (name: string) => {
      if (name === 'studioflow_reconcile_booking_confirmation_receipts') return { data: 0, error: null };
      if (name === 'studioflow_claim_booking_lifecycle_deliveries') return { data: [], error: null };
      assert.equal(name, 'studioflow_claim_booking_receipts');
      return { data: jobs, error: null };
    },
    from: (table: string) => {
      if (table === 'studioflow_bookings' && booking) {
        const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: booking, error: null }) };
        return query;
      }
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

test('approved WhatsApp booking template sends nine ordered values for a paid booking', async (t) => {
  const job = emailJob({ channel: 'whatsapp' });
  const { service, updates } = serviceFor([job], false, {
    owner_id: 'salon-1', status: 'confirmed', slot_revision: 1, starts_at: '2026-12-08T06:00:00Z',
    booking_reference: 'NX-123', payload: { clientName: 'Customer Name', salonName: 'Nexora Salon' },
  });
  const env = (name: string) => ({
    WHATSAPP_API_TOKEN: 'mock-token', BOOKING_WHATSAPP_PHONE_NUMBER_ID: '123456',
    BOOKING_WHATSAPP_GRAPH_VERSION: 'v24.0', BOOKING_WHATSAPP_TEMPLATE: '_nexora_booking_confirmed',
  }[name] ?? liveEmailEnv(name));
  const meta = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const payload = JSON.parse(String(options?.body));
    assert.equal(payload.template.name, '_nexora_booking_confirmed');
    assert.deepEqual(payload.template.components[0].parameters.map((value: { text: string }) => value.text), [
      'Customer Name', 'Nexora Salon', 'Haircut', 'Tue, 8 Dec, 2026', '11:30 am', 'NX-123', '1000.00', '250.00', '750.00',
    ]);
    assert.equal(payload.template.components.length, 1);
    return Response.json({ messages: [{ id: 'wamid.booking-test' }] });
  });
  await sendBookingReceipts(service, env);
  assert.equal(meta.mock.callCount(), 1);
  assert.equal(updates[0].provider_message_id, 'wamid.booking-test');

  const venue = serviceFor([{ ...job, details: { ...job.details, method: 'venue', paid: 0 } }]);
  await sendBookingReceipts(venue.service, env);
  assert.equal(meta.mock.callCount(), 1);
  assert.equal(venue.updates[0].last_error_code, 'whatsapp_template_requires_advance_payment');
});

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

import {bookingCalendar,bookingReceipt as customerReceipt,bookingDirections,activeBookingPass,bookingShareUrl} from '../src/components/customer/bookingExports.ts';
import type {Booking,Salon} from '../src/components/customer/model.ts';
test('phase 07 exports share the persisted active pass and booked branch, not HQ',()=>{
 const b:Booking={id:'ref-1',owner_id:'owner',status:'confirmed',slot_pass_code:'NX-PERSISTED',branch_id:'branch-b',starts_at:'2099-01-01T10:00:00Z',ends_at:'2099-01-01T10:45:00Z',total_amount:1000,paid_amount:250,remaining_amount:750,payload:{serviceName:'Haircut',stylistName:'Stylist'}};
 const s:Salon={slug:'salon',content:{profile:{businessName:'Salon',address:'HQ',city:'Jaipur',branches:[{id:'branch-b',name:'Branch B',address:'Branch Street',city:'Jaipur'}]}}};
 assert.equal(activeBookingPass(b),'NX-PERSISTED');assert.match(customerReceipt(b,s),/Slot Pass: NX-PERSISTED/);assert.match(customerReceipt(b,s),/Amount Paid: INR 250.00/);assert.match(bookingCalendar(b,s),/LOCATION:Branch Street/);assert.ok(decodeURIComponent(bookingDirections(b,s)).includes('Branch Street'));assert.ok(!bookingDirections(b,{...s,content:{profile:{address:'HQ'}}}));assert.ok(decodeURIComponent(bookingShareUrl(b,s)).includes('NX-PERSISTED'));assert.equal(activeBookingPass({...b,status:'cancelled'}),null);assert.equal(activeBookingPass(b,Date.parse('2100-01-01')),null);assert.throws(()=>bookingCalendar({...b,status:'cancelled'},s));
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

});

type LifecycleState={status:string;revision:number;slotPass:string|null};
function lifecycleService(job:Job,state:LifecycleState){
  const updates:Array<Record<string,unknown>>=[];
  const claims:Array<Record<string,unknown>>=[];
  const filters:Array<[string,unknown]>=[];
  const lifecycle=job.channel!=='customer_email';
  const terminal=()=>Promise.resolve({data:null,error:null});
  const maybeSingle=(data:unknown)=>({select:()=>({eq:()=>({maybeSingle:async()=>({data,error:null})})})});
  const service={
    rpc:async(name:string,args:Record<string,unknown>)=>{
      if(name==='studioflow_claim_booking_lifecycle_deliveries')return {data:lifecycle?[{...job,revision:job.revision??2}]:[],error:null};
      if(name==='studioflow_claim_booking_receipts')return {data:lifecycle?[]:[job],error:null};
      if(name==='studioflow_reconcile_booking_confirmation_receipts')return {data:0,error:null};
      if(name==='studioflow_email_mark_sent')return {data:null,error:null};
      assert.equal(name,'studioflow_email_claim');claims.push(args);return {data:{claimed:true,id:'outbox-qa'},error:null};
    },
    from:(table:string)=>{
      if(table===(lifecycle?'studioflow_booking_lifecycle_deliveries':'studioflow_booking_receipts')){
        const builder:any={
          update(values:Record<string,unknown>){updates.push(values);return builder;},
          eq(name:string,value:unknown){filters.push([name,value]);return builder;},
          then(resolve:(v:unknown)=>unknown,reject?:(e:unknown)=>unknown){return Promise.resolve({error:null}).then(resolve,reject);},
        };
        return builder;
      }
      if(table==='studioflow_email_suppressions')return maybeSingle(null);
      if(table==='studioflow_bookings')return maybeSingle({
        id:job.booking_id,owner_id:'owner',customer_id:'customer',status:state.status,
        slot_revision:state.revision,slot_pass_code:state.slotPass,
        starts_at:'2027-01-01T05:30:00.000Z',ends_at:'2027-01-01T06:00:00.000Z',booking_reference:'REF-STABLE',
        payload:{clientName:'QA Customer',serviceName:'Haircut',stylistName:'QA Stylist',branchName:'QA Branch',amountPaid:200,paymentStatus:'paid_deposit'},
      });
      assert.equal(table,'studioflow_websites');
      return maybeSingle({content:{profile:{businessName:'QA Salon',address:'QA Address'},policies:{cancellation:'Contact the salon.'}}});
    },
  };
  return {service:service as any,updates,claims,filters};
}
const lifecycleJob=(kind:'rescheduled'|'cancelled'):Job=>({
  booking_id:'11111111-1111-4111-8111-111111111111',attempts:1,
  channel:kind==='cancelled'?'customer_cancellation':'customer_reschedule',
  details:{lifecycleKind:kind,revision:2,eventKey:`lifecycle:${kind}:2`,email:'customer@example.com',service:'Haircut',date:'2027-01-01',time:'11:00',paid:200,total:800,remainingBalance:600,bookingReference:'REF-STABLE',slotPass:'NX-NEW-R2',customerName:'QA Customer',staff:'QA Stylist',branch:'QA Branch',previous:{startsAt:'2026-12-31T05:30:00.000Z'}},
});

test('phase 08 reschedule notice uses a distinct event, replacement pass and previous appointment',async()=>{
  const job=lifecycleJob('rescheduled');
  const {service,updates,claims,filters}=lifecycleService(job,{status:'confirmed',revision:2,slotPass:'NX-NEW-R2'});
  const previousFetch=globalThis.fetch;const previousDeno=(globalThis as any).Deno;
  (globalThis as any).Deno={env:{get:(name:string)=>name==='RESEND_API_KEY'?'resend_test':name==='RESEND_FROM_EMAIL'?'receipts@example.com':''}};
  let body:any;
  globalThis.fetch=(async(_input:RequestInfo|URL,init?:RequestInit)=>{body=JSON.parse(String(init?.body));return new Response(JSON.stringify({id:'re_lifecycle'}),{status:200});}) as typeof fetch;
  try{
    await sendBookingReceipts(service,name=>name==='BOOKING_RAZORPAY_MODE'?'live':'');
    assert.equal(claims[0].p_event_key,'11111111-1111-4111-8111-111111111111:rescheduled:2');
    assert.equal(claims[0].p_kind,'booking_confirmation','reuse the existing validated transport kind');
    assert.match(body.subject,/Appointment Rescheduled — QA Salon \| REF-STABLE/);
    assert.match(body.html,/NX-NEW-R2/);
    assert.match(body.text,/Previous appointment:/);
    assert.match(body.text,/Slot Pass: NX-NEW-R2/);
    assert.equal(updates[0].status,'accepted');
    assert.ok(filters.some(([name,value])=>name==='revision'&&value===2),'lifecycle write is revision-scoped');
  }finally{globalThis.fetch=previousFetch;(globalThis as any).Deno=previousDeno;}
});

test('phase 08 cancellation notice is terminal for the pass and has no calendar link',async()=>{
  const job=lifecycleJob('cancelled');
  const {service,updates,claims}=lifecycleService(job,{status:'cancelled',revision:2,slotPass:null});
  const previousFetch=globalThis.fetch;const previousDeno=(globalThis as any).Deno;
  (globalThis as any).Deno={env:{get:(name:string)=>name==='RESEND_API_KEY'?'resend_test':name==='RESEND_FROM_EMAIL'?'receipts@example.com':''}};
  let body:any;
  globalThis.fetch=(async(_input:RequestInfo|URL,init?:RequestInit)=>{body=JSON.parse(String(init?.body));return new Response(JSON.stringify({id:'re_cancel'}),{status:200});}) as typeof fetch;
  try{
    await sendBookingReceipts(service,name=>name==='BOOKING_RAZORPAY_MODE'?'live':'');
    assert.equal(claims[0].p_event_key,'11111111-1111-4111-8111-111111111111:cancelled:2');
    assert.match(body.subject,/Appointment Cancelled/);
    assert.doesNotMatch(body.html,/calendar\.google\.com/);
    assert.match(body.text,/This slot pass is no longer active/);
    assert.equal(updates[0].status,'accepted');
  }finally{globalThis.fetch=previousFetch;(globalThis as any).Deno=previousDeno;}
});

test('phase 08 superseded lifecycle jobs are skipped without calling the provider',async()=>{
  for(const [job,state] of [
    [lifecycleJob('rescheduled'),{status:'confirmed',revision:3,slotPass:'NX-NEW-R3'}],
    [lifecycleJob('rescheduled'),{status:'cancelled',revision:2,slotPass:null}],
    [lifecycleJob('cancelled'),{status:'confirmed',revision:2,slotPass:'NX-NEW-R2'}],
  ] as const){
    const {service,updates,claims}=lifecycleService(job,state);
    const previousFetch=globalThis.fetch;let called=false;
    globalThis.fetch=(async()=>{called=true;return new Response('{}',{status:200});}) as typeof fetch;
    try{await sendBookingReceipts(service,()=> '');assert.equal(called,false);assert.equal(claims.length,0);assert.equal(updates[0].status,'skipped');assert.equal(updates[0].last_error_code,'stale_lifecycle_event');}
    finally{globalThis.fetch=previousFetch;}
  }
});

test('phase 08 a confirmation claimed before reschedule cannot send the replacement slot',async()=>{
  const job=emailJob({channel:'customer_email',details:{revision:1,email:'customer@example.com'}});
  const {service,updates,claims}=lifecycleService(job,{status:'confirmed',revision:2,slotPass:'NX-NEW-R2'});
  const previousFetch=globalThis.fetch;let called=false;
  globalThis.fetch=(async()=>{called=true;return new Response('{}',{status:200});}) as typeof fetch;
  try{await sendBookingReceipts(service,()=> '');assert.equal(called,false);assert.equal(claims.length,0);assert.equal(updates[0].status,'skipped');assert.equal(updates[0].last_error_code,'stale_receipt_revision');}
  finally{globalThis.fetch=previousFetch;}
});
