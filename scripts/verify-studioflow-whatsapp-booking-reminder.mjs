// Offline behavior gate for the one-hour WhatsApp booking reminder.
// Uses PGlite and a VM-executed Edge handler with fake Meta transport only.
// No hosted Supabase project, real phone, credential, or Meta request is used.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const bookingModalSource = readFileSync('src/components/BookingModal.tsx', 'utf8');
assert.match(bookingModalSource, /const \[whatsappReminderConsent, setWhatsappReminderConsent\] = useState\(false\)/,
  'one-hour reminder consent defaults to off');
assert.match(bookingModalSource, /Send my booking receipt to this WhatsApp number/);
assert.match(bookingModalSource, /one hour before it starts\. This is separate from the booking receipt and is not marketing/,
  'reminder consent is distinct from booking-receipt and marketing consent');
assert.match(bookingModalSource, /saveBookingWhatsAppReminderPreference\(reservedBooking\.current\.id, true\)/);
assert.match(bookingModalSource, /Reminder consent is optional;[\s\S]{0,160}block a booking or payment/);
const reminderConsentFlow = bookingModalSource.match(/if \(whatsappReminderConsent\) \{([\s\S]*?)\n    \} else \{/);
assert.ok(reminderConsentFlow, 'booking flow handles the optional preference separately');
assert.doesNotMatch(reminderConsentFlow[1], /\bthrow\b/,
  'a failure to persist optional reminder consent does not block checkout');
const paymentClientSource = readFileSync('src/lib/platformPayments.ts', 'utf8');
assert.match(paymentClientSource, /studioflow_save_booking_whatsapp_reminder_preference/);

// The canonical offline replay applies this migration twice after its
// booking/WhatsApp prerequisites and asserts its ACLs and secret-free setup.
const { db } = await createOfflineMigratedDb();

const owner = 'a7a00000-0000-4000-8000-000000000001';
const customer = 'a7a00000-0000-4000-8000-000000000002';
const otherCustomer = 'a7a00000-0000-4000-8000-000000000003';
const bookingIds = {
  due: 'b7a00000-0000-4000-8000-000000000001',
  move: 'b7a00000-0000-4000-8000-000000000002',
  cancel: 'b7a00000-0000-4000-8000-000000000003',
  complete: 'b7a00000-0000-4000-8000-000000000004',
  invalid: 'b7a00000-0000-4000-8000-000000000005',
  phoneChanged: 'b7a00000-0000-4000-8000-000000000006',
  retryExhausted: 'b7a00000-0000-4000-8000-000000000007',
  ambiguous: 'b7a00000-0000-4000-8000-000000000008',
};
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const actor = async (id, role = 'authenticated') => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id || '']);
  if (role) await db.exec(`set role ${role}`);
};

await db.query('insert into auth.users(id,email) values($1,$2),($3,$4),($5,$6) on conflict(id) do nothing', [
  owner, 'owner@example.invalid', customer, 'customer@example.invalid', otherCustomer, 'other@example.invalid',
]);
const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const hours = days.map(day => ({ day, enabled: true, fromTime: '00:00', toTime: '23:59' }));
const websiteContent = {
  profile: { businessName: 'Reminder QA Salon', businessHours: hours },
  services: [{ id: 'cut', name: 'Haircut', category: 'Hair', description: 'QA service', price: 800, durationMinutes: 30 }],
  stylists: [{ id: 'one', name: 'QA Stylist', schedule: hours }],
};
await db.query('insert into public.studioflow_accounts(user_id,draft) values($1,$2) on conflict(user_id) do update set draft=excluded.draft', [owner, {
  profile: { businessName: 'Reminder QA Salon', operatingHours: hours },
  services: websiteContent.services,
  stylists: websiteContent.stylists,
}]);
await db.query(`insert into public.studioflow_websites(owner_id,slug,content)
  values($1,'wa-reminder-qa', $2) on conflict(owner_id) do update set content=excluded.content`, [owner, websiteContent]);

