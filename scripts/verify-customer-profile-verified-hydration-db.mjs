// Isolated regression for the forward-only customer profile hydration migration.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const db = new PGlite();
const setupSql = [
  'create role anon;',
  'create role authenticated;',
  'create role service_role;',
  'create schema auth;',
  'create schema studioflow_android_private;',
  "create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';",
  'grant usage on schema auth to anon, authenticated, service_role;',
  'grant execute on function auth.uid() to anon, authenticated, service_role;',
  'grant usage on schema studioflow_android_private to authenticated, service_role;',
  "create table auth.users (id uuid primary key, email text, phone text, phone_confirmed_at timestamptz, raw_user_meta_data jsonb not null default '{}'::jsonb);",
  'create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, email text, full_name text, phone text, phone_number text, whatsapp text, whatsapp_number text, mobile text, verified_phone_e164 text, customer_photo_path text, customer_avatar_path text, date_of_birth date, role text, updated_at timestamptz not null default now());',
  "create table public.studioflow_android_profiles (customer_id uuid primary key references auth.users(id) on delete cascade, full_name text not null default '', phone text not null default '', whatsapp_number text, verified_phone_e164 text, phone_identity_status text not null default 'unverified', phone_identity_conflict_count integer not null default 0, date_of_birth date, photo_path text, referral_code text not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)), updated_at timestamptz not null default now());",
  'alter table public.studioflow_android_profiles enable row level security;',
  'create policy mobile_profiles_own on public.studioflow_android_profiles for select to authenticated using (customer_id = auth.uid());',
  'grant select on table public.studioflow_android_profiles to authenticated;',
  'create table studioflow_android_private.customer_phone_contact_claims (customer_id uuid not null references auth.users(id) on delete cascade, phone_e164 text not null, source text not null, created_at timestamptz not null default now(), primary key(customer_id, phone_e164, source));',
  'alter table studioflow_android_private.customer_phone_contact_claims enable row level security;',
  'revoke all on table studioflow_android_private.customer_phone_contact_claims from public, anon, authenticated;',
  'create table studioflow_android_private.contact_refresh_log (customer_id uuid primary key, refresh_count integer not null default 0);',
  "create function studioflow_android_private.normalize_phone_e164(p_phone text) returns text language sql immutable set search_path='' as $$ with normalized as (select btrim(coalesce(p_phone,'')) as raw, regexp_replace(coalesce(p_phone,''),'[^0-9]','','g') as digits) select case when left(raw,1)='+' and digits ~ '^91[6-9][0-9]{9}$' then '+'||digits when left(raw,1)='+' and left(digits,2)<>'91' and digits ~ '^[1-9][0-9]{7,14}$' then '+'||digits when length(digits)=10 and substring(digits,1,1) between '6' and '9' then '+91'||digits when length(digits)=11 and left(digits,1)='0' and substring(digits,2,1) between '6' and '9' then '+91'||substring(digits,2) when length(digits)=12 and left(digits,2)='91' and substring(digits,3,1) between '6' and '9' then '+'||digits when length(digits)=14 and left(digits,4)='0091' and substring(digits,5,1) between '6' and '9' then '+91'||substring(digits,5) else null end from normalized $$;",
  "create function studioflow_android_private.normalize_indian_phone(p_phone text) returns text language sql immutable set search_path='' as $$ select studioflow_android_private.normalize_phone_e164(p_phone) $$;",
  "create function studioflow_android_private.refresh_customer_phone_claims(p_customer_id uuid) returns void language plpgsql security definer set search_path='' as $$ begin insert into studioflow_android_private.contact_refresh_log(customer_id,refresh_count) values(p_customer_id,1) on conflict(customer_id) do update set refresh_count=studioflow_android_private.contact_refresh_log.refresh_count+1; delete from studioflow_android_private.customer_phone_contact_claims where customer_id=p_customer_id; insert into studioflow_android_private.customer_phone_contact_claims(customer_id,phone_e164,source) select p_customer_id,n.phone_e164,n.source from public.studioflow_android_profiles p cross join lateral (values (studioflow_android_private.normalize_phone_e164(p.phone),'phone'::text),(studioflow_android_private.normalize_phone_e164(p.whatsapp_number),'whatsapp'::text),(studioflow_android_private.normalize_phone_e164(p.verified_phone_e164),'verified_auth'::text)) n(phone_e164,source) where p.customer_id=p_customer_id and n.phone_e164 is not null on conflict do nothing; update public.studioflow_android_profiles p set phone_identity_conflict_count=coalesce((select max(x.account_count-1) from (select count(distinct c.customer_id)::integer account_count from studioflow_android_private.customer_phone_contact_claims c where c.phone_e164 in (select own.phone_e164 from studioflow_android_private.customer_phone_contact_claims own where own.customer_id=p.customer_id) group by c.phone_e164) x),0), phone_identity_status=case when p.verified_phone_e164 is not null then 'verified' when exists(select 1 from studioflow_android_private.customer_phone_contact_claims a join studioflow_android_private.customer_phone_contact_claims b on b.phone_e164=a.phone_e164 and b.customer_id<>a.customer_id where a.customer_id=p.customer_id) then 'ambiguous' else 'unverified' end; end $$;",
  "create function studioflow_android_private.sync_customer_identity(p_customer_id uuid) returns void language plpgsql security definer set search_path='' as $$ begin perform studioflow_android_private.refresh_customer_phone_claims(p_customer_id); end $$;",
  "create function studioflow_android_private.sync_customer_profile_trigger() returns trigger language plpgsql security definer set search_path='' as $$ begin perform studioflow_android_private.sync_customer_identity(new.customer_id); return new; end $$;",
  "create function studioflow_android_private.test_customer_contact_guard() returns trigger language plpgsql security definer set search_path='' as $$ begin if new.phone is distinct from old.phone and exists(select 1 from public.studioflow_android_profiles other where other.customer_id<>new.customer_id and (studioflow_android_private.normalize_phone_e164(other.phone)=studioflow_android_private.normalize_phone_e164(new.phone) or studioflow_android_private.normalize_phone_e164(other.whatsapp_number)=studioflow_android_private.normalize_phone_e164(new.phone))) then raise exception 'This phone or WhatsApp number is already associated with another Nexora account' using errcode='23505'; end if; if new.whatsapp_number is distinct from old.whatsapp_number and exists(select 1 from public.studioflow_android_profiles other where other.customer_id<>new.customer_id and (studioflow_android_private.normalize_phone_e164(other.phone)=studioflow_android_private.normalize_phone_e164(new.whatsapp_number) or studioflow_android_private.normalize_phone_e164(other.whatsapp_number)=studioflow_android_private.normalize_phone_e164(new.whatsapp_number))) then raise exception 'This phone or WhatsApp number is already associated with another Nexora account' using errcode='23505'; end if; return new; end $$;",
  'create trigger test_customer_contact_guard before update of phone, whatsapp_number on public.studioflow_android_profiles for each row execute function studioflow_android_private.test_customer_contact_guard();',
  'create trigger studioflow_customer_profile_identity_insert after insert on public.studioflow_android_profiles for each row execute function studioflow_android_private.sync_customer_profile_trigger();',
  'create trigger studioflow_customer_profile_identity_update after update of full_name, phone, whatsapp_number, photo_path, date_of_birth on public.studioflow_android_profiles for each row execute function studioflow_android_private.sync_customer_profile_trigger();',
].join('\n');
await db.exec(setupSql);
await db.exec(readFileSync('supabase/migrations/20261218135546_reassert_customer_profile_guarded_read_and_split_contact_save.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20261222100000_customer_profile_verified_hydration.sql','utf8'));
const a='b1000000-0000-4000-8000-000000000001', b='b1000000-0000-4000-8000-000000000002', c='b1000000-0000-4000-8000-000000000003', d='b1000000-0000-4000-8000-000000000004', e='b1000000-0000-4000-8000-000000000005';
await db.query(`insert into auth.users(id,email,phone,phone_confirmed_at,raw_user_meta_data) values
 ($1,'a@example.test','+919876543211',now(),'{"full_name":"Alice","whatsapp_number":"9876543210"}'),
 ($2,'b@example.test',null,null,'{}'),
 ($3,'c@example.test',null,null,'{"full_name":"Charlie","phone":"9876543212"}'),
 ($4,'d@example.test',null,null,'{"full_name":"Dana","phone":"9876543210"}'),
 ($5,'e@example.test','+919876543213',now(),'{"full_name":"Erin","whatsapp_number":"9876543210"}')`,[a,b,c,d,e]);
