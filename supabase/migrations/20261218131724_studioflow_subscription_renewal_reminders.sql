-- Opt-in, owner-scoped subscription renewal reminders using the existing
-- notification_preferences, subscription_notification_queue and inbox.
-- In-app is the only currently wired renewal-reminder channel.
begin;

alter table public.notification_preferences
  add column if not exists subscription_renewal_enabled boolean not null default false,
  add column if not exists subscription_renewal_in_app_enabled boolean not null default false;

grant insert (owner_id, subscription_renewal_enabled, subscription_renewal_in_app_enabled)
  on public.notification_preferences to authenticated;
grant update (subscription_renewal_enabled, subscription_renewal_in_app_enabled)
  on public.notification_preferences to authenticated;

alter table studioflow_commercial.subscription_notification_queue
  drop constraint if exists subscription_notification_queue_notice_type_check,
  drop constraint if exists subscription_notification_queue_status_check,
  add column if not exists channel text not null default 'in_app';

alter table studioflow_commercial.subscription_notification_queue
  add constraint subscription_notification_queue_notice_type_check check (
    notice_type in (
      'trial_expiring_3_days', 'trial_expired',
      'subscription_expiring_30_days', 'subscription_expiring_7_days',
      'subscription_expiring_3_days', 'subscription_expiring_1_day',
      'subscription_due_today', 'subscription_expired'
    )
  ),
  add constraint subscription_notification_queue_status_check check (
    status in ('pending', 'processing', 'sent', 'failed', 'suppressed', 'cancelled')
  ),
  add constraint subscription_notification_queue_channel_check check (channel = 'in_app');

create index if not exists subscription_notification_queue_reminder_due_idx
  on studioflow_commercial.subscription_notification_queue(scheduled_for, created_at)
  where status in ('pending', 'failed') and channel = 'in_app';

alter table public.in_app_notifications
  drop constraint if exists in_app_notifications_booking_type_check;
alter table public.in_app_notifications
  add constraint in_app_notifications_booking_type_check check (
    (type is null and booking_id is null and link is null and dedupe_key is null)
    or (
      type in (
        'salon_booking_confirmed', 'customer_booking_confirmed',
        'customer_booking_rescheduled', 'customer_booking_cancelled',
        'salon_booking_cancelled'
      ) and booking_id is not null
    )
    or (
      type in ('subscription_payment_confirmed', 'subscription_renewal_reminder')
      and booking_id is null and link = '/?module=38' and dedupe_key is not null
    )
  );

create or replace function studioflow_commercial.sync_subscription_reminder_jobs(
  p_owner uuid,
  p_now timestamptz default now()
) returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  v_enabled boolean := false;
  v_in_app boolean := false;
  v_term studioflow_commercial.workspace_terms%rowtype;
  v_period text;
  v_rows integer := 0;
