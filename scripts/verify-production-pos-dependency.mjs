// Offline PostgreSQL integration: never connects to or changes a real project.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const db=new PGlite();
const owner='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const customer='33333333-3333-4333-8333-333333333333';
const branch='44444444-4444-4444-8444-444444444444';
const branch2='55555555-5555-4555-8555-555555555555';
await db.exec(`
 create role anon nologin; create role authenticated nologin; create role service_role nologin;
 create schema auth; create schema studioflow_private; create schema studioflow_android_private;
 create table auth.users(id uuid primary key,email text,banned_until timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table public.studioflow_accounts(user_id uuid primary key,draft jsonb);
 create table public.studioflow_websites(owner_id uuid primary key,slug text unique,content jsonb,published_at timestamptz);
 create table public.branches(id uuid primary key default gen_random_uuid(),site_id uuid,name text,city text default '',address text default '',phone text default '',is_active boolean,operating_hours jsonb,created_at timestamptz default now(),updated_at timestamptz default now(),unique(site_id,name),unique(site_id,id));
 create table public.studioflow_staff_branch_schedules(site_id uuid,branch_id uuid,staff_id text,day_of_week text,starts_at time,ends_at time,is_active boolean,updated_at timestamptz default now(),unique(site_id,branch_id,staff_id,day_of_week));
 create table public.salons(id uuid primary key,organization_id uuid,slug text,is_active boolean,deleted_at timestamptz);
 create table public.organization_members(organization_id uuid,user_id uuid,role text,status text);
 create table public.salon_hours(salon_id uuid,day_of_week smallint,opens_at time,closes_at time,is_closed boolean);
 create table public.studioflow_services(owner_id uuid,service_id text,branch_ids uuid[]);
 create table public.studioflow_bookings(id uuid primary key default gen_random_uuid(),owner_id uuid,customer_id uuid,stylist_id text,starts_at timestamptz,ends_at timestamptz,status text,payload jsonb,created_at timestamptz default now(),hold_expires_at timestamptz,branch_id uuid);
 create table public.studioflow_android_requests(customer_id uuid,request_id uuid,fingerprint text,booking_id uuid,primary key(customer_id,request_id));
 create table public.studioflow_demo_bookings(id uuid primary key default gen_random_uuid(),customer_id uuid,owner_id uuid,request_id uuid,status text default 'confirmed',payload jsonb,created_at timestamptz default now(),unique(customer_id,request_id));
 alter table public.studioflow_demo_bookings enable row level security;
 grant select on public.studioflow_demo_bookings to authenticated;
 create policy demo_read_own on public.studioflow_demo_bookings for select to authenticated using(customer_id=auth.uid());
 alter table public.studioflow_bookings enable row level security;
 grant select on public.studioflow_bookings to anon,authenticated;
 create policy owner_or_customer on public.studioflow_bookings for select to authenticated using (owner_id=auth.uid() or customer_id=auth.uid());
 create function studioflow_private.service_catalogue_available_at_branch(p_owner uuid,p_services jsonb,p_branch uuid) returns boolean language sql stable security definer set search_path='' as $$
  select not exists(select 1 from public.studioflow_services s where s.owner_id=p_owner and p_services ? s.service_id and cardinality(s.branch_ids)>0 and (p_branch is null or not p_branch=any(s.branch_ids)))
 $$;
 create function studioflow_private.booking_staff_profiles(p_slug text,p_ids jsonb) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(s),'[]'::jsonb) from public.studioflow_websites w cross join lateral jsonb_array_elements(w.content->'stylists') s where w.slug=p_slug and p_ids ? (s->>'id')
 $$;
 create function studioflow_private.mens_service(s jsonb) returns boolean language sql immutable as $$ select coalesce(s->>'mensTemplateId'='mens_hair_studio',false) $$;
 create function studioflow_private.availability(p_slug text,p_service_id text,p_date date,p_stylist_id text) returns jsonb language plpgsql stable security definer set search_path='' as $$
 declare selected text:=nullif(current_setting('studioflow.branch_id',true),''); begin
 if selected is not null then return studioflow_private.branch_slots(p_slug,jsonb_build_array(p_service_id),p_date,p_stylist_id,selected::uuid); end if;
 return studioflow_private.availability_unbranched(p_slug,p_service_id,p_date,p_stylist_id); end $$;
 create function public.studioflow_available_slots(p_slug text,p_service_id text,p_date date,p_stylist_id text) returns jsonb language sql stable set search_path='' as $$select studioflow_private.availability(p_slug,p_service_id,p_date,p_stylist_id)$$;
 grant usage on schema public,auth,studioflow_private,studioflow_android_private to anon,authenticated;
 grant execute on function studioflow_private.availability(text,text,date,text) to anon,authenticated;
`);
// Pre-existing rows are indistinguishable from the old trigger's fabricated
// fallback, so the repair must preserve them without treating them as proof.
const legacyOwner='99999999-9999-4999-8999-999999999999',legacyBranch='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const legacyDays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=>({day,enabled:true,fromTime:'09:00',toTime:'12:00'}));
const legacyStaff=[{id:'unknown',name:'Unknown',status:'Available'}, {id:'personal',name:'Personal',status:'Available',schedule:legacyDays}];
const legacyContent={profile:{businessType:'barber'},services:[{id:'legacy-service',name:'Service',durationMinutes:30,price:100}],stylists:legacyStaff};
await db.query('insert into auth.users(id,email) values($1,$2)',[legacyOwner,'legacy@example.test']);
await db.query('insert into public.studioflow_accounts values($1,$2)',[legacyOwner,JSON.stringify({stylists:legacyStaff})]);
await db.query("insert into public.studioflow_websites values($1,'legacy-salon',$2,now())",[legacyOwner,JSON.stringify(legacyContent)]);
await db.query('insert into public.branches(id,site_id,name,is_active,operating_hours) values($1,$2,$3,true,$4)',[legacyBranch,legacyOwner,'Legacy',JSON.stringify(legacyDays)]);
await db.query("insert into public.studioflow_staff_branch_schedules(site_id,branch_id,staff_id,day_of_week,starts_at,ends_at,is_active) values($1,$2,'unknown','Saturday','11:00','12:00',true),($1,$2,'personal','Saturday','11:00','12:00',true)",[legacyOwner,legacyBranch]);
// Add a real booking trigger after installing the migration. The private
// functions and wrappers have the same security boundary as production.
const migration=readFileSync('supabase/migrations/20261127143001_booking_slot_availability_repair.sql','utf8');
await db.exec(migration);
await db.exec(migration); // re-applicable, no data changes
// Check ACLs immediately after the migration, before fixture-only grants.
for (const role of ['anon','authenticated']) {
 for (const signature of ['studioflow_private.booking_slots(text,jsonb,date,text,uuid)','studioflow_private.booking_bundle_window_allowed(text,jsonb,date,text,time)','studioflow_private.sync_branches_from_workspace()','studioflow_private.validate_studioflow_booking_branch()','studioflow_private.guard_booking_conflict()']) {
  assert.equal((await db.query('select has_function_privilege($1,$2,$3) allowed',[role,signature,'EXECUTE'])).rows[0].allowed,false,`${role} cannot execute ${signature}`);
 }
 for (const signature of ['public.studioflow_mens_slots(text,text,date,text,uuid)','public.studioflow_branch_specialists(text,text,uuid)']) {
  assert.equal((await db.query('select has_function_privilege($1,$2,$3) allowed',[role,signature,'EXECUTE'])).rows[0].allowed,true,`${role} can read ${signature}`);
 }
}
assert.equal((await db.query("select has_function_privilege('anon','public.studioflow_branch_demo_book(text,jsonb,date,text,text,text,text,uuid,uuid)','EXECUTE') allowed")).rows[0].allowed,false,'anonymous practice writes remain blocked');
assert.equal((await db.query("select has_function_privilege('authenticated','public.studioflow_branch_demo_book(text,jsonb,date,text,text,text,text,uuid,uuid)','EXECUTE') allowed")).rows[0].allowed,true,'authenticated practice writes use the guarded wrapper');
// Install the real pre-existing add-on wrapper, not a replacement test double.
const addonsSource=readFileSync('supabase/migrations/20261117130000_reconcile_template15_multiservice_booking.sql','utf8');
const addonsDefinition=addonsSource.match(/create or replace function studioflow_private\.book_with_addons\(p_slug text,p_request jsonb\)[\s\S]*?end \$\$;/)?.[0];
assert.ok(addonsDefinition,'existing add-on wrapper definition must be present');
await db.exec(addonsDefinition);
await db.exec(`
 create function public.studioflow_android_slots(p_slug text,p_services jsonb,p_date date,p_stylist text) returns jsonb language sql stable set search_path='' as $$select studioflow_android_private.slots(p_slug,p_services,p_date,p_stylist)$$;
 create function public.studioflow_branch_available_slots(p_slug text,p_service_id text,p_date date,p_stylist text,p_branch uuid) returns jsonb language sql stable set search_path='' as $$select studioflow_private.branch_slots(p_slug,jsonb_build_array(p_service_id),p_date,p_stylist,p_branch)$$;
 create function public.studioflow_branch_android_slots(p_slug text,p_services jsonb,p_date date,p_stylist text,p_branch uuid) returns jsonb language sql stable set search_path='' as $$select coalesce(jsonb_agg(x order by x->>'time'),'[]'::jsonb) from jsonb_array_elements(studioflow_private.branch_slots(p_slug,p_services,p_date,p_stylist,p_branch)) x where (x->>'available')::boolean$$;
 grant execute on function studioflow_private.branch_slots(text,jsonb,date,text,uuid),studioflow_android_private.slots(text,jsonb,date,text),public.studioflow_branch_specialists(text,text,uuid),public.studioflow_mens_slots(text,text,date,text,uuid) to anon,authenticated;
 create trigger booking_branch_guard before insert or update of branch_id,stylist_id,starts_at,ends_at on public.studioflow_bookings for each row execute function studioflow_private.validate_studioflow_booking_branch();
 create function public.test_branch_book(p_slug text,p_request jsonb) returns jsonb language plpgsql set search_path='' as $$ begin perform set_config('studioflow.branch_id',p_request->>'branchId',true); return studioflow_private.book(p_slug,p_request); end $$;
 create function public.test_android_book(p_slug text,p_services jsonb,p_date date,p_time text,p_stylist text,p_name text,p_phone text,p_instructions text,p_request uuid) returns jsonb language sql set search_path='' as $$select studioflow_android_private.book(p_slug,p_services,p_date,p_time,p_stylist,p_name,p_phone,p_instructions,p_request)$$;
 grant execute on function studioflow_private.book(text,jsonb),studioflow_android_private.book(text,jsonb,date,text,text,text,text,text,uuid) to authenticated;
`);
// Replace the fixture's thin slot wrappers with the actual checked-in public
// wrappers, and install the real branch/Android booking entry points. The
// synthetic private tables and auth/RLS setup above remain disposable.
const branchSource=readFileSync('supabase/migrations/20261114115141_studioflow_branch_android_slots.sql','utf8');
for(const name of ['studioflow_branch_available_slots','studioflow_branch_android_slots','studioflow_branch_book','studioflow_branch_android_book']){
 const definition=branchSource.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\$\\$;`,'i'))?.[0];
 assert.ok(definition,`${name} definition must exist`);await db.exec(definition);
}
const androidSource=readFileSync('supabase/migrations/20261122065342_branch_scope_private_booking_guards.sql','utf8');
for(const name of ['studioflow_android_slots','studioflow_android_book']){
 const definition=androidSource.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\$function\\$\\s*;`,'i'))?.[0];
 assert.ok(definition,`${name} definition must exist`);await db.exec(definition);
}
const bookWrapper=addonsSource.match(/create or replace function public\.studioflow_book\(p_slug text,p_request jsonb\)[\s\S]*?\$\$;/)?.[0];
assert.ok(bookWrapper,'public website booking wrapper must exist');await db.exec(bookWrapper);
const mensQuote=[...addonsSource.matchAll(/create or replace function public\.studioflow_mens_coupon_quote\(p_slug text,p_services jsonb,p_code text\)[\s\S]*?end \$\$;/g)].at(-1)?.[0];
assert.ok(mensQuote,'men’s coupon quote must exist');await db.exec(mensQuote);
await db.query('insert into auth.users(id,email) values($1,$2),($3,$4),($5,$6)',[owner,'owner@example.test',other,'other@example.test',customer,'customer@example.test']);
const services=[{id:'thread',name:'Threading',durationMinutes:25,price:300},{id:'shave',name:'Shave',durationMinutes:30,price:200},{id:'old',name:'Archived',durationMinutes:30,price:100,status:'archived'},{id:'invalid',name:'Invalid duration',durationMinutes:'oops',price:50}];
const days=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=>({day,enabled:true,fromTime:'09:00',toTime:'12:00'}));
const staff=[{id:'stale',name:'Minakshi',status:'Available',schedule:days,assignedServices:['removed-template-1','old']},{id:'restricted',name:'Ram',status:'Available',schedule:days,assignedServices:['shave','removed-template-2']},{id:'qualified',name:'Qualified',status:'Available',schedule:days,assignedServices:['thread','shave']}];
const content={profile:{businessName:'Test Salon',businessType:'barber',bookingRules:{leadHours:0}},services,stylists:staff};
await db.query('insert into public.studioflow_accounts values($1,$2),($3,$4)',[owner,JSON.stringify({stylists:staff,extras:{bookingLeadHours:0}}),other,JSON.stringify({stylists:staff})]);
await db.query("insert into public.studioflow_websites values($1,'salon-one',$2,now()),($3,'other-salon',$4,now())",[owner,JSON.stringify(content),other,JSON.stringify(content)]);
await db.query('insert into public.branches(id,site_id,name,is_active,operating_hours) values($1,$2,$3,true,$4)',[branch,owner,'Main',JSON.stringify(days)]);
const date=(await db.query("select ((now() at time zone 'Asia/Kolkata')::date+7+((6-extract(dow from (now() at time zone 'Asia/Kolkata')::date+7)::int+7)%7))::text d")).rows[0].d;
const get=async(sql,args)=> (await db.query(sql,args)).rows[0].data;
const branchWeb=(stylist='any',svc='thread')=>get('select public.studioflow_branch_available_slots($1,$2,$3,$4,$5) data',['salon-one',svc,date,stylist,branch]);
const branchApp=(stylist='any',ids=['thread'])=>get('select public.studioflow_branch_android_slots($1,$2,$3,$4,$5) data',['salon-one',JSON.stringify(ids),date,stylist,branch]);
const available=rows=>rows.filter(s=>s.available);