await db.query(`insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number,date_of_birth) values
 ($1,'','','9876543210','1990-01-01'),($2,'B','9876543210',null,null),($3,'','',null,'1992-01-01'),($4,'','',null,'1993-01-01')`,[a,b,c,d]);
// Simulate the existing BEFORE INSERT guard after seeding historical duplicates.
await db.exec(`create function studioflow_android_private.test_insert_guard() returns trigger language plpgsql as $$
begin
  if exists(select 1 from public.studioflow_android_profiles p where p.customer_id<>new.customer_id
    and studioflow_android_private.normalize_phone_e164(p.phone) is not null
    and studioflow_android_private.normalize_phone_e164(p.phone) in
      (studioflow_android_private.normalize_phone_e164(new.phone),studioflow_android_private.normalize_phone_e164(new.whatsapp_number))) then
    raise exception 'This phone or WhatsApp number is already associated with another Nexora account' using errcode='23505';
  end if;
  return new;
end $$;
create trigger test_insert_guard before insert on public.studioflow_android_profiles for each row execute function studioflow_android_private.test_insert_guard();`);
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[a]);
let profile=(await db.query('select studioflow_android_private.profile() as profile')).rows[0].profile;
assert.equal(profile.full_name,'Alice');
assert.equal(profile.phone_identity_status,'verified');
assert.equal(profile.verified_phone_e164,'+919876543211');
assert.ok(profile.phone_identity_conflict_count>0);
assert.equal(profile.whatsapp_number,'9876543210');
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[c]);
profile=(await db.query('select studioflow_android_private.profile() as profile')).rows[0].profile;
assert.equal(profile.full_name,'Charlie');
assert.equal(profile.phone,'+919876543212');
assert.equal(profile.date_of_birth,'1992-01-01');
await db.query("update public.studioflow_android_profiles set full_name='Saved Name' where customer_id=$1",[c]);
profile=(await db.query('select studioflow_android_private.profile() as profile')).rows[0].profile;
assert.equal(profile.full_name,'Saved Name');
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[d]);
profile=(await db.query('select studioflow_android_private.profile() as profile')).rows[0].profile;
assert.equal(profile.full_name,'Dana', 'a conflicting phone cannot block a safe name backfill');
assert.equal(profile.phone,'', 'a colliding phone is not copied to another account');
assert.equal(profile.date_of_birth,'1993-01-01');
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[e]);
profile=(await db.query('select studioflow_android_private.profile() as profile')).rows[0].profile;
assert.equal(profile.full_name,'Erin');
assert.equal(profile.verified_phone_e164,'+919876543213');
assert.equal(profile.phone_identity_status,'verified', 'collision fallback never downgrades a confirmed Auth phone');
assert.equal(profile.whatsapp_number,'', 'fallback never copies the colliding contact');
await db.query("select set_config('request.jwt.claim.sub','',false)");
await assert.rejects(db.query('select studioflow_android_private.profile()'), {code:'42501'});
await db.close();
console.log('PASS: confirmed Auth status, independent conflict count, missing-field hydration, saved-field preservation, and anonymous denial.');
