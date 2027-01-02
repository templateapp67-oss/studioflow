import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {build} from 'esbuild';

const db=await PGlite.create({extensions:{pgcrypto}});
const newUid='00000000-0000-4000-8000-000000000001';
const oldUid='00000000-0000-4000-8000-000000000002';
const activeUid='00000000-0000-4000-8000-000000000003';
const emailUid='00000000-0000-4000-8000-000000000004';
await db.exec(`create role anon;create role authenticated;create role service_role;
create schema extensions;create extension pgcrypto with schema extensions;
create schema vault;create table vault.decrypted_secrets(name text primary key,decrypted_secret text);
insert into vault.decrypted_secrets values('nexora_registration_hmac_key','${'1'.repeat(64)}');
create schema auth;create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz,phone text,phone_confirmed_at timestamptz,banned_until timestamptz,is_anonymous boolean default false,raw_user_meta_data jsonb default '{}');
create table auth.identities(user_id uuid,provider text);
create table public.profiles(id uuid primary key,phone text,whatsapp_number text);
create table public.studioflow_accounts(user_id uuid primary key);
create table public.studioflow_android_profiles(customer_id uuid primary key,full_name text,phone text,whatsapp_number text,date_of_birth date);
insert into auth.users(id,email,created_at) values ('${newUid}','new-google@example.test',now()),('${oldUid}','old-google@example.test',now()-interval '10 days'),('${activeUid}','active@example.test',now()),('${emailUid}','existing@example.test',now());
insert into auth.identities values ('${newUid}','google'),('${oldUid}','google'),('${activeUid}','google'),('${emailUid}','email');
insert into public.studioflow_android_profiles(customer_id,whatsapp_number) values ('${activeUid}','+919876543299');
create schema studioflow_android_private;
create function studioflow_android_private.customer_contact_overlap(actor uuid,phone text,whatsapp text)
returns integer language sql as $$select count(*)::integer from public.studioflow_android_profiles p where p.customer_id<>actor and p.whatsapp_number in ($2,$3)$$;`);
await db.exec(readFileSync('supabase/migrations/20261230154800_nexora_registration_challenge_store.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20261230163855_nexora_registration_atomic_activation.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20261231062100_nexora_registration_google_preverified.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20261231062454_nexora_registration_google_phone.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20261231163655_nexora_preview_owner_registration_and_test_limits.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20270101030445_nexora_preview_owner_google_phone_ambiguity_repair.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20270101031800_nexora_registration_coordinated_role_cutoffs.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20270101142259_nexora_google_signin_precheck.sql','utf8'));
async function call(name,args){
  const keys=Object.keys(args);
  const text='select public.'+name+'('+keys.map((key,i)=>key+' => $'+(i+1)).join(',')+') as result';
  return {data:(await db.query(text,Object.values(args))).rows[0].result,error:null};
}
const eligible=(kind,value,phone='919876543210')=>call('nexora_registration_intent_eligible',{p_kind:kind,p_value:value,p_phone:phone});
await db.exec('set role service_role');
assert.equal((await eligible('email','fresh@example.test')).data,false);
await assert.rejects(db.exec('update nexora_registration_private.rollout set enabled=true,new_customer_since=now()'),/permission denied/);
await db.exec('reset role');
for(const r of ['anon','authenticated']){
  await db.exec('set role '+r);
  await assert.rejects(eligible('email','fresh@example.test'),/permission denied/);
  await assert.rejects(call('nexora_google_signin_precheck',{p_email:'fresh@example.test',p_source:'fixture'}),/permission denied/);
  await db.exec('reset role');
}
await db.exec("update nexora_registration_private.rollout set enabled=true,new_customer_since=now()-interval '1 day',new_owner_since=now()-interval '1 day'");
await db.exec('set role service_role');
assert.equal((await eligible('email','fresh@example.test')).data,true);
assert.equal((await eligible('email','fresh@example.test','919876543299')).data,false);
assert.equal((await eligible('email','existing@example.test')).data,false);
assert.equal((await eligible('email','EXISTING@example.test')).data,false);
for(const [uid,expected] of [[newUid,true],[oldUid,false],[activeUid,false],[emailUid,false],['invalid',false]])assert.equal((await eligible('google',uid)).data,expected);
console.log('PASS disabled rollout, restricted eligibility and first-time Google/email identity');