await db.exec(`
 alter table public.studioflow_bookings alter column customer_id set not null;
 alter table public.studioflow_bookings add column booking_source text not null default 'website' check(booking_source in ('website','app','whatsapp','manual'));
 alter table public.studioflow_bookings add column web_checkout_method text;
 create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}')$$;
 create table auth.mfa_factors(user_id uuid,status text);
 create table public.studioflow_mfa_recovery_codes(user_id uuid,consumed_at timestamptz);
 create schema studioflow_commercial;
 create table studioflow_commercial.test_entitlements(owner_id uuid primary key, feature_levels jsonb);
 create function studioflow_commercial.effective_entitlements(p_owner uuid) returns jsonb language sql stable as $$select jsonb_build_object('feature_levels',feature_levels) from studioflow_commercial.test_entitlements where owner_id=p_owner$$;
`);
const mfa=readFileSync('supabase/migrations/20261126143000_studioflow_mfa_recovery_codes.sql','utf8');
await db.exec(mfa.slice(mfa.indexOf('create or replace function studioflow_private.mfa_session_allowed()'),mfa.indexOf('grant execute on function studioflow_private.mfa_session_allowed() to authenticated;')+'grant execute on function studioflow_private.mfa_session_allowed() to authenticated;'.length));
const plan=readFileSync('supabase/migrations/20261204121000_nexora_plan_access.sql','utf8');
await db.exec(plan.slice(plan.indexOf('create function studioflow_commercial.assert_plan_feature'),plan.indexOf('create function studioflow_commercial.enforce_active_staff_limit')));
const payment=readFileSync('supabase/migrations/20261128120000_studioflow_web_checkout_advance_deposit.sql','utf8');
await db.exec(payment.slice(0,payment.indexOf('update public.studioflow_bookings')));