function indiaDateTimeParts(value) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(value).map(({ type, value: part }) => [type, part]));
}
async function insertPending(id, startOffsetMinutes, phone = '+919876543210') {
  const now = new Date();
  const todayInIndia = indiaDateTimeParts(now);
  // Use an 08:00 IST base with the existing offsets so every isolated fixture
  // stays within the all-day QA schedule, even when the verifier runs near
  // midnight in India. The offsets still keep bookings clear of one another.
  const firstLocalSlot = new Date(Date.UTC(
    Number(todayInIndia.year), Number(todayInIndia.month) - 1, Number(todayInIndia.day), 2, 30,
  ));
  if (firstLocalSlot <= now) firstLocalSlot.setUTCDate(firstLocalSlot.getUTCDate() + 1);
  const start = new Date(firstLocalSlot.getTime() + startOffsetMinutes * 60_000);
  const end = new Date(start.getTime() + 30 * 60_000);
  const localStart = indiaDateTimeParts(start);
  const payload = {
    clientName: 'QA Customer', clientPhone: phone, clientEmail: 'customer@example.invalid',
    serviceId: 'cut', serviceName: 'Haircut', servicePrice: 800, stylistName: 'QA Stylist',
    date: `${localStart.year}-${localStart.month}-${localStart.day}`,
    time: `${localStart.hour}:${localStart.minute}`, status: 'pending',
  };
  await db.query(`insert into public.studioflow_bookings
      (id,owner_id,customer_id,stylist_id,starts_at,ends_at,status,payload)
    values($1,$2,$3,'one',$4,$5,'pending',$6)`, [id, owner, customer, start.toISOString(), end.toISOString(), payload]);
  return start;
}
async function saveConsent(id, value = true, identity = customer) {
  await actor(identity);
  const result = await one('select public.studioflow_save_booking_whatsapp_reminder_preference($1,$2) saved', [id, value]);
  await db.exec('reset role');
  return result.saved;
}
async function confirm(id) {
  await db.query("update public.studioflow_bookings set status='confirmed' where id=$1", [id]);
}

assert.equal((await one("select has_function_privilege('anon','public.studioflow_save_booking_whatsapp_reminder_preference(uuid,boolean)','execute') allowed")).allowed, false);
assert.equal((await one("select has_function_privilege('authenticated','public.studioflow_save_booking_whatsapp_reminder_preference(uuid,boolean)','execute') allowed")).allowed, true);
assert.equal((await one("select has_table_privilege('authenticated','public.studioflow_booking_whatsapp_reminders','select') allowed")).allowed, false);
assert.equal((await one("select has_table_privilege('service_role','public.studioflow_booking_whatsapp_reminders','update') allowed")).allowed, true);

// The customer, not the salon owner or a phone match, controls booking consent.
const dueStart = await insertPending(bookingIds.due, 180);
assert.equal(await saveConsent(bookingIds.due, true), true);
await actor(owner);
await assert.rejects(
  () => db.query('select public.studioflow_save_booking_whatsapp_reminder_preference($1,true)', [bookingIds.due]),
  /Booking not found|access denied/i,
);
await db.exec('reset role');
await actor(owner);
await assert.rejects(
  () => db.query('update public.studioflow_bookings set whatsapp_reminder_opt_in=false where id=$1', [bookingIds.due]),
  /Reminder consent must be changed/i,
);
await db.exec('reset role');
await confirm(bookingIds.due);
let dueJob = await one('select * from public.studioflow_booking_whatsapp_reminders where booking_id=$1 and revision=1', [bookingIds.due]);
assert.equal(dueJob.status, 'pending');
assert.equal(dueJob.event_key, `whatsapp-booking-reminder:${bookingIds.due}:r1`);
assert.equal(new Date(dueJob.due_at).getTime() - dueStart.getTime(), -60 * 60_000, 'reminder due time is exactly one hour before starts_at');
assert.equal(new Date(dueJob.next_attempt_at).getTime(), new Date(dueJob.due_at).getTime());
assert.equal(await saveConsent(bookingIds.due, false), false, 'the customer can withdraw consent after confirmation');
assert.equal((await one('select status from public.studioflow_booking_whatsapp_reminders where booking_id=$1 and revision=1', [bookingIds.due])).status, 'skipped');
assert.equal(await saveConsent(bookingIds.due, true), true, 'the customer can re-consent to a future confirmed booking');
assert.equal((await one('select status from public.studioflow_booking_whatsapp_reminders where booking_id=$1 and revision=1', [bookingIds.due])).status, 'pending',
  'explicit re-consent can re-queue a prior not-opted-in skip without creating a second row');
