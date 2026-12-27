// Focused regression coverage for the four payment audit findings:
//   1. customer cancellation of a captured booking queues a refund
//   2. a lost payment_link.paid webhook is discovered by reconciliation and
//      settled through the link-specific (not generic) settlement path
//   3. browser-close QR/web captures are discovered by reconciliation before
//      hold expiry, so an on-time capture cannot become a refund
//   4. one failing refund job cannot abort the rest of the queue, the
//      reconciliation phase, or payment health work
//
// The database contract is exercised against PGlite with the production
// migration chain (not the offline backend chain). The Edge worker is executed
// in a VM with a fake Supabase/Razorpay surface for the runtime paths.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import ts from 'typescript';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const read = (path) => readFileSync(path, 'utf8');
const owner = '10000000-0000-4000-8000-0000000000a1';
const customer = '10000000-0000-4000-8000-0000000000a2';
const bookingId = '10000000-0000-4000-8000-0000000000b1';
const lateBookingId = '10000000-0000-4000-8000-0000000000b2';
const staleBookingId = '10000000-0000-4000-8000-0000000000b3';

// ---------------------------------------------------------------------------
// 1. Production migration chain: customer cancellation queues the refund.
// ---------------------------------------------------------------------------
const db = new PGlite();
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create schema studioflow_private;
  create publication supabase_realtime;
  create function auth.role() returns text language sql stable
    as 'select current_setting(''request.jwt.claim.role'', true)';
  create function auth.uid() returns uuid language sql stable
    as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
  create table public.studioflow_accounts (id uuid primary key);
  create table public.studioflow_websites (id uuid primary key);
  create table public.studioflow_bookings (
    id uuid primary key, owner_id uuid, customer_id uuid, stylist_id text,
    status text, starts_at timestamptz, ends_at timestamptz,
    hold_expires_at timestamptz, payload jsonb not null default '{}'::jsonb,
    booking_source text
  );
  create or replace function public.studioflow_active_staff_owner() returns uuid
    language sql stable as 'select null::uuid';
  create or replace function public.studioflow_current_staff_can(uuid,text) returns boolean
    language sql stable as 'select false';
  create or replace function public.studioflow_current_staff_id(uuid) returns text
    language sql stable as 'select null::text';
  create or replace function public.studioflow_is_assigned_branch(uuid,text) returns boolean
    language sql stable as 'select false';
  create table public.studioflow_staff_members (
    id uuid primary key default gen_random_uuid(), user_id uuid, owner_id uuid,
    is_active boolean default true, created_at timestamptz default now()
  );
`);
for (const file of [
  'backend/studioflow-payments-realtime.sql',
  'supabase/migrations/20261116021507_nexora_whatsapp_refund_ledger.sql',
  'supabase/migrations/20261122045445_studioflow_refund_queue_rpc.sql',
  'supabase/migrations/20261128195000_studioflow_payment_attempts_refund_ledger.sql',
  'supabase/migrations/20261203090000_studioflow_cancellation_refund_queue.sql',
  'supabase/migrations/20261203091000_studioflow_payment_link_capture_recovery.sql',
  'supabase/migrations/20261203092000_studioflow_capture_time_settlement.sql',
  'supabase/migrations/20261203120100_studioflow_refund_booking_financial_sync.sql',
]) {
  await db.exec(read(file));
}
// The production chain adds these columns in the WhatsApp payment-link
// migrations; reproduce only the columns this focused test needs.
await db.exec(`alter table public.studioflow_payment_orders
  add column if not exists payment_link_id text,
  add column if not exists payment_link_url text,
  add column if not exists payment_link_status text,
  add column if not exists payment_link_expires_at timestamptz;`);
await db.exec(`create schema nexora_welcome_private;
  create table nexora_welcome_private.worker_config(id boolean primary key, enabled boolean not null);`);
await db.exec(read('supabase/migrations/20261214041000_studioflow_whatsapp_delivery_tracking.sql'));
await db.exec(`
  create or replace function public.studioflow_update_booking(p_id uuid,p_status text)
    returns jsonb language sql security invoker set search_path='' as
    $$select studioflow_private.update_booking(p_id,p_status)$$;
  grant usage on schema studioflow_private to authenticated;
  grant execute on function public.studioflow_update_booking(uuid,text) to authenticated,service_role;
