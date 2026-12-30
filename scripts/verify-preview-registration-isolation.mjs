// Test the actual Preview-only SQL in an isolated PGlite database.
// Mock extension entry points; hosted privileges and isolation must still pass
// the real workflow checks before any migration is applied.
import { PGlite } from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const db=new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create schema cron; create table cron.job(jobid bigint generated always as identity primary key, name text, active boolean default true);
create function cron.schedule(n text,s text,c text) returns bigint language sql as $$insert into cron.job(name) values(n) returning jobid$$;
create function cron.unschedule(j bigint) returns boolean language sql as $$delete from cron.job where jobid=j returning true$$;
create schema net; create table net.http_request_queue(url text);
create function net.http_post(url text) returns bigint language plpgsql as $$begin insert into net.http_request_queue values(url); return 1; end $$;
`);
const g=readFileSync(root+'scripts/preview-registration-isolation.sql','utf8').replace(/^create extension.*;\n/gm,'');
await db.exec(g);
let result=(await db.query("select cron.schedule('later','* * * * *','select 1') id")).rows[0];
assert.equal((await db.query('select active from cron.job where jobid=$1',[result.id])).rows[0].active,false);
await assert.rejects(db.query("select net.http_post('https://example.invalid')"),/PREVIEW_OUTBOUND_HTTP_BLOCKED/);
assert.equal((await db.query('select count(*)::integer n from net.http_request_queue')).rows[0].n,0);
const s=readFileSync(root+'supabase/migrations/20261203093200_shared_schema_manual_reconciliation.sql','utf8');
const f=s.match(/CREATE OR REPLACE FUNCTION public\.nexora_save_owner_workspace\(p_state jsonb\)[\s\S]*?\$function\$;/)[0];
await db.exec(`do $preview_prereq$ begin if to_regprocedure('public.nexora_save_owner_workspace(jsonb)') is null then execute $preview_ddl$${f}$preview_ddl$; revoke all on function public.nexora_save_owner_workspace(jsonb) from public,anon,authenticated,service_role; end if; end $preview_prereq$;`);
await db.exec(readFileSync(root+'supabase/migrations/20260930070818_owner_workspace_empty_staff_drafts.sql','utf8'));
const state=(await db.query("select has_function_privilege('anon','public.nexora_save_owner_workspace(jsonb)','execute') anonymous,has_function_privilege('authenticated','public.nexora_save_owner_workspace(jsonb)','execute') auth,position('normalized_editor_assignment_id' in pg_get_functiondef('public.nexora_save_owner_workspace(jsonb)'::regprocedure))>0 real_rpc")).rows[0];
assert.deepEqual(state,{anonymous:false,auth:false,real_rpc:true});
console.log('PASS: mocked pg_cron/pg_net trigger isolation and real owner function installation + exact historical migration; no client privileges.');
const records=JSON.parse(readFileSync(root+'docs/integrations/staging-bootstrap-history.json','utf8')).migration_records;
const prefs=records.find(x=>x.version==='20261202105649').statements[0];
await db.exec(`do $preview_prereq$ begin if to_regclass('public.studioflow_customer_preferences') is null then execute $preview_ddl$${prefs}$preview_ddl$; end if; end $preview_prereq$;`);
assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.studioflow_customer_preferences'::regclass")).rows[0].relrowsecurity,true);
assert.equal((await db.query("select has_table_privilege('anon','public.studioflow_customer_preferences','select') allowed")).rows[0].allowed,false);
console.log('PASS: archived multi-statement prerequisite applies without synthetic migration history; RLS and anonymous denial retained.');
await db.close();
