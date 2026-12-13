import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { provisionRazorpaySubscriptionMapping } from '../supabase/functions/_shared/razorpaySubscriptionMapping.mjs';
import { processSubscriptionLifecycleWebhook } from '../supabase/functions/_shared/subscriptionLifecycleWebhook.mjs';

const migration = readFileSync('supabase/migrations/20261211110000_razorpay_subscription_event_processing.sql', 'utf8');
const consentMigration = readFileSync('supabase/migrations/20261211120000_razorpay_subscription_customer_consent.sql', 'utf8');
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role;
  create schema studioflow_commercial;
  create schema auth;
  create table auth.users(id uuid primary key, email text);
  create table public.profiles(id uuid, user_id uuid, full_name text, salon_name text, email text);
  create table public.studioflow_accounts(user_id uuid primary key);
  create table studioflow_commercial.billing_profiles(owner_id uuid, legal_name text);
  create table studioflow_commercial.plan_versions(
    id uuid primary key, billing_period text not null, price_paise bigint not null, currency text not null,
    plan_key text, version integer, entitlements jsonb
  );
  create table studioflow_commercial.policy_versions(id uuid primary key, policy_key text, version integer, approval_ref text, rules jsonb);
  create table studioflow_commercial.workspace_terms(
    id uuid primary key default gen_random_uuid(), owner_id uuid not null,
    plan_version_id uuid not null, policy_version_id uuid not null,
    starts_at timestamptz not null, ends_at timestamptz,
    request_key text not null, unique(owner_id,request_key), unique(owner_id,starts_at)
  );
  create table studioflow_commercial.subscription_payment_events(
    id uuid primary key default gen_random_uuid(), owner_id uuid not null,
    workspace_term_id uuid not null, provider text not null, provider_reference text not null,
    entry_kind text not null, amount_paise bigint not null, currency text not null,
    verified_at timestamptz not null,
    unique(provider,entry_kind,provider_reference)
  );
  create table studioflow_commercial.subscription_refunds(
    id uuid primary key default gen_random_uuid(), owner_id uuid not null,
    workspace_term_id uuid not null, provider_refund_id text not null,
    provider_payment_id text not null, status text not null,
    amount_paise bigint not null, currency text not null
  );
  create table public.studioflow_subscription_payment_success_email_jobs(
    payment_id text primary key, owner_id uuid not null, order_id text not null,
    status text not null default 'pending'
  );
  create table studioflow_commercial.subscription_orders(
    owner_id uuid, provider_payment_id text, workspace_term_id uuid,
    provider_order_id text, status text
  );
  create function studioflow_commercial.record_subscription_refund(text,text,bigint,text,text)
  returns jsonb language sql as $$ select '{}'::jsonb $$;
