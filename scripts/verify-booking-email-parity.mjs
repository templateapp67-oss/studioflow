// G-05 parity: run BOTH real booking-email runtimes and compare what they send.
//
// `server/bookingEmail.ts` (Node/Vercel) and
// `supabase/functions/studioflow-booking-emails` (Deno Edge) are bundled here,
// driven with the same stored booking, and their captured Resend requests are
// compared byte for byte. The Edge handler runs under a fake `Deno` with a
// stubbed Supabase client, so no provider request, credential or real booking
// is used.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const moduleFromBundle = async (options) => {
  const built = await build({ bundle: true, format: 'esm', platform: 'node', write: false, ...options });
  const source = built.outputFiles[0].text;
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
};

/* ------------------------------------------------------------------ */
/* 1. Bundle the three modules under test                             */
/* ------------------------------------------------------------------ */
const shared = await moduleFromBundle({
  entryPoints: ['supabase/functions/_shared/bookingEmailTemplate.ts'],
});

const nodeRuntime = await moduleFromBundle({
  entryPoints: ['server/bookingEmail.ts'],
});

let edgeHandler = null;
const EDGE_ENV = {};
globalThis.Deno = {
  env: { get: (name) => EDGE_ENV[name] },
  serve: (handler) => { edgeHandler = handler; },
};
await moduleFromBundle({
  entryPoints: ['supabase/functions/studioflow-booking-emails/index.ts'],
  plugins: [{
    name: 'stub-supabase-client',
    setup(builder) {
      builder.onResolve({ filter: /^npm:@supabase\/supabase-js/ }, () => ({ path: 'supabase', namespace: 'parity' }));
      builder.onLoad({ filter: /.*/, namespace: 'parity' }, () => ({
        contents: 'export const createClient = () => globalThis.__parityDb;',
        loader: 'js',
      }));
    },
  }],
});
assert.equal(typeof nodeRuntime.bookingEmailHandler, 'function', 'Node handler must bundle and load');
assert.equal(typeof edgeHandler, 'function', 'Edge handler must register through Deno.serve');

/* ------------------------------------------------------------------ */
/* 2. Fake provider / database / auth transports                      */
/* ------------------------------------------------------------------ */
const BOOKING_REF = (n) => `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`;
const sent = { node: [], edge: [] };
let runtime = 'node';
let storedRef = '';
let bookingLookups = 0;
let storedPayload = {};

const json = (status, body) => ({ ok: status < 400, status, json: async () => body });

globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (url.includes('/auth/v1/user')) {
    const token = String(init.headers?.Authorization || init.headers?.authorization || '').replace(/^Bearer\s+/i, '');
    if (token === 'bad-token') return json(401, {});
    return json(200, { id: token === 'owner-token' ? 'owner-1' : 'customer-1', email: 'customer@example.com' });
  }
  if (url.includes('/rest/v1/studioflow_bookings')) {
    bookingLookups += 1;
    const id = decodeURIComponent(url.split('id=eq.')[1].split('&')[0]);
    if (id !== storedRef) return json(200, []);
    return json(200, [{
      id,
      owner_id: 'owner-1',
      customer_id: 'customer-1',
      status: 'confirmed',
      payload: storedPayload,
    }]);
  }
  if (url.includes('/rest/v1/rpc/studioflow_edge_rate_limit_claim')) {
    return json(200, { allowed: true, retryAfterSeconds: 0 });
  }
  if (url.endsWith('api.resend.com/emails')) {
    const headers = init.headers || {};
    sent[runtime].push({
      headers,
      idempotencyKey: headers['Idempotency-Key'] || headers['idempotency-key'],
      body: JSON.parse(init.body),
    });
    return json(200, { id: `resend-${sent[runtime].length}` });
  }
  throw new Error(`Unexpected fetch: ${url}`);
};

