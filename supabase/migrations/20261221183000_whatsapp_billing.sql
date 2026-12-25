-- Prices are in paise. Overage charges retain four decimal places of a paise.
begin;
create table public.salon_plans (
 plan_key text primary key, price_paise integer not null, seats int not null,
 marketing int not null, utility int not null, ai int not null, flows text not null
);
insert into public.salon_plans values
 ('lite',83229,1,0,250,0,'Basic'),('grow',166556,2,500,1000,500,'Core'),
 ('standard',297500,5,2000,3000,2000,'Full'),('premium',694306,15,6000,10000,7500,'Custom');

create table public.whatsapp_feature_flags(
 plan_key text references public.salon_plans, feature text, primary key(plan_key,feature)
);
insert into public.whatsapp_feature_flags
select plan_key,unnest(array['campaign','confirmed','reminder','link','inbox']) from public.salon_plans
union all select plan_key,unnest(array['invoice','review','ai','sync']) from public.salon_plans where plan_key<>'lite'
union all select plan_key,unnest(array['rebook','birthday','anniversary','summary','balance','checkout','ads']) from public.salon_plans where plan_key in ('standard','premium')
union all select 'premium',unnest(array['branches','permissions','custom']);

-- One canonical, verified Razorpay term. Renewal/webhook retries never create another quota.
create view public.salon_subscriptions with (security_invoker=true) as
 select t.owner_id,t.id term_id,p.plan_key::text plan_key,t.starts_at,t.ends_at
 -- Pick the latest effective term BEFORE testing payment, price and expiry.
 -- A superseding unpaid/expired/refunded term must never reactivate an older quota.
 from (select distinct on(owner_id) * from studioflow_commercial.workspace_terms
       where starts_at<=now() order by owner_id,starts_at desc,id) t
 join studioflow_commercial.plan_versions p on p.id=t.plan_version_id
 join public.salon_plans s on s.plan_key=p.plan_key::text
 where p.billing_period::text='days_30' and t.starts_at<=now() and now()<t.ends_at
 and exists(select 1 from studioflow_commercial.subscription_payment_events e
   where e.owner_id=t.owner_id and e.workspace_term_id=t.id and e.entry_kind='capture'
   and e.verified_at is not null and e.currency='INR' and e.provider='razorpay' and e.amount_paise=p.price_paise and p.price_paise=s.price_paise)
 and not exists(select 1 from studioflow_commercial.subscription_payment_events e
   where e.workspace_term_id=t.id and e.entry_kind::text in ('refund','chargeback','reversal'))
;
revoke all on public.salon_subscriptions from public,authenticated,anon;
create table public.whatsapp_wallets(
 owner_id uuid primary key references auth.users, balance numeric(20,4) not null default 0 check(balance>=0),
 threshold integer not null default 0 check(threshold between 0 and 10000000),
 auto_topup boolean not null default false, amount integer not null default 0 check(amount between 0 and 10000000),
 mandate_ref text, last_attempt timestamptz, frozen boolean default false not null
);
create table public.wa_rates(
 kind text primary key check(kind in ('marketing','utility','ai')),
 base_paise numeric(12,4) check(base_paise>0 and base_paise<=100000),
 markup_bps integer not null default 0 check(markup_bps between 0 and 100000),
 updated_by uuid,updated_at timestamptz default now());
insert into public.wa_rates(kind) values('marketing'),('utility'),('ai');
create table public.whatsapp_usage_ledger(
 id bigint generated always as identity primary key,owner_id uuid not null references auth.users,
 term_id uuid not null,request_key text not null,feature text not null,kind text not null references public.wa_rates,
 included_quota_used integer not null check(included_quota_used in (0,1)),
 wallet_debited numeric(20,4) not null check(wallet_debited>=0),base_paise numeric,markup_bps int,
 status text not null default 'reserved',external_id text,created_at timestamptz default now(),
 released_at timestamptz,unique(owner_id,request_key),unique(owner_id,external_id),
 check((included_quota_used=1 and wallet_debited=0) or (included_quota_used=0 and wallet_debited>0))
);
create index wa_usage_term on public.whatsapp_usage_ledger(owner_id,term_id,kind) where released_at is null;
create table public.wa_status_audit(
 owner_id uuid not null,external_id text not null,status text not null,occurred_at timestamptz default now(),
 primary key(owner_id,external_id,status)
);
create table public.wa_topups(
 id uuid primary key default gen_random_uuid(),owner_id uuid not null references public.whatsapp_wallets,
 amount integer not null check(amount between 100 and 10000000),automatic boolean not null default false,
 reference text unique,checkout_url text,payment_id text unique,event_id text unique,
 status text not null default 'creating',created_at timestamptz default now(),credited_at timestamptz
);
create unique index wa_one_auto on public.wa_topups(owner_id) where automatic and status in ('creating','pending','check');
do $$ declare t text;begin
 foreach t in array array['salon_plans','whatsapp_feature_flags','whatsapp_wallets','wa_rates','whatsapp_usage_ledger','wa_status_audit','wa_topups'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 if t in ('whatsapp_wallets','whatsapp_usage_ledger','wa_topups','wa_status_audit') then
 execute format('create policy own_billing on public.%I for select to authenticated using(owner_id=(select auth.uid()))',t);
 execute format('grant select on public.%I to authenticated',t);
 if exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables) then
 execute format('alter publication supabase_realtime add table public.%I',t);
 end if;
 end if;
 end loop;
