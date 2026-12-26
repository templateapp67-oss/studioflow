import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const owner='10000000-0000-4000-8000-000000000001';
const other='10000000-0000-4000-8000-000000000002';
const customer='10000000-0000-4000-8000-000000000003';
const db=new PGlite();
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema studioflow_private;
    grant usage on schema auth to anon, authenticated;
    grant usage on schema studioflow_private to authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create table public.studioflow_accounts(user_id uuid primary key references auth.users(id),template_id text,draft jsonb,revision int,created_at timestamptz,updated_at timestamptz);
    create table public.studioflow_websites(owner_id uuid primary key references public.studioflow_accounts(user_id),slug text unique not null,content jsonb,published_at timestamptz);
    create table public.studioflow_templates(id text primary key,title text,config jsonb,active boolean,updated_at timestamptz);
    insert into public.studioflow_templates(id,title,config) values('makeup_studio','Existing custom catalogue','{"custom":"preserve"}');
  `);
  const file=readdirSync('supabase/migrations').find(name=>name.endsWith('_studioflow_academy_dependency_repair.sql'));
  assert(file,'forward academy migration is tracked');
  const sql=readFileSync('supabase/migrations/'+file,'utf8');
  await db.exec(sql);
  await db.query('insert into auth.users values($1),($2),($3)',[owner,other,customer]);
  await db.query("insert into public.studioflow_accounts(user_id,template_id) values($1,'makeup_studio'),($2,'hair_salon')",[owner,other]);
  await db.query(`insert into public.studioflow_websites(owner_id,slug,content) values
    ($1,'academy-a','{"profile":{"businessType":"makeup_studio","vogueNoir":{"academyEnabled":true}}}'),
    ($2,'salon-b','{"profile":{"businessType":"hair_salon"}}')`,[owner,other]);
  const call="select public.studioflow_academy_enquire_with_city('academy-a','Test Customer','9876543210','','Course','Batch','','Jaipur') as response";
  await db.exec('set role anon');
  await assert.rejects(db.query(call),/permission denied|Sign in/);
  await db.exec('reset role; set role authenticated');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[customer]);
  const [{response}]=(await db.query(call)).rows;
  assert.equal(response.status,'new');
  assert.deepEqual((await db.query('select city from public.studioflow_academy_enquiries')).rows,[{city:'Jaipur'}]);
  await assert.rejects(db.query("select public.studioflow_academy_enquire_with_city('salon-b','Test Customer','9876543210','','Course','Batch','','Jaipur')"),/not enabled/);
  await assert.rejects(db.query("insert into public.studioflow_academy_enquiries(name) values('bypass')"),/permission denied/);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[other]);
  assert.equal((await db.query('select id from public.studioflow_academy_enquiries')).rows.length,0);
  await assert.rejects(db.query("select public.studioflow_academy_enquiry_set_status($1,'enrolled')",[response.id]),/not found/);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
  assert.equal((await db.query("select public.studioflow_academy_enquiry_set_status($1,'enrolled') as result",[response.id])).rows[0].result.status,'enrolled');
  await db.exec('reset role'); await db.exec(sql);
  assert.equal((await db.query('select status from public.studioflow_academy_enquiries where id=$1',[response.id])).rows[0].status,'enrolled');
  assert.equal((await db.query("select config->>'custom' as custom from public.studioflow_templates")).rows[0].custom,'preserve');
  console.log('PASS: forward Academy migration, guest denial, customer/owner status flow, cross-tenant isolation, direct write denial, idempotence, and preserved catalogue.');
} finally {await db.close();}