await db.query("update public.studioflow_bookings set status='confirmed' where id=$1", [bookingIds.due]);
assert.equal((await one('select count(*)::int n from public.studioflow_booking_whatsapp_reminders where booking_id=$1', [bookingIds.due])).n, 1,
  'repeated confirmation cannot create a duplicate revision row');
// Fast-forward only the isolated QA row so its scheduled claim is due now.
await db.query('update public.studioflow_booking_whatsapp_reminders set due_at=now(),next_attempt_at=now() where booking_id=$1 and revision=1', [bookingIds.due]);

// Claim/acknowledge is one-shot: a second simultaneous-style claim sees the
// sending lease, and a successful Meta acceptance is never claimed again.
let claimed = await db.query('select * from public.studioflow_claim_booking_whatsapp_reminders(8)');
assert.equal(claimed.rows.length, 1);
assert.equal(claimed.rows[0].status, 'sending');
assert.equal(claimed.rows[0].attempt_count, 1);
assert.equal((await db.query('select * from public.studioflow_claim_booking_whatsapp_reminders(8)')).rows.length, 0);
assert.equal((await one(`select public.studioflow_finish_booking_whatsapp_reminder(
  $1,1,'accepted',null,'wamid.offline-accepted',200,null) saved`, [bookingIds.due])).saved, true);
assert.equal((await one('select status from public.studioflow_booking_whatsapp_reminders where booking_id=$1 and revision=1', [bookingIds.due])).status, 'accepted');
assert.equal((await db.query('select * from public.studioflow_claim_booking_whatsapp_reminders(8)')).rows.length, 0);

// The SQL claim path itself suppresses a changed destination number before
// returning a job to the Edge worker; the worker's second check is defense in depth.
await insertPending(bookingIds.phoneChanged, 220);
assert.equal(await saveConsent(bookingIds.phoneChanged, true), true);
await confirm(bookingIds.phoneChanged);
await db.query(`update public.studioflow_bookings
  set payload=jsonb_set(payload,'{clientPhone}',to_jsonb('+919999999999'::text)) where id=$1`, [bookingIds.phoneChanged]);
assert.equal((await db.query('select * from public.studioflow_claim_booking_whatsapp_reminders(8)')).rows.length, 0,
  'SQL claim does not return a reminder after the current booking phone diverges from consent');
const changedPhoneJob = await one('select status,last_error_code from public.studioflow_booking_whatsapp_reminders where booking_id=$1', [bookingIds.phoneChanged]);
assert.deepEqual(changedPhoneJob, { status: 'skipped', last_error_code: 'consent_phone_mismatch' });

// A move gets a fresh revision and due time; the old pending revision is
// canceled. Cancellation and completion close the remaining queue row.
await insertPending(bookingIds.move, 260);
assert.equal(await saveConsent(bookingIds.move, true), true);
await confirm(bookingIds.move);
await db.query("update public.studioflow_bookings set starts_at=starts_at+interval '2 hours', ends_at=ends_at+interval '2 hours' where id=$1", [bookingIds.move]);
const moved = await one('select slot_revision,starts_at from public.studioflow_bookings where id=$1', [bookingIds.move]);
assert.equal(moved.slot_revision, 2);
const revisions = await db.query('select revision,status,due_at from public.studioflow_booking_whatsapp_reminders where booking_id=$1 order by revision', [bookingIds.move]);
assert.deepEqual(revisions.rows.map(row => [row.revision, row.status]), [[1, 'cancelled'], [2, 'pending']]);
assert.equal(new Date(revisions.rows[1].due_at).getTime(), new Date(moved.starts_at).getTime() - 60 * 60_000);
await db.query("update public.studioflow_bookings set status='cancelled' where id=$1", [bookingIds.move]);
assert.equal((await one('select status from public.studioflow_booking_whatsapp_reminders where booking_id=$1 and revision=2', [bookingIds.move])).status, 'cancelled');