// Install both actual production customer push definitions and NOT NULL
// queues before applying the candidate. The old functions reject a guest POS
// insert; the repair must preserve genuine owner and known-customer alerts.
await db.exec(`
 alter table public.studioflow_bookings add column slot_revision integer not null default 1;
 create table public.studioflow_customer_preferences(customer_id uuid primary key,notifications_enabled boolean not null default true);
 create table public.studioflow_android_push_queue(customer_id uuid not null,booking_id uuid not null);
 create schema nexora_push_private;
 create table nexora_push_private.outbox(event_key text primary key,kind text,source_id uuid,recipient_id uuid not null,status_label text);
 create function nexora_push_private.owner_alerts_enabled(uuid,text) returns boolean language sql stable as $$select true$$;
`);
const androidPush=readFileSync('supabase/migrations/20261017105841_customer_account_settings.sql','utf8');
await db.exec(androidPush.slice(androidPush.indexOf('create or replace function studioflow_android_private.enqueue()')));
const nexoraPush=readFileSync('supabase/migrations/20261210120100_studioflow_booking_lifecycle_push.sql','utf8');
const pushStart=nexoraPush.indexOf('create or replace function nexora_push_private.enqueue()');
await db.exec(nexoraPush.slice(pushStart,nexoraPush.indexOf('$fn$;',pushStart)+5));
await db.exec(`
 create trigger studioflow_android_booking_push after insert or update of status on public.studioflow_bookings for each row execute function studioflow_android_private.enqueue();
 create trigger nexora_push_booking after insert or update on public.studioflow_bookings for each row execute function nexora_push_private.enqueue();
`);

