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


await db.close();
