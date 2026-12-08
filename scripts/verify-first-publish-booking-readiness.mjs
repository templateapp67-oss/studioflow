import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const owner = '11111111-1111-4111-8111-111111111111';
const branch = '22222222-2222-4222-8222-222222222222';
const staff = {id:'staff-test',name:'Owner',role:'Professional',status:'Available',assignedServices:['cut'],isTemplateSeed:false};
const service = {id:'cut',name:'Cut',durationMinutes:30,price:500};
try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema studioflow_private;
    create table public.studioflow_accounts(user_id uuid primary key,draft jsonb);
    create table public.studioflow_websites(owner_id uuid primary key,slug text,content jsonb,published_at timestamptz);
    create table public.branches(id uuid primary key,site_id uuid,name text,is_active boolean);
    create table test_windows(owner_id uuid,branch_id uuid,staff_id text,minutes integer);
    create function studioflow_private.booking_service_active(jsonb) returns boolean language sql immutable as $$select true$$;
    create function studioflow_private.booking_duration(text) returns int language sql immutable as $$select $1::int$$;
    create function studioflow_private.service_catalogue_available_at_branch(uuid,jsonb,uuid) returns boolean language sql stable as $$select true$$;
    create function studioflow_private.booking_staff_can_perform(jsonb,jsonb,jsonb) returns boolean language sql immutable as $$select ($1->'assignedServices') @> $2$$;
    create function studioflow_private.booking_staff_window(uuid,uuid,date,text) returns table(opens_at time,closes_at time) language sql stable as $$
      select '09:00'::time,('09:00'::time + minutes*interval '1 minute') from public.test_windows
      where owner_id=$1 and branch_id=$2 and staff_id=$4
      and exists(select 1 from public.studioflow_websites where owner_id=$1)
    $$;
  `);
  await db.exec(readFileSync('supabase/migrations/20261207163500_first_publish_booking_readiness.sql','utf8'));
  const draft = async (stylists) => db.query('insert into public.studioflow_accounts values ($1,$2) on conflict(user_id) do update set draft=excluded.draft',[owner,JSON.stringify({stylists})]);
  const publish = async (stylists,services=[service]) => db.query('insert into public.studioflow_websites values ($1,$2,$3,now())',[owner,'test',JSON.stringify({profile:{businessType:'hair_salon'},stylists,services})]);
  const count = async () => Number((await db.query('select count(*) from public.studioflow_websites')).rows[0].count);
  await draft([]);
  await assert.rejects(publish([]),/real active professional/);
  assert.equal(await count(),0);
  await draft([{...staff,isTemplateSeed:true}]);
  await assert.rejects(publish([staff]),/real active professional/);
  await draft([staff]);
  await assert.rejects(publish([staff]),/active salon location/);
  await db.query('insert into public.branches values ($1,$2,$3,true)',[branch,owner,'Main']);
  await assert.rejects(publish([staff]),/valid working hours/);
  await db.query('insert into test_windows values ($1,$2,$3,15)',[owner,branch,staff.id]);
  await assert.rejects(publish([staff]),/valid working hours/);
  await db.exec('update test_windows set minutes=120');
  await draft([{...staff,assignedServices:[]}]);
  await assert.rejects(publish([staff]),/assign a real professional/);
  await draft([staff]);
  await assert.rejects(publish([staff],[service,{...service,id:'colour',name:'Colour'}]),/Colour/);
  await publish([staff]);
  assert.equal(await count(),1);
  await draft([]);
  await db.exec('update public.studioflow_websites set published_at=now()');
  assert.equal(await count(),1,'Existing published sites are not taken offline');
  await db.exec('update public.studioflow_websites set published_at=null');
  await assert.rejects(db.exec('update public.studioflow_websites set published_at=now()'),/real active professional/);
  console.log('PASS first-publish guard: demo, missing staff, missing location, unassigned service, insufficient shift, atomic rollback, valid publish and existing-site preservation');
} finally {
  await db.close();
}