const candidate=readFileSync('supabase/migrations/20261226074803_studioflow_owner_pos_dependency_repair.sql','utf8');
await db.exec(candidate);await db.exec(candidate);
const request={serviceId:'thread',stylistId:'qualified',date,time:'09:00',branchId:branch,clientName:'Guest Customer',clientPhone:'9876543210',collectMode:'deposit',posMethod:'cash'};
const rpc=r=>db.query('select public.studioflow_owner_walk_in($1::jsonb) data',[JSON.stringify(r)]);
await db.exec('set role anon');await assert.rejects(rpc(request),/permission denied/);await db.exec('reset role');
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[customer]);await db.exec('set role authenticated');await assert.rejects(rpc(request),/Publish your salon/);await db.exec('reset role');
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);await db.exec('set role authenticated');
await assert.rejects(rpc(request),/PLAN_FEATURE_UNAVAILABLE/);await db.exec('reset role');
await db.query("insert into studioflow_commercial.test_entitlements values($1,$2::jsonb)",[owner,JSON.stringify({pos:"included"})]);
await db.query("insert into auth.mfa_factors values($1,'verified')",[owner]);await db.exec('set role authenticated');await assert.rejects(rpc(request),/Verify your MFA/);await db.exec('reset role');
await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({aal:"aal2"})]);await db.exec("set role authenticated");
await assert.rejects(rpc({...request,branchId:branch2}),/unavailable/);
await assert.rejects(rpc({...request,posMethod:'none'}),/actually collected/);
await assert.rejects(rpc({...request,clientPhone:'12345'}),/valid 10-digit/);
const result=(await rpc({...request,servicePrice:1,amountPaid:999999})).rows[0].data;
assert.equal(result.amountPaid,75);assert.equal(result.servicePrice,300);assert.equal(result.paymentRecordStatus,'partial_paid');assert.equal(result.branchId,branch);
assert.equal(result.paymentStatus,'paid_deposit');assert.equal(result.paymentId,undefined);
await assert.rejects(rpc(request),/unavailable|booked/);
await db.exec('reset role');
const row=(await db.query('select customer_id,booking_source,total_amount::text,advance_paid::text,paid_amount::text,remaining_amount::text,payment_status from public.studioflow_bookings where id=$1',[result.id])).rows[0];
assert.deepEqual(row,{customer_id:null,booking_source:'manual',total_amount:'300.00',advance_paid:'75.00',paid_amount:'75.00',remaining_amount:'225.00',payment_status:'partial_paid'});