end $$;

create function public.wa_access(o uuid,f text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.salon_subscriptions s join public.whatsapp_feature_flags ff using(plan_key)
 where s.owner_id=o and ff.feature=f)
$$;
create function public.wa_reserve(o uuid,k text,f text) returns jsonb language plpgsql security definer set search_path='' as $$
declare sub public.salon_subscriptions; plan public.salon_plans; w public.whatsapp_wallets; r public.wa_rates;
 meter text; lim int; used int; cost numeric:=0; included int:=1;
begin
 if not public.wa_access(o,f) then return jsonb_build_object('ok',false,'action','upgrade','feature',f);end if;
 meter:=case when f='ai' then 'ai' when f in ('campaign','rebook','birthday','anniversary') then 'marketing'
 when f in ('confirmed','reminder','invoice','review','summary') then 'utility' end;
 if meter is null or coalesce(k,'')='' then raise exception 'Invalid meter request';end if;
 insert into public.whatsapp_wallets(owner_id) values(o) on conflict do nothing;
 select * into strict w from public.whatsapp_wallets where owner_id=o for update;
 select * into sub from public.salon_subscriptions where owner_id=o;
 if not found or not exists(select 1 from public.whatsapp_feature_flags
   where plan_key=sub.plan_key and feature=f) then
   return jsonb_build_object('ok',false,'action','upgrade');end if;
 if exists(select 1 from public.whatsapp_usage_ledger where owner_id=o and request_key=k) then
 return jsonb_build_object('ok',false,'action','duplicate');end if;
 select * into strict plan from public.salon_plans where plan_key=sub.plan_key;
 lim:=(to_jsonb(plan)->>meter)::int;
 select coalesce(sum(included_quota_used),0) into used from public.whatsapp_usage_ledger
 where owner_id=o and term_id=sub.term_id and kind=meter and released_at is null;
 if used>=lim then
 select * into strict r from public.wa_rates where kind=meter;
 if w.frozen or r.base_paise is null then return jsonb_build_object('ok',false,'action','upgrade','reason','wallet_unavailable');end if;
 cost:=ceil(r.base_paise*(10000+r.markup_bps))/10000;
 if w.balance<cost then return jsonb_build_object('ok',false,'action','top_up','required_paise',cost,'balance',w.balance,'meter',meter);end if;
 included:=0;
 update public.whatsapp_wallets set balance=balance-cost where owner_id=o;
 end if;
 insert into public.whatsapp_usage_ledger(owner_id,term_id,request_key,feature,kind,included_quota_used,wallet_debited,base_paise,markup_bps)
 values(o,sub.term_id,k,f,meter,included,cost,r.base_paise,r.markup_bps);
 return jsonb_build_object('ok',true,'included_quota_used',included,'wallet_debited',cost);
end $$;

create function public.wa_receipt(o uuid,k text,external text,stage text) returns boolean language plpgsql security definer set search_path='' as $$
declare u public.whatsapp_usage_ledger; ref text;
begin
 if stage not in ('accepted','delivered','read','failed','check') then raise exception 'Bad delivery state';end if;
 perform 1 from public.whatsapp_wallets where owner_id=o for update;
 select * into u from public.whatsapp_usage_ledger where owner_id=o and
 ((k is not null and request_key=k) or (k is null and external_id=external)) for update;
 if not found then
 if external is not null then insert into public.wa_status_audit(owner_id,external_id,status) values(o,external,stage) on conflict do nothing;end if;
 return false;end if;
 if u.external_id is not null and external is not null and external<>u.external_id then raise exception 'Provider mismatch';end if;
 ref:=coalesce(external,u.external_id,u.request_key);
 insert into public.wa_status_audit(owner_id,external_id,status) values(o,ref,stage) on conflict do nothing;
 if u.released_at is not null or u.status='read' or (u.status='delivered' and stage<>'read') then return true;end if;
 if external is not null and stage='accepted' then
 if exists(select 1 from public.wa_status_audit where owner_id=o and external_id=external and status='read') then stage:='read';
 elsif exists(select 1 from public.wa_status_audit where owner_id=o and external_id=external and status='delivered') then stage:='delivered';
 elsif exists(select 1 from public.wa_status_audit where owner_id=o and external_id=external and status='failed') then stage:='failed';end if;
 end if;
 update public.whatsapp_usage_ledger set external_id=coalesce(external,external_id),status=stage,
 released_at=case when stage='failed' then now() end where id=u.id;
 if stage='failed' and u.wallet_debited>0 then
 update public.whatsapp_wallets set balance=balance+u.wallet_debited where owner_id=o;
 end if;
 return true;
