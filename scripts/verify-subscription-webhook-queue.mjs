import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const migration = readFileSync('supabase/migrations/20261211100000_subscription_webhook_durable_ingress.sql', 'utf8');
const db = new PGlite({ extensions: { pgcrypto } });

await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role;
  create schema studioflow_commercial;
  create table studioflow_commercial.subscription_webhook_events (
    id uuid primary key default gen_random_uuid(),
    provider text not null check (provider='razorpay'),
    provider_event_id text not null,
    event_type text not null,
    payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
    status text not null default 'received' check (status in ('received','processing','processed','failed')),
    attempts integer not null default 0,
    claimed_at timestamptz,
    received_at timestamptz not null default now(),
    processed_at timestamptz,
    last_error text,
    unique(provider,provider_event_id)
  );
  create table studioflow_commercial.subscription_test_webhook_events (
    id uuid primary key default gen_random_uuid(),
    provider text not null default 'razorpay' check (provider='razorpay'),
    provider_event_id text not null,
    event_type text not null,
    payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
    status text not null default 'received' check (status in ('received','processing','processed','failed')),
    attempts integer not null default 0,
    claimed_at timestamptz,
    received_at timestamptz not null default now(),
    processed_at timestamptz,
    last_error text,
    unique(provider,provider_event_id)
  );
`);
await db.exec(migration);
await db.exec(migration); // idempotent re-application in the disposable database.
const { rows: acl } = await db.query(`
  select
    has_function_privilege('anon','public.enqueue_subscription_webhook(text,text,text,text)','EXECUTE') as anon_enqueue,
    has_function_privilege('authenticated','public.enqueue_subscription_webhook(text,text,text,text)','EXECUTE') as auth_enqueue,
    has_function_privilege('service_role','public.enqueue_subscription_webhook(text,text,text,text)','EXECUTE') as service_enqueue,
    has_function_privilege('anon','public.claim_subscription_test_webhook_events(integer)','EXECUTE') as anon_claim,
    has_function_privilege('authenticated','public.claim_subscription_test_webhook_events(integer)','EXECUTE') as auth_claim,
    has_function_privilege('service_role','public.claim_subscription_test_webhook_events(integer)','EXECUTE') as service_claim,
    has_table_privilege('anon','studioflow_commercial.subscription_webhook_events','SELECT') as anon_table_read,
    has_table_privilege('authenticated','studioflow_commercial.subscription_webhook_events','SELECT') as auth_table_read
