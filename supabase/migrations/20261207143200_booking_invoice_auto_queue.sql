begin;

create table if not exists studioflow_commercial.booking_invoice_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  booking_id uuid not null references public.studioflow_bookings(id) on delete cascade,
  document_type text not null check (document_type in ('proforma','tax_invoice')),
  status text not null default 'pending' check (status in ('pending','processing','issued','skipped','failed')),
  attempts integer not null default 0 check (attempts between 0 and 5),
  run_after timestamptz not null default now(),
  claimed_at timestamptz,
  document_id uuid references studioflow_commercial.booking_invoice_documents(id),
  last_error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id,booking_id,document_type)
);

create index if not exists booking_invoice_jobs_claim_idx
  on studioflow_commercial.booking_invoice_jobs(status,run_after,created_at)
  where status in ('pending','failed');

alter table studioflow_commercial.booking_invoice_jobs enable row level security;
revoke all on studioflow_commercial.booking_invoice_jobs from public,anon,authenticated,service_role;
grant all on studioflow_commercial.booking_invoice_jobs to service_role;
drop policy if exists booking_invoice_jobs_service_access on studioflow_commercial.booking_invoice_jobs;
create policy booking_invoice_jobs_service_access
  on studioflow_commercial.booking_invoice_jobs
  for all to service_role using (true) with check (true);

create or replace function studioflow_commercial.enqueue_booking_invoice_job(
  p_owner_id uuid,p_booking_id uuid,p_document_type text
) returns uuid
language plpgsql security definer set search_path to ''
as $function$
declare v_id uuid;
begin
  if p_document_type not in ('proforma','tax_invoice') then
    raise exception 'INVALID_BOOKING_INVOICE_JOB_TYPE' using errcode='22023';
  end if;
  if exists(select 1 from studioflow_commercial.booking_invoice_documents d
    where d.owner_id=p_owner_id and d.booking_id=p_booking_id and d.document_type=p_document_type) then
    return null;
  end if;
  insert into studioflow_commercial.booking_invoice_jobs(owner_id,booking_id,document_type,status,attempts,run_after,updated_at)
  values(p_owner_id,p_booking_id,p_document_type,'pending',0,now(),now())
  on conflict(owner_id,booking_id,document_type) do update set
    status='pending',attempts=0,run_after=now(),claimed_at=null,last_error_code=null,updated_at=now()
  where studioflow_commercial.booking_invoice_jobs.status in ('failed','skipped')
  returning id into v_id;
  return v_id;
end;
$function$;

-- New bookings inherit global automation only from the time it was enabled;
-- existing bookings stay off until the owner opts in for that booking.
create or replace function studioflow_commercial.seed_booking_invoice_preference()
returns trigger
language plpgsql security definer set search_path to ''
as $function$
declare v_enabled boolean := false; v_document_type text;
begin
  select coalesce(s.auto_issue_enabled,false) into v_enabled
    from studioflow_commercial.booking_invoice_settings s where s.owner_id=new.owner_id;
  if not coalesce(v_enabled,false) then return new; end if;

  insert into studioflow_commercial.booking_invoice_preferences(owner_id,booking_id,auto_enabled,updated_at)
  values(new.owner_id,new.id,true,now())
  on conflict(owner_id,booking_id) do nothing;

  if new.status <> 'cancelled' then
    v_document_type := case when new.payment_status='paid_full' then 'tax_invoice' else 'proforma' end;
    perform studioflow_commercial.enqueue_booking_invoice_job(new.owner_id,new.id,v_document_type);
  end if;
  return new;
end;
$function$;

