begin;

-- Append-only audit of explicit Test Mode mandate consent and provider setup.
-- No browser role can read or write this table; the verified owner Edge route
-- is the only customer-facing access path. This migration does not touch old
-- orders, payment history, subscription entitlements, or Cron schedules.
create table if not exists studioflow_commercial.razorpay_subscription_consents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  environment text not null check (environment='test'),
  plan_key text not null check (plan_key in ('lite','grow','standard','premium')),
  billing_period text not null check (billing_period in ('days_30','annual')),
  plan_version_id uuid not null references studioflow_commercial.plan_versions(id),
  policy_version_id uuid not null references studioflow_commercial.policy_versions(id),
  provider_plan_id text not null check (provider_plan_id ~ '^plan_[A-Za-z0-9]+$'),
  provider_subscription_id text check (provider_subscription_id is null or provider_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  amount_paise bigint not null check (amount_paise>0),
  currency text not null default 'INR' check (currency='INR'),
  request_key uuid not null,
  disclosure_version text not null check (length(btrim(disclosure_version)) between 1 and 100),
  consented_by uuid not null references auth.users(id),
  consented_at timestamptz not null default clock_timestamp(),
  consent_snapshot jsonb not null check (jsonb_typeof(consent_snapshot)='object'),
  status text not null default 'consented' check (status in (
    'consented','creating','reconciliation_required','created','authenticated','active',
'pending','halted','paused','resumed','cancel_scheduled','cancelled','completed','expired','failed'
  )),
  provider_status text,
  billing_period_start timestamptz,
  billing_period_end timestamptz,
  cancellation_requested_at timestamptz,
  cancellation_effective_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id,environment,request_key),
  unique(environment,provider_subscription_id),
  check (billing_period_end is null or billing_period_start is null or billing_period_end>billing_period_start),
  check (cancellation_effective_at is null or billing_period_end is null or cancellation_effective_at=billing_period_end)
);
create index if not exists razorpay_subscription_consents_owner_recent_idx
  on studioflow_commercial.razorpay_subscription_consents(owner_id,created_at desc);
create index if not exists razorpay_subscription_consents_status_idx
  on studioflow_commercial.razorpay_subscription_consents(status,updated_at);
create unique index if not exists razorpay_subscription_consents_one_open_per_owner_idx
  on studioflow_commercial.razorpay_subscription_consents(owner_id,environment)
  where status not in ('cancelled','completed','expired','failed');

create or replace function studioflow_commercial.guard_razorpay_subscription_consent_audit()
returns trigger language plpgsql set search_path = '' as $function$
begin
  if row(new.id,new.owner_id,new.environment,new.plan_key,new.billing_period,new.plan_version_id,
         new.policy_version_id,new.provider_plan_id,new.amount_paise,new.currency,new.request_key,
         new.disclosure_version,new.consented_by,new.consented_at,new.consent_snapshot)
     is distinct from
     row(old.id,old.owner_id,old.environment,old.plan_key,old.billing_period,old.plan_version_id,
         old.policy_version_id,old.provider_plan_id,old.amount_paise,old.currency,old.request_key,
         old.disclosure_version,old.consented_by,old.consented_at,old.consent_snapshot) then
    raise exception 'RECURRING_CONSENT_AUDIT_IMMUTABLE';
  end if;
  return new;
end;
$function$;
drop trigger if exists razorpay_subscription_consent_audit_guard
  on studioflow_commercial.razorpay_subscription_consents;
create trigger razorpay_subscription_consent_audit_guard
  before update on studioflow_commercial.razorpay_subscription_consents
  for each row execute function studioflow_commercial.guard_razorpay_subscription_consent_audit();
alter table studioflow_commercial.razorpay_subscription_consents enable row level security;
revoke all on studioflow_commercial.razorpay_subscription_consents from public,anon,authenticated,service_role;
grant all on studioflow_commercial.razorpay_subscription_consents to service_role;
drop policy if exists razorpay_subscription_consents_service_only on studioflow_commercial.razorpay_subscription_consents;
create policy razorpay_subscription_consents_service_only
  on studioflow_commercial.razorpay_subscription_consents
  for all to service_role using (true) with check (true);

create or replace function public.record_razorpay_subscription_consent(
  p_owner_id uuid,p_environment text,p_plan_key text,p_billing_period text,
  p_provider_plan_id text,p_amount_paise bigint,p_request_key uuid,
  p_disclosure_version text,p_consented boolean,p_consent_snapshot jsonb
) returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_plan studioflow_commercial.plan_versions%rowtype;
        v_policy studioflow_commercial.policy_versions%rowtype;
        v_consent studioflow_commercial.razorpay_subscription_consents%rowtype;
        v_duplicate boolean:=false;
