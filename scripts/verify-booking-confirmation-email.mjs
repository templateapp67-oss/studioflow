// Phase 05 — automatic booking confirmation email.
//
// Two layers:
//   1. Unit tests of the shared template module (subject, escaping, mobile
//      markers, plain-text fallback, missing-field hygiene, venue/zero amounts,
//      https-only URL guards, calendar link shape, policy fallback).
//   2. Dispatch tests against isolated PostgreSQL (PGlite): the non-web enqueue
//      trigger, the transactional outbox happy path (event key, Idempotency
//      header, html/text), duplicate suppression, provider-outage retry after
//      fast-forward, every skip reason (missing/invalid/guest/suppressed/
//      allowlist/demo/unconfirmed), auth-email fallback, branch content, and
//      web-checkout coexistence (no double enqueue).
//
// No real Resend credentials are used: fetch is mocked and the migration
// ledger checks (verify-supabase-migration-history, verify-whatsapp-release-plan)
// cover the release registration of 20261208040000.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { build } from 'esbuild';

const sql = async path => (await readFile(path, 'utf8')).replace(/\r\n/g, '\n');
const owner = '40000000-0000-4000-8000-000000000001';
const customer = '40000000-0000-4000-8000-000000000002';
const websiteId = '40000000-0000-4000-8000-000000000003';
const branchId = '40000000-0000-4000-8000-000000000004';
const booking = suffix => `50000000-0000-4000-8000-0000000000${suffix}`;
const row = async (query, parameters = []) => (await db.query(query, parameters)).rows[0]?.result;
const db = new PGlite();