`);
assert.deepEqual(acl[0], {
  anon_enqueue: false,
  auth_enqueue: false,
  service_enqueue: true,
  anon_claim: false,
  auth_claim: false,
  service_claim: true,
  anon_table_read: false,
  auth_table_read: false,
}, 'raw payload receipt and claim RPCs remain service-role-only');

const eventId = 'evt_queue_fixture_0001';
const payload = '{"id":"evt_queue_fixture_0001","event":"payment.captured","payload":{"payment":{"entity":{"id":"pay_fixture123","order_id":"order_fixture123"}}}}';
const hash = createHash('sha256').update(payload, 'utf8').digest('hex');
const enqueue = async (rpc, id, type, digest, raw) => (await db.query(
  `select public.${rpc}($1,$2,$3,$4) as result`, [id, type, digest, raw],
)).rows[0].result;
const claim = async (rpc, limit = 1) => (await db.query(
  `select public.${rpc}($1) as result`, [limit],
)).rows[0].result;

const firstReceipt = await enqueue('enqueue_subscription_webhook', eventId, 'payment.captured', hash, payload);
assert.equal(firstReceipt.accepted, true);
assert.equal(firstReceipt.duplicate, false);
assert.equal(firstReceipt.status, 'received');

const liveClaim = await claim('claim_subscription_webhook_events');
assert.equal(liveClaim.events.length, 1);
assert.equal(liveClaim.events[0].provider_event_id, eventId);
assert.equal(liveClaim.events[0].raw_payload, payload);
assert.equal(liveClaim.events[0].payload_sha256, hash);
const liveRow = (await db.query(
  'select status,attempts from studioflow_commercial.subscription_webhook_events where provider_event_id=$1', [eventId],
)).rows[0];
assert.equal(liveRow.status, 'processing');
assert.equal(liveRow.attempts, 1);
assert.equal((await claim('claim_subscription_webhook_events')).events.length, 0, 'fresh processing lease cannot be claimed concurrently');

const duplicate = await enqueue('enqueue_subscription_webhook', eventId, 'payment.captured', hash, payload);
assert.equal(duplicate.accepted, true);
assert.equal(duplicate.duplicate, true);
assert.equal(duplicate.status, 'processing');
await assert.rejects(
  () => enqueue('enqueue_subscription_webhook', eventId, 'payment.captured', 'b'.repeat(64), payload),
  /WEBHOOK_EVENT_PAYLOAD_CONFLICT/,
);

// Worker lease expiry safely recovers a crashed claim without concurrent claims.
await db.query(
  "update studioflow_commercial.subscription_webhook_events set claimed_at=clock_timestamp()-interval '6 minutes' where provider_event_id=$1",
  [eventId],
);
const recovered = await claim('claim_subscription_webhook_events');
assert.equal(recovered.events.length, 1);
assert.equal((await db.query(
  'select attempts from studioflow_commercial.subscription_webhook_events where provider_event_id=$1', [eventId],
)).rows[0].attempts, 2);
assert.equal((await db.query(
  'select studioflow_commercial.finish_subscription_webhook_event($1,true,null) as finished', [eventId],
)).rows[0].finished, true);
assert.equal((await db.query(
  'select status,raw_payload from studioflow_commercial.subscription_webhook_events where provider_event_id=$1', [eventId],
)).rows[0].raw_payload, null, 'successful processing drops raw payload while retaining the receipt hash');
const processedDuplicate = await enqueue('enqueue_subscription_webhook', eventId, 'payment.captured', hash, payload);
assert.equal(processedDuplicate.status, 'processed');
assert.equal((await db.query(
  'select raw_payload from studioflow_commercial.subscription_webhook_events where provider_event_id=$1', [eventId],
)).rows[0].raw_payload, null, 'duplicate deliveries do not restore processed raw payloads');

// A separate Test Mode ledger accepts the same provider ID without crossing into live rows.
const testReceipt = await enqueue('enqueue_subscription_test_webhook', eventId, 'payment.captured', hash, payload);
assert.equal(testReceipt.accepted, true);
assert.equal(testReceipt.duplicate, false);
assert.equal((await claim('claim_subscription_test_webhook_events')).events.length, 1);
assert.equal((await db.query(
  'select studioflow_commercial.finish_subscription_test_webhook_event($1,false,$2) as finished', [eventId, 'WORKER_PROCESSING_FAILED'],
)).rows[0].finished, true);
assert.equal((await db.query(
  'select raw_payload from studioflow_commercial.subscription_test_webhook_events where provider_event_id=$1', [eventId],
)).rows[0].raw_payload, payload, 'failed events retain the raw payload for retry');
assert.equal((await claim('claim_subscription_test_webhook_events')).events.length, 1, 'failed receipts can be reclaimed');
assert.equal((await db.query('select count(*)::int as count from studioflow_commercial.subscription_webhook_events')).rows[0].count, 1);
assert.equal((await db.query('select count(*)::int as count from studioflow_commercial.subscription_test_webhook_events')).rows[0].count, 1);

await assert.rejects(
  () => enqueue('enqueue_subscription_webhook', 'evt_bad_payload_0001', 'payment.captured', hash, '{"event":"payment.failed"}'),
  /INVALID_WEBHOOK_RECEIPT/,
);
const oversizedPayload = `{"event":"payment.captured","padding":"${'x'.repeat(65 * 1024)}"}`;
await assert.rejects(
  () => enqueue('enqueue_subscription_webhook', 'evt_oversized_0001', 'payment.captured', hash, oversizedPayload),
  /INVALID_WEBHOOK_RECEIPT/,
);
await assert.rejects(
  () => claim('claim_subscription_webhook_events', 0),
  /INVALID_WEBHOOK_CLAIM_LIMIT/,
);

await db.close();
console.log('PASS: durable webhook receipt, exact payload/hash retention, conflict-safe duplicate acknowledgement, worker claim/recovery, size/metadata guards, and Test/Live ledger isolation.');
console.log('SECURITY: anonymous_can_enqueue=false customer_can_claim=false backend_can_enqueue=true');
