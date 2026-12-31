import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db = await PGlite.create();
await db.exec('create role anon; create role authenticated; create role service_role;');
const migration=readFileSync(new URL('../supabase/migrations/20261230154800_nexora_registration_challenge_store.sql',import.meta.url),'utf8');
await db.exec(migration);
await db.exec(migration);
const P='a'.repeat(64),Q='b'.repeat(64),S='c'.repeat(64),T='d'.repeat(64),H='e'.repeat(64);
const uuid=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const id=uuid(1), id2=uuid(2), op=uuid(3), op2=uuid(4);
async function call(fn,args){const placeholders=args.map((_,i)=>'$'+(i+1)).join(',');return (await db.query('select nexora_registration_private.'+fn+'('+placeholders+') as result',args)).rows[0].result;}
async function check(label,fn){await fn();console.log('PASS',label);}
await check('anon and authenticated cannot call private functions',async()=>{
 for(const role of ['anon','authenticated']){await db.exec('set role '+role);await assert.rejects(call('reserve',[P,S,id]),/permission denied/);await db.exec('reset role');}
});
await db.exec('set role service_role');
await check('phone reservation excludes concurrent and different subjects',async()=>{
 const a=await Promise.all([call('reserve',[P,S,id]),call('reserve',[P,T,id2])]);assert.deepEqual(a,[true,false]);
 const deadline=(await db.query('select extract(epoch from (expires_at-created_at))::int as seconds from nexora_registration_private.challenges where phone_key=$1',[P])).rows[0];
 assert.equal(deadline.seconds,300,'The database enforces exactly five minutes');assert.equal(await call('reserve',[Q,S,id2]),false);assert.equal(await call('begin_verify',[P,S,id,op]),false);
});
await check('sent only for exact challenge identity',async()=>{
 assert.equal(await call('sent',[P,T,id,true]),false);assert.equal(await call('sent',[P,S,id,true]),true);
});
await check('only one verification claim; wrong operation rejected',async()=>{
 const a=await Promise.all([call('begin_verify',[P,S,id,op]),call('begin_verify',[P,S,id,op2])]);assert.deepEqual(a,[true,false]);assert.equal(await call('finish_verify',[P,S,id,op2,'verified',H]),false);
 assert.equal(await call('finish_verify',[P,S,id,op,'verified',H]),true);
});
await check('proof cannot be consumed under wrong phone, subject, challenge, or token',async()=>{
 for(const a of [[Q,S,id,H],[P,T,id,H],[P,S,id2,H],[P,S,id,T]])assert.equal(await call('consume',a),false);
});
await check('consumption rollback, success, then replay denied',async()=>{
 await db.exec('begin');assert.equal(await call('consume',[P,S,id,H]),true);await db.exec('rollback');
 assert.equal(await call('consume',[P,S,id,H]),true);assert.equal(await call('consume',[P,S,id,H]),false);
});
await check('five invalid OTP attempts lock challenge; replacement denied',async()=>{
 assert.equal(await call('reserve',[Q,S,id2]),true);assert.equal(await call('sent',[Q,S,id2,true]),true);
 for(let i=0;i<5;i++){assert.equal(await call('begin_verify',[Q,S,id2,uuid(10+i)]),true);assert.equal(await call('finish_verify',[Q,S,id2,uuid(10+i),'wrong_code',null]),true);}
 assert.equal(await call('begin_verify',[Q,S,id2,op]),false);assert.equal(await call('reserve',[Q,S,uuid(99)]),false);
});
await check('expired challenge and stale provider responses denied',async()=>{
 await db.query("update nexora_registration_private.challenges set created_at=now()-interval '10 minutes',expires_at=now()-interval '1 minute' where phone_key=$1",[Q]);
 assert.equal(await call('reserve',[Q,T,uuid(50)]),true);assert.equal(await call('sent',[Q,S,id2,true]),false);
 assert.equal(await call('sent',[Q,T,uuid(50),false]),true);assert.equal(await call('begin_verify',[Q,T,uuid(50),op]),false);
});
await check('daily and hourly quotas stay durable across replacement',async()=>{
 const key=i=>i.toString(16).padStart(64,'0');
 // Simulate prior accepted reservations to hit the global hour cap.
 for(let i=100;i<127;i++) await db.query("insert into nexora_registration_private.reservations values($1,$2,$3,now())",[uuid(i),key(i),key(i+1000)]);
 assert.equal(await call('reserve',[key(500),key(501),uuid(500)]),false);
 await db.exec("reset role");
 await db.query("update nexora_registration_private.reservations set created_at=now()-interval '2 hours'");
 await db.exec("set role service_role");
 assert.equal(await call('reserve',[key(500),key(501),uuid(500)]),true);
 for(let i=600;i<719;i++) await db.query("insert into nexora_registration_private.reservations values($1,$2,$3,now()-interval '2 hours')",[uuid(i),key(i),key(i+1000)]);
 assert.equal(await call('reserve',[key(900),key(901),uuid(900)]),false);
});
await db.close();