create or replace function studioflow_commercial.queue_verified_booking_tax_invoices()
returns trigger
language plpgsql security definer set search_path to ''
as $function$
declare v_booking record;
begin
  if new.tax_details_confirmed is distinct from true then return new; end if;
  if tg_op='UPDATE' then
    if old.tax_details_confirmed is true
       and old.tax_rate_bps is not distinct from new.tax_rate_bps
       and old.sac_code is not distinct from new.sac_code
       and old.tax_details_confirmed is not distinct from new.tax_details_confirmed then
      return new;
    end if;
  end if;

  for v_booking in
    select b.id
      from public.studioflow_bookings b
      join studioflow_commercial.booking_invoice_preferences p
        on p.owner_id=b.owner_id and p.booking_id=b.id and p.auto_enabled=true
     where b.owner_id=new.owner_id and b.payment_status='paid_full'
       and b.status<>'cancelled'
       and not exists (
         select 1 from studioflow_commercial.booking_invoice_documents d
          where d.owner_id=b.owner_id and d.booking_id=b.id and d.document_type='tax_invoice'
       )
  loop
    perform studioflow_commercial.enqueue_booking_invoice_job(new.owner_id,v_booking.id,'tax_invoice');
  end loop;
  return new;
end;
$function$;

drop trigger if exists studioflow_queue_verified_booking_tax_invoices
  on studioflow_commercial.booking_invoice_settings;
create trigger studioflow_queue_verified_booking_tax_invoices
after insert or update of tax_details_confirmed,tax_rate_bps,sac_code
on studioflow_commercial.booking_invoice_settings
for each row execute function studioflow_commercial.queue_verified_booking_tax_invoices();

create or replace function studioflow_commercial.queue_paid_booking_invoice()
returns trigger
language plpgsql security definer set search_path to ''
as $function$
declare v_auto boolean := false;
begin
  if new.payment_status='paid_full' and old.payment_status is distinct from new.payment_status then
    select coalesce(p.auto_enabled,false) into v_auto
      from studioflow_commercial.booking_invoice_preferences p
     where p.owner_id=new.owner_id and p.booking_id=new.id;
    if coalesce(v_auto,false) and new.status <> 'cancelled' then
      perform studioflow_commercial.enqueue_booking_invoice_job(new.owner_id,new.id,'tax_invoice');
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists studioflow_queue_paid_booking_invoice on public.studioflow_bookings;
create trigger studioflow_queue_paid_booking_invoice
after update of payment_status on public.studioflow_bookings
for each row execute function studioflow_commercial.queue_paid_booking_invoice();

-- Switching the global setting off disables existing booking overrides and
-- prevents pending jobs from issuing. Enabling it affects only future bookings.
create or replace function studioflow_commercial.sync_booking_invoice_global_setting()
returns trigger
language plpgsql security definer set search_path to ''
as $function$
begin
  if new.auto_issue_enabled is distinct from true then
    update studioflow_commercial.booking_invoice_preferences
       set auto_enabled=false,updated_at=now()
     where owner_id=new.owner_id and auto_enabled=true;
    update studioflow_commercial.booking_invoice_jobs
       set status='skipped',claimed_at=null,last_error_code='AUTO_INVOICE_DISABLED',updated_at=now()
     where owner_id=new.owner_id and status='pending';
  end if;
  return new;
end;
$function$;

drop trigger if exists studioflow_sync_booking_invoice_global_setting
  on studioflow_commercial.booking_invoice_settings;
create trigger studioflow_sync_booking_invoice_global_setting
after insert or update of auto_issue_enabled
on studioflow_commercial.booking_invoice_settings
for each row execute function studioflow_commercial.sync_booking_invoice_global_setting();

create or replace function studioflow_commercial.set_booking_invoice_auto(
  p_owner_id uuid, p_booking_id uuid, p_enabled boolean
) returns boolean
language plpgsql security definer set search_path to ''
as $function$
declare v_status text; v_type text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED' using errcode='42501';
  end if;
  select status,payment_status into v_status,v_type from public.studioflow_bookings
   where id=p_booking_id and owner_id=p_owner_id;
  if not found then raise exception 'BOOKING_NOT_FOUND' using errcode='P0002'; end if;

  insert into studioflow_commercial.booking_invoice_preferences(owner_id,booking_id,auto_enabled,updated_at)
  values(p_owner_id,p_booking_id,p_enabled,now())
  on conflict(owner_id,booking_id) do update set auto_enabled=excluded.auto_enabled,updated_at=now();

  if p_enabled and v_status <> 'cancelled' then
    perform studioflow_commercial.enqueue_booking_invoice_job(
      p_owner_id,p_booking_id,case when v_type='paid_full' then 'tax_invoice' else 'proforma' end
    );
  elsif not p_enabled then
    update studioflow_commercial.booking_invoice_jobs
       set status='skipped',claimed_at=null,last_error_code='AUTO_INVOICE_DISABLED',updated_at=now()
     where owner_id=p_owner_id and booking_id=p_booking_id and status='pending';
  end if;
  return true;
