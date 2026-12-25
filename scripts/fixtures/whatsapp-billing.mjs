import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite(), a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const sql=async(q)=>db.exec(q), get=async(q)=>(await db.query(q)).rows[0].v
await sql(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);insert into auth.users values ('${a}'),('${b}');create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;grant usage on schema auth to authenticated;
create table studioflow_bookings(owner_id uuid,id uuid primary key,status text,payload jsonb);
create table studioflow_payment_orders(booking_id uuid,status text,amount_paise bigint,payment_id text);
create table salon_whatsapp_message_log(owner_id uuid,recipient_wa_id text,direction text,message_kind text,metadata jsonb);
create table public.branches(id uuid,site_id uuid,name text,is_active boolean);
create table public.studioflow_staff_members(owner_id uuid,user_id uuid,is_active boolean);
create schema studioflow_commercial;
create table studioflow_commercial.plan_versions(id uuid primary key,plan_key text,billing_period text,price_paise int);
create table studioflow_commercial.workspace_terms(id uuid primary key,owner_id uuid,plan_version_id uuid,starts_at timestamptz,ends_at timestamptz);
create table studioflow_commercial.subscription_payment_events(owner_id uuid,workspace_term_id uuid,entry_kind text,verified_at timestamptz,currency text,provider text,amount_paise int);
set test.uid='${a}';`)
for(const file of ['20261221130000_salon_wa_hub.sql','20261221183000_whatsapp_billing.sql'])await sql(readFileSync('supabase/migrations/'+file,'utf8'))
await sql(`insert into studioflow_commercial.plan_versions values ('${a}','lite','days_30',83229);insert into studioflow_commercial.workspace_terms values ('${a}','${a}','${a}',now()-interval '1 day',now()+interval '29 days');
insert into studioflow_commercial.subscription_payment_events values ('${a}','${a}','capture',now(),'INR','razorpay',83229);
insert into wa_settings(owner_id) values('${a}');insert into studioflow_staff_members values('${a}','${b}',true);
insert into whatsapp_wallets(owner_id,balance) values('${a}',1000);
update wa_rates set base_paise=109,markup_bps=1000 where kind='marketing';`)
const reserve=(k,f)=>get(`select wa_reserve('${a}','${k}','${f}') v`)
assert.equal((await reserve('a','ai')).action,'upgrade')
assert.equal((await reserve('m','campaign')).ok,true)
assert.equal(Number((await reserve('m2','campaign')).wallet_debited),119.9)
assert.equal((await reserve('m2','campaign')).action,'duplicate')
assert.equal(Number(await get(`select balance v from whatsapp_wallets where owner_id='${a}'`)),760.2)
await sql(`select wa_receipt('${a}','m2','external','failed');select wa_receipt('${a}','m2','external','failed');`)
assert.equal(Number(await get(`select balance v from whatsapp_wallets where owner_id='${a}'`)),880.1)
assert.equal((await reserve('u','confirmed')).included_quota_used,1)
await assert.rejects(sql(`insert into wa_agents(owner_id,agent_id) values('${a}','${b}')`))
await sql(`insert into wa_topups(id,owner_id,amount,reference,status) values('${b}','${a}',500,'link','pending');select wa_credit('${b}','link','pay','event',500);select wa_credit('${b}','link','pay','event',500)`)
assert.equal(Number(await get(`select balance v from whatsapp_wallets where owner_id='${a}'`)),1380.1)
await assert.rejects(sql(`select wa_credit('${b}','link','pay','event',501)`))
await sql('set role authenticated')
await assert.rejects(sql(`select wa_reserve('${a}','evil','confirmed')`))
await assert.rejects(sql('update whatsapp_wallets set balance=10000'))
await sql(`set test.uid='${b}'`)
assert.equal(await get('select count(*)::int v from whatsapp_usage_ledger'),0)
await sql('reset role')
const snap=await get(`select wa_billing('${a}') v`)
assert.equal(snap.subscription.plan_key,'lite');assert.equal(snap.usage.utility,1);assert.equal(snap.agents,1)
for(let i=0;i<249;i++)assert.equal((await reserve('utility-'+i,'reminder')).included_quota_used,1)
assert.equal((await reserve('utility-limit','reminder')).action,'upgrade')
await sql("update wa_rates set base_paise=14.5,markup_bps=0 where kind='utility'")
assert.equal(Number((await reserve('utility-over','reminder')).wallet_debited),14.5)
await sql(`select wa_receipt('${a}',null,'early-receipt','delivered');select wa_receipt('${a}','utility-over','early-receipt','accepted')`)
assert.equal(await get("select status v from whatsapp_usage_ledger where request_key='utility-over'"),'delivered')
await sql(`update studioflow_commercial.workspace_terms set ends_at=now()-interval '1 second' where owner_id='${a}'`)
assert.equal((await reserve('expired','confirmed')).action,'upgrade')
await sql(`insert into studioflow_commercial.workspace_terms values('${b}','${a}','${a}',now()-interval '1 second',now()+interval '30 days');insert into studioflow_commercial.subscription_payment_events values('${a}','${b}','capture',now(),'INR','razorpay',83229)`)
assert.equal((await reserve('renewed','confirmed')).included_quota_used,1)
assert.equal((await get(`select wa_billing('${a}') v`)).usage.utility,1)
// Early receipt links to an accepted job even when its callback arrived first.
const jobId='33333333-3333-4333-8333-333333333333';
await sql(`insert into wa_jobs(owner_id,id,dedupe,phone,module,event,run_at,state) values
 ('${a}','${jobId}','early','919000000000','automation','confirmed',now(),'sending')`)
assert.equal((await reserve('job:'+jobId,'confirmed')).ok,true)
await sql(`select wa_receipt('${a}',null,'early-job','read');update wa_jobs set state='accepted',external_id='early-job' where id='${jobId}'`)
assert.equal(await get(`select state v from wa_jobs where id='${jobId}'`),'read')
assert.equal(await get(`select status v from whatsapp_usage_ledger where request_key='job:${jobId}'`),'read')
assert.equal((await get(`select wa_billing('${a}') v`)).topups[0].status,'paid')
// A replacement term that's unpaid must not reactivate an older paid term.
const replacement='44444444-4444-4444-8444-444444444444'
await sql(`insert into studioflow_commercial.workspace_terms values('${replacement}','${a}','${a}',now()-interval '0.1 seconds',now()+interval '30 days')`)
assert.equal((await reserve('unpaid-replacement','confirmed')).action,'upgrade')
await sql(`insert into studioflow_commercial.subscription_payment_events values ('${a}','${replacement}','capture',now(),'INR','razorpay',83229),('${a}','${replacement}','refund',now(),'INR','razorpay',83229)`)
assert.equal((await reserve('refunded-replacement','confirmed')).action,'upgrade')
await sql(`update studioflow_commercial.workspace_terms set starts_at=now()-interval '0.5 seconds', ends_at=now()-interval '0.1 seconds' where id='${replacement}'`)
assert.equal((await reserve('expired-replacement','confirmed')).action,'upgrade')
// Annual, trial and non-catalog-price captures are not valid monthly WhatsApp terms.
const annual='66666666-6666-4666-8666-666666666666';
const trial='77777777-7777-4777-8777-777777777777';
const wrongPrice='88888888-8888-4888-8888-888888888888';
await sql(`insert into studioflow_commercial.plan_versions values
 ('${annual}','grow','days_365',166556),
 ('${trial}','grow','days_14',166556),
 ('${wrongPrice}','grow','days_30',166557);
