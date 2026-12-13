import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { build } from 'esbuild';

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
const noEmail = '10000000-0000-4000-8000-000000000009';
const invalidEmail = '10000000-0000-4000-8000-00000000000a';
const row = async (query, parameters = []) => (await db.query(query, parameters)).rows[0]?.result;
const prepare = (id, method, consent, who = customer, email = 'customer@example.invalid') => row(
  'select public.studioflow_prepare_web_checkout($1,$2,$3,$4,$5) as result',
  [id, who, email, method, consent]);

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
    create table public.studioflow_websites (id uuid primary key, owner_id uuid, content jsonb);
    create table public.studioflow_bookings (
      id uuid primary key, owner_id uuid, customer_id uuid, stylist_id text, status text,
      branch_id uuid, starts_at timestamptz, ends_at timestamptz, hold_expires_at timestamptz,
      created_at timestamptz not null default now(), payload jsonb,
      booking_reference text, slot_pass_code text, slot_revision integer not null default 1
    );
  `);
  await db.exec(await sql('backend/studioflow-payments-realtime.sql'));
  await db.exec(await sql('supabase/migrations/20261127143000_studioflow_web_checkout_receipts.sql'));
  await db.exec(await sql('supabase/migrations/20261128120000_studioflow_web_checkout_advance_deposit.sql'));
  // The fast customer flow may omit receipt email after Supabase phone OTP.
  // Exercise the exact forward migration in this isolated database before
  // asserting the checkout contract and its service_role-only execution.
  await db.exec(await sql('supabase/migrations/20261211000100_customer_booking_optional_receipt_email.sql'));
  // Phase 05: transactional outbox (sendTransactionalEmail) + skip_reason /
  // skipped receipts state and the non-web confirmation enqueue trigger.
  await db.exec(await sql('supabase/migrations/20261127140000_studioflow_resend_transactional_email.sql'));
  await db.exec(await sql('supabase/migrations/20261208040000_studioflow_auto_booking_confirmation_email.sql'));
  // Bounded-retry delivery states written by the receipt worker (accepted_at,
  // last_error_code, last_attempt_at) from the additive coverage migration.
  await db.exec("alter table public.studioflow_booking_receipts add column if not exists last_attempt_at timestamptz, add column if not exists accepted_at timestamptz, add column if not exists last_error_code text");
  // Published salon content the Phase 05 template renders (name, address,
  // cancellation policy, support contact).
  await db.query(
    `insert into public.studioflow_websites (id, owner_id, content) values ($1, $2, $3)`,
    ['20000000-0000-4000-8000-000000000001', owner, JSON.stringify({
      profile: { businessName: 'Glow Studio', address: '12 Park Street', city: 'Jaipur', phone: '+91 98765 43210' },
      policies: { cancellation: 'Free cancellation up to 24 hours before the appointment.' },
      branding: { supportEmail: 'support@glow.example' },
    })],
  );

  for (const [id, stylist, price] of [
    [online, 'one', 1080.25],
    [venue, 'two', 1080.25],
    [late, 'three', 1080.25],
    [legacy, 'four', 1080.25],
    [sixHundred, 'five', 600],
    [noEmail, 'no-email-fixture', 350],
    [invalidEmail, 'invalid-email-fixture', 350],
  ]) {
    await db.query(`insert into public.studioflow_bookings
      (id, owner_id, customer_id, stylist_id, status, starts_at, ends_at, hold_expires_at, payload) values
      ($1,$2,$3,$4,'pending',now()+interval '1 day',now()+interval '25 hours',now()+interval '15 minutes',$5)`,
    [id, owner, customer, stylist, JSON.stringify({
      id, clientName: 'Customer', clientPhone: '+91 9876543210', serviceName: '<Hair & Spa>',
      servicePrice: price, date: '2026-11-28', time: '14:30', paymentStatus: 'pay_at_salon', amountPaid: 0,
    })]);
  }
  // Replacing the function must retain the original executable boundary:
  // only service_role can call the SECURITY DEFINER checkout preparation RPC.
  const privileges = await db.query(`
    select
      has_function_privilege('anon', 'public.studioflow_prepare_web_checkout(uuid, uuid, text, text, boolean)', 'EXECUTE') as anon,
      has_function_privilege('authenticated', 'public.studioflow_prepare_web_checkout(uuid, uuid, text, text, boolean)', 'EXECUTE') as authenticated,
      has_function_privilege('service_role', 'public.studioflow_prepare_web_checkout(uuid, uuid, text, text, boolean)', 'EXECUTE') as service_role
  `);
  assert.deepEqual(privileges.rows[0], { anon: false, authenticated: false, service_role: true });
  assert.ok(await db.query(`select 'public.studioflow_prepare_web_checkout(uuid, uuid, text, text, boolean)'::regprocedure`));
  await assert.rejects(prepare(online, 'online', true, owner), /Booking not found/);
  await db.exec('set role authenticated');
  await assert.rejects(prepare(online, 'online', true), /permission denied/);
  await db.exec('reset role');
  await prepare(online, 'online', true);
  await assert.rejects(prepare(online, 'venue', true), /method is locked/);

  // Email is now genuinely optional, but a supplied address remains validated.
  await assert.rejects(prepare(invalidEmail, 'online', false, customer, 'not-an-email'), /valid receipt email/);
  const preparedWithoutEmail = await prepare(noEmail, 'online', false, customer, null);
  assert.equal(preparedWithoutEmail.status, 'pending');
  assert.equal(preparedWithoutEmail.clientEmail, undefined, 'no empty or placeholder receipt email is written');
  const { rows: [noEmailRow] } = await db.query(
    `select payload ? 'clientEmail' as has_email, web_checkout_method, status
       from public.studioflow_bookings where id = $1`, [noEmail]);
  assert.deepEqual(noEmailRow, { has_email: false, web_checkout_method: 'online', status: 'pending' });
  assert.deepEqual(await prepare(noEmail, 'online', false, customer, null), preparedWithoutEmail,
    'retrying checkout with no receipt email is idempotent');
  assert.equal(await row('select count(*)::int as result from public.studioflow_payment_orders where booking_id=$1', [noEmail]), 0,
    'preparing a booking without email does not create a payment order');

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
  // Phase 05: the four web-checkout bookings keep their 9 web receipts, and the
  // legacy booking (no web_checkout_method) now enqueues one customer_email row.
  assert.equal(await row('select count(*)::int as result from public.studioflow_booking_receipts'), 10);
  const { rows: [legacyReceipt] } = await db.query(
    "select channel, status from public.studioflow_booking_receipts where booking_id=$1", [legacy]);
  assert.deepEqual(legacyReceipt, { channel: 'customer_email', status: 'pending' });
  assert.equal(
    await row("select count(*)::int as result from public.studioflow_booking_receipts where booking_id=$1 and channel<>'customer_email'", [legacy]),
    0,
    'non-web bookings enqueue the customer confirmation only',
  );

  // Phase 05: the receipts worker now imports the shared outbox + confirmation
  // template modules through relative .ts paths, so the harness bundles the
  // entry (esbuild resolves the whole graph) instead of transforming one file.
  const bundle = await build({
    stdin: {
      contents: "export { sendBookingReceipts } from './supabase/functions/studioflow-payments/booking-receipts.ts';",
      resolveDir: '.',
      loader: 'ts',
      sourcefile: 'booking-receipts-harness.ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
  });
  const { sendBookingReceipts } = await import(
    'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64')
  );
  const facade = {
    // Route by function name: the receipts claim returns rows, the transactional
    // outbox claim/mark functions return a single jsonb result column.
    async rpc(name, args) {
      try {
        if (name === 'studioflow_reconcile_booking_confirmation_receipts') {
          const { rows } = await db.query(
            'select public.studioflow_reconcile_booking_confirmation_receipts($1) as result',
            [args.p_limit ?? 100]);
          return { data: rows[0]?.result ?? 0, error: null };
        }
        if (name === 'studioflow_claim_booking_receipts') {
          const { rows } = await db.query(
            'select * from public.studioflow_claim_booking_receipts($1)', [args.p_booking ?? null]);
          return { data: rows, error: null };
        }
        if (name === 'studioflow_claim_booking_lifecycle_deliveries') return { data: [], error: null };
        if (name === 'studioflow_email_claim') {
          const { rows } = await db.query(
            'select public.studioflow_email_claim($1,$2,$3,$4,$5,$6) as result',
            [args.p_event_key, args.p_kind, args.p_recipient_email,
              JSON.stringify(args.p_email_payload ?? {}), args.p_booking_id ?? null,
              args.p_payment_id ?? null]);
          return { data: rows[0]?.result ?? null, error: null };
        }
        if (name === 'studioflow_email_mark_sent') {
          const { rows } = await db.query(
            'select public.studioflow_email_mark_sent($1,$2) as result',
            [args.p_event_key, args.p_resend_email_id ?? null]);
          return { data: rows[0]?.result ?? null, error: null };
        }
        if (name === 'studioflow_email_mark_failed') {
          const { rows } = await db.query(
            'select public.studioflow_email_mark_failed($1,$2,$3) as result',
            [args.p_event_key, args.p_error_code ?? null, args.p_retryable ?? false]);
          return { data: rows[0]?.result ?? null, error: null };
        }
        throw new Error(`Unexpected rpc ${name}`);
      } catch (error) {
        return { data: null, error: { message: error.message } };
      }
    },
    from(table) {
      assert.ok(
        ['studioflow_booking_receipts', 'studioflow_bookings', 'studioflow_websites', 'branches',
          'studioflow_transactional_email_outbox', 'studioflow_email_suppressions'].includes(table),
        `unexpected table ${table}`,
      );
      const state = { mode: 'select', columns: '*', values: null, filters: [] };
      const where = () => state.filters.map(([name], index) => `${name}=$${index + 1}`).join(' and ');
      const params = () => state.filters.map(([, value]) => value);
      const chain = {
        select(columns = '*') {
          assert.match(columns, /^[a-z_,\s]+$/i, `unexpected select columns ${columns}`);
          state.columns = columns;
          return chain;
        },
        update(values) { state.mode = 'update'; state.values = values; return chain; },
        eq(name, value) {
          assert.match(name, /^[a-z_][a-z0-9_]*$/i, `unexpected filter ${name}`);
          state.filters.push([name, value]);
          return chain;
        },
        async maybeSingle() {
          assert.equal(state.mode, 'select');
          const { rows } = await db.query(
            `select ${state.columns} from public.${table} where ${where()} limit 1`, params());
          return { data: rows[0] ?? null, error: null };
        },
        async then(resolve, reject) {
          try {
            if (state.mode === 'update') {
              const names = Object.keys(state.values);
              for (const name of names) assert.match(name, /^[a-z_][a-z0-9_]*$/i, `unexpected set ${name}`);
              const sets = names.map((name, index) => `${name}=$${index + 1}`).join(', ');
              const filters = state.filters.map(([name], index) => `${name}=$${names.length + index + 1}`);
              const { rows } = await db.query(
                `update public.${table} set ${sets} where ${filters.join(' and ')} returning 1`,
                [...Object.values(state.values), ...params()]);
              resolve({ data: rows, error: null });
              return;
            }
            const { rows } = await db.query(
              `select ${state.columns} from public.${table} where ${where()}`, params());
            resolve({ data: rows, error: null });
          } catch (error) {
            resolve({ data: null, error: { message: error.message } });
          }
        },
      };
      return chain;
    },
    // Legacy bookings fall back to the customer's account email; the fixture
    // has no auth user, so the fallback resolves to nothing here.
    auth: {
      admin: {
        async getUserById() {
          return { data: { user: null }, error: null };
        },
      },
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
    RESEND_API_KEY: 'fixture',
    APP_BASE_URL: 'https://nexorasalon.online',
    WHATSAPP_API_TOKEN: 'fixture', BOOKING_WHATSAPP_PHONE_NUMBER_ID: '12345',
    BOOKING_WHATSAPP_GRAPH_VERSION: 'v25.0', BOOKING_WHATSAPP_TEMPLATE: 'fixture_receipt',
  };
  // The transactional outbox transport reads its secrets through Deno.env;
  // the harness shims the Deno global with the fixture settings.
  globalThis.Deno = { env: { get: key => settings[key] } };
  await sendBookingReceipts(facade, key => settings[key] ?? '', online);
  await sendBookingReceipts(facade, key => settings[key] ?? '', online);
  assert.equal(deliveries.length, 3);
  const emails = deliveries.filter(item => item.url.includes('resend'));
  const toOf = item => Array.isArray(item.body.to) ? item.body.to[0] : item.body.to;
  const idempotencyOf = item =>
    item.headers && typeof item.headers.get === 'function'
      ? item.headers.get('Idempotency-Key')
      : item.headers?.['Idempotency-Key'];
  assert.deepEqual(emails.map(toOf).sort(), ['admin@example.invalid', 'customer@example.invalid']);
  const adminMail = emails.find(item => toOf(item) === 'admin@example.invalid');
  const customerMail = emails.find(item => toOf(item) === 'customer@example.invalid');
  // Admin receipt keeps its original direct-send contract.
  assert.ok(adminMail.body.html.includes('&lt;Hair &amp; Spa&gt;'));
  assert.ok(adminMail.body.html.includes('INR 1080.25'));
  assert.ok(adminMail.body.html.includes('INR 270.07'));
  assert.ok(adminMail.body.html.includes('INR 810.18'));
  assert.ok(adminMail.body.html.includes('pay_qa'));
  // Phase 05 customer confirmation: outbox subject, ₹ amounts, slot code block,
  // salon content and the authenticated manage link.
  assert.equal(customerMail.body.subject, 'Booking Confirmed — Glow Studio | 10000000-0000-4000-8000-000000000003');
  assert.ok(customerMail.body.html.includes('&lt;Hair &amp; Spa&gt;'));
  assert.ok(customerMail.body.html.includes('₹1,080.25'));
  assert.ok(customerMail.body.html.includes('₹270.07'));
  assert.ok(customerMail.body.html.includes('₹810.18'));
  assert.ok(customerMail.body.html.includes('pay_qa'));
  assert.ok(customerMail.body.html.includes('>10000000<'), 'slot code block renders the short booking id');
  assert.ok(customerMail.body.html.includes('Glow Studio'));
  assert.ok(customerMail.body.html.includes('12 Park Street'));
  assert.ok(customerMail.body.html.includes('Free cancellation up to 24 hours'));
  assert.ok(customerMail.body.text.includes('NEXORA — BOOKING CONFIRMED'));
  assert.ok(customerMail.body.text.includes('Slot Pass: 10000000'));
  assert.ok(customerMail.body.text.includes('Booking ID: 10000000-0000-4000-8000-000000000003'));
  assert.ok(customerMail.body.text.includes('https://nexorasalon.online/customer-app?app=1&tab=bookings'));
  assert.equal(
    idempotencyOf(customerMail),
    'nexora/booking-confirmation:10000000-0000-4000-8000-000000000003',
    'customer confirmation shares the browser event key for dedupe',
  );
  assert.equal(idempotencyOf(adminMail), 'studioflow-receipt/10000000-0000-4000-8000-000000000003/admin_email');
  assert.equal(new Set(emails.map(idempotencyOf)).size, 2);
  const { rows: [outboxRow] } = await db.query(
    "select event_key, status, kind, resend_email_id is not null as has_provider_id from public.studioflow_transactional_email_outbox");
  assert.equal(outboxRow.event_key, 'booking-confirmation:10000000-0000-4000-8000-000000000003');
  assert.equal(outboxRow.kind, 'booking_confirmation');
  assert.equal(outboxRow.status, 'sent');
  assert.equal(outboxRow.has_provider_id, true);
  const whatsapp = deliveries.find(item => item.url.includes('facebook.com'));
  assert.equal(whatsapp.body.to, '919876543210');
  assert.equal(whatsapp.body.template.components[0].parameters.length, 5);
  assert.match(whatsapp.body.template.components[0].parameters[3].text, /INR 270\.07.*INR 1080\.25/);
  assert.match(whatsapp.body.template.components[0].parameters[4].text, /pay_qa.*Balance due at salon: INR 810\.18/);
  assert.equal(await row("select count(*)::int as result from public.studioflow_booking_receipts where status='accepted' and provider_message_id is not null"), 3);
  console.log('PASS: isolated PostgreSQL 25% advance deposit, ₹600 -> ₹150/₹450 partial_paid breakdown, duplicate settlement, checkout access guards, venue, expired hold, legacy advance, non-web confirmation enqueue, and three mocked receipt deliveries (Phase 05 transactional customer confirmation).');
} finally {
  await db.close();
}
