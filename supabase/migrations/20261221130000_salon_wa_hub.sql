-- One salon per owner, matching studioflow_websites. Provider credentials never enter public tables.
create table public.wa_settings (
 owner_id uuid primary key references auth.users on delete cascade,
 flags jsonb not null default '{}', rules jsonb not null default '{}',
 provider text not null default 'cloud' check(provider in ('cloud','aisensy'))
);
create table public.wa_agents (
 owner_id uuid references public.wa_settings on delete cascade,
 agent_id uuid references auth.users on delete cascade, primary key(owner_id,agent_id)
);
create table public.wa_contacts (
 owner_id uuid references public.wa_settings on delete cascade, phone text check(phone ~ '^91[6-9][0-9]{9}$'),
 name text not null, gender text default '', vip boolean default false, last_visit date, birthday date, anniversary date,
 points integer default 0, consent_at timestamptz, consent_source text, stopped boolean not null default false,
 primary key(owner_id,phone)
);
create table public.wa_templates (
 owner_id uuid references public.wa_settings on delete cascade, code text, locale text, body text not null,
 purpose text not null, approved boolean default false, provider_name text, provider text,
 primary key(owner_id,code), check(not approved or (provider_name is not null and provider in ('cloud','aisensy') and provider is not null))
);
create table public.wa_campaigns (
 owner_id uuid references public.wa_settings on delete cascade,id uuid default gen_random_uuid(),template text not null,
 segment text not null check(segment in ('All','VIP','Inactive','Female','Male')),run_at timestamptz not null,
 primary key(owner_id,id),foreign key(owner_id,template) references public.wa_templates
);
create table public.wa_jobs (
 owner_id uuid references public.wa_settings on delete cascade, id uuid primary key default gen_random_uuid(),
 dedupe text not null, phone text not null, module text not null, event text not null, template text,
 booking text, run_at timestamptz not null, args jsonb not null default '[]', state text not null default 'queued',
 external_id text, detail text, unique(owner_id,dedupe)
);
create index wa_due on public.wa_jobs(run_at) where state='queued';
create index wa_booking on public.wa_jobs(owner_id,booking);
create table public.wa_threads (
 owner_id uuid references public.wa_settings on delete cascade,phone text, human boolean default false, assigned uuid,
 ad_id text, touched timestamptz default now(),primary key(owner_id,phone),
 foreign key(owner_id,assigned) references public.wa_agents(owner_id,agent_id) on delete set null (assigned)
);
create table public.wa_messages (
 owner_id uuid, phone text,id bigint generated always as identity primary key, created_at timestamptz default now(),
 kind text not null, body text not null, author uuid default auth.uid(),
 foreign key(owner_id,phone) references public.wa_threads on delete cascade
);
create index wa_thread_history on public.wa_messages(owner_id,phone,created_at desc);
create table public.wa_payments (
 owner_id uuid references public.wa_settings on delete cascade,booking text,amount_paise bigint,status text,
 payment_id text,updated_at timestamptz default now(),primary key(owner_id,booking)
);
create table public.wa_ads (
 owner_id uuid references public.wa_settings on delete cascade,id uuid default gen_random_uuid(), copy text not null,
 locality text not null,radius_km integer check(radius_km between 1 and 50),daily_inr integer check(daily_inr>0),
 meta_id text,primary key(owner_id,id)
);
do $$
declare t text;
begin
 foreach t in array array['wa_settings','wa_agents','wa_contacts','wa_templates','wa_campaigns','wa_jobs','wa_threads','wa_messages','wa_payments','wa_ads'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon, authenticated, public',t);
 execute format('grant all on public.%I to service_role',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy own on public.%I for all to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()))',t);
 end loop;
 if exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables) then
 alter publication supabase_realtime add table public.wa_payments,public.wa_messages,public.wa_threads,public.wa_jobs;
 end if;
end $$;
grant insert,update on public.wa_settings to authenticated;
grant insert(owner_id,copy,locality,radius_km,daily_inr) on public.wa_ads to authenticated;
grant insert,delete on public.wa_agents to authenticated;
grant insert(owner_id,phone,name,gender,vip,last_visit,birthday,anniversary,points,consent_at,consent_source),
 update(owner_id,phone,name,gender,vip,last_visit,birthday,anniversary,points,consent_at,consent_source) on public.wa_contacts to authenticated;
