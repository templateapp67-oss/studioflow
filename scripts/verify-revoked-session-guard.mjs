import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const root = 'supabase/migrations/';
const sql = file => readFileSync(root + file, 'utf8');
const db = new PGlite();
const a = 'a1000000-0000-4000-8000-000000000001';
const b = 'b2000000-0000-4000-8000-000000000002';
const sa = 'a3000000-0000-4000-8000-000000000003';
const sb = 'b4000000-0000-4000-8000-000000000004';
const expired = 'a5000000-0000-4000-8000-000000000005';
const session = async (role, sub, id, aal = 'aal1') => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({role, sub, session_id: id, aal})]);
  await db.exec('set role ' + role);
};
const check = () => db.query('select public.studioflow_check_rest_session()');
const ownRows = () => db.query('select owner_id from public.in_app_notifications');
const denial = {code: '42501'};
try {
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create schema auth; create schema studioflow_private;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true), '')::jsonb, '{}'::jsonb) $$;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
    create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
    create table auth.mfa_factors(user_id uuid,status text);
    create table public.studioflow_mfa_recovery_codes(user_id uuid,consumed_at timestamptz);
    grant usage on schema auth,studioflow_private to authenticated;
    create table public.in_app_notifications(owner_id uuid not null,read_at timestamptz);
    alter table public.in_app_notifications enable row level security;
    create policy notifications_select_owner on public.in_app_notifications for select to authenticated using(owner_id=auth.uid());
    grant select on public.in_app_notifications to authenticated;
    insert into auth.sessions values ('${sa}','${a}',null),('${sb}','${b}',null),('${expired}','${a}',now()-interval '1 minute');
    insert into public.in_app_notifications values ('${a}',null),('${b}',null);
  `);
  const mfa = sql('20261126143000_studioflow_mfa_recovery_codes.sql');
  const grant = 'grant execute on function studioflow_private.mfa_session_allowed() to authenticated;';
  await db.exec(mfa.slice(mfa.indexOf('create or replace function studioflow_private.mfa_session_allowed()'),mfa.indexOf(grant)+grant.length));
  const guard=sql('20261125100000_studioflow_auth_access_hardening.sql');
  await db.exec(guard.slice(guard.indexOf('create or replace function public.studioflow_check_rest_session()'),guard.indexOf('-- Preserve any existing hook')));
  const fix=sql('20261227181932_studioflow_revoked_session_guard.sql');
  await db.exec(fix); await db.exec(fix);
  await session('authenticated',a,sa);
  await check();assert.deepEqual((await ownRows()).rows,[{owner_id:a}]);
  await assert.rejects(db.query('select * from auth.sessions'),denial);
  await session('authenticated',b,sb);
  await check();assert.deepEqual((await ownRows()).rows,[{owner_id:b}]);
  for (const invalid of [sb,expired,'invalid-uuid',undefined]) {
    await session('authenticated',a,invalid);
    await assert.rejects(check(),denial); assert.deepEqual((await ownRows()).rows,[]);
  }
  await session('authenticated',a,sa);await check();
  await db.exec('reset role');await db.query('insert into auth.mfa_factors values ($1,$2)',[a,'verified']);
  await session('authenticated',a,sa);await assert.rejects(check(),/Verify your authenticator/);
  await session('authenticated',a,sa,'aal2');await check();
  await db.exec('reset role');await db.query('insert into public.studioflow_mfa_recovery_codes values ($1,now())',[a]);
  await session('authenticated',a,sa);await check();
  await db.exec('reset role');await db.query('delete from auth.sessions where id=$1',[sa]);
  await session('authenticated',a,sa,'aal2');await assert.rejects(check(),denial);assert.deepEqual((await ownRows()).rows,[]);
  await session('authenticated',a,sa,'aal1');await assert.rejects(check(),denial);
  await session('authenticated',b,sb);await check();assert.deepEqual((await ownRows()).rows,[{owner_id:b}]);
  await session('anon',undefined,undefined);await check();
  await session('service_role',undefined,undefined);await check();
  await db.exec('reset role');
  const acl=await db.query("select has_function_privilege('anon','studioflow_private.auth_session_is_active()','EXECUTE') allowed");
  assert.equal(acl.rows[0].allowed,false);
  console.log('PASS: revoked, mismatched, expired and malformed session IDs fail closed; active tenant/MFA/recovery, anon and service-role contracts are preserved.');
} finally {
  await db.close();
}
