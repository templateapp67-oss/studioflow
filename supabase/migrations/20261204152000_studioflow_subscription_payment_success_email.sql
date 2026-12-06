-- Queue subscription payment-success emails atomically with the verified capture.
-- Additive migration; apply only during an explicitly approved release window.

begin;

alter table public.studioflow_transactional_email_outbox
  drop constraint if exists studioflow_transactional_email_outbox_kind_check;
alter table public.studioflow_transactional_email_outbox
  add constraint studioflow_transactional_email_outbox_kind_check
  check (kind in ('booking_confirmation','booking_reminder','payment_receipt','subscription_payment_success'));

create table if not exists public.studioflow_subscription_payment_success_email_jobs (
  id uuid primary key default gen_random_uuid(),
  payment_id text not null unique check (payment_id ~ '^pay_[A-Za-z0-9]+$'),
  owner_id uuid not null,
  order_id text not null check (order_id ~ '^order_[A-Za-z0-9]+$'),
  status text not null default 'pending' check (status in ('pending','sending','sent','failed')),
  attempts integer not null default 0 check (attempts >= 0),
  retryable boolean not null default true,
  next_attempt_at timestamptz default now(),
  last_error_code text,
  resend_email_id text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists studioflow_subscription_payment_email_due_idx
  on public.studioflow_subscription_payment_success_email_jobs(next_attempt_at,created_at)
  where status in ('pending','failed','sending');

alter table public.studioflow_subscription_payment_success_email_jobs enable row level security;
revoke all on public.studioflow_subscription_payment_success_email_jobs from public,anon,authenticated;
grant all on public.studioflow_subscription_payment_success_email_jobs to service_role;

create or replace function studioflow_commercial.queue_subscription_payment_success_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order_id text;
begin
  if new.provider <> 'razorpay' or new.entry_kind <> 'capture' then
    return new;
  end if;

  select o.provider_order_id
    into v_order_id
    from studioflow_commercial.workspace_terms t
    join studioflow_commercial.subscription_orders o
      on o.owner_id = new.owner_id
     and t.request_key = 'subscription:' || o.provider_order_id
   where t.id = new.workspace_term_id
     and t.owner_id = new.owner_id
   limit 1;

  if v_order_id is null then
    raise exception 'SUBSCRIPTION_PAYMENT_EMAIL_ORDER_NOT_FOUND';
  end if;

  insert into public.studioflow_subscription_payment_success_email_jobs(
    payment_id,owner_id,order_id
  ) values (
    new.provider_reference,new.owner_id,v_order_id
  )
  on conflict(payment_id) do nothing;
  return new;
end;
$function$;

drop trigger if exists subscription_payment_success_email_enqueue
  on studioflow_commercial.subscription_payment_events;
create trigger subscription_payment_success_email_enqueue
  after insert on studioflow_commercial.subscription_payment_events
  for each row execute function studioflow_commercial.queue_subscription_payment_success_email();

create or replace function studioflow_commercial.get_subscription_payment_success_email_context(
  p_provider_payment_id text
) returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'owner_id',e.owner_id,
    'workspace_term_id',term.id,
    'provider_payment_id',e.provider_reference,
    'provider_order_id',o.provider_order_id,
    'amount_paise',e.amount_paise,
    'currency',e.currency,
    'payment_at',e.verified_at,
    'plan_key',plan.plan_key,
    'billing_period',plan.billing_period,
    'starts_at',term.starts_at,
    'ends_at',term.ends_at,
    'entitlements',plan.entitlements,
    'recipient_email',coalesce(
      nullif(lower(btrim(u.email)),''),
      nullif(lower(btrim(profile.email)),'')
    ),
    'recipient_name',coalesce(
      nullif(btrim(profile.full_name),''),
      nullif(btrim(profile.salon_name),''),
      nullif(btrim(billing.legal_name),''),
      'there'
    )
  )
  from studioflow_commercial.subscription_payment_events e
  join studioflow_commercial.workspace_terms term
    on term.id=e.workspace_term_id and term.owner_id=e.owner_id
  join studioflow_commercial.plan_versions plan
    on plan.id=term.plan_version_id
  join studioflow_commercial.subscription_orders o
    on o.owner_id=e.owner_id
   and o.provider_payment_id=e.provider_reference
   and o.workspace_term_id=term.id
   and o.status='captured'
  left join auth.users u on u.id=e.owner_id
  left join lateral (
    select p.full_name,p.salon_name,p.email
      from public.profiles p
     where p.user_id=e.owner_id or p.id=e.owner_id
     order by (p.user_id=e.owner_id) desc
     limit 1
  ) profile on true
  left join studioflow_commercial.billing_profiles billing
    on billing.owner_id=e.owner_id
  where e.provider='razorpay'
    and e.provider_reference=p_provider_payment_id
    and e.entry_kind='capture'
  limit 1
