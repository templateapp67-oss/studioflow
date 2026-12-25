// Exercise the exact pending migration on isolated synthetic data, and run the
// crossed-lock race on real PostgreSQL when the disposable CI server exists.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {PGlite} from '@electric-sql/pglite';
import pg from 'pg';

const read=path=>readFileSync(path,'utf8');
const migration=read('supabase/migrations/20261218135548_global_phone_whatsapp_uniqueness.sql');
const base=read('supabase/migrations/20261214090000_unified_customer_auth_identity.sql');
const pending=read('supabase/migrations/20261218135529_customer_unified_identity.sql');
const current=read('supabase/migrations/20261218135546_reassert_customer_profile_guarded_read_and_split_contact_save.sql');
function definition(source,name){
  const start=source.indexOf('create or replace function studioflow_android_private.'+name+'(');
  assert.ok(start>=0,`missing predecessor function ${name}`);
  const tail=source.slice(start),quote=tail.match(/\bas (\$\w*\$)/i)?.[1];
  assert.ok(quote);const end=tail.indexOf(quote+';',tail.indexOf(quote)+quote.length);
  assert.ok(end>0);return tail.slice(0,end+quote.length+1);
}
const fixture=`
create schema auth;
create schema studioflow_android_private;
create table auth.users(id uuid primary key,phone text unique,phone_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
create table public.profiles(id uuid primary key references auth.users(id),phone text,phone_number text,whatsapp text,whatsapp_number text,mobile text,verified_phone_e164 text);
create table public.studioflow_android_profiles(customer_id uuid primary key references auth.users(id),phone text,whatsapp_number text,verified_phone_e164 text);
create table studioflow_android_private.customer_phone_contact_claims(customer_id uuid,phone_e164 text);
${definition(current,'normalize_phone_e164')}
${definition(current,'normalize_indian_phone')}
${definition(base,'guard_verified_phone_identity')}
${definition(pending,'reject_duplicate_customer_signup_phone')}
${definition(pending,'reject_duplicate_verified_phone_link')}
create trigger studioflow_guard_phone_identity_insert before insert on auth.users for each row execute function studioflow_android_private.guard_verified_phone_identity();
create trigger studioflow_guard_phone_identity_update before update of phone on auth.users for each row execute function studioflow_android_private.guard_verified_phone_identity();
create trigger studioflow_customer_signup_phone_guard before insert on auth.users for each row execute function studioflow_android_private.reject_duplicate_customer_signup_phone();
create trigger studioflow_customer_verified_phone_link_guard before update of phone,phone_confirmed_at on auth.users for each row execute function studioflow_android_private.reject_duplicate_verified_phone_link();
`;
const id=n=>`36100000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const phone=n=>`+919876543${String(n).padStart(3,'0')}`;
const insert='insert into auth.users(id,phone,raw_user_meta_data) values($1,$2,$3::jsonb)';
const meta=(key,value)=>JSON.stringify({[key]:value});
const invalid=(db,sql,args,code)=>assert.rejects(db.query(sql,args),e=>e.code===code,`expected SQLSTATE ${code}`);
const db=new PGlite();
try{
  await db.exec('create role anon;create role authenticated;');
  await db.exec(fixture);
  // Pre-existing collisions must not be merged or rejected during the upgrade.
  await db.query(insert,[id(2),phone(1),meta('phone',phone(1))]);
  await db.query(insert,[id(1),null,meta('whatsapp_number',phone(1))]);
  await db.query(insert,[id(3),null,'{}']);
  await db.query('insert into public.profiles values($1,$2,$3,$4,$5,$6,$7)',[id(3),phone(2),phone(3),phone(4),phone(5),phone(6),phone(7)]);
  await db.query('insert into public.studioflow_android_profiles values($1,$2,$3,$4)',[id(3),phone(8),phone(9),phone(10)]);
  await db.exec(migration);await db.exec(migration);
  const triggers=(await db.query("select tgname from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal order by tgname")).rows.map(r=>r.tgname);
  assert.deepEqual(triggers,['studioflow_customer_signup_phone_guard','studioflow_customer_verified_phone_link_guard','studioflow_guard_auth_metadata_contact_identity']);
  for(const role of ['anon','authenticated']) assert.equal((await db.query("select has_function_privilege($1,'studioflow_android_private.guard_auth_metadata_contact_identity()','EXECUTE') allowed",[role])).rows[0].allowed,false);
  for(const key of ['phone','phone_number','whatsapp_number']){
    for(let n=1;n<=10;n++) await invalid(db,insert,[id(4),null,meta(key,phone(n).replace('+91','0091'))],'23505');
    await invalid(db,insert,[id(4),null,meta(key,'123')],'22023');
  }
  await invalid(db,insert,[id(4),phone(1),'{}'],'23505');
  await invalid(db,insert,[id(4),'123','{}'],'22023');
  await invalid(db,"update auth.users set phone_confirmed_at=now() where id=$1",[id(2)],'23505');
  await db.query("update auth.users set raw_user_meta_data=raw_user_meta_data||'{\"name\":\"Legacy\"}' where id=$1",[id(2)]);
  await db.query(insert,[id(4),phone(11).slice(3),JSON.stringify({phone:phone(11),phone_number:phone(11),whatsapp_number:phone(11)})]);
  assert.equal((await db.query('select phone from auth.users where id=$1',[id(4)])).rows[0].phone,phone(11),'Auth phone normalization preserved');
  await db.query('update auth.users set phone_confirmed_at=now() where id=$1',[id(4)]);
  await db.query(insert,[id(5),null,'{}']);
  for(const key of ['phone','phone_number','whatsapp_number']) await invalid(db,'update auth.users set raw_user_meta_data=$2::jsonb where id=$1',[id(5),meta(key,phone(11))],'23505');
  await db.query('update auth.users set raw_user_meta_data=$2::jsonb where id=$1',[id(5),meta('whatsapp_number',phone(12))]);
  await invalid(db,insert,[id(6),phone(12),'{}'],'23505');
  await db.query("update auth.users set raw_user_meta_data='{}' where id=$1",[id(5)]);
  await db.query(insert,[id(6),phone(12),'{}']);
  assert.equal((await db.query('select count(*)::int n from auth.users')).rows[0].n,6);
  assert.equal((await db.query('select phone_confirmed_at from auth.users where id=$1',[id(2)])).rows[0].phone_confirmed_at,null,'legacy conflict cannot become verified');
  assert.equal((await db.query('select phone from public.profiles where id=$1',[id(3)])).rows[0].phone,phone(2),'upgrade never rewrites existing profile contacts');
  console.log('PASS: pending migration replay, trigger replacement and ACLs, 30 cross-source duplicate claims, invalid contacts, confirmation-only rejection, same-UID aliases, canonicalization, metadata updates, legacy preservation and contact removal.');
}finally{await db.close();}

const input=process.env.STUDIOFLOW_TEST_POSTGRES_URL;
if(!input){console.log('NOT VERIFIED locally: real parallel PostgreSQL race requires the disposable CI server.');}
else{
  const url=new URL(input);
  assert.ok(['postgres:','postgresql:'].includes(url.protocol));
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname));
  assert.equal(url.pathname,'/postgres');assert.equal(process.env.STUDIOFLOW_DISPOSABLE_POSTGRES,'yes');
  const admin=new pg.Client({connectionString:url.toString()});
  const name='studioflow_identity_'+crypto.randomUUID().replace(/-/g,'');
  const dbUrl=new URL(url);dbUrl.pathname='/'+name;
  const clients=[],createdRoles=[];let created=false;
  try{
    await admin.connect();
    const server=(await admin.query("select current_database() db,(select rolsuper from pg_roles where rolname=current_user) super,inet_server_addr()::text address")).rows[0];
    assert.equal(server.db,'postgres');assert.equal(server.super,true);assert.match(server.address,/^(127\.0\.0\.1|::1)(\/32|\/128)?$/);
    await admin.query("set lock_timeout='90s';select pg_advisory_lock(hashtext('studioflow-disposable-test-roles'))");
    for(const role of ['anon','authenticated']) if(!(await admin.query('select 1 from pg_roles where rolname=$1',[role])).rowCount){await admin.query(`create role ${role} nologin`);createdRoles.push(role);}
    await admin.query(`create database ${name}`);created=true;
    const connect=async()=>{const c=new pg.Client({connectionString:dbUrl.toString()});await c.connect();clients.push(c);await c.query("set statement_timeout='15s';set lock_timeout='10s'");return c;};
    const a=await connect(),b=await connect(),observer=await connect();
    await a.query(fixture);await a.query(migration);await a.query(migration);
    const low=phone(20),high=phone(21);
    // Force the second transaction to block on the smaller key. A bad
    // metadata-first trigger would hold high while waiting for low.
    await a.query('begin');await a.query('select pg_advisory_xact_lock(hashtextextended($1,20261214))',[low]);
    const waiting=b.query(insert,[id(21),low,meta('whatsapp_number',high)]).then(value=>({value}),error=>({error}));
    const deadline=Date.now()+7000;let blocked=false;
    while(Date.now()<deadline){
      const r=await observer.query('select $1::int=any(pg_blocking_pids($2::int)) blocked',[a.processID,b.processID]);
      if(r.rows[0].blocked){blocked=true;break;}
      if(await Promise.race([waiting,delay(30).then(()=>null)]))break;
    }
    assert.ok(blocked,'crossed Auth claim must wait on the smaller contact lock');
    assert.equal((await a.query('select pg_try_advisory_xact_lock(hashtextextended($1,20261214)) acquired',[high])).rows[0].acquired,true,'waiting transaction must not hold the larger key');
    await a.query(insert,[id(20),high,meta('whatsapp_number',low)]);await a.query('commit');
    const loser=await waiting;assert.equal(loser.error?.code,'23505','losing claimant must reject duplicates, not deadlock or time out');
    assert.equal((await observer.query('select count(*)::int n from auth.users')).rows[0].n,1);
    console.log('PASS: real parallel PostgreSQL crossed Auth claims wait in sorted order; one wins, one gets 23505, no deadlock.');
  }finally{
    for(const c of clients){await c.query('rollback').catch(()=>{});await c.end().catch(()=>{});}
    if(created)await admin.query(`drop database ${name} with (force)`);
    for(const role of createdRoles.reverse())await admin.query(`drop role ${role}`);
    await admin.end().catch(()=>{});
  }
}