grant insert(owner_id,template,segment,run_at) on public.wa_campaigns to authenticated;
grant update(human,assigned) on public.wa_threads to authenticated;
grant insert(owner_id,phone,body,kind) on public.wa_messages to authenticated;
create policy note_only on public.wa_messages as restrictive for insert to authenticated with check(kind='note' and length(body) between 1 and 2500);
create policy agent_self on public.wa_agents for select to authenticated using(agent_id=(select auth.uid()));
create function public.wa_agent(o uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.wa_agents a join public.wa_settings s using(owner_id)
 where a.owner_id=o and a.agent_id=auth.uid() and s.flags->>'inbox'='true')
$$;
revoke all on function public.wa_agent(uuid) from public,anon;
grant execute on function public.wa_agent(uuid) to authenticated;
create policy desk on public.wa_threads for select to authenticated using(public.wa_agent(owner_id));
create policy desk_update on public.wa_threads for update to authenticated using(public.wa_agent(owner_id)) with check(public.wa_agent(owner_id));
create policy desk_read on public.wa_messages for select to authenticated using(public.wa_agent(owner_id));
create policy desk_note on public.wa_messages for insert to authenticated with check(public.wa_agent(owner_id));

create function public.wa_seed() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 insert into public.wa_templates(owner_id,code,purpose,locale,body)
 select new.owner_id,p||'_'||l,p,l,case when l='hi' then hi else en end
 from (values
 ('festival','Celebrate with a festive salon offer. Reply BOOK for timings. Reply STOP to opt out.','त्योहार पर खास सैलून ऑफर। समय के लिए BOOK और संदेश रोकने के लिए STOP भेजें।'),
 ('combo','Ask for our haircut and spa combo. Reply BOOK or STOP to opt out.','हेयरकट और स्पा कॉम्बो के लिए BOOK या संदेश रोकने के लिए STOP भेजें।'),
 ('weekday','Ask about weekday savings. Reply BOOK or STOP to opt out.','सप्ताह के बीच की छूट के लिए BOOK या संदेश रोकने के लिए STOP भेजें।'),
 ('confirmed','Your booking is confirmed for {{1}}.','आपकी बुकिंग {{1}} के लिए पक्की है।'),
 ('reminder','Your appointment is at {{1}}. See you soon.','आपकी अपॉइंटमेंट {{1}} पर है।'),
 ('invoice','View your salon bill here {{1}}','अपना सैलून बिल यहाँ देखें {{1}}'),
 ('review','How was your visit? Leave a review here {{1}}','आपका अनुभव कैसा रहा? यहाँ समीक्षा दें {{1}}'),
 ('rebook','Time for your next visit? Reply BOOK or STOP to opt out.','फिर से बुकिंग के लिए BOOK या संदेश रोकने के लिए STOP भेजें।'),
 ('birthday','Happy birthday! Your coupon is {{1}}. Reply STOP to opt out.','जन्मदिन मुबारक! आपका कूपन {{1}} है। संदेश रोकने के लिए STOP भेजें।'),
 ('anniversary','Happy anniversary! Your coupon is {{1}}. Reply STOP to opt out.','सालगिरह मुबारक! आपका कूपन {{1}} है। संदेश रोकने के लिए STOP भेजें।'),
 ('summary','Today’s salon bookings: {{1}}.','आज सैलून में कुल बुकिंग {{1}} हैं।')
 ) v(p,en,hi) cross join (values('hi'),('en')) langs(l);
 return new;
end $$;
create trigger wa_seed after insert on public.wa_settings for each row execute function public.wa_seed();

create function public.wa_schedule() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if not exists(select 1 from public.wa_templates t join public.wa_settings s using(owner_id)
 where t.owner_id=new.owner_id and t.code=new.template and t.approved and t.provider=s.provider
 and t.purpose in ('festival','combo','weekday') and s.flags->>'broadcast'='true') then raise exception 'Enable broadcasts and select an approved template'; end if;
 insert into public.wa_jobs(owner_id,dedupe,phone,module,event,template,run_at)
 select owner_id,new.id::text||phone,phone,'broadcast','campaign',new.template,new.run_at from public.wa_contacts
 where owner_id=new.owner_id and consent_at<=now() and consent_source<>'' and not stopped and
 case new.segment when 'All' then true when 'VIP' then vip when 'Inactive' then last_visit<=current_date-30 else gender=new.segment end;
 if not found then raise exception 'No opted-in customers in this group'; end if;
 return new;
