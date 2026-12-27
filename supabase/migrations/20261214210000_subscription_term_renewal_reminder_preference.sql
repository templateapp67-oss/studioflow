begin;

-- Keep a mutable reminder choice on the exact append-only purchased term.
-- The existing account-wide notification settings remain an additional consent
-- and channel gate; this preference never creates a payment or mandate.
create table studioflow_commercial.workspace_settings (
  workspace_term_id uuid primary key,
  owner_id uuid not null,
  renewal_reminder_enabled boolean not null default true,
  reminder_days_before integer not null default 3 check (reminder_days_before = 3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_term_id, owner_id)
    references studioflow_commercial.workspace_terms(id, owner_id) on delete cascade
);
revoke all on table studioflow_commercial.workspace_settings
  from public, anon, authenticated, service_role;
insert into studioflow_commercial.workspace_settings(workspace_term_id, owner_id)
select id, owner_id from studioflow_commercial.workspace_terms
on conflict (workspace_term_id) do nothing;

create or replace function public.studioflow_owner_subscription_reminder(
  p_workspace_term_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  actor uuid := auth.uid();
  result jsonb;
begin
  if actor is null or not public.studioflow_is_salon_owner(actor) then
    raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'renewal_reminder_enabled', coalesce(settings.renewal_reminder_enabled, true),
    'reminder_days_before', coalesce(settings.reminder_days_before, 3)
  ) into result
    from studioflow_commercial.workspace_terms term
    left join studioflow_commercial.workspace_settings settings
      on settings.workspace_term_id = term.id and settings.owner_id = term.owner_id
   where term.id = p_workspace_term_id
     and term.owner_id = actor
     and term.starts_at <= now()
     and (term.ends_at is null or term.ends_at > now())
     and term.id = (
       select current_term.id
         from studioflow_commercial.workspace_terms current_term
        where current_term.owner_id = actor
          and current_term.starts_at <= now()
          and (current_term.ends_at is null or current_term.ends_at > now())
        order by current_term.starts_at desc, current_term.created_at desc
        limit 1
     );

  if result is null then
    raise exception 'ACTIVE_SUBSCRIPTION_TERM_NOT_FOUND' using errcode = 'P0002';
  end if;
  return result;
end;
$function$;