// The Edge transport writes to the durable outbox through the service client.
globalThis.__parityDb = {
  async rpc(name) {
    if (name === 'studioflow_email_claim') return { data: { claimed: true, status: 'claimed' }, error: null };
    return { data: null, error: null };
  },
  from() {
    return {
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    };
  },
};

Object.assign(process.env, {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon-parity-key',
  RESEND_API_KEY: 're_parity_key',
  RESEND_FROM_EMAIL: 'NEXORA Salon <bookings@nexora.test>',
});
// No service key on the Node side: it must never claim through the service role,
// so its limiter runs on the bounded per-process budget for this harness.
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
Object.assign(EDGE_ENV, {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon-parity-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-parity-key',
  RESEND_API_KEY: 're_parity_key',
  RESEND_FROM_EMAIL: 'NEXORA Salon <bookings@nexora.test>',
});

/* ------------------------------------------------------------------ */
/* 3. Drivers                                                          */
/* ------------------------------------------------------------------ */
async function runNode(body, { token = 'customer-token', method = 'POST' } = {}) {
  runtime = 'node';
  const state = { status: 0, body: null, headers: {} };
  const res = {
    status(code) { state.status = code; return res; },
    json(payload) { state.body = payload; return state; },
    setHeader(name, value) { state.headers[name] = value; },
  };
  await nodeRuntime.bookingEmailHandler({ method, headers: { authorization: `Bearer ${token}` }, body }, res);
  return state;
}

