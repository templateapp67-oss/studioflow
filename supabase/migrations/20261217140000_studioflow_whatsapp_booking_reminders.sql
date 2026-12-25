-- One-hour WhatsApp appointment reminders for explicitly opted-in customers.
-- This is independent of booking receipts and the 24-hour email reminder.
-- The worker uses the salon's connected Meta sender and an approved template;
-- no WhatsApp credentials or worker token are provisioned by this migration.
-- The cron dispatch is a no-op until the owner provisions a Vault secret named
-- studioflow_booking_whatsapp_reminder_worker matching the Edge Function
-- secret STUDIOFLOW_BOOKING_WHATSAPP_REMINDER_WORKER_TOKEN.

begin;

-- Keep SQL-side validation identical for consent capture, queue creation, and
-- claiming. Numbers are stored as digits-only international E.164 values.
create or replace function studioflow_private.normalize_booking_whatsapp_phone(p_value text)
returns text
language plpgsql
immutable
set search_path = ''
as $function$
declare
  v_phone text := regexp_replace(coalesce(p_value, ''), '[^0-9]', '', 'g');
begin
  if length(v_phone) = 10 and v_phone ~ '^[6-9][0-9]{9}$' then
    return '91' || v_phone;
  elsif length(v_phone) = 12 and v_phone ~ '^91[6-9][0-9]{9}$' then
    return v_phone;
  elsif length(v_phone) between 11 and 15 and v_phone ~ '^[1-9][0-9]{10,14}$' then
    return v_phone;
  end if;
  return null;
end;
$function$;
revoke all on function studioflow_private.normalize_booking_whatsapp_phone(text)
  from public, anon, authenticated;

alter table public.studioflow_bookings
  add column if not exists whatsapp_reminder_opt_in boolean not null default false,
  add column if not exists whatsapp_reminder_consented_at timestamptz,
  add column if not exists whatsapp_reminder_consented_phone text;

comment on column public.studioflow_bookings.whatsapp_reminder_opt_in is
  'Booking-specific, explicit customer consent for one transactional WhatsApp reminder about this appointment. Not marketing or receipt consent.';
comment on column public.studioflow_bookings.whatsapp_reminder_consented_at is
  'Server timestamp when the signed-in customer explicitly opted in to this booking reminder.';
comment on column public.studioflow_bookings.whatsapp_reminder_consented_phone is
  'Canonical digits-only phone captured with reminder consent. Dispatch is suppressed if the booking phone later changes.';

-- Prevent owners/staff from creating or editing a customer's reminder consent
-- through direct table writes. The customer-owned SECURITY DEFINER RPC below is
-- the only browser-facing consent write and derives identity from auth.uid().
create or replace function studioflow_private.guard_booking_whatsapp_reminder_consent()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' and (
      new.whatsapp_reminder_opt_in
      or new.whatsapp_reminder_consented_at is not null
      or new.whatsapp_reminder_consented_phone is not null
    ) then
      raise exception 'Reminder consent must be recorded by the booking customer' using errcode = '42501';
    elsif tg_op = 'UPDATE' and (
      new.whatsapp_reminder_opt_in is distinct from old.whatsapp_reminder_opt_in
      or new.whatsapp_reminder_consented_at is distinct from old.whatsapp_reminder_consented_at
      or new.whatsapp_reminder_consented_phone is distinct from old.whatsapp_reminder_consented_phone
    ) then
      raise exception 'Reminder consent must be changed by the booking customer' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function studioflow_private.guard_booking_whatsapp_reminder_consent() from public, anon, authenticated;
drop trigger if exists studioflow_guard_booking_whatsapp_reminder_consent on public.studioflow_bookings;
create trigger studioflow_guard_booking_whatsapp_reminder_consent
  before insert or update of whatsapp_reminder_opt_in, whatsapp_reminder_consented_at,
    whatsapp_reminder_consented_phone on public.studioflow_bookings
  for each row execute function studioflow_private.guard_booking_whatsapp_reminder_consent();

