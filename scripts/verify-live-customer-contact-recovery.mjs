import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
const db=new PGlite();
const source=process.env.PROFILE_RECOVERY_SQL || 'supabase/migrations/20261218135528_customer_profile_guarded_read_and_split_contact_save.sql';
const sql=fs.readFileSync(source,'utf8');
const baseline=fs.readFileSync('supabase/migrations/20261214090000_unified_customer_auth_identity.sql','utf8');
const extract=(name)=>{
 const start=baseline.indexOf('create or replace function studioflow_android_private.'+name+'()');
 const end=baseline.indexOf('$function$;',baseline.indexOf('as $function$',start))+11;
 assert(start>=0 && end>start,name);return baseline.slice(start,end);
};
const a='b2000000-0000-4000-8000-000000000001',b='b2000000-0000-4000-8000-000000000002',c='b2000000-0000-4000-8000-000000000003';
try {
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth;create schema studioflow_android_private;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth,studioflow_android_private to authenticated;
 create table auth.users(id uuid primary key,email text,phone text,phone_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
 create table public.profiles(id uuid primary key references auth.users(id),email text,full_name text,phone text,phone_number text,whatsapp text,whatsapp_number text,date_of_birth date,customer_avatar_path text,role text,updated_at timestamptz);
 create table public.studioflow_android_profiles(customer_id uuid primary key references auth.users(id),full_name text not null default '',phone text not null default '',whatsapp_number text,date_of_birth date,photo_path text,referral_code text not null default 'TEST',referred_by uuid,verified_phone_e164 text,phone_identity_status text not null default 'unverified',phone_identity_conflict_count integer not null default 0,updated_at timestamptz default now());
 alter table public.studioflow_android_profiles enable row level security;
 create policy own_profile on public.studioflow_android_profiles for select to authenticated using(customer_id=auth.uid());
 grant select on public.studioflow_android_profiles to authenticated;
 insert into auth.users(id,email) values ('${a}','a@example.test'),('${b}','b@example.test'),('${c}','c@example.test');
 insert into public.profiles(id,full_name,phone,phone_number,whatsapp,whatsapp_number) values
 ('${a}','A','9876543210','9876543210','+919876543210','+919876543210'),
 ('${b}','B','9876543210','9876543210','+919876543210','+919876543210'),
 ('${c}','C','9876543210','9876543210','+919876543210','+919876543210');
 insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number,date_of_birth) values ('${a}','A','9876543210','+919876543210','1990-01-01'),('${b}','B','9876543210','+919876543210','1990-02-01');
 `);
 await db.exec(sql);await db.exec(sql);
 if(!process.env.PROFILE_RECOVERY_SQL) await db.exec(fs.readFileSync('supabase/migrations/20261218135546_reassert_customer_profile_guarded_read_and_split_contact_save.sql','utf8'));
 await db.exec(extract('guard_customer_contact_identity')+'\n'+extract('guard_shared_profile_contact_identity'));
 await db.exec(`
 create trigger guard_customer_insert before insert on public.studioflow_android_profiles for each row execute function studioflow_android_private.guard_customer_contact_identity();
 create trigger guard_customer_update before update of phone,whatsapp_number on public.studioflow_android_profiles for each row execute function studioflow_android_private.guard_customer_contact_identity();
 create trigger guard_shared_insert before insert on public.profiles for each row execute function studioflow_android_private.guard_shared_profile_contact_identity();
 create trigger guard_shared_update before update of phone,phone_number,whatsapp,whatsapp_number on public.profiles for each row execute function studioflow_android_private.guard_shared_profile_contact_identity();
 create trigger sync_customer after insert or update on public.studioflow_android_profiles for each row execute function studioflow_android_private.sync_customer_profile_to_shared();
 create trigger sync_shared after update of full_name,phone,phone_number,whatsapp,whatsapp_number,date_of_birth,customer_avatar_path on public.profiles for each row when (old.full_name is distinct from new.full_name or old.phone is distinct from new.phone or old.phone_number is distinct from new.phone_number or old.whatsapp is distinct from new.whatsapp or old.whatsapp_number is distinct from new.whatsapp_number or old.date_of_birth is distinct from new.date_of_birth or old.customer_avatar_path is distinct from new.customer_avatar_path) execute function studioflow_android_private.sync_shared_profile_to_customer();
 create function public.studioflow_android_profile() returns jsonb language sql security invoker set search_path='' as $$select studioflow_android_private.profile()$$;
 revoke all on function studioflow_android_private.profile() from public,anon;
 grant execute on function studioflow_android_private.profile() to authenticated;
 revoke all on function public.studioflow_android_profile() from public,anon;
 grant execute on function public.studioflow_android_profile() to authenticated;
 `);
 const setUser=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
 const get=async()=> (await db.query('select public.studioflow_android_profile() as profile')).rows[0].profile;
 await setUser(a);let p=await get();assert.equal(p.customer_id,a);assert.equal(p.phone_identity_status,'ambiguous');assert.equal(p.phone_identity_conflict_count,1);
 await db.query("select public.studioflow_customer_update_non_contact_details('Customer A updated','1992-02-03')");
 p=await get();assert.equal(p.full_name,'Customer A updated');assert.equal(p.date_of_birth,'1992-02-03');assert.equal(p.phone,'9876543210');
 await db.query("select public.studioflow_customer_update_contact_details('00919876543210','+919876543210')"); // formatting only
 assert.equal((await get()).phone,'9876543210');
 await db.query("select public.studioflow_customer_update_contact_details('9876543212','+919876543212')");p=await get();assert.equal(p.phone_identity_conflict_count,0);assert.equal(p.phone_identity_status,'unverified');assert.equal(p.verified_phone_e164,null);
 await assert.rejects(db.query("select public.studioflow_customer_update_contact_details('9876543210','+919876543210')"),/already associated/);
 assert.equal((await get()).phone,'9876543212');
 assert.equal((await db.query('select count(*)::int as n from public.studioflow_android_profiles')).rows[0].n,1);
 await setUser(b);assert.equal((await get()).phone,'9876543210');
 await setUser(c);p=await get();assert.equal(p.customer_id,c);assert.equal(p.phone,''); // legacy-conflict shell
 await db.exec('reset role');
 assert.equal((await db.query("select phone from public.profiles where id=$1",[c])).rows[0].phone,'9876543210'); // shell must not erase shared data
 assert.equal((await db.query("select has_function_privilege('anon','public.studioflow_customer_update_contact_details(text,text)','EXECUTE') as allowed")).rows[0].allowed,false);
 assert.equal((await db.query("select has_function_privilege('authenticated','studioflow_android_private.customer_contact_overlap(uuid,text,text)','EXECUTE') as allowed")).rows[0].allowed,false);
 console.log('PASS: real guarded hydration, false warning prevention, name/DOB edit, formatting no-op, unique contact replacement, duplicate rejection, own-profile RLS, legacy shell with shared data preserved, and RPC ACLs.');
} finally {await db.close();}