`);
await db.query(
  `insert into public.studioflow_bookings
     (id,owner_id,customer_id,stylist_id,status,starts_at,ends_at,hold_expires_at,payload)
   values ($1,$2,$3,'stylist-a','confirmed',now()+interval '1 day',now()+interval '1 day 1 hour',null,
     jsonb_build_object('status','confirmed','servicePrice',1000,'paymentStatus','paid_deposit'))`,
  [bookingId, owner, customer],
);
await db.query(
  `insert into public.studioflow_payment_orders
     (booking_id,order_id,payment_id,amount_paise,currency,status,verified_at)
   values ($1,'order_cancelme','pay_cancelme',25000,'INR','captured',now())`,
  [bookingId],
);
await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${customer}',false)`);
const cancelled = (await db.query(
  `select public.studioflow_update_booking($1,'cancelled') as payload`, [bookingId],
)).rows[0].payload;
assert.equal(cancelled.status, 'cancelled');
await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false)`);
await db.exec("set role service_role; select set_config('request.jwt.claim.role','service_role',false)");
const [queued] = (await db.query(
  `select status,refund_status,refund_error from public.studioflow_payment_orders where order_id='order_cancelme'`,
)).rows;
assert.deepEqual(queued, { status: 'refund_required', refund_status: 'required', refund_error: null });
const claimed = (await db.query(`select * from public.studioflow_claim_refunds(10)`)).rows;
assert.ok(claimed.some((row) => row.order_id === 'order_cancelme'), 'worker can claim the customer-cancellation refund');
console.log('PASS: customer cancellation queues a captured advance for the refund worker.');

// ---------------------------------------------------------------------------
// 2/3. Link-specific settlement: on-time provider capture wins after late
//      discovery; a capture after the hold keeps the refund marker.
// ---------------------------------------------------------------------------
const linkBooking = '10000000-0000-4000-8000-0000000000c1';
const linkLateBooking = '10000000-0000-4000-8000-0000000000c2';
await db.exec("reset role; reset request.jwt.claim.role");
const future = new Date(Date.now() + 15 * 60_000).toISOString();
await db.query(
  `insert into public.studioflow_bookings
     (id,owner_id,customer_id,stylist_id,status,starts_at,ends_at,hold_expires_at,payload,booking_source)
   values
     ($1,$2,$3,'stylist-l','pending',now()+interval '2 days',now()+interval '2 days 1 hour',$4,
       jsonb_build_object('status','pending','servicePrice',1000),'whatsapp'),
     ($5,$2,$3,'stylist-l2','pending',now()+interval '3 days',now()+interval '3 days 1 hour',$4,
       jsonb_build_object('status','pending','servicePrice',1000),'whatsapp')`,
  [linkBooking, owner, customer, future, linkLateBooking],
);
await db.query(
  `insert into public.studioflow_payment_orders
     (booking_id,order_id,payment_id,amount_paise,currency,status,payment_link_id,payment_link_status)
   values
     ($1,'wa_link_plink_on_time',null,25000,'INR','created','plink_on_time','created'),
     ($2,'wa_link_plink_late',null,25000,'INR','created','plink_late','created')`,
  [linkBooking, linkLateBooking],
);
await db.exec(`set role service_role; select set_config('request.jwt.claim.role','service_role',false)`);
const onTime = (await db.query(
  `select public.studioflow_settle_payment_link_capture($1,'plink_on_time','pay_on_time',25000,$2) as result`,
  [linkBooking, new Date(Date.now() + 60_000).toISOString()],
)).rows[0].result;
assert.equal(onTime.status, 'confirmed', 'provider capture inside the hold is honored even when discovered later');
const [linkOrder] = (await db.query(
  `select status,payment_id,payment_link_status from public.studioflow_payment_orders where booking_id=$1`,
  [linkBooking],
)).rows;
assert.deepEqual(linkOrder, { status: 'captured', payment_id: 'pay_on_time', payment_link_status: 'paid' });
const repeat = (await db.query(
  `select public.studioflow_settle_payment_link_capture($1,'plink_on_time','pay_on_time',25000,$2) as result`,
  [linkBooking, new Date(Date.now() + 60_000).toISOString()],
)).rows[0].result;
assert.equal(repeat.status, 'confirmed', 'settlement is idempotent for the same captured payment');
assert.deepEqual((await db.query(`select booking_id,payment_id,status
  from public.studioflow_whatsapp_payment_receipt_jobs`)).rows,
[{ booking_id: linkBooking, payment_id: 'pay_on_time', status: 'pending' }],
'capture transaction queues one WhatsApp receipt even when settlement is replayed');
await assert.rejects(
  db.query(`select public.studioflow_settle_payment_link_capture($1,'plink_on_time','pay_other',25000,$2)`,
    [linkBooking, new Date(Date.now() + 60_000).toISOString()]),
  /another payment/,
  'a different payment cannot overwrite the captured link payment',
);
const afterExpiry = new Date(Date.now() + 16 * 60_000).toISOString();
await db.exec(`reset role; update public.studioflow_bookings set hold_expires_at=now()-interval '1 minute' where id='${linkLateBooking}'; set role service_role`);
const late = (await db.query(
  `select public.studioflow_settle_payment_link_capture($1,'plink_late','pay_late',25000,$2) as result`,
  [linkLateBooking, afterExpiry],
)).rows[0].result;
assert.equal(late.refund_required, true, 'provider capture after the hold remains refundable');
const [lateOrder] = (await db.query(
  `select status,payment_id,refund_status from public.studioflow_payment_orders where booking_id=$1`,
  [linkLateBooking],
)).rows;
assert.deepEqual(lateOrder, { status: 'refund_required', payment_id: 'pay_late', refund_status: 'required' });
// A duplicate settlement while the refund is queued or in flight must not
// rewrite the order/booking back into the captured lifecycle.
for (const refundState of ['refund_required', 'refunding']) {
  await db.query(`update public.studioflow_payment_orders set status=$2 where booking_id=$1`, [linkLateBooking, refundState]);
  const replay = (await db.query(
    `select public.studioflow_settle_payment_link_capture($1,'plink_late','pay_late',25000,$2) as result`,
    [linkLateBooking, afterExpiry],
  )).rows[0].result;
  assert.equal(replay.refund_required, true, `${refundState} link replay stays refundable`);
  assert.equal(replay.refund_status, refundState);
  const [refundOrder] = (await db.query(
    `select status,payment_id,refund_status,payment_link_status from public.studioflow_payment_orders where booking_id=$1`,
    [linkLateBooking],
  )).rows;
  assert.deepEqual(refundOrder, {
    status: refundState, payment_id: 'pay_late', refund_status: 'required', payment_link_status: 'paid',
  });
}
console.log('PASS: link-specific settlement is idempotent, honors in-hold captures, and preserves late/in-flight refunds.');

// Generic QR/web settlement keeps the legacy 3-arg contract and adds an
// opt-in capture-time path so browser-close discovery after hold expiry does
// not convert an on-time capture into a refund.
// Fixture inserts need owner context after the service-role link checks.
await db.exec('reset role');
const webBooking = '10000000-0000-4000-8000-0000000000d1';
await db.query(
  `insert into public.studioflow_bookings
     (id,owner_id,customer_id,stylist_id,status,starts_at,ends_at,hold_expires_at,payload)
   values ($1,$2,$3,'stylist-w','pending',now()+interval '4 days',now()+interval '4 days 1 hour',
     now()-interval '1 minute',jsonb_build_object('status','pending','servicePrice',1000))`,
  [webBooking, owner, customer],
);
await db.query(
  `insert into public.studioflow_payment_orders
     (booking_id,order_id,payment_id,amount_paise,currency,status)
   values ($1,'order_browserclose',null,25000,'INR','created')`,
  [webBooking],
);
const webCapturedAt = new Date(Date.now() - 2 * 60_000).toISOString();
const webSettled = (await db.query(
  `select public.studioflow_settle_payment_capture('order_browserclose','pay_browserclose',25000,$1) as result`,
  [webCapturedAt],
)).rows[0].result;
assert.equal(webSettled.paymentStatus, 'paid_deposit', 'in-hold web/QR capture is honored after the hold expired');
const [webOrder] = (await db.query(
  `select status,payment_id from public.studioflow_payment_orders where order_id='order_browserclose'`,
)).rows;
assert.deepEqual(webOrder, { status: 'captured', payment_id: 'pay_browserclose' });
const legacyThreeArg = (await db.query(
  `select public.studioflow_settle_payment('order_browserclose','pay_browserclose',25000) as result`,
)).rows[0].result;
assert.equal(legacyThreeArg.paymentStatus, 'paid_deposit', 'legacy three-argument settlement remains idempotent');
const webLateBooking = '10000000-0000-4000-8000-0000000000d2';
await db.query(
  `insert into public.studioflow_bookings
     (id,owner_id,customer_id,stylist_id,status,starts_at,ends_at,hold_expires_at,payload)
   values ($1,$2,$3,'stylist-w2','pending',now()+interval '5 days',now()+interval '5 days 1 hour',
     now()-interval '1 minute',jsonb_build_object('status','pending','servicePrice',1000))`,
  [webLateBooking, owner, customer],
);
await db.query(
  `insert into public.studioflow_payment_orders
     (booking_id,order_id,payment_id,amount_paise,currency,status)
   values ($1,'order_weblate',null,25000,'INR','created')`,
  [webLateBooking],
);
const webLate = (await db.query(
  `select public.studioflow_settle_payment_capture('order_weblate','pay_weblate',25000,$1) as result`,
  [new Date(Date.now() + 60_000).toISOString()],
)).rows[0].result;
assert.equal(webLate.refund_required, true, 'a web/QR capture after expiry remains refundable');
for (const refundState of ['refund_required', 'refunding', 'refunded', 'refund_failed']) {
  await db.query(`update public.studioflow_payment_orders set status=$1 where order_id='order_weblate'`, [refundState]);
  const replay = (await db.query(
    `select public.studioflow_settle_payment_capture('order_weblate','pay_weblate',25000,$1) as result`,
    [new Date(Date.now() - 60_000).toISOString()],
  )).rows[0].result;
  assert.equal(replay.refund_required, true, `${refundState} order cannot be resurrected`);
  assert.equal(replay.refund_status, refundState);
  const [refundOrder] = (await db.query(
    `select status,payment_id from public.studioflow_payment_orders where order_id='order_weblate'`,
  )).rows;
  assert.deepEqual(refundOrder, { status: refundState, payment_id: 'pay_weblate' });
}
console.log('PASS: generic capture-time settlement is backward compatible, honors in-hold captures, and preserves refund states.');

await db.close();

// ---------------------------------------------------------------------------
// Edge worker VM harness for discovery ordering + refund job isolation.
// ---------------------------------------------------------------------------
function loadPaymentsHandler(options = {}) {
  // Keep provider timestamps stable across asynchronous fetch and assertion.
  const providerNowSeconds = Math.floor(Date.now() / 1000);
  const state = {
    providerNowSeconds,
    rpc: [], fetch: [], updates: [],
    staleOrders: options.staleOrders || [],
    staleLinks: options.staleLinks || [],
    refundJobs: options.refundJobs || [],
    whatsappJobs: [...(options.whatsappJobs || [])],
  };
  const db = {
    from(table) {
      let op = 'select', columns = '', values, filters = [];
      const q = {
        select(c) { columns = String(c || ''); return q; },
        eq(k, v) { filters.push([k, v]); return q; },
        is(k, v) { filters.push([k, v]); return q; },
        not() { return q; },
        in() { return q; },
        lt() { return q; },
        lte() { return q; },
        order() { return q; },
        range() { return q; },
        limit() { return q; },
        insert(v) { op = 'insert'; values = v; return q; },
        update(v) { op = 'update'; values = v; return q; },
        maybeSingle() { return run(); },
        single() { return run(); },
        then(a, b) { return run().then(a, b); },
      };
      async function run() {
        state.from = state.from || [];
        state.from.push({ table, op, columns, filters, values });
              if (table === 'studioflow_payment_orders') {
          if (op === 'update') { state.updates.push(values); return { data: null, error: null }; }
          if (columns.includes('studioflow_bookings!inner')) {
            // Near-expiry scan: only fixtures carrying a booking hold within
            // the horizon should be returned here. The head/count query uses
            // a narrower column list than the data query.
            const source = columns.includes('payment_link_id') ? state.staleLinks : state.staleOrders;
            const rows = source.filter((row) => row.studioflow_bookings);
            if (columns.startsWith('order_id,studioflow_bookings')) return { count: rows.length, error: null };
            return { data: rows, error: null };
          }
          if (columns.startsWith('order_id') && columns.includes('payment_link_id')) {
            return { data: state.staleLinks.filter((row) => !row.studioflow_bookings), error: null };
          }
          if (columns.includes('created_at') && columns.includes('amount_paise')) {
            return { data: state.staleOrders.filter((row) => !row.studioflow_bookings), error: null };
          }
          if (columns === 'order_id') return { count: state.staleOrders.length, error: null };
          return { count: state.staleOrders.length, data: state.staleOrders, error: null };
        }
        if (table === 'studioflow_bookings') {
          return { data: { id: 'booking-a', owner_id: 'owner-a', customer_id: null, status: 'pending', payload: { servicePrice: 100 } }, error: null };
        }
        if (table === 'studioflow_whatsapp_payment_receipt_jobs' && op === 'update') {
          return { data: null, error: null };
        }
        throw new Error('Unexpected table ' + table);
      }
      return q;
    },
    async rpc(name, args) {
      state.rpc.push([name, args]);
      if (name === 'studioflow_claim_refunds') return { data: state.refundJobs, error: null };
      if (name === 'studioflow_payments_verify_worker') return { data: true, error: null };
      if (name === 'studioflow_claim_whatsapp_payment_receipts') {
        return { data: state.whatsappJobs.splice(0), error: null };
      }
      if (name === 'studioflow_expire_unpaid_holds') return { data: 0, error: null };
      if (name === 'studioflow_settle_payment_link_capture') {
        state.whatsappJobs.push({ booking_id: args.p_booking, payment_id: args.p_payment, attempts: 1 });
        return { data: { status: 'confirmed', paymentStatus: 'paid_deposit' }, error: null };
      }
      if (name === 'studioflow_settle_payment') {
        return { data: { status: 'confirmed', paymentStatus: 'paid_deposit' }, error: null };
      }
      if (name === 'studioflow_settle_payment_capture') {
        return { data: { status: 'confirmed', paymentStatus: 'paid_deposit' }, error: null };
      }
      if (name === 'studioflow_prepare_refund_request') {
        return { data: { amount_paise: 1000, idempotency_key: 'idem_' + args.p_order }, error: null };
      }
      if (name === 'studioflow_record_refund_event') return { data: { status: 'refunded', refundStatus: 'processed', refundedAmountPaise: 1000, remainingAmountPaise: 0 }, error: null };
      if (name === 'studioflow_note_refund_worker_failure') {
        state.updates.push({ status: 'refund_failed', orderId: args.p_order });
        return { data: { ok: true, order_id: args.p_order }, error: null };
      }
      if (name === 'studioflow_claim_booking_receipts') return { data: [], error: null };
      return { data: null, error: null };
    },
    auth: { admin: { getUserById: async () => ({ data: { user: { email: '' } } }) } },
  };
  const env = {
    SUPABASE_URL: 'https://test.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'test-only-service',
    RAZORPAY_KEY_ID: 'rzp_test_fixture',
    RAZORPAY_KEY_SECRET: 'fixture-secret',
    RAZORPAY_WEBHOOK_SECRET: 'fixture-webhook-secret',
  };
  let handler;
  const context = vm.createContext({
    Request, Response, URL, TextEncoder, TextDecoder, Uint8Array, AbortSignal,
    crypto: webcrypto, btoa, atob, console, Buffer,
    fetch: async (url) => {
      state.fetch.push(String(url));
      if (/\/payment_links\/plink_lost$/.test(String(url))) {
        return Response.json({
          id: 'plink_lost', status: 'paid', currency: 'INR', amount: 2500,
          amount_paid: 2500, notes: { studioflow_booking: 'booking-a' },
          paid_at: state.staleLinks[0]?.paid_at ?? (providerNowSeconds - 120),
          payments: [{ payment_id: 'pay_lost', status: 'captured', amount: 2500 }],
        });
      }
      if (/\/payments\/pay_lost$/.test(String(url))) {
        return Response.json({
          id: 'pay_lost', status: 'captured', currency: 'INR', amount: 2500, order_id: 'order_lost',
          created_at: providerNowSeconds - 3600,
          captured_at: state.staleLinks[0]?.payment_captured_at ?? (providerNowSeconds - 60),
        });
      }
      if (/\/orders\/order_qr\/payments$/.test(String(url))) {
        return Response.json({ items: [{ id: 'pay_qr', status: 'captured', currency: 'INR', amount: 2500 }] });
      }
      if (/\/payments\/qr_codes\/qr_1\/payments/.test(String(url))) {
        if (options.qrPayment) return Response.json({ items: [options.qrPayment] });
        return Response.json({ items: [{
          id: 'pay_qr', status: 'captured', currency: 'INR', amount: 2500,
          captured_at: providerNowSeconds - 120,
          created_at: providerNowSeconds - 180,
        }] });
      }
      if (/\/nexora-whatsapp-webhook$/.test(String(url))) return Response.json(options.whatsappReply || { sent: true });
      if (/\/payments\/pay_bad\/refund$/.test(String(url))) throw new Error('provider refund failed');
      if (/\/payments\/pay_good\/refund$/.test(String(url))) {
        return Response.json({ id: 'rfnd_good', payment_id: 'pay_good', amount: 1000, status: 'processed' });
      }
      if (/\/payments\/pay_good\/refunds/.test(String(url))) {
        return Response.json({ items: [{ id: 'rfnd_good', payment_id: 'pay_good', amount: 1000, status: 'processed' }] });
      }
      throw new Error('Unexpected fetch ' + url);
    },
    Deno: { env: { get: (key) => env[key] }, serve: (fn) => { handler = fn; } },
    createClient: () => db,
  });
  const entry = read('supabase/functions/studioflow-payments/index.ts');
  const sharedFiles = [
    ['../_shared/sessionProtection.ts', 'supabase/functions/_shared/sessionProtection.ts'],
    ['../_shared/browserCors.ts', 'supabase/functions/_shared/browserCors.ts'],
    ['./payment-security.ts', 'supabase/functions/studioflow-payments/payment-security.ts'],
    ['./payment-link-security.ts', 'supabase/functions/studioflow-payments/payment-link-security.ts'],
    ['./request-body.ts', 'supabase/functions/studioflow-payments/request-body.ts'],
    ['../_shared/boundedResponse.ts', 'supabase/functions/_shared/boundedResponse.ts'],
    ['../_shared/webhookSecurity.ts', 'supabase/functions/_shared/webhookSecurity.ts'],
    ['../_shared/safeLogger.ts', 'supabase/functions/_shared/safeLogger.ts'],
    ['../_shared/supabaseServiceKey.ts', 'supabase/functions/_shared/supabaseServiceKey.ts'],
  ].filter(([needle]) => entry.includes(needle)).map(([, file]) => read(file));
  // Email/receipt modules have their own suites; this worker-focused harness
  // stubs them so reconciliation, ordering and refund isolation stay isolated.
  const stubs = `
    const sendBookingReceipts = async () => 0;
    const paymentReceiptTemplate = () => ({});
    const sendTransactionalEmail = async () => ({ success: true });
  `;
  const source = (sharedFiles.join('\n') + '\n' + stubs + '\n' + entry)
    .replace(/^import .*from .*;\s*$/mg, '')
    .replace(/^export /mg, '');
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  vm.runInContext(js, context);
  return { handler, state };
}

const workerCall = (handler, body) => handler(new Request('https://test.invalid', {
  method: 'POST',
  headers: { authorization: 'Bearer test-only-service', 'content-type': 'application/json' },
  body: JSON.stringify(body),
}));

// Lost payment_link.paid webhook: reconciliation finds the paid link, uses the
// link-specific settlement RPC. The next worker tick drains the receipt.
{
  // Pin the provider timestamp once so the assertion cannot drift across a
  // second boundary between handler creation and the check (deterministic).
  const linkPaidAtSec = Math.floor(Date.now() / 1000) - 120;
  const { handler, state } = loadPaymentsHandler({
    staleLinks: [{
      order_id: 'wa_link_plink_lost', booking_id: 'booking-a', payment_link_id: 'plink_lost',
      payment_link_status: 'created', amount_paise: 2500, created_at: new Date(Date.now() - 20 * 60_000).toISOString(),
      paid_at: linkPaidAtSec,
    }],
  });
  const response = await workerCall(handler, { action: 'workerTick' });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.stale.linksSettled, 1);
  const linkSettle = state.rpc.find(([name]) => name === 'studioflow_settle_payment_link_capture');
  assert.ok(linkSettle, 'lost Payment Link webhook must settle through the link-specific RPC');
  assert.equal(linkSettle[1].p_payment_link, 'plink_lost');
  assert.equal(linkSettle[1].p_payment, 'pay_lost');
  assert.equal(linkSettle[1].p_amount, 2500);
  const expectedPaidAt = new Date(linkPaidAtSec * 1000).toISOString();
  assert.equal(linkSettle[1].p_captured_at, expectedPaidAt,
    'Payment Link paid_at takes precedence over payment captured_at/created_at');
  assert.ok(!state.rpc.some(([name]) => name === 'studioflow_settle_payment'), 'Payment Link recovery must not use the generic settle RPC');
  assert.ok(!state.fetch.some((url) => /nexora-whatsapp-webhook$/.test(url)),
    'payment settlement does not block on a WhatsApp send');
  assert.deepEqual(state.whatsappJobs,[{ booking_id:'booking-a', payment_id:'pay_lost', attempts:1 }]);
  const rpcOrder = state.rpc.map(([name]) => name);
  assert.ok(rpcOrder.indexOf('studioflow_settle_payment_link_capture') < rpcOrder.indexOf('studioflow_expire_unpaid_holds'),
    'reconciliation must run before hold expiry');
  assert.ok(rpcOrder.indexOf('studioflow_claim_refunds') > rpcOrder.indexOf('studioflow_expire_unpaid_holds'),
    'refund processing runs after hold expiry');
  assert.ok(state.from.some((entry) => entry.columns.includes('created_at')), 'health work runs in the same tick');
  state.staleLinks=[];
  assert.equal((await workerCall(handler,{ action:'workerTick' })).status,200);
  assert.ok(state.fetch.some((url) => /nexora-whatsapp-webhook$/.test(url)), 'the next worker tick sends the queued receipt');
  assert.ok(state.from.some(entry=>entry.table==='studioflow_whatsapp_payment_receipt_jobs'
    && entry.values?.status==='accepted'), 'only a positive send acknowledgement is accepted');
  console.log('PASS: lost Payment Link recovery settles before hold expiry; the next worker tick delivers its queued receipt.');
}

{
  const {handler,state}=loadPaymentsHandler({
    whatsappJobs:[{booking_id:'booking-a',payment_id:'pay_lost',attempts:1}],
    whatsappReply:{sent:false,reason:'salon_sender_not_connected'},
  });
  assert.equal((await workerCall(handler,{action:'workerTick'})).status,200);
  const update=state.from.find(entry=>entry.table==='studioflow_whatsapp_payment_receipt_jobs'&&entry.op==='update');
  assert.equal(update?.values.status,'pending','HTTP 200 with sent=false keeps a recoverable receipt pending');
  assert.equal(update?.values.last_error_code,'salon_sender_not_connected');
}
// Browser-close capture discovery: a stale QR order is discovered and settled
// before hold expiry, so the worker does not refund an on-time capture.
{
  const qrCapturedSec = Math.floor(Date.now() / 1000) - 120;
  const { handler, state } = loadPaymentsHandler({
    qrPayment: { id: 'pay_qr', status: 'captured', currency: 'INR', amount: 2500, captured_at: qrCapturedSec, created_at: qrCapturedSec - 60 },
    staleOrders: [{
      order_id: 'qr_1', booking_id: 'booking-a', amount_paise: 2500,
      created_at: new Date(Date.now() - 20 * 60_000).toISOString(),
    }],
  });
  const response = await workerCall(handler, { action: 'workerTick' });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.stale.settled, 1);
  assert.ok(state.rpc.some(([name]) => name === 'studioflow_settle_payment_capture'),
    'QR capture is settled through the timestamp-aware settlement RPC');
  const qrSettle = state.rpc.find(([name]) => name === 'studioflow_settle_payment_capture');
  assert.equal(qrSettle[1].p_captured_at, new Date(qrCapturedSec * 1000).toISOString(),
    'QR captured_at is used, not the earlier payment created_at');
  const rpcOrder = state.rpc.map(([name]) => name);
  assert.ok(rpcOrder.indexOf('studioflow_settle_payment_capture') < rpcOrder.indexOf('studioflow_expire_unpaid_holds'),
    'capture discovery must precede hold expiry');
  console.log('PASS: browser-close QR capture is settled before hold expiry.');
}

// No provider capture timestamp: preserve the legacy hold-expiry decision by
// passing null, never a payment created_at proxy.
{
  const { handler, state } = loadPaymentsHandler({
    qrPayment: {
      id: 'pay_qr', status: 'captured', currency: 'INR', amount: 2500,
      created_at: Math.floor(Date.now() / 1000) - 120,
    },
    staleOrders: [{
      order_id: 'qr_1', booking_id: 'booking-a', amount_paise: 2500,
      created_at: new Date(Date.now() - 20 * 60_000).toISOString(),
    }],
  });
  const response = await workerCall(handler, { action: 'workerTick' });
  assert.equal(response.status, 200);
  const qrSettle = state.rpc.find(([name]) => name === 'studioflow_settle_payment_capture');
  assert.ok(qrSettle, 'captured QR payment is still settled');
  assert.equal(qrSettle[1].p_captured_at, null,
    'missing captured_at passes null rather than substituting created_at');
  console.log('PASS: missing provider capture timestamps fail closed to legacy hold expiry.');
}

// Near-expiry discovery: an order created late in the booking hold is younger
// than the 15-minute stale cutoff, but its booking expires before it can ever
// become stale. The worker must scan the expiring hold and settle on time.
{
  const { handler, state } = loadPaymentsHandler({
    staleOrders: [],
    staleLinks: [{
      order_id: 'wa_link_plink_lost', booking_id: 'booking-a', payment_link_id: 'plink_lost',
      payment_link_status: 'created', amount_paise: 2500,
      created_at: new Date(Date.now() - 14 * 60_000).toISOString(),
      studioflow_bookings: { status: 'pending', hold_expires_at: new Date(Date.now() + 60_000).toISOString() },
    }],
  });
  const response = await workerCall(handler, { action: 'workerTick' });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.stale.linksSettled, 1,
    'a created Payment Link whose hold expires within five minutes is discovered before expiry');
  assert.ok(state.rpc.some(([name]) => name === 'studioflow_settle_payment_link_capture'));
  console.log('PASS: near-expiry Payment Link holds are reconciled before the stale-age cutoff.');
}

// The same near-expiry discovery applies to browser-closed web/QR orders, and
// an order present in both scans must only be settled once per tick.
{
  const nearExpiry = {
    order_id: 'qr_1', booking_id: 'booking-a', amount_paise: 2500,
    created_at: new Date(Date.now() - 14 * 60_000).toISOString(),
    studioflow_bookings: { status: 'pending', hold_expires_at: new Date(Date.now() + 60_000).toISOString() },
  };
  const { handler, state } = loadPaymentsHandler({ staleOrders: [nearExpiry] });
  const response = await workerCall(handler, { action: 'workerTick' });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.stale.settled, 1, 'near-expiry web/QR order is discovered before the hold expires');
  const settlements = state.rpc.filter(([name]) => name === 'studioflow_settle_payment_capture');
  assert.equal(settlements.length, 1, 'an order seen by both scans is settled only once');
  console.log('PASS: near-expiry web/QR discovery is timely and deduplicated.');
}

// A malformed preferred timestamp must fall through to a valid captured_at;
// valid provider capture timestamps must never come from payment created_at.
{
  const paymentCapturedAt = Math.floor(Date.now() / 1000) - 60;
  const { handler, state } = loadPaymentsHandler({
    staleLinks: [{
      order_id: 'wa_link_plink_lost', booking_id: 'booking-a', payment_link_id: 'plink_lost',
      payment_link_status: 'created', amount_paise: 2500, created_at: new Date(Date.now() - 20 * 60_000).toISOString(),
      paid_at: 'not-a-timestamp',
      payment_captured_at: paymentCapturedAt,
    }],
  });
  const response = await workerCall(handler, { action: 'workerTick' });
  assert.equal(response.status, 200);
  const linkSettle = state.rpc.find(([name]) => name === 'studioflow_settle_payment_link_capture');
  assert.equal(linkSettle[1].p_captured_at, new Date(paymentCapturedAt * 1000).toISOString(),
    'malformed paid_at falls through to payment captured_at');
  console.log('PASS: malformed preferred provider timestamps fall through safely.');
}

// Poison refund job: one failure must not abort later jobs or health work.
{
  const { handler, state } = loadPaymentsHandler({
    refundJobs: [
      { order_id: 'order_bad', payment_id: 'pay_bad', amount_paise: 1000 },
      { order_id: 'order_good', payment_id: 'pay_good', amount_paise: 1000 },
    ],
  });
  const response = await workerCall(handler, { action: 'workerTick' });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.processed, 2);
  assert.equal(body.failed, 1);
  assert.ok(body.results.some((r) => r.refundError && r.orderId === 'order_bad'));
  assert.ok(state.rpc.some(([name, args]) => name === 'studioflow_prepare_refund_request' && args.p_order === 'order_good'),
    'the healthy refund job still runs after a failure');
  assert.ok(state.rpc.some(([name]) => name === 'studioflow_payment_orders' || name === 'studioflow_claim_refunds'),
    'later worker phases continue after a failed refund');
  assert.ok(state.rpc.some(([name, args]) => name === 'studioflow_note_refund_worker_failure' && args.p_order === 'order_bad'),
    'the failed job is demoted through the retry-budget RPC');
  assert.ok(state.updates.some((u) => u.status === 'refund_failed'),
    'the failed job is moved to retryable refund_failed state');
  assert.ok(!state.updates.some((u) => u.status === 'refund_failed' && u.orderId === 'order_good'),
    'the healthy job is not marked failed');
  assert.ok(body.health, 'payment health still runs after a failed refund');
  console.log('PASS: one failed refund job is isolated; later jobs, reconciliation, and health continue.');
}

console.log('\nAll payment recovery checks passed.');
