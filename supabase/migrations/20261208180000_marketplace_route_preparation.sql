begin;
create table studioflow_commercial.route_linked_accounts (
 owner_id uuid not null references auth.users(id), environment text not null check(environment in ('test','live')),
 razorpay_linked_account_id text not null check(razorpay_linked_account_id ~ '^acc_[A-Za-z0-9]+$'),
 verification_status text not null default 'pending' check(verification_status in ('pending','verified','disabled')),
 kyc_verified boolean not null default false, verified_at timestamptz,
 primary key(owner_id,environment), unique(environment,razorpay_linked_account_id),
 check(verification_status <> 'verified' or (kyc_verified and verified_at is not null))
);
create table studioflow_commercial.route_transfer_jobs (
 booking_id uuid primary key references studioflow_commercial.booking_snapshots(booking_id),
 environment text not null check(environment in ('test','live')),
 payment_id text not null, recipient text not null, amount_paise bigint not null check(amount_paise>0),
 idempotency_key text not null unique, due_at timestamptz not null,
 status text not null default 'queued' check(status in ('queued','simulated','review_required','submitted','settled','reversed')),
 provider_transfer_id text unique, provider_settlement_id text, attempts integer not null default 0,
 updated_at timestamptz not null default now()
);
alter table studioflow_commercial.route_linked_accounts enable row level security;
alter table studioflow_commercial.route_transfer_jobs enable row level security;
revoke all on studioflow_commercial.route_linked_accounts,studioflow_commercial.route_transfer_jobs from public,anon,authenticated,service_role;
create function public.studioflow_prepare_route_simulation(p_limit integer default 10)
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 insert into studioflow_commercial.route_transfer_jobs(booking_id,environment,payment_id,recipient,amount_paise,idempotency_key,due_at)
 select s.booking_id,'test',p.payment_id,a.razorpay_linked_account_id,s.owner_advance_paise,
 'route-test-'||s.booking_id::text,
 ((date_trunc('day',now() at time zone 'Asia/Kolkata')+interval '22 hours') at time zone 'Asia/Kolkata')
 from studioflow_commercial.booking_snapshots s
 join public.studioflow_bookings b on b.id=s.booking_id
 join public.studioflow_payment_orders p on p.booking_id=s.booking_id
 join studioflow_commercial.route_linked_accounts a on a.owner_id=s.owner_id and a.environment='test'
 where s.marketplace_reference is not null and b.status='completed' and p.status='captured'
 and p.verified_at is not null and p.payment_id is not null and p.amount_paise=s.advance_paise
 and a.verification_status='verified' and a.kyc_verified and s.owner_advance_paise>0
 and coalesce(p.refunded_amount_paise,0)=0
 and not exists(select 1 from public.studioflow_refund_events r where r.order_id=p.order_id)
 and not exists(select 1 from studioflow_commercial.route_transfer_jobs j where j.booking_id=s.booking_id)
 order by s.created_at limit least(greatest(coalesce(p_limit,10),1),25)
 on conflict(booking_id) do nothing;
 update studioflow_commercial.route_transfer_jobs j set status='review_required',updated_at=now()
 where j.status in ('queued','simulated') and exists(select 1 from public.studioflow_payment_orders p
 where p.booking_id=j.booking_id and (p.status<>'captured' or coalesce(p.refunded_amount_paise,0)>0
 or exists(select 1 from public.studioflow_refund_events r where r.order_id=p.order_id)));
 update studioflow_commercial.route_transfer_jobs j set status='simulated',attempts=attempts+1,updated_at=now()
 where j.status='queued' and j.environment='test' and j.due_at<=now()
 and exists(select 1 from studioflow_commercial.booking_snapshots s join studioflow_commercial.route_linked_accounts a
 on a.owner_id=s.owner_id and a.environment='test' where s.booking_id=j.booking_id and a.verification_status='verified'
 and a.kyc_verified and a.razorpay_linked_account_id=j.recipient);
 get diagnostics n=row_count; return n;
end $$;
revoke all on function public.studioflow_prepare_route_simulation(integer) from public,anon,authenticated;
grant execute on function public.studioflow_prepare_route_simulation(integer) to service_role;
create function public.studioflow_owner_route_history()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc),'[]'::jsonb) from (
 select s.booking_id,s.created_at,s.owner_advance_paise,s.platform_advance_paise,
 coalesce(j.status,'not_queued') as transfer_status,j.environment,j.due_at,j.provider_settlement_id,
 b.status as booking_status,p.status as payment_status
 from studioflow_commercial.booking_snapshots s join public.studioflow_bookings b on b.id=s.booking_id
 join public.studioflow_payment_orders p on p.booking_id=s.booking_id
 left join studioflow_commercial.route_transfer_jobs j on j.booking_id=s.booking_id
 where s.owner_id=auth.uid() and s.marketplace_reference is not null order by s.created_at desc limit 100
 ) t
$$;
revoke all on function public.studioflow_owner_route_history() from public,anon;
grant execute on function public.studioflow_owner_route_history() to authenticated;
-- Public enrollment remains closed until a reviewed release explicitly reopens it.
create or replace function public.studioflow_request_marketplace_partner()
returns jsonb language plpgsql security definer set search_path='' as $route_enrollment$
begin
 if auth.uid() is null or public.studioflow_is_salon_owner(auth.uid()) is not true then
   raise exception 'WORKSPACE_ACCESS_DENIED' using errcode='42501';
 end if;
 raise exception 'MARKETPLACE_PARTNER_COMING_SOON';
end $route_enrollment$;
revoke all on function public.studioflow_request_marketplace_partner() from public,anon,authenticated;
grant execute on function public.studioflow_request_marketplace_partner() to authenticated;

commit;