await insertPending(bookingIds.cancel, 320);
assert.equal(await saveConsent(bookingIds.cancel, true), true);
await confirm(bookingIds.cancel);
await db.query("update public.studioflow_bookings set status='cancelled' where id=$1", [bookingIds.cancel]);
assert.equal((await one('select status,last_error_code from public.studioflow_booking_whatsapp_reminders where booking_id=$1', [bookingIds.cancel])).last_error_code, 'booking_cancelled');

await insertPending(bookingIds.complete, 360);
assert.equal(await saveConsent(bookingIds.complete, true), true);
await confirm(bookingIds.complete);
await db.query("update public.studioflow_bookings set status='completed' where id=$1", [bookingIds.complete]);
assert.equal((await one('select status,last_error_code from public.studioflow_booking_whatsapp_reminders where booking_id=$1', [bookingIds.complete])).last_error_code, 'booking_completed');

// Invalid details return false instead of throwing, so an optional WhatsApp
// preference can never block the existing booking/checkout path.
await insertPending(bookingIds.invalid, 420, 'not-a-phone');
assert.equal(await saveConsent(bookingIds.invalid, true), false);
assert.equal((await one('select status from public.studioflow_bookings where id=$1', [bookingIds.invalid])).status, 'pending');
assert.equal((await one('select whatsapp_reminder_opt_in from public.studioflow_bookings where id=$1', [bookingIds.invalid])).whatsapp_reminder_opt_in, false);

// Retry exhaustion is terminal but preserves the NOT NULL next-attempt column.
await insertPending(bookingIds.retryExhausted, 500);
assert.equal(await saveConsent(bookingIds.retryExhausted, true), true);
await confirm(bookingIds.retryExhausted);
await db.query('update public.studioflow_booking_whatsapp_reminders set due_at=now(),next_attempt_at=now() where booking_id=$1', [bookingIds.retryExhausted]);
for (let attempt = 1; attempt <= 5; attempt += 1) {
  const attemptRows = await db.query('select * from public.studioflow_claim_booking_whatsapp_reminders(8)');
  assert.equal(attemptRows.rows.length, 1);
  assert.equal(attemptRows.rows[0].attempt_count, attempt);
  assert.equal((await one(`select public.studioflow_finish_booking_whatsapp_reminder(
    $1,1,'retry','offline_retry',null,503,null) saved`, [bookingIds.retryExhausted])).saved, true);
  if (attempt < 5) {
    await db.query('update public.studioflow_booking_whatsapp_reminders set due_at=now(),next_attempt_at=now() where booking_id=$1', [bookingIds.retryExhausted]);
  }
}
const exhaustedJob = await one('select status,retryable,next_attempt_at,last_error_code from public.studioflow_booking_whatsapp_reminders where booking_id=$1', [bookingIds.retryExhausted]);
assert.equal(exhaustedJob.status, 'failed');
assert.equal(exhaustedJob.retryable, false);
assert.ok(exhaustedJob.next_attempt_at, 'terminal retry exhaustion never writes NULL to next_attempt_at');
assert.equal(exhaustedJob.last_error_code, 'retry_limit_reached');
assert.equal((await db.query('select * from public.studioflow_claim_booking_whatsapp_reminders(8)')).rows.length, 0,
  'retry-exhausted reminders are not claimable again');