begin
  if p_owner is null or p_now is null then return 0; end if;

  select coalesce(subscription_renewal_enabled, false),
         coalesce(subscription_renewal_in_app_enabled, false)
    into v_enabled, v_in_app
    from public.notification_preferences
   where owner_id = p_owner;
  if not found then
    v_enabled := false;
    v_in_app := false;
  end if;

  -- Stop unsent optional reminders immediately when consent is withdrawn.
  if not v_enabled or not v_in_app then
    update studioflow_commercial.subscription_notification_queue
       set status = 'suppressed', last_error = 'renewal_reminders_disabled'
     where owner_id = p_owner and channel = 'in_app'
       and status in ('pending', 'failed', 'processing');
    get diagnostics v_rows = row_count;
    return v_rows;
  end if;

  -- Only the latest non-expired term is a reminder target. A later purchase
  -- makes earlier queued reminders obsolete, even when the new term starts later.
  select t.* into v_term
    from studioflow_commercial.workspace_terms t
   where t.owner_id = p_owner and t.ends_at > p_now
   order by t.starts_at desc, t.created_at desc
   limit 1;

  update studioflow_commercial.subscription_notification_queue q
     set status = 'suppressed', last_error = 'subscription_term_obsolete'
   where q.owner_id = p_owner and q.channel = 'in_app'
     and q.status in ('pending', 'failed', 'processing')
     and (v_term.id is null or q.workspace_term_id <> v_term.id);

  if v_term.id is null then return 0; end if;
  select p.billing_period into v_period
    from studioflow_commercial.plan_versions p where p.id = v_term.plan_version_id;

  if exists (
    select 1 from studioflow_commercial.subscription_cancellation_events c
    where c.owner_id = p_owner and c.workspace_term_id = v_term.id
      and c.action = 'requested'
  ) or exists (
    select 1 from studioflow_commercial.subscription_refunds r
    where r.owner_id = p_owner and r.workspace_term_id = v_term.id
      and r.status in ('created', 'processed')
  ) then
    update studioflow_commercial.subscription_notification_queue
       set status = 'suppressed', last_error = 'subscription_cancelled_or_refunded'
     where owner_id = p_owner and workspace_term_id = v_term.id
       and channel = 'in_app' and notice_type like 'subscription_%'
       and status in ('pending', 'failed', 'processing');
    get diagnostics v_rows = row_count;
    return v_rows;
  end if;

  if v_term.ends_at is null then return 0; end if;

  if v_period in ('days_30', 'annual') then
  if v_term.starts_at < v_term.ends_at - interval '30 days' then
    insert into studioflow_commercial.subscription_notification_queue(
      owner_id, workspace_term_id, notice_type, scheduled_for, channel
    ) values (
      p_owner, v_term.id, 'subscription_expiring_30_days', v_term.ends_at - interval '30 days', 'in_app'
    ) on conflict (workspace_term_id, notice_type) do update
       set scheduled_for = excluded.scheduled_for, channel = excluded.channel,
           status = case when studioflow_commercial.subscription_notification_queue.status = 'sent'
                         then 'sent' else 'pending' end,
           last_error = null
     where studioflow_commercial.subscription_notification_queue.status <> 'sent'
       and excluded.scheduled_for > greatest(p_now, v_term.starts_at);
  end if;
  if v_term.starts_at < v_term.ends_at - interval '7 days' then
    insert into studioflow_commercial.subscription_notification_queue(
      owner_id, workspace_term_id, notice_type, scheduled_for, channel
    ) values (
      p_owner, v_term.id, 'subscription_expiring_7_days', v_term.ends_at - interval '7 days', 'in_app'
    ) on conflict (workspace_term_id, notice_type) do update
       set scheduled_for = excluded.scheduled_for, channel = excluded.channel,
           status = case when studioflow_commercial.subscription_notification_queue.status = 'sent'
                         then 'sent' else 'pending' end,
           last_error = null
     where studioflow_commercial.subscription_notification_queue.status <> 'sent'
       and excluded.scheduled_for > greatest(p_now, v_term.starts_at);
  end if;
  if v_term.starts_at < v_term.ends_at - interval '3 days' then
    insert into studioflow_commercial.subscription_notification_queue(
      owner_id, workspace_term_id, notice_type, scheduled_for, channel
    ) values (
      p_owner, v_term.id, 'subscription_expiring_3_days', v_term.ends_at - interval '3 days', 'in_app'
    ) on conflict (workspace_term_id, notice_type) do update
       set scheduled_for = excluded.scheduled_for, channel = excluded.channel,
           status = case when studioflow_commercial.subscription_notification_queue.status = 'sent'
                         then 'sent' else 'pending' end,
           last_error = null
     where studioflow_commercial.subscription_notification_queue.status <> 'sent'
       and excluded.scheduled_for > greatest(p_now, v_term.starts_at);
  end if;
  if v_term.starts_at < v_term.ends_at - interval '1 day' then
    insert into studioflow_commercial.subscription_notification_queue(
      owner_id, workspace_term_id, notice_type, scheduled_for, channel
    ) values (
      p_owner, v_term.id, 'subscription_expiring_1_day', v_term.ends_at - interval '1 day', 'in_app'
    ) on conflict (workspace_term_id, notice_type) do update
       set scheduled_for = excluded.scheduled_for, channel = excluded.channel,
           status = case when studioflow_commercial.subscription_notification_queue.status = 'sent'
                         then 'sent' else 'pending' end,
           last_error = null
     where studioflow_commercial.subscription_notification_queue.status <> 'sent'
       and excluded.scheduled_for > greatest(p_now, v_term.starts_at);
  end if;
  if v_term.ends_at > p_now then
    insert into studioflow_commercial.subscription_notification_queue(
      owner_id, workspace_term_id, notice_type, scheduled_for, channel
    ) values (
      p_owner, v_term.id, 'subscription_due_today', v_term.ends_at, 'in_app'
    ) on conflict (workspace_term_id, notice_type) do update
       set scheduled_for = excluded.scheduled_for, channel = excluded.channel,
           status = case when studioflow_commercial.subscription_notification_queue.status = 'sent'
                         then 'sent' else 'pending' end,
           last_error = null
     where studioflow_commercial.subscription_notification_queue.status <> 'sent';
  end if;
  end if;

  -- Legacy trial-expiry notices remain in the same optional in-app channel.
  if exists (
    select 1 from studioflow_commercial.plan_versions p
    where p.id = v_term.plan_version_id and p.billing_period = 'trial'
  ) then
    if v_term.ends_at - interval '3 days' > greatest(p_now, v_term.starts_at) then
      insert into studioflow_commercial.subscription_notification_queue(
        owner_id, workspace_term_id, notice_type, scheduled_for, channel
      ) values (p_owner, v_term.id, 'trial_expiring_3_days', v_term.ends_at - interval '3 days', 'in_app')
      on conflict (workspace_term_id, notice_type) do update
        set scheduled_for = excluded.scheduled_for, channel = excluded.channel,
            status = case when studioflow_commercial.subscription_notification_queue.status = 'sent'
                          then 'sent' else 'pending' end,
            last_error = null
      where studioflow_commercial.subscription_notification_queue.status <> 'sent';
    end if;
    insert into studioflow_commercial.subscription_notification_queue(
      owner_id, workspace_term_id, notice_type, scheduled_for, channel
    ) values (p_owner, v_term.id, 'trial_expired', v_term.ends_at, 'in_app')
    on conflict (workspace_term_id, notice_type) do update
      set scheduled_for = excluded.scheduled_for, channel = excluded.channel,
          status = case when studioflow_commercial.subscription_notification_queue.status = 'sent'
                        then 'sent' else 'pending' end,
          last_error = null
    where studioflow_commercial.subscription_notification_queue.status <> 'sent';
  end if;

  -- Remove the old paid-expiry row; due-today is the sole paid-term event now.
  update studioflow_commercial.subscription_notification_queue
     set status = 'suppressed', last_error = 'replaced_by_subscription_due_today'
   where owner_id = p_owner and workspace_term_id = v_term.id
     and notice_type = 'subscription_expired'
     and status in ('pending', 'failed', 'processing');

  return 0;
