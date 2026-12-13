import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import {
  acceptSubscriptionWebhookIngress,
  readBoundedRequestBody,
} from '../supabase/functions/_shared/subscriptionWebhook.ts';

const raw = '{ "event": "payment.captured", "payload": {"payment":{"entity":{"id":"pay_fixture","order_id":"order_fixture"}},"label":"₹"} }\n';
const hash = (body) => createHash('sha256').update(body).digest('hex');
const sign = (body, key = 'fixture-signing-key') => createHmac('sha256', key).update(body).digest('hex');
const request = (body, signature, headers = {}) => new Request('https://example.test/webhook', {
  method: 'POST',
  headers: { ...(signature === undefined ? {} : { 'x-razorpay-signature': signature }), ...headers },
  body,
});
async function verify(req, secret = 'fixture-signing-key', previousSecret = '') {
  let received;
  const result = await acceptSubscriptionWebhookIngress({
    raw: await readBoundedRequestBody(req),
    signature: req.headers.get('x-razorpay-signature'),
    headerEventId: req.headers.get('x-razorpay-event-id'),
    secret,
    previousSecret,
    enqueue: async (args) => {
      received = args;
      return { data: { accepted: true, duplicate: false, status: 'received' }, error: null };
    },
  });
  if (result.status !== 200) throw Object.assign(new Error(result.body.error), { status: result.status });
  return received;
}
const rejectsStatus = (promise, status) => assert.rejects(promise, (error) => error.status === status);
// CI uses disposable PGlite. A separately provisioned loopback database
// allows the same assertions to run with independent PostgreSQL sessions.
const nativeUrl = process.env.STUDIOFLOW_SUBSCRIPTION_WEBHOOK_TEST_DATABASE_URL;
if (nativeUrl) {
  const parsed = new URL(nativeUrl);
  if (parsed.protocol !== 'postgresql:' || parsed.hostname !== '127.0.0.1' ||
      parsed.pathname !== '/studioflow_webhook_test' || parsed.search || parsed.hash) {
    throw new Error('Use a disposable loopback studioflow_webhook_test database');
  }
}
const native = nativeUrl ? new pg.Client({ connectionString: nativeUrl }) : null;
const peers = nativeUrl ? new pg.Pool({ connectionString: nativeUrl, max: 4 }) : null;
const db = native
  ? { exec: (sql) => native.query(sql), query: (sql, params) => native.query(sql, params), close: () => native.end() }
  : new PGlite();
const loadMigration = (name) => readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
const liveTable = 'studioflow_commercial.subscription_webhook_events';
const testTable = 'studioflow_commercial.subscription_test_webhook_events';

