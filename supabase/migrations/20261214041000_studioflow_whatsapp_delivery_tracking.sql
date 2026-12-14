begin;

create table if not exists public.studioflow_whatsapp_payment_receipt_jobs (
  booking_id uuid not null references public.studioflow_bookings(id) on delete cascade,
  payment_id text not null,
  status text not null default 'pending'
    check (status in ('pending','sending','accepted','review','skipped')),
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  last_error_code text,
  primary key (booking_id, payment_id)
);
alter table public.studioflow_whatsapp_payment_receipt_jobs enable row level security;
revoke all on public.studioflow_whatsapp_payment_receipt_jobs from public, anon, authenticated;
grant select, insert, update on public.studioflow_whatsapp_payment_receipt_jobs to service_role;
create index if not exists studioflow_whatsapp_payment_receipt_jobs_due
  on public.studioflow_whatsapp_payment_receipt_jobs (next_attempt_at)
  where status in ('pending','sending');

create or replace function studioflow_private.enqueue_whatsapp_payment_receipt()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.status = 'captured' and new.payment_link_id is not null and new.payment_id is not null
     and exists (
       select 1 from public.studioflow_bookings
       where id = new.booking_id and booking_source = 'whatsapp'
     ) then
    insert into public.studioflow_whatsapp_payment_receipt_jobs (booking_id,payment_id)
    values (new.booking_id,new.payment_id)
    on conflict (booking_id,payment_id) do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function studioflow_private.enqueue_whatsapp_payment_receipt()
  from public, anon, authenticated;
drop trigger if exists studioflow_whatsapp_payment_receipt on public.studioflow_payment_orders;
create trigger studioflow_whatsapp_payment_receipt
after insert or update of status, payment_id on public.studioflow_payment_orders
for each row execute function studioflow_private.enqueue_whatsapp_payment_receipt();

create or replace function public.studioflow_claim_whatsapp_payment_receipts()
returns setof public.studioflow_whatsapp_payment_receipt_jobs
language plpgsql security invoker set search_path = ''
as $function$
begin
  update public.studioflow_whatsapp_payment_receipt_jobs
  set status='review', last_error_code='ambiguous_worker_timeout'
  where status='sending' and next_attempt_at <= now();
  update public.studioflow_whatsapp_payment_receipt_jobs
  set status='review', last_error_code=coalesce(last_error_code,'receipt_expired')
  where status='pending' and (created_at <= now()-interval '23 hours' or attempts >= 8);
  return query
  with jobs as (
    select booking_id,payment_id from public.studioflow_whatsapp_payment_receipt_jobs
    where status='pending' and next_attempt_at <= now()
    order by next_attempt_at,created_at limit 6 for update skip locked
  )
  update public.studioflow_whatsapp_payment_receipt_jobs r
  set status='sending', attempts=r.attempts+1, next_attempt_at=now()+interval '5 minutes'
  from jobs where r.booking_id=jobs.booking_id and r.payment_id=jobs.payment_id
  returning r.*;
end;
$function$;
revoke all on function public.studioflow_claim_whatsapp_payment_receipts() from public, anon, authenticated;
grant execute on function public.studioflow_claim_whatsapp_payment_receipts() to service_role;

-- Keep platform template callbacks, including callbacks that arrive before the send response.
create table if not exists public.studioflow_whatsapp_provider_status (
  phone_number_id text not null check (phone_number_id ~ '^[0-9]+$'),
  provider_message_id text not null check (length(provider_message_id) between 1 and 200),
  status text not null check (status in ('sent','failed','delivered','read')),
  provider_error_code integer,
  updated_at timestamptz not null default now(),
  primary key (phone_number_id, provider_message_id)
);
alter table public.studioflow_whatsapp_provider_status enable row level security;
revoke all on public.studioflow_whatsapp_provider_status from public, anon, authenticated;
grant select, insert, update on public.studioflow_whatsapp_provider_status to service_role;

create or replace function public.studioflow_record_whatsapp_provider_status(
  p_phone_number_id text, p_message_id text, p_status text, p_error_code integer
) returns void language sql security invoker set search_path = ''
as $function$
  insert into public.studioflow_whatsapp_provider_status as previous
    (phone_number_id,provider_message_id,status,provider_error_code)
  values (p_phone_number_id,p_message_id,p_status,case when p_status='failed' then p_error_code end)
  on conflict (phone_number_id,provider_message_id) do update
    set status=excluded.status, provider_error_code=excluded.provider_error_code,updated_at=now()
    where array_position(array['sent','failed','delivered','read'],excluded.status) >
          array_position(array['sent','failed','delivered','read'],previous.status);
$function$;
revoke all on function public.studioflow_record_whatsapp_provider_status(text,text,text,integer)
  from public, anon, authenticated;
grant execute on function public.studioflow_record_whatsapp_provider_status(text,text,text,integer) to service_role;

-- Only known pre-send failures can be retried after the sender is repaired.
create or replace function public.studioflow_retry_unsent_whatsapp_receipt(p_booking_id uuid)
returns boolean language plpgsql security invoker set search_path = ''
as $function$
begin
  update public.studioflow_booking_receipts r
     set status='pending', attempts=0, next_attempt_at=now(), last_error_code=null
   where r.booking_id=p_booking_id and r.channel='whatsapp' and r.status='review'
     and r.provider_message_id is null and r.last_attempt_at is not null
     and r.last_error_code in ('whatsapp_provider_not_configured','test_recipient_not_allowlisted')
     and r.created_at>now()-interval '23 hours'
     and exists (
       select 1 from public.studioflow_bookings b
       where b.id=r.booking_id and b.status='confirmed' and b.starts_at>now()
     );
  return found;
end;
$function$;
revoke all on function public.studioflow_retry_unsent_whatsapp_receipt(uuid)
  from public, anon, authenticated;
grant execute on function public.studioflow_retry_unsent_whatsapp_receipt(uuid) to service_role;

create or replace function public.studioflow_welcome_worker_enabled()
returns boolean language sql security definer set search_path = ''
as $function$
  select coalesce((select enabled from nexora_welcome_private.worker_config where id), false);
$function$;
revoke all on function public.studioflow_welcome_worker_enabled() from public, anon, authenticated;
grant execute on function public.studioflow_welcome_worker_enabled() to service_role;

commit;
