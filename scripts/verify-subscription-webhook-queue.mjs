import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const ingressMigration = readFileSync('supabase/migrations/20261211100000_subscription_webhook_durable_ingress.sql', 'utf8');
const dispatchMigration = readFileSync('supabase/migrations/20261211113000_subscription_webhook_dispatch_claims.sql', 'utf8');
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role;
  create schema studioflow_commercial;
  create function studioflow_commercial.claim_subscription_webhook_event(text,text,text)
  returns jsonb language sql as $$ select '{}'::jsonb $$;
  create function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text)
  returns jsonb language sql as $$ select '{}'::jsonb $$;
  create schema vault;
  create table vault.secrets(name text primary key, secret text not null);
  create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
  create schema net;
  create table net.test_http_requests(id bigint generated always as identity primary key,url text,headers jsonb,body jsonb,timeout_milliseconds integer);
  create function net.http_post(url text, headers jsonb default null, body jsonb default null, timeout_milliseconds integer default null)
  returns bigint language plpgsql as $$
  begin
    insert into net.test_http_requests(url,headers,body,timeout_milliseconds) values(url,headers,body,timeout_milliseconds);
    return 1;
  end;
  $$;
  -- Simulate the pre-existing production-compatible RPC overloads which the
  -- additive migration must reconcile without leaving duplicate write paths.
  create function public.enqueue_subscription_webhook(p_mode text,p_event_id text,p_event_type text,p_payload_hash text,p_raw_payload text)
  returns jsonb language sql as $$ select '{}'::jsonb $$;
  create function public.claim_subscription_webhook_event(text,text,text)
  returns jsonb language sql as $$ select '{}'::jsonb $$;
  create function public.finish_subscription_webhook_event(text,boolean,text)
  returns boolean language sql as $$ select false $$;
  create function public.claim_subscription_test_webhook_event(text,text,text)
  returns jsonb language sql as $$ select '{}'::jsonb $$;
  create function public.finish_subscription_test_webhook_event(text,boolean,text)
  returns boolean language sql as $$ select false $$;
  create function public.requeue_subscription_webhook(text,text)
  returns boolean language sql as $$ select false $$;
  grant execute on function public.enqueue_subscription_webhook(text,text,text,text,text) to service_role;
  grant execute on function public.claim_subscription_webhook_event(text,text,text) to service_role;
  grant execute on function public.finish_subscription_webhook_event(text,boolean,text) to service_role;
  grant execute on function public.claim_subscription_test_webhook_event(text,text,text) to service_role;
  grant execute on function public.finish_subscription_test_webhook_event(text,boolean,text) to service_role;
  grant execute on function public.requeue_subscription_webhook(text,text) to service_role;
  create table studioflow_commercial.subscription_webhook_events (
    id uuid primary key default gen_random_uuid(),
    provider text not null check (provider='razorpay'),
    provider_event_id text not null,
    event_type text not null,
    payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
    status text not null default 'received' check (status in ('received','processing','processed','failed')),
    attempts integer not null default 0 check (attempts>=0),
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
    attempts integer not null default 0 check (attempts>=0),
    claimed_at timestamptz,
    received_at timestamptz not null default now(),
    processed_at timestamptz,
    last_error text,
    unique(provider,provider_event_id)
  );
`);
await db.exec(ingressMigration);
// Reproduce the live project's partially present dispatch columns/default:
// pre-existing durable receipts defaulted to legacy and would be stranded by
// the old one-minute dispatcher unless Phase 05 explicitly backfills them.
const preexistingId='evt_live_schema_reconcile_01';
const preexistingRaw=JSON.stringify({id:preexistingId,event:'payment.captured'});
await db.query(
  'select public.enqueue_subscription_webhook($1,$2,$3,$4) as result',
  [preexistingId,'payment.captured',createHash('sha256').update(preexistingRaw).digest('hex'),preexistingRaw],
);
await db.exec(`
  alter table studioflow_commercial.subscription_webhook_events
    add column retry_count integer not null default 0,
    add column next_retry_at timestamptz,
    add column dispatch_status text not null default 'legacy',
    add column dispatch_token uuid,
    add column dispatch_expires_at timestamptz,
    add column dispatch_error text,
    add column dispatch_completed_at timestamptz,
    add column last_dispatch_at timestamptz;
  alter table studioflow_commercial.subscription_test_webhook_events
    add column retry_count integer not null default 0,
    add column next_retry_at timestamptz,
    add column dispatch_status text not null default 'legacy',
    add column dispatch_token uuid,
    add column dispatch_expires_at timestamptz,
    add column dispatch_error text,
    add column dispatch_completed_at timestamptz,
    add column last_dispatch_at timestamptz;