before(async () => {
  if (native) await native.connect();
  const definitions = await Promise.all([
    loadMigration('20261203093100_studioflow_subscription_lifecycle_documents'),
    loadMigration('20261204070000_studioflow_subscription_test_checkout_ledger'),
    loadMigration('20261127140000_studioflow_resend_transactional_email'),
  ]);
  const live = definitions[0].match(/create table if not exists studioflow_commercial\.subscription_webhook_events \([\s\S]*?\n\);/)[0];
  const counters = definitions[0].match(/create table if not exists studioflow_commercial\.subscription_invoice_counters \([\s\S]*?\n\);/)[0];
  const sandbox = definitions[1].match(/create table studioflow_commercial\.subscription_test_webhook_events \([\s\S]*?\n\);/)[0];
  const outbox = definitions[2].match(/create table if not exists public\.studioflow_transactional_email_outbox \([\s\S]*?\n\);/)[0];
  await db.exec(`
    create role service_role bypassrls;
    create role anon;
    create role authenticated;
    create schema studioflow_commercial;
    create schema vault;
    create schema cron;
    create schema net;
    create table vault.decrypted_secrets(name text, decrypted_secret text);
    create table cron.job(name text primary key, expression text, command text);
    create table net.requests(id bigint generated always as identity, url text, headers jsonb, body jsonb);
    create function cron.schedule(text,text,text) returns bigint language sql as
      $$ insert into cron.job values ($1,$2,$3) returning 1::bigint $$;
    create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int)
    returns bigint language sql as
      $$ insert into net.requests(url,headers,body) values ($1,$2,$3) returning id $$;
    ${live}
    ${counters}
    ${sandbox}
    alter table ${liveTable} enable row level security;
    alter table ${testTable} enable row level security;
    create function studioflow_commercial.finish_subscription_webhook_event(text,boolean,text)
      returns boolean language sql as $$select false$$;
    create function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text)
      returns boolean language sql as $$select false$$;
    select cron.schedule('studioflow-subscription-webhooks', '* * * * *',
      'select studioflow_commercial.dispatch_subscription_webhook_worker()');
    ${outbox}
    grant select, insert on public.studioflow_transactional_email_outbox to service_role;
    grant usage on schema studioflow_commercial to service_role;
    grant all on all tables in schema studioflow_commercial to service_role;
    insert into ${liveTable}(provider,provider_event_id,event_type,payload_sha256,status,attempts)
      values('razorpay','evt_legacy','payment.captured','${hash(raw)}','failed',2);
  `);
  for (const migration of [
    '20261211100000_subscription_webhook_durable_ingress',
    '20261211113000_subscription_webhook_dispatch_claims',
    '20261211114000_subscription_webhook_queue_operations',
  ]) await db.exec(await loadMigration(migration));
});

after(async () => {
  if (peers) await peers.end();
  await db.close();
});

async function value(sql, params = [], connection = db) {
  const result = await connection.query(sql, params);
  return result.rows[0]?.value;
}
async function enqueue(isTest, eventId, payload = raw, connection = db) {
  const rpc = isTest ? 'enqueue_subscription_test_webhook' : 'enqueue_subscription_webhook';
  try {
    const receipt = await value(`select public.${rpc}($1,$2,$3,$4) as value`,
      [eventId, JSON.parse(payload).event, hash(payload), payload], connection);
    assert.equal(receipt.accepted, true);
    return receipt.duplicate ? 'duplicate' : 'accepted';
  } catch (error) {
    if (/WEBHOOK_EVENT_PAYLOAD_CONFLICT/.test(error.message)) return 'conflict';
    throw error;
  }
}
const mode = isTest => isTest ? 'test' : 'live';
const claim = isTest => value('select public.claim_subscription_webhook_dispatch($1) as value', [mode(isTest)]);
const finish = (isTest, job, outcome, error = null) => value(
  'select public.finish_subscription_webhook_dispatch($1,$2,$3,$4,$5,$6) as value',
  [mode(isTest), job.id, job.dispatch_token, outcome, error, outcome === 'completed' ? {} : null],
);

test('valid HMAC preserves UTF-8 raw body and uses the provider event ID', async () => {
  const event = await verify(request(raw, sign(raw).toUpperCase(), { 'x-razorpay-event-id': 'evt_fixture' }));
  assert.equal(event.p_raw_payload, raw);
  assert.equal(event.p_payload_sha256, hash(raw));
  assert.equal(event.p_provider_event_id, 'evt_fixture');
});

test('valid previous webhook secret verifies redelivery during rotation', async () => {
  const event = await verify(request(raw, sign(raw, 'previous')), 'new', 'previous');
  assert.equal(event.p_provider_event_id, `body-${hash(raw)}`);
});

test('invalid signature rejects transformed bytes', async () => {
  await rejectsStatus(verify(request(raw.trim(), sign(raw))), 401);
});

test('missing signature and missing active secret fail closed', async () => {
  await rejectsStatus(verify(request(raw)), 401);
  await rejectsStatus(verify(request(raw, sign(raw)), '', 'fixture-signing-key'), 503);
});