end $$;
create trigger wa_schedule after insert on public.wa_campaigns for each row execute function public.wa_schedule();
create function public.wa_booking_event() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare s wa_settings; p jsonb; dest text; at_time timestamptz; ev text; due timestamptz; arg text;
begin
 select * into s from wa_settings where owner_id=new.owner_id and flags->>'automation'='true';
 if not found then return new; end if;
 p:=new.payload::jsonb;
 dest:='91'||right(regexp_replace(p->>'clientPhone','[^0-9]','','g'),10);
 if new.status::text not in ('confirmed','completed') then
 update wa_jobs set state='cancelled' where owner_id=new.owner_id and booking=new.id::text and state='queued';
 return new; end if;
 if new.status::text='confirmed' then
 at_time:=((p->>'date')||' '||(p->>'time'))::timestamp at time zone 'Asia/Kolkata';
 if at_time is null then return new; end if;
 update wa_jobs set state='cancelled' where owner_id=new.owner_id and phone=dest and event='rebook' and state='queued';
 else
 update wa_jobs set state='cancelled' where owner_id=new.owner_id and booking=new.id::text and state='queued' and event in ('confirmed','reminder');
 end if;
 foreach ev in array (case when new.status::text='confirmed' then array['confirmed','reminder'] else array['invoice','review','rebook'] end) loop
 if s.rules->>ev is distinct from 'true' then continue; end if;
 -- The original WhatsApp checkout already emits the verified deposit receipt.
 if ev='confirmed' and to_jsonb(new)->>'booking_source'='whatsapp' then continue; end if;
 due:=case ev when 'reminder' then at_time-interval '2 hours' when 'review' then now()+interval '1 hour' when 'rebook' then now()+interval '30 days' else now() end;
 arg:=case ev when 'review' then s.rules->>'reviewUrl' when 'invoice' then p->>'invoiceUrl' when 'rebook' then null else (p->>'date')||' '||(p->>'time') end;
 if ev in ('review','invoice') and coalesce(arg,'') not like 'https://%' then continue; end if;
 if dest is null then continue; end if;
 insert into wa_jobs(owner_id,dedupe,phone,module,event,template,booking,run_at,args,state)
 values(s.owner_id,new.id::text||':'||ev,dest,'automation',ev,ev||'_'||coalesce(s.rules->>'language','en'),new.id::text,due,
 case when arg is null then '[]'::jsonb else jsonb_build_array(arg) end,case when due<now() then 'cancelled' else 'queued' end)
 on conflict(owner_id,dedupe) do update set run_at=excluded.run_at,args=excluded.args,phone=excluded.phone,state=excluded.state
 where wa_jobs.state in ('queued','cancelled') and excluded.event in ('confirmed','reminder');
 end loop;
 return new;
exception when others then raise warning 'WA event skipped %',sqlstate; return new;
end $$;
create trigger wa_booking_event after insert or update of status,payload on public.studioflow_bookings for each row execute function public.wa_booking_event();

-- Mirror the existing verified Razorpay ledger. Never accept amounts or booking status from a client.
create function public.wa_ledger() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 insert into wa_payments(owner_id,booking,amount_paise,status,payment_id)
 select b.owner_id,b.id::text,new.amount_paise,case when new.status='captured' then 'paid' else new.status::text end,new.payment_id
 from studioflow_bookings b join wa_settings s using(owner_id) where b.id=new.booking_id and s.flags->>'razorpay'='true'
 on conflict(owner_id,booking) do update set status=excluded.status,payment_id=excluded.payment_id,amount_paise=excluded.amount_paise,updated_at=now();
 return new;
exception when others then raise warning 'WA ledger mirror skipped %',sqlstate; return new;
end $$;
create trigger wa_ledger after insert or update on public.studioflow_payment_orders for each row execute function public.wa_ledger();

