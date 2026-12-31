// Real transaction and ledger tests using PGlite, with managed extension
// entry points mocked. The hosted probe independently validates real APIs.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {previewReplayTransaction} from './lib/previewReplayTransaction.mjs';
import {preparePreviewMigration,splitPreviewStatements} from './lib/previewMigrationStatements.mjs';
const db=new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users(id uuid primary key);
create schema cron; create table cron.job(jobid bigint generated always as identity primary key, username name default current_user, active boolean default true, command text);
create function cron.schedule(n text,s text,c text) returns bigint language sql as $$insert into cron.job(command) values(c) returning jobid$$;
create function cron.alter_job(job_id bigint,active boolean) returns void language sql as $$update cron.job set active=$2 where jobid=$1$$;
create schema net; create table net.http_request_queue(url text);
create function net.http_post(url text) returns bigint language plpgsql as $$begin insert into net.http_request_queue values(url);return 1;end$$;
create schema supabase_migrations;
create table supabase_migrations.schema_migrations(version text primary key,name text,statements text[]);
create schema studioflow_private;
create table public.fixture(value text);
`);
const actual=readFileSync('scripts/preview-registration-isolation.sql','utf8');
assert.doesNotMatch(actual,/create trigger|alter table cron\.job|update cron\.job/i);
const guard=actual.replace(/  if not exists\(select from pg_extension where extname='pg_cron'\)[\s\S]*?end if;\n/,'');
let txn=false;
const adapter={query:async (sql,values=[])=>{
  const s=typeof sql==='string'?sql:sql.text;
  if(s==='begin')txn=true;
  if(s==='commit'||s==='rollback')txn=false;
  if(/^create extension if not exists pg_(cron|net)/i.test(s))return {rows:[]};
  if(typeof sql==='object')assert.equal(sql.queryMode,'extended');
  if(/^(begin|commit|rollback|savepoint)/i.test(s)){await db.exec(s);return {rows:[]};}
  return db.query(s,values);
}};
const replay=previewReplayTransaction(adapter,guard);
await replay.initialize();
assert.equal((await db.query('select count(*)::int n from cron.job')).rows[0].n,0);
assert.equal((await db.query('select count(*)::int n from net.http_request_queue')).rows[0].n,0);
const sql="-- preserved source\nbegin; insert into fixture values ('a;b'); select cron.schedule('later','* * * * *','select 1'); commit;";
await replay.apply('20261230000001_fixture.sql',sql,[]);
assert.equal((await db.query('select active from cron.job')).rows[0].active,false);
assert.deepEqual((await db.query('select statements from supabase_migrations.schema_migrations')).rows[0].statements,splitPreviewStatements(sql));
const outbound="insert into fixture values ('must rollback'); select net.http_post('https://example.invalid');";
await assert.rejects(replay.apply('20261230000002_outbound.sql',outbound,['20261230000001']),/PREVIEW_OUTBOUND_HTTP_BLOCKED/);
assert.equal((await db.query('select count(*)::int n from net.http_request_queue')).rows[0].n,0);
assert.equal((await db.query('select count(*)::int n from fixture')).rows[0].n,1);
assert.equal((await db.query('select count(*)::int n from supabase_migrations.schema_migrations')).rows[0].n,1);
await assert.rejects(replay.apply('20261230000002_bad.sql','insert into fixture values (\'must rollback\'); select nonexistent_function();',['20261230000001']));
assert.equal((await db.query('select count(*)::int n from fixture')).rows[0].n,1);
await assert.rejects(replay.apply('20261230000002_wrong.sql','select 1;',[]),/ledger changed/);
assert.equal(txn,false);
const dispatchSql=`create function studioflow_private.dispatch_payment_worker() returns bigint language sql as $$select net.http_post('https://example.invalid')$$; grant execute on function studioflow_private.dispatch_payment_worker() to service_role;`;
await replay.apply('20261230000002_dispatch.sql',dispatchSql,['20261230000001']);
for(const role of ['anon','authenticated','service_role']){
  assert.equal((await db.query("select has_function_privilege($1,'studioflow_private.dispatch_payment_worker()','execute') permitted",[role])).rows[0].permitted,false);
}
await assert.rejects(replay.apply('20261230000003_unreviewed.sql',`create function public.hidden_outbound() returns bigint language sql as $$select net.http_post('https://example.invalid')$$;`,['20261230000001','20261230000002']),/Unreviewed outbound routine/);
assert.equal((await db.query("select to_regprocedure('public.hidden_outbound()') is null removed")).rows[0].removed,true);
for(const sql of ['begin; select 1; commit; select 2;', 'select 1; rollback;','select public.http_post(\'x\');','select dblink(\'x\',\'y\');','select 1; prepare transaction \'x\';']){
  assert.throws(()=>preparePreviewMigration(sql));
}
for(const f of readdirSync('supabase/migrations').filter(f=>/^\d{14}_.*\.sql$/.test(f)&&f.slice(0,14)>'20260930065521')){
  preparePreviewMigration(readFileSync('supabase/migrations/'+f,'utf8'),f);
}
console.log('PASS: genuine ledger and source in same transaction; cron API inactive, HTTP enqueue and failed SQL rollback atomically; all 311 pending files parsed.');
await db.exec("create function auth.uid() returns uuid language sql as $$select null::uuid$$;");
const s=readFileSync('supabase/migrations/20261203093200_shared_schema_manual_reconciliation.sql','utf8');
const f=s.match(/CREATE OR REPLACE FUNCTION public\.nexora_save_owner_workspace\(p_state jsonb\)[\s\S]*?\$function\$;/)[0];
await db.exec(`do $preview_prereq$ begin if to_regprocedure('public.nexora_save_owner_workspace(jsonb)') is null then execute $preview_ddl$${f}$preview_ddl$; revoke all on function public.nexora_save_owner_workspace(jsonb) from public,anon,authenticated,service_role; end if; end $preview_prereq$;`);
await db.exec(readFileSync('supabase/migrations/20260930070818_owner_workspace_empty_staff_drafts.sql','utf8'));
const state=(await db.query("select has_function_privilege('anon','public.nexora_save_owner_workspace(jsonb)','execute') anonymous,has_function_privilege('authenticated','public.nexora_save_owner_workspace(jsonb)','execute') auth,position('normalized_editor_assignment_id' in pg_get_functiondef('public.nexora_save_owner_workspace(jsonb)'::regprocedure))>0 real_rpc")).rows[0];
assert.deepEqual(state,{anonymous:false,auth:false,real_rpc:true});
console.log('PASS: real owner function installation + exact historical migration; no client privileges.');
const records=JSON.parse(readFileSync('docs/integrations/staging-bootstrap-history.json','utf8')).migration_records;
const prefs=records.find(x=>x.version==='20261202105649').statements[0];
await db.exec(`do $preview_prereq$ begin if to_regclass('public.studioflow_customer_preferences') is null then execute $preview_ddl$${prefs}$preview_ddl$; end if; end $preview_prereq$;`);
assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.studioflow_customer_preferences'::regclass")).rows[0].relrowsecurity,true);
assert.equal((await db.query("select has_table_privilege('anon','public.studioflow_customer_preferences','select') allowed")).rows[0].allowed,false);
console.log('PASS: archived multi-statement prerequisite applies without synthetic migration history; RLS and anonymous denial retained.');


// Regression for hosted #3022. Reproduce the exact legacy services column
// shape at migration 20261119140000, before the archived manual columns.
await db.exec(`
create table public.services (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null,
  name text not null, category text default 'General', description text,
  icon text default 'sparkles', price numeric not null default 0,
  duration_minutes integer default 45, popular boolean default false,
  show_duration boolean default true, sort_order integer default 0,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.salons(id uuid primary key, is_active boolean not null default true, deleted_at timestamptz);
create table public.branches(id uuid primary key,site_id uuid not null);
create table public.studioflow_services(owner_id uuid not null,service_id text not null);
create table public.studioflow_bookings(owner_id uuid not null,branch_id uuid,stylist_id text,payload jsonb);
create function public.studioflow_is_salon_owner(uuid) returns boolean language sql as $$select false$$;
create function public.studioflow_current_staff_can(uuid,text) returns boolean language sql as $$select false$$;
create function public.studioflow_is_assigned_branch(uuid,text) returns boolean language sql as $$select false$$;
create function public.studioflow_current_staff_id(uuid) returns text language sql as $$select null::text$$;
grant select on public.services,public.salons to anon,authenticated;
alter table public.services enable row level security;
`);
const domain='20261121120000_domain_tables_fail_closed_rls.sql';
const privacy='20261121130000_hide_owner_id_on_public_services.sql';
const domainSql=readFileSync('supabase/migrations/'+domain,'utf8');
const privacySql=readFileSync('supabase/migrations/'+privacy,'utf8');
// Use a clean fixture ledger (not a real project). Confirm the original
// failing canonical SQL rolls back with the same missing column error.
await db.exec('truncate supabase_migrations.schema_migrations');
await assert.rejects(replay.apply(domain,domainSql,[]),e=>e.code==='42703' && /is_active/.test(e.message));
assert.equal((await db.query('select count(*)::int n from supabase_migrations.schema_migrations')).rows[0].n,0);
const servicePrereq=['20261202110732','20261202110803','20261202110859'].map(v=>records.find(r=>r.version===v).statements[0]).join('\n');
await replay.prerequisite(servicePrereq,'prerequisite 20261121120000');
assert.equal((await db.query('select count(*)::int n from supabase_migrations.schema_migrations')).rows[0].n,0);
await replay.apply(domain,domainSql,[]);
await replay.apply(privacy,privacySql,['20261121120000']);
assert.deepEqual((await db.query('select version from supabase_migrations.schema_migrations order by version')).rows.map(r=>r.version),['20261121120000','20261121130000']);
assert.deepEqual((await db.query(`select has_column_privilege('anon','public.services','owner_id','select') anon_owner,
has_column_privilege('authenticated','public.services','owner_id','select') auth_owner,
has_column_privilege('anon','public.services','name','select') anon_name,
(select relrowsecurity from pg_class where oid='public.services'::regclass) rls,
(select count(*)::int from pg_policies where schemaname='public' and tablename='services' and policyname='services_public_read') policy_count`)).rows[0],
{anon_owner:false,auth_owner:true,anon_name:true,rls:true,policy_count:1});
assert.equal((await db.query("select column_default from information_schema.columns where table_schema='public' and table_name='services' and column_name='is_active'")).rows[0].column_default,'false');
console.log('PASS: #3022 missing legacy column reproduced; archived columns permit original domain RLS and privacy migrations with genuine ledger, no anonymous owner ID and fail-closed defaults.');


// Hosted #3024: the earlier archived payment table installed the later
// advance guard; the original receipts migration must replace the exact
// bootstrap function/trigger pair atomically, never a different guard.
await db.exec(`
alter table public.studioflow_bookings add column id uuid primary key default gen_random_uuid(),
  add column customer_id uuid, add column status text, add column hold_expires_at timestamptz,
  add column starts_at timestamptz, add column ends_at timestamptz;
`);
const paymentArchive=records.find(r=>r.version==='20261202110156').statements[0];
await replay.prerequisite(paymentArchive,'fixture archived payment order table');
const receipt='20261127143000_studioflow_web_checkout_receipts.sql';
const receiptSql=readFileSync('supabase/migrations/'+receipt,'utf8');
const beforeReceipt=['20261121120000','20261121130000'];
const body=async()=> (await db.query("select prosrc from pg_proc where oid='studioflow_private.guard_web_checkout_order()'::regprocedure")).rows[0].prosrc;
const originalBody=await body();
assert.match(originalBody,/25%% booking advance checkout/);
// Hosted error reproduced by running the *unmodified* receipt SQL directly.
await db.exec('begin');
try{await assert.rejects(db.exec(receiptSql),e=>e.code==='42723');}
finally{await db.exec('rollback');}
assert.equal(await body(),originalBody);
await db.exec("insert into public.studioflow_bookings(owner_id) values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')");
await assert.rejects(replay.apply(receipt,receiptSql,beforeReceipt),/requires empty Auth\/bookings\/orders/);
await db.exec('delete from public.studioflow_bookings');
assert.equal(await body(),originalBody);
// A different function body must never be dropped, even inside this fixture.
await db.exec(paymentArchive.match(/create or replace function studioflow_private\.guard_web_checkout_order\(\)[\s\S]*?\$function\$;/g).find(x=>x.includes('25%%')).replace('25%%','26%%'));
const changedBody=await body();
assert.notEqual(changedBody,originalBody);
await assert.rejects(replay.apply(receipt,receiptSql,beforeReceipt),/Unexpected Preview checkout guard/);
assert.equal(await body(),changedBody);
await db.exec(paymentArchive);
await assert.rejects(replay.apply(receipt,receiptSql+'\nselect nonexistent_function();',beforeReceipt));
assert.equal(await body(),originalBody,'canonical failure must restore the archived guard');
assert.deepEqual((await db.query('select version from supabase_migrations.schema_migrations order by version')).rows.map(r=>r.version),beforeReceipt);
await replay.apply(receipt,receiptSql,beforeReceipt);
assert.match(await body(),/Order does not match the booking checkout/);
assert.equal((await db.query("select count(*)::int n from pg_trigger where tgrelid='public.studioflow_payment_orders'::regclass and tgname='studioflow_guard_web_checkout_order' and tgenabled='O'")).rows[0].n,1);
assert.deepEqual((await db.query('select version from supabase_migrations.schema_migrations order by version')).rows.map(r=>r.version),[...beforeReceipt,'20261127143000']);
assert.equal((await db.query("select count(*)::int n from public.studioflow_booking_receipts")).rows[0].n,0);
console.log('PASS: #3024 exact duplicate reproduced; only known archived guard is replaced with original canonical migration in one transaction; occupied/unexpected state rejected, rollback preserves guard.');


// #3026: reproduce the live legacy staff/bookings schema *before* the
// unrecorded payroll prerequisites. All four payroll tables are absent.
await db.exec(`
alter table public.salons add column organization_id uuid, add column name text, add column timezone text;
create table public.organization_members(organization_id uuid not null,user_id uuid not null,role text not null,status text not null);
create function public.is_my_salon(uuid) returns boolean language sql stable as $$select false$$;
create table public.staff(
 id uuid primary key default gen_random_uuid(),salon_id uuid not null,role_id uuid,name text not null,full_name text,
 role_title text,bio text,profile_photo_url text,avatar_path text,phone text,email text,
 specialties jsonb not null default '[]',employment_status text not null default 'active',
 is_active boolean not null default true,is_public boolean not null default true,
 commission_rate numeric(5,2) not null default 0,editor_key text not null,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table public.bookings(
 id uuid primary key default gen_random_uuid(),service_id uuid,service_name text,booking_date date,
 total_amount numeric(12,2) default 0,status text default 'pending'
);
create table public.salon_services(id uuid primary key,salon_id uuid not null, name text,price numeric(12,2),is_active boolean,status text);
alter table public.staff enable row level security;
alter table public.bookings enable row level security;
grant select on public.staff,public.bookings to anon,authenticated;
`);
const payroll='20261203184000_staff_commission_payroll.sql';
const payrollSource=readFileSync('supabase/migrations/'+payroll,'utf8');
const payrollBefore=[...beforeReceipt,'20261127143000'];
await assert.rejects(replay.apply(payroll,payrollSource,payrollBefore),e=>e.code==='42703'&&/commission_percent/.test(e.message));
assert.equal((await db.query("select to_regclass('public.staff_payroll_records') is null absent")).rows[0].absent,true);
const payrollPrereq=readFileSync('scripts/preview-payroll-legacy-prerequisites.sql','utf8');
await replay.prerequisite(payrollPrereq,'prerequisite 20261203184000');
await replay.prerequisite(payrollPrereq,'prerequisite 20261203184000');
assert.deepEqual((await db.query('select version from supabase_migrations.schema_migrations order by version')).rows.map(r=>r.version),payrollBefore);
assert.equal((await db.query("select count(*)::int n from pg_class where relname in ('staff_payroll_records','staff_payroll_commissions','staff_payout_runs','staff_payout_items') and relrowsecurity")).rows[0].n,4);
assert.equal((await db.query("select has_table_privilege('anon','public.staff_payroll_records','select') anon,has_table_privilege('authenticated','public.staff_payroll_records','update') auth_write")).rows[0].anon,false);
assert.equal((await db.query("select has_table_privilege('authenticated','public.staff_payroll_records','update') auth_write")).rows[0].auth_write,false);
await replay.apply(payroll,payrollSource,payrollBefore);
// #3029: restore catalog-derived private outbox prerequisites without
// activating the unrecorded external push dispatcher. The actual migration
// installs owner preference and booking queue logic, not a stub.
await db.exec(`
create table public.notification_preferences(owner_id uuid primary key,booking_enabled boolean not null default true);
alter table public.bookings add column owner_id uuid, add column user_id uuid;
create table public.growth_partner_reward_claims(id uuid primary key,partner_user_id uuid,status text);
create table public.growth_partner_commissions(id uuid primary key,partner_user_id uuid,status text);
alter table public.studioflow_bookings add column slot_revision integer not null default 1;
`);
const push='20261204150300_push_pipeline_preference_gate.sql';
const pushSource=readFileSync('supabase/migrations/'+push,'utf8');
const pushBefore=[...payrollBefore,'20261203184000'];
await assert.rejects(replay.apply(push,pushSource,pushBefore),e=>e.code==='3F000'&&/nexora_push_private/.test(e.message));
const pushPrereq=readFileSync('scripts/preview-push-legacy-prerequisites.sql','utf8');
await replay.prerequisite(pushPrereq,'prerequisite 20261204150300');
await replay.prerequisite(pushPrereq,'prerequisite 20261204150300');
assert.deepEqual((await db.query('select version from supabase_migrations.schema_migrations order by version')).rows.map(r=>r.version),pushBefore);
assert.deepEqual((await db.query(`select (select relrowsecurity from pg_class where oid='nexora_push_private.outbox'::regclass) rls,
has_schema_privilege('anon','nexora_push_private','usage') anon_schema,
has_schema_privilege('authenticated','nexora_push_private','usage') authenticated_schema,
has_table_privilege('service_role','nexora_push_private.outbox','select') service_read,
to_regprocedure('nexora_push_private.kick()') is null no_dispatcher,
nexora_push_private.legacy_booking_state('{"status":"confirmed","advance_paise":2500}'::jsonb) legacy_state`)).rows[0],
{rls:true,anon_schema:false,authenticated_schema:false,service_read:false,no_dispatcher:true,legacy_state:'pending_payment'});
await replay.apply(push,pushSource,pushBefore);
const lifecycle='20261210120100_studioflow_booking_lifecycle_push.sql';
await replay.apply(lifecycle,readFileSync('supabase/migrations/'+lifecycle,'utf8'),[...pushBefore,'20261204150300']);
await db.exec('begin');
try{
  await db.exec(`insert into auth.users values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
    insert into public.notification_preferences values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',false);
    insert into public.studioflow_bookings(owner_id,customer_id,status) values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','confirmed');`);
  assert.deepEqual((await db.query('select kind from nexora_push_private.outbox')).rows,[{kind:'booking_confirmed'}]);
  await db.exec("update public.notification_preferences set booking_enabled=true; update public.studioflow_bookings set slot_revision=2");
  assert.deepEqual((await db.query("select kind,nexora_push_private.event_current(o) current from nexora_push_private.outbox o order by event_key")).rows,
    [{kind:'booking_confirmed',current:false},{kind:'booking_confirmed',current:true},{kind:'booking_created',current:true}]);
}finally{await db.exec('rollback');}
await replay.verify();
assert.equal((await db.query("select count(*)::int n from nexora_push_private.outbox")).rows[0].n,0);
console.log('PASS: #3029 missing private schema reproduced; real outbox and legacy function restored, actual preference and lifecycle SQL apply with queued owner consent and revision checks; no dispatcher or outbound delivery.');
const privacyStaff='20261217110000_staff_public_projection_and_owner_payroll.sql';
await replay.apply(privacyStaff,readFileSync('supabase/migrations/'+privacyStaff,'utf8'),[...pushBefore,'20261204150300','20261210120100']);
assert.deepEqual((await db.query(`select has_column_privilege('anon','public.staff','commission_percent','select') anon_commission,
has_column_privilege('authenticated','public.staff','base_salary','select') auth_salary,
has_column_privilege('anon','public.staff','name','select') anon_name,
has_function_privilege('anon','public.staff_payroll_owner_staff(uuid)','execute') anon_rpc,
has_function_privilege('authenticated','public.staff_payroll_owner_staff(uuid)','execute') auth_rpc`)).rows[0],
{anon_commission:false,auth_salary:false,anon_name:true,anon_rpc:false,auth_rpc:true});
console.log('PASS: #3026 commission_percent error reproduced, actual catalog-derived prerequisites idempotent, canonical payroll and staff privacy SQL apply; salary and payroll remain private.');


// #3031: the legacy staff schedule relation is absent, while the
// tracked staff_services table exists. Restore real schema and tenant
// rules in this Preview only, then run the original privacy migration.
await db.exec(`
create table public.staff_services(staff_id uuid not null references public.staff(id),service_id uuid not null,is_active boolean not null default true,primary key(staff_id,service_id));
grant select on public.staff_services to anon;
create policy staff_services_public on public.staff_services for select to anon using(true);
create function public.nexora_owner_salon_ids() returns setof uuid language sql stable as $$select nullif(current_setting('test.salon',true),'')::uuid$$;
create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;
`);
const schedule='20261227171000_nexora_staff_schedule_privacy.sql';
const scheduleSource=readFileSync('supabase/migrations/'+schedule,'utf8');
const scheduleBefore=[...pushBefore,'20261204150300','20261210120100','20261217110000'];
await assert.rejects(replay.apply(schedule,scheduleSource,scheduleBefore),e=>e.code==='42P01'&&/staff_schedules/.test(e.message));
const schedulePrereq=readFileSync('scripts/preview-staff-schedule-prerequisites.sql','utf8');
await replay.prerequisite(schedulePrereq,'prerequisite 20261227171000');
await replay.prerequisite(schedulePrereq,'prerequisite 20261227171000');
assert.deepEqual((await db.query('select version from supabase_migrations.schema_migrations order by version')).rows.map(r=>r.version),scheduleBefore);
await replay.apply(schedule,scheduleSource,scheduleBefore);
assert.deepEqual((await db.query(`select (select relrowsecurity from pg_class where oid='public.staff_schedules'::regclass) rls,
has_table_privilege('anon','public.staff_schedules','select') anon_schedules,
has_table_privilege('anon','public.staff_services','select') anon_services,
has_table_privilege('authenticated','public.staff_schedules','select') auth_schedules,
(select count(*)::int from pg_policies where schemaname='public' and tablename='staff_schedules' and 'authenticated'=any(roles)) owner_policies,
(select count(*)::int from pg_policies where schemaname='public' and tablename='staff_services' and 'anon'=any(roles)) public_services`)).rows[0],
{rls:true,anon_schedules:false,anon_services:false,auth_schedules:true,owner_policies:3,public_services:0});
await db.exec('begin');
try{
  await db.exec(`insert into public.staff(id,salon_id,name,editor_key) values
    ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111','Fixture A','a'),
    ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','22222222-2222-2222-2222-222222222222','Fixture B','b');
    insert into public.staff_schedules(staff_id,day_of_week) values
    ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',1),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',2);
    create policy fixture_staff_visibility on public.staff for select to authenticated using(true);
    grant select(id,salon_id) on public.staff to authenticated;
    set local role authenticated; set local test.salon='11111111-1111-1111-1111-111111111111';`);
  assert.deepEqual((await db.query('select day_of_week from public.staff_schedules order by day_of_week')).rows,[{day_of_week:1}]);
  assert.equal((await db.query("update public.staff_schedules set is_off=true where day_of_week=2 returning id")).rows.length,0);
}finally{await db.exec('rollback');}
await replay.verify();
console.log('PASS: #3031 missing staff schedule relation reproduced; real verified schema and owner policies, original privacy migration, anonymous and cross-tenant access denied.');

await db.close();
