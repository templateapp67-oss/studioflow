import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import emailHandler from '../api/email/[action]';
import { bookingEmailHandler, emailStatusHandler } from '../server/bookingEmail';
import { bookingEmailFeedback } from '../src/lib/emailFeedback';

const BOOKING = '11111111-1111-4111-8111-111111111111';
const bookingId = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;

function responder() {
  const state = { status: 0, body: null as any, headers: {} as Record<string, string> };
  const res: any = {
    status(code: number) { state.status = code; return res; },
    json(body: unknown) { state.body = body; return state; },
    setHeader(name: string, value: string) { state.headers[name] = value; },
  };
  return { res, state };
}

async function call(handler: any, req: any) {
  const { res, state } = responder();
  await handler(req, res);
  return state;
}

const resendCalls: any[] = [];
const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

function installFetch() {
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input);
    if (url.includes('/auth/v1/user')) {
      const token = (init?.headers?.Authorization || '').replace(/^Bearer\s+/i, '');
      if (token === 'bad-token') return { ok: false, status: 401, json: async () => ({}) } as any;
      const id = token === 'owner-token' ? 'owner-1' : token === 'other-token' ? 'other-1' : 'customer-1';
      const email = token === 'owner-token' ? 'owner@example.com' : 'customer@example.com';
      return { ok: true, status: 200, json: async () => ({ id, email }) } as any;
    }
    if (url.includes('/rest/v1/studioflow_bookings')) {
      const token = (init?.headers?.Authorization || '').replace(/^Bearer\s+/i, '');
      if (token === 'other-token') return { ok: true, status: 200, json: async () => [] } as any;
      const id = decodeURIComponent(url.split('id=eq.')[1].split('&')[0]);
      const index = Number(id.slice(-12));
      const payload: any = {
        clientEmail: 'customer@example.com',
        clientName: '<script>alert(1)</script>',
        serviceName: 'Haircut & Spa',
        servicePrice: 1000,
        amountPaid: 250,
        stylistName: 'Asha',
        date: '2026-11-07',
        time: '10:00',
      };
      // Walk-in bookings carry a placeholder address; home bookings carry an
      // on-site address instead of the salon's.
      if (index === 7) payload.clientEmail = 'walkin@guest.in';
      if (index === 8) {
        payload.serviceType = 'home_service';
        payload.homeServiceAddress = '12 MG Road, Jaipur';
        payload.salonAddress = 'NEXORA Jaipur';
      }
      return {
        ok: true,
        status: 200,
        json: async () => [{
          id,
          owner_id: 'owner-1',
          customer_id: 'customer-1',
          status: 'confirmed',
          payload,
        }],
      } as any;
    }
    if (url.includes('api.resend.com/emails')) {
      resendCalls.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ id: 'email-1' }) } as any;
    }
    throw new Error(`Unexpected fetch: ${url}`);
  }) as any;
}

function baseReq(overrides: any = {}) {
  const { body: bodyOverrides, ...rest } = overrides;
  return {
    method: 'POST',
    headers: { authorization: 'Bearer customer-token' },
    body: {
      type: 'confirmation',
      bookingRef: BOOKING,
      to: 'customer@example.com',
      salonName: 'NEXORA Salon',
      ...bodyOverrides,
    },
    ...rest,
  };
}

