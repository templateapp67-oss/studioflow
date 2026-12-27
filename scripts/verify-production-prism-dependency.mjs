import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const owner='10000000-0000-4000-8000-000000000021',other='10000000-0000-4000-8000-000000000022',customer='10000000-0000-4000-8000-000000000023';
const db=new PGlite();
try{
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth;create schema storage;create schema studioflow_private;create schema studioflow_review_private;
 grant usage on schema auth to anon,authenticated;grant usage on schema studioflow_review_private to anon,authenticated;
 create table auth.users(id uuid primary key,banned_until timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table storage.objects(bucket_id text,name text);
 create table public.studioflow_accounts(user_id uuid primary key references auth.users(id),template_id text,draft jsonb,revision int,created_at timestamptz,updated_at timestamptz);
 create table public.studioflow_websites(owner_id uuid primary key references public.studioflow_accounts(user_id),slug text unique not null,content jsonb,published_at timestamptz);
 create table public.studioflow_bookings(id uuid primary key,owner_id uuid,customer_id uuid,status text);
 create table public.studioflow_enquiries(
 id uuid primary key default gen_random_uuid(),salon_id uuid not null references public.studioflow_accounts(user_id),
 name text not null check(char_length(btrim(name)) between 2 and 120),phone text not null check(char_length(regexp_replace(phone,'[^0-9]','','g')) between 7 and 15),
 email text not null default '' check(char_length(email)<=254),service_id text not null default '' check(char_length(service_id)<=120),service_name text not null default '' check(char_length(service_name)<=160),
 message text not null check(char_length(btrim(message)) between 5 and 2000),preferred_date date,status text not null default 'new' check(status in('new','read','replied','closed')),
 source text not null default 'website' check(source in('website','owner','other')),created_at timestamptz default now(),updated_at timestamptz default now());
 alter table public.studioflow_enquiries enable row level security; grant select on public.studioflow_enquiries to authenticated;
 create policy studioflow_enquiries_owner_read on public.studioflow_enquiries for select to authenticated using(salon_id=auth.uid());
 create table public.studioflow_reviews(id uuid primary key default gen_random_uuid(),owner_id uuid references public.studioflow_websites(owner_id),customer_id uuid references auth.users(id),name text,rating int,comment text,service_name text,image_url text,created_at timestamptz default now(),updated_at timestamptz default now(),unique(owner_id,customer_id));
 alter table public.studioflow_reviews enable row level security;grant select on public.studioflow_reviews to authenticated;
 create policy studioflow_review_read_own on public.studioflow_reviews for select to authenticated using(customer_id=auth.uid() or owner_id=auth.uid());
 `);
 await db.query('insert into auth.users(id) values($1),($2),($3)',[owner,other,customer]);
 await db.query("insert into public.studioflow_accounts(user_id,template_id) values($1,'hair_coloring'),($2,'hair_salon')",[owner,other]);
 await db.query(`insert into public.studioflow_websites values($1,'prism-a','{"profile":{"businessType":"hair_coloring","businessName":"Prism"}}',now()),($2,'other-b','{"profile":{"businessType":"hair_salon"}}',now())`,[owner,other]);
 await db.query("insert into public.studioflow_enquiries(salon_id,name,phone,message,source) values($1,'Legacy customer','9876543210','Keep old lead','owner')",[owner]);
 await db.query("insert into public.studioflow_reviews(owner_id,customer_id,name,rating,comment) values($1,$2,'Prior public',5,'Previously public review')",[other,customer]);
 const file=readdirSync('supabase/migrations').find(x=>x.endsWith('_studioflow_prism_dependency_repair.sql')); assert(file);
 const sql=readFileSync('supabase/migrations/'+file,'utf8');
 await db.exec(sql);
 await db.exec('set role anon');
 const lead=(await db.query("select public.studioflow_prism_enquire('prism-a','Guest Customer','9876543211','','','','',null,'template_10') as response")).rows[0].response;
 assert.equal(lead.status,'new');
 await assert.rejects(db.query("select public.studioflow_prism_enquire('other-b','Guest Customer','9876543211','','','','',null,'website')"),/not available/);
 await assert.rejects(db.query("select id from public.studioflow_newsletter_subscribers"),/permission denied/);
 const sub=(await db.query("select public.studioflow_prism_newsletter('prism-a','subscriber@example.test','Subscriber') as response")).rows[0].response;
 assert.equal(sub.subscribed,true);
 const again=(await db.query("select public.studioflow_prism_newsletter('prism-a','subscriber@example.test','Subscriber') as response")).rows[0].response;
 assert.equal(again.id,sub.id);
 const [{site}]=(await db.query("select public.studioflow_prism_site('prism-a') as site")).rows;
 assert.equal(site.found,true);
 assert.equal((await db.query("select public.studioflow_prism_site('other-b') as site")).rows[0].site.found,false);
 await db.exec('reset role; set role authenticated');
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[customer]);
 const [{review}]=(await db.query("select public.studioflow_submit_review('prism-a','Customer',5,'Great experience','',null) as review")).rows;
 assert.equal(review.ownReview.status,'pending');
 assert.equal(review.reviews.length,0);
 const reviewId=review.ownReview.id;
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[other]);
 assert.equal((await db.query('select id from public.studioflow_offers')).rows.length,0);
 assert.equal((await db.query('select id from public.studioflow_newsletter_subscribers')).rows.length,0);
 assert.equal((await db.query('select id from public.studioflow_enquiries')).rows.length,0);
 await assert.rejects(db.query("select public.studioflow_prism_moderate_review($1,'approved',null)",[reviewId]),/not found/);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
 assert.equal((await db.query("select public.studioflow_prism_moderate_review($1,'approved','Thank you') as review",[reviewId])).rows[0].review.status,'approved');
 await assert.rejects(db.query("update public.studioflow_reviews set status='rejected' where id=$1",[reviewId]),/permission denied/);
 await db.query("insert into public.studioflow_offers(salon_id,title,active) values($1,'Active offer',true)",[owner]);
 await db.exec('reset role');
 await db.exec(sql);
 const leads=(await db.query('select source,message from public.studioflow_enquiries order by source')).rows;
 assert.ok(leads.some(r=>r.source==='owner'&&r.message==='Keep old lead'));
 assert.ok(leads.some(r=>r.source==='website'&&r.message.includes('no additional message')));
 await db.exec('set role anon');await db.query("select set_config('request.jwt.claim.sub','',false)");
 const [{site:visible}]=(await db.query("select public.studioflow_prism_site('prism-a') as site")).rows;
 assert.equal(visible.reviews.length,1);assert.equal(visible.offers.length,1);
 assert.equal((await db.query("select public.studioflow_list_reviews('other-b') as review")).rows[0].review.reviews.length,1);
 console.log('PASS: forward Prism migration against live-shaped enquiry constraints, old leads preserved, validated public lead/newsletter, scoped moderation/visibility, owner-only offers and subscriber RLS, repeat-safe.');
}finally{await db.close();}