await insertPending(bookingIds.ambiguous, 620);
assert.equal(await saveConsent(bookingIds.ambiguous, true), true);
await confirm(bookingIds.ambiguous);
await db.query('update public.studioflow_booking_whatsapp_reminders set due_at=now(),next_attempt_at=now() where booking_id=$1', [bookingIds.ambiguous]);
assert.equal((await db.query('select * from public.studioflow_claim_booking_whatsapp_reminders(8)')).rows.length, 1);
assert.equal((await one(`select public.studioflow_finish_booking_whatsapp_reminder(
  $1,1,'review','ambiguous_transport_failure',null,null,null) saved`, [bookingIds.ambiguous])).saved, true);
const ambiguousJob = await one('select status,retryable,next_attempt_at from public.studioflow_booking_whatsapp_reminders where booking_id=$1', [bookingIds.ambiguous]);
assert.equal(ambiguousJob.status, 'review');
assert.equal(ambiguousJob.retryable, false);
assert.ok(ambiguousJob.next_attempt_at);
assert.equal((await db.query('select * from public.studioflow_claim_booking_whatsapp_reminders(8)')).rows.length, 0,
  'an ambiguous provider failure requires review and cannot be blindly re-sent');

// Verify that the declarative scheduler remains inert until an owner supplies
// its Vault token. No real secret is created by the migration.
assert.equal((await one('select studioflow_private.dispatch_booking_whatsapp_reminders() request_id')).request_id, null);

// Execute the actual Edge handler in Node with a fake Supabase client and Meta.
const workerToken = 'a'.repeat(64);
const encryptionKey = Buffer.alloc(32, 7);
const iv = Buffer.alloc(12, 3);
const encryptionKeyObject = await webcrypto.subtle.importKey('raw', encryptionKey, { name: 'AES-GCM' }, false, ['encrypt']);
const encrypted = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, encryptionKeyObject, new TextEncoder().encode('fixture-meta-access-token'));
const connection = {
  owner_id: owner,
  phone_number_id: '123456789012345',
  connection_status: 'connected',
  webhook_subscribed: true,
  access_token_ciphertext: Buffer.from(encrypted).toString('base64'),
  access_token_iv: iv.toString('base64'),
};
const settings = {
  SUPABASE_URL: 'https://example.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-role',
  STUDIOFLOW_BOOKING_WHATSAPP_REMINDER_WORKER_TOKEN: workerToken,
  STUDIOFLOW_BOOKING_REMINDER_TEMPLATE: 'studioflow_booking_reminder',
  STUDIOFLOW_BOOKING_REMINDER_LANGUAGE: 'en_US',
  META_GRAPH_API_VERSION: 'v27.0',
};
const workerState = {};
function makeWorkerBooking(overrides = {}) {
  return {
    id: bookingIds.due,
    owner_id: owner,
    customer_id: customer,
    status: 'confirmed',
    slot_revision: 2,
    starts_at: new Date(Date.now() + 35 * 60_000).toISOString(),
    whatsapp_reminder_opt_in: true,
    whatsapp_reminder_consented_at: new Date().toISOString(),
    whatsapp_reminder_consented_phone: '919876543210',
    payload: { clientName: 'QA Customer', clientPhone: '+91 98765 43210', serviceName: 'Haircut', demo: false },
    ...overrides,
  };
}
function makeWorkerJob(revision = 2) {
  return {
    booking_id: bookingIds.due,
    owner_id: owner,
    revision,
    event_key: `whatsapp-booking-reminder:${bookingIds.due}:r${revision}`,
    attempt_count: 1,
  };
}
function filters(rows, conditions) {
  return rows.filter(row => conditions.every(([key, value]) => row?.[key] === value));
}
function createFakeDb() {
  return {
    async rpc(name, args = {}) {
      if (name === 'studioflow_claim_booking_whatsapp_reminders') {
        const claimedRows = workerState.claimRows || [];
        workerState.claimRows = [];
        return { data: claimedRows, error: null };
      }
      if (name === 'studioflow_finish_booking_whatsapp_reminder') {
        workerState.finishes ||= [];
        workerState.finishes.push(args);
        return { data: true, error: null };
      }
      if (name === 'nexora_whatsapp_token_key') return { data: encryptionKey.toString('base64'), error: null };
      throw new Error('Unexpected RPC ' + name);
    },
    from(table) {
      const query = { table, conditions: [], operation: 'select', values: null, returning: false };
      query.select = function () { this.returning = true; return this; };
      query.eq = function (key, value) { this.conditions.push([key, value]); return this; };
      query.insert = function (values) { this.operation = 'insert'; this.values = values; return this; };
      query.update = function (values) { this.operation = 'update'; this.values = values; return this; };
      query.maybeSingle = function () { return execute(this, true); };
      query.then = function (resolve, reject) { return execute(this, false).then(resolve, reject); };
      return query;
    },
  };
}
function execute(query, single) {
  const { table, conditions, operation, values } = query;
  if (table === 'studioflow_bookings' && operation === 'select') {
    workerState.bookingReadCount = (workerState.bookingReadCount || 0) + 1;
    const mutation = workerState.mutateBookingOnRead;
    if (mutation?.read === workerState.bookingReadCount) {
      workerState.booking = { ...workerState.booking, ...mutation.values };
    }
    return Promise.resolve({ data: filters([workerState.booking], conditions)[0] || null, error: null });
  }
  if (table === 'salon_whatsapp_connections' && operation === 'select') {
    return Promise.resolve({ data: filters([connection], conditions)[0] || null, error: null });
  }
  if (table === 'salon_whatsapp_conversations') {
    if (operation === 'select') return Promise.resolve({ data: filters(workerState.conversations || [], conditions)[0] || null, error: null });
    if (operation === 'insert') {
      const existing = filters(workerState.conversations || [], [['owner_id', values.owner_id], ['customer_wa_id', values.customer_wa_id]])[0];
      if (existing) return Promise.resolve({ data: null, error: { code: '23505' } });
      workerState.conversations ||= [];
      workerState.conversations.push({ ...values });
      return Promise.resolve({ data: null, error: null });
    }
    if (operation === 'update') {
      const rows = filters(workerState.conversations || [], conditions);
      rows.forEach(row => Object.assign(row, values));
      return Promise.resolve({ data: null, error: null });
    }
  }
  if (table === 'salon_whatsapp_message_log') {
    workerState.logs ||= [];
    if (operation === 'insert') {
      const row = { id: `log-${workerState.logs.length + 1}`, ...values };
      workerState.logs.push(row);
      return Promise.resolve({ data: single && query.returning ? { id: row.id } : null, error: null });
    }
    if (operation === 'update') {
      const rows = filters(workerState.logs, conditions);
      rows.forEach(row => Object.assign(row, values));
      return Promise.resolve({ data: null, error: null });
    }
  }
  if (table === 'studioflow_websites' && operation === 'select') {
    return Promise.resolve({ data: { content: { profile: { businessName: 'Reminder QA Salon' } } }, error: null });
  }
  throw new Error(`Unexpected table/op ${table}/${operation}`);
}