end $$;
create function public.wa_track_job() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.state in ('accepted','delivered','read','failed','check') then
 perform public.wa_receipt(new.owner_id,'job:'||new.id,new.external_id,new.state);
 -- A callback may arrive before the worker saves the provider ID.
 if new.state='accepted' then
   select status into new.state from public.whatsapp_usage_ledger
   where owner_id=new.owner_id and request_key='job:'||new.id;
   if not found then new.state:='check';end if;
 end if;
 end if;
 return new;
end $$;
create trigger wa_track_job before update of state on public.wa_jobs for each row execute function public.wa_track_job();

create function public.wa_credit(i uuid,ref text,pay text,evt text,paise int) returns boolean language plpgsql security definer set search_path='' as $$
declare t public.wa_topups;
begin
 select * into strict t from public.wa_topups where id=i for update;
 if t.amount is distinct from paise or t.reference is null or t.reference is distinct from ref or coalesce(pay,'')='' or coalesce(evt,'')='' then raise exception 'Payment mismatch';end if;
 if t.status='paid' and t.payment_id=pay then return false; end if;
 if t.status<>'pending' then raise exception 'Unexpected payment state'; end if;
 update public.wa_topups set status='paid',payment_id=pay,event_id=evt,credited_at=now() where id=i;
 update public.whatsapp_wallets set balance=balance+paise where owner_id=t.owner_id;
 return true;
end $$;

alter table public.wa_agents add column branch_id text, add column may_reply boolean not null default true;
alter table public.wa_ads add column branch_id text;
grant insert(branch_id,may_reply),update(branch_id,may_reply) on public.wa_agents to authenticated;
grant insert(branch_id) on public.wa_ads to authenticated;
create function public.wa_limit() returns trigger language plpgsql security definer set search_path='' as $$
declare seats_max int; o uuid:=new.owner_id; f text;
begin
 if tg_table_name='wa_agents' then
 -- Lock a row that exists for every auth tenant, even before Hub setup.
 -- The wallet is also the quota reservation mutex, so agent inserts and
 -- overage debits serialize on the same tenant row.
 insert into public.whatsapp_wallets(owner_id) values(o) on conflict do nothing;
 perform 1 from public.whatsapp_wallets where owner_id=o for update;
 select p.seats into seats_max from public.salon_subscriptions s join public.salon_plans p using(plan_key) where s.owner_id=o;
 if new.agent_id=o or (tg_op='INSERT' and 1+(select count(*) from public.wa_agents where owner_id=o)>=coalesce(seats_max,0)) then
 raise exception 'Agent limit reached. Upgrade your plan.' using detail='{"action":"upgrade","feature":"seats"}';end if;
 if not exists(select 1 from public.studioflow_staff_members m where m.owner_id=o and m.user_id=new.agent_id and m.is_active) then raise exception 'Choose an active salon staff member';end if;
 if (not new.may_reply or new.branch_id is not null) and not public.wa_access(o,'permissions') then raise exception 'Premium is required for custom team permissions';end if;
 elsif tg_table_name='wa_ads' then
 if not public.wa_access(o,'ads') then raise exception 'Upgrade to Standard for ads';end if;
 elsif tg_table_name='wa_campaigns' then
 if not public.wa_access(o,'campaign') then raise exception 'Active monthly subscription required';end if;
 return new;
 elsif tg_table_name='wa_payments' then
 if not public.wa_access(o,'sync') then return null;end if;
 return new;
 end if;
 if new.branch_id is not null and (not public.wa_access(o,'branches') or not exists(select 1 from public.branches b where b.site_id=o and b.id::text=new.branch_id and b.is_active)) then raise exception 'Select an active Premium branch';end if;
 return new;
end $$;
create trigger wa_limit_agents before insert or update on public.wa_agents for each row execute function public.wa_limit();
create trigger wa_limit_ads before insert on public.wa_ads for each row execute function public.wa_limit();
create trigger wa_limit_campaign before insert on public.wa_campaigns for each row execute function public.wa_limit();
create trigger wa_limit_sync before insert or update on public.wa_payments for each row execute function public.wa_limit();