assert.equal((await db.query('select count(*)::int n from public.studioflow_android_push_queue')).rows[0].n,0,'guest POS must not enqueue a missing customer');
assert.deepEqual((await db.query('select kind,recipient_id from nexora_push_private.outbox')).rows,[{kind:'booking_created',recipient_id:owner}],'guest POS preserves the actual owner alert');

await assert.rejects(db.query("insert into public.studioflow_bookings(owner_id,customer_id,stylist_id,starts_at,ends_at,status,payload,booking_source,branch_id) values($1,null,'qualified',($2::date+time '09:00') at time zone 'Asia/Kolkata',($2::date+time '09:25') at time zone 'Asia/Kolkata','cancelled','{}','website',$3)",[owner,date,branch]),/guest_pos_only/);
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[customer]);await db.exec('set role authenticated');
assert.equal((await db.query('select id from public.studioflow_bookings')).rows.length,0,'unrelated customer cannot see manual guest ticket');
await db.exec('reset role');await db.exec(candidate);
assert.equal((await db.query('select count(*)::int n from public.studioflow_bookings')).rows[0].n,1);

const known=(await db.query("insert into public.studioflow_bookings(owner_id,customer_id,stylist_id,starts_at,ends_at,status,payload,booking_source,branch_id) values($1,$2,'qualified',($3::date+time '10:00') at time zone 'Asia/Kolkata',($3::date+time '10:25') at time zone 'Asia/Kolkata','confirmed','{}','website',$4) returning id",[owner,customer,date,branch])).rows[0];
assert.deepEqual((await db.query('select customer_id,booking_id from public.studioflow_android_push_queue')).rows,[{customer_id:customer,booking_id:known.id}]);
assert.equal((await db.query("select count(*)::int n from nexora_push_private.outbox where recipient_id=$1 and kind='booking_confirmed'",[customer])).rows[0].n,1,'known customer receives confirmation');