`);
try {
  await db.exec(dispatchMigration);
  await db.exec(dispatchMigration); // idempotent against an existing Live/Test schema.
} catch (error) {
  console.error('dispatch migration validation error:', error?.message, error?.cause?.message);
  throw error;
}

const { rows: acl } = await db.query(`
  select
    has_function_privilege('anon','public.enqueue_subscription_webhook(text,text,text,text)','EXECUTE') as anon_enqueue,
    has_function_privilege('authenticated','public.enqueue_subscription_webhook(text,text,text,text)','EXECUTE') as auth_enqueue,
    has_function_privilege('service_role','public.enqueue_subscription_webhook(text,text,text,text)','EXECUTE') as service_enqueue,
    has_function_privilege('service_role','public.enqueue_subscription_webhook(text,text,text,text,text)','EXECUTE') as service_legacy_enqueue_compat,
    has_function_privilege('service_role','public.claim_subscription_webhook_event(text,text,text)','EXECUTE') as legacy_singular_claim,
    has_function_privilege('service_role','public.claim_subscription_test_webhook_event(text,text,text)','EXECUTE') as legacy_singular_test_claim,
    has_function_privilege('service_role','public.finish_subscription_webhook_event(text,boolean,text)','EXECUTE') as legacy_singular_finish,
    has_function_privilege('service_role','public.finish_subscription_test_webhook_event(text,boolean,text)','EXECUTE') as legacy_singular_test_finish,
    has_function_privilege('service_role','public.requeue_subscription_webhook(text,text)','EXECUTE') as legacy_unlogged_requeue,
    has_function_privilege('service_role','studioflow_commercial.claim_subscription_webhook_event(text,text,text)','EXECUTE') as legacy_internal_claim,
    has_function_privilege('service_role','studioflow_commercial.claim_subscription_test_webhook_event(text,text,text)','EXECUTE') as legacy_internal_test_claim,
    has_function_privilege('service_role','studioflow_commercial.finish_subscription_webhook_event(text,boolean,text)','EXECUTE') as legacy_internal_finish,
    has_function_privilege('service_role','studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text)','EXECUTE') as legacy_internal_test_finish,
    has_function_privilege('anon','public.claim_subscription_webhook_dispatch(text)','EXECUTE') as anon_claim,
    has_function_privilege('authenticated','public.claim_subscription_webhook_dispatch(text)','EXECUTE') as auth_claim,
    has_function_privilege('service_role','public.claim_subscription_webhook_dispatch(text)','EXECUTE') as service_claim,
    has_function_privilege('anon','studioflow_commercial.dispatch_subscription_webhook_worker()','EXECUTE') as anon_cron_dispatch,
    has_function_privilege('service_role','studioflow_commercial.dispatch_subscription_webhook_worker()','EXECUTE') as service_cron_dispatch,
    has_function_privilege('postgres','studioflow_commercial.dispatch_subscription_webhook_worker()','EXECUTE') as postgres_cron_dispatch,
    has_function_privilege('anon','studioflow_commercial.verify_subscription_webhook_worker_token()','EXECUTE') as anon_token_probe,
    has_function_privilege('service_role','studioflow_commercial.verify_subscription_webhook_worker_token()','EXECUTE') as service_token_probe,
    has_function_privilege('postgres','studioflow_commercial.verify_subscription_webhook_worker_token()','EXECUTE') as postgres_token_probe,
    has_function_privilege('service_role','public.claim_subscription_webhook_events(integer)','EXECUTE') as legacy_claim,
    has_function_privilege('anon','public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text)','EXECUTE') as anon_finish_legacy_api,
    has_function_privilege('service_role','public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text)','EXECUTE') as service_finish_legacy_api,
    has_function_privilege('anon','public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text,jsonb)','EXECUTE') as anon_finish,
    has_function_privilege('authenticated','public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text,jsonb)','EXECUTE') as customer_finish,
    has_function_privilege('service_role','public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text,jsonb)','EXECUTE') as service_finish,
    has_function_privilege('anon','public.requeue_subscription_webhook(text,text,uuid,text)','EXECUTE') as anon_requeue,
    has_function_privilege('authenticated','public.requeue_subscription_webhook(text,text,uuid,text)','EXECUTE') as customer_requeue,
    has_function_privilege('service_role','public.requeue_subscription_webhook(text,text,uuid,text)','EXECUTE') as service_requeue,
    has_table_privilege('anon','studioflow_commercial.subscription_webhook_events','SELECT') as anon_table_read,
    has_table_privilege('authenticated','studioflow_commercial.subscription_webhook_events','SELECT') as auth_table_read