test('authenticated malformed JSON and absent event payload are rejected', async () => {
  await rejectsStatus(verify(request('{', sign('{'))), 400);
  const body = '{"event":"payment.captured"}';
  await rejectsStatus(verify(request(body, sign(body))), 400);
});

test('size limit rejects both advertised and streamed oversized bodies', async () => {
  const oversized = 'x'.repeat(65_537);
  await rejectsStatus(verify(request(raw, sign(raw), { 'content-length': '65537' })), 413);
  await rejectsStatus(verify(request(oversized, sign(oversized))), 413);
});

test('migration preserves historical metadata and redelivery fills missing raw payload', async () => {
  assert.equal(await value(`select attempts as value from ${liveTable} where provider_event_id='evt_legacy'`), 2);
  assert.equal(await enqueue(false, 'evt_legacy'), 'duplicate');
  assert.equal(await value(`select raw_payload as value from ${liveTable} where provider_event_id='evt_legacy'`), raw);
  assert.equal(await enqueue(false, 'evt_legacy'), 'duplicate');
  assert.equal(await value(`select dispatch_status as value from ${liveTable} where provider_event_id='evt_legacy'`), 'queued');
  assert.equal(await enqueue(false, 'evt_changed_header'), 'duplicate');
  assert.equal(await enqueue(false, 'evt_legacy', raw.trim()), 'conflict');
  assert.equal(await enqueue(true, 'evt_legacy'), 'accepted');
});

test('database rejects payload hash mismatch and grants no browser access to queue or requeue', async () => {
  await assert.rejects(value(
    'select public.enqueue_subscription_webhook($1,$2,$3,$4) as value',
    ['evt_tampered', 'payment.captured', '0'.repeat(64), raw],
  ), /INVALID_WEBHOOK_RECEIPT/);
  for (const role of ['anon', 'authenticated']) {
    for (const table of [liveTable, testTable]) {
      assert.equal(await value('select has_table_privilege($1,$2,\'SELECT\') as value', [role, table]), false);
      assert.equal(await value('select relrowsecurity as value from pg_class where oid=$1::regclass', [table]), true);
    }
    assert.equal(await value(
      "select has_function_privilege($1,'public.requeue_subscription_webhook(text,text,uuid,text)','EXECUTE') as value",
      [role],
    ), false);
  }
});

test('worker lease excludes another claim, recovers expiry and fences stale completion', async () => {
  await db.exec('set role service_role');
  try {
    const first = await claim(false);
    assert.equal(first.raw_payload, raw);
    assert.equal(first.retry_count, 1);
    assert.equal(await claim(false), null);
    assert.ok(await claim(true), 'Test Mode uses its own lease');
    await db.exec(`update ${liveTable} set dispatch_expires_at = now() - interval '1 second'`);
    const second = await claim(false);
    assert.equal(second.id, first.id);
    assert.notEqual(second.dispatch_token, first.dispatch_token);
    assert.equal(await finish(false, first, 'completed'), false);
    assert.equal(await finish(false, second, 'retry', 'RAZORPAY_RATE_LIMIT'), true);
    assert.equal(await claim(false), null);
    assert.equal(await value(`select extract(epoch from next_retry_at - now()) between 110 and 125 as value from ${liveTable}`), true);
  } finally {
    await db.exec('reset role');
  }
});