workerState.booking = makeWorkerBooking();
workerState.claimRows = [];
workerState.conversations = [];
workerState.logs = [];
workerState.finishes = [];
globalThis.__bookingWhatsAppReminderDb = createFakeDb();
globalThis.Deno = {
  env: { get: key => settings[key] || '' },
  serve: handler => { globalThis.__bookingWhatsAppReminderHandler = handler; },
};
const bundled = await build({
  entryPoints: ['supabase/functions/studioflow-booking-whatsapp-reminder/index.ts'],
  bundle: true, format: 'esm', platform: 'node', write: false,
  plugins: [{
    name: 'supabase-reminder-test-client',
    setup(builder) {
      builder.onResolve({ filter: /^npm:@supabase\/supabase-js@/ }, () => ({ path: 'supabase-client', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
        contents: 'export function createClient(){return globalThis.__bookingWhatsAppReminderDb}', loader: 'js',
      }));
    },
  }],
});
await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const handler = globalThis.__bookingWhatsAppReminderHandler;
assert.equal(typeof handler, 'function');
const request = (token = workerToken) => new Request('https://example.invalid/functions/v1/studioflow-booking-whatsapp-reminder', {
  method: 'POST',
  headers: { 'x-studioflow-booking-whatsapp-reminder-token': token, 'content-type': 'application/json' },
  body: '{}',
});
async function runWorker(job, booking, conversationRows, transport, options = {}) {
  workerState.claimRows = job ? [job] : [];
  workerState.booking = booking;
  workerState.bookingReadCount = 0;
  workerState.mutateBookingOnRead = options.mutateBookingOnRead || null;
  workerState.conversations = conversationRows;
  workerState.logs = [];
  workerState.finishes = [];
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: new Headers(init.headers), body: JSON.parse(init.body) });
    return transport();
  };
  const response = await handler(request());
  return { response: await response.json(), status: response.status, calls, logs: workerState.logs, finishes: workerState.finishes };
}