create function public.wa_capture() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare p text:=new.recipient_wa_id; msg text:=coalesce(new.metadata->>'text',new.metadata->>'message',''); lead text:=new.metadata->>'ad_id';
begin
 if not exists(select 1 from wa_settings where owner_id=new.owner_id) then return new; end if;
 if p ~ '^91[6-9][0-9]{9}$' and new.direction='inbound' and upper(trim(msg)) in ('STOP','END','QUIT','UNSUBSCRIBE') then
 insert into wa_contacts(owner_id,phone,name,stopped) values(new.owner_id,p,'Opted out',true)
 on conflict(owner_id,phone) do update set stopped=true,consent_at=null;
 update wa_jobs set state='cancelled' where owner_id=new.owner_id and phone=p and state='queued';
 end if;
 insert into wa_threads(owner_id,phone,ad_id,human) values(new.owner_id,p,lead,new.direction='inbound' and upper(trim(msg)) in ('HELP','HUMAN'))
 on conflict(owner_id,phone) do update set touched=now(),ad_id=coalesce(excluded.ad_id,wa_threads.ad_id),human=wa_threads.human or excluded.human;
 insert into wa_messages(owner_id,phone,kind,body) values(new.owner_id,p,new.direction,coalesce(nullif(msg,''),new.message_kind::text));
 return new;
end $$;
create trigger wa_capture after insert on public.salon_whatsapp_message_log for each row execute function public.wa_capture();

create function public.wa_claim() returns setof public.wa_jobs language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 insert into wa_jobs(owner_id,dedupe,phone,module,event,template,run_at,args)
 select s.owner_id,ev||c.phone||today::text,c.phone,'extras',ev,ev||'_'||coalesce(s.rules->>'language','en'),now(),jsonb_build_array(s.rules->>'coupon')
 from wa_settings s join wa_contacts c using(owner_id) cross join (values ('birthday'),('anniversary')) events(ev)
 where s.flags->>'extras'='true' and s.rules->>ev='true' and s.rules->>'coupon'<>'' and not c.stopped and c.consent_at<=now()
 and to_char(case ev when 'birthday' then c.birthday else c.anniversary end,'MMDD')=to_char(today,'MMDD')
 and (now() at time zone 'Asia/Kolkata')::time between '09:00' and '09:15' on conflict do nothing;
 insert into wa_jobs(owner_id,dedupe,phone,module,event,template,run_at,args)
 select s.owner_id,'summary'||today::text,s.rules->>'staffPhone','extras','summary','summary_'||coalesce(s.rules->>'language','en'),now(),
 jsonb_build_array((select count(*)::text from studioflow_bookings b where s.owner_id=b.owner_id and b.status='confirmed' and b.payload->>'date'=today::text))
 from wa_settings s where s.flags->>'extras'='true' and s.rules->>'summary'='true' and s.rules->>'staffPhone' ~ '^91[6-9][0-9]{9}$'
 and (now() at time zone 'Asia/Kolkata')::time between '08:00' and '08:15' on conflict do nothing;
 return query update wa_jobs j set state='sending' where j.id in (
 select q.id from wa_jobs q where q.state='queued' and q.run_at<=now() order by q.run_at limit 20 for update skip locked) returning j.*;
end $$;
revoke all on function public.wa_claim() from public,anon,authenticated;
grant execute on function public.wa_claim() to service_role;
revoke all on function public.wa_booking_event(),public.wa_ledger(),public.wa_schedule(),public.wa_seed(),public.wa_capture() from public,anon,authenticated;

create table public.wa_orders (
 id uuid primary key default gen_random_uuid(),owner_id uuid references public.wa_settings on delete cascade not null,
 phone text not null,kind text not null check(kind in ('Service','Membership','Product')),description text not null,
 amount_paise bigint not null check(amount_paise between 100 and 10000000),created_at timestamptz default now(),
 link_id text unique, url text, state text default 'creating',payment_id text unique,unique(owner_id,id)
);
alter table public.wa_orders enable row level security;
revoke all on public.wa_orders from public,anon,authenticated;
grant select on public.wa_orders to authenticated;
grant all on public.wa_orders to service_role;
create policy my_orders on public.wa_orders for select to authenticated using(owner_id=(select auth.uid()));
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables) then
 alter publication supabase_realtime add table public.wa_orders; end if;
end $$;
