import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {createRegistrationChallengeService} from '../supabase/functions/_shared/openwaRegistrationChallenge.ts';
import {createRegistrationChallengeStore} from '../supabase/functions/_shared/openwaRegistrationStore.ts';
const db=await PGlite.create({extensions:{pgcrypto}});
const uid=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const SECRET='a'.repeat(64);
await db.exec(`create role anon;create role authenticated;create role service_role;create role supabase_auth_admin;
create schema extensions;create extension pgcrypto with schema extensions;
create schema auth;create schema vault;
create table vault.decrypted_secrets(name text primary key,decrypted_secret text);
insert into vault.decrypted_secrets values ('nexora_registration_hmac_key','${SECRET}');
create table auth.users(id uuid primary key,email text unique,phone text unique,created_at timestamptz default now(),raw_user_meta_data jsonb default '{}',is_anonymous boolean default false);
create table auth.identities(user_id uuid,provider text);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.studioflow_android_profiles(customer_id uuid primary key references auth.users(id),full_name text,phone text,whatsapp_number text unique,date_of_birth date);
create schema studioflow_android_private;
create function studioflow_android_private.customer_contact_overlap(actor uuid,phone text,whatsapp text)
returns integer language sql as $$select count(*)::integer from public.studioflow_android_profiles p where p.customer_id<>actor and p.whatsapp_number in (phone,whatsapp)$$;
grant usage on schema auth to anon,authenticated,supabase_auth_admin;
grant insert,select on auth.users to supabase_auth_admin;
grant insert,select on public.studioflow_android_profiles to authenticated;
create function public.fixture_legacy_auth_profile() returns trigger language plpgsql security definer as $$
begin
  if new.raw_user_meta_data ? 'whatsapp_number' then
    insert into public.studioflow_android_profiles(customer_id,whatsapp_number) values(new.id,new.raw_user_meta_data->>'whatsapp_number');
  end if;
  return new;
end $$;
create trigger fixture_legacy_auth_profile after insert on auth.users for each row execute function public.fixture_legacy_auth_profile();
insert into auth.users(id,email,created_at) values ('${uid(1)}','legacy@example.test',now()-interval '10 days');
insert into auth.users(id,email,created_at) values ('${uid(2)}','new-google@example.test',now());
insert into auth.identities values ('${uid(2)}','google');
insert into auth.users(id,email,created_at) values ('${uid(3)}','another-google@example.test',now());
insert into auth.identities values ('${uid(3)}','google');`);
for(const migration of ['20261230154800_nexora_registration_challenge_store.sql','20261230163855_nexora_registration_atomic_activation.sql'])
  await db.exec(readFileSync('supabase/migrations/'+migration,'utf8'));