// ---------------------------------------------------------------------------
// Layer 1 — template unit tests (bundled standalone, no Deno/network access).
// ---------------------------------------------------------------------------
const templateBundle = await build({
  stdin: {
    contents: "export * from './supabase/functions/_shared/bookingConfirmationEmail.ts';",
    resolveDir: '.',
    loader: 'ts',
    sourcefile: 'booking-confirmation-template-harness.ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
});
const template = await import(
  'data:text/javascript;base64,' + Buffer.from(templateBundle.outputFiles[0].text).toString('base64')
);

assert.equal(
  template.bookingConfirmationSubject({ salonName: 'Glow Studio', bookingReference: 'NX-JPR-12345' }),
  'Booking Confirmed — Glow Studio | NX-JPR-12345',
);
assert.equal(
  template.bookingConfirmationSubject({ bookingReference: 'REF-9' }),
  'Booking Confirmed — NEXORA Salon | REF-9',
  'missing salon falls back to the NEXORA default, never undefined',
);

const minimal = template.bookingConfirmationEmail({
  bookingId: 'b-min',
  bookingReference: 'REF-MIN',
  slotCode: 'SLOT-MIN',
  totalAmount: 0,
  paidAmount: 0,
  remainingAmount: 0,
  paymentStatus: 'pay_at_salon',
});
assert.equal(minimal.subject, 'Booking Confirmed — NEXORA Salon | REF-MIN');
assert.ok(minimal.html.includes('max-width:600px'), 'mobile max-width marker');
assert.ok(minimal.html.includes('name="viewport"'), 'viewport meta');
assert.ok(minimal.html.includes('@media'), 'mobile media query');
assert.ok(minimal.html.includes('₹0.00'), 'venue/zero booking renders ₹0.00');
assert.ok(minimal.html.includes('· pay at salon'), 'venue payment label');
assert.ok(!minimal.html.includes('undefined') && !minimal.text.includes('undefined'),
  'missing optional fields never render "undefined"');
assert.ok(minimal.text.includes('NEXORA — BOOKING CONFIRMED'));
assert.ok(minimal.text.includes('Slot Pass: SLOT-MIN'));
assert.ok(!minimal.text.includes('</') && !minimal.text.includes('<p'),
  'plain-text fallback carries no markup');

const hostile = template.bookingConfirmationEmail({
  bookingId: 'b-hostile',
  bookingReference: 'REF-1',
  slotCode: 'SLOT-1',
  customerName: '<script>alert(1)</script>',
  servicesLabel: 'Hair & Spa',
  totalAmount: 1080.25,
  paidAmount: 270.07,
  remainingAmount: 810.18,
  paymentStatus: 'paid_deposit',
});
assert.ok(hostile.html.includes('&lt;script&gt;'), 'customer name is escaped');
// The fixture proves the renderer escapes the tag; `hostile` is test-local, not user input.
assert.ok(!hostile.html.includes('<script>alert'), 'raw script tag never reaches html'); // nosemgrep: javascript.lang.security.audit.unknown-value-with-script-tag.unknown-value-with-script-tag
assert.ok(hostile.html.includes('Hair &amp; Spa'), 'services are escaped');
assert.ok(hostile.html.includes('₹1,080.25') && hostile.html.includes('₹270.07') && hostile.html.includes('₹810.18'));
assert.ok(hostile.html.includes('· verified'), 'verified payment suffix for paid_deposit');
assert.ok(hostile.text.includes('Hair & Spa'), 'text keeps readable services');

assert.equal(template.safeHttpsUrl('http://nexorasalon.online/x'), undefined, 'http rejected');
assert.equal(template.safeHttpsUrl('javascript:alert(1)'), undefined, 'javascript: rejected');
assert.equal(template.safeHttpsUrl('https://nexorasalon.online/x'), 'https://nexorasalon.online/x');
assert.equal(
  template.manageBookingsUrl(undefined),
  'https://nexorasalon.online/customer-app?app=1&tab=bookings',
);
assert.equal(
  template.manageBookingsUrl('https://app.example.com'),
  'https://app.example.com/customer-app?app=1&tab=bookings',
);

const calendar = template.googleCalendarUrl({
  title: 'Glow Studio · Hair & Spa',
  startIso: '2026-11-28T14:30:00Z',
  endIso: '2026-11-28T15:15:00Z',
  location: '12 Park Street, Jaipur',
  details: 'Booking ID: b-cal',
});
assert.ok(calendar.startsWith('https://calendar.google.com/calendar/render?action=TEMPLATE'));
assert.ok(calendar.includes('dates=20261128T143000Z%2F20261128T151500Z'), 'UTC ics stamps, fully encoded');
assert.ok(calendar.includes('location=12+Park+Street%2C+Jaipur'));
assert.equal(template.googleCalendarUrl({ title: 'x', startIso: '2026-11-28T14:30:00Z' }), undefined,
  'missing end time drops the calendar link');
assert.equal(template.googleCalendarUrl({ title: 'x', startIso: 'nonsense', endIso: 'nonsense' }), undefined);

const withPolicy = template.bookingConfirmationEmail({
  bookingId: 'b-pol', bookingReference: 'R', slotCode: 'S',
  policyText: 'Cancel 24 hours prior for a full refund.',
  totalAmount: 0, paidAmount: 0, remainingAmount: 0,
});
assert.ok(withPolicy.html.includes('Cancel 24 hours prior for a full refund.'));
assert.ok(withPolicy.text.includes('Cancel 24 hours prior for a full refund.'));
assert.ok(minimal.html.includes(template.NEUTRAL_CANCELLATION_POLICY),
  'no published policy falls back to a neutral contact-the-salon notice');
assert.ok(minimal.html.includes('contact the salon'), 'fallback never invents a notice period');

// Graceful slot-pass fallback: an empty code renders the booking reference.
const noSlot = template.bookingConfirmationEmail({
  bookingId: 'b-ref', bookingReference: 'REF-FALLBACK', slotCode: '',
  totalAmount: 0, paidAmount: 0, remainingAmount: 0,
});
assert.ok(noSlot.html.includes('>REF-FALLBACK<'), 'missing slot code falls back to the booking reference');
assert.ok(noSlot.text.includes('Slot Pass: REF-FALLBACK'));

// Every anchor in the html is https-only; an http manage link is dropped.
const withLinks = template.bookingConfirmationEmail({
  bookingId: 'b-links', bookingReference: 'R1', slotCode: 'S1',
  manageUrl: 'https://app.example.com/account',
  calendarUrl: template.googleCalendarUrl({
    title: 'x', startIso: '2026-11-28T14:30:00Z', endIso: '2026-11-28T15:15:00Z',
  }),
  totalAmount: 0, paidAmount: 0, remainingAmount: 0,
});
const hrefs = [...withLinks.html.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
assert.equal(hrefs.length, 2, 'both action links render');
for (const href of hrefs) assert.ok(href.startsWith('https://'), `non-https href: ${href}`);
const insecure = template.bookingConfirmationEmail({
  bookingId: 'b-http', bookingReference: 'R2', slotCode: 'S2',
  manageUrl: 'http://evil.example.com/steal',
  totalAmount: 0, paidAmount: 0, remainingAmount: 0,
});
assert.ok(!insecure.html.includes('href="http://'), 'http manage link never reaches an anchor');

// Rendered output can never carry configuration secrets.
const renderedAll = [minimal, hostile, withLinks, noSlot]
  .map(part => part.html + part.text).join('\n');
assert.ok(!/whsec_|rzp_live_|rzp_test_|RESEND_API_KEY|SUPABASE_SERVICE_ROLE|Bearer /i.test(renderedAll),
  'no secrets or credentials leak into the email');

// Full row coverage: id, customer, salon + branch address, date, start/end IST,
// staff, every service, duration, total, verified paid, remaining due,
// transaction reference, policy and support details.
const rich = template.bookingConfirmationEmail({
  bookingId: 'b-rich', bookingReference: 'NX-JPR-4821', slotCode: 'NX-JPR-4821',
  customerName: 'Priya', salonName: 'Glow Studio',
  addressLines: ['Park Street Studio', '12 Park Street', 'Jaipur'],
  dateLabel: 'Sat, 28 Nov 2026', startLabel: '2:30 pm', endLabel: '3:15 pm',
  stylistName: 'Aarav', servicesLabel: 'Haircut + Facial', durationMinutes: 45,
  totalAmount: 1080.25, paidAmount: 270.07, remainingAmount: 810.18,
  paymentStatus: 'paid_deposit', transactionRef: 'pay_abc123',
  policyText: 'Reschedule at least 3 hours ahead.',
  supportPhone: '+91 98765 43210', supportEmail: 'help@glow.example',
});
for (const needle of [
  'NX-JPR-4821', 'Priya', 'Glow Studio', 'Park Street Studio', '12 Park Street', 'Jaipur',
  'Sat, 28 Nov 2026', '2:30 pm – 3:15 pm IST', 'Aarav', 'Haircut + Facial', '45 min',
  '₹1,080.25', '₹270.07 · verified', '₹810.18', 'pay_abc123',
  'Reschedule at least 3 hours ahead.', '+91 98765 43210 · help@glow.example',
]) assert.ok(rich.html.includes(needle), `html row missing: ${needle}`);
assert.ok(!rich.html.includes('· due at salon'),
  'verified deposit keeps the plain remaining-due row (no pay-at-salon suffix)');
for (const needle of [
  'Slot Pass: NX-JPR-4821', 'Haircut + Facial', '₹1,080.25', '₹270.07 · verified',
  'Reschedule at least 3 hours ahead.', 'help@glow.example', 'Time: 2:30 pm – 3:15 pm IST',
]) assert.ok(rich.text.includes(needle), `text fallback missing: ${needle}`);

// Venue with a balance: pay-at-salon labels on both money rows.
const venueDue = template.bookingConfirmationEmail({
  bookingId: 'b-venue', bookingReference: 'R3', slotCode: 'S3',
  totalAmount: 500, paidAmount: 0, remainingAmount: 500, paymentStatus: 'pay_at_salon',
});
assert.ok(venueDue.html.includes('₹0.00 · pay at salon'));
assert.ok(venueDue.html.includes('₹500.00 · due at salon'));

console.log('UNIT: booking confirmation template (subject, escaping, mobile, text fallback, urls, calendar, policy, slot fallback, https-only anchors, no secret leak, full row coverage)');

// ---------------------------------------------------------------------------
// Layer 2 — dispatch against isolated PostgreSQL.
// ---------------------------------------------------------------------------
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
    create table public.branches (
      site_id uuid, id uuid, name text, address text, city text, phone text, is_active boolean default true
    );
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
  await db.exec(await sql('supabase/migrations/20261127140000_studioflow_resend_transactional_email.sql'));
  await db.exec(await sql('supabase/migrations/20261208040000_studioflow_auto_booking_confirmation_email.sql'));
  await db.exec("alter table public.studioflow_booking_receipts add column if not exists last_attempt_at timestamptz, add column if not exists accepted_at timestamptz, add column if not exists last_error_code text");
  // Idempotency: the protected-history apply can be re-run after a partial
  // failure — every statement must be a safe no-op the second time.
  await db.exec(await sql('supabase/migrations/20261208040000_studioflow_auto_booking_confirmation_email.sql'));

  await db.query(
    `insert into public.studioflow_websites (id, owner_id, content) values ($1, $2, $3)`,
    [websiteId, owner, JSON.stringify({
      profile: { businessName: 'Glow Studio', address: '12 Park Street', city: 'Jaipur', phone: '+91 98765 43210' },
      policies: { cancellation: 'Free cancellation up to 24 hours before the appointment.' },
      branding: { supportEmail: 'support@glow.example' },
    })],
  );
  await db.query(
    `insert into public.branches (site_id, id, name, address, city) values ($1, $2, $3, $4, $5)`,
    [owner, branchId, 'Park Street Studio', '12 Park Street', 'Jaipur'],
  );

  const insertBooking = async (id, payload, options = {}) => db.query(
    `insert into public.studioflow_bookings
      (id, owner_id, customer_id, stylist_id, status, starts_at, ends_at, hold_expires_at, payload, web_checkout_method)
     values ($1,$2,$3,$4,'pending',$5,$6,now()+interval '15 minutes',$7,$8)`,
    [id, owner, options.customerId === undefined ? customer : options.customerId, options.stylist ?? 'stylist-a',
      options.startsAt ?? '2026-11-28T14:30:00Z', options.endsAt ?? '2026-11-28T15:15:00Z',
      JSON.stringify(payload), options.method ?? null],
  );
  const confirm = id => db.query(
    "update public.studioflow_bookings set status='confirmed' where id=$1", [id]);
  const receiptsFor = async id => (await db.query(
    'select channel, status, skip_reason, attempts from public.studioflow_booking_receipts where booking_id=$1 order by channel',
    [id])).rows;
  const outboxFor = async key => (await db.query(
    'select event_key, kind, status, attempts, retryable, resend_email_id from public.studioflow_transactional_email_outbox where event_key=$1',
    [key])).rows[0] ?? null;
  const receiptCounts = async id => (await db.query(
    `select count(*)::int as total,
            count(*) filter (where channel='customer_email')::int as customer,
            count(*) filter (where channel='admin_email')::int as admin,
            count(*) filter (where channel='whatsapp')::int as whatsapp
       from public.studioflow_booking_receipts where booking_id=$1`, [id])).rows[0];

  const deliveries = [];
  let providerFailures = 0;
  globalThis.fetch = async (url, request) => {
    deliveries.push({
      url: String(url),
      headers: request?.headers,
      body: request?.body ? JSON.parse(request.body) : null,
    });
    if (providerFailures > 0) {
      providerFailures -= 1;
      return new Response('provider error', { status: 500 });
    }
    return Response.json({ id: 'email_' + deliveries.length });
  };

  const settings = {
    BOOKING_RAZORPAY_MODE: 'live',
    BOOKING_ADMIN_EMAIL: 'admin@example.invalid',
    BOOKING_TEST_EMAIL_RECIPIENTS: 'customer@example.invalid',
    EMAIL_API_KEY: 'fixture',
    RESEND_API_KEY: 'fixture',
    RESEND_FROM_EMAIL: 'NEXORA SalonOS <notifications@mail.nexorasalon.online>',
    APP_BASE_URL: 'https://nexorasalon.online',
  };
  globalThis.Deno = { env: { get: key => settings[key] } };

  // The worker routes through the outbox RPCs and table reads; PGlite executes
  // the real migration functions behind this thin supabase-js facade.
  let authEmail = null;
  const facade = {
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
    auth: {
      admin: {
        async getUserById() {
          return { data: { user: authEmail ? { email: authEmail } : null }, error: null };
        },
      },
    },
  };

  const { sendBookingReceipts } = await import(
    'data:text/javascript;base64,' + Buffer.from((await build({
      stdin: {
        contents: "export { sendBookingReceipts } from './supabase/functions/studioflow-payments/booking-receipts.ts';",
        resolveDir: '.',
        loader: 'ts',
        sourcefile: 'booking-receipts-dispatch-harness.ts',
      },
      bundle: true,
      format: 'esm',
      platform: 'node',
      write: false,
    })).outputFiles[0].text).toString('base64')
  );
  const drain = (id, override = {}) =>
    sendBookingReceipts(facade, key => ({ ...settings, ...override }[key] ?? ''), id);

  // --- S0: owner-managed POS booking without a customer identity. The
  // booking write and confirmation must succeed, but no customer email is
  // fabricated from the salon owner or another account.
  const b40 = booking('40');
  await insertBooking(b40, {
    clientName: 'Owner POS walk-in', serviceName: 'Haircut', servicePrice: 500,
    date: '2026-11-28', time: '13:00', paymentStatus: 'pay_at_salon', amountPaid: 0,
  }, { customerId: null });
  await confirm(b40);
  const ownerPos = (await db.query(
    'select status, customer_id from public.studioflow_bookings where id=$1', [b40],
  )).rows[0];
  assert.equal(ownerPos.status, 'confirmed');
  assert.equal(ownerPos.customer_id, null);
  const beforeOwnerPos = deliveries.length;
  assert.equal(await drain(b40), 1, 'customerless booking is acknowledged by the receipt worker');
  assert.equal(deliveries.length, beforeOwnerPos, 'customerless owner booking never sends to an invented recipient');
  assert.deepEqual(await receiptsFor(b40), [
    { channel: 'customer_email', status: 'skipped', skip_reason: 'missing_or_invalid_recipient', attempts: 1 },
  ]);

  // --- S1: non-web confirm enqueues exactly one customer receipt, and the
  // drain sends it through the transactional outbox. -------------------------
  const b1 = booking('01');
  await insertBooking(b1, {
    clientName: 'Priya Sharma', clientPhone: '+91 98765 43210',
    clientEmail: 'priya@example.invalid', branchId,
    serviceName: 'Hair & Spa', serviceItems: [{ name: 'Hair & Spa', price: 1000, durationMinutes: 45 }],
    stylistName: 'Aarav', servicePrice: 1000, date: '2026-11-28', time: '14:30',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  const emptyCounts = { total: 0, customer: 0, admin: 0, whatsapp: 0 };
  assert.deepEqual(await receiptCounts(b1), emptyCounts,
    'a pending booking enqueues nothing on insert');
  // Payload-only writes never fire the status trigger.
  await db.query(
    "update public.studioflow_bookings set payload = payload || jsonb_build_object('touched', true) where id=$1",
    [b1]);
  assert.deepEqual(await receiptCounts(b1), emptyCounts,
    'payload-only updates enqueue nothing');
  await confirm(b1);
  const b1Counts = await receiptCounts(b1);
  assert.deepEqual(b1Counts, { total: 1, customer: 1, admin: 0, whatsapp: 0 },
    'non-web bookings enqueue the customer confirmation only');
  const [b1Receipt] = await receiptsFor(b1);
  assert.equal(b1Receipt.status, 'pending');
  // Re-confirming an already confirmed booking (reschedule) must not re-enqueue.
  await confirm(b1);
  assert.equal((await receiptCounts(b1)).total, 1);

  const before1 = deliveries.length;
  assert.equal(await drain(b1), 1);
  assert.equal(deliveries.length, before1 + 1, 'one provider call for one receipt');
  const b1Mail = deliveries.at(-1);
  assert.equal(b1Mail.url, 'https://api.resend.com/emails');
  const idempotencyOf = mail =>
    typeof mail.headers?.get === 'function' ? mail.headers.get('Idempotency-Key') : mail.headers?.['Idempotency-Key'];
  assert.equal(idempotencyOf(b1Mail), `nexora/booking-confirmation:${b1}`);
  assert.equal(b1Mail.body.to[0], 'priya@example.invalid');
  assert.equal(b1Mail.body.subject, `Booking Confirmed — Glow Studio | ${b1}`);
  assert.ok(b1Mail.body.html.includes('>50000000<'), 'slot code block = short booking id');
  assert.ok(b1Mail.body.html.includes('Park Street Studio'), 'branch name from branches lookup');
  assert.ok(b1Mail.body.html.includes('Hair &amp; Spa') && b1Mail.body.html.includes('Aarav'));
  assert.ok(b1Mail.body.html.includes('₹1,000.00') && b1Mail.body.html.includes('₹0.00 · pay at salon'));
  assert.ok(b1Mail.body.html.includes('Free cancellation up to 24 hours'));
  assert.ok(b1Mail.body.text.includes('NEXORA — BOOKING CONFIRMED'));
  assert.ok(b1Mail.body.text.includes('Slot Pass: 50000000'));
  assert.ok(b1Mail.body.text.includes('Manage booking: https://nexorasalon.online/customer-app?app=1&tab=bookings'));
  const b1Outbox = await outboxFor(`booking-confirmation:${b1}`);
  assert.equal(b1Outbox.kind, 'booking_confirmation');
  assert.equal(b1Outbox.status, 'sent');
  assert.ok(b1Outbox.resend_email_id, 'provider id stored on the outbox row');
  assert.deepEqual(await receiptsFor(b1), [
    { channel: 'customer_email', status: 'accepted', skip_reason: null, attempts: 1 },
  ]);
  // Second drain: nothing left to claim, no provider call.
  assert.equal(await drain(b1), 0);
  assert.equal(deliveries.length, before1 + 1);

  // --- S1b: resend-webhook lifecycle wiring. The receipts row and the outbox
  // row reference the same provider id; the signed callback's SQL function
  // (studioflow_resend_process_event, called by resend-webhook) flips the
  // outbox to delivered/bounced idempotently and a hard bounce suppresses the
  // recipient for every later confirmation. -----------------------------------
  const b1ProviderId = (await outboxFor(`booking-confirmation:${b1}`)).resend_email_id;
  const b1ReceiptId = (await db.query(
    'select provider_message_id from public.studioflow_booking_receipts where booking_id=$1', [b1])).rows[0];
  assert.equal(b1ReceiptId.provider_message_id, b1ProviderId,
    'receipts.provider_message_id mirrors outbox.resend_email_id');
  const processEvent = (eventId, type, emailId, recipient, hard) => row(
    'select public.studioflow_resend_process_event($1,$2,$3,$4,$5,$6) as result',
    [eventId, type, emailId, recipient, hard, '{}']);
  assert.equal(await processEvent('evt_b1_delivered', 'email.delivered', b1ProviderId, 'priya@example.invalid', false),
    'processed');
  const b1Delivered = await outboxFor(`booking-confirmation:${b1}`);
  assert.equal(b1Delivered.status, 'delivered', 'webhook delivered event reaches the outbox row');
  assert.equal(await processEvent('evt_b1_delivered', 'email.delivered', b1ProviderId, 'priya@example.invalid', false),
    'duplicate', 'replayed webhook events are idempotent by event id');
  assert.equal(await processEvent('evt_b1_bounced', 'email.bounced', b1ProviderId, 'priya@example.invalid', true),
    'processed');
  assert.equal((await outboxFor(`booking-confirmation:${b1}`)).status, 'bounced');
  const suppressed = (await db.query(
    'select reason from public.studioflow_email_suppressions where email_address=$1',
    ['priya@example.invalid'])).rows[0];
  assert.equal(suppressed.reason, 'hard_bounce', 'hard bounce records a suppression');

  // Soft bounces terminate this provider attempt but must not suppress the address.
  const b32 = booking('32');
  await insertBooking(b32, {
    clientName: 'Soft Bounce', clientEmail: 'soft-bounce@example.invalid',
    serviceName: 'Haircut', servicePrice: 500, date: '2026-11-28', time: '19:10',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  await confirm(b32);
  assert.equal(await drain(b32), 1);
  const b32EmailId = (await outboxFor('booking-confirmation:' + b32)).resend_email_id;
  assert.equal(await processEvent('evt_b32_soft_bounce', 'email.bounced', b32EmailId, 'soft-bounce@example.invalid', false), 'processed');
  assert.equal((await outboxFor('booking-confirmation:' + b32)).status, 'bounced');
  assert.equal((await db.query(
    'select count(*)::int as n from public.studioflow_email_suppressions where email_address=$1',
    ['soft-bounce@example.invalid'],
  )).rows[0].n, 0, 'a non-permanent bounce does not create a suppression');

  // A provider-failed event is terminal for that provider attempt but is not
  // a recipient-consent signal and therefore does not create suppression.
  const b33 = booking('33');
  await insertBooking(b33, {
    clientName: 'Provider Failed', clientEmail: 'provider-failed@example.invalid',
    serviceName: 'Haircut', servicePrice: 500, date: '2026-11-28', time: '19:20',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  await confirm(b33);
  assert.equal(await drain(b33), 1);
  const b33EmailId = (await outboxFor('booking-confirmation:' + b33)).resend_email_id;
  assert.equal(await processEvent('evt_b33_failed', 'email.failed', b33EmailId, 'provider-failed@example.invalid', false), 'processed');
  const b33Outbox = await outboxFor('booking-confirmation:' + b33);
  assert.equal(b33Outbox.status, 'failed');
  assert.equal(b33Outbox.retryable, false);
  assert.equal((await db.query(
    'select count(*)::int as n from public.studioflow_email_suppressions where email_address=$1',
    ['provider-failed@example.invalid'],
  )).rows[0].n, 0, 'provider failure does not suppress a recipient');

  // Complaints are a permanent suppression signal. Replaying the callback is
  // idempotent, and a later booking for this address is blocked before send.
  const b34 = booking('34');
  await insertBooking(b34, {
    clientName: 'Complaint', clientEmail: 'complaint@example.invalid',
    serviceName: 'Haircut', servicePrice: 500, date: '2026-11-28', time: '19:30',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  await confirm(b34);
  assert.equal(await drain(b34), 1);
  const b34EmailId = (await outboxFor('booking-confirmation:' + b34)).resend_email_id;
  assert.equal(await processEvent('evt_b34_complained', 'email.complained', b34EmailId, 'complaint@example.invalid', false), 'processed');
  assert.equal((await outboxFor('booking-confirmation:' + b34)).status, 'complained');
  assert.equal(await processEvent('evt_b34_complained', 'email.complained', b34EmailId, 'complaint@example.invalid', false), 'duplicate');
  const complaintSuppression = (await db.query(
    'select reason from public.studioflow_email_suppressions where email_address=$1',
    ['complaint@example.invalid'],
  )).rows[0];
  assert.equal(complaintSuppression.reason, 'complaint');
  const b35 = booking('35');
  await insertBooking(b35, {
    clientName: 'Complaint Follow-up', clientEmail: 'complaint@example.invalid',
    serviceName: 'Haircut', servicePrice: 500, date: '2026-11-28', time: '19:40',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  await confirm(b35);
  const before35 = deliveries.length;
  assert.equal(await drain(b35), 1);
  assert.equal(deliveries.length, before35, 'complained recipient never reaches Resend');
  assert.deepEqual(await receiptsFor(b35), [
    { channel: 'customer_email', status: 'skipped', skip_reason: 'recipient_suppressed', attempts: 1 },
  ]);

  // A later confirmation for the hard-bounced recipient is skipped, pre-claim.
  const b21 = booking('21');
  await insertBooking(b21, {
    clientName: 'Priya Again', clientEmail: 'priya@example.invalid',
    serviceName: 'Haircut', servicePrice: 500, date: '2026-11-28', time: '19:00',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  }, { startsAt: '2026-11-28T19:00:00Z', endsAt: '2026-11-28T19:45:00Z' });
  await confirm(b21);
  const before21 = deliveries.length;
  assert.equal(await drain(b21), 1);
  assert.equal(deliveries.length, before21, 'suppressed recipient never reaches the provider');
  assert.deepEqual(await receiptsFor(b21), [
    { channel: 'customer_email', status: 'skipped', skip_reason: 'recipient_suppressed', attempts: 1 },
  ]);
  assert.equal(await outboxFor(`booking-confirmation:${b21}`), null,
    'the pre-claim suppression check leaves no outbox row behind');

  // --- S2: a pre-seeded outbox row (browser already sent) deduplicates. -----
  const b2 = booking('02');
  await insertBooking(b2, {
    clientName: 'Duplicate', clientEmail: 'dup@example.invalid',
    serviceName: 'Haircut', servicePrice: 500, date: '2026-11-28', time: '16:00',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  await confirm(b2);
  await db.query(
    `insert into public.studioflow_transactional_email_outbox
       (event_key, kind, recipient_email, email_payload, booking_id, status, resend_email_id, sent_at)
     values ($1,'booking_confirmation',$2,$3,$4,'sent','email_preseeded',now())`,
    [`booking-confirmation:${b2}`, 'dup@example.invalid',
      JSON.stringify({ subject: 'x', html: '<p>x</p>', text: 'x' }), b2],
  );
  const before2 = deliveries.length;
  assert.equal(await drain(b2), 1);
  assert.equal(deliveries.length, before2, 'duplicate event key never re-sends');
  assert.deepEqual(await receiptsFor(b2), [
    { channel: 'customer_email', status: 'accepted', skip_reason: null, attempts: 1 },
  ]);
  assert.equal((await receiptsFor(b2))[0].attempts, 1);
  const b2Accepted = await db.query(
    "select provider_message_id from public.studioflow_booking_receipts where booking_id=$1", [b2]);
  assert.equal(b2Accepted.rows[0].provider_message_id, 'email_preseeded',
    'accepted receipt carries the stored provider id');

  // --- S2b: recovery sweep repairs a trigger enqueue that was lost. ----------
  const b22 = booking('22');
  await insertBooking(b22, {
    clientName: 'Recovered', clientEmail: 'recovered@example.invalid',
    serviceName: 'Haircut', servicePrice: 500, date: '2026-11-28', time: '16:30',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  await confirm(b22);
  await db.query(
    "delete from public.studioflow_booking_receipts where booking_id=$1 and channel='customer_email'",
    [b22]);
  assert.equal((await receiptCounts(b22)).total, 0, 'fixture simulates a non-fatal trigger enqueue failure');
  const before22 = deliveries.length;
  assert.equal(await sendBookingReceipts(facade, key => settings[key] ?? ''), 1,
    'scheduled worker reconciliation recreates and drains the missing confirmation');
  assert.equal(deliveries.length, before22 + 1);
  assert.deepEqual(await receiptsFor(b22), [
    { channel: 'customer_email', status: 'accepted', skip_reason: null, attempts: 1 },
  ]);
  assert.equal((await outboxFor(`booking-confirmation:${b22}`)).status, 'sent');

  // --- S3: provider 500 → pending retry; outbox failed/retryable; fast
  // forward both clocks → second attempt succeeds. --------------------------
  const b3 = booking('03');
  await insertBooking(b3, {
    clientName: 'Retry', clientEmail: 'retry@example.invalid',
    serviceName: 'Haircut', servicePrice: 500, date: '2026-11-28', time: '17:00',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  await confirm(b3);
  providerFailures = 1;
  const before3 = deliveries.length;
  assert.equal(await drain(b3), 1);
  assert.equal(deliveries.length, before3 + 1, 'the failed attempt still reached the provider');
  assert.deepEqual(await receiptsFor(b3), [
    { channel: 'customer_email', status: 'pending', skip_reason: null, attempts: 1 },
  ]);
  const b3OutboxFailed = await outboxFor(`booking-confirmation:${b3}`);
  assert.equal(b3OutboxFailed.status, 'failed');
  assert.equal(b3OutboxFailed.retryable, true);
  assert.equal(b3OutboxFailed.attempts, 1);
  // Not due yet: nothing is claimed until the backoff elapses.
  assert.equal(await drain(b3), 0);
  await db.query(
    "update public.studioflow_booking_receipts set next_attempt_at = now() - interval '1 second' where booking_id=$1", [b3]);
  await db.query(
    "update public.studioflow_transactional_email_outbox set next_attempt_at = now() - interval '1 second' where event_key=$1",
    [`booking-confirmation:${b3}`]);
  assert.equal(await drain(b3), 1);
  assert.deepEqual(await receiptsFor(b3), [
    { channel: 'customer_email', status: 'accepted', skip_reason: null, attempts: 2 },
  ]);
  assert.equal((await outboxFor(`booking-confirmation:${b3}`)).status, 'sent');

  // --- S3a: exercise the actual scheduled retry-queue SQL path independently
  // of the booking receipt drain. A due failed job is claimed once, receives
  // another attempt, and is completed under the same durable event key.
  const retryWorkerKey = 'retry-worker-contract:payment-receipt';
  const retryPayload = { subject: 'Retry worker fixture', html: '<p>retry</p>', text: 'retry' };
  const initialRetryClaim = await row(
    'select public.studioflow_email_claim($1,$2,$3,$4,null,null) as result',
    [retryWorkerKey, 'payment_receipt', 'retry-worker@example.invalid', JSON.stringify(retryPayload)],
  );
  assert.equal(initialRetryClaim.claimed, true);
  assert.equal(await row(
    'select public.studioflow_email_mark_failed($1,$2,$3) as result',
    [retryWorkerKey, 'provider_500', true],
  ), true);
  await db.query(
    "update public.studioflow_transactional_email_outbox set next_attempt_at=now()-interval '1 second' where event_key=$1",
    [retryWorkerKey],
  );
  const dueRetryRows = await db.query(
    'select event_key,status,attempts from public.studioflow_email_claim_due($1)', [20],
  );
  const dueRetry = dueRetryRows.rows.find(item => item.event_key === retryWorkerKey);
  assert.ok(dueRetry, 'the scheduled worker claims a retryable, due event');
  assert.equal(dueRetry.status, 'sending');
  assert.equal(dueRetry.attempts, 2);
  assert.equal(await row(
    'select public.studioflow_email_mark_sent($1,$2) as result',
    [retryWorkerKey, 'email_retry_worker_fixture'],
  ), true);
  const retryWorkerDone = (await db.query(
    'select status,attempts,resend_email_id from public.studioflow_transactional_email_outbox where event_key=$1',
    [retryWorkerKey],
  )).rows[0];
  assert.equal(retryWorkerDone.status, 'sent');
  assert.equal(retryWorkerDone.attempts, 2);
  assert.equal(retryWorkerDone.resend_email_id, 'email_retry_worker_fixture');

  // A due retry discovered for a complained address must be marked suppressed,
  // not sent. This is the same DB action used by studioflow-email-retry.
  const suppressedRetryKey = 'retry-worker-contract:suppressed-recipient';
  await db.query(
    "insert into public.studioflow_email_suppressions(email_address,reason) values($1,'complaint')",
    ['retry-suppressed@example.invalid'],
  );
  assert.equal((await row(
    'select public.studioflow_email_claim($1,$2,$3,$4,null,null) as result',
    [suppressedRetryKey, 'payment_receipt', 'retry-suppressed@example.invalid', JSON.stringify(retryPayload)],
  )).claimed, true);
  await row(
    'select public.studioflow_email_mark_failed($1,$2,$3) as result',
    [suppressedRetryKey, 'provider_500', true],
  );
  await db.query(
    "update public.studioflow_transactional_email_outbox set next_attempt_at=now()-interval '1 second' where event_key=$1",
    [suppressedRetryKey],
  );
  const suppressedDueRows = await db.query(
    'select event_key,status,attempts from public.studioflow_email_claim_due($1)', [20],
  );
  assert.ok(suppressedDueRows.rows.some(item => item.event_key === suppressedRetryKey));
  assert.equal(await row(
    'select public.studioflow_email_mark_suppressed($1) as result', [suppressedRetryKey],
  ), true);
  assert.equal((await db.query(
    'select status from public.studioflow_transactional_email_outbox where event_key=$1',
    [suppressedRetryKey],
  )).rows[0].status, 'suppressed');

  // --- S3b: outbox already failed/retryable but NOT due — the receipt waits
  // without burning an attempt (the email-retry worker owns the next send),
  // then completes once the outbox attempt is due. --------------------------
  const b31 = booking('31');
  await insertBooking(b31, {
    clientName: 'Waiting', clientEmail: 'waiting@example.invalid',
    serviceName: 'Haircut', servicePrice: 500, date: '2026-11-28', time: '17:30',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  await confirm(b31);
  await db.query(
    `insert into public.studioflow_transactional_email_outbox
       (event_key, kind, recipient_email, email_payload, booking_id, status, retryable, attempts, next_attempt_at)
     values ($1,'booking_confirmation',$2,$3,$4,'failed',true,1,now()+interval '1 hour')`,
    [`booking-confirmation:${b31}`, 'waiting@example.invalid',
      JSON.stringify({ subject: 'x', html: '<p>x</p>', text: 'x' }), b31],
  );
  const before31 = deliveries.length;
  assert.equal(await drain(b31), 1);
  assert.equal(deliveries.length, before31,
    'a not-yet-due outbox attempt is never re-sent by the receipt drain');
  assert.deepEqual(await receiptsFor(b31), [
    { channel: 'customer_email', status: 'pending', skip_reason: null, attempts: 0 },
  ]);
  const b31Waiting = await db.query(
    'select last_error_code, next_attempt_at > now() as deferred from public.studioflow_booking_receipts where booking_id=$1', [b31]);
  assert.equal(b31Waiting.rows[0].last_error_code, 'awaiting_outbox_retry',
    'waiting on the outbox retry is recorded, not silently burned as an attempt');
  assert.equal(b31Waiting.rows[0].deferred, true);
  await db.query(
    "update public.studioflow_transactional_email_outbox set next_attempt_at = now() - interval '1 second' where event_key=$1",
    [`booking-confirmation:${b31}`]);
  await db.query(
    "update public.studioflow_booking_receipts set next_attempt_at = now() - interval '1 second' where booking_id=$1", [b31]);
  assert.equal(await drain(b31), 1);
  assert.equal(deliveries.length, before31 + 1);
  assert.deepEqual(await receiptsFor(b31), [
    { channel: 'customer_email', status: 'accepted', skip_reason: null, attempts: 1 },
  ]);

  // --- S4: every dead end records skipped + skip_reason. --------------------
  const skipCase = async (suffix, payload, options, reason, override) => {
    const id = booking(suffix);
    await insertBooking(id, payload, options);
    await confirm(id);
    assert.equal(await drain(id, override), 1, `${reason}: one job claimed`);
    const [receipt] = await receiptsFor(id);
    assert.equal(receipt.status, 'skipped', reason);
    assert.equal(receipt.skip_reason, reason);
    return id;
  };

  // Missing/invalid contact, no account email → missing_or_invalid_recipient.
  await skipCase('11', {
    clientName: 'No Email', serviceName: 'Haircut', servicePrice: 500,
    date: '2026-11-28', time: '10:00', paymentStatus: 'pay_at_salon', amountPaid: 0,
  }, {}, 'missing_or_invalid_recipient');
  // Same shape, but the customer account has an email → auth fallback sends.
  const b12 = booking('12');
  await insertBooking(b12, {
    clientName: 'Account Fallback', serviceName: 'Haircut', servicePrice: 500,
    date: '2026-11-28', time: '10:30', paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  await confirm(b12);
  authEmail = 'account-fallback@example.invalid';
  const before12 = deliveries.length;
  assert.equal(await drain(b12), 1);
  authEmail = null;
  assert.equal(deliveries.length, before12 + 1);
  assert.equal(deliveries.at(-1).body.to[0], 'account-fallback@example.invalid',
    'recipient falls back to the customer account email');
  assert.equal((await receiptsFor(b12))[0].status, 'accepted');
  // Invalid address is preferred over the account when present but unusable.
  await skipCase('13', {
    clientName: 'Invalid', clientEmail: 'not-an-email-address',
    serviceName: 'Haircut', servicePrice: 500,
    date: '2026-11-28', time: '11:00', paymentStatus: 'pay_at_salon', amountPaid: 0,
  }, {}, 'missing_or_invalid_recipient');
  // Guest placeholder never sends.
  await skipCase('14', {
    clientName: 'Guest', clientEmail: 'walkin-42@guest.in', clientPhone: '+91 9000000000',
    serviceName: 'Haircut', servicePrice: 500,
    date: '2026-11-28', time: '11:30', paymentStatus: 'pay_at_salon', amountPaid: 0,
  }, {}, 'guest_recipient');
  // Suppressed recipient.
  const b15 = booking('15');
  await insertBooking(b15, {
    clientName: 'Suppressed', clientEmail: 'suppressed@example.invalid',
    serviceName: 'Haircut', servicePrice: 500,
    date: '2026-11-28', time: '12:00', paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  await confirm(b15);
  await db.query(
    "insert into public.studioflow_email_suppressions (email_address, reason) values ($1, 'complaint')",
    ['suppressed@example.invalid']);
  const before15 = deliveries.length;
  assert.equal(await drain(b15), 1);
  assert.equal(deliveries.length, before15, 'suppressed recipients never reach the provider');
  assert.deepEqual(await receiptsFor(b15), [
    { channel: 'customer_email', status: 'skipped', skip_reason: 'recipient_suppressed', attempts: 1 },
  ]);
  // Test-mode allowlist miss (customer path only; mode comes from the env fn).
  await skipCase('16', {
    clientName: 'Not Allowlisted', clientEmail: 'stranger@example.invalid',
    serviceName: 'Haircut', servicePrice: 500,
    date: '2026-11-28', time: '12:30', paymentStatus: 'pay_at_salon', amountPaid: 0,
  }, {}, 'test_recipient_not_allowlisted',
  { BOOKING_RAZORPAY_MODE: 'test', BOOKING_TEST_EMAIL_RECIPIENTS: 'someone.else@example.invalid' });
  // Isolated demo bookings never enqueue (trigger), and a queued demo row is
  // still guarded in the worker.
  const b17 = booking('17');
  await insertBooking(b17, {
    demo: true, clientEmail: 'demo@example.invalid', clientName: 'Demo',
    serviceName: 'Haircut', servicePrice: 500, date: '2026-11-28', time: '13:00',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  await confirm(b17);
  assert.equal((await receiptCounts(b17)).total, 0, 'demo bookings are not enqueued by the trigger');
  await db.query(
    "insert into public.studioflow_booking_receipts (booking_id, channel, details) values ($1, 'customer_email', '{}'::jsonb)",
    [b17]);
  assert.equal(await drain(b17), 1);
  assert.deepEqual(await receiptsFor(b17), [
    { channel: 'customer_email', status: 'skipped', skip_reason: 'demo_booking', attempts: 1 },
  ]);
  // Booking cancelled after enqueue → guard refuses to confirm by email.
  const b18 = booking('18');
  await insertBooking(b18, {
    clientEmail: 'cancelled@example.invalid', clientName: 'Cancelled',
    serviceName: 'Haircut', servicePrice: 500, date: '2026-11-28', time: '13:30',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  });
  await confirm(b18);
  await db.query("update public.studioflow_bookings set status='cancelled' where id=$1", [b18]);
  assert.equal(await drain(b18), 1);
  assert.deepEqual(await receiptsFor(b18), [
    { channel: 'customer_email', status: 'skipped', skip_reason: 'booking_not_confirmed', attempts: 1 },
  ]);

  // --- S5: web checkout coexistence — the BEFORE trigger already enqueues
  // customer+admin; the Phase 05 AFTER trigger must not add a second row. ----
  const b19 = booking('19');
  await insertBooking(b19, {
    clientEmail: 'web@example.invalid', clientName: 'Web Venue',
    clientPhone: '+91 9876543210',
    serviceName: 'Haircut', servicePrice: 500, date: '2026-11-28', time: '18:00',
    paymentStatus: 'pay_at_salon', amountPaid: 0,
  }, { startsAt: '2026-11-28T18:00:00Z', endsAt: '2026-11-28T18:45:00Z' });
  const prepared = await row(
    'select public.studioflow_prepare_web_checkout($1,$2,$3,$4,$5) as result',
    [b19, customer, 'web@example.invalid', 'venue', false]);
  assert.equal(prepared.status, 'confirmed');
  const b19Counts = await receiptCounts(b19);
  assert.deepEqual(b19Counts, { total: 2, customer: 1, admin: 1, whatsapp: 0 },
    'web venue checkout keeps its two receipts; no duplicate customer row');

  // --- S6: static sender/domain contract -----------------------------------
  const envExample = await sql('.env.example');
  assert.ok(envExample.includes('RESEND_FROM_EMAIL="NEXORA SalonOS <notifications@mail.nexorasalon.online>"'),
    '.env.example pins the verified sender');
  const resendDoc = await sql('docs/RESEND_TRANSACTIONAL_EMAIL_SETUP.md');
  assert.ok(resendDoc.includes('mail.nexorasalon.online'),
    'Resend setup doc documents the verified domain');

  // Outbox worker + webhook wiring: the retry cron drains the same queue with
  // the same provider idempotency key, and the webhook verifies the signed
  // callback before persisting lifecycle through studioflow_resend_process_event.
  // (Auth OTP hooks are untouched by this phase and are not part of this flow.)
  const retrySource = await sql('supabase/functions/studioflow-email-retry/index.ts');
  assert.ok(retrySource.includes('studioflow_email_claim_due'),
    'retry worker drains the shared transactional outbox queue (kind-agnostic)');
  assert.ok(retrySource.includes('nexora/${eventKey}'),
    'retry worker reuses the provider Idempotency-Key nexora/<eventKey>');
  assert.ok(retrySource.includes('Idempotency-Key'),
    'retry worker sends the Idempotency-Key header');
  assert.ok(retrySource.includes('"network_or_timeout"') && retrySource.includes('job.kind === "subscription_payment_success"'),
    'retry worker records kind-accurate failure codes (invoice codes only for subscription jobs)');
  const webhookSource = await sql('supabase/functions/resend-webhook/index.ts');
  assert.ok(webhookSource.includes('svix-signature') && webhookSource.includes('verifier.verify'),
    'resend-webhook verifies the signed callback before writing state');
  assert.ok(webhookSource.includes('studioflow_resend_process_event'),
    'resend-webhook persists delivery lifecycle through the shared SQL function');

  // Receipt/outbox composition contract: a retryable pre-existing outbox
  // attempt makes the receipt wait without burning an attempt, transient
  // outbox unavailability is retryable (never a codeless terminal review),
  // and the rollout migration codifies the retry schedule + enqueue guard.
  const receiptsSource = await sql('supabase/functions/studioflow-payments/booking-receipts.ts');
  assert.ok(receiptsSource.includes('awaiting_outbox_retry'),
    'receipt drain waits on a retryable outbox attempt without burning attempts');
  assert.ok(receiptsSource.includes("'transactional_email_failed'"),
    'terminal outbox failures record an explicit receipt error code');
  const resendSource = await sql('supabase/functions/_shared/resendEmail.ts');
  assert.match(resendSource, /suppressionError\) return \{[^}]*retryable: true/,
    'suppression-check unavailability is retryable, not a terminal review');
  assert.match(resendSource, /claimError\) return \{[^}]*retryable: true/,
    'outbox-claim unavailability is retryable, not a terminal review');
  const rolloutMigration = await sql('supabase/migrations/20261208170000_studioflow_email_retry_schedule.sql');
  assert.ok(rolloutMigration.includes('studioflow_email_retry_worker') && rolloutMigration.includes('x-email-worker-token'),
    'email-retry schedule dispatch reads its token only from Vault');
  assert.ok(rolloutMigration.includes("cron.schedule('studioflow-email-retry', '*/5 * * * *'"),
    'email-retry schedule is declarative at five minutes');
  assert.ok(rolloutMigration.includes("coalesce(new.payload->>'amountPaid', '') ~"),
    'non-web enqueue parses amountPaid only behind a numeric-pattern guard');
  assert.ok(rolloutMigration.includes("raise warning 'non-web booking receipt enqueue failed"),
    'non-web enqueue never aborts the booking write over a queue failure');
  assert.ok(rolloutMigration.includes('drop trigger if exists studioflow_enqueue_booking_confirmation_receipt'),
    'superseded 20261208040000 enqueue trigger is dropped so the coverage trigger is authoritative');
  assert.ok(rolloutMigration.includes("kind<>'subscription_payment_success' and attempts<5\n            and created_at>now()-interval '20 hours'"),
    'mark_failed non-subscription horizon matches the documented 20-hour policy');

  // No real network: every provider call in this run went through the mock.
  assert.ok(deliveries.every(item => item.url === 'https://api.resend.com/emails'));

  console.log('PASS: Phase 05 booking confirmation — template unit suite (escaping, mobile, text fallback, https-only, no secret leak, full rows), non-web enqueue trigger (idempotent double-apply), transactional outbox dispatch (event key, duplicate suppression, outage retry), webhook lifecycle + suppression wiring, all skip reasons, auth fallback, branch content, web coexistence, retry/webhook contract, sender contract.');
} finally {
  await db.close();
}