insert into studioflow_commercial.workspace_terms values
 ('${annual}','${b}','${annual}',now()-interval '30 days',now()+interval '335 days'),
 ('${trial}','${b}','${trial}',now()-interval '2 days',now()+interval '12 days'),
 ('${wrongPrice}','${b}','${wrongPrice}',now()-interval '1 day',now()+interval '29 days');
insert into studioflow_commercial.subscription_payment_events values
 ('${b}','${annual}','capture',now(),'INR','razorpay',166556),
 ('${b}','${trial}','capture',now(),'INR','razorpay',166556),
 ('${b}','${wrongPrice}','capture',now(),'INR','razorpay',166557);`)
assert.equal(await get(`select wa_access('${b}','campaign') v`),false,
  'verified annual, trial and wrong-catalog-price captures cannot activate monthly WhatsApp entitlements')
// Verify every advertised plan and missing capture/price gate, not only Lite.
const matrix=await db.query('select plan_key,price_paise,seats,marketing,utility,ai from salon_plans order by price_paise')
assert.deepEqual(matrix.rows.map(p=>[p.plan_key,p.price_paise,p.seats,p.marketing,p.utility,p.ai]),[
 ['lite',83229,1,0,250,0],['grow',166556,2,500,1000,500],['standard',297500,5,2000,3000,2000],['premium',694306,15,6000,10000,7500]
])
for(const [i,p] of matrix.rows.entries()){
 const id='55555555-5555-4555-8555-55555555555'+i;
 await sql(`insert into studioflow_commercial.plan_versions values('${id}','${p.plan_key}','days_30',${p.price_paise});
 insert into studioflow_commercial.workspace_terms values('${id}','${b}','${id}',now()-interval '${10-i} days',now()+interval '20 days')`)
 assert.equal(await get(`select wa_access('${b}','campaign') v`),false,'unverified term blocked')
 await sql(`insert into studioflow_commercial.subscription_payment_events values('${b}','${id}','capture',now(),'INR','razorpay',${p.price_paise})`)
 assert.equal(await get(`select wa_access('${b}','campaign') v`),true)
 assert.equal(await get(`select wa_access('${b}','ai') v`),i>0)
 assert.equal(await get(`select wa_access('${b}','ads') v`),i>=2)
 assert.equal(await get(`select wa_access('${b}','branches') v`),i===3)
 if(i>0){
   assert.equal((await get(`select wa_reserve('${b}','matrix-ai-${i}','ai') v`)).included_quota_used,1)
   assert.equal((await get(`select wa_reserve('${b}','matrix-marketing-${i}','campaign') v`)).included_quota_used,1)
 }
}
// A subscribed tenant can add its first agent before the Hub settings row
// or wallet exists. Seat serialization must therefore lock/create the wallet,
// not depend on a wa_settings row that may not exist yet.
const tenantC='33333333-3333-4333-8333-333333333333';
const staffD='44444444-4444-4444-8444-444444444444';
const staffE='55555555-5555-4555-8555-555555555555';
await sql(`insert into auth.users(id) values ('${tenantC}'),('${staffD}'),('${staffE}');
insert into studioflow_commercial.plan_versions values ('${tenantC}','grow','days_30',166556);
insert into studioflow_commercial.workspace_terms values ('${tenantC}','${tenantC}','${tenantC}',now()-interval '1 day',now()+interval '29 days');
insert into studioflow_commercial.subscription_payment_events values ('${tenantC}','${tenantC}','capture',now(),'INR','razorpay',166556);
insert into studioflow_staff_members values ('${tenantC}','${staffD}',true),('${tenantC}','${staffE}',true);`)
assert.equal(await get(`select count(*)::int v from wa_settings where owner_id='${tenantC}'`),0)
assert.equal(await get(`select count(*)::int v from whatsapp_wallets where owner_id='${tenantC}'`),0)
await sql(`insert into wa_agents(owner_id,agent_id) values ('${tenantC}','${staffD}')`)
assert.equal(await get(`select count(*)::int v from wa_agents where owner_id='${tenantC}'`),1)
assert.equal(await get(`select count(*)::int v from whatsapp_wallets where owner_id='${tenantC}'`),1,
  'agent-seat serialization creates and locks the stable per-tenant wallet even before Hub setup')
await assert.rejects(sql(`insert into wa_agents(owner_id,agent_id) values ('${tenantC}','${staffE}')`))
assert.equal(await get(`select count(*)::int v from wa_agents where owner_id='${tenantC}'`),1,
  'Grow allows one additional seat beyond the owner, even without a settings row')
const seatLock=await get(`select pg_get_functiondef('public.wa_limit()'::regprocedure) v`)
assert.match(seatLock,/insert into public\.whatsapp_wallets\(owner_id\) values\(o\) on conflict do nothing/i)
assert.match(seatLock,/perform 1 from public\.whatsapp_wallets where owner_id=o for update/i)
assert.doesNotMatch(seatLock,/from public\.wa_settings where owner_id=o for update/i)

console.log('PASS quota, wallet, duplicate payment, tenant isolation, seat serialization, early receipt, top-up history and superseding term denial')
await db.close()
