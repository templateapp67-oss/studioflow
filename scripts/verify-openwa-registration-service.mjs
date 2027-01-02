import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createRegistrationChallengeService} from '../supabase/functions/_shared/openwaRegistrationChallenge.ts';
import {createRegistrationChallengeStore} from '../supabase/functions/_shared/openwaRegistrationStore.ts';
import {RegistrationGatewayError} from '../supabase/functions/_shared/openwaRegistration.ts';
const db=await PGlite.create();
await db.exec('create role anon; create role authenticated; create role service_role;');
await db.exec(readFileSync(new URL('../supabase/migrations/20261230154800_nexora_registration_challenge_store.sql',import.meta.url),'utf8'));
await db.exec('set role service_role');
const base=b=>[b.phoneKey,b.subjectKey,b.id];
async function call(name,args) {
  const q=args.map((_,i)=>'$'+(i+1)).join(',');
  return (await db.query('select nexora_registration_private.'+name+'('+q+') as result',args)).rows[0].result;
}
// Exercise the actual service-only public RPC bridge used by PostgREST.
const rpc=async(name,params)=>{
  assert.equal(name,'nexora_registration_challenge_rpc');
  const keys=Object.keys(params);
  const result=await db.query('select public.nexora_registration_challenge_rpc('+keys.map((key,i)=>key+' => $'+(i+1)).join(',')+') as result',Object.values(params));
  return {data:result.rows[0].result,error:null};
};
const store=createRegistrationChallengeStore(rpc);
let sends=0, verifies=0, unavailable=false;
const gateway={
  async send(){sends++;if(unavailable)throw new RegistrationGatewayError('unavailable');return{expiresIn:300};},
  async verify(_,otp){verifies++;if(unavailable)throw new RegistrationGatewayError('unavailable');if(otp!=='123456')throw new RegistrationGatewayError('not_verified');}
};
const secret='1'.repeat(64); // synthetic secret
const service=await createRegistrationChallengeService(secret,store,gateway);
const phone='9876543210',email={kind:'email',value:'New@example.test'},another={kind:'email',value:'other@example.test'};
const {challengeId}=await service.send(phone,email);
assert.equal(sends,1);
await assert.rejects(service.send(phone,another),{code:'rate_limited'});
await assert.rejects(service.verify(phone,another,challengeId,'123456'),{code:'not_verified'});
assert.equal(verifies,0);
await assert.rejects(service.verify(phone,email,challengeId,'987654'),{code:'not_verified'});
const {proof}=await service.verify('+919876543210',{kind:'email',value:'new@example.test'},challengeId,'123456');
assert.equal(verifies,2);
const b=await service.activationBinding(phone,email,challengeId,proof);
const wrong=await service.activationBinding(phone,another,challengeId,proof);
assert.equal(await call('consume',[...base(wrong),wrong.proofHash]),false);
const rows=JSON.stringify((await db.query('select * from nexora_registration_private.challenges')).rows);
for(const raw of [phone,email.value,'new@example.test',proof,'123456']) assert.ok(!rows.includes(raw));
await db.exec('begin');
assert.equal(await call('consume',[...base(b),b.proofHash]),true);
await db.exec('rollback');
assert.equal(await call('consume',[...base(b),b.proofHash]),true);
assert.equal(await call('consume',[...base(b),b.proofHash]),false);
console.log('PASS service → durable challenge → mock provider → identity-bound one-time proof');
const google={kind:'google',value:'00000000-0000-4000-8000-000000000500'};
unavailable=true;
await assert.rejects(service.send('9876543211',google),{code:'unavailable'});
unavailable=false;
await assert.rejects(service.send('9876543211',google),{code:'rate_limited'});
console.log('PASS ambiguous provider send fails closed');
await assert.rejects(createRegistrationChallengeService('bad',store,gateway),{code:'configuration'});
await assert.rejects(service.send('9876543212',{kind:'google',value:'fake'}),{code:'invalid_input'});
console.log('PASS invalid server key and invalid intent are rejected');
await db.exec('reset role');
for (const role of ['anon','authenticated']) {
  await db.exec('set role '+role);
  await assert.rejects(rpc('nexora_registration_challenge_rpc',{p_action:'reserve',p_phone:b.phoneKey,p_subject:b.subjectKey,p_id:b.id}),/permission denied/);
  await db.exec('reset role');
}
await db.exec('set role service_role');
assert.equal((await rpc('nexora_registration_challenge_rpc',{p_action:'consume',p_phone:b.phoneKey,p_subject:b.subjectKey,p_id:b.id,p_proof:b.proofHash})).data,false);
assert.equal((await rpc('nexora_registration_challenge_rpc',{p_action:'reserve',p_phone:b.phoneKey,p_subject:b.subjectKey,p_id:b.id,p_success:true})).data,false);
console.log('PASS public bridge denies browser roles and cannot consume proofs');
for (const faulty of [
  ()=>Promise.resolve({data:true,error:{message:'private details'}}),
  ()=>Promise.resolve({data:'true',error:null}),
  ()=>Promise.reject(new Error('private details'))
]) await assert.rejects(createRegistrationChallengeStore(faulty).reserve(b),{code:'unavailable'});
console.log('PASS malformed RPC and database errors fail closed');
await db.close();