create or replace function public.studioflow_save_booking_whatsapp_reminder_preference(
  p_booking uuid,
  p_opt_in boolean
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_booking public.studioflow_bookings;
  v_phone text;
begin
  if v_actor is null then
    raise exception 'Sign in is required' using errcode = '42501';
  end if;

  select * into v_booking
    from public.studioflow_bookings
   where id = p_booking and customer_id = v_actor
   for update;

  if v_booking.id is null then
    raise exception 'Booking not found for this account' using errcode = '42501';
  end if;
  -- Customers may withdraw consent at any time. Enabling is allowed for a
  -- future pending or confirmed appointment, so checkout confirmation cannot
  -- race the optional preference save and silently discard a valid opt-in.
  if coalesce(p_opt_in, false)
     and (v_booking.status not in ('pending','confirmed') or v_booking.starts_at <= now()) then
    raise exception 'Reminder consent can only be enabled for a future pending or confirmed booking'
      using errcode = '22023';
  end if;

  v_phone := studioflow_private.normalize_booking_whatsapp_phone(v_booking.payload->>'clientPhone');

  -- Invalid/missing WhatsApp details simply leave this optional channel off.
  -- They never prevent checkout from proceeding.
  update public.studioflow_bookings
     set whatsapp_reminder_opt_in = coalesce(p_opt_in, false) and v_phone is not null,
         whatsapp_reminder_consented_at = case
           when coalesce(p_opt_in, false) and v_phone is not null then now() else null end,
         whatsapp_reminder_consented_phone = case
           when coalesce(p_opt_in, false) and v_phone is not null then v_phone else null end
   where id = v_booking.id;

  return coalesce(p_opt_in, false) and v_phone is not null;
end;
$function$;
revoke all on function public.studioflow_save_booking_whatsapp_reminder_preference(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.studioflow_save_booking_whatsapp_reminder_preference(uuid, boolean)
  to authenticated;

create table if not exists public.studioflow_booking_whatsapp_reminders (
  booking_id uuid not null references public.studioflow_bookings(id) on delete cascade,
  owner_id uuid not null references public.studioflow_accounts(user_id) on delete cascade,
  revision integer not null check (revision > 0),
  event_key text not null unique,
  status text not null default 'pending'
    check (status in ('pending','sending','accepted','delivered','read','failed','review','skipped','cancelled')),
  due_at timestamptz not null,
  next_attempt_at timestamptz not null,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  retryable boolean not null default false,
  lease_until timestamptz,
  provider_message_id text unique,
  provider_http_status smallint check (provider_http_status between 100 and 599),
  last_attempt_at timestamptz,
  accepted_at timestamptz,
  last_error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (booking_id, revision)
);
alter table public.studioflow_booking_whatsapp_reminders enable row level security;
revoke all on public.studioflow_booking_whatsapp_reminders from public, anon, authenticated;
grant select, insert, update on public.studioflow_booking_whatsapp_reminders to service_role;
create index if not exists studioflow_booking_whatsapp_reminders_due_idx
  on public.studioflow_booking_whatsapp_reminders(next_attempt_at, due_at, created_at)
  where status in ('pending','failed');

comment on table public.studioflow_booking_whatsapp_reminders is
  'Private, revision-bound one-hour WhatsApp reminder queue. Service-role worker only; accepted messages are not recalled and ambiguous sends require review.';

create or replace function studioflow_private.schedule_booking_whatsapp_reminder()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_phone text;
  v_due timestamptz;
  v_event_key text;
  v_status text;
  v_error text;
begin
  begin
    if tg_op = 'UPDATE' and new.status is distinct from 'confirmed' then
      -- A cancellation, completion, or any future terminal state (including
      -- no-show) stops all unaccepted retries for this booking.
      update public.studioflow_booking_whatsapp_reminders
         set status = 'cancelled', retryable = false, lease_until = null,
             last_error_code = case when new.status = 'cancelled' then 'booking_cancelled'
                                    when new.status = 'completed' then 'booking_completed'
                                    else 'booking_not_confirmed' end,
             updated_at = now()
       where booking_id = new.id and status in ('pending','failed');
      return new;
    end if;

    if new.status is distinct from 'confirmed' then
      return new;
    end if;

    if tg_op = 'UPDATE' and old.slot_revision is distinct from new.slot_revision then
      -- A reschedule creates a fresh revision key below. Do not retry the old
      -- slot; preserve accepted/provider history as immutable audit records.
      update public.studioflow_booking_whatsapp_reminders
         set status = 'cancelled', retryable = false, lease_until = null,
             last_error_code = 'superseded_booking_revision', updated_at = now()
       where booking_id = new.id and revision <> new.slot_revision
         and status in ('pending','failed');
    end if;

    v_phone := studioflow_private.normalize_booking_whatsapp_phone(new.payload->>'clientPhone');

    v_due := greatest(new.starts_at - interval '1 hour', now());
    v_event_key := 'whatsapp-booking-reminder:' || new.id::text || ':r' || new.slot_revision::text;
    v_status := 'pending';
    v_error := null;

    if coalesce(new.payload->>'demo', 'false') = 'true' then
      v_status := 'skipped';
      v_error := 'demo_booking';
    elsif not coalesce(new.whatsapp_reminder_opt_in, false) then
      v_status := 'skipped';
      v_error := 'not_opted_in';
    elsif new.whatsapp_reminder_consented_at is null then
      v_status := 'skipped';
      v_error := 'missing_consent_record';
    elsif v_phone is null then
      v_status := 'skipped';
      v_error := 'missing_or_invalid_phone';
    elsif new.whatsapp_reminder_consented_phone is distinct from v_phone then
      v_status := 'skipped';
      v_error := 'consent_phone_mismatch';
    elsif new.starts_at <= now() then
      v_status := 'skipped';
      v_error := 'appointment_started';
    end if;

    -- If consent or contact details were disabled before dispatch, suppress the
    -- current revision without changing already accepted provider history.
    if v_status = 'skipped' then
      update public.studioflow_booking_whatsapp_reminders
         set status = 'skipped', retryable = false, lease_until = null,
             last_error_code = v_error, updated_at = now()
       where booking_id = new.id and revision = new.slot_revision
         and status in ('pending','failed');
    end if;

    insert into public.studioflow_booking_whatsapp_reminders
      (booking_id, owner_id, revision, event_key, status, due_at, next_attempt_at, last_error_code)
    values
      (new.id, new.owner_id, new.slot_revision, v_event_key, v_status, v_due, v_due, v_error)
    on conflict (booking_id, revision) do update
      set status = 'pending', due_at = excluded.due_at,
          next_attempt_at = excluded.next_attempt_at, retryable = false,
          lease_until = null, last_error_code = null, updated_at = now()
      where excluded.status = 'pending'
        and public.studioflow_booking_whatsapp_reminders.status = 'skipped'
        and public.studioflow_booking_whatsapp_reminders.last_error_code in
          ('not_opted_in','missing_consent_record','missing_or_invalid_phone','consent_phone_mismatch');
  exception when others then
    -- Never fail a reservation, payment confirmation, or lifecycle change over
    -- optional WhatsApp queue work. A warning contains no phone or token value.
    raise warning 'WhatsApp booking reminder enqueue failed (SQLSTATE %)', sqlstate;
  end;
  return new;
end;
$function$;
revoke all on function studioflow_private.schedule_booking_whatsapp_reminder() from public, anon, authenticated;
drop trigger if exists studioflow_schedule_booking_whatsapp_reminder on public.studioflow_bookings;
create trigger studioflow_schedule_booking_whatsapp_reminder
  after insert or update of status, starts_at, slot_revision, whatsapp_reminder_opt_in,
    whatsapp_reminder_consented_phone on public.studioflow_bookings
  for each row execute function studioflow_private.schedule_booking_whatsapp_reminder();

create or replace function public.studioflow_claim_booking_whatsapp_reminders(p_limit integer default 8)
returns setof public.studioflow_booking_whatsapp_reminders
language plpgsql
security definer
set search_path = ''
as $function$
begin
  -- Meta has no request idempotency key. If a worker dies after dispatch, mark
  -- its lease for review rather than blindly replaying an ambiguous send.
  update public.studioflow_booking_whatsapp_reminders
     set status = 'review', retryable = false, lease_until = null,
         last_error_code = 'ambiguous_worker_timeout', updated_at = now()
   where status = 'sending' and lease_until <= now();

  -- Never send a stale revision, a closed booking, or a reminder after its slot.
  update public.studioflow_booking_whatsapp_reminders as reminder
     set status = case
           when booking.status = 'confirmed' and booking.slot_revision = reminder.revision
             and booking.starts_at <= now() then 'skipped'
           when booking.status = 'confirmed' and booking.slot_revision = reminder.revision
             and booking.starts_at > now() and (
               not booking.whatsapp_reminder_opt_in
               or booking.whatsapp_reminder_consented_at is null
               or booking.whatsapp_reminder_consented_phone is null
               or booking.whatsapp_reminder_consented_phone is distinct from
                    studioflow_private.normalize_booking_whatsapp_phone(booking.payload->>'clientPhone')
               or coalesce(booking.payload->>'demo', 'false') = 'true'
             ) then 'skipped'
           else 'cancelled' end,
         retryable = false, lease_until = null,
         last_error_code = case
           when booking.status <> 'confirmed' then 'booking_not_confirmed'
           when booking.slot_revision <> reminder.revision then 'stale_booking_revision'
           when booking.starts_at <= now() then 'reminder_window_elapsed'
           when not booking.whatsapp_reminder_opt_in then 'not_opted_in'
           when booking.whatsapp_reminder_consented_at is null then 'missing_consent_record'
           when booking.whatsapp_reminder_consented_phone is null
             or booking.whatsapp_reminder_consented_phone is distinct from
                  studioflow_private.normalize_booking_whatsapp_phone(booking.payload->>'clientPhone')
             then 'consent_phone_mismatch'
           when coalesce(booking.payload->>'demo', 'false') = 'true' then 'demo_booking'
           else 'booking_not_current_or_eligible' end,
         updated_at = now()
    from public.studioflow_bookings as booking
   where reminder.booking_id = booking.id and reminder.owner_id = booking.owner_id
     and reminder.status in ('pending','failed')
     and (reminder.status = 'pending' or reminder.retryable)
     and (booking.status <> 'confirmed' or booking.slot_revision <> reminder.revision
          or booking.starts_at <= now() or not booking.whatsapp_reminder_opt_in
          or booking.whatsapp_reminder_consented_at is null
          or booking.whatsapp_reminder_consented_phone is null
          or booking.whatsapp_reminder_consented_phone is distinct from
               studioflow_private.normalize_booking_whatsapp_phone(booking.payload->>'clientPhone')
          or coalesce(booking.payload->>'demo', 'false') = 'true');

  return query
  with due as (
    select reminder.booking_id, reminder.revision
      from public.studioflow_booking_whatsapp_reminders as reminder
      join public.studioflow_bookings as booking
        on booking.id = reminder.booking_id and booking.owner_id = reminder.owner_id
     where reminder.status in ('pending','failed')
       and (reminder.status = 'pending' or reminder.retryable)
       and reminder.due_at <= now() and reminder.next_attempt_at <= now()
       and booking.status = 'confirmed' and booking.slot_revision = reminder.revision
       and booking.starts_at > now() and booking.whatsapp_reminder_opt_in
       and booking.whatsapp_reminder_consented_at is not null
       and booking.whatsapp_reminder_consented_phone is not null
       and booking.whatsapp_reminder_consented_phone =
             studioflow_private.normalize_booking_whatsapp_phone(booking.payload->>'clientPhone')
       and coalesce(booking.payload->>'demo', 'false') <> 'true'
     order by reminder.next_attempt_at, reminder.due_at, reminder.created_at
     limit greatest(1, least(coalesce(p_limit, 8), 20))
     for update of reminder skip locked
  )
  update public.studioflow_booking_whatsapp_reminders as reminder
     set status = 'sending', attempt_count = reminder.attempt_count + 1,
         retryable = false, next_attempt_at = now(),
         lease_until = now() + interval '2 minutes', last_attempt_at = now(),
         last_error_code = null, provider_http_status = null, updated_at = now()
    from due
   where reminder.booking_id = due.booking_id and reminder.revision = due.revision
  returning reminder.*;
end;
$function$;
revoke all on function public.studioflow_claim_booking_whatsapp_reminders(integer)
  from public, anon, authenticated;
grant execute on function public.studioflow_claim_booking_whatsapp_reminders(integer)
  to service_role;

create or replace function public.studioflow_finish_booking_whatsapp_reminder(
  p_booking uuid,
  p_revision integer,
  p_outcome text,
  p_error_code text default null,
  p_provider_message_id text default null,
  p_provider_http_status integer default null,
  p_retry_after_seconds integer default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_job public.studioflow_booking_whatsapp_reminders;
  v_booking public.studioflow_bookings;
  v_error text := left(regexp_replace(coalesce(nullif(p_error_code, ''), 'send_failed'), '[^A-Za-z0-9_:-]', '', 'g'), 80);
  v_delay integer;
begin
  if p_outcome not in ('accepted','retry','failed','review','skipped') then
    raise exception 'Invalid WhatsApp reminder outcome' using errcode = '22023';
  end if;
  if p_provider_http_status is not null and p_provider_http_status not between 100 and 599 then
    raise exception 'Invalid provider HTTP status' using errcode = '22023';
  end if;

  select * into v_job
    from public.studioflow_booking_whatsapp_reminders
   where booking_id = p_booking and revision = p_revision
   for update;
  if v_job.booking_id is null or v_job.status <> 'sending' then
    return false;
  end if;

  if p_outcome = 'accepted' then
    if p_provider_message_id is null or length(p_provider_message_id) not between 1 and 200 then
      update public.studioflow_booking_whatsapp_reminders
         set status = 'review', retryable = false, lease_until = null,
             last_error_code = 'provider_ack_missing', provider_http_status = p_provider_http_status,
             updated_at = now()
       where booking_id = p_booking and revision = p_revision and status = 'sending';
    else
      update public.studioflow_booking_whatsapp_reminders
         set status = 'accepted', retryable = false, lease_until = null,
             provider_message_id = p_provider_message_id, accepted_at = now(),
             last_error_code = null, provider_http_status = p_provider_http_status,
             updated_at = now()
       where booking_id = p_booking and revision = p_revision and status = 'sending';
    end if;
    return found;
  end if;

  if p_outcome = 'retry' then
    select * into v_booking from public.studioflow_bookings
     where id = p_booking and owner_id = v_job.owner_id;
    if v_booking.id is null or v_booking.status <> 'confirmed'
       or v_booking.slot_revision <> p_revision or v_booking.starts_at <= now()
       or not v_booking.whatsapp_reminder_opt_in
       or coalesce(v_booking.payload->>'demo', 'false') = 'true' then
      update public.studioflow_booking_whatsapp_reminders
         set status = 'cancelled', retryable = false, lease_until = null,
             last_error_code = 'booking_no_longer_eligible', provider_http_status = p_provider_http_status,
             updated_at = now()
       where booking_id = p_booking and revision = p_revision and status = 'sending';
    elsif v_job.attempt_count < 5 then
      v_delay := least(3600, (60 * power(2, greatest(v_job.attempt_count - 1, 0)))::integer);
      v_delay := greatest(v_delay, least(3600, greatest(coalesce(p_retry_after_seconds, 0), 0)));
      update public.studioflow_booking_whatsapp_reminders
         set status = 'failed', retryable = true, lease_until = null,
             next_attempt_at = now() + make_interval(secs => v_delay),
             last_error_code = v_error, provider_http_status = p_provider_http_status,
             updated_at = now()
       where booking_id = p_booking and revision = p_revision and status = 'sending';
    else
      update public.studioflow_booking_whatsapp_reminders
         set status = 'failed', retryable = false, lease_until = null,
             next_attempt_at = now(), last_error_code = 'retry_limit_reached',
             provider_http_status = p_provider_http_status, updated_at = now()
       where booking_id = p_booking and revision = p_revision and status = 'sending';
    end if;
    return found;
  end if;

  update public.studioflow_booking_whatsapp_reminders
     set status = case when p_outcome = 'review' then 'review'
                       when p_outcome = 'skipped' then 'skipped' else 'failed' end,
         retryable = false, lease_until = null, next_attempt_at = now(),
         last_error_code = v_error, provider_http_status = p_provider_http_status,
         updated_at = now()
   where booking_id = p_booking and revision = p_revision and status = 'sending';
  return found;
end;
$function$;
revoke all on function public.studioflow_finish_booking_whatsapp_reminder(
  uuid, integer, text, text, text, integer, integer
) from public, anon, authenticated;
grant execute on function public.studioflow_finish_booking_whatsapp_reminder(
  uuid, integer, text, text, text, integer, integer
) to service_role;

-- Idempotent scheduler. No worker secret is created or changed here, and
-- dispatch never sends HTTP until the owner provisions that Vault secret.
create or replace function studioflow_private.dispatch_booking_whatsapp_reminders()
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_token text;
  v_request_id bigint;
begin
  select decrypted_secret into v_token
    from vault.decrypted_secrets
   where name = 'studioflow_booking_whatsapp_reminder_worker'
   limit 1;
  if v_token is null or v_token !~ '^[a-f0-9]{64}$' then
    return null;
  end if;
  select net.http_post(
    url := 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-booking-whatsapp-reminder',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-studioflow-booking-whatsapp-reminder-token', v_token
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  ) into v_request_id;
  return v_request_id;
end;
$function$;
revoke all on function studioflow_private.dispatch_booking_whatsapp_reminders()
  from public, anon, authenticated;
grant execute on function studioflow_private.dispatch_booking_whatsapp_reminders()
  to service_role;

do $function$
begin
  perform cron.unschedule('studioflow-booking-whatsapp-reminder');
exception when others then
  null; -- no prior schedule exists yet
end;
$function$;
select cron.schedule('studioflow-booking-whatsapp-reminder', '*/1 * * * *',
  'select studioflow_private.dispatch_booking_whatsapp_reminders()');

notify pgrst, 'reload schema';
commit;