let result = await runWorker(makeWorkerJob(), makeWorkerBooking(), [], () => Response.json({ messages: [{ id: 'wamid.offline-1' }] }));
assert.equal(result.status, 200);
assert.equal(result.response.accepted, 1);
assert.equal(result.calls.length, 1);
assert.equal(result.calls[0].url, 'https://graph.facebook.com/v27.0/123456789012345/messages');
assert.equal(result.calls[0].headers.get('authorization'), 'Bearer fixture-meta-access-token');
assert.equal(result.calls[0].body.messaging_product, 'whatsapp');
assert.equal(result.calls[0].body.type, 'template');
assert.equal(result.calls[0].body.to, '919876543210');
assert.equal(result.calls[0].body.template.name, 'studioflow_booking_reminder');
assert.equal(result.calls[0].body.template.language.code, 'en_US');
assert.equal(result.calls[0].body.template.components[0].parameters.length, 4);
assert.match(result.calls[0].body.template.components[0].parameters[3].text, /IST/);
assert.equal(result.finishes[0].p_outcome, 'accepted');
assert.equal(result.finishes[0].p_provider_message_id, 'wamid.offline-1');
assert.equal(result.logs[0].delivery_status, 'sent');
assert.equal(workerState.conversations[0].conversation_status, 'closed', 'template-only recipients are visible in the owner inbox');
assert.ok(workerState.conversations[0].last_outbound_at, 'successful send updates only the outbound timestamp');

result = await runWorker(makeWorkerJob(), makeWorkerBooking(), [], () => {
  throw new Error('a booking cancelled during setup must not be contacted');
}, { mutateBookingOnRead: { read: 2, values: { status: 'cancelled' } } });
assert.equal(result.calls.length, 0, 'the final pre-dispatch booking read suppresses a newly cancelled booking');
assert.equal(result.finishes[0].p_outcome, 'skipped');
assert.equal(result.finishes[0].p_error_code, 'booking_not_current_or_not_consented');

result = await runWorker(makeWorkerJob(), makeWorkerBooking(), [], () => {
  throw new Error('a changed destination must be re-claimed before dispatch');
}, { mutateBookingOnRead: { read: 2, values: {
  payload: { clientName: 'QA Customer', clientPhone: '+1 202 555 0149', serviceName: 'Haircut', demo: false },
  whatsapp_reminder_consented_phone: '12025550149',
} } });
assert.equal(result.calls.length, 0, 'a newly consented phone is retried only after a fresh claim and opt-out check');
assert.equal(result.finishes[0].p_outcome, 'retry');
assert.equal(result.finishes[0].p_error_code, 'booking_phone_changed_during_dispatch');

// A rejected/invalid token or missing template fails before any queue claim.
const invalidTokenResponse = await handler(request('wrong-token'));
assert.equal(invalidTokenResponse.status, 401);
settings.STUDIOFLOW_BOOKING_REMINDER_TEMPLATE = '';
assert.equal((await handler(request())).status, 503);
settings.STUDIOFLOW_BOOKING_REMINDER_TEMPLATE = 'studioflow_booking_reminder';

