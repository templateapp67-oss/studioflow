import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { transform } from 'esbuild';

const sql = path => readFile(path, 'utf8');
const db = new PGlite();
const customer = '10000000-0000-4000-8000-000000000001';
const owner = '10000000-0000-4000-8000-000000000002';
const online = '10000000-0000-4000-8000-000000000003';
const venue = '10000000-0000-4000-8000-000000000004';
const late = '10000000-0000-4000-8000-000000000005';
const legacy = '10000000-0000-4000-8000-000000000006';
const sixHundred = '10000000-0000-4000-8000-000000000007';
const freeCoupon = '10000000-0000-4000-8000-000000000008';
const row = async (query, parameters = []) => (await db.query(query, parameters)).rows[0]?.result;
const prepare = (id, method, consent, who = customer) => row(
  'select public.studioflow_prepare_web_checkout($1,$2,$3,$4,$5) as result',
  [id, who, 'customer@example.invalid', method, consent]);

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to anon, authenticated, service_role;
    create schema studioflow_private;
    create publication supabase_realtime;
    create table public.studioflow_accounts (id uuid primary key);
    create table public.studioflow_websites (id uuid primary key);
    create table public.studioflow_bookings (
      id uuid primary key, owner_id uuid, customer_id uuid, stylist_id text, status text,
      branch_id uuid, starts_at timestamptz, ends_at timestamptz, hold_expires_at timestamptz, payload jsonb
    );
  `);
  await db.exec(await sql('backend/studioflow-payments-realtime.sql'));
  await db.exec(await sql('supabase/migrations/20261127143000_studioflow_web_checkout_receipts.sql'));
  await db.exec(await sql('supabase/migrations/20261128120000_studioflow_web_checkout_advance_deposit.sql'));

  for (const [id, stylist, price] of [
    [online, 'one', 1080.25],
    [venue, 'two', 1080.25],
    [late, 'three', 1080.25],
    [legacy, 'four', 1080.25],
    [sixHundred, 'five', 600],
  ]) {
    await db.query(`insert into public.studioflow_bookings
      (id, owner_id, customer_id, stylist_id, status, starts_at, ends_at, hold_expires_at, payload) values
      ($1,$2,$3,$4,'pending',now()+interval '1 day',now()+interval '25 hours',now()+interval '15 minutes',$5)`,
    [id, owner, customer, stylist, JSON.stringify({
      id, clientName: 'Customer', clientPhone: '+91 9876543210', serviceName: '<Hair & Spa>',
      servicePrice: price, date: '2026-11-28', time: '14:30', paymentStatus: 'pay_at_salon', amountPaid: 0,
    })]);
  }
  await assert.rejects(prepare(online, 'online', true, owner), /Booking not found/);
  await db.exec('set role authenticated');
  await assert.rejects(prepare(online, 'online', true), /permission denied/);
  await db.exec('reset role');
  await prepare(online, 'online', true);
  await assert.rejects(prepare(online, 'venue', true), /method is locked/);
  const register = (id, order, amount) => row('select public.studioflow_register_web_advance_payment($1,$2,$3) as result', [id, order, amount]);
  const registerCompat = (id, order, amount) => row('select public.studioflow_register_full_web_payment($1,$2,$3) as result', [id, order, amount]);
  const settle = (order, payment, amount) => row('select public.studioflow_settle_payment($1,$2,$3) as result', [order, payment, amount]);
  await assert.rejects(register(online, 'order_qa1', 108025), /25% advance deposit amount/);
  await assert.rejects(registerCompat(online, 'order_qa1', 108025), /25% advance deposit amount/);
  await assert.rejects(row("select public.studioflow_register_payment($1,'qr_qa',27007) as result", [online]), /does not match/);
  await assert.rejects(db.query("update public.studioflow_bookings set status='confirmed' where id=$1", [online]), /verified 25% advance payment/);
  assert.equal((await register(online, 'order_qa1', 27007)).order_id, 'order_qa1');
  assert.equal((await registerCompat(online, 'order_qa2', 27007)).order_id, 'order_qa1');
  await assert.rejects(settle('order_qa1', 'pay_qa', 27006), /does not match/);
  const paid = await settle('order_qa1', 'pay_qa', 27007);
  assert.equal(paid.paymentStatus, 'paid_deposit');
  assert.equal(paid.amountPaid, 270.07);
  assert.equal(paid.advancePaid, 270.07);
  assert.equal(paid.remainingAmount, 810.18);
  assert.equal(paid.razorpay_payment_id, 'pay_qa');
  assert.equal(paid.razorpay_order_id, 'order_qa1');
  assert.deepEqual(await settle('order_qa1', 'pay_qa', 27007), paid);
  assert.deepEqual(await prepare(online, 'online', true), paid);

  // Verify exact ₹600 -> ₹150 advance (15000 paise) + ₹450 salon balance + SQL columns.
  await prepare(sixHundred, 'online', false);
  await assert.rejects(register(sixHundred, 'order_600full', 60000), /25% advance deposit amount/);
  assert.equal((await register(sixHundred, 'order_600adv', 15000)).amount_paise, 15000);
  const settled600 = await settle('order_600adv', 'pay_600adv', 15000);
  assert.equal(settled600.paymentStatus, 'paid_deposit');
  assert.equal(settled600.totalAmount, 600);
  assert.equal(settled600.advancePaid, 150);
  assert.equal(settled600.paidAmount, 150);
  assert.equal(settled600.amountPaid, 150);
  assert.equal(settled600.remainingAmount, 450);
  const { rows: [cols600] } = await db.query(
    `select total_amount::numeric::float8 as total_amount,
            advance_paid::numeric::float8 as advance_paid,
            paid_amount::numeric::float8 as paid_amount,
            remaining_amount::numeric::float8 as remaining_amount,
            payment_status
       from public.studioflow_bookings where id = $1`,
    [sixHundred],
  );
  assert.deepEqual(cols600, {
    total_amount: 600,
    advance_paid: 150,
    paid_amount: 150,
    remaining_amount: 450,
    payment_status: 'partial_paid',
  });

  // Customer cannot settle their own remaining salon balance; salon owner can mark ₹450 paid in-store.
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [customer]);
  await db.exec('set role authenticated');
  await assert.rejects(
    row("select public.studioflow_collect_balance($1, 'cash', 450) as result", [sixHundred]),
    /Booking unavailable/,
  );
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [owner]);
  const balanceSettled600 = await row("select public.studioflow_collect_balance($1, 'cash', 450) as result", [sixHundred]);
  assert.equal(balanceSettled600.paymentStatus, 'paid_full');
  assert.equal(balanceSettled600.amountPaid, 600);
  assert.equal(balanceSettled600.remainingAmount, 0);
  await db.exec('reset role');
  const { rows: [cols600PaidFull] } = await db.query(
    `select total_amount::numeric::float8 as total_amount,
            advance_paid::numeric::float8 as advance_paid,
            paid_amount::numeric::float8 as paid_amount,
            remaining_amount::numeric::float8 as remaining_amount,
            payment_status
       from public.studioflow_bookings where id = $1`,
    [sixHundred],
  );
  assert.deepEqual(cols600PaidFull, {
    total_amount: 600,
    advance_paid: 150,
    paid_amount: 600,
    remaining_amount: 0,
    payment_status: 'paid_full',
  });

  // 100%-discount coupon booking (₹0 payable) confirms directly without creating a 0-paise Razorpay order.
  await db.query(
    `insert into public.studioflow_bookings
      (id, owner_id, customer_id, stylist_id, status, starts_at, ends_at, hold_expires_at, payload) values
      ($1,$2,$3,'six','pending',now()+interval '1 day',now()+interval '25 hours',now()+interval '15 minutes',$4)`,
    [freeCoupon, owner, customer, JSON.stringify({
      id: freeCoupon, clientName: 'Customer', clientPhone: '+91 9876543210', serviceName: 'Complimentary Hair Spa',
      originalPrice: 800, discountAmount: 800, servicePrice: 0, coupon: { code: 'FREE100' },
      date: '2026-11-28', time: '16:00', paymentStatus: 'pay_at_salon', amountPaid: 0,
    })],
  );
  const freeConfirmed = await prepare(freeCoupon, 'online', false);
  assert.equal(freeConfirmed.status, 'confirmed');
  assert.equal(freeConfirmed.paymentStatus, 'paid_full');
  assert.equal(freeConfirmed.amountPaid, 0);
  assert.equal(freeConfirmed.remainingAmount, 0);
  assert.equal(await row('select count(*)::int as result from public.studioflow_payment_orders where booking_id=$1', [freeCoupon]), 0);
  const { rows: [colsFree] } = await db.query(
    'select payment_status, total_amount::numeric::float8 as total_amount, paid_amount::numeric::float8 as paid_amount, remaining_amount::numeric::float8 as remaining_amount from public.studioflow_bookings where id = $1',
    [freeCoupon],
  );
  assert.deepEqual(colsFree, { payment_status: 'paid_full', total_amount: 0, paid_amount: 0, remaining_amount: 0 });

  const cash = await prepare(venue, 'venue', false);
  assert.equal(cash.status, 'confirmed');
  assert.equal(cash.paymentStatus, 'pay_at_salon');
  assert.equal(cash.amountPaid, 0);
  assert.equal(cash.remainingAmount, 1080.25);
  const { rows: [colsVenue] } = await db.query(
    'select payment_status, advance_paid::numeric::float8 as advance_paid, remaining_amount::numeric::float8 as remaining_amount from public.studioflow_bookings where id = $1',
    [venue],
  );
  assert.deepEqual(colsVenue, { payment_status: 'pay_at_salon', advance_paid: 0, remaining_amount: 1080.25 });
  assert.equal(await row('select count(*)::int as result from public.studioflow_payment_orders where booking_id=$1', [venue]), 0);
  await prepare(late, 'online', true);
  await register(late, 'order_late', 27007);
  await db.query("update public.studioflow_bookings set hold_expires_at=now()-interval '1 second' where id=$1", [late]);
  assert.equal((await settle('order_late', 'pay_late', 27007)).refund_required, true);
  await row("select public.studioflow_register_payment($1,'order_legacy',27007) as result", [legacy]);
  assert.equal((await settle('order_legacy', 'pay_legacy', 27007)).paymentStatus, 'paid_deposit');
  assert.equal(await row('select count(*)::int as result from public.studioflow_booking_receipts'), 9);

  const source = await sql('supabase/functions/studioflow-payments/booking-receipts.ts');
  const { code } = await transform(source, { loader: 'ts', format: 'esm' });
  const { sendBookingReceipts } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
  const facade = {
    async rpc(_name, { p_booking }) {
      return { data: (await db.query('select * from public.studioflow_claim_booking_receipts($1)', [p_booking])).rows };
    },
    from(table) {
      assert.ok(['studioflow_booking_receipts', 'studioflow_bookings', 'studioflow_customer_marketing_preferences', 'studioflow_owner_contact_notes'].includes(table));
      let values;
      const ids = {};
      let operation = 'update';
      const chain = {
        select() { operation = 'select'; return chain; },
        maybeSingle() { return Promise.resolve({ data: table === 'studioflow_bookings' ? { status: 'confirmed', slot_revision: 1, slot_pass_code: 'NX-123456', starts_at: '2099-01-01T10:00:00Z', web_receipt_whatsapp: true, owner_id: 'owner', customer_id: 'customer' } : { whatsapp_opt_in: true, do_not_contact: false }, error: null }); },
        update(value) { values = value; operation = 'update'; return chain; },
        eq(name, value) { ids[name] = value; return chain; },
        async then(resolve) {
          await db.query(`update public.studioflow_booking_receipts set status=$1, provider_message_id=$2, next_attempt_at=$3
            where booking_id=$4 and channel=$5 and status=$6 and attempts=$7`,
          [values.status, values.provider_message_id, values.next_attempt_at, ids.booking_id, ids.channel, ids.status, ids.attempts]);
          resolve({ error: null });
        },
      };
      return chain;
    },
  };
  const deliveries = [];
  globalThis.fetch = async (url, request) => {
    deliveries.push({ url, headers: request.headers, body: JSON.parse(request.body) });
    return Response.json(url.includes('resend') ? { id: 'email_' + deliveries.length } : { messages: [{ id: 'wamid_fixture' }] });
  };
  const settings = {
    BOOKING_RAZORPAY_MODE: 'test', BOOKING_ADMIN_EMAIL: 'admin@example.invalid',
    BOOKING_TEST_EMAIL_RECIPIENTS: 'customer@example.invalid,admin@example.invalid', BOOKING_TEST_WHATSAPP_RECIPIENTS: '919876543210',
    EMAIL_API_KEY: 'fixture', RESEND_FROM_EMAIL: 'Nexora <booking@example.invalid>',
    WHATSAPP_API_TOKEN: 'fixture', BOOKING_WHATSAPP_PHONE_NUMBER_ID: '12345',
    BOOKING_WHATSAPP_GRAPH_VERSION: 'v25.0', BOOKING_WHATSAPP_TEMPLATE: 'fixture_receipt',
  };
  await sendBookingReceipts(facade, key => settings[key] ?? '', online);
  await sendBookingReceipts(facade, key => settings[key] ?? '', online);
  assert.equal(deliveries.length, 3);
  const emails = deliveries.filter(item => item.url.includes('resend'));
  assert.deepEqual(emails.map(item => item.body.to).sort(), ['admin@example.invalid', 'customer@example.invalid']);
  assert.ok(emails.every(item =>
    item.body.html.includes('&lt;Hair &amp; Spa&gt;') &&
    item.body.html.includes('INR 1080.25') &&
    item.body.html.includes('INR 270.07') &&
    item.body.html.includes('INR 810.18') &&
    item.body.html.includes('pay_qa')));
  assert.equal(new Set(emails.map(item => item.headers['Idempotency-Key'])).size, 2);
  const whatsapp = deliveries.find(item => item.url.includes('facebook.com'));
  assert.equal(whatsapp.body.to, '919876543210');
  assert.equal(whatsapp.body.template.components[0].parameters.length, 5);
  assert.match(whatsapp.body.template.components[0].parameters[3].text, /INR 270\.07.*INR 1080\.25/);
  assert.match(whatsapp.body.template.components[0].parameters[4].text, /pay_qa.*Balance due at salon: INR 810\.18/);
  assert.equal(await row("select count(*)::int as result from public.studioflow_booking_receipts where status='accepted' and provider_message_id is not null"), 3);
  console.log('PASS: isolated PostgreSQL 25% advance deposit, ₹600 -> ₹150/₹450 partial_paid breakdown, duplicate settlement, checkout access guards, venue, expired hold, legacy advance, and three mocked receipt deliveries.');
} finally {
  await db.close();
}