$function$;

create or replace function studioflow_commercial.get_subscription_invoice_email_document(
  p_provider_payment_id text
) returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'id',i.id,
    'invoice_number',i.invoice_number,
    'invoice_type',i.invoice_type,
    'owner_id',i.owner_id,
    'workspace_term_id',i.workspace_term_id,
    'environment',i.environment,
    'pdf_bucket',i.pdf_bucket,
    'pdf_storage_path',i.pdf_storage_path,
    'pdf_sha256',i.pdf_sha256,
    'issued_at',i.issued_at,
    'gross_paise',i.gross_paise,
    'taxable_paise',i.taxable_paise,
    'cgst_paise',i.cgst_paise,
    'sgst_paise',i.sgst_paise,
    'igst_paise',i.igst_paise,
    'tax_rate_bps',i.tax_rate_bps,
    'currency',i.currency
  )
  from studioflow_commercial.subscription_invoices i
  join studioflow_commercial.subscription_payment_events e on e.id=i.payment_event_id
  where e.provider='razorpay'
    and e.provider_reference=p_provider_payment_id
    and e.entry_kind='capture'
  limit 1
$function$;

create or replace function public.get_subscription_payment_success_email_context(
  p_provider_payment_id text
) returns jsonb language sql stable security invoker set search_path=''
as $function$
  select studioflow_commercial.get_subscription_payment_success_email_context(p_provider_payment_id)
$function$;

create or replace function public.get_subscription_invoice_email_document(
  p_provider_payment_id text
) returns jsonb language sql stable security invoker set search_path=''
as $function$
  select studioflow_commercial.get_subscription_invoice_email_document(p_provider_payment_id)
$function$;

create or replace function public.claim_subscription_payment_success_email_job(p_payment_id text)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_job public.studioflow_subscription_payment_success_email_jobs%rowtype;
begin
  update public.studioflow_subscription_payment_success_email_jobs
     set status='sending',attempts=attempts+1,retryable=false,
         next_attempt_at=null,last_error_code=null,updated_at=now()
   where payment_id=p_payment_id and attempts<12
     and created_at>now()-interval '14 days'
     and (
       (status='pending' and next_attempt_at<=now())
       or (status='failed' and retryable=true and next_attempt_at<=now())
       or (status='sending' and updated_at<now()-interval '2 minutes')
     )
   returning * into v_job;
  if found then return jsonb_build_object('claimed',true,'job',to_jsonb(v_job)); end if;
  select * into v_job from public.studioflow_subscription_payment_success_email_jobs where payment_id=p_payment_id;
  return jsonb_build_object('claimed',false,'duplicate',true,'status',coalesce(v_job.status,'unknown'));
end;
$function$;

create or replace function public.claim_subscription_payment_success_email_jobs(p_limit integer default 10)
returns setof public.studioflow_subscription_payment_success_email_jobs
language plpgsql security definer set search_path=''
as $function$
begin
  return query
  with due as (
    select id from public.studioflow_subscription_payment_success_email_jobs
     where attempts<12 and created_at>now()-interval '14 days'
       and (
         (status='pending' and next_attempt_at<=now())
         or (status='failed' and retryable=true and next_attempt_at<=now())
         or (status='sending' and updated_at<now()-interval '2 minutes')
       )
     order by next_attempt_at,created_at
     limit greatest(1,least(coalesce(p_limit,10),50))
     for update skip locked
  )
  update public.studioflow_subscription_payment_success_email_jobs j
     set status='sending',attempts=j.attempts+1,retryable=false,
         next_attempt_at=null,last_error_code=null,updated_at=now()
    from due where j.id=due.id
  returning j.*;
end;
$function$;