end;
$function$;

revoke all on function studioflow_commercial.sync_subscription_reminder_jobs(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function studioflow_commercial.sync_subscription_reminder_jobs(uuid, timestamptz)
  to service_role, postgres;

create or replace function studioflow_private.sync_subscription_reminders_from_preferences()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  perform studioflow_commercial.sync_subscription_reminder_jobs(new.owner_id, now());
  return new;
end;
$function$;
revoke all on function studioflow_private.sync_subscription_reminders_from_preferences()
  from public, anon, authenticated;

drop trigger if exists subscription_renewal_preference_sync on public.notification_preferences;
create trigger subscription_renewal_preference_sync
after insert or update of subscription_renewal_enabled, subscription_renewal_in_app_enabled
on public.notification_preferences
for each row execute function studioflow_private.sync_subscription_reminders_from_preferences();

create or replace function studioflow_commercial.schedule_subscription_term_notifications()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  perform studioflow_commercial.sync_subscription_reminder_jobs(new.owner_id, now());
  return new;
end;
$function$;
revoke all on function studioflow_commercial.schedule_subscription_term_notifications()
  from public, anon, authenticated;

drop trigger if exists subscription_term_notifications on studioflow_commercial.workspace_terms;
create trigger subscription_term_notifications after insert on studioflow_commercial.workspace_terms
for each row execute function studioflow_commercial.schedule_subscription_term_notifications();
grant execute on function studioflow_commercial.schedule_subscription_term_notifications()
  to service_role, postgres;

create or replace function studioflow_private.sync_subscription_reminders_from_cancellation()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  perform studioflow_commercial.sync_subscription_reminder_jobs(new.owner_id, now());
  return new;
end;
$function$;
revoke all on function studioflow_private.sync_subscription_reminders_from_cancellation()
  from public, anon, authenticated;
drop trigger if exists subscription_reminders_cancelled on studioflow_commercial.subscription_cancellation_events;
create trigger subscription_reminders_cancelled
after insert on studioflow_commercial.subscription_cancellation_events
for each row execute function studioflow_private.sync_subscription_reminders_from_cancellation();

drop trigger if exists subscription_reminders_refunded on studioflow_commercial.subscription_refunds;
create trigger subscription_reminders_refunded
after insert or update of status on studioflow_commercial.subscription_refunds
for each row execute function studioflow_private.sync_subscription_reminders_from_cancellation();

create or replace function studioflow_private.dispatch_subscription_notifications_at(p_now timestamptz)
returns integer language plpgsql security definer set search_path to ''
as $function$
declare
  v_notice record;
  v_enabled boolean;
  v_in_app boolean;
  v_sent integer := 0;
  v_term studioflow_commercial.workspace_terms%rowtype;
  v_title text;
  v_message text;
begin
  for v_notice in
    select q.id, q.owner_id, q.workspace_term_id, q.notice_type, q.scheduled_for,
           p.plan_key, t.starts_at, t.ends_at, t.plan_version_id
      from studioflow_commercial.subscription_notification_queue q
      join studioflow_commercial.workspace_terms t
        on t.id = q.workspace_term_id and t.owner_id = q.owner_id
      join studioflow_commercial.plan_versions p on p.id = t.plan_version_id
     where q.channel = 'in_app' and q.status in ('pending', 'failed')
       and q.scheduled_for <= p_now
     order by q.scheduled_for, q.created_at, q.id
     limit 100 for update of q skip locked
  loop
    select coalesce(np.subscription_renewal_enabled, false),
           coalesce(np.subscription_renewal_in_app_enabled, false)
      into v_enabled, v_in_app
      from public.notification_preferences np where np.owner_id = v_notice.owner_id;
    if not found then v_enabled := false; v_in_app := false; end if;

    select t.* into v_term
      from studioflow_commercial.workspace_terms t
     where t.owner_id = v_notice.owner_id
       and (t.ends_at > p_now or (t.ends_at at time zone 'Asia/Kolkata')::date >= (p_now at time zone 'Asia/Kolkata')::date)
     order by t.starts_at desc, t.created_at desc limit 1;

    if not v_enabled or not v_in_app then
      update studioflow_commercial.subscription_notification_queue
         set status = 'suppressed', last_error = 'renewal_reminders_disabled'
       where id = v_notice.id;
      continue;
    end if;
    if v_term.id is null or v_term.id <> v_notice.workspace_term_id
       or exists (
         select 1 from studioflow_commercial.subscription_cancellation_events c
         where c.owner_id = v_notice.owner_id and c.workspace_term_id = v_notice.workspace_term_id
           and c.action = 'requested'
       ) or exists (
         select 1 from studioflow_commercial.subscription_refunds r
         where r.owner_id = v_notice.owner_id and r.workspace_term_id = v_notice.workspace_term_id
           and r.status in ('created', 'processed')
       ) then
      update studioflow_commercial.subscription_notification_queue
         set status = 'suppressed', last_error = 'subscription_term_obsolete_cancelled_or_refunded'
       where id = v_notice.id;
      continue;
    end if;
    if v_notice.notice_type not in ('subscription_due_today', 'trial_expired')
       and (v_notice.starts_at > p_now or v_notice.ends_at <= p_now) then
      update studioflow_commercial.subscription_notification_queue
         set status = 'suppressed', last_error = 'subscription_not_active_at_dispatch'
       where id = v_notice.id;
      continue;
    end if;
    if v_notice.notice_type in ('subscription_due_today', 'trial_expired')
       and (v_notice.ends_at at time zone 'Asia/Kolkata')::date < (p_now at time zone 'Asia/Kolkata')::date then
      update studioflow_commercial.subscription_notification_queue
         set status = 'suppressed', last_error = 'subscription_due_date_passed'
       where id = v_notice.id;
      continue;
    end if;

    v_title := case v_notice.notice_type
      when 'trial_expiring_3_days' then 'Your NEXORA trial ends in 3 days'
      when 'trial_expired' then 'Your NEXORA trial has ended'
      when 'subscription_expiring_30_days' then 'Your subscription renews in 30 days'
      when 'subscription_expiring_7_days' then 'Your subscription renews in 7 days'
      when 'subscription_expiring_3_days' then 'Your subscription renews in 3 days'
      when 'subscription_expiring_1_day' then 'Your subscription renews tomorrow'
      when 'subscription_due_today' then 'Your subscription is due today'
      else 'Your subscription term has expired'
    end;
    v_message := case v_notice.notice_type
      when 'trial_expiring_3_days' then 'Your ' || upper(v_notice.plan_key) || ' trial ends on ' || to_char(v_notice.ends_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') || '. Choose a paid plan to keep paid features.'
      when 'trial_expired' then 'Your trial has ended. Your account now uses its server-resolved post-trial entitlements. No automatic payment was taken.'
      when 'subscription_expiring_30_days' then 'Your ' || upper(v_notice.plan_key) || ' subscription reaches its term end on ' || to_char(v_notice.ends_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') || '. Renew manually in My Plan & Billing if you wish to continue.'
      when 'subscription_expiring_7_days' then 'Your ' || upper(v_notice.plan_key) || ' subscription reaches its term end on ' || to_char(v_notice.ends_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') || '. Renew manually in My Plan & Billing if you wish to continue.'
      when 'subscription_expiring_3_days' then 'Your ' || upper(v_notice.plan_key) || ' subscription reaches its term end on ' || to_char(v_notice.ends_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') || '. Renew manually in My Plan & Billing if you wish to continue.'
      when 'subscription_expiring_1_day' then 'Your ' || upper(v_notice.plan_key) || ' subscription reaches its term end tomorrow. Renew manually in My Plan & Billing if you wish to continue.'
      when 'subscription_due_today' then 'Your subscription term ends today (' || to_char(v_notice.ends_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') || '). Renew manually in My Plan & Billing if you wish to continue. No payment was taken by this reminder.'
      else 'Your subscription term has expired. Your access now follows the current server-resolved freemium entitlements.'
    end;

    insert into public.in_app_notifications(owner_id, type, title, message, link, dedupe_key, created_at)
    values (
      v_notice.owner_id, 'subscription_renewal_reminder', v_title, v_message, '/?module=38',
      'subscription-reminder:' || v_notice.workspace_term_id::text || ':' || v_notice.notice_type || ':in_app',
      p_now
    ) on conflict (owner_id, dedupe_key) where dedupe_key is not null do nothing;

    update studioflow_commercial.subscription_notification_queue
       set status = 'sent', attempts = attempts + 1, delivered_at = p_now, last_error = null
     where id = v_notice.id;
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$function$;
revoke all on function studioflow_private.dispatch_subscription_notifications_at(timestamptz)
  from public, anon, authenticated;
grant execute on function studioflow_private.dispatch_subscription_notifications_at(timestamptz)
  to service_role, postgres;

create or replace function studioflow_private.dispatch_subscription_notifications()
returns integer language sql security definer set search_path to ''
as $function$
  select studioflow_private.dispatch_subscription_notifications_at(now())
$function$;
revoke all on function studioflow_private.dispatch_subscription_notifications()
  from public, anon, authenticated;
grant execute on function studioflow_private.dispatch_subscription_notifications()
  to service_role, postgres;

-- Backfill only explicit prior subscription-reminder opt-ins; generic booking
-- reminder settings are not silently reinterpreted as subscription consent.
select studioflow_commercial.sync_subscription_reminder_jobs(owner_id, now())
  from public.notification_preferences
 where subscription_renewal_enabled and subscription_renewal_in_app_enabled;

commit;