await db.exec("set role supabase_auth_admin");
await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)',[uid(4),'disabled@example.test',JSON.stringify({role:'customer',source:'studioflow',whatsapp_number:'+919000000004'})]);
await db.exec('reset role');
assert.equal((await db.query('select count(*)::int as n from nexora_registration_private.activations')).rows[0].n,0);
await db.exec("update nexora_registration_private.rollout set enabled=true,new_customer_since=now()-interval '1 day'");
console.log('PASS inert migration leaves existing/disabled registration unchanged');
async function rpc(name,args){
  const keys=Object.keys(args);
  return {data:(await db.query('select public.'+name+'('+keys.map((key,i)=>key+' => $'+(i+1)).join(',')+') as result',Object.values(args))).rows[0].result,error:null};
}
const gateway={async send(){return{expiresIn:300};},async verify(){}};
const service=await createRegistrationChallengeService(SECRET,createRegistrationChallengeStore(rpc),gateway);
async function proof(phone,subject){
  await db.exec('set role service_role');
  const {challengeId}=await service.send(phone,subject);
  const output=await service.verify(phone,subject,challengeId,'123456');
  await db.exec('reset role');
  return {nexora_registration_challenge_id:challengeId,nexora_registration_proof:output.proof};
}
const signup=(id,email,phone,extra={})=>db.query('insert into auth.users(id,email,phone,raw_user_meta_data) values($1,$2,$3,$4)',[id,email,phone,JSON.stringify(extra)]);
const meta={source:'studioflow',role:'customer',whatsapp_number:'+919000000010',customer_referral_code:''};
await db.exec('set role supabase_auth_admin');
await assert.rejects(signup(uid(10),'fresh@example.test',null,meta),/Verify your WhatsApp/);
await db.exec('reset role');
const p=await proof(meta.whatsapp_number,{kind:'email',value:'fresh@example.test'});
await db.exec('set role supabase_auth_admin');
await assert.rejects(signup(uid(10),'wrong@example.test',null,{...meta,...p}),/Verify your WhatsApp/);
await assert.rejects(signup(uid(10),'fresh@example.test',null,{...meta,whatsapp_number:'+919000000011',...p}),/Verify your WhatsApp/);
await db.exec('reset role');
// Simulate a later Auth/profile uniqueness failure: the proof and entitlement
// must roll back and work on an otherwise valid registration retry.
await db.exec(`insert into public.studioflow_android_profiles(customer_id,whatsapp_number) values('${uid(1)}','+919000000010')`);
await db.exec('set role supabase_auth_admin');
await assert.rejects(signup(uid(10),'fresh@example.test',null,{...meta,...p}),/duplicate key/);
await db.exec('reset role');
await db.exec(`update public.studioflow_android_profiles set whatsapp_number=null where customer_id='${uid(1)}'`);
await db.exec('set role supabase_auth_admin');
await signup(uid(10),'fresh@example.test',null,{...meta,...p});
const saved=(await db.query('select raw_user_meta_data from auth.users where id=$1',[uid(10)])).rows[0].raw_user_meta_data;
assert.equal(saved.nexora_registration_proof,undefined);
assert.equal(saved.nexora_registration_challenge_id,undefined);
await assert.rejects(signup(uid(11),'fresh2@example.test',null,{...meta,...p}),/Verify your WhatsApp/);
await db.exec('reset role');
assert.equal((await db.query('select count(*)::int as n from nexora_registration_private.activations where user_id=$1',[uid(10)])).rows[0].n,1);
console.log('PASS direct Auth signup denies missing/wrong/replayed proof; rollback and metadata stripping');
const phone='+919000000020';
const pp=await proof(phone,{kind:'phone',value:phone});
await db.exec('set role supabase_auth_admin');
await signup(uid(20),null,'919000000020',{source:'studioflow',role:'customer',whatsapp_number:phone,...pp});
await db.exec('reset role');
console.log('PASS verified WhatsApp proof also binds the existing phone signup route');
// A new unrelated shared Auth user is allowed to exist, but cannot become
// an activated Nexora customer by omitting explicit registration metadata.
await db.exec('set role supabase_auth_admin');
await signup(uid(21),'other-app@example.test',null,{source:'other-app',role:'owner',whatsapp_number:'+919000000021'});
await db.exec('reset role');
assert.equal((await db.query('select count(*)::int as n from public.studioflow_android_profiles where customer_id=$1',[uid(21)])).rows[0].n,0);
await db.exec("set role authenticated;select set_config('request.jwt.claim.sub','"+uid(21)+"',false)");
await assert.rejects(db.query('insert into public.studioflow_android_profiles(customer_id) values($1)',[uid(21)]),/Verify your WhatsApp/);
assert.equal((await db.query('select public.nexora_registration_pending() as pending')).rows[0].pending,true);
await assert.rejects(rpc('nexora_registration_complete_account',{p_uid:uid(21),p_kind:'account',p_phone:'+919000000021',p_id:uid(1),p_proof:'a'.repeat(64),p_name:'Test Person',p_birth_date:'1990-01-01'}),/permission denied/);
await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)");
console.log('PASS unrelated Auth preserved, direct customer profile activation blocked; completion service-only');
const gp=await proof('+919000000030',{kind:'google',value:uid(2)});
const complete=(userId)=>rpc('nexora_registration_complete_account',{p_uid:userId,p_kind:'google',p_phone:'+919000000030',p_id:gp.nexora_registration_challenge_id,p_proof:gp.nexora_registration_proof,p_name:'Google Test',p_birth_date:'1990-01-01'});
await db.exec('set role service_role');
await assert.rejects(complete(uid(3)),/Verify your WhatsApp/);
await db.exec('reset role');
await db.exec(`alter table public.studioflow_android_profiles add constraint fixture_late_failure check (full_name is distinct from 'Google Test')`);
await db.exec('set role service_role');
await assert.rejects(complete(uid(2)),/fixture_late_failure/);
await db.exec('reset role');
await db.exec('alter table public.studioflow_android_profiles drop constraint fixture_late_failure');
await db.exec('set role service_role');
assert.equal((await complete(uid(2))).data,true);
assert.equal((await complete(uid(2))).data,false);
await db.exec("reset role;set role authenticated;select set_config('request.jwt.claim.sub','"+uid(2)+"',false)");
assert.equal((await db.query('select public.nexora_registration_pending() as pending')).rows[0].pending,false);
await db.exec("select set_config('request.jwt.claim.sub','"+uid(1)+"',false)");
assert.equal((await db.query('select public.nexora_registration_pending() as pending')).rows[0].pending,false);
await db.exec('reset role');
console.log('PASS Google account activation consumes proof atomically; rollback, wrong UID and replay guarded; legacy status unchanged');
await db.close();