create or replace function public.finish_subscription_payment_success_email_job(
  p_payment_id text,p_success boolean,p_retryable boolean default false,
  p_error_code text default null,p_resend_email_id text default null
) returns boolean language plpgsql security definer set search_path=''
as $function$
begin
  update public.studioflow_subscription_payment_success_email_jobs
     set status=case when p_success then 'sent' else 'failed' end,
         sent_at=case when p_success then coalesce(sent_at,now()) else sent_at end,
         resend_email_id=coalesce(p_resend_email_id,resend_email_id),
         retryable=case when p_success then false
           else coalesce(p_retryable,false) and attempts<12 and created_at>now()-interval '14 days' end,
         next_attempt_at=case
           when not p_success and coalesce(p_retryable,false) and attempts<12
             and created_at>now()-interval '14 days'
           then now()+make_interval(secs=>least(21600,(60*power(2,greatest(attempts-1,0)))::integer))
           else null end,
         last_error_code=case when p_success then null else left(coalesce(p_error_code,'send_failed'),80) end,
         updated_at=now()
   where payment_id=p_payment_id and status='sending';
  return found;
end;
$function$;

create or replace function public.studioflow_email_claim(
  p_event_key text,p_kind text,p_recipient_email text,p_email_payload jsonb,
  p_booking_id uuid default null,p_payment_id text default null
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_id uuid; v_status text; v_retryable boolean;
begin
  if p_event_key is null or length(btrim(p_event_key))<1 or length(p_event_key)>200
     or p_kind is null
     or p_kind not in ('booking_confirmation','booking_reminder','payment_receipt','subscription_payment_success')
     or p_recipient_email is null
     or lower(btrim(p_recipient_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or p_email_payload is null
     or jsonb_typeof(p_email_payload) is distinct from 'object'
     or coalesce(length(btrim(p_email_payload->>'subject')),0)<1
     or coalesce(length(btrim(p_email_payload->>'html')),0)<1
     or coalesce(length(btrim(p_email_payload->>'text')),0)<1 then
    raise exception 'Invalid transactional email request' using errcode='22023';
  end if;

  if p_kind = 'subscription_payment_success' then
    if p_payment_id is null
       or p_payment_id !~ '^pay_[A-Za-z0-9]+$'
       or btrim(p_event_key) <> 'subscription-payment-success/' || p_payment_id then
      raise exception 'Subscription success email payment reference is invalid'
        using errcode='22023';
    end if;

    if jsonb_typeof(p_email_payload->'attachments') is distinct from 'array' then
      raise exception 'Subscription success email requires a private invoice PDF attachment'
        using errcode='22023';
    end if;
    if jsonb_array_length(p_email_payload->'attachments') <> 1 then
      raise exception 'Subscription success email requires exactly one invoice PDF attachment'
        using errcode='22023';
    end if;
    if p_email_payload #>> '{attachments,0,bucket}' is distinct from 'subscription-invoices'
       or p_email_payload #>> '{attachments,0,contentType}' is distinct from 'application/pdf'
       or coalesce(p_email_payload #>> '{attachments,0,path}','') !~ '^(live|test)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Z0-9._-]{1,120}[.]pdf$'
       or coalesce(p_email_payload #>> '{attachments,0,filename}','') !~* '^[A-Z0-9._-]{1,120}[.]pdf$' then
      raise exception 'Subscription success email attachment must be a scoped private invoice PDF'
        using errcode='22023';
    end if;
  end if;

  insert into public.studioflow_transactional_email_outbox(
    event_key,kind,recipient_email,email_payload,booking_id,payment_id
  ) values (
    btrim(p_event_key),p_kind,lower(btrim(p_recipient_email)),p_email_payload,p_booking_id,p_payment_id
  ) on conflict(event_key) do nothing;

  update public.studioflow_transactional_email_outbox
     set status='sending',attempts=attempts+1,retryable=false,
         next_attempt_at=null,last_error_code=null,updated_at=now()
   where event_key=btrim(p_event_key)
     and (
       (kind='subscription_payment_success' and attempts<12
        and created_at>now()-interval '23 hours')
       or (kind<>'subscription_payment_success' and attempts<5
        and created_at>now()-interval '23 hours')
     )
     and (
       status='pending'
       or (status='failed' and retryable and next_attempt_at<=now())
       or (status='sending' and updated_at<now()-interval '2 minutes')
     )
  returning id into v_id;

  if v_id is not null then return jsonb_build_object('claimed',true,'id',v_id); end if;
  select status,retryable into v_status,v_retryable
    from public.studioflow_transactional_email_outbox
   where event_key=btrim(p_event_key);
  return jsonb_build_object(
    'claimed',false,'duplicate',true,
    'status',coalesce(v_status,'unknown'),
    'retryable',coalesce(v_retryable,false)
  );
end;
$function$;

create or replace function public.studioflow_email_mark_failed(
  p_event_key text,p_error_code text,p_retryable boolean
) returns boolean
language plpgsql security definer set search_path=''
as $function$
begin
  update public.studioflow_transactional_email_outbox
     set status='failed',
         retryable=coalesce(p_retryable,false) and (
           (kind='subscription_payment_success' and attempts<12
            and created_at>now()-interval '23 hours')
           or (kind<>'subscription_payment_success' and attempts<5
            and created_at>now()-interval '23 hours')
         ),
         next_attempt_at=case
           when coalesce(p_retryable,false) and kind='subscription_payment_success'
             and attempts<12 and created_at>now()-interval '23 hours'
           then now()+make_interval(secs=>least(21600,(60*power(2,greatest(attempts-1,0)))::integer))
           when coalesce(p_retryable,false) and kind<>'subscription_payment_success'
             and attempts<5 and created_at>now()-interval '23 hours'
           then now()+make_interval(secs=>least(3600,(60*power(2,greatest(attempts-1,0)))::integer))
           else null end,
         last_error_code=left(coalesce(nullif(p_error_code,''),'send_failed'),80),
         updated_at=now()
   where event_key=btrim(p_event_key) and status='sending';
  return found;
end;
$function$;

create or replace function public.studioflow_email_claim_due(
  p_limit integer default 20
) returns setof public.studioflow_transactional_email_outbox
language plpgsql security definer set search_path=''
as $function$
begin
  return query
  with due as (
    select id
      from public.studioflow_transactional_email_outbox
     where (
       (kind='subscription_payment_success' and attempts<12
        and created_at>now()-interval '23 hours')
       or (kind<>'subscription_payment_success' and attempts<5
        and created_at>now()-interval '20 hours')
     )
       and (
         (status='failed' and retryable=true and next_attempt_at<=now())
         or (status='sending' and updated_at<now()-interval '2 minutes')
       )
     order by coalesce(next_attempt_at,updated_at),created_at
     limit greatest(1,least(coalesce(p_limit,20),100))
     for update skip locked
  )
  update public.studioflow_transactional_email_outbox o
     set status='sending',attempts=o.attempts+1,retryable=false,
         next_attempt_at=null,updated_at=now()
    from due where o.id=due.id
  returning o.*;
end;
$function$;

revoke all on function studioflow_commercial.get_subscription_payment_success_email_context(text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.get_subscription_invoice_email_document(text) from public,anon,authenticated,service_role;
revoke all on function public.get_subscription_payment_success_email_context(text) from public,anon,authenticated,service_role;
revoke all on function public.get_subscription_invoice_email_document(text) from public,anon,authenticated,service_role;
revoke all on function public.claim_subscription_payment_success_email_job(text) from public,anon,authenticated,service_role;
revoke all on function public.claim_subscription_payment_success_email_jobs(integer) from public,anon,authenticated,service_role;
revoke all on function public.finish_subscription_payment_success_email_job(text,boolean,boolean,text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.queue_subscription_payment_success_email() from public,anon,authenticated,service_role;
revoke all on function public.studioflow_email_claim(text,text,text,jsonb,uuid,text) from public,anon,authenticated,service_role;

grant execute on function studioflow_commercial.get_subscription_payment_success_email_context(text) to service_role;
grant execute on function studioflow_commercial.get_subscription_invoice_email_document(text) to service_role;
grant execute on function public.get_subscription_payment_success_email_context(text) to service_role;
grant execute on function public.get_subscription_invoice_email_document(text) to service_role;
grant execute on function public.claim_subscription_payment_success_email_job(text) to service_role;
grant execute on function public.claim_subscription_payment_success_email_jobs(integer) to service_role;
grant execute on function public.finish_subscription_payment_success_email_job(text,boolean,boolean,text,text) to service_role;
grant execute on function public.studioflow_email_claim(text,text,text,jsonb,uuid,text) to service_role;

commit;