begin
  if p_owner_id is null or p_environment is distinct from 'test'
     or p_plan_key not in ('lite','grow','standard','premium')
     or p_billing_period not in ('days_30','annual')
     or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$'
     or p_amount_paise is null or p_amount_paise<=0 or p_request_key is null
     or p_disclosure_version is null or length(btrim(p_disclosure_version)) not between 1 and 100
     or p_consented is distinct from true or p_consent_snapshot is null
     or jsonb_typeof(p_consent_snapshot) is distinct from 'object'
     or p_consent_snapshot->>'plan_key' is distinct from p_plan_key
     or p_consent_snapshot->>'interval' is distinct from (case when p_billing_period='annual' then 'annual' else 'monthly' end)
     or p_consent_snapshot->>'amount_paise' is distinct from p_amount_paise::text
     or p_consent_snapshot->>'currency' is distinct from 'INR'
     or p_consent_snapshot->>'renewal' is distinct from 'until_cancelled'
     or p_consent_snapshot->>'cancellation' is distinct from 'current_period_end'
     or p_consent_snapshot->>'proration' is distinct from 'none'
     or p_consent_snapshot->>'refund' is distinct from 'none'
     or p_consent_snapshot->>'payment_failure_policy' is distinct from 'razorpay_hosted_only_no_app_retry_or_grace' then
    raise exception 'INVALID_RECURRING_CONSENT';
  end if;
  select * into v_plan from studioflow_commercial.plan_versions
   where plan_key=p_plan_key and billing_period=p_billing_period
     and price_paise=p_amount_paise and currency='INR'
   order by version desc limit 1;
  if not found then raise exception 'RECURRING_PLAN_VERSION_MISMATCH'; end if;
  select * into v_policy from studioflow_commercial.policy_versions
   where policy_key='nexora_subscription' order by version desc limit 1;
  if not found then raise exception 'RECURRING_POLICY_VERSION_MISSING'; end if;
  if not exists(select 1 from public.studioflow_accounts where user_id=p_owner_id)
     or not exists(select 1 from auth.users where id=p_owner_id) then
    raise exception 'RECURRING_OWNER_NOT_FOUND';
  end if;
  if exists(select 1 from studioflow_commercial.razorpay_subscription_consents
      where owner_id=p_owner_id and environment='test' and request_key<>p_request_key
        and status not in ('cancelled','completed','expired','failed')) then
    raise exception 'RECURRING_SUBSCRIPTION_ALREADY_EXISTS';
  end if;

  insert into studioflow_commercial.razorpay_subscription_consents(
    owner_id,environment,plan_key,billing_period,plan_version_id,policy_version_id,
    provider_plan_id,amount_paise,request_key,disclosure_version,consented_by,consent_snapshot
  ) values (
    p_owner_id,'test',p_plan_key,p_billing_period,v_plan.id,v_policy.id,
    p_provider_plan_id,p_amount_paise,p_request_key,p_disclosure_version,p_owner_id,p_consent_snapshot
  ) on conflict(owner_id,environment,request_key) do nothing
  returning * into v_consent;
  if not found then
    v_duplicate:=true;
    select * into v_consent from studioflow_commercial.razorpay_subscription_consents
     where owner_id=p_owner_id and environment='test' and request_key=p_request_key for update;
    if v_consent.plan_key<>p_plan_key or v_consent.billing_period<>p_billing_period
       or v_consent.provider_plan_id<>p_provider_plan_id or v_consent.amount_paise<>p_amount_paise
       or v_consent.disclosure_version<>p_disclosure_version
       or v_consent.consent_snapshot<>p_consent_snapshot then
      raise exception 'RECURRING_CONSENT_IDEMPOTENCY_CONFLICT';
    end if;
  end if;
  return jsonb_build_object('consent_id',v_consent.id,'owner_id',v_consent.owner_id,
    'plan_version_id',v_consent.plan_version_id,'policy_version_id',v_consent.policy_version_id,
    'provider_subscription_id',v_consent.provider_subscription_id,'status',v_consent.status,
    'amount_paise',v_consent.amount_paise,'currency',v_consent.currency,
    'consented_at',v_consent.consented_at,'duplicate',v_duplicate);
end;
$function$;

