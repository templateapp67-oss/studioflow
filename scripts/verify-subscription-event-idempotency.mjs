import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const migration = readFileSync('supabase/migrations/20261211103000_subscription_event_idempotency.sql', 'utf8');
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role;
  create schema studioflow_commercial;
  create table studioflow_commercial.subscription_orders(
    id uuid primary key, owner_id uuid not null, provider text not null,
    amount_paise bigint not null, status text not null default 'pending'
  );
  create table studioflow_commercial.subscription_payment_attempts(
    owner_id uuid not null, order_id uuid not null, provider_payment_id text primary key,
    status text not null, amount_paise bigint not null, currency text not null,
    error_code text, error_description text
  );
  create table studioflow_commercial.subscription_payment_events(
    id uuid primary key, owner_id uuid not null, workspace_term_id uuid not null,
    provider text not null, provider_reference text not null, entry_kind text not null,
    amount_paise bigint not null, currency text not null
  );
  create table studioflow_commercial.subscription_refunds(
    id uuid primary key default gen_random_uuid(), owner_id uuid not null,
    workspace_term_id uuid not null, capture_event_id uuid not null,
    provider_refund_id text unique not null, amount_paise bigint not null,
    currency text not null, status text not null, reason text, updated_at timestamptz default now()
  );
  create table studioflow_commercial.subscription_credit_notes(
    id uuid primary key, credit_note_number text not null, refund_id uuid unique not null,
    pdf_storage_path text, pdf_sha256 text
  );
`);
await db.exec(migration);
await db.exec(migration);

const owner = '11111111-1111-4111-8111-111111111111';
const otherOwner = '22222222-2222-4222-8222-222222222222';
const orderId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const secondOrderId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const termId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const captureId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
await db.query(`insert into studioflow_commercial.subscription_orders(id,owner_id,provider,amount_paise,status)
  values($1,$2,$3,$4,'pending'),($5,$6,$3,$4,'pending')`, [orderId, owner, 'razorpay', 1000, secondOrderId, otherOwner]);
const recordAttempt = async (id, status, order = orderId, errorCode = null, errorDescription = null) => (await db.query(
  'select studioflow_commercial.record_subscription_payment_attempt($1,$2,$3,$4,$5,$6,$7) as result',
  [order, id, status, 1000, 'INR', errorCode, errorDescription],
)).rows[0].result;

const firstAuthorization = await recordAttempt('pay_fixture01', 'authorized');
assert.equal(firstAuthorization.status, 'authorized', 'verified authorization is persisted as an authorized attempt');
assert.equal((await db.query('select count(*)::int as n from studioflow_commercial.subscription_payment_attempts where provider_payment_id=$1', ['pay_fixture01'])).rows[0].n, 1);
await recordAttempt('pay_fixture01', 'authorized');
assert.equal((await db.query('select count(*)::int as n from studioflow_commercial.subscription_payment_attempts where provider_payment_id=$1', ['pay_fixture01'])).rows[0].n, 1, 'replayed authorization cannot create a duplicate attempt row');
await recordAttempt('pay_fixture01', 'failed', orderId, 'BAD_REQUEST_ERROR', 'Payment method declined');
await recordAttempt('pay_fixture01', 'authorized');
const failedAttempt = (await db.query('select status,error_code,error_description from studioflow_commercial.subscription_payment_attempts where provider_payment_id=$1', ['pay_fixture01'])).rows[0];
assert.deepEqual(failedAttempt, {status:'failed',error_code:'BAD_REQUEST_ERROR',error_description:'Payment method declined'}, 'failure details persist and stale authorization cannot regress the failed attempt');
assert.equal((await db.query('select status from studioflow_commercial.subscription_orders where id=$1', [orderId])).rows[0].status, 'pending', 'failed attempts leave the subscription order pending for a legitimate subsequent payment');
const subsequentAttempt = await recordAttempt('pay_fixture02', 'authorized');
assert.equal(subsequentAttempt.status, 'authorized', 'a new provider payment ID can make a subsequent attempt against the same pending order');
await recordAttempt('pay_fixture01', 'captured');
await recordAttempt('pay_fixture01', 'failed');
assert.equal((await db.query('select status from studioflow_commercial.subscription_payment_attempts where provider_payment_id=$1', ['pay_fixture01'])).rows[0].status, 'captured', 'captured attempt is terminal');
assert.equal((await db.query('select count(*)::int as n from studioflow_commercial.subscription_payment_attempts')).rows[0].n, 2, 'each provider payment ID has exactly one durable attempt row');
await assert.rejects(() => recordAttempt('pay_fixture01', 'captured', secondOrderId), /PAYMENT_REFERENCE_CONFLICT/);

await db.query('insert into studioflow_commercial.subscription_payment_events values($1,$2,$3,$4,$5,$6,$7,$8)', [captureId, owner, termId, 'razorpay', 'pay_fixture01', 'capture', 1000, 'INR']);
const refund = async (id, status) => (await db.query(
  'select studioflow_commercial.record_subscription_refund($1,$2,$3,$4,$5) as result',
  [id, 'pay_fixture01', 600, status, 'fixture'],
)).rows[0].result;
assert.equal((await refund('rfnd_fixture01', 'created')).status, 'created');
assert.equal((await refund('rfnd_fixture01', 'processed')).status, 'processed');
assert.equal((await refund('rfnd_fixture01', 'created')).status, 'processed', 'late created event cannot regress processed refund');
assert.equal((await refund('rfnd_fixture02', 'created')).status, 'created');
assert.equal((await refund('rfnd_fixture02', 'failed')).status, 'failed');
assert.equal((await refund('rfnd_fixture02', 'processed')).status, 'failed', 'failed refund stays terminal on stale processed delivery');
assert.equal((await db.query('select count(*)::int as n from studioflow_commercial.subscription_refunds')).rows[0].n, 2, 'duplicate refund IDs never create extra refund rows');

const noteId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const persistedRefundId = (await db.query('select id from studioflow_commercial.subscription_refunds where provider_refund_id=$1', ['rfnd_fixture01'])).rows[0].id;
await db.query('insert into studioflow_commercial.subscription_credit_notes values($1,$2,$3,$4,$5)', [noteId, 'NEXORA-CN-TEST', persistedRefundId, 'live/path.pdf', 'a'.repeat(64)]);
const lookup = (await db.query('select public.get_subscription_credit_note_for_refund($1) as result', [persistedRefundId])).rows[0].result;
assert.equal(lookup.id, noteId);
assert.equal(lookup.credit_note_number, 'NEXORA-CN-TEST');
const acl = (await db.query(`select
  has_function_privilege('anon','public.get_subscription_credit_note_for_refund(uuid)','EXECUTE') as anonymous,
  has_function_privilege('authenticated','public.get_subscription_credit_note_for_refund(uuid)','EXECUTE') as customer,
  has_function_privilege('service_role','public.get_subscription_credit_note_for_refund(uuid)','EXECUTE') as backend`)).rows[0];
assert.deepEqual(acl, { anonymous: false, customer: false, backend: true });

await db.close();
console.log('PASS: payment attempts and refunds are idempotent and monotonic under replay; cross-order payment-ID conflicts fail closed; credit-note lookup is backend-only.');