await db.query('update public.studioflow_bookings set slot_revision=2 where id=$1',[known.id]);
assert.equal((await db.query("select count(*)::int n from nexora_push_private.outbox where recipient_id=$1 and kind='booking_confirmed'",[customer])).rows[0].n,2,'known customer still receives revision-bound confirmation');
await db.query('update public.studioflow_bookings set slot_revision=2 where id=$1',[result.id]);
assert.equal((await db.query("select count(*)::int n from nexora_push_private.outbox where source_id=$1 and kind='booking_created'",[result.id])).rows[0].n,2,'customerless revision still preserves owner alert');
assert.equal((await db.query("select count(*)::int n from nexora_push_private.outbox where source_id=$1 and kind='booking_confirmed'",[result.id])).rows[0].n,0,'customerless revision cannot enqueue an unidentified recipient');

await db.query("insert into public.studioflow_customer_preferences values($1,false)",[customer]);
await db.query("update public.studioflow_bookings set status='completed' where id=$1",[known.id]);
assert.equal((await db.query('select count(*)::int n from public.studioflow_android_push_queue')).rows[0].n,1,'Android opt-out still honored');

console.log('PASS: real POS RPC with current slot engine, explicit owner MFA and plan checks, branch/price scope, duplicate slot rejection, structured manual payments, guest-only null identity and customer RLS; rerun preserved ticket.');await db.close();