create or replace function public.claim_razorpay_subscription_creation(p_consent_id uuid,p_owner_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_consent studioflow_commercial.razorpay_subscription_consents%rowtype;
begin
  if p_consent_id is null or p_owner_id is null then raise exception 'INVALID_RECURRING_CONSENT_CLAIM'; end if;
  select * into v_consent from studioflow_commercial.razorpay_subscription_consents
   where id=p_consent_id and owner_id=p_owner_id and environment='test' for update;
  if not found then raise exception 'RECURRING_CONSENT_NOT_FOUND'; end if;
  if v_consent.provider_subscription_id is not null then
    return jsonb_build_object('claimed',false,'existing',true,'status',v_consent.status,
      'provider_subscription_id',v_consent.provider_subscription_id);
  end if;
  if v_consent.status<>'consented' then
    return jsonb_build_object('claimed',false,'existing',false,'status',v_consent.status);
  end if;
  update studioflow_commercial.razorpay_subscription_consents
     set status='creating',updated_at=now() where id=v_consent.id returning * into v_consent;
  return jsonb_build_object('claimed',true,'existing',false,'status',v_consent.status,
    'consent_id',v_consent.id,'plan_version_id',v_consent.plan_version_id,
    'policy_version_id',v_consent.policy_version_id);
end;
$function$;

create or replace function public.complete_razorpay_subscription_creation(
  p_consent_id uuid,p_provider_subscription_id text,p_provider_plan_id text,
  p_provider_plan_amount_paise bigint,p_provider_status text,p_provider_updated_at timestamptz
) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_consent studioflow_commercial.razorpay_subscription_consents%rowtype;
        v_mapping jsonb;
begin
  if p_consent_id is null or p_provider_subscription_id is null
     or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
     or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$'
     or p_provider_status not in ('created','authenticated','active','pending','halted','paused','resumed','cancelled','completed')
     or p_provider_updated_at is null then raise exception 'INVALID_RECURRING_PROVIDER_SUBSCRIPTION'; end if;
  select * into v_consent from studioflow_commercial.razorpay_subscription_consents
   where id=p_consent_id and environment='test' for update;
  if not found then raise exception 'RECURRING_CONSENT_NOT_FOUND'; end if;
  if v_consent.provider_plan_id<>p_provider_plan_id or v_consent.amount_paise<>p_provider_plan_amount_paise
     or v_consent.status not in ('creating','created','authenticated','active','pending','halted','paused','cancel_scheduled') then
    raise exception 'RECURRING_PROVIDER_CONSENT_MISMATCH';
  end if;
  v_mapping:=public.register_razorpay_subscription_mapping(
    'test',p_provider_subscription_id,p_provider_plan_id,v_consent.owner_id,
    v_consent.plan_version_id,v_consent.policy_version_id,p_provider_plan_amount_paise,'INR'
  );
  update studioflow_commercial.razorpay_subscription_consents
     set provider_subscription_id=p_provider_subscription_id,
         provider_status=p_provider_status,
         status=case when p_provider_status in ('created','authenticated','active','pending','halted','paused','cancelled','completed') then p_provider_status else 'created' end,
         updated_at=now()
   where id=v_consent.id returning * into v_consent;
  return jsonb_build_object('consent_id',v_consent.id,'provider_subscription_id',v_consent.provider_subscription_id,
    'status',v_consent.status,'mapping',v_mapping);
end;
$function$;

create or replace function public.update_razorpay_subscription_consent_state(
  p_consent_id uuid,p_status text,p_provider_status text,
  p_period_start timestamptz,p_period_end timestamptz,
  p_cancellation_requested_at timestamptz default null,
  p_cancellation_effective_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_consent studioflow_commercial.razorpay_subscription_consents%rowtype;
begin
  if p_consent_id is null or p_status not in ('created','authenticated','active','pending','halted','paused','resumed','cancel_scheduled','cancelled','completed','expired','failed','reconciliation_required')
     or (p_period_start is not null and p_period_end is not null and p_period_end<=p_period_start)
     or (p_cancellation_effective_at is not null and p_period_end is distinct from p_cancellation_effective_at) then
    raise exception 'INVALID_RECURRING_CONSENT_STATE';
  end if;
  update studioflow_commercial.razorpay_subscription_consents
     set status=p_status,provider_status=left(p_provider_status,40),
         billing_period_start=p_period_start,billing_period_end=p_period_end,
         cancellation_requested_at=coalesce(p_cancellation_requested_at,cancellation_requested_at),
         cancellation_effective_at=coalesce(p_cancellation_effective_at,cancellation_effective_at),updated_at=now()
   where id=p_consent_id and environment='test' and status not in ('cancelled','completed','expired','failed')
   returning * into v_consent;
  if not found then
    select * into v_consent from studioflow_commercial.razorpay_subscription_consents
    where id=p_consent_id and environment='test';
    if not found then raise exception 'RECURRING_CONSENT_NOT_FOUND'; end if;
  end if;
  return jsonb_build_object('consent_id',v_consent.id,'status',v_consent.status,
    'provider_status',v_consent.provider_status,'billing_period_start',v_consent.billing_period_start,
    'billing_period_end',v_consent.billing_period_end,'cancellation_requested_at',v_consent.cancellation_requested_at,
    'cancellation_effective_at',v_consent.cancellation_effective_at);
end;
$function$;

create or replace function public.sync_razorpay_subscription_consent(
  p_environment text,p_provider_subscription_id text,p_provider_plan_id text,
  p_provider_status text,p_period_start timestamptz,p_period_end timestamptz,
  p_cancel_at_period_end boolean
) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_consent studioflow_commercial.razorpay_subscription_consents%rowtype;
        v_status text;
        v_cancel_effective timestamptz;
begin
  if p_environment is distinct from 'test' or p_provider_subscription_id is null
     or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
     or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$'
     or p_provider_status not in ('created','authenticated','active','pending','halted','paused','resumed','cancelled','completed')
     or (p_period_start is not null and p_period_end is not null and p_period_end<=p_period_start) then
    raise exception 'INVALID_RECURRING_WEBHOOK_CONSENT_STATE';
  end if;
  select * into v_consent from studioflow_commercial.razorpay_subscription_consents
   where environment='test' and provider_subscription_id=p_provider_subscription_id for update;
  if not found then return jsonb_build_object('matched',false); end if;
  if v_consent.provider_plan_id<>p_provider_plan_id then
    raise exception 'RECURRING_PROVIDER_CONSENT_MISMATCH';
  end if;
  -- A late webhook must not reopen a mandate after terminal cancellation.
  if v_consent.status not in ('cancelled','completed','expired','failed') then
    v_status:=case when p_provider_status='resumed' then 'active' else p_provider_status end;
    if p_cancel_at_period_end and v_status not in ('cancelled','completed') then
      v_status:='cancel_scheduled';
    elsif v_consent.status='cancel_scheduled' and v_status not in ('cancelled','completed') then
      v_status:='cancel_scheduled';
    end if;
    v_cancel_effective:=case when v_status='cancel_scheduled' then coalesce(p_period_end,v_consent.billing_period_end) else null end;
    update studioflow_commercial.razorpay_subscription_consents
       set status=v_status,provider_status=left(p_provider_status,40),
           billing_period_start=coalesce(p_period_start,billing_period_start),billing_period_end=coalesce(p_period_end,billing_period_end),
           cancellation_effective_at=v_cancel_effective,updated_at=now()
     where id=v_consent.id returning * into v_consent;
  end if;
  return jsonb_build_object('matched',true,'consent_id',v_consent.id,'status',v_consent.status,
    'billing_period_start',v_consent.billing_period_start,'billing_period_end',v_consent.billing_period_end,
    'cancellation_effective_at',v_consent.cancellation_effective_at);
end;
$function$;

create or replace function public.get_owner_razorpay_subscription_consents(p_owner_id uuid)
returns setof jsonb language sql stable security definer set search_path = '' as $function$
  select jsonb_build_object('consent_id',c.id,'plan_key',c.plan_key,'billing_period',c.billing_period,
    'amount_paise',c.amount_paise,'currency',c.currency,'provider_plan_id',c.provider_plan_id,'status',c.status,'provider_status',c.provider_status,
    'provider_subscription_id',c.provider_subscription_id,'consented_at',c.consented_at,'request_key',c.request_key,
    'billing_period_start',c.billing_period_start,'billing_period_end',c.billing_period_end,
    'cancellation_requested_at',c.cancellation_requested_at,'cancellation_effective_at',c.cancellation_effective_at)
  from studioflow_commercial.razorpay_subscription_consents c
  where c.owner_id=p_owner_id and c.environment='test'
  order by c.created_at desc limit 10;
$function$;

revoke all on function public.record_razorpay_subscription_consent(uuid,text,text,text,text,bigint,uuid,text,boolean,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.claim_razorpay_subscription_creation(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.complete_razorpay_subscription_creation(uuid,text,text,bigint,text,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.update_razorpay_subscription_consent_state(uuid,text,text,timestamptz,timestamptz,timestamptz,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.get_owner_razorpay_subscription_consents(uuid) from public,anon,authenticated,service_role;
revoke all on function public.sync_razorpay_subscription_consent(text,text,text,text,timestamptz,timestamptz,boolean) from public,anon,authenticated,service_role;
grant execute on function public.record_razorpay_subscription_consent(uuid,text,text,text,text,bigint,uuid,text,boolean,jsonb) to service_role;
grant execute on function public.claim_razorpay_subscription_creation(uuid,uuid) to service_role;
grant execute on function public.complete_razorpay_subscription_creation(uuid,text,text,bigint,text,timestamptz) to service_role;
grant execute on function public.update_razorpay_subscription_consent_state(uuid,text,text,timestamptz,timestamptz,timestamptz,timestamptz) to service_role;
grant execute on function public.get_owner_razorpay_subscription_consents(uuid) to service_role;
grant execute on function public.sync_razorpay_subscription_consent(text,text,text,text,timestamptz,timestamptz,boolean) to service_role;

commit;