async function runEdge(body, { token = 'customer-token', method = 'POST' } = {}) {
  runtime = 'edge';
  const request = new Request('https://edge.test/studioflow-booking-emails', {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  });
  const response = await edgeHandler(request);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

function loadBooking(ref, payload) {
  storedRef = ref;
  storedPayload = payload;
}

let checks = 0;
const failures = [];
function ok(label, condition) {
  checks += 1;
  if (!condition) failures.push(label);
}

/* ------------------------------------------------------------------ */
/* 4. Same booking -> identical customer email                        */
/* ------------------------------------------------------------------ */
const FIXTURES = [
  {
    name: 'confirmation with full stored payload',
    type: 'confirmation',
    payload: {
      clientEmail: 'customer@example.com',
      clientName: '<script>alert(1)</script>',
      bookingReference: 'NX-JPR-12345',
      salonName: 'NEXORA Jaipur',
      serviceName: 'Haircut & Spa',
      stylistName: 'Asha',
      date: 'Friday, 27 November 2026',
      time: '5:30 PM',
      servicePrice: 2000,
      amountPaid: 500,
      salonAddress: '12 MG Road',
      salonCity: 'Jaipur',
      salonPhone: '+91 98765 43210',
    },
  },
  {
    name: 'reminder',
    type: 'reminder',
    payload: {
      clientEmail: 'customer@example.com',
      clientName: 'Asha',
      serviceName: 'Hair spa',
      servicePrice: 1200,
      amountPaid: 0,
      date: '2026-11-28',
      time: '10:00',
      salonName: 'NEXORA Jaipur',
    },
  },
  {
    name: 'home-service booking',
    type: 'confirmation',
    payload: {
      clientEmail: 'customer@example.com',
      clientName: 'Ravi',
      serviceName: 'Home facial',
      serviceType: 'home_service',
      homeServiceAddress: '44 Lake View Road, Jaipur',
      homeServiceInstructions: 'Call on arrival',
      salonAddress: '12 MG Road',
      salonCity: 'Jaipur',
      servicePrice: 3500,
      amountPaid: 1000,
    },
  },
  {
    name: 'minimal payload (defaults)',
    type: 'confirmation',
    payload: { clientEmail: 'customer@example.com' },
  },
  {
    name: 'legacy body-only values',
    type: 'confirmation',
    payload: { clientEmail: 'customer@example.com' },
    body: { clientName: 'Legacy Guest', servicePrice: 999, amountPaid: 99, salonCity: 'Udaipur' },
  },
  {
    name: 'blank stylist name is not invented',
    type: 'confirmation',
    payload: { clientEmail: 'customer@example.com', clientName: 'Asha', stylistName: '   ', servicePrice: 500 },
  },
  {
    name: 'non-IST time zone',
    type: 'confirmation',
    payload: { clientEmail: 'customer@example.com', timeZone: 'Asia/Dubai', date: '2026-11-28', time: '10:00' },
  },
];

const rendered = {};
for (let index = 0; index < FIXTURES.length; index += 1) {
  const fixture = FIXTURES[index];
  const ref = BOOKING_REF(index + 1);
  loadBooking(ref, fixture.payload);

  const nodeResult = await runNode({ type: fixture.type, bookingRef: ref, ...(fixture.body || {}) });
  const edgeResult = await runEdge({ type: fixture.type, bookingRef: ref, ...(fixture.body || {}) });

  ok(`[${fixture.name}] Node accepted the send`, nodeResult.status === 200 && nodeResult.body?.success === true);
  ok(`[${fixture.name}] Edge accepted the send`, edgeResult.status === 200 && edgeResult.body?.success === true);

  const nodeMail = sent.node[sent.node.length - 1];
  const edgeMail = sent.edge[sent.edge.length - 1];
  ok(`[${fixture.name}] Node sent exactly one email`, Boolean(nodeMail));
  ok(`[${fixture.name}] Edge sent exactly one email`, Boolean(edgeMail));
  if (!nodeMail || !edgeMail) continue;

  ok(`[${fixture.name}] subject is identical`, edgeMail.body.subject === nodeMail.body.subject);
  ok(`[${fixture.name}] HTML body is identical`, edgeMail.body.html === nodeMail.body.html);
  ok(`[${fixture.name}] plain-text body is identical`, edgeMail.body.text === nodeMail.body.text);
  ok(`[${fixture.name}] sender is identical`, edgeMail.body.from === nodeMail.body.from);
  ok(`[${fixture.name}] recipients are identical`, JSON.stringify(edgeMail.body.to) === JSON.stringify(nodeMail.body.to));
  ok(`[${fixture.name}] recipient is the stored booking email`, nodeMail.body.to[0] === 'customer@example.com');
  ok(`[${fixture.name}] response subject matches the sent subject`, edgeResult.body.subject === nodeMail.body.subject
    && nodeResult.body.subject === edgeMail.body.subject);
  ok(`[${fixture.name}] neither runtime claims delivery`, nodeResult.body.delivered === false && edgeResult.body.delivered === false);
  ok(`[${fixture.name}] both report acceptance`, nodeResult.body.accepted === true && edgeResult.body.accepted === true);

  rendered[fixture.name] = nodeMail.body;
}

/* ------------------------------------------------------------------ */
/* 5. Content rules shared by both runtimes                           */
/* ------------------------------------------------------------------ */
const full = rendered['confirmation with full stored payload'];
ok('customer HTML is escaped in both runtimes', full.html.includes('&lt;script&gt;') && !full.html.includes('<script>alert(1)</script>'));
ok('service name is escaped', full.html.includes('Haircut &amp; Spa'));
ok('INR totals are formatted', full.html.includes('₹2,000.00') && full.html.includes('₹1,500.00'));
ok('salon address and city are combined', full.html.includes('12 MG Road, Jaipur'));
ok('phone number is rendered', full.html.includes('+91 98765 43210'));
ok('human booking reference is used', full.subject === 'Booking confirmed — NX-JPR-12345');
ok('plain-text part carries the same facts', full.text.includes('Haircut & Spa') && full.text.includes('Booking: NX-JPR-12345'));

const home = rendered['home-service booking'];
ok('home-service address replaces the salon address', home.html.includes('Home service details')
  && home.html.includes('44 Lake View Road, Jaipur') && !home.html.includes('Salon address'));
ok('home-service instructions are rendered', home.html.includes('Call on arrival'));

const minimal = rendered['minimal payload (defaults)'];
ok('missing customer name falls back to Guest', minimal.text.includes('Hello Guest'));
ok('missing service name falls back to Salon Service', minimal.text.includes('Service: Salon Service'));
ok('missing date is explained instead of rendered empty', minimal.html.includes('To be confirmed by the salon'));
ok('blank stylist removes the professional row', !rendered['blank stylist name is not invented'].html.includes('Professional'));

const legacy = rendered['legacy body-only values'];
ok('legacy body-only values reach the email', legacy.text.includes('Hello Legacy Guest')
  && legacy.html.includes('₹999.00') && legacy.html.includes('Udaipur'));

const dubai = rendered['non-IST time zone'];
ok('non-IST bookings do not print IST', !dubai.html.includes(' IST') && dubai.html.includes('10:00'));

ok('only confirmation and reminder subjects exist in either runtime',
  Object.values(rendered).every((mail) => /^(Booking confirmed|Appointment reminder) — /.test(mail.subject)));

/* ------------------------------------------------------------------ */
/* 6. Guard parity                                                    */
/* ------------------------------------------------------------------ */
const GHOST = '33333333-3333-4333-8333-333333333333';

loadBooking(GHOST, { clientEmail: 'walkin@guest.in', clientName: 'Walk-in' });
const before = { node: sent.node.length, edge: sent.edge.length };
const nodeGuest = await runNode({ type: 'confirmation', bookingRef: GHOST });
const edgeGuest = await runEdge({ type: 'confirmation', bookingRef: GHOST });
ok('placeholder @guest.in recipient is refused by both', nodeGuest.status === 409 && edgeGuest.status === 409);
ok('placeholder refusal messages match', nodeGuest.body.error === edgeGuest.body.error);
ok('placeholder refusal sends nothing', sent.node.length === before.node && sent.edge.length === before.edge);

const MISMATCH = '44444444-4444-4444-8444-444444444444';
loadBooking(MISMATCH, { clientEmail: 'customer@example.com', clientName: 'Asha' });
const nodeRedirect = await runNode({ type: 'confirmation', bookingRef: MISMATCH, to: 'attacker@example.com' });
const edgeRedirect = await runEdge({ type: 'confirmation', bookingRef: MISMATCH, to: 'attacker@example.com' });
ok('caller-chosen recipient is refused by both', nodeRedirect.status === 403 && edgeRedirect.status === 403);
ok('recipient-override messages match', nodeRedirect.body.error === edgeRedirect.body.error);

const nodeBadToken = await runNode({ type: 'confirmation', bookingRef: MISMATCH }, { token: 'bad-token' });
const edgeBadToken = await runEdge({ type: 'confirmation', bookingRef: MISMATCH }, { token: 'bad-token' });
ok('expired session is refused by both', nodeBadToken.status === 401 && edgeBadToken.status === 401);
ok('expired-session messages match', nodeBadToken.body.error === edgeBadToken.body.error);

const lookupsBeforeBadRef = bookingLookups;
const nodeBadRef = await runNode({ type: 'confirmation', bookingRef: 'NX-BOOKING' });
const edgeBadRef = await runEdge({ type: 'confirmation', bookingRef: 'NX-BOOKING' });
ok('non-UUID booking reference is refused by both', nodeBadRef.status === 400 && edgeBadRef.status === 400);
ok('an invalid reference never reaches a booking lookup', bookingLookups === lookupsBeforeBadRef);

const nodeBadType = await runNode({ type: 'cancellation', bookingRef: MISMATCH });
const edgeBadType = await runEdge({ type: 'cancellation', bookingRef: MISMATCH });
ok('unknown event types are refused by both instead of sending a wrong email',
  nodeBadType.status === 400 && edgeBadType.status === 400);
ok('unknown-type messages match', nodeBadType.body.error === edgeBadType.body.error);

const nodeGet = await runNode(null, { method: 'GET' });
const edgeGet = await runEdge(null, { method: 'GET' });
ok('Node refuses GET with 405', nodeGet.status === 405);
ok('Edge serves its status contract on GET (documented difference)', edgeGet.status === 200 && edgeGet.body.configured === true);

/* ------------------------------------------------------------------ */
/* 7. Documented transport differences (not content drift)            */
/* ------------------------------------------------------------------ */
const lastNode = sent.node[sent.node.length - 1];
const lastEdge = sent.edge[sent.edge.length - 1];
ok('Edge sends an idempotency key from the durable outbox', typeof lastEdge.idempotencyKey === 'string' && lastEdge.idempotencyKey.startsWith('nexora/booking-'));
ok('Node sends no idempotency key (no outbox table in that runtime)', lastNode.idempotencyKey === undefined);
ok('Edge tags the send for provider analytics', Array.isArray(lastEdge.body.tags) && lastEdge.body.tags.length === 2);
ok('Node keeps a lean provider payload', lastNode.body.tags === undefined);

/* ------------------------------------------------------------------ */
/* 8. Shared mapper unit rules                                        */
/* ------------------------------------------------------------------ */
const mapper = shared.bookingEmailInput;
const precedence = mapper({
  bookingReference: 'ref-1',
  recipientEmail: 'a@b.co',
  payload: { clientName: 'Stored', servicePrice: 10 },
  body: { clientName: 'Body', servicePrice: 20, amountPaid: 5 },
});
ok('stored payload wins over the request body', precedence.customerName === 'Stored' && precedence.totalAmount === 10);
ok('body fills only values the record never stored', precedence.amountPaid === 5);
ok('zero amounts survive', mapper({ bookingReference: 'r', recipientEmail: 'a@b.co', payload: { servicePrice: 0 } }).totalAmount === 0);
ok('negative amounts clamp to zero', mapper({ bookingReference: 'r', recipientEmail: 'a@b.co', payload: { servicePrice: -50 } }).totalAmount === 0);
ok('non-numeric amounts become zero', mapper({ bookingReference: 'r', recipientEmail: 'a@b.co', payload: { servicePrice: 'abc' } }).totalAmount === 0);
ok('blank strings fall through to defaults', mapper({ bookingReference: 'r', recipientEmail: 'a@b.co', payload: { clientName: '  ' } }).customerName === 'Guest');
ok('time zone defaults to Asia/Kolkata', mapper({ bookingReference: 'r', recipientEmail: 'a@b.co' }).timeZone === 'Asia/Kolkata');
const truncated = mapper({ bookingReference: 'r', recipientEmail: 'a@b.co', payload: { serviceName: 'x'.repeat(400) } });
ok('field limits are applied in the shared mapper', truncated.serviceName.length === 160);
ok('snake_case payload aliases are honoured', mapper({
  bookingReference: 'r',
  recipientEmail: 'a@b.co',
  payload: { home_service_address: 'Home 1', service_mode: 'at_home', time_zone: 'Asia/Dubai' },
}).homeServiceAddress === 'Home 1');

/* ------------------------------------------------------------------ */
/* 9. Payment receipts stay Edge-only by design                       */
/* ------------------------------------------------------------------ */
const transport = readFileSync('supabase/functions/_shared/resendEmail.ts', 'utf8');
ok('payment receipt template is exported for the Edge payment function', transport.includes('export function paymentReceiptTemplate'));
for (const nodeFile of ['server/bookingEmail.ts', 'server/staffInviteEmail.ts']) {
  ok(`${nodeFile} implements no payment receipt`, !readFileSync(nodeFile, 'utf8').includes('paymentReceiptTemplate'));
}

/* ------------------------------------------------------------------ */
const verdict = failures.length === 0;
console.log(`${verdict ? 'ok' : 'FAIL'} verify-booking-email-parity — ${checks - failures.length}/${checks} checks passed`);
if (!verdict) {
  for (const failure of failures) console.error(`  x ${failure}`);
  process.exitCode = 1;
}
