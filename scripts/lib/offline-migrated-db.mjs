// Shared offline harness: boots a PGlite database stubbed as the Supabase
// surface (auth/storage/net/cron/vault/extensions) and applies the full
// offline migration chain in dependency order — the same chain
// verify-sql-migrations.mjs proves applies cleanly, plus the release-pending
// hardening migrations and the WhatsApp tenant tables, so the BOLA/RLS suite
// exercises the database that production actually ships.
//
// The WhatsApp platform migration references the pre-StudioFlow legacy
// `public.bookings` and `public.payment_orders` tables with foreign keys;
// minimal placeholders are created for them (salons already exists in the
// chain). Nothing under test reads or writes those placeholders; the
// WhatsApp tenant boundary is enforced through the owner_id column that
// migration 20261115174514 adds.
import {PGlite} from '@electric-sql/pglite';
// Real pgcrypto (SHA-256 token hashing, 32-byte random tokens) — the staff
// invite lifecycle and checksum flows are exercised against the same
// primitives production uses. The md5 fallback below only fires when the
// contrib module is unavailable.
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readdirSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

export async function createOfflineMigratedDb({extraExtensions = {}, includeSubscriptions = false} = {}) {

  const db=new PGlite({extensions:{pgcrypto,...extraExtensions}});
  await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin; create role authenticator nologin;
  create schema auth;
  create table public.app_admins(user_id uuid primary key);
  create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,raw_app_meta_data jsonb,banned_until timestamptz,deleted_at timestamptz,is_anonymous boolean);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
  -- Live Supabase exposes auth.role() from the JWT role claim; the released
  -- refund/payment RPCs gate on it, so the offline replay must provide it too.
  create function auth.role() returns text language sql stable as $$select nullif(current_setting('request.jwt.claim.role',true),'')$$;
  grant execute on function auth.role() to anon, authenticated, service_role, authenticator;
  -- Live Supabase grants USAGE on schema auth and EXECUTE on the claim helpers
  -- to the browser-facing roles; RLS policies (e.g. can_manage_landing_leads)
  -- call auth.jwt() as the querying role, so the offline replay must too.
  grant usage on schema auth to anon, authenticated, service_role, authenticator;
  grant execute on function auth.uid() to anon, authenticated, service_role, authenticator;
  grant execute on function auth.jwt() to anon, authenticated, service_role, authenticator;
  create table auth.mfa_factors(id uuid primary key,user_id uuid not null,status text not null default 'verified',factor_type text not null default 'totp');
  create schema storage;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(bucket_id text,name text,owner uuid,metadata jsonb);
  create function storage.foldername(name text) returns text[] language sql immutable as $$select string_to_array(name,'/')$$;
  -- Live Supabase grants USAGE on schema storage and EXECUTE on foldername to
  -- the browser-facing roles; storage RLS policies call it as the querying
  -- role, so the offline replay must too.
  grant usage on schema storage to anon, authenticated, service_role, authenticator;
  grant execute on function storage.foldername(text) to anon, authenticated, service_role, authenticator;
  create schema net;
  create function net.http_post(url text,headers jsonb default null,body jsonb default null,timeout_milliseconds integer default null) returns bigint language sql as $$select 0::bigint$$;
  create publication supabase_realtime;
  create schema vault;
  create table vault.secrets(id uuid primary key default gen_random_uuid(),secret text,name text,description text);
  create view vault.decrypted_secrets as select id,secret as decrypted_secret,name from vault.secrets;
  create function vault.create_secret(secret text,name text,description text) returns uuid language sql as $$insert into vault.secrets(secret,name,description) values(secret,name,description) returning id$$;
  create table public.studioflow_transactional_email_outbox(
    id uuid primary key default gen_random_uuid(),event_key text not null unique,kind text not null,recipient_email text not null,
    email_payload jsonb not null,booking_id uuid,payment_id text,
    status text not null default 'pending' check(status in ('pending','sending','sent','delivered','bounced','failed','complained','suppressed')),
    resend_email_id text unique,attempts integer not null default 0,
    retryable boolean not null default false,next_attempt_at timestamptz,last_error_code text,
    sent_at timestamptz,delivered_at timestamptz,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
  create schema cron;
  create function cron.schedule(job text,schedule text,command text) returns bigint language sql as $$select 0::bigint$$;
  create function cron.unschedule(job text) returns boolean language sql as $$select true$$;
  `);
  try{await db.exec(`create schema extensions; create extension pgcrypto with schema extensions;`);}
  catch{await db.exec(`create schema if not exists extensions;
  create or replace function extensions.gen_random_bytes(n integer) returns bytea language sql as $$select decode(md5(random()::text),'hex')$$;
  create or replace function extensions.digest(data text,algo text) returns bytea language sql as $$select decode(md5(data),'hex')$$;`);}

  // Dollar-quote-aware splitter: naive ';' splitting breaks plpgsql bodies.
  const splitSql=(sql)=>{
    const out=[];let cur='',i=0,tag=null,quote=false,line=false;
    while(i<sql.length){
      const two=sql.slice(i,i+2);
      if(line){cur+=sql[i];if(sql[i]==='\n')line=false;i++;continue;}
      if(two==='--'&&!quote&&!tag){line=true;cur+=two;i+=2;continue;}
      if(sql[i]==="'"&&!tag){if(sql[i+1]==="'"){cur+="''";i+=2;continue;}quote=!quote;cur+=sql[i];i++;continue;}
      if(sql[i]==='$'&&!quote){
        const m=sql.slice(i).match(/^\$[A-Za-z_0-9]*\$/);
        if(m){if(!tag)tag=m[0];else if(tag===m[0])tag=null;cur+=m[0];i+=m[0].length;continue;}
      }
      if(sql[i]===';'&&!quote&&!tag){if(cur.trim())out.push(cur);cur='';i++;continue;}
      cur+=sql[i];i++;
    }
    if(cur.trim())out.push(cur);
    assert.equal(tag,null,'Unterminated dollar-quoted SQL body');
    return out;
  };
  const applySqlText=async(sql,label='SQL file')=>{
    const stmts=splitSql(sql).filter(s=>!/^\s*(begin|commit)\s*;?\s*$/i.test(s));
    await db.exec('BEGIN');
    try{
      for(let i=0;i<stmts.length;i++){
        try{await db.exec(stmts[i]);}
        catch(e){throw new Error('statement '+(i+1)+'/'+stmts.length+': '+(e.message||e)+'\n'+stmts[i].slice(0,1200));}
      }
      await db.exec('COMMIT');
    }catch(e){try{await db.exec('ROLLBACK')}catch{}throw new Error(label+': '+(e.message||e));}
  };
  const applyFile=async(name)=>applySqlText(readFileSync('backend/'+name,'utf8'),'backend/'+name);
  const files=readdirSync('backend').filter(n=>n.endsWith('.sql')&&!n.includes('verification')).sort();
  const pending=new Map(files.map(n=>[n,'']));
  const ANCHORED=['studioflow-shared-tables.sql','studioflow-schema.sql','studioflow-android-foundation.sql','customer-portal.sql','starter-packages.sql'];
  // Refinements that must win last, plus multi-service binders that need the gap cores.
  const LATE=['customer-discovery-sections.sql','starter-packages-onboarding-guard.sql','studioflow-customer-wiring-gaps.sql','booking-coupons.sql','booking-add-ons.sql','customer-demo-bookings.sql','studioflow-pos-refunds.sql'];
  const order=[...ANCHORED.filter(f=>pending.has(f)),...[...pending.keys()].filter(f=>!ANCHORED.includes(f)&&!LATE.includes(f)),...LATE.filter(f=>pending.has(f))];
  let applied=[];
  for(let round=0;round<12&&pending.size;round++){
    let progress=false;
    for(const name of order){
      if(!pending.has(name))continue;
      try{
        await applyFile(name);
        pending.delete(name);applied.push(name);progress=true;
      }catch(e){pending.set(name,String(e.message||e).split('\n')[0].slice(0,320));}
    }
    if(!progress)break;
  }
  assert.equal(pending.size,0,'Migrations failed to converge:\n'+[...pending].map(([n,e])=>` - ${n}: ${e}`).join('\n'));
  // Apply the additive Template 12 migration against the same stubbed Supabase
  // surface so client-table/RLS checks include the new data layer as well.
  // Follow the timestamped migration order: shared multibranch schema first,
  // then Template 12, then its dependent multibranch extension.
  await db.exec(readFileSync('supabase/pending-features/202610300004_multibranch_support.sql','utf8'));
  await db.exec(readFileSync('supabase/pending-features/202610300005_iron_ink_social_videos.sql','utf8'));
  await db.exec(readFileSync('supabase/pending-features/202611020001_ziya_promotions_and_loyalty.sql','utf8'));

  // Live-catalog assertions: every client-called RPC/table/bucket exists,
  // RLS is on, realtime publication is complete.
  const clientRpc=(src)=>{
    const names=new Set();
    for(const m of src.matchAll(/\.rpc\(\s*['"`]([A-Za-z0-9_]+)['"`]/g))names.add(m[1]);
    for(const n of ['studioflow_book','studioflow_validate_ref'])if(src.includes(`'${n}'`))names.add(n);
    return [...names].filter(n=>/^(studioflow_|get_my_|nexora_)/.test(n));
  };
  const walk=(dir)=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(dir+'/'+e.name):dir+'/'+e.name.endsWith('.tsx')||e.name.endsWith('.ts')?[dir+'/'+e.name]:[]);
  // Client catalog assertions inspect browser application code only. Edge Functions
  // use service_role for internal RPCs (including tenant-private WhatsApp operations),
  // so their calls must be checked by the dedicated Edge Function security verifier
  // and WhatsApp platform contract verifier, not treated as browser-callable RPCs.
  const src=['src'].flatMap(d=>{try{return walk(d)}catch{return[]}}).map(f=>readFileSync(f,'utf8')).join('\n');
  await db.exec(readFileSync('supabase/pending-features/202611030003_template15_keshkraft.sql','utf8'));
  await db.exec(readFileSync('supabase/pending-features/202611050001_booking_multi_services.sql','utf8'));
  await db.exec(readFileSync('supabase/pending-features/202611050001_booking_multi_services.sql','utf8'));
  // NEXORA SALONOS landing data layer: schema, published seed content and the
  // shared lead rate-limit counters. The landing page reads these tables with
  // the publishable browser key, so their RLS state is verified here as well.
  await db.exec(readFileSync('supabase/migrations/20261107070508_nexora_salon_landing_database.sql','utf8'));
  await db.exec(readFileSync('supabase/pending-features/202611070002_nexora_salon_landing_seed.sql','utf8'));
  await db.exec(readFileSync('supabase/migrations/20261107071230_nexora_salon_landing_rate_limits.sql','utf8'));
  // Demo-request operations: idempotency, CRM delivery state, retention, the
  // audit trail and the published privacy notice link.
  await db.exec(readFileSync('supabase/migrations/20261107082654_nexora_demo_lead_operations.sql','utf8'));
  await db.exec(readFileSync('supabase/migrations/20261107082952_nexora_demo_lead_retention_default.sql','utf8'));
  await db.exec(readFileSync('supabase/migrations/20261107083327_nexora_landing_privacy_link.sql','utf8'));
  // Finish the selected pre-Template-12 migrations before the reconciled
  // Template 12 version and its branch-specific extension.
  await db.exec(readFileSync('supabase/migrations/20261113120946_template12_iron_ink.sql','utf8'));
  await db.exec(readFileSync('supabase/pending-features/20261113120947_multibranch_template12_support.sql','utf8'));
  // Unified salon CRM + role-level permission matrix: the browser calls these
  // RPCs (`src/components/SalonCRM.tsx`) and resolves staff roles through them,
  // so their sources must be replayed before the live-catalog scan.
  await applySqlText(readFileSync('supabase/migrations/20261119070000_unified_salon_crm.sql','utf8'),'supabase/migrations/20261119070000_unified_salon_crm.sql');
  const staffRoleSql=readFileSync('supabase/migrations/20261119080000_staff_role_permissions.sql','utf8');
  assert.match(staffRoleSql,/create or replace function public\.studioflow_normalize_staff_access_role\(p_role text\)/,
    'staff access-role normalizer is defined');
  assert.match(staffRoleSql,/'Manager \(Full Access\)' then array\[/,
    'manager permission set is the largest set');
  assert.doesNotMatch(staffRoleSql,/grant execute on function public\.studioflow_my_branch_role\(uuid\) to (anon|public)/,
    'the caller branch-role helper is never exposed to anonymous clients');
  await applySqlText(staffRoleSql,'supabase/migrations/20261119080000_staff_role_permissions.sql');
  const {rows:[roleMatrix]}=await db.query(`
    select
      public.studioflow_normalize_staff_access_role('superadmin') as unknown_role,
      public.studioflow_normalize_staff_access_role(null) as null_role,
      public.studioflow_normalize_staff_access_role('receptionist') as legacy_receptionist,
      array_length(public.studioflow_staff_role_permissions('Manager (Full Access)'),1) as manager_perms,
      array_length(public.studioflow_staff_role_permissions('Receptionist (Frontdesk)'),1) as receptionist_perms,
      array_length(public.studioflow_staff_role_permissions('Service Provider (Assigned)'),1) as provider_perms,
      public.studioflow_staff_has_permission('Receptionist (Frontdesk)','manage_team') as receptionist_manages_team,
      public.studioflow_staff_has_permission('Service Provider (Assigned)','process_pos_payments') as provider_pos
  `);
  assert.equal(roleMatrix.unknown_role,'Service Provider (Assigned)','unknown roles fail closed to least privilege');
  assert.equal(roleMatrix.null_role,'Service Provider (Assigned)','missing roles fail closed to least privilege');
  assert.equal(roleMatrix.legacy_receptionist,'Receptionist (Frontdesk)','legacy role aliases normalize');
  assert.ok(roleMatrix.manager_perms>roleMatrix.receptionist_perms&&roleMatrix.receptionist_perms>roleMatrix.provider_perms,
    'roles are strictly nested in privilege order');
  assert.equal(roleMatrix.receptionist_manages_team,false,'receptionists cannot manage the team');
  assert.equal(roleMatrix.provider_pos,false,'service providers cannot run POS payments');

  // Staff invites + separate staff login: tables, hashed-token lifecycle RPCs,
  // role/branch-filtered staff workspace and the additive staff booking policy.
  const staffInviteSql=readFileSync('supabase/migrations/20261119120000_staff_invites_and_staff_login.sql','utf8');
  assert.match(staffInviteSql,/create table if not exists public\.studioflow_staff_invites/,'invite ledger exists');
  assert.match(staffInviteSql,/token_hash text not null unique/,'invite tokens are stored hashed');
  assert.doesNotMatch(staffInviteSql,/token text not null/,'no plaintext invite token column');
  assert.match(staffInviteSql,/create policy studioflow_staff_invites_owner_manage[\s\S]*?owner_id = \(select auth\.uid\(\)\)/,'invite RLS is owner-scoped');
  assert.match(staffInviteSql,/create policy studioflow_bookings_staff_read/,'staff booking policy is additive');
  assert.doesNotMatch(staffInviteSql,/drop policy if exists studioflow_bookings_read/,'the owner booking policy is never dropped');
  await applySqlText(staffInviteSql,'supabase/migrations/20261119120000_staff_invites_and_staff_login.sql');
  const {rows:[staffSecurity]}=await db.query(`
    select
      has_function_privilege('anon','public.studioflow_staff_invite_lookup(text)','EXECUTE') as anon_lookup,
      has_function_privilege('anon','public.studioflow_staff_invite_accept(text)','EXECUTE') as anon_accept,
      has_function_privilege('anon','public.studioflow_staff_workspace()','EXECUTE') as anon_workspace,
      has_function_privilege('anon','public.studioflow_staff_invite_create(text,text,text[],text,text,integer)','EXECUTE') as anon_create,
      has_function_privilege('authenticated','public.studioflow_staff_invite_accept(text)','EXECUTE') as auth_accept,
      has_function_privilege('authenticated','public.studioflow_staff_workspace()','EXECUTE') as auth_workspace,
      has_table_privilege('anon','public.studioflow_staff_invites','SELECT') as anon_invite_select,
      has_table_privilege('anon','public.studioflow_staff_members','SELECT') as anon_member_select,
      (select c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='studioflow_staff_invites') as invite_rls,
      (select c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='studioflow_staff_members') as member_rls
  `);
  assert.equal(staffSecurity.anon_lookup,true,'signed-out visitors can look up an invite token');
  assert.equal(staffSecurity.anon_accept,false,'anonymous clients cannot accept an invite');
  assert.equal(staffSecurity.anon_workspace,false,'anonymous clients cannot read a staff workspace');
  assert.equal(staffSecurity.anon_create,false,'anonymous clients cannot mint invites');
  assert.equal(staffSecurity.auth_accept,true,'signed-in staff can accept an invite');
  assert.equal(staffSecurity.auth_workspace,true,'signed-in staff can read their projection');
  assert.equal(staffSecurity.anon_invite_select,false,'anon cannot read the invite ledger');
  assert.equal(staffSecurity.anon_member_select,false,'anon cannot read staff memberships');
  assert.equal(staffSecurity.invite_rls,true,'invite ledger has RLS enabled');
  assert.equal(staffSecurity.member_rls,true,'staff memberships have RLS enabled');

  // Malformed and unknown tokens resolve to 'invalid' and never throw.
  const {rows:[lookupBad]}=await db.query(`select
    public.studioflow_staff_invite_lookup('') as empty,
    public.studioflow_staff_invite_lookup('short') as short,
    public.studioflow_staff_invite_lookup(repeat('a',64)) as unknown`);
  assert.equal(lookupBad.empty.status,'invalid','empty token is invalid');
  assert.equal(lookupBad.short.status,'invalid','short token is invalid');
  assert.equal(lookupBad.unknown.status,'invalid','unknown token is invalid');

  // Staff access hardening: empty branch scope fails closed, stale branches are
  // filtered, acceptance is atomic, and no policy recurse into its own table.
  const hardeningFile='supabase/migrations/20261119140000_staff_access_hardening.sql';
  const hardeningSql=readFileSync(hardeningFile,'utf8');
  assert.match(hardeningSql,/all_branches boolean not null default false/,'explicit all-branches flag exists');
  assert.match(hardeningSql,/security definer/g,'authorization helpers are SECURITY DEFINER');
  assert.match(hardeningSql,/studioflow_staff_member_update_access/,'owner can edit a live login\'s access');
  // The old "empty array means every branch" behaviour must be gone.
  assert.doesNotMatch(hardeningSql,/coalesce\(cardinality\(sm\.branch_ids\), 0\) = 0[\s\S]{0,80}then null/,
    'empty branch scope is never treated as all branches');
  await applySqlText(hardeningSql,hardeningFile);

  const {rows:[hardeningGrants]}=await db.query(`
    select
      has_function_privilege('anon','public.studioflow_is_salon_owner(uuid)','EXECUTE') as anon_is_owner,
      has_function_privilege('anon','public.studioflow_staff_scope(uuid)','EXECUTE') as anon_scope,
      has_function_privilege('anon','public.studioflow_current_staff_can(uuid,text)','EXECUTE') as anon_can,
      has_function_privilege('anon','public.studioflow_is_assigned_branch(uuid,text)','EXECUTE') as anon_branch,
      has_function_privilege('anon','public.studioflow_staff_invite_lookup(text)','EXECUTE') as anon_lookup,
      has_function_privilege('anon','public.studioflow_staff_member_update_access(uuid,text,text[],boolean)','EXECUTE') as anon_update_access,
      has_function_privilege('anon','public.studioflow_staff_invite_create(text,text,text[],text,text,integer,boolean)','EXECUTE') as anon_create_new,
      to_regprocedure('public.studioflow_staff_invite_create(text,text,text[],text,text,integer)') is null as old_create_dropped,
      has_function_privilege('authenticated','public.studioflow_staff_member_update_access(uuid,text,text[],boolean)','EXECUTE') as auth_update_access,
      has_function_privilege('authenticated','public.studioflow_staff_scope_view(uuid)','EXECUTE') as auth_scope_view,
      has_function_privilege('anon','public.studioflow_staff_scope_view(uuid)','EXECUTE') as anon_scope_view
  `);
  assert.equal(hardeningGrants.anon_is_owner,false,'anon cannot probe owner identity');
  assert.equal(hardeningGrants.anon_scope,false,'anon cannot read a branch scope');
  assert.equal(hardeningGrants.anon_can,false,'anon cannot evaluate permissions');
  assert.equal(hardeningGrants.anon_branch,false,'anon cannot test branch assignment');
  assert.equal(hardeningGrants.anon_lookup,true,'the invite lookup stays the only anonymous function');
  assert.equal(hardeningGrants.anon_update_access,false,'anon cannot rewrite staff access');
  assert.equal(hardeningGrants.auth_update_access,true,'the owner can rewrite staff access while signed in');
  assert.equal(hardeningGrants.auth_scope_view,true,'signed-in staff can read their scope summary');
  assert.equal(hardeningGrants.anon_scope_view,false,'the scope summary is not anonymous');
  assert.equal(hardeningGrants.anon_create_new,false,'anon cannot mint invites with the new signature either');
  assert.equal(hardeningGrants.old_create_dropped,true,'the superseded invite creator cannot be called by signed-out visitors');

  // An empty scope (no grant, no branch) must never match a branch.
  const {rows:[failClosed]}=await db.query(`
    select
      public.studioflow_is_assigned_branch(gen_random_uuid(),'any-branch') as unknown_owner_branch,
      public.studioflow_is_assigned_branch(null,'any-branch') as null_owner_branch,
      public.studioflow_staff_scope(gen_random_uuid()) is null as scope_reads_null,
      public.studioflow_current_staff_id(gen_random_uuid()) is null as stranger_has_no_membership
  `);
  assert.equal(failClosed.unknown_owner_branch,false,'an unknown owner never grants a branch');
  assert.equal(failClosed.null_owner_branch,false,'a null owner never grants a branch');
  // A stranger has no membership, so scope returns no row (null). That is the
  // same value an explicit all-branches grant produces, which is why every
  // branch check pairs it with a membership test.
  assert.equal(failClosed.stranger_has_no_membership,true,'a stranger is not an active staff member');
  assert.equal(failClosed.scope_reads_null,true,'a stranger scope is "no row", never a branch list');

  // The rewritten staff booking policy must use the helpers, not inline joins.
  const {rows:staffPolicyRows}=await db.query(
    "select qual from pg_policies where schemaname='public' and tablename='studioflow_bookings' and policyname='studioflow_bookings_staff_read'"
  );
  assert.equal(staffPolicyRows.length,1,'the staff booking policy exists');
  assert.match(staffPolicyRows[0].qual,/studioflow_is_assigned_branch/,'the staff policy enforces branch scope');
  assert.match(staffPolicyRows[0].qual,/studioflow_current_staff_can/,'the staff policy enforces the role permission');

  // Domain-table RLS: branch scope for branches, the public catalogue replacement
  // and the staff booking write policies. Behaviour is measured in
  // verify-domain-rls.mjs; here the migration is replayed so it cannot rot.
  const domainRlsFile = 'supabase/migrations/20261121120000_domain_tables_fail_closed_rls.sql';
  const domainRlsSql = readFileSync(domainRlsFile, 'utf8');
  // The proposal's placeholder helpers must never appear in executable SQL; only
  // the real `studioflow_`-prefixed functions may be called by a policy. Comments
  // are stripped first, because the header documents the proposal's names as prose.
  const domainRlsCode = domainRlsSql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ');
  assert.doesNotMatch(domainRlsCode, /(?<!studioflow_)\bhas_staff_role\(/,
    'the domain migration does not call a non-existent has_staff_role()');
  assert.doesNotMatch(domainRlsCode, /(?<!studioflow_)\bcan_access_branch\(/,
    'the domain migration does not call a non-existent can_access_branch()');
  assert.doesNotMatch(domainRlsCode, /(?<!studioflow_)\bis_salon_owner\(/,
    'the domain migration does not call a non-existent is_salon_owner()');
  assert.match(domainRlsSql, /studioflow_is_assigned_branch\(branches\.site_id, branches\.id::text\)/,
    'staff branch reads are scoped through the fail-closed helper');
  assert.match(domainRlsSql, /drop policy if exists services_public_read on public\.services/,
    'the wide public services policy is replaced, not stacked on');
  assert.match(domainRlsSql, /coalesce\(is_bookable_online, true\) is true/,
    'the public catalogue keeps only services a storefront would show');
  // The Nexora-era domain tables are not part of the converging chain replayed
  // above, so their columns are declared here (matching the live schema) to prove
  // the migration applies against them.
  await db.exec(`
  create table if not exists public.salons (id uuid primary key, is_active boolean not null default true, deleted_at timestamptz);
  create table if not exists public.services (
    id uuid primary key default gen_random_uuid(), owner_id uuid,
    name text not null default 'Service', category text not null default 'Hair',
    description text not null default '', icon text not null default 'spa',
    price numeric(12,2) not null default 0, duration_minutes integer not null default 30,
    popular boolean not null default false, show_duration boolean not null default true,
    sort_order integer, created_at timestamptz not null default now(), updated_at timestamptz,
    salon_id uuid, price_paise bigint, is_active boolean not null default true,
    is_bookable_online boolean, is_featured boolean, display_order integer, image_url text
  );
  create table if not exists public.branches (
    id uuid primary key default gen_random_uuid(), site_id uuid not null, name text not null default 'Branch', is_active boolean not null default true
  );
  -- The fixture tables are created after the shared role setup, so the read
  -- grants the live project already has are declared here (matching acl:
  -- anon=r on both, authenticated=arwd on services).
  grant select on public.services, public.branches, public.salons to anon, authenticated;
  grant select on public.services to authenticated;
  `);
  await applySqlText(domainRlsSql, domainRlsFile);

  const {rows:domainPolicies}=await db.query(`
    select tablename, policyname, cmd, coalesce(qual,'') || ' ' || coalesce(with_check,'') as body
    from pg_policies
    where schemaname='public'
      and tablename in ('branches','services','studioflow_services','studioflow_bookings')
    order by tablename, policyname
  `);
  const policyNames = domainPolicies.map(row=>row.policyname);
  assert.ok(policyNames.includes('branches_select_owner_or_assigned_staff'),'staff can read their branches');
  assert.ok(policyNames.includes('studioflow_services_staff_read'),'staff can read their salon catalogue');
  assert.ok(policyNames.includes('studioflow_bookings_staff_write'),'staff can move a booking through its lifecycle');
  assert.ok(policyNames.includes('studioflow_bookings_staff_insert'),'front desk can create a booking in scope');
  // The public catalogue policy must not have been left permissive.
  const publicServices = domainPolicies.find(row=>row.policyname==='services_public_read');
  assert.ok(publicServices,'the public services policy exists');
  assert.match(publicServices.body,/is_bookable_online/,'public services are not the old blanket is_active rule');
  assert.equal(domainPolicies.filter(row=>row.policyname==='services_public_read').length,1,
    'exactly one public services policy remains (policies are OR\'d, so a leftover would widen it)');

  // Column privacy on the public catalogue: anonymous reads must not carry the
  // salon owner's UUID. Row policies cannot express this, so the grant is narrowed
  // to explicit columns and the row policy stays installed.
  const columnPrivacyFile = 'supabase/migrations/20261121130000_hide_owner_id_on_public_services.sql';
  const columnPrivacySql = readFileSync(columnPrivacyFile, 'utf8');
  assert.match(columnPrivacySql, /revoke select on table public\.services from anon/,
    'the table-wide anonymous grant is withdrawn before column grants');
  assert.doesNotMatch(columnPrivacySql, /grant select \([^)]*owner_id/i,
    'owner_id is never granted back to anon');
  // Comments are stripped first: the header explains the rejected
  // `security_invoker` approach as prose.
  const columnPrivacyCode = columnPrivacySql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ');
  assert.doesNotMatch(columnPrivacyCode, /security_invoker/i,
    'no security_invoker view is shipped: it would need the very grant the migration revokes');
  await applySqlText(columnPrivacySql, columnPrivacyFile);

  const {rows:[columnPrivacy]}=await db.query(`
    select
      has_column_privilege('anon','public.services','owner_id','SELECT') as anon_owner_id,
      has_column_privilege('anon','public.services','name','SELECT') as anon_name,
      has_column_privilege('anon','public.services','price','SELECT') as anon_price,
      has_column_privilege('authenticated','public.services','owner_id','SELECT') as auth_owner_id,
      (select count(*)::int from pg_policies where schemaname='public' and tablename='services' and policyname='services_public_read') as public_rows_policy
  `);
  assert.equal(columnPrivacy.anon_owner_id,false,'anon cannot read public.services.owner_id');
  assert.equal(columnPrivacy.anon_name,true,'anon keeps the catalogue columns a storefront renders');
  assert.equal(columnPrivacy.anon_price,true,'anon keeps service prices');
  assert.equal(columnPrivacy.auth_owner_id,true,'signed-in sessions keep owner_id for the owner workspace');
  assert.equal(columnPrivacy.public_rows_policy,1,'column grants do not replace the row filter');

  // Storefront privacy: owner_id must not reach anonymous readers of the
  // published-site catalogue. Measured behaviourally in
  // verify-storefront-privacy.mjs; replayed here so the grants cannot rot.
  const storefrontViewFile='supabase/migrations/20261121130001_public_storefront_view.sql';
  const storefrontViewSql=readFileSync(storefrontViewFile,'utf8');
  assert.match(storefrontViewSql,/create or replace view public\.public_salon_websites/i,
    'the public storefront view is created');
  assert.match(storefrontViewSql,/revoke select on public\.studioflow_websites from anon/i,
    'anonymous direct reads of the base table are withdrawn');
  assert.match(storefrontViewSql,/grant select on public\.public_salon_websites to anon, authenticated/i,
    'the projection view is granted to anon so the storefront still renders');
  // This historical migration creates a SECURITY DEFINER view. A later
  // migration replaces it with a SECURITY INVOKER view and narrow grants.
  assert.doesNotMatch(storefrontViewSql.split('revoke select on public.studioflow_websites')[0].replace(/--[^\n]*/g,''),
    /security_invoker\s*=\s*true/i,
    'the historical view intentionally predates the invoker hardening');
  assert.doesNotMatch(storefrontViewSql,/\bowner_id\b[^\n]*from public\.public_salon_websites/i,
    'no read path selects owner_id out of the public projection');

  // The fixture tables this migration touches are Nexora-era tables created
  // outside the replayed chain, so declare them as the live schema has them.
  await db.exec(`
  create schema if not exists studioflow_private;
  create table if not exists public.studioflow_websites (
    owner_id uuid primary key,
    slug text not null unique,
    content jsonb not null default '{}'::jsonb,
    published_at timestamptz
  );
  alter table public.studioflow_websites enable row level security;
  -- The replayed chain may already have installed this policy.
  do $$ begin
    if not exists (select 1 from pg_policies where schemaname='public' and tablename='studioflow_websites' and policyname='studioflow_websites_read') then
      create policy studioflow_websites_read on public.studioflow_websites for select to anon, authenticated using(true);
    end if;
  end $$;
  grant select on public.studioflow_websites to anon, authenticated;
  create table if not exists public.studioflow_demo_bookings (
    id uuid primary key default gen_random_uuid(), customer_id uuid, owner_id uuid,
    request_id uuid, status text not null default 'confirmed', payload jsonb,
    created_at timestamptz not null default now()
  );
  alter table public.studioflow_demo_bookings enable row level security;
  grant select, insert, update on public.studioflow_bookings, public.studioflow_demo_bookings to authenticated;
  `);
  await applySqlText(storefrontViewSql,storefrontViewFile);

  const storefrontSecurityFile='supabase/migrations/20261124095142_public_storefront_security_invoker.sql';
  const storefrontSecuritySql=readFileSync(storefrontSecurityFile,'utf8');
  assert.match(storefrontSecuritySql,/with\s*\(security_invoker\s*=\s*true\)/i,
    'the follow-up view runs with caller privileges');
  assert.match(storefrontSecuritySql,/grant select\s*\(slug, content, published_at\)/i,
    'anonymous access is limited to the storefront projection columns');
  assert.doesNotMatch(storefrontSecuritySql,/public\.studioflow_bookings|public\.services|public\.salons/i,
    'storefront hardening does not change booking or unrelated public API permissions');
  await applySqlText(storefrontSecuritySql,storefrontSecurityFile);

  const {rows:[storefrontPrivacy]}=await db.query(`
    select
      has_table_privilege('anon','public.studioflow_websites','SELECT') as anon_base_read,
      has_table_privilege('authenticated','public.studioflow_websites','SELECT') as auth_base_read,
      has_column_privilege('anon','public.studioflow_websites','owner_id','SELECT') as anon_owner_id,
      has_column_privilege('anon','public.studioflow_websites','slug','SELECT') as anon_slug,
      (select reloptions from pg_class where oid='public.public_salon_websites'::regclass) as view_options,
      (select count(*)::int from information_schema.columns
         where table_schema='public' and table_name='public_salon_websites' and column_name='owner_id') as view_owner_id_columns,
      (select count(*)::int from pg_trigger
         where tgrelid='public.studioflow_bookings'::regclass and tgname='studioflow_stamp_booking_salon_slug') as bookings_slug_trigger,
      (select count(*)::int from pg_trigger
         where tgrelid='public.studioflow_demo_bookings'::regclass and tgname='studioflow_stamp_demo_booking_salon_slug') as demo_slug_trigger
  `);
  assert.equal(storefrontPrivacy.anon_base_read,false,'anon can no longer read public.studioflow_websites directly');
  assert.equal(storefrontPrivacy.auth_base_read,true,'authenticated keeps base-table SELECT for owner screens');
  assert.equal(storefrontPrivacy.anon_owner_id,false,'anon cannot read owner_id');
  assert.equal(storefrontPrivacy.anon_slug,true,'anon can read the public slug column');
  assert(storefrontPrivacy.view_options?.includes('security_invoker=true'),'storefront view is security_invoker');
  assert.equal(storefrontPrivacy.view_owner_id_columns,0,'the public projection has no owner_id column');
  assert.equal(storefrontPrivacy.bookings_slug_trigger,1,'bookings stamp the public salon slug on write');
  assert.equal(storefrontPrivacy.demo_slug_trigger,1,'demo bookings stamp the public salon slug on write');

  // Website publish hardening + follow-up slug-casing/subdomain/compat fix + hold_expires_at compat.
  const robustPublishFile='supabase/migrations/20261123082445_studioflow_robust_website_publish.sql';
  const holdExpiresCompatFile='supabase/migrations/20261124095101_studioflow_bookings_hold_expires_at_compat.sql';
  await applySqlText(readFileSync(robustPublishFile,'utf8'),robustPublishFile);
  // The slug-case fix from 20261123093000 is included in the later tracking
  // isolation migration; the archived source is intentionally not replayed as a
  // second live migration.
  await applySqlText(readFileSync(holdExpiresCompatFile,'utf8'),holdExpiresCompatFile);
  const publishTrackingFile='supabase/migrations/20261124095131_studioflow_publish_optional_tracking_isolation.sql';
  await applySqlText(readFileSync(publishTrackingFile,'utf8'),publishTrackingFile);
  await applySqlText(storefrontSecuritySql,storefrontSecurityFile);
  const {rows:[holdExpiresCol]}=await db.query(`
    select data_type from information_schema.columns
    where table_schema='public' and table_name='studioflow_bookings' and column_name='hold_expires_at'
  `);
  assert.equal(holdExpiresCol?.data_type,'timestamp with time zone','studioflow_bookings.hold_expires_at exists as timestamptz');
  const {rows:[publishGrants]}=await db.query(`
    select
      has_function_privilege('anon','public.studioflow_publish()','EXECUTE') as anon_publish,
      has_function_privilege('authenticated','public.studioflow_publish()','EXECUTE') as auth_publish,
      has_function_privilege('anon','studioflow_private.publish()','EXECUTE') as anon_private_publish,
      has_function_privilege('authenticated','studioflow_private.publish()','EXECUTE') as auth_private_publish
  `);
  assert.equal(publishGrants.anon_publish,false,'anon cannot execute public.studioflow_publish()');
  assert.equal(publishGrants.auth_publish,true,'authenticated can execute public.studioflow_publish()');
  assert.equal(publishGrants.anon_private_publish,false,'anon cannot execute studioflow_private.publish()');
  assert.equal(publishGrants.auth_private_publish,true,'authenticated can execute studioflow_private.publish() via SECURITY INVOKER wrapper');

  // Webhook replay protection ledger + claim/finish RPCs (service-role only).
  const webhookLedgerFile='supabase/migrations/20261127090000_processed_webhook_events.sql';
  await applySqlText(readFileSync(webhookLedgerFile,'utf8'),webhookLedgerFile);
  const razorpayRetryFile='supabase/migrations/20261129120001_studioflow_razorpay_webhook_retry.sql';
  await applySqlText(readFileSync(razorpayRetryFile,'utf8'),razorpayRetryFile);

  // NEXORA WhatsApp test mode: apply its private QA ledger and the follow-up
  // rename migration before the live-catalog scan. The limiter is intentionally
  // server-only (service_role grant only) and is not a browser-facing RPC.
  await db.exec(readFileSync('supabase/migrations/20261115131821_studioflow_whatsapp_test_booking_api.sql','utf8'));
  await db.exec(readFileSync('supabase/migrations/20261115145202_private_whatsapp_test_rate_limit.sql','utf8'));
  // Execute the production reconciliation migration in CI; this previously
  // escaped validation because only backend/ migrations were replayed.
  const reconcileSchemas=['studioflow_private','studioflow_android_private'];
  const {rows:reconcileSchemaRows}=await db.query(
    "select nspname as schema_name from pg_namespace where nspname=any($1::text[]) order by nspname",
    [reconcileSchemas]
  );
  assert.deepEqual(reconcileSchemaRows.map(row=>row.schema_name),[...reconcileSchemas].sort(),
    'Template 15 reconciliation requires studioflow_private and studioflow_android_private schemas');
  const reconcileSql=readFileSync('supabase/migrations/20261117130000_reconcile_template15_multiservice_booking.sql','utf8');
  assert.equal((reconcileSql.match(/\$\$/g)||[]).length%2,0,
    'Template 15 reconciliation migration must have balanced dollar-quote delimiters');
  assert.match(reconcileSql,/returns jsonb language plpgsql stable security definer set search_path='' as \$\$/,
    'Template 15 migration function body must start with a valid dollar-quote delimiter');
  await applySqlText(reconcileSql,'supabase/migrations/20261117130000_reconcile_template15_multiservice_booking.sql');
  // Replay every tracked Tawk migration chronologically against the clean offline database.
  const tawkMigrationNames = readdirSync('supabase/migrations')
    .filter(name => name.toLowerCase().includes('tawk') && name.endsWith('.sql'))
    .sort();
  assert.ok(tawkMigrationNames.includes('20261118203000_add_tawk_widget_connection.sql'),
    'the final Tawk schema migration is tracked');
  const tawkMigrationSql = new Map();
  for (const name of tawkMigrationNames) {
    const file = 'supabase/migrations/' + name;
    const sql = readFileSync(file, 'utf8');
    tawkMigrationSql.set(name, sql);
    await applySqlText(sql, file);
  }

  const tawkMigration = tawkMigrationSql.get('20261118203000_add_tawk_widget_connection.sql');
  const tawkLower = tawkMigration.toLowerCase();
  assert.match(tawkMigration, /create schema if not exists studioflow_tawk_private/i,
    'Tawk migration explicitly creates the private schema');
  assert.match(tawkMigration, /create table if not exists studioflow_tawk_private\.property_mappings/i,
    'Tawk migration explicitly creates the property_mappings prerequisite');
  assert.match(tawkMigration, /create table if not exists studioflow_tawk_private\.widget_connections/i,
    'Tawk migration explicitly creates the widget_connections table');
  assert.match(tawkMigration, /check\s*\(\s*lower\(tawk_widget_id\)\s*=\s*'default'\s+or\s+tawk_widget_id\s*~/i,
    'database widget constraint accepts default plus standard IDs');
  assert.match(tawkMigration, /not\s*\(\s*lower\(p_widget_id\)\s*=\s*'default'/i,
    'service-role owner RPC accepts default widget IDs as well as standard IDs');
  const schemaAt = tawkLower.indexOf('create schema if not exists studioflow_tawk_private');
  const propertyTableAt = tawkLower.indexOf('create table if not exists studioflow_tawk_private.property_mappings');
  const widgetTableAt = tawkLower.indexOf('create table if not exists studioflow_tawk_private.widget_connections');
  const firstAlterAt = tawkLower.indexOf('alter table');
  const firstRpcAt = tawkLower.indexOf('create or replace function');
  assert.ok(schemaAt >= 0 && propertyTableAt > schemaAt && widgetTableAt > schemaAt,
    'private schema is created before both private tables');
  assert.ok(firstAlterAt > propertyTableAt && firstAlterAt > widgetTableAt,
    'both private tables are created before any ALTER TABLE statement');
  assert.ok(firstRpcAt > firstAlterAt,
    'both private tables are ready before public Tawk RPC creation');

  const { rows: [tawkSecurity] } = await db.query(`
    select
      has_function_privilege('anon', 'public.studioflow_tawk_public_config(text)', 'EXECUTE') as anon_public_lookup,
      has_function_privilege('authenticated', 'public.studioflow_tawk_public_config(text)', 'EXECUTE') as owner_public_lookup,
      has_function_privilege('anon', 'public.studioflow_tawk_owner_connection(text,uuid,text,text,text)', 'EXECUTE') as anon_owner_manage,
      has_function_privilege('authenticated', 'public.studioflow_tawk_owner_connection(text,uuid,text,text,text)', 'EXECUTE') as owner_role_manage,
      has_function_privilege('service_role', 'public.studioflow_tawk_owner_connection(text,uuid,text,text,text)', 'EXECUTE') as service_role_manage,
      (select c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='studioflow_tawk_private' and c.relname='property_mappings') as property_table_rls,
      (select c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='studioflow_tawk_private' and c.relname='widget_connections') as widget_table_rls,
      has_schema_privilege('anon', 'studioflow_tawk_private', 'USAGE') as anon_schema_usage,
      has_schema_privilege('authenticated', 'studioflow_tawk_private', 'USAGE') as authenticated_schema_usage,
      has_schema_privilege('service_role', 'studioflow_tawk_private', 'USAGE') as service_role_schema_usage,
      has_table_privilege('anon', 'studioflow_tawk_private.property_mappings', 'SELECT') as anon_property_select,
      has_table_privilege('anon', 'studioflow_tawk_private.property_mappings', 'INSERT') as anon_property_insert,
      has_table_privilege('authenticated', 'studioflow_tawk_private.property_mappings', 'SELECT') as authenticated_property_select,
      has_table_privilege('authenticated', 'studioflow_tawk_private.property_mappings', 'INSERT') as authenticated_property_insert,
      has_table_privilege('service_role', 'studioflow_tawk_private.property_mappings', 'SELECT') as service_role_property_select,
      has_table_privilege('service_role', 'studioflow_tawk_private.property_mappings', 'INSERT') as service_role_property_insert,
      has_table_privilege('anon', 'studioflow_tawk_private.widget_connections', 'SELECT') as anon_widget_select,
      has_table_privilege('anon', 'studioflow_tawk_private.widget_connections', 'INSERT') as anon_widget_insert,
      has_table_privilege('authenticated', 'studioflow_tawk_private.widget_connections', 'SELECT') as authenticated_widget_select,
      has_table_privilege('authenticated', 'studioflow_tawk_private.widget_connections', 'INSERT') as authenticated_widget_insert,
      has_table_privilege('service_role', 'studioflow_tawk_private.widget_connections', 'SELECT') as service_role_widget_select,
      has_table_privilege('service_role', 'studioflow_tawk_private.widget_connections', 'INSERT') as service_role_widget_insert,
      (select count(*)::int from pg_constraint where conrelid='studioflow_tawk_private.widget_connections'::regclass
        and conname='tawk_widget_connections_widget_format') as widget_id_constraint_count
  `);
  assert.equal(tawkSecurity.anon_public_lookup, true, 'published Tawk widget lookup is public');
  assert.equal(tawkSecurity.owner_public_lookup, true, 'signed-in published Tawk widget lookup is public');
  assert.equal(tawkSecurity.anon_owner_manage, false, 'anonymous clients cannot manage Tawk connections');
  assert.equal(tawkSecurity.owner_role_manage, false, 'authenticated clients cannot call owner management RPC');
  assert.equal(tawkSecurity.service_role_manage, true, 'service_role can call owner management RPC');
  assert.equal(tawkSecurity.property_table_rls, true, 'private property_mappings table has RLS enabled');
  assert.equal(tawkSecurity.widget_table_rls, true, 'private widget_connections table has RLS enabled');
  assert.equal(tawkSecurity.anon_schema_usage, false, 'anon has no private Tawk schema usage');
  assert.equal(tawkSecurity.authenticated_schema_usage, false, 'authenticated has no private Tawk schema usage');
  assert.equal(tawkSecurity.service_role_schema_usage, true, 'service_role can use the private Tawk schema');
  assert.equal(tawkSecurity.anon_property_select, false, 'anon cannot read private property mappings');
  assert.equal(tawkSecurity.anon_property_insert, false, 'anon cannot insert private property mappings');
  assert.equal(tawkSecurity.authenticated_property_select, false, 'authenticated cannot read private property mappings');
  assert.equal(tawkSecurity.authenticated_property_insert, false, 'authenticated cannot insert private property mappings');
  assert.equal(tawkSecurity.service_role_property_select, true, 'service_role can read private property mappings');
  assert.equal(tawkSecurity.service_role_property_insert, true, 'service_role can insert private property mappings');
  assert.equal(tawkSecurity.anon_widget_select, false, 'anon cannot read private widget rows');
  assert.equal(tawkSecurity.anon_widget_insert, false, 'anon cannot insert private widget rows');
  assert.equal(tawkSecurity.authenticated_widget_select, false, 'authenticated cannot read private widget rows');
  assert.equal(tawkSecurity.authenticated_widget_insert, false, 'authenticated cannot insert private widget rows');
  assert.equal(tawkSecurity.service_role_widget_select, true, 'service_role can read private widget rows');
  assert.equal(tawkSecurity.service_role_widget_insert, true, 'service_role can insert private widget rows');
  assert.equal(tawkSecurity.widget_id_constraint_count, 1, 'widget ID check constraint exists exactly once');

  // WhatsApp platform migration references the pre-StudioFlow legacy
  // `public.bookings` and `public.payment_orders` tables with foreign keys;
  // this offline chain carries no legacy baseline for either, so minimal
  // placeholders stand in. The tenancy FK targets studioflow_payment_orders.
  await db.exec('create table if not exists public.bookings(id uuid primary key);');
  await db.exec('create table if not exists public.payment_orders(id uuid primary key);');
  await applySqlText(readFileSync('supabase/migrations/20261115173757_nexora_salon_whatsapp_platform.sql','utf8'),'supabase/migrations/20261115173757_nexora_salon_whatsapp_platform.sql');
  await applySqlText(readFileSync('supabase/migrations/20261115174514_nexora_whatsapp_studioflow_tenancy.sql','utf8'),'supabase/migrations/20261115174514_nexora_whatsapp_studioflow_tenancy.sql');
  // Release-pending assurance hardening (MFA, AAL2 policies) and the backup
  // table lock-down. Both are applied in production timestamp order.
  await applySqlText(readFileSync('supabase/migrations/20261125100000_studioflow_auth_access_hardening.sql','utf8'),'supabase/migrations/20261125100000_studioflow_auth_access_hardening.sql');
  await applySqlText(readFileSync('supabase/migrations/20261126120000_accounts_backup_table_rls.sql','utf8'),'supabase/migrations/20261126120000_accounts_backup_table_rls.sql');
  // MFA recovery codes: the client calls the issue/count RPCs, so the catalog
  // must carry them. Applied last so it also replaces the pre-request assurance
  // helper in dependency order.
  await applySqlText(readFileSync('supabase/migrations/20261126143000_studioflow_mfa_recovery_codes.sql','utf8'),'supabase/migrations/20261126143000_studioflow_mfa_recovery_codes.sql');
  // MFA recovery audit log: applied twice so the offline replay itself proves
  // the release-pending hardening is a no-op-safe re-run.
  const mfaAuditFile='supabase/migrations/20261127130000_mfa_recovery_audit_log.sql';
  await applySqlText(readFileSync(mfaAuditFile,'utf8'),mfaAuditFile);
  await applySqlText(readFileSync(mfaAuditFile,'utf8'),mfaAuditFile);
  // Release-pending admin bootstrap revoke (2026-11-27): replayed in the chain
  // exactly as production would apply it, on top of the historical bootstrap it
  // disarms. The revoke is applied twice so the offline replay itself proves
  // the in-chain path is no-op safe on re-run.
  const bootstrapAllowlistFile='supabase/migrations/20260928013304_nexora_admin_bootstrap_allowlist_20260928.sql';
  await applySqlText(readFileSync(bootstrapAllowlistFile,'utf8'),bootstrapAllowlistFile);
  const adminRevokeFile='supabase/migrations/20261127120000_revoke_app_admin_bootstrap_allowlist.sql';
  await applySqlText(readFileSync(adminRevokeFile,'utf8'),adminRevokeFile);
  await applySqlText(readFileSync(adminRevokeFile,'utf8'),adminRevokeFile);
  // The backend-only bootstrap above has older variants of two tables. Align
  // their empty fixture shape with the already-applied production migrations,
  // then load the actual branch-catalogue helper rather than a permissive stub.
  // Replaying the whole historical migration here would overwrite later RPCs.
  await db.exec(`
    alter table public.studioflow_services add column if not exists branch_ids uuid[];
    alter table public.studioflow_android_requests add column if not exists fingerprint text not null;
    alter table public.studioflow_android_requests drop constraint studioflow_android_requests_pkey;
    alter table public.studioflow_android_requests add primary key(customer_id,request_id);
  `);
  const branchCatalogueSql=readFileSync('supabase/migrations/20261122063603_branch_service_catalogue_scope.sql','utf8');
  const branchCatalogueHelper=branchCatalogueSql.match(/create or replace function studioflow_private\.service_catalogue_available_at_branch\([\s\S]*?\$function\$;/i)?.[0];
  assert.ok(branchCatalogueHelper,'existing branch catalogue helper must be present');
  await db.exec(branchCatalogueHelper);
  await db.exec(`revoke all on function studioflow_private.service_catalogue_available_at_branch(uuid,jsonb,uuid) from public,anon,authenticated;
    grant execute on function studioflow_private.service_catalogue_available_at_branch(uuid,jsonb,uuid) to postgres,service_role;`);
  // Replay all three pending booking repairs after their existing branch,
  // booking and Iron Ink prerequisites. This backend-only chain has a minimal
  // legacy bookings placeholder, not the optional normalized schema. Replays
  // must leave the canonical guard intact without pretending the cross-ledger
  // trigger was installed; none of these SQL files is implied to be live.
  const bookingFiles=[
    'supabase/migrations/20261127143001_booking_slot_availability_repair.sql',
    'supabase/migrations/20261127143100_iron_ink_availability_ist.sql',
    'supabase/migrations/20261127143200_cross_ledger_booking_conflicts.sql',
  ];
  for (const file of bookingFiles) {
    const sql=readFileSync(file,'utf8');
    await applySqlText(sql,file);
    await applySqlText(sql,file+' (second application)');
  }
  const optional=(await db.query(`select
    exists(select 1 from pg_trigger where tgrelid='public.bookings'::regclass and tgname='zz_studioflow_normalized_cross_ledger_guard' and not tgisinternal) installed,
    position('normalized_owner_conflict' in pg_get_functiondef('studioflow_private.guard_booking_conflict()'::regprocedure))>0 patched`)).rows[0];
  assert.deepEqual(optional,{installed:false,patched:false},'backend-only replay must skip the optional guard');
  // A partially installed normalized schema is different from a missing one:
  // fail transactionally rather than hiding an unsupported deployment.
  await db.exec('alter table public.bookings add column salon_id uuid');
  try {
    await assert.rejects(applySqlText(readFileSync(bookingFiles[2],'utf8'),bookingFiles[2]+' (partial schema)'),/prerequisites missing or changed/i);
  } finally {
    await db.exec('alter table public.bookings drop column salon_id');
  }
  const webCheckoutBaselineFile='supabase/migrations/20261127143000_studioflow_web_checkout_receipts.sql';
  await applySqlText(readFileSync(webCheckoutBaselineFile,'utf8'),webCheckoutBaselineFile);
  const webAdvanceDepositFile='supabase/migrations/20261128120000_studioflow_web_checkout_advance_deposit.sql';
  await applySqlText(readFileSync(webAdvanceDepositFile,'utf8'),webAdvanceDepositFile);
  await applySqlText(readFileSync(webAdvanceDepositFile,'utf8'),webAdvanceDepositFile+' (second application)');
  // Booking confirmation receipt coverage follows the real web-checkout
  // schema and is replayed twice to prove its triggers, grants and RPC are safe
  // under the same offline catalog used by client-RPC/RLS verification.
  const bookingConfirmationSources=readdirSync('supabase/migrations').filter(name=>/^\d{14}_studioflow_booking_confirmation_coverage\.sql$/.test(name));
  assert.equal(bookingConfirmationSources.length,1,'Expected exactly one booking confirmation coverage migration');
  const bookingConfirmationFile='supabase/migrations/'+bookingConfirmationSources[0];
  await applySqlText(readFileSync(bookingConfirmationFile,'utf8'),bookingConfirmationFile);
  await applySqlText(readFileSync(bookingConfirmationFile,'utf8'),bookingConfirmationFile+' (second application)');
  // Payment worker wiring recorded as applied by production under two connector
  // versions (20261129055123 and 20261129120000). Both sources are restored to
  // the active directory and replayed here so the offline chain exercises what
  // production actually shipped — including the idempotent re-run, which must
  // leave exactly one row, one Vault secret and one cron job.
  const paymentWorkerFiles=[
    'supabase/migrations/20261129055123_studioflow_payment_worker_schedule.sql',
    'supabase/migrations/20261129120000_studioflow_payment_worker_schedule.sql',
  ];
  // Recorded production history revoked browser-role USAGE on studioflow_private;
  // the reviewed repair restores exactly that grant for the invoker-security
  // public wrappers the app calls. Replay it after the worker files, exactly as
  // the protected apply would, and prove it is safe to re-run.
  const privateUsageRepair='supabase/migrations/20261129120003_restore_studioflow_private_authenticated_usage.sql';
  await applySqlText(readFileSync(privateUsageRepair,'utf8'),privateUsageRepair);
  await applySqlText(readFileSync(privateUsageRepair,'utf8'),privateUsageRepair+' (second application)');
  for (const file of paymentWorkerFiles) {
    const sql=readFileSync(file,'utf8');
    await applySqlText(sql,file);
    await applySqlText(sql,file+' (second application)');
  }
  const paymentWorker=(await db.query(`select
    (select count(*)::int from studioflow_private.payment_worker) worker_rows,
    (select count(*)::int from vault.secrets where name='studioflow_payment_refund_worker') vault_secrets,
    public.studioflow_payments_verify_worker('invalid') verify_invalid,
    jsonb_typeof(public.studioflow_payment_health()) health_type`)).rows[0];
  assert.deepEqual(paymentWorker,{worker_rows:1,vault_secrets:1,verify_invalid:false,health_type:'object'},
    'payment worker replay is idempotent and keeps worker auth closed');
  // The worker dispatch reads the Vault secret the replay provisioned and only
  // posts with that token; deleting the secret again must make it a no-op so a
  // partially provisioned project can never call the Edge function unauthenticated.
  assert.notEqual((await db.query('select studioflow_private.dispatch_payment_worker() as id')).rows[0].id,null,
    'payment worker dispatch posts with the provisioned Vault token');
  await db.exec('delete from vault.secrets where name = $$studioflow_payment_refund_worker$$');
  assert.equal((await db.query('select studioflow_private.dispatch_payment_worker() as id')).rows[0].id,null,
    'payment worker dispatch never posts without the provisioned Vault token');
  const ownerSignupNamesFile='supabase/migrations/20261201120000_studioflow_owner_signup_name_uniqueness.sql';
  await applySqlText(readFileSync(ownerSignupNamesFile,'utf8'),ownerSignupNamesFile);
  const retentionFile='supabase/migrations/20261201121000_studioflow_customer_retention_automation.sql';
  await applySqlText(readFileSync(retentionFile,'utf8'),retentionFile);
  if (includeSubscriptions) {
    // Replay actual production refund and commercial prerequisites, not stub RPCs.
    await db.exec('alter table auth.users add column if not exists email_confirmed_at timestamptz, add column if not exists phone_confirmed_at timestamptz');
    await db.exec('drop function public.studioflow_claim_refunds(integer)');
    for (const name of [
      '20261116021507_nexora_whatsapp_refund_ledger.sql',
      '20261122045445_studioflow_refund_queue_rpc.sql',
      '20261128195000_studioflow_payment_attempts_refund_ledger.sql',
      '20261129120002_studioflow_commercial_foundation.sql',
      '20261203093000_studioflow_subscription_manual_backfill.sql',
      '20261203093100_studioflow_subscription_lifecycle_documents.sql',
      '20261204070000_studioflow_subscription_test_checkout_ledger.sql',
      '20261211100000_subscription_webhook_durable_ingress.sql',
    ]) {
      await db.exec(readFileSync('supabase/migrations/' + name, 'utf8'));
    }
  }
  // Payment-capture recovery: restore the customer-cancellation refund hook,
  // link-specific capture state, and capture-time-aware settlement. These are
  // forward-only and intentionally replay after the legacy payment baseline.
  // The cancellation hook calls the staff completion helpers, so replay the
  // production staff-salon context migration it depends on first.
  const staffCompletionFile='supabase/migrations/20261122052119_staff_salon_context_and_booking_completion.sql';
  await applySqlText(readFileSync(staffCompletionFile,'utf8'),staffCompletionFile);
  await applySqlText(readFileSync(staffCompletionFile,'utf8'),staffCompletionFile+' (second application)');
  // The offline backend replay includes its historical JSONB refund-worker
  // shim (backend/studioflow-pos-refunds.sql). Production's migration chain
  // uses the tabular claim contract instead, so drop the shim before replaying
  // the released refund RPCs — the same alignment verify-commercial-foundation
  // performs for its own chain.
  await db.exec('drop function if exists public.studioflow_claim_refunds(integer)');
  const paymentCaptureRecoveryFiles=[
    'supabase/migrations/20261203090000_studioflow_cancellation_refund_queue.sql',
    'supabase/migrations/20261203091000_studioflow_payment_link_capture_recovery.sql',
    'supabase/migrations/20261203092000_studioflow_capture_time_settlement.sql',
    // Refund lifecycle columns, queue and reliability ledger (all applied in
    // production) plus the Category 2 financial-sync replacement, so the
    // offline catalog serves the same amount-aware refund RPCs production runs.
    'supabase/migrations/20261116021507_nexora_whatsapp_refund_ledger.sql',
    'supabase/migrations/20261122045445_studioflow_refund_queue_rpc.sql',
    'supabase/migrations/20261128195000_studioflow_payment_attempts_refund_ledger.sql',
    'supabase/migrations/20261203120100_studioflow_refund_booking_financial_sync.sql',
    // Category 2 pass 3: refund guards on collect_balance/complete_visit, the
    // claim_refunds retry cap + worker-failure RPC, and legacy complete_refund
    // delegation. Re-creates RPCs from the files above, so it replays last.
    'supabase/migrations/20261203130000_studioflow_refund_completion_guards.sql',
    // Category 2 pass 4: reverse consumed reward vouchers and earned referral
    // bonuses on cancellation/refund. Adds triggers on bookings/payment_orders,
    // so it replays after the refund chain and the reward/referral tables.
    'supabase/migrations/20261203140000_studioflow_refund_coupon_reward_reversal.sql',
    // Category 3: compare-and-swap stock adjustment for branch inventory. The
    // multibranch schema above already created studioflow_branch_inventory, so
    // this invoker-security RPC replays against the real table and is exercised
    // by verify-inventory-concurrency.mjs.
    'supabase/migrations/20261203150000_studioflow_inventory_quantity_cas.sql',
    // Category 3 follow-up: SKU is optional in the editor, so uniqueness must
    // only cover supplied SKUs. Replays after the multibranch schema created the
    // original table-level UNIQUE(site_id,branch_id,sku).
    'supabase/migrations/20261203160000_studioflow_inventory_optional_sku_uniqueness.sql',
  ];
  for (const file of paymentCaptureRecoveryFiles) {
    const sql=readFileSync(file,'utf8');
    await applySqlText(sql,file);
    await applySqlText(sql,file+' (second application)');
  }
  const paymentCaptureRecovery=(await db.query(`select
    to_regprocedure('studioflow_private.queue_captured_refund(uuid)') is not null queue_helper,
    to_regprocedure('studioflow_private.settle_payment_link_capture(uuid,text,text,bigint,timestamptz)') is not null link_capture,
    to_regprocedure('public.studioflow_settle_payment_capture(text,text,bigint,timestamptz)') is not null capture_rpc,
    has_function_privilege('authenticated','public.studioflow_settle_payment_capture(text,text,bigint,timestamptz)','execute') authenticated_capture,
    has_function_privilege('service_role','public.studioflow_settle_payment_capture(text,text,bigint,timestamptz)','execute') service_capture`)).rows[0];
  assert.deepEqual(paymentCaptureRecovery,{queue_helper:true,link_capture:true,capture_rpc:true,authenticated_capture:false,service_capture:true},
    'capture-time recovery migrations are idempotent and stay service-only');
  // Nexora salon/staff/payroll tables exist in the hosted project but are
  // outside the reduced backend migration chain used by this offline harness.
  // Recreate their observed shape as test-only fixtures, then replay the new
  // payroll migration after all current refund and inventory migrations.
  await db.exec(readFileSync('scripts/fixtures/nexora-staff-payroll-schema.sql','utf8'));
  const staffPayrollFile='supabase/migrations/20261203184000_staff_commission_payroll.sql';
  const staffPayrollSql=readFileSync(staffPayrollFile,'utf8');
  await applySqlText(staffPayrollSql,staffPayrollFile);
  await applySqlText(staffPayrollSql,staffPayrollFile+' (second application)');

  // Replay the complete released branch-scoped service, CRM and booking-wrapper
  // migration sequence in timestamp order, including the later Android
  // idempotency fixes that make the request insert independent of physical
  // column order. The reduced backend fixture above only creates the initial
  // catalogue helper; omitting these migrations diverges from production.
  // The old backend fixture can leave a wrapper with DEFAULT arguments;
  // the released branch-catalogue migration intentionally publishes the
  // no-default signature. Drop only these stale offline fixture functions so
  // CREATE OR REPLACE is replayed against the current migration baseline.
  await db.exec('drop function if exists public.studioflow_owner_set_service_branches(text,uuid[])');
  await db.exec('drop function if exists studioflow_android_private.set_service_branches(text,uuid[])');
  await db.exec('drop function if exists public.studioflow_android_book(text,jsonb,date,text,text,text,text,text,uuid)');
  const assignedBranchFiles=[
    'supabase/migrations/20261122063603_branch_service_catalogue_scope.sql',
    'supabase/migrations/20261122063610_branch_scoped_manual_crm_contacts.sql',
    'supabase/migrations/20261122063834_branch_assignment_read_models.sql',
    'supabase/migrations/20261122064427_branch_crm_contact_update_duplicate_fix.sql',
    'supabase/migrations/20261122064912_branch_service_android_wrapper_grants.sql',
    'supabase/migrations/20261122065342_branch_scope_private_booking_guards.sql',
    'supabase/migrations/20261122065816_branch_manual_crm_email_read_projection.sql',
    'supabase/migrations/20261122070326_branch_mapping_redundant_index_cleanup.sql',
    'supabase/migrations/20261122070445_public_branch_list_published_guard.sql',
    'supabase/migrations/20261122072714_android_request_insert_explicit_columns.sql',
    'supabase/migrations/20261122072823_correct_android_request_fingerprint_builder.sql',
  ];
  for (const file of assignedBranchFiles) {
    await applySqlText(readFileSync(file,'utf8'),file);
  }

  const autoConfirmationFile='supabase/migrations/20261208040000_studioflow_auto_booking_confirmation_email.sql';
  await applySqlText(readFileSync(autoConfirmationFile,'utf8'),autoConfirmationFile);
  await applySqlText(readFileSync(autoConfirmationFile,'utf8'),autoConfirmationFile+' (second application)');
  const customerPassFile='supabase/migrations/20261208160100_studioflow_customer_booking_pass.sql';
  await applySqlText(readFileSync(customerPassFile,'utf8'),customerPassFile);
  await applySqlText(readFileSync(customerPassFile,'utf8'),customerPassFile+' (second application)');
  assert.equal((await db.query("select has_function_privilege('anon','public.studioflow_customer_booking_pass(uuid)','execute') allowed")).rows[0].allowed,false);
  const referenceFile='supabase/migrations/20261209000100_studioflow_booking_reference_reconciliation.sql';
  await applySqlText(readFileSync(referenceFile,'utf8'),referenceFile);
  await applySqlText(readFileSync(referenceFile,'utf8'),referenceFile+' (second application)');
  assert.equal((await db.query("select has_function_privilege('anon','public.studioflow_customer_booking_pass(uuid)','execute') allowed")).rows[0].allowed,false);
  const strictOwnershipFile='supabase/migrations/20261210110000_studioflow_customer_pass_strict_ownership.sql';
  await applySqlText(readFileSync(strictOwnershipFile,'utf8'),strictOwnershipFile);
  await applySqlText(readFileSync(strictOwnershipFile,'utf8'),strictOwnershipFile+' (second application)');
  const slotLifecycleFile='supabase/migrations/20261210120000_studioflow_booking_slot_lifecycle.sql';
  await applySqlText(readFileSync(slotLifecycleFile,'utf8'),slotLifecycleFile);
  await applySqlText(readFileSync(slotLifecycleFile,'utf8'),slotLifecycleFile+' (second application)');
  // The push bridge is deployed separately in production. Recreate its small
  // catalog surface here so the lifecycle migration's revision gates are tested.
  await db.exec(`
    create schema if not exists nexora_push_private;
    create table if not exists nexora_push_private.outbox(
      id uuid primary key default gen_random_uuid(),event_key text not null unique,
      kind text not null,source_id uuid,recipient_id uuid,status_label text);
    create or replace function nexora_push_private.owner_alerts_enabled(uuid,text)
      returns boolean language sql stable as $$select true$$;
    create or replace function nexora_push_private.legacy_booking_state(jsonb)
      returns text language sql stable as $$select 'confirmed'$$;
  `);
  const lifecyclePushFile='supabase/migrations/20261210120100_studioflow_booking_lifecycle_push.sql';
  await applySqlText(readFileSync(lifecyclePushFile,'utf8'),lifecyclePushFile);
  await applySqlText(readFileSync(lifecyclePushFile,'utf8'),lifecyclePushFile+' (second application)');
  const slotPassOwnershipFile='supabase/migrations/20261210120500_studioflow_slot_pass_ownership_history.sql';
  await applySqlText(readFileSync(slotPassOwnershipFile,'utf8'),slotPassOwnershipFile);
  assert.equal((await db.query("select has_function_privilege('anon','public.studioflow_owner_verify_slot_pass(uuid,text,uuid,integer)','execute') allowed")).rows[0].allowed,false);
  // Phase 05 rollout completion: the email-retry cron schedule must be
  // declarative and idempotent, and its dispatch must stay a no-op until the
  // owner provisions the Vault secret (same pattern as the payment worker).
  const emailRetryScheduleFile='supabase/migrations/20261208170000_studioflow_email_retry_schedule.sql';
  await applySqlText(readFileSync(emailRetryScheduleFile,'utf8'),emailRetryScheduleFile);
  await applySqlText(readFileSync(emailRetryScheduleFile,'utf8'),emailRetryScheduleFile+' (second application)');
  assert.equal((await db.query('select studioflow_private.dispatch_email_retry() as id')).rows[0].id,null,
    'email retry dispatch never posts without the provisioned Vault token');
  await db.exec("insert into vault.secrets(secret,name,description) values('offline-fixture-token','studioflow_email_retry_worker','offline harness fixture')");
  assert.notEqual((await db.query('select studioflow_private.dispatch_email_retry() as id')).rows[0].id,null,
    'email retry dispatch posts with the provisioned Vault token');
  await db.exec('delete from vault.secrets where name = $$studioflow_email_retry_worker$$');
  assert.equal((await db.query('select studioflow_private.dispatch_email_retry() as id')).rows[0].id,null,
    'email retry dispatch is a no-op again once the Vault token is removed');
  assert.equal((await db.query("select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='studioflow_private' and p.proname='enqueue_non_web_booking_receipts'")).rows[0].n,1,
    'hardened non-web enqueue function is installed by the rollout migration');
  assert.equal((await db.query("select count(*)::int as n from pg_trigger where tgname='studioflow_enqueue_booking_confirmation_receipt' and not tgisinternal")).rows[0].n,0,
    'superseded 20261208040000 enqueue trigger is dropped by the rollout migration');
  assert.equal((await db.query("select count(*)::int as n from pg_trigger where tgname='studioflow_enqueue_non_web_booking_receipts' and not tgisinternal")).rows[0].n,1,
    'coverage enqueue trigger remains the single authoritative enqueue path');
  const reminderFile='supabase/migrations/20261210120200_studioflow_booking_reminder_schedule.sql';
  await applySqlText(readFileSync(reminderFile,'utf8'),reminderFile);
  await applySqlText(readFileSync(reminderFile,'utf8'),reminderFile+' (second application)');
  // The optional transactional WhatsApp reminder is part of the canonical
  // offline replay, after the underlying booking and WhatsApp tenant schemas.
  // Reapplying it proves the additive consent, queue, cron and RPC changes are
  // idempotent without creating any Vault secret or sending a message.
  const whatsappBookingReminderFile='supabase/migrations/20261217140000_studioflow_whatsapp_booking_reminders.sql';
  const whatsappBookingReminderSql=readFileSync(whatsappBookingReminderFile,'utf8');
  await applySqlText(whatsappBookingReminderSql,whatsappBookingReminderFile);
  await applySqlText(whatsappBookingReminderSql,whatsappBookingReminderFile+' (second application)');
  const whatsappReminderAcl=(await db.query(`select
    to_regprocedure('public.studioflow_save_booking_whatsapp_reminder_preference(uuid,boolean)') is not null preference_rpc,
    has_function_privilege('anon','public.studioflow_save_booking_whatsapp_reminder_preference(uuid,boolean)','execute') anon_preference,
    has_function_privilege('authenticated','public.studioflow_save_booking_whatsapp_reminder_preference(uuid,boolean)','execute') customer_preference,
    has_function_privilege('service_role','public.studioflow_claim_booking_whatsapp_reminders(integer)','execute') service_claim,
    has_table_privilege('authenticated','public.studioflow_booking_whatsapp_reminders','select') browser_queue_read,
    exists(select 1 from vault.secrets where name='studioflow_booking_whatsapp_reminder_worker') worker_secret`)).rows[0];
  assert.deepEqual(whatsappReminderAcl,{preference_rpc:true,anon_preference:false,customer_preference:true,service_claim:true,browser_queue_read:false,worker_secret:false},
    'WhatsApp booking reminder SQL replays idempotently, with customer consent and service-only queue access; no secret is provisioned');
  return {db, applied, applySqlText, applyFile, clientRpc, src};
}