test('retry limit dead-letters and service-role requeue makes the job eligible again', async () => {
  await db.exec(`update ${liveTable} set retry_count = 19, next_retry_at = now()`);
  const job = await claim(false);
  assert.equal(job.retry_count, 20);
  assert.equal(await finish(false, job, 'retry', 'RAZORPAY_TIMEOUT'), true);
  assert.equal(await value(`select dispatch_status as value from ${liveTable}`), 'dead_letter');
  assert.equal(await claim(false), null);
  const health = await value('select public.subscription_webhook_queue_health(false) as value');
  assert.equal(health.dead_letter, 1);
  const alert = "select public.queue_subscription_webhook_alert(false,'ops@example.test') as value";
  assert.equal(await value(alert), true);
  assert.equal(await value(alert), false);
  assert.equal(await value("select count(*)::int as value from public.studioflow_transactional_email_outbox where kind='subscription_webhook_alert'"), 1);
  assert.equal(await value("select public.requeue_subscription_webhook('live',$1,gen_random_uuid(),'operator_review') as value", [job.provider_event_id]), true);
  assert.equal(await value('select count(*)::int as value from studioflow_commercial.subscription_webhook_requeue_audit'), 1);
  const requeued = await claim(false);
  assert.equal(requeued.retry_count, 1);
  assert.equal(await finish(false, requeued, 'completed'), true);
  assert.equal(await value(`select dispatch_completed_at is not null and processed_at is not null as value from ${liveTable}`), true);
});

test('Cron dispatch is scheduled every minute and uses only the private Vault token', async () => {
  assert.equal(await value('select expression as value from cron.job'), '* * * * *');
  await enqueue(false, 'evt_cron', raw + ' ');
  await db.exec('select studioflow_commercial.dispatch_subscription_webhook_worker()');
  assert.equal(await value('select count(*)::int as value from net.requests'), 0);
  await db.exec(`insert into vault.decrypted_secrets values ('studioflow_subscription_webhook_worker', repeat('a', 64))`);
  await db.exec('select studioflow_commercial.dispatch_subscription_webhook_worker()');
  assert.equal(await value('select count(*)::int as value from net.requests'), 1);
  assert.equal(await value("select body->>'action' as value from net.requests"), 'process_subscription_webhook_events');
  assert.equal(await value("select headers->>'x-subscription-webhook-worker-token'=repeat('a',64) as value from net.requests"), true);
  assert.match(await value('select url as value from net.requests'), /\/studioflow-subscriptions$/);
});

test('competing delivery calls accept the event once and reject a conflicting body', async () => {
  const rawEvent = JSON.stringify({ event: 'payment.failed', payload: {} });
  const deliveries = await Promise.all(Array.from({ length: 8 }, () =>
    enqueue(false, 'evt_concurrent', rawEvent, peers ?? db)
  ));
  assert.equal(deliveries.filter((result) => result === 'accepted').length, 1);
  assert.equal(deliveries.filter((result) => result === 'duplicate').length, 7);
  const competingBody = rawEvent + '\n';
  const conflict = await Promise.all([
    enqueue(false, 'evt_competing', rawEvent + ' ', peers ?? db),
    enqueue(false, 'evt_competing', competingBody, peers ?? db),
  ]);
  assert.deepEqual(conflict.sort(), ['accepted', 'conflict']);
});

test('credit-note series is distinct and operator-only retention preserves replay identity', async () => {
  assert.equal(await value("select studioflow_commercial.reserve_subscription_invoice_number('NEXORA-CN','2026-27') as value"),
    'NEXORA-CN/2026-27/000001');
  assert.equal(await value("select studioflow_commercial.reserve_subscription_invoice_number('NEXORA','2026-27') as value"),
    'NEXORA/2026-27/000001');
  assert.equal(await value("select has_function_privilege('service_role','studioflow_commercial.purge_processed_subscription_webhook_payloads(boolean,timestamptz)','EXECUTE') as value"), false);
  await db.exec(`update ${liveTable} set dispatch_completed_at = now() - interval '3 days' where provider_event_id='evt_legacy'`);
  assert.equal(await value("select studioflow_commercial.purge_processed_subscription_webhook_payloads(false,now()-interval '2 days') as value"), 1);
  assert.equal(await value(`select raw_payload as value from ${liveTable} where provider_event_id='evt_legacy'`), null);
  assert.equal(await enqueue(false, 'evt_legacy'), 'duplicate');
  assert.equal(await enqueue(false, 'evt_old_completed_with_new_header'), 'duplicate');
  assert.equal(await value(`select raw_payload as value from ${liveTable} where provider_event_id='evt_legacy'`), null);
});