const bundled=await build({entryPoints:['supabase/functions/nexora-registration-otp/index.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'stub-supabase',setup(b){
  b.onResolve({filter:/^npm:@supabase\/supabase-js/},()=>({path:'supabase',namespace:'test'}));
  b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const createClient=()=>globalThis.__testRegistrationClient;',loader:'js'}));
}}]});
const preUid='00000000-0000-4000-8000-000000000005';
const phoneGoogleUid='00000000-0000-4000-8000-000000000006';
const ownerUid='00000000-0000-4000-8000-000000000007';
let handler,authMode='new',turnMode='ok',sends=0,verifies=0,botChecks=0;
const environment={
  SUPABASE_ANON_KEY:'public-test-key',SUPABASE_URL:'https://example.test',SUPABASE_SERVICE_ROLE_KEY:'service-test-key',
  NEXORA_REGISTRATION_ALLOWED_ORIGINS:'https://nexora.example.test',NEXORA_REGISTRATION_TURNSTILE_SECRET:'test-secret',
  NEXORA_REGISTRATION_HMAC_KEY:'1'.repeat(64),NEXORA_REGISTRATION_OPENWA_ORIGIN:'https://gateway.example.test',NEXORA_REGISTRATION_OPENWA_KEY:['wa','live',randomBytes(24).toString('hex')].join('_'),
};
globalThis.Deno={env:{get:name=>environment[name]},serve:fn=>{handler=fn;}};
globalThis.__testRegistrationClient={rpc:call,auth:{async getUser(token){
  if(token!=='valid-session'||authMode==='invalid')return {data:{user:null},error:{message:'secret auth diagnostic'}};
  return {data:{user:{id:authMode==='old'?oldUid:authMode==='email'?emailUid:authMode==='pre'?preUid:authMode==='phone-google'?phoneGoogleUid:authMode==='owner'?ownerUid:newUid}},error:null};
}}};
const oldFetch=globalThis.fetch;
globalThis.fetch=async (url,init)=>{
  const destination=String(url);
  if(destination==='https://challenges.cloudflare.com/turnstile/v0/siteverify'){
    botChecks++;assert.equal(init.body.get('secret'),'test-secret');
    return Response.json({success:turnMode!=='fail',hostname:turnMode==='wrong-host'?'wrong.example.test':'nexora.example.test',action:turnMode==='wrong-action'?'another-action':'nexora-registration'});
  }
  if(destination==='https://gateway.example.test/health')return Response.json({ok:true,service:'openwa-otp',provider:'baileys',whatsappReady:true,activeSenders:1});
  assert.equal(init.headers['x-api-key'],environment.NEXORA_REGISTRATION_OPENWA_KEY);
  const body=JSON.parse(init.body);
  if(destination.endsWith('/nexora-registration/send-otp')){sends++;return Response.json({ok:true,app:'nexora-registration',messageId:'fixture-message',expiresIn:300});}
  if(destination.endsWith('/nexora-registration/verify-otp')){verifies++;return body.otp==='123456'?Response.json({ok:true,app:'nexora-registration',verified:true}):Response.json({verified:false},{status:422});}
  throw new Error('Unexpected destination '+destination);
};
const importHandler=async suffix=>import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text+'\n//'+suffix).toString('base64'));
const req=(payload,headers={})=>handler(new Request('https://edge.example.test/registration',{
  method:'POST',headers:{origin:'https://nexora.example.test',apikey:'public-test-key','content-type':'application/json',...headers},body:JSON.stringify(payload)
}));
const email={action:'send',kind:'email',email:'FRESH@example.test',phone:'9876543210',consent:true,turnstileToken:'synthetic-token'};
const google={action:'send',kind:'google',phone:'9876543211',consent:true,turnstileToken:'synthetic-token'};
try{
  await importHandler('disabled');
  assert.equal((await req(email)).status,503);assert.equal(sends,0);assert.equal(botChecks,0);
  environment.NEXORA_REGISTRATION_OTP_ENABLED='true';await importHandler('enabled');
  for(const payload of [{...email,consent:false},{...email,turnstileToken:''},{...email,phone:'invalid'},{...email,ignored:'bad'},{...email,email:'not-an-email'}])assert.equal((await req(payload)).status,400);
  assert.equal((await req(email,{origin:'https://evil.example.test'})).status,403);
  assert.equal((await req(email,{apikey:'wrong'})).status,403);
  assert.equal((await req({...email,email:'a'.repeat(5000)})).status,400);
  for(const mode of ['fail','wrong-host','wrong-action']){turnMode=mode;assert.equal((await req(email)).status,403);}
  turnMode='ok';
  const check=(emailValue,token='synthetic-token')=>req({action:'google-signin-check',email:emailValue,turnstileToken:token});
  assert.equal((await check('new-google-check@example.test','')).status,400);
  turnMode='fail';assert.equal((await check('new-google-check@example.test')).status,403);turnMode='ok';
  assert.deepEqual(await (await check('OLD-GOOGLE@example.test')).json(),{ok:true,next:'signin'});
  assert.deepEqual(await (await check('new-google-check@example.test')).json(),{ok:true,next:'signup'});
  for(let attempt=0;attempt<7;attempt++)assert.equal((await check('new-google-check@example.test')).status,200);
  assert.equal((await check('new-google-check@example.test')).status,429);
  assert.equal(sends,0,'Google routing check never triggers an OTP');
  console.log('PASS human-verified Google precheck sends only approved routing hint, rate limit enforced');
  assert.equal((await req({...email,email:'existing@example.test'})).status,503);
  assert.equal((await req(google)).status,401);
  assert.equal((await req({...google,uid:newUid},{authorization:'Bearer valid-session'})).status,400);
  authMode='old';assert.equal((await req(google,{authorization:'Bearer valid-session'})).status,503);
  authMode='invalid';assert.equal((await req(google,{authorization:'Bearer valid-session'})).status,401);
  assert.equal(sends,0);
  console.log('PASS real HTTP entrypoint rejects missing consent, bad bot token, unauthorized and existing accounts');
  authMode='new';
  const sent=await req(email);assert.equal(sent.status,200);const id=(await sent.json()).challengeId;assert.equal(sends,1);
  const verify={action:'verify',kind:'email',email:email.email,phone:email.phone,challengeId:id,otp:'123456'};
  assert.equal((await req({...verify,email:'different@example.test'})).status,400);assert.equal(verifies,0);
  assert.equal((await req({...verify,otp:'000000'})).status,400);
  const result=await req(verify);assert.equal(result.status,200);const proof=await result.json();assert.match(proof.proof,/^[0-9a-f]{64}$/);assert.equal(verifies,2);
  assert.equal((await req(verify)).status,400);assert.equal(verifies,2);
  const googleSent=await req(google,{authorization:'Bearer valid-session'});assert.equal(googleSent.status,200);assert.equal(sends,2);
  const gid=(await googleSent.json()).challengeId;
  const gv={action:'verify',kind:'google',phone:google.phone,challengeId:gid,otp:'123456'};
  assert.equal((await req(gv,{authorization:'Bearer bad-session'})).status,401);
  const verifiedGoogle=await req(gv,{authorization:'Bearer valid-session'});
  assert.equal(verifiedGoogle.status,200);
  const {proof:googleProof}=await verifiedGoogle.json();
  const complete={action:'complete',kind:'google',phone:google.phone,challengeId:gid,proof:googleProof,name:'Test Google',birthDate:'1995-01-01'};
  assert.equal((await req(complete,{authorization:'Bearer bad-session'})).status,401);
  assert.equal((await req({...complete,phone:'9876543212'},{authorization:'Bearer valid-session'})).status,503);
  assert.equal((await req(complete,{authorization:'Bearer valid-session'})).status,200);
  assert.equal((await req(complete,{authorization:'Bearer valid-session'})).status,503);
  await db.exec('reset role');
  assert.equal((await db.query('select whatsapp_number from public.studioflow_android_profiles where customer_id=$1',[newUid])).rows[0].whatsapp_number,'+919876543211');
  console.log('PASS actual Edge handler completes the authenticated Google profile transaction; replay denied');
  // New signup sends exactly one WhatsApp OTP before OAuth. Use the freshly
  // verified email/number pair, then authenticate with Google and consume it.
  await db.exec('set role service_role');
  const pre={...email,email:'before-google@example.test',phone:'9876543213'};
  const prior=await req(pre);assert.equal(prior.status,200);
  const priorId=(await prior.json()).challengeId;
  const priorVerified=await req({action:'verify',kind:'email',email:pre.email,phone:pre.phone,challengeId:priorId,otp:'123456'});
  assert.equal(priorVerified.status,200);const preProof=(await priorVerified.json()).proof;
  await db.exec('reset role');
  await db.query("insert into auth.users(id,email,email_confirmed_at,created_at) values ($1,'different@example.test',now(),now())",[preUid]);
  await db.query("insert into auth.identities values ($1,'google')",[preUid]);
  await db.exec('set role service_role');
  authMode='pre';
  const reuse={action:'complete',kind:'google',phone:pre.phone,challengeId:priorId,proof:preProof,name:'Preverified Google',birthDate:'1995-01-01',preverifiedEmail:true};
  const sendsBefore=sends,verifiesBefore=verifies;
  assert.equal((await req(reuse)).status,401);
  assert.notEqual((await req(reuse,{authorization:'Bearer valid-session'})).status,200);
  await db.exec('reset role');
  await db.query("update auth.users set email='before-google@example.test' where id=$1",[preUid]);
  await db.exec('set role service_role');
  assert.notEqual((await req({...reuse,proof:'0'.repeat(64)},{authorization:'Bearer valid-session'})).status,200);
  assert.equal((await req(reuse,{authorization:'Bearer valid-session'})).status,200);
  assert.notEqual((await req(reuse,{authorization:'Bearer valid-session'})).status,200);
  assert.equal(sends,sendsBefore);assert.equal(verifies,verifiesBefore);
  await db.exec('reset role');
  assert.equal((await db.query('select method from nexora_registration_private.activations where user_id=$1',[preUid])).rows[0].method,'google');
  console.log('PASS pre-OAuth WhatsApp proof reused exactly once; wrong Google email, forged proof, unauthenticated and replay denied');
  // Only Google completion can use a pre-OAuth phone-bound WhatsApp proof.
  await db.exec('set role service_role');
  const getPhoneProof=async number=>{
    const payload={action:'send',kind:'phone',phone:number,consent:true,turnstileToken:'synthetic-token'};
    const sent=await req(payload);assert.equal(sent.status,200);const id=(await sent.json()).challengeId;
    const verified=await req({action:'verify',kind:'phone',phone:number,challengeId:id,otp:'123456'});
    assert.equal(verified.status,200);return {challengeId:id,proof:(await verified.json()).proof};
  };
  const unsupported={action:'register',kind:'phone',phone:'9876543214',challengeId:'00000000-0000-4000-8000-000000000007',proof:'0'.repeat(64),name:'Direct Customer',birthDate:'1995-01-01',password:'Test-Secure-Password',referral:''};
  assert.equal((await req(unsupported)).status,400);
  const googleNumber='9876543215';const phoneProof=await getPhoneProof(googleNumber);
  await db.exec('reset role');
  await db.query("insert into auth.users(id,email,email_confirmed_at,created_at) values ($1,'phone-google@example.test',now(),now())",[phoneGoogleUid]);
  await db.query("insert into auth.identities values ($1,'google')",[phoneGoogleUid]);
  await db.exec('set role service_role');authMode='phone-google';
  const googleFromPhone={action:'complete',kind:'google',phone:googleNumber,...phoneProof,name:'Phone Google',birthDate:'1995-01-01',preverifiedPhone:true};
  const beforeGoogle=[sends,verifies];
  assert.equal((await req(googleFromPhone)).status,401);
  authMode='email';
  assert.notEqual((await req(googleFromPhone,{authorization:'Bearer valid-session'})).status,200,'A non-Google identity cannot consume a Google signup proof');
  authMode='phone-google';
  assert.notEqual((await req({...googleFromPhone,phone:'9876543216'},{authorization:'Bearer valid-session'})).status,200);
  assert.notEqual((await req({...googleFromPhone,proof:'f'.repeat(64)},{authorization:'Bearer valid-session'})).status,200);
  // A DB failure after proof consumption must roll back the proof and activation.
  await db.exec('reset role');
  await db.exec("alter table public.studioflow_android_profiles add constraint fixture_google_late_failure check (full_name is distinct from 'Phone Google')");
  await db.exec('set role service_role');
  assert.notEqual((await req(googleFromPhone,{authorization:'Bearer valid-session'})).status,200);
  await db.exec('reset role');
  assert.equal((await db.query('select count(*)::int as n from nexora_registration_private.activations where user_id=$1',[phoneGoogleUid])).rows[0].n,0);
  await db.exec('alter table public.studioflow_android_profiles drop constraint fixture_google_late_failure');
  await db.exec('set role service_role');
  assert.equal((await req(googleFromPhone,{authorization:'Bearer valid-session'})).status,200);
  assert.notEqual((await req(googleFromPhone,{authorization:'Bearer valid-session'})).status,200);
  assert.deepEqual([sends,verifies],beforeGoogle);
  await db.exec('reset role');
  assert.equal((await db.query('select method from nexora_registration_private.activations where user_id=$1',[phoneGoogleUid])).rows[0].method,'google');
  await db.exec('set role service_role');
  const afterRegistration=sends;
  const duplicate={action:'send',kind:'phone',phone:googleNumber,consent:true,turnstileToken:'synthetic-token'};
  assert.notEqual((await req(duplicate)).status,200,'A registered WhatsApp number cannot start another first-time signup');
  assert.notEqual((await req({...duplicate,kind:'email',email:'duplicate@example.test'})).status,200);
  assert.equal(sends,afterRegistration,'No additional WhatsApp message for an already registered contact');
  await db.exec('reset role');
  console.log('PASS Google reuses phone-only WhatsApp proof; direct phone signup endpoint absent, duplicate number sends and replay denied');


  // Real owner path: the profiles.phone column reproduces the hosted ambiguity bug.
  await db.exec('set role service_role');
  const ownerEmail='owner-google@example.test', ownerPhone='9876543217';
  const sentOwner=await req({...email,email:ownerEmail,phone:ownerPhone});
  assert.equal(sentOwner.status,200);const ownerId=(await sentOwner.json()).challengeId;
  const verifiedOwner=await req({action:'verify',kind:'email',email:ownerEmail,phone:ownerPhone,challengeId:ownerId,otp:'123456'});
  assert.equal(verifiedOwner.status,200);const ownerProof=(await verifiedOwner.json()).proof;
  await db.exec('reset role');
  await db.query('insert into auth.users(id,email,email_confirmed_at,created_at) values($1,$2,now(),now())',[ownerUid,ownerEmail]);
  await db.query("insert into auth.identities values($1,'google')",[ownerUid]);
  await db.query('insert into public.profiles(id,phone) values($1,$2)',[ownerUid,'legacy-contact']);
  await assert.rejects(db.query('insert into public.studioflow_accounts(user_id) values($1)',[ownerUid]),/Verify your WhatsApp/);
  await db.exec('set role service_role');authMode='owner';
  const ownerComplete={action:'complete',kind:'google',owner:true,phone:ownerPhone,challengeId:ownerId,proof:ownerProof,name:'Test Owner',preverifiedEmail:true};
  assert.notEqual((await req({...ownerComplete,birthDate:'1995-01-01'},{authorization:'Bearer valid-session'})).status,200);
  assert.equal((await req(ownerComplete,{authorization:'Bearer valid-session'})).status,200);
  assert.notEqual((await req(ownerComplete,{authorization:'Bearer valid-session'})).status,200);
  const sendsAfterOwner=sends;
  assert.notEqual((await req({...email,email:'duplicate-owner@example.test',phone:ownerPhone})).status,200);
  assert.equal(sends,sendsAfterOwner);
  await db.exec('reset role');
  const ownerProfile=(await db.query('select phone,whatsapp_number from public.profiles where id=$1',[ownerUid])).rows[0];
  assert.equal(ownerProfile.phone,'legacy-contact');
  assert.equal(ownerProfile.whatsapp_number,'+91'+ownerPhone);
  assert.equal((await db.query('select count(*)::int as n from public.studioflow_android_profiles where customer_id=$1',[ownerUid])).rows[0].n,0);
  await db.query('insert into public.studioflow_accounts(user_id) values($1)',[ownerUid]);
  console.log('PASS real owner Google completion, ambiguous phone regression, no customer profile, replay/duplicate blocked, workspace unlocked');

  console.log('PASS real HTTP entrypoint binds email and authenticated Google uid, wrong OTP and replay denied');
}finally{
  globalThis.fetch=oldFetch;delete globalThis.Deno;delete globalThis.__testRegistrationClient;await db.close();
}