result = await runWorker(makeWorkerJob(), makeWorkerBooking(), [{ owner_id: owner, customer_wa_id: '919876543210', flow_state: { optOut: true } }], () => {
  throw new Error('opted-out recipient must not be contacted');
});
assert.equal(result.calls.length, 0);
assert.equal(result.finishes[0].p_outcome, 'skipped');
assert.equal(result.finishes[0].p_error_code, 'customer_opted_out');

result = await runWorker(makeWorkerJob(), makeWorkerBooking({ payload: { clientPhone: 'invalid', clientName: 'QA', serviceName: 'Haircut' } }), [], () => {
  throw new Error('invalid phone must not be contacted');
});
assert.equal(result.calls.length, 0);
assert.equal(result.finishes[0].p_error_code, 'missing_or_invalid_phone');

for (const status of ['cancelled', 'completed', 'no_show', 'pending']) {
  result = await runWorker(makeWorkerJob(), makeWorkerBooking({ status }), [], () => {
    throw new Error('non-confirmed booking must not be contacted');
  });
  assert.equal(result.calls.length, 0, `${status} booking is suppressed`);
  assert.equal(result.finishes[0].p_outcome, 'skipped');
}
result = await runWorker(makeWorkerJob(2), makeWorkerBooking({ slot_revision: 3 }), [], () => {
  throw new Error('stale revision must not be contacted');
});
assert.equal(result.calls.length, 0);
assert.equal(result.finishes[0].p_error_code, 'booking_not_current_or_not_consented');

// Known Meta throttles and structured 5xx rejections receive bounded retries;
// ambiguous 5xx/transport outcomes are sent to review to avoid duplicates.
result = await runWorker(makeWorkerJob(), makeWorkerBooking(), [{ flow_state: {} }], () =>
  Response.json({ error: { code: 4 } }, { status: 429, headers: { 'Retry-After': '90' } }));
assert.equal(result.response.retried, 1);
assert.equal(result.finishes[0].p_outcome, 'retry');
assert.equal(result.finishes[0].p_provider_http_status, 429);
assert.equal(result.finishes[0].p_retry_after_seconds, 90);
assert.equal(result.logs[0].delivery_status, 'failed');

result = await runWorker(makeWorkerJob(), makeWorkerBooking(), [{ flow_state: {} }], () =>
  Response.json({ error: { code: 2 } }, { status: 503 }));
assert.equal(result.finishes[0].p_outcome, 'retry');
assert.equal(result.finishes[0].p_provider_http_status, 503);

result = await runWorker(makeWorkerJob(), makeWorkerBooking(), [{ flow_state: {} }], () =>
  new Response('temporary provider failure', { status: 503 }));
assert.equal(result.finishes[0].p_outcome, 'review');
assert.equal(result.finishes[0].p_error_code, 'meta_5xx_ambiguous');

result = await runWorker(makeWorkerJob(), makeWorkerBooking(), [{ flow_state: {} }], () => {
  throw new Error('simulated ambiguous network timeout after request dispatch');
});
assert.equal(result.finishes[0].p_outcome, 'review');
assert.equal(result.finishes[0].p_error_code, 'ambiguous_transport_failure');

result = await runWorker(makeWorkerJob(), makeWorkerBooking(), [{ flow_state: {} }], () =>
  Response.json({ messages: [] }, { status: 200 }));
assert.equal(result.finishes[0].p_outcome, 'review');
assert.equal(result.finishes[0].p_error_code, 'provider_ack_missing');

result = await runWorker(makeWorkerJob(), makeWorkerBooking(), [{ flow_state: {} }], () =>
  Response.json({ error: { code: 100 } }, { status: 400 }));
assert.equal(result.finishes[0].p_outcome, 'failed');
assert.equal(result.finishes[0].p_provider_http_status, 400);

console.log('PASS: one-hour WhatsApp reminders schedule at the current booking revision, allow confirmed-booking consent changes, recheck the current phone and STOP state, suppress stale/cancelled jobs, and use the approved Meta template path. SQL retries stay NOT NULL and bounded; ambiguous sends require review to prevent duplicates. All proof is local PGlite/mock only; no real WhatsApp message was sent.');