create function public.wa_staff_access(o uuid,a uuid,p text,writing boolean) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.wa_agents x join public.wa_settings w using(owner_id)
 join public.salon_subscriptions sub using(owner_id) join public.salon_plans plan using(plan_key)
 join public.wa_threads t using(owner_id)
 where x.owner_id=o and x.agent_id=a and w.flags->>'inbox'='true' and t.phone=p
 and (not writing or x.may_reply) and (x.branch_id is null or sub.plan_key='premium')
 and (select count(*) from public.wa_agents where owner_id=o)<plan.seats
 and exists(select 1 from public.studioflow_staff_members m where m.user_id=a and m.owner_id=o and m.is_active)
 and (x.branch_id is null or (sub.plan_key='premium' and exists(select 1 from public.wa_ads ad
 join public.branches b on b.id::text=ad.branch_id and b.site_id=ad.owner_id and b.is_active
 where ad.owner_id=o and ad.meta_id=t.ad_id and ad.branch_id=x.branch_id))))
$$;
create function public.wa_desk(o uuid,p text,w boolean) returns boolean language sql stable security definer set search_path='' as $$
 select public.wa_staff_access(o,auth.uid(),p,w)
$$;
revoke all on function public.wa_desk(uuid,text,boolean) from public,anon;
grant execute on function public.wa_desk(uuid,text,boolean) to authenticated;
alter policy desk on public.wa_threads using(public.wa_desk(owner_id,phone,false));
alter policy desk_update on public.wa_threads using(public.wa_desk(owner_id,phone,true)) with check(public.wa_desk(owner_id,phone,true));
alter policy desk_read on public.wa_messages using(public.wa_desk(owner_id,phone,false));
alter policy desk_note on public.wa_messages with check(public.wa_desk(owner_id,phone,true));

create function public.wa_billing(o uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('plans',(select jsonb_agg(to_jsonb(p) order by price_paise) from public.salon_plans p),
 'subscription',(select to_jsonb(s) from public.salon_subscriptions s where owner_id=o),
 'features',coalesce((select jsonb_agg(f.feature) from public.whatsapp_feature_flags f join public.salon_subscriptions s using(plan_key) where owner_id=o),'[]'),
 'usage',coalesce((select jsonb_object_agg(kind,total) from
 (select kind,sum(included_quota_used) total from public.whatsapp_usage_ledger l join public.salon_subscriptions s using(owner_id,term_id)
 where owner_id=o and l.released_at is null group by kind) u),'{}'),
 'spent',(select coalesce(sum(wallet_debited),0) from public.whatsapp_usage_ledger l join public.salon_subscriptions s using(owner_id,term_id)
 where owner_id=o and l.released_at is null),
 'agents',1+(select count(*) from public.wa_agents where owner_id=o),
 'topups',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc) from (
 select id,amount,status,created_at,credited_at from public.wa_topups where owner_id=o order by created_at desc limit 20) t),'[]'),
 'rates',(select jsonb_agg(to_jsonb(r)-'updated_by' order by kind) from public.wa_rates r),
 'wallet',coalesce((select to_jsonb(w)-'mandate_ref' from public.whatsapp_wallets w where owner_id=o),'{}'),
 'branches',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name)) from public.branches where site_id=o and is_active and public.wa_access(o,'branches')),'[]'))
$$;

create function public.wa_auto_claim() returns setof public.wa_topups language plpgsql security definer set search_path='' as $$
begin
 return query with candidates as (
 select w.owner_id from public.whatsapp_wallets w where auto_topup and not frozen and balance<=threshold and amount>=100
 and mandate_ref is not null and public.wa_access(w.owner_id,'link')
 and (last_attempt is null or last_attempt<now()-interval '24 hours')
 and not exists(select 1 from public.wa_topups t where t.owner_id=w.owner_id and automatic and status in ('pending','creating','check'))
 order by last_attempt nulls first limit 5 for update skip locked
 ), due as (update public.whatsapp_wallets w set last_attempt=now() from candidates c where w.owner_id=c.owner_id returning w.owner_id,w.amount)
 insert into public.wa_topups(owner_id,amount,automatic) select owner_id,amount,true from due returning *;
end $$;
do $$ declare proc regprocedure;begin
 foreach proc in array array['public.wa_access(uuid,text)'::regprocedure,'public.wa_reserve(uuid,text,text)'::regprocedure,
 'public.wa_receipt(uuid,text,text,text)'::regprocedure,'public.wa_credit(uuid,text,text,text,integer)'::regprocedure,
 'public.wa_staff_access(uuid,uuid,text,boolean)'::regprocedure,'public.wa_billing(uuid)'::regprocedure,
 'public.wa_auto_claim()'::regprocedure,'public.wa_track_job()'::regprocedure,'public.wa_limit()'::regprocedure] loop
 execute format('revoke all on function %s from public,anon,authenticated',proc);
 execute format('grant execute on function %s to service_role',proc);
 end loop;
end $$;
commit;