`);
await db.exec(migration);
await db.exec(migration); // Safe repeat in the isolated schema fixture.
await db.exec(consentMigration);
await db.exec(consentMigration); // Consent schema/RPCs are safe to reapply.
await db.exec(`create trigger subscription_payment_success_email_enqueue
  after insert on studioflow_commercial.subscription_payment_events
  for each row execute function studioflow_commercial.queue_subscription_payment_success_email();`);

const owner = '11111111-1111-4111-8111-111111111111';
const policy = '22222222-2222-4222-8222-222222222222';
const plan = '33333333-3333-4333-8333-333333333333';
await db.query('insert into auth.users(id,email) values($1,null)', [owner]);
await db.query('insert into public.studioflow_accounts values($1)', [owner]);
await db.query("insert into studioflow_commercial.plan_versions(id,billing_period,price_paise,currency,plan_key,version,entitlements) values($1,'days_30',10000,'INR','standard',1,'{}'::jsonb)", [plan]);
await db.query("insert into studioflow_commercial.policy_versions(id,policy_key,version,approval_ref,rules) values($1,'nexora_subscription',1,'verified-test-fixture','{}'::jsonb)", [policy]);
const consentSnapshot = {
  disclosure_version: 'nexora-recurring-terms-v1', plan_key: 'standard', interval: 'monthly',
  amount_paise: 10000, currency: 'INR', renewal: 'until_cancelled',
  cancellation: 'current_period_end', proration: 'none', refund: 'none',
  payment_failure_policy: 'razorpay_hosted_only_no_app_retry_or_grace',
};
const recordConsent = async (amount=10000, consented=true, snapshot=consentSnapshot, requestKey='44444444-4444-4444-8444-444444444444') => (await db.query(
  'select public.record_razorpay_subscription_consent($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as result',
  [owner,'test','standard','days_30','plan_fixture01',amount,requestKey,'nexora-recurring-terms-v1',consented,snapshot],
)).rows[0].result;
const consentRecord = await recordConsent();
assert.equal(consentRecord.status, 'consented');
assert.equal(consentRecord.amount_paise, 10000);
assert.equal(consentRecord.currency, 'INR');
assert.equal(consentRecord.duplicate, false);
assert.equal((await recordConsent()).duplicate, true, 'same request key and terms returns the persisted audit row');
await assert.rejects(() => recordConsent(10000,true,consentSnapshot,'55555555-5555-4555-8555-555555555555'), /RECURRING_SUBSCRIPTION_ALREADY_EXISTS/);
await assert.rejects(() => db.query(
  "update studioflow_commercial.razorpay_subscription_consents set consent_snapshot='{}'::jsonb where id=$1",
  [consentRecord.consent_id],
), /RECURRING_CONSENT_AUDIT_IMMUTABLE/);
await assert.rejects(() => recordConsent(10001,true,{ ...consentSnapshot, amount_paise: 10001 }), /RECURRING_PLAN_VERSION_MISMATCH/);
await assert.rejects(() => recordConsent(10000,false), /INVALID_RECURRING_CONSENT/);
const createClaim = (await db.query('select public.claim_razorpay_subscription_creation($1,$2) as result', [consentRecord.consent_id,owner])).rows[0].result;
assert.equal(createClaim.claimed, true);
const duplicateClaim = (await db.query('select public.claim_razorpay_subscription_creation($1,$2) as result', [consentRecord.consent_id,owner])).rows[0].result;
assert.equal(duplicateClaim.claimed, false, 'ambiguous provider creation cannot create a duplicate mandate');
const completedConsent = (await db.query(
  'select public.complete_razorpay_subscription_creation($1,$2,$3,$4,$5,$6) as result',
  [consentRecord.consent_id,'sub_consent01','plan_fixture01',10000,'authenticated','2026-12-11T12:00:00Z'],
)).rows[0].result;
assert.equal(completedConsent.provider_subscription_id, 'sub_consent01');
const periodEnd = '2027-01-11T12:00:00Z';
const scheduledCancellation = (await db.query(
  'select public.update_razorpay_subscription_consent_state($1,$2,$3,$4,$5,$6,$7) as result',
  [consentRecord.consent_id,'cancel_scheduled','active','2026-12-11T12:00:00Z',periodEnd,'2026-12-11T12:30:00Z',periodEnd],
)).rows[0].result;
assert.equal(new Date(scheduledCancellation.cancellation_effective_at).toISOString(), new Date(periodEnd).toISOString());
const ownerConsents = (await db.query('select public.get_owner_razorpay_subscription_consents($1) as result',[owner])).rows.map((row) => row.result);
assert.equal(ownerConsents.some((row) => row.consent_id === consentRecord.consent_id), true);
const webhookSyncedConsent = (await db.query(
  'select public.sync_razorpay_subscription_consent($1,$2,$3,$4,$5,$6,$7) as result',
  ['test','sub_consent01','plan_fixture01','active','2026-12-11T12:00:00Z',periodEnd,true],
)).rows[0].result;
assert.equal(webhookSyncedConsent.status, 'cancel_scheduled');
assert.equal(new Date(webhookSyncedConsent.cancellation_effective_at).toISOString(), new Date(periodEnd).toISOString());
assert.deepEqual((await db.query(`select
 has_table_privilege('anon','studioflow_commercial.razorpay_subscription_consents','SELECT') as anon_read,
 has_table_privilege('authenticated','studioflow_commercial.razorpay_subscription_consents','SELECT') as customer_read,
 has_function_privilege('service_role','public.record_razorpay_subscription_consent(uuid,text,text,text,text,bigint,uuid,text,boolean,jsonb)','EXECUTE') as service_record,
 has_function_privilege('authenticated','public.record_razorpay_subscription_consent(uuid,text,text,text,text,bigint,uuid,text,boolean,jsonb)','EXECUTE') as customer_record`)).rows[0], {
  anon_read: false, customer_read: false, service_record: true, customer_record: false,
});
const setConsentStatus = async (id, status) => (await db.query(
  'select public.update_razorpay_subscription_consent_state($1,$2,$2,null,null) as result', [id, status],
)).rows[0].result;
await setConsentStatus(consentRecord.consent_id, 'cancelled');
const failedKey = '55555555-5555-4555-8555-555555555555';
const failedConsent = await recordConsent(10000, true, consentSnapshot, failedKey);
await db.query('select public.claim_razorpay_subscription_creation($1,$2)', [failedConsent.consent_id, owner]);
await setConsentStatus(failedConsent.consent_id, 'failed');
const failedStatus = (await db.query('select public.get_owner_razorpay_subscription_consents($1) as result', [owner])).rows[0].result;
assert.equal(failedStatus.status, 'failed');
assert.equal(failedStatus.request_key, failedKey, 'a terminal failure can be matched to the exact attempted request');
assert.equal((await db.query('select public.claim_razorpay_subscription_creation($1,$2) as result', [failedConsent.consent_id, owner])).rows[0].result.claimed, false);
const retryKey = '66666666-6666-4666-8666-666666666666';
const retryConsent = await recordConsent(10000, true, consentSnapshot, retryKey);
await db.query('select public.claim_razorpay_subscription_creation($1,$2)', [retryConsent.consent_id, owner]);
await db.query('select public.complete_razorpay_subscription_creation($1,$2,$3,$4,$5,$6)',
  [retryConsent.consent_id,'sub_unstarted01','plan_fixture01',10000,'created','2026-12-11T12:00:00Z']);
assert.equal((await setConsentStatus(retryConsent.consent_id, 'cancelled')).status, 'cancelled');
assert.equal((await setConsentStatus(retryConsent.consent_id, 'created')).status, 'cancelled', 'stale status refresh cannot reopen a cancelled mandate');
const lateWebhook = (await db.query(
  'select public.sync_razorpay_subscription_consent($1,$2,$3,$4,null,null,false) as result',
  ['test','sub_unstarted01','plan_fixture01','created'],
)).rows[0].result;
assert.equal(lateWebhook.status, 'cancelled', 'stale webhook cannot reopen a cancelled mandate');
assert.equal((await recordConsent(10000, true, consentSnapshot, '77777777-7777-4777-8777-777777777777')).status, 'consented');
const register = async (environment, subscription) => (await db.query(
  'select public.register_razorpay_subscription_mapping($1,$2,$3,$4,$5,$6,$7,$8) as result',
  [environment, subscription, 'plan_fixture01', owner, plan, policy, 10000, 'INR'],
)).rows[0].result;
const liveMap = await register('live', 'sub_fixture01');
assert.equal(liveMap.environment, 'live');
const testMap = await register('test', 'sub_fixture02');
assert.equal(testMap.environment, 'test');
const legacyNoConsentSync = (await db.query(
  'select public.sync_razorpay_subscription_consent($1,$2,$3,$4,$5,$6,$7) as result',
  ['test','sub_fixture02','plan_fixture01','active','2026-12-11T12:00:00Z','2027-01-11T12:00:00Z',false],
)).rows[0].result;
assert.equal(legacyNoConsentSync.matched, false, 'legacy Test subscriptions without new consent rows continue mapping webhook processing');
await assert.rejects(() => db.query(
  'select public.register_razorpay_subscription_mapping($1,$2,$3,$4,$5,$6,$7,$8)',
  ['live','sub_wrongplan01','plan_fixture01',owner,plan,policy,9999,'INR'],
), /RAZORPAY_SUBSCRIPTION_PLAN_MISMATCH/);

const sync = async (environment, sub, status, updatedAt) => (await db.query(
  'select public.sync_razorpay_subscription_mapping($1,$2,$3,$4,$5) as result',
  [environment, sub, 'plan_fixture01', status, updatedAt],
)).rows[0].result;
await sync('live','sub_fixture01','active','2026-12-10T12:00:00Z');
await sync('live','sub_fixture01','pending','2026-12-10T11:00:00Z');
assert.equal((await db.query("select status from studioflow_commercial.razorpay_subscription_mappings where provider_subscription_id='sub_fixture01'")).rows[0].status,'active','stale subscription state cannot regress canonical status');
const attempt = async (environment, sub, payment, status) => (await db.query(
  'select public.record_razorpay_subscription_attempt($1,$2,$3,$4,$5,$6,$7,$8) as result',
  [environment,sub,'plan_fixture01',payment,status,10000,'INR',null],
)).rows[0].result;
assert.equal((await attempt('live','sub_fixture01','pay_attempt01','authorized')).status,'authorized');
assert.equal((await attempt('live','sub_fixture01','pay_attempt01','captured')).status,'captured','authorized attempts advance to canonical captured evidence');
assert.equal((await attempt('live','sub_fixture01','pay_attempt02','failed')).status,'failed');
assert.equal((await attempt('live','sub_fixture01','pay_attempt02','authorized')).status,'failed','terminal failure does not regress on stale authorized delivery');
assert.equal((await attempt('test','sub_fixture02','pay_testattempt01','failed')).environment,'test');

const activate = async (invoice, payment, start, end, env='live', sub='sub_fixture01') => (await db.query(
  'select public.activate_razorpay_subscription_charge($1,$2,$3,$4,$5,$6,$7,$8,$9) as result',
  [env,sub,'plan_fixture01',invoice,payment,start,end,10000,'INR'],
)).rows[0].result;
const first = await activate('inv_fixture01','pay_fixture01','2026-12-01T00:00:00Z','2026-12-31T00:00:00Z');
assert.equal(first.success,true);
assert.equal(first.duplicate,false);
assert.deepEqual((await db.query('select payment_id,order_id,status from public.studioflow_subscription_payment_success_email_jobs')).rows,
  [{payment_id:'pay_fixture01',order_id:'order_fixture01',status:'pending'}],
  'recurring capture atomically enqueues one payment-keyed success-email/invoice job');
const emailContext = (await db.query('select studioflow_commercial.get_subscription_payment_success_email_context($1) as result',['pay_fixture01'])).rows[0].result;
assert.equal(emailContext.provider_order_id,'order_fixture01','recurring email context resolves independently of checkout order records');
const duplicate = await activate('inv_fixture01','pay_fixture01','2026-12-01T00:00:00Z','2026-12-31T00:00:00Z');
assert.equal(duplicate.duplicate,true);
await assert.rejects(() => activate('inv_fixture01','pay_fixture02','2026-12-01T00:00:00Z','2026-12-31T00:00:00Z'), /RAZORPAY_SUBSCRIPTION_CHARGE_CONFLICT/);
await assert.rejects(() => activate('inv_fixture02','pay_fixture02','2026-12-01T00:00:00Z','2026-12-31T00:00:00Z'), /RAZORPAY_SUBSCRIPTION_PERIOD_ALREADY_PROCESSED/);
const second = await activate('inv_fixture02','pay_fixture02','2026-12-31T00:00:00Z','2027-01-30T00:00:00Z');
assert.equal(second.duplicate,false);
const periods = (await db.query('select starts_at,ends_at from studioflow_commercial.workspace_terms order by starts_at')).rows;
assert.equal(periods.length,2);
assert.equal(new Date(periods[1].starts_at).toISOString(),'2026-12-31T00:00:00.000Z');
assert.equal((await db.query('select count(*)::int as n from studioflow_commercial.subscription_payment_events')).rows[0].n,2);

const testCharge = async (payment) => (await db.query(
  'select public.record_test_razorpay_subscription_charge($1,$2,$3,$4,$5,$6,$7,$8) as result',
  ['sub_fixture02','plan_fixture01','inv_testfixture01',payment,'2026-12-01T00:00:00Z','2026-12-31T00:00:00Z',10000,'INR'],
)).rows[0].result;
assert.equal((await testCharge('pay_testfixture01')).live_subscription_activated,false);
assert.equal((await testCharge('pay_testfixture01')).duplicate,true);
assert.equal((await db.query('select count(*)::int as n from studioflow_commercial.razorpay_subscription_test_charges')).rows[0].n,1);
assert.equal((await db.query('select count(*)::int as n from studioflow_commercial.subscription_payment_events')).rows[0].n,2,'Test Mode never writes Live capture ledger');
assert.equal((await db.query('select count(*)::int as n from studioflow_commercial.workspace_terms')).rows[0].n,2,'Test Mode never creates entitlements');
const recordRefund = async (environment, sub, refund, payment, status) => (await db.query(
  'select public.record_razorpay_subscription_refund($1,$2,$3,$4,$5,$6,$7) as result',
  [environment,sub,refund,payment,250,status,'fixture refund'],
)).rows[0].result;
assert.equal((await recordRefund('test','sub_fixture02','rfnd_testfixture01','pay_testfixture01','created')).status,'created');
assert.equal((await recordRefund('test','sub_fixture02','rfnd_testfixture01','pay_testfixture01','processed')).status,'processed');
assert.equal((await recordRefund('test','sub_fixture02','rfnd_testfixture01','pay_testfixture01','created')).status,'processed','late refund.created event cannot regress processed refund');
assert.equal((await db.query('select count(*)::int as n from studioflow_commercial.razorpay_subscription_test_refunds')).rows[0].n,1,'duplicate Test refund events retain one isolated refund ledger row');

const acl = (await db.query(`select
 has_function_privilege('anon','public.activate_razorpay_subscription_charge(text,text,text,text,text,timestamptz,timestamptz,bigint,text)','EXECUTE') as anonymous_activate,
 has_function_privilege('authenticated','public.activate_razorpay_subscription_charge(text,text,text,text,text,timestamptz,timestamptz,bigint,text)','EXECUTE') as customer_activate,
 has_function_privilege('service_role','public.activate_razorpay_subscription_charge(text,text,text,text,text,timestamptz,timestamptz,bigint,text)','EXECUTE') as backend_activate,
 has_function_privilege('anon','public.register_razorpay_subscription_mapping(text,text,text,uuid,uuid,uuid,bigint,text)','EXECUTE') as anonymous_map,
 has_function_privilege('service_role','public.register_razorpay_subscription_mapping(text,text,text,uuid,uuid,uuid,bigint,text)','EXECUTE') as backend_map`)).rows[0];
assert.deepEqual(acl,{anonymous_activate:false,customer_activate:false,backend_activate:true,anonymous_map:false,backend_map:true});

// Exercise canonical lifecycle webhook verification and stale/invalid event guards.
const lifecycleCalls=[];
const lifecycleDeps={
  body:{event:'subscription.updated',payload:{subscription:{entity:{id:'sub_fixture01'}}}},
  environment:'live',
  provider:async(path)=>{lifecycleCalls.push(path);return {id:'sub_fixture01',plan_id:'plan_fixture01',status:'paused',updated_at:1770000000};},
  rpc:async(name,args)=>{lifecycleCalls.push([name,args]);return {data:name==='get_razorpay_subscription_mapping'?{provider_subscription_id:'sub_fixture01',provider_plan_id:'plan_fixture01',environment:'live'}:null,error:null};},
  processCharge:async()=>{throw new Error('charge callback must not run for lifecycle-only update');},
};
assert.deepEqual(await processSubscriptionLifecycleWebhook(lifecycleDeps),{subscription_status:'paused',mapping_synced:true});
assert.equal(lifecycleCalls[0],'subscriptions/sub_fixture01');
assert.equal(lifecycleCalls[2][0],'sync_razorpay_subscription_mapping');
assert.equal(lifecycleCalls[2][1].p_status,'paused');
assert.equal(lifecycleCalls[2][1].p_provider_updated_at,new Date(1770000000*1000).toISOString());
await assert.rejects(()=>processSubscriptionLifecycleWebhook({...lifecycleDeps,body:{event:'subscription.updated',payload:{subscription:{entity:{id:'sub_fixture01'}}}},provider:async()=>({id:'sub_fixture01',plan_id:'plan_fixture01',status:'cancelled',updated_at:1770000000}),rpc:async(name)=>({data:name==='get_razorpay_subscription_mapping'?{provider_subscription_id:'sub_fixture01',provider_plan_id:'plan_fixture01',environment:'live'}:null,error:name==='sync_razorpay_subscription_mapping'?new Error('stale timestamp'):null})}),/SUBSCRIPTION_MAPPING_SYNC_FAILED/,'stale canonical state does not revive a terminal mapping');
await assert.rejects(()=>processSubscriptionLifecycleWebhook({...lifecycleDeps,body:{event:'subscription.charged',payload:{subscription:{entity:{id:'sub_fixture01'}},payment:{entity:{id:'invalid'}}}},processCharge:async()=>({activated:true})}),/INVALID_SUBSCRIPTION_CHARGE_PAYMENT/,'lifecycle charge requires a valid payment ID');
const charged=await processSubscriptionLifecycleWebhook({...lifecycleDeps,body:{event:'subscription.charged',payload:{subscription:{entity:{id:'sub_fixture01'}},payment:{entity:{id:'pay_fixture01'}}}},processCharge:async(subscriptionId,paymentId)=>({subscriptionId,paymentId})});
assert.deepEqual(charged,{subscriptionId:'sub_fixture01',paymentId:'pay_fixture01'});

// Simulate the trusted application provisioner: canonical provider subscription
// and plan are fetched server-side, then the restricted SQL registration RPC
// commits the exact Test mapping without making a charge or Live entitlement.
const provisionId='sub_provisionfixture01';
const providerCalls=[];
const providerFixture=async(path)=>{
  providerCalls.push(path);
  if(path===`subscriptions/${provisionId}`) return {id:provisionId,plan_id:'plan_fixture01',status:'authenticated'};
  if(path==='plans/plan_fixture01') return {id:'plan_fixture01',amount:10000,currency:'INR'};
  throw new Error('UNEXPECTED_PROVIDER_PATH');
};
let registrationCalls=0;
const registerMapping=async(args)=>{
  registrationCalls++;
  const result=(await db.query(
    'select public.register_razorpay_subscription_mapping($1,$2,$3,$4,$5,$6,$7,$8) as result',
    [args.p_environment,args.p_provider_subscription_id,args.p_provider_plan_id,args.p_owner_id,
      args.p_plan_version_id,args.p_policy_version_id,args.p_provider_plan_amount_paise,args.p_provider_plan_currency],
  )).rows[0].result;
  return {data:result,error:null};
};
const provisioned=await provisionRazorpaySubscriptionMapping({
  mode:'test',providerSubscriptionId:provisionId,ownerId:owner,
  planVersionId:plan,policyVersionId:policy,provider:providerFixture,registerMapping,
});
assert.deepEqual(providerCalls,[`subscriptions/${provisionId}`,'plans/plan_fixture01']);
assert.equal(provisioned.environment,'test');
assert.equal(provisioned.provider_subscription_id,provisionId);
assert.equal(provisioned.provisioned,true);
assert.equal((await db.query('select environment from studioflow_commercial.razorpay_subscription_mappings where provider_subscription_id=$1',[provisionId])).rows[0].environment,'test');
const repeatedProvision=await provisionRazorpaySubscriptionMapping({
  mode:'test',providerSubscriptionId:provisionId,ownerId:owner,
  planVersionId:plan,policyVersionId:policy,provider:providerFixture,registerMapping,
});
assert.equal(repeatedProvision.provisioned,true,'repeated trusted registration is idempotent at the database mapping key');
assert.equal(registrationCalls,2);
assert.equal((await db.query('select count(*)::int as n from studioflow_commercial.workspace_terms')).rows[0].n,2,
  'mapping provisioner does not create entitlements or financial rows');
await assert.rejects(()=>provisionRazorpaySubscriptionMapping({
  mode:'live',providerSubscriptionId:'sub_unmatchedfixture',ownerId:owner,
  planVersionId:plan,policyVersionId:policy,
  provider:async()=>({id:'sub_anotherfixture',plan_id:'plan_fixture01',status:'active'}),
  registerMapping,
}),/RAZORPAY_SUBSCRIPTION_PROVIDER_MISMATCH/);
await assert.rejects(()=>provisionRazorpaySubscriptionMapping({
  mode:'live',providerSubscriptionId:'sub_badcurrencyfixture',ownerId:owner,
  planVersionId:plan,policyVersionId:policy,
  provider:async(path)=>path.startsWith('subscriptions/')
    ? {id:'sub_badcurrencyfixture',plan_id:'plan_fixture01',status:'active'}
    : {id:'plan_fixture01',amount:10000,currency:'USD'},
  registerMapping,
}),/RAZORPAY_SUBSCRIPTION_PLAN_PROVIDER_MISMATCH/);
assert.equal(registrationCalls,2,'invalid provider metadata never reaches the service registration RPC');
await db.close();
console.log('PASS: Test Mode consent is explicit, persisted, immutable/idempotent and service-role-only; single-claim creation, mapped webhook state, cancellation period retention, mapping, renewal sequence, refund replay and ACL checks pass without a real provider call or charge.');