try {
  installFetch();
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'publishable-test-key';
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM_EMAIL;

  let result = await call(bookingEmailHandler, baseReq({ headers: {} }));
  assert.equal(result.status, 401, 'missing JWT must be rejected');
  result = await call(bookingEmailHandler, baseReq({ body: { bookingRef: 'NX-BOOKING' } }));
  assert.equal(result.status, 400, 'legacy non-UUID booking reference must be rejected');
  result = await call(bookingEmailHandler, baseReq({ headers: { authorization: 'Bearer bad-token' } }));
  assert.equal(result.status, 401, 'invalid JWT must be rejected');
  result = await call(bookingEmailHandler, baseReq({ body: { to: 'attacker@example.com' } }));
  assert.equal(result.status, 403, 'caller cannot redirect email to an arbitrary recipient');
  result = await call(bookingEmailHandler, baseReq({ headers: { authorization: 'Bearer other-token' }, body: { bookingRef: bookingId(2) } }));
  assert.equal(result.status, 404, 'RLS-invisible booking must not be emailed');
  result = await call(bookingEmailHandler, baseReq({ body: { bookingRef: bookingId(3) } }));
  assert.equal(result.status, 503, 'unconfigured Resend must fail honestly');
  assert.equal(result.body.simulated, undefined, 'no simulated success may be returned');
  assert.equal(resendCalls.length, 0, 'unconfigured provider must not be called');

  // The Node adapter keeps the documented degrade path: without an explicit
  // sender it uses Resend's sandbox sender rather than refusing to send
  // (docs/SECRETS-AND-TOKENS-HARDENING.md). Verify that stays true, and that an
  // explicit sender still wins.
  process.env.RESEND_API_KEY = 're_test_key';
  result = await call(bookingEmailHandler, baseReq({ body: { bookingRef: bookingId(4) } }));
  assert.equal(resendCalls[0].from, 'StudioFlow <onboarding@resend.dev>', 'documented sandbox fallback must remain');

  resendCalls.length = 0;
  process.env.RESEND_FROM_EMAIL = 'NEXORA Salon <bookings@nexora.test>';
  result = await call(bookingEmailHandler, baseReq({ body: { bookingRef: bookingId(4) } }));
  assert.equal(result.status, 200);
  // Resend acceptance is not delivery: only the signed webhook confirms it.
  assert.equal(result.body.delivered, false, 'acceptance must never be reported as delivery');
  assert.equal(result.body.accepted, true);
  assert.match(String(result.body.notice), /delivery will be confirmed by webhook/);
  assert.equal(result.body.to, 'customer@example.com');
  assert.equal(result.body.subject, `Booking confirmed — ${bookingId(4)}`, 'Node must render the shared Edge subject');
  assert.equal(resendCalls.length, 1, 'a single provider call per send');
  assert.equal(resendCalls[0].to[0], 'customer@example.com', 'recipient must come from the stored booking');
  assert.equal(resendCalls[0].from, 'NEXORA Salon <bookings@nexora.test>');
  assert.equal(resendCalls[0].subject, `Booking confirmed — ${bookingId(4)}`);
  assert.ok(resendCalls[0].html.includes('&lt;script&gt;'), 'stored/client HTML must be escaped');
  assert.ok(!resendCalls[0].html.includes('<script>alert(1)</script>'));
  assert.ok(resendCalls[0].html.includes('Haircut &amp; Spa'), 'service name belongs in the shared template body');
  assert.ok(resendCalls[0].text.includes('Haircut & Spa'), 'plain-text part must be rendered too');
  assert.ok(resendCalls[0].html.includes('₹1,000.00') && resendCalls[0].html.includes('₹750.00'), 'INR totals must be formatted');
  assert.equal(
    bookingEmailFeedback(result.body, 'customer@example.com'),
    'Email accepted by Resend; delivery will be confirmed by webhook.',
    'the UI must repeat the honest notice, never claim delivery',
  );
  assert.match(bookingEmailFeedback({ success: true }, 'customer@example.com'), /delivery is not confirmed/);
  assert.doesNotMatch(bookingEmailFeedback(result.body, 'customer@example.com'), /delivered to/);
  assert.equal(result.body.simulated, undefined, 'acceptance must not be dressed up as simulated success');

  result = await call(bookingEmailHandler, baseReq({ headers: { authorization: 'Bearer owner-token' }, body: { bookingRef: bookingId(5), type: 'reminder', to: 'customer@example.com' } }));
  assert.equal(result.status, 200, 'owner may send a reminder for their booking');
  assert.equal(result.body.type, 'reminder');
  assert.equal(result.body.subject, `Appointment reminder — ${bookingId(5)}`, 'reminder subject must match the Edge template');
  assert.ok(resendCalls[1].text.includes('Appointment reminder'));

  // Placeholder walk-in addresses are refused by the Edge function; the Node
  // path used to hand them straight to Resend.
  result = await call(bookingEmailHandler, baseReq({ body: { bookingRef: bookingId(7), to: 'walkin@guest.in' } }));
  assert.equal(result.status, 409, 'placeholder @guest.in recipients must be refused');
  assert.equal(result.body.error, 'This booking has no customer email address. Add a valid email before sending.');
  assert.equal(resendCalls.length, 2, 'a refused recipient must not reach the provider');

  // Home-service bookings must render the on-site address block instead of the
  // salon address row, which the Node path previously could not do at all.
  const beforeHome = resendCalls.length;
  result = await call(bookingEmailHandler, baseReq({ body: { bookingRef: bookingId(8) } }));
  assert.equal(result.status, 200);
  assert.equal(resendCalls.length, beforeHome + 1);
  const home = resendCalls[resendCalls.length - 1];
  assert.ok(home.html.includes('Home service details'));
  assert.ok(home.html.includes('12 MG Road, Jaipur'));
  assert.ok(home.text.includes('Home service address: 12 MG Road, Jaipur'));
  assert.ok(!home.html.includes('Salon address'), 'a home booking must not print the salon address');

  const limitedBooking = bookingId(6);
  for (let i = 0; i < 5; i++) {
    result = await call(bookingEmailHandler, baseReq({ body: { bookingRef: limitedBooking } }));
    assert.equal(result.status, 200);
  }
  result = await call(bookingEmailHandler, baseReq({ body: { bookingRef: limitedBooking } }));
  assert.equal(result.status, 429, 'per-user/booking/type throttle must engage');
  assert.equal(result.headers['Retry-After'], '600');

  const status = await call(emailStatusHandler, { method: 'GET' });
  assert.equal(status.status, 200);
  assert.equal(status.body.configured, true);
  assert.equal(status.body.mode, 'live');
  assert.equal(status.body.from, 'NEXORA Salon <bookings@nexora.test>', 'status must report the sender actually used');
  delete process.env.RESEND_FROM_EMAIL;
  const sandboxSender = await call(emailStatusHandler, { method: 'GET' });
  assert.equal(sandboxSender.body.from, 'StudioFlow <onboarding@resend.dev>');
  process.env.RESEND_FROM_EMAIL = 'NEXORA Salon <bookings@nexora.test>';
  delete process.env.RESEND_API_KEY;
  const unconfiguredStatus = await call(emailStatusHandler, { method: 'GET' });
  assert.equal(unconfiguredStatus.body.mode, 'unconfigured');

  assert.equal(bookingEmailFeedback({ success: true, delivered: true }, 'a@b.com'), 'Confirmation email delivered to a@b.com.');
  assert.match(bookingEmailFeedback({ success: true, delivered: false, simulated: true }, 'a@b.com'), /delivery is not confirmed/);
  assert.equal(bookingEmailFeedback({ success: false, error: 'Nope' }, 'a@b.com', 'Reminder'), 'Nope');

  const server = readFileSync('server.ts', 'utf8');
  assert.ok(server.includes('app.get("/api/email-service-status", publicStatusProbeLimit, emailStatusHandler)'), 'email-service-status GET must be registered behind the public probe limiter');
  assert.ok(server.includes('app.post("/api/send-booking-email", strictBody(BOOKING_EMAIL_SCHEMA'), 'send-booking-email must register the strict booking-email validator');
  const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8'));
  assert.deepEqual(rewrites.find((route: { source: string }) => route.source === '/api/send-booking-email'),
    { source: '/api/send-booking-email', destination: '/api/email/send' });
  assert.deepEqual(rewrites.find((route: { source: string }) => route.source === '/api/email-service-status'),
    { source: '/api/email-service-status', destination: '/api/email/status' });
  for (const url of ['/api/send-booking-email', '/api/email/send?source=preview']) {
    const response = await call(emailHandler, baseReq({ url, headers: {} }));
    assert.equal(response.status, 401, 'both send paths require authentication');
  }
  for (const url of ['/api/email-service-status', '/api/email/status']) {
    const response = await call(emailHandler, { method: 'GET', url });
    assert.equal(response.status, 200);
    assert.equal(response.body.mode, 'unconfigured');
    assert.equal(response.headers['Cache-Control'], 'no-store');
  }
  assert.equal((await call(emailHandler, { method: 'GET', url: '/api/email/unknown' })).status, 404);
  const edge = readFileSync('supabase/functions/studioflow-booking-emails/index.ts', 'utf8');
  assert.ok(edge.includes('/auth/v1/user') && edge.includes('/rest/v1/studioflow_bookings'));
  assert.ok(edge.includes('Booking email recipient must match the email saved on the booking.'));
  assert.ok(!edge.includes('simulated: true'), 'Edge fallback must not report simulated delivery as success');
  assert.ok(edge.includes('Email delivery is not configured.'));
  assert.ok(edge.includes("endsWith('@guest.in')"), 'Edge must keep refusing placeholder recipients');
  assert.ok(edge.includes("'Request body failed validation.'"), 'Edge must refuse unknown event types like Node');

  // G-05 parity: one template module and one payload mapper, no runtime-local
  // subject, markup, defaults, coercion or escaping. Cross-runtime behaviour is
  // executed in scripts/verify-booking-email-parity.mjs.
  const nodeHandler = readFileSync('server/bookingEmail.ts', 'utf8');
  const template = readFileSync('supabase/functions/_shared/bookingEmailTemplate.ts', 'utf8');
  const transport = readFileSync('supabase/functions/_shared/resendEmail.ts', 'utf8');
  assert.ok(template.includes('export function bookingEmailTemplate'), 'shared template must own the email body');
  assert.ok(template.includes('export function bookingEmailInput'), 'shared mapper must own field precedence and defaults');
  assert.ok(nodeHandler.includes('_shared/bookingEmailTemplate'), 'Node path must import the shared module');
  assert.ok(edge.includes('_shared/bookingEmailTemplate'), 'Edge path must import the shared module');
  assert.ok(nodeHandler.includes('bookingEmailInput') && edge.includes('bookingEmailInput'), 'both runtimes must map payloads through the shared mapper');
  assert.ok(transport.includes('from "./bookingEmailTemplate.ts"'), 'Edge transport must re-export the shared template');
  assert.ok(!nodeHandler.includes('Reminder: Your appointment tomorrow'), 'Node must not keep its own subject copy');
  assert.ok(!nodeHandler.includes('Booking Confirmed:'), 'Node must not keep its own subject copy');
  assert.ok(!nodeHandler.includes('<div style="max-width:560px'), 'Node must not keep its own HTML body');
  for (const [label, source] of [['Node', nodeHandler], ['Edge', edge]] as const) {
    assert.ok(!/function money\(/.test(source), `${label} must not keep its own amount coercion`);
    assert.ok(!/function escapeHtml\(/.test(source), `${label} must not keep its own escaping`);
    assert.ok(!/DEFAULT_SALON_NAME|'Salon Service'/.test(source), `${label} must not keep its own fallbacks`);
  }
  const subjects = template.match(/Booking confirmed —|Appointment reminder —/g) || [];
  assert.equal(subjects.length, 2, 'the shared template owns the only subject formats');

  console.log('PASS: booking email requires JWT + booking RLS, binds stored recipients, escapes HTML, throttles, refuses placeholder recipients, renders the shared Node/Edge template, reports acceptance (not delivery), preserves legacy paths and gives honest UI feedback. No live email sent.');
} finally {
  globalThis.fetch = originalFetch;
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  Object.assign(process.env, originalEnv);
}