end;
$function$;

create or replace function studioflow_commercial.claim_booking_invoice_jobs(p_limit integer default 10)
returns setof studioflow_commercial.booking_invoice_jobs
language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED' using errcode='42501';
  end if;
  update studioflow_commercial.booking_invoice_jobs
     set status='pending',claimed_at=null,run_after=now(),updated_at=now()
   where status='processing' and claimed_at < now()-interval '5 minutes';

  return query
  with candidates as (
    select j.id from studioflow_commercial.booking_invoice_jobs j
     where j.status in ('pending','failed') and j.attempts < 5 and j.run_after <= now()
     order by j.run_after,j.created_at
     for update skip locked
     limit greatest(1,least(coalesce(p_limit,10),25))
  )
  update studioflow_commercial.booking_invoice_jobs j
     set status='processing',attempts=j.attempts+1,claimed_at=now(),updated_at=now()
    from candidates c where c.id=j.id
  returning j.*;
end;
$function$;

create or replace function studioflow_commercial.finish_booking_invoice_job(
  p_job_id uuid,p_status text,p_document_id uuid default null,p_error_code text default null
) returns boolean
language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED' using errcode='42501';
  end if;
  if p_status not in ('issued','skipped','failed') then
    raise exception 'INVALID_BOOKING_INVOICE_JOB_STATUS' using errcode='22023';
  end if;
  update studioflow_commercial.booking_invoice_jobs
     set status=case when p_status='failed' and attempts < 5 then 'pending' else p_status end,
         run_after=case when p_status='failed' and attempts < 5 then now()+make_interval(mins => least(30,attempts*5)) else run_after end,
         document_id=coalesce(p_document_id,document_id),
         last_error_code=case when p_status='failed' then left(coalesce(p_error_code,'INVOICE_JOB_FAILED'),80) else null end,
         claimed_at=null,updated_at=now()
   where id=p_job_id and status='processing';
  return found;
end;
$function$;

create or replace function public.studioflow_claim_booking_invoice_jobs(p_limit integer default 10)
returns setof studioflow_commercial.booking_invoice_jobs
language sql security invoker set search_path to ''
as $function$ select * from studioflow_commercial.claim_booking_invoice_jobs(p_limit) $function$;

create or replace function public.studioflow_finish_booking_invoice_job(
  p_job_id uuid,p_status text,p_document_id uuid default null,p_error_code text default null
) returns boolean
language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.finish_booking_invoice_job(p_job_id,p_status,p_document_id,p_error_code) $function$;

revoke all on function studioflow_commercial.enqueue_booking_invoice_job(uuid,uuid,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.seed_booking_invoice_preference() from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.queue_paid_booking_invoice() from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.queue_verified_booking_tax_invoices() from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.sync_booking_invoice_global_setting() from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.set_booking_invoice_auto(uuid,uuid,boolean) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.claim_booking_invoice_jobs(integer) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.finish_booking_invoice_job(uuid,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function studioflow_commercial.enqueue_booking_invoice_job(uuid,uuid,text) to service_role;
grant execute on function studioflow_commercial.set_booking_invoice_auto(uuid,uuid,boolean) to service_role;
grant execute on function studioflow_commercial.claim_booking_invoice_jobs(integer) to service_role;
grant execute on function studioflow_commercial.finish_booking_invoice_job(uuid,text,uuid,text) to service_role;

revoke all on function public.studioflow_set_booking_invoice_auto(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.studioflow_set_booking_invoice_auto(uuid,uuid,boolean) to service_role;
revoke all on function public.studioflow_claim_booking_invoice_jobs(integer) from public,anon,authenticated;
grant execute on function public.studioflow_claim_booking_invoice_jobs(integer) to service_role;
revoke all on function public.studioflow_finish_booking_invoice_job(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.studioflow_finish_booking_invoice_job(uuid,text,uuid,text) to service_role;

commit;