`);
assert.deepEqual(acl[0], {
  anon_enqueue: false, auth_enqueue: false, service_enqueue: true,
  service_legacy_enqueue_compat: true,
  legacy_singular_claim: false, legacy_singular_test_claim: false,
  legacy_singular_finish: false, legacy_singular_test_finish: false,
  legacy_unlogged_requeue: false,
  legacy_internal_claim: false, legacy_internal_test_claim: false,
  legacy_internal_finish: false, legacy_internal_test_finish: false,
  anon_claim: false, auth_claim: false, service_claim: true,
  anon_cron_dispatch: false, service_cron_dispatch: false, postgres_cron_dispatch: true,
  anon_token_probe: false, service_token_probe: false, postgres_token_probe: true,
  legacy_claim: false,
  anon_finish_legacy_api: false, service_finish_legacy_api: true,
  anon_finish: false, customer_finish: false, service_finish: true,
  anon_requeue: false, customer_requeue: false, service_requeue: true,
  anon_table_read: false, auth_table_read: false,
}, 'receipt is service-only and dispatch requires database-issued claim token');

const reconciledLegacy=(await db.query(
  'select dispatch_status,next_retry_at,raw_payload from studioflow_commercial.subscription_webhook_events where provider_event_id=$1',
  [preexistingId],
)).rows[0];
assert.equal(reconciledLegacy.dispatch_status,'queued',
  'partially migrated live receipts in legacy status are backfilled into the new queue');
assert.ok(reconciledLegacy.next_retry_at);
assert.equal(reconciledLegacy.raw_payload,preexistingRaw);
const recoveredLegacy=(await db.query(
  'select public.claim_subscription_webhook_dispatch($1) as result',['live'],
)).rows[0].result;
assert.equal(recoveredLegacy.provider_event_id,preexistingId);
assert.equal((await db.query(
  'select public.finish_subscription_webhook_dispatch($1,$2,$3,$4,$5,$6) as result',
  ['live',recoveredLegacy.id,recoveredLegacy.dispatch_token,'completed',null,{source:'reconciled_live_receipt'}],
)).rows[0].result,true);
const compatibilityId='evt_unified_enqueue_compat_01';
const compatibilityRaw=JSON.stringify({id:compatibilityId,event:'payment.captured'});
const compatibilityReceipt=(await db.query(
  'select public.enqueue_subscription_webhook($1,$2,$3,$4,$5) as result',
  ['live',compatibilityId,'payment.captured',createHash('sha256').update(compatibilityRaw).digest('hex'),compatibilityRaw],
)).rows[0].result;
assert.equal(compatibilityReceipt.accepted,true,
  'deployed five-argument enqueue signature remains compatible but delegates to the one durable write path');
const compatibilityJob=(await db.query(
  'select public.claim_subscription_webhook_dispatch($1) as result',['live'],
)).rows[0].result;
assert.equal(compatibilityJob.provider_event_id,compatibilityId);
assert.equal((await db.query(
  'select public.finish_subscription_webhook_dispatch($1,$2,$3,$4,$5,$6) as result',
  ['live',compatibilityJob.id,compatibilityJob.dispatch_token,'completed',null,{source:'compatibility_adapter'}],
)).rows[0].result,true);

const payload = (id) => JSON.stringify({
  id,
  event: 'payment.captured',
  payload: { payment: { entity: { id: 'pay_fixture123', order_id: 'order_fixture123' } } },
});
const hash = (raw) => createHash('sha256').update(raw, 'utf8').digest('hex');
const enqueue = async (rpc, id, type, digest, raw) => (await db.query(
  `select public.${rpc}($1,$2,$3,$4) as result`, [id, type, digest, raw],
)).rows[0].result;
const claim = async (mode='live') => (await db.query(
  'select public.claim_subscription_webhook_dispatch($1) as result', [mode],
)).rows[0].result;
const finish = async (mode, job, result, detail=null, token=job.dispatch_token, error='FIXTURE_RETRY') => (await db.query(
  'select public.finish_subscription_webhook_dispatch($1,$2,$3,$4,$5,$6) as result',
  [mode,job.id,token,result,error,detail],
)).rows[0].result;

const eventId = 'evt_dispatch_fixture_0001';
const raw = payload(eventId);
const receipt = await enqueue('enqueue_subscription_webhook', eventId, 'payment.captured', hash(raw), raw);
assert.equal(receipt.accepted, true);
assert.equal(receipt.duplicate, false);
await db.exec('select studioflow_commercial.dispatch_subscription_webhook_worker()');
assert.equal((await db.query('select count(*)::int as count from net.test_http_requests')).rows[0].count, 0,
  'Cron dispatcher does not call the worker while the required Vault secret is absent');
await assert.rejects(
  () => db.query('select studioflow_commercial.verify_subscription_webhook_worker_token()'),
  /SUBSCRIPTION_WEBHOOK_WORKER_VAULT_SECRET_MISSING/,
  'Phase 07 token parity probe fails closed when Vault is not provisioned',
);
const testWorkerToken = 'fixture-only-subscription-worker-token-32-chars';
await db.query('insert into vault.secrets(name,secret) values($1,$2)', ['studioflow_subscription_webhook_worker', testWorkerToken]);
await db.exec('select studioflow_commercial.verify_subscription_webhook_worker_token()');
await db.exec('select studioflow_commercial.dispatch_subscription_webhook_worker()');
const dispatchRequests = (await db.query('select url,headers,body,timeout_milliseconds from net.test_http_requests order by id')).rows;
const parityProbe=dispatchRequests[0];
assert.equal(parityProbe.url, 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-subscriptions');
assert.equal(parityProbe.headers['x-subscription-webhook-worker-token'], testWorkerToken);
assert.deepEqual(parityProbe.body, {action:'verify_subscription_webhook_worker_token'});
assert.equal(parityProbe.timeout_milliseconds, 10000);
const dispatchRequest=dispatchRequests[1];
assert.equal(dispatchRequest.url, 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-subscriptions');
assert.equal(dispatchRequest.headers['x-subscription-webhook-worker-token'], testWorkerToken);
assert.deepEqual(dispatchRequest.body, {action:'process_subscription_webhook_events'});
assert.equal(dispatchRequest.timeout_milliseconds, 120000);
const job = await claim('live');
assert.equal(job.provider_event_id, eventId);
assert.equal(job.raw_payload, raw);
assert.equal(job.payload_sha256, hash(raw));
assert.match(job.dispatch_token, /^[0-9a-f-]{36}$/i, 'claim returns an opaque UUID authority');
assert.equal((await claim('live')), null, 'active token lease cannot be claimed a second time');
assert.equal(await finish('live', job, 'completed', {event_type:'payment.captured',entitlement_created:true}, randomUUID()), false, 'wrong worker token cannot finalize a claim');
assert.equal(await finish('live', job, 'completed', {event_type:'payment.captured',entitlement_created:true}), true);
assert.equal(await finish('live', job, 'completed', {event_type:'payment.captured'}, job.dispatch_token), false, 'completed claim token cannot be replayed');
const completed = (await db.query('select status,dispatch_status,processing_result,raw_payload from studioflow_commercial.subscription_webhook_events where provider_event_id=$1',[eventId])).rows[0];
assert.equal(completed.status,'processed');
assert.equal(completed.dispatch_status,'completed');
assert.deepEqual(completed.processing_result,{event_type:'payment.captured',entitlement_created:true});
assert.equal(completed.raw_payload,raw,'successful event retains raw audit payload until retention policy purges it');
const duplicate = await enqueue('enqueue_subscription_webhook', eventId, 'payment.captured', hash(raw), raw);
assert.equal(duplicate.duplicate,true);
assert.equal(duplicate.status,'processed');
await assert.rejects(() => enqueue('enqueue_subscription_webhook',eventId,'payment.captured','b'.repeat(64),raw),/WEBHOOK_EVENT_PAYLOAD_CONFLICT/);

// Simulate an interrupted worker: an expired lease is reclaimed with a fresh
// token, and the old worker cannot finalize after recovery.
const leaseId='evt_dispatch_expired_lease_0001';
const leaseRaw=payload(leaseId);
await enqueue('enqueue_subscription_webhook',leaseId,'payment.captured',hash(leaseRaw),leaseRaw);
const interruptedJob=await claim('live');
assert.equal(interruptedJob.provider_event_id,leaseId);
await db.query("update studioflow_commercial.subscription_webhook_events set dispatch_expires_at=clock_timestamp()-interval '1 second' where provider_event_id=$1",[leaseId]);
const recoveredJob=await claim('live');
assert.equal(recoveredJob.provider_event_id,leaseId);
assert.notEqual(recoveredJob.dispatch_token,interruptedJob.dispatch_token);
assert.equal(recoveredJob.retry_count,2);
assert.equal(await finish('live',interruptedJob,'completed',{event_type:'payment.captured'}),false,
  'expired worker token is fenced off after lease recovery');
assert.equal(await finish('live',recoveredJob,'completed',{event_type:'payment.captured'}),true);

// Retry state uses backoff and transitions to dead-letter at the fixed cap;
// authorized manual requeue preserves the event row and raw payload.
const retryId='evt_dispatch_retry_0001';
const retryRaw=payload(retryId);
await enqueue('enqueue_subscription_webhook',retryId,'payment.captured',hash(retryRaw),retryRaw);
for (let attempt=1;attempt<=20;attempt++) {
  const retryJob=await claim('live');
  assert.equal(retryJob.provider_event_id,retryId);
  assert.equal(retryJob.retry_count,attempt);
  assert.equal(await finish('live',retryJob,'retry',null,retryJob.dispatch_token,'PROVIDER_TEMPORARY_FAILURE'),true);
  if (attempt===1) {
    const delay=(await db.query("select extract(epoch from next_retry_at-clock_timestamp()) as seconds from studioflow_commercial.subscription_webhook_events where provider_event_id=$1",[retryId])).rows[0].seconds;
    assert.ok(delay>55 && delay<=60, 'first retry uses exponential delay of approximately 60 seconds');
  }
  if (attempt===2) {
    const delay=(await db.query("select extract(epoch from next_retry_at-clock_timestamp()) as seconds from studioflow_commercial.subscription_webhook_events where provider_event_id=$1",[retryId])).rows[0].seconds;
    assert.ok(delay>115 && delay<=120, 'second retry doubles the delay to approximately 120 seconds');
  }
  if (attempt<20) await db.query("update studioflow_commercial.subscription_webhook_events set next_retry_at=clock_timestamp() where provider_event_id=$1",[retryId]);
}
let retryRow=(await db.query('select dispatch_status,retry_count,next_retry_at,raw_payload,dispatch_error from studioflow_commercial.subscription_webhook_events where provider_event_id=$1',[retryId])).rows[0];
assert.equal(retryRow.dispatch_status,'dead_letter');
assert.equal(retryRow.retry_count,20);
assert.equal(retryRow.next_retry_at,null);
assert.equal(retryRow.raw_payload,retryRaw);
assert.equal(retryRow.dispatch_error,'PROVIDER_TEMPORARY_FAILURE');
const operatorId='4b4e8f95-c479-4c82-b679-f4c65c3a521a';
assert.equal((await db.query('select public.requeue_subscription_webhook($1,$2,$3,$4) as result',
  ['live',retryId,operatorId,'provider_recovered'])).rows[0].result,true);
retryRow=(await db.query('select dispatch_status,retry_count,status,raw_payload from studioflow_commercial.subscription_webhook_events where provider_event_id=$1',[retryId])).rows[0];
assert.deepEqual(retryRow,{dispatch_status:'queued',retry_count:0,status:'received',raw_payload:retryRaw});
const requeueAudit=(await db.query('select gateway_mode,event_row_id,provider_event_id,requested_by,reason_code from studioflow_commercial.subscription_webhook_requeue_audit')).rows[0];
assert.equal(requeueAudit.gateway_mode,'live');
assert.equal(requeueAudit.provider_event_id,retryId);
assert.equal(requeueAudit.requested_by,operatorId);
assert.equal(requeueAudit.reason_code,'provider_recovered');
const legacyApiJob=await claim('live');
assert.equal(legacyApiJob.provider_event_id,retryId);
assert.equal((await db.query(
  'select public.finish_subscription_webhook_dispatch($1,$2,$3,$4,$5) as result',
  ['live',legacyApiJob.id,randomUUID(),'completed',null],
)).rows[0].result,false,'backwards-compatible tokenized API still rejects a wrong token');
assert.equal((await db.query(
  'select public.finish_subscription_webhook_dispatch($1,$2,$3,$4,$5) as result',
  ['live',legacyApiJob.id,legacyApiJob.dispatch_token,'completed',null],
)).rows[0].result,true,'backwards-compatible tokenized API delegates to the same finalizer');

// A separately claimed Test event with the same provider ID cannot cross into
// the Live ledger or use the Live claim token.
const testReceipt=await enqueue('enqueue_subscription_test_webhook',eventId,'payment.captured',hash(raw),raw);
assert.equal(testReceipt.accepted,true);
const testJob=await claim('test');
assert.equal(testJob.provider_event_id,eventId);
assert.equal(await finish('live',testJob,'completed',{event_type:'payment.captured'}),false,'mode and token jointly bind finalization');
assert.equal(await finish('test',testJob,'review',null,testJob.dispatch_token,'PAYLOAD_REVIEW_REQUIRED'),true);
assert.equal((await db.query('select dispatch_status,raw_payload from studioflow_commercial.subscription_test_webhook_events where provider_event_id=$1',[eventId])).rows[0].dispatch_status,'review');
assert.equal((await db.query('select count(*)::int as count from studioflow_commercial.subscription_webhook_events')).rows[0].count,5);
assert.equal((await db.query('select count(*)::int as count from studioflow_commercial.subscription_test_webhook_events')).rows[0].count,1);

await assert.rejects(() => enqueue('enqueue_subscription_webhook','evt_bad_payload_0001','payment.captured',hash('{}'),'{}'),/INVALID_WEBHOOK_RECEIPT/);
const oversized=`{"event":"payment.captured","padding":"${'x'.repeat(65*1024)}"}`;
await assert.rejects(() => enqueue('enqueue_subscription_webhook','evt_oversized_0001','payment.captured',hash(oversized),oversized),/INVALID_WEBHOOK_RECEIPT/);
await assert.rejects(() => claim('production'),/INVALID_GATEWAY_MODE/);
await db.close();
console.log('PASS: durable raw receipt, Vault-gated Cron dispatch contract, token-bound claim/finalize, payload retention, conflict-safe duplicate ack, expired-lease recovery, exponential retry, 20-attempt dead-letter/manual requeue, malformed/oversized payload guards, and Live/Test isolation.');
console.log('SECURITY: anonymous_can_enqueue=false customer_can_claim=false backend_can_enqueue=true');