create or replace function public.studioflow_set_subscription_renewal_reminder(
  p_workspace_term_id uuid,
  p_enabled boolean
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  actor uuid := auth.uid();
  result jsonb;
begin
  if actor is null or not public.studioflow_is_salon_owner(actor) then
    raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'INVALID_RENEWAL_REMINDER_PREFERENCE';
  end if;

  if not exists (
    select 1 from studioflow_commercial.workspace_terms term
     where term.id = p_workspace_term_id
       and term.owner_id = actor
       and term.starts_at <= now()
       and (term.ends_at is null or term.ends_at > now())
       and term.id = (
         select current_term.id
           from studioflow_commercial.workspace_terms current_term
          where current_term.owner_id = actor
            and current_term.starts_at <= now()
            and (current_term.ends_at is null or current_term.ends_at > now())
          order by current_term.starts_at desc, current_term.created_at desc
          limit 1
       )
  ) then
    raise exception 'ACTIVE_SUBSCRIPTION_TERM_NOT_FOUND' using errcode = 'P0002';
  end if;

  insert into studioflow_commercial.workspace_settings(
    workspace_term_id, owner_id, renewal_reminder_enabled, reminder_days_before
  ) values (p_workspace_term_id, actor, p_enabled, 3)
  on conflict (workspace_term_id) do update
    set renewal_reminder_enabled = excluded.renewal_reminder_enabled,
        reminder_days_before = 3,
        updated_at = now()
  returning jsonb_build_object(
    'renewal_reminder_enabled', renewal_reminder_enabled,
    'reminder_days_before', reminder_days_before
  ) into result;

  return result;
end;
$function$;

create or replace function studioflow_private.initialize_subscription_term_reminder_setting()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  insert into studioflow_commercial.workspace_settings(workspace_term_id, owner_id)
  values (new.id, new.owner_id)
  on conflict (workspace_term_id) do nothing;
  return new;
end;
$function$;
revoke all on function studioflow_private.initialize_subscription_term_reminder_setting()
  from public, anon, authenticated, service_role;
drop trigger if exists aaa_subscription_term_reminder_default
  on studioflow_commercial.workspace_terms;
create trigger aaa_subscription_term_reminder_default
  after insert on studioflow_commercial.workspace_terms
  for each row execute function studioflow_private.initialize_subscription_term_reminder_setting();
grant execute on function studioflow_private.initialize_subscription_term_reminder_setting()
  to service_role, postgres;

create or replace function studioflow_private.sync_subscription_term_reminder_setting()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.renewal_reminder_enabled then
    perform studioflow_commercial.sync_subscription_reminder_jobs(new.owner_id, now());
  else
    update studioflow_commercial.subscription_notification_queue
       set status = 'suppressed', last_error = 'subscription_term_reminder_disabled'
     where workspace_term_id = new.workspace_term_id
       and owner_id = new.owner_id
       and notice_type = 'subscription_expiring_3_days'
       and channel = 'in_app'
       and status in ('pending', 'failed', 'processing');
  end if;
  return new;
end;
$function$;
revoke all on function studioflow_private.sync_subscription_term_reminder_setting()
  from public, anon, authenticated, service_role;
drop trigger if exists subscription_term_reminder_setting_sync
  on studioflow_commercial.workspace_settings;
create trigger subscription_term_reminder_setting_sync
  after insert or update of renewal_reminder_enabled, reminder_days_before
  on studioflow_commercial.workspace_settings
  for each row execute function studioflow_private.sync_subscription_term_reminder_setting();
grant execute on function studioflow_private.sync_subscription_term_reminder_setting()
  to service_role, postgres;

-- Account-wide opt-out and the only enabled channel remain authoritative even
-- if the term-level preference is on. Filter scheduler upserts for a disabled
-- term so no pending 3-day notice can be resurrected by a later global update.
create or replace function studioflow_private.enforce_term_reminder_job_preference()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.notice_type in (
    'subscription_expiring_30_days', 'subscription_expiring_7_days',
    'subscription_expiring_1_day', 'subscription_due_today'
  ) then
    new.status := 'suppressed';
    new.last_error := 'replaced_by_three_day_term_reminder';
  elsif new.notice_type = 'subscription_expiring_3_days' and exists (
    select 1 from studioflow_commercial.workspace_settings settings
     where settings.owner_id = new.owner_id
       and settings.workspace_term_id = new.workspace_term_id
       and not settings.renewal_reminder_enabled
  ) then
    new.status := 'suppressed';
    new.last_error := 'subscription_term_reminder_disabled';
  end if;
  return new;
end;
$function$;
revoke all on function studioflow_private.enforce_term_reminder_job_preference()
  from public, anon, authenticated, service_role;
drop trigger if exists subscription_term_reminder_job_preference
  on studioflow_commercial.subscription_notification_queue;
create trigger subscription_term_reminder_job_preference
  before insert or update of status, notice_type, workspace_term_id
  on studioflow_commercial.subscription_notification_queue
  for each row execute function studioflow_private.enforce_term_reminder_job_preference();
grant execute on function studioflow_private.enforce_term_reminder_job_preference()
  to service_role, postgres;
update studioflow_commercial.subscription_notification_queue
   set status = 'suppressed', last_error = 'replaced_by_three_day_term_reminder'
 where notice_type in (
   'subscription_expiring_30_days', 'subscription_expiring_7_days',
   'subscription_expiring_1_day', 'subscription_due_today'
 ) and status in ('pending', 'failed', 'processing');

create or replace function studioflow_private.filter_disabled_term_reminder_jobs()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  update studioflow_commercial.subscription_notification_queue queue
     set status = 'suppressed', last_error = 'subscription_term_reminder_disabled'
    from studioflow_commercial.workspace_settings settings
   where settings.owner_id = new.owner_id
     and queue.owner_id = settings.owner_id
     and queue.workspace_term_id = settings.workspace_term_id
     and queue.notice_type = 'subscription_expiring_3_days'
     and queue.channel = 'in_app'
     and queue.status in ('pending', 'failed', 'processing')
     and not settings.renewal_reminder_enabled;
  return new;
end;
$function$;
revoke all on function studioflow_private.filter_disabled_term_reminder_jobs()
  from public, anon, authenticated, service_role;
drop trigger if exists zzz_subscription_term_reminder_job_filter
  on public.notification_preferences;
create trigger zzz_subscription_term_reminder_job_filter
  after insert or update of subscription_renewal_enabled, subscription_renewal_in_app_enabled
  on public.notification_preferences
  for each row execute function studioflow_private.filter_disabled_term_reminder_jobs();
grant execute on function studioflow_private.filter_disabled_term_reminder_jobs()
  to service_role, postgres;

revoke all on function public.studioflow_owner_subscription_reminder(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.studioflow_set_subscription_renewal_reminder(uuid,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.studioflow_owner_subscription_reminder(uuid) to authenticated;
grant execute on function public.studioflow_set_subscription_renewal_reminder(uuid,boolean) to authenticated;

commit;
