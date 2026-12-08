-- Make public.notification_preferences authoritative, without losing a single
-- stored choice.
--
-- 20261204080100 added the table. This migration:
--   1. backfills every owner who already flipped the switch, from the metadata
--      value the client wrote (`auth.users.raw_user_meta_data`), and
--   2. points the Edge consumers at the table, keeping the metadata read as a
--      legacy fallback.
--
-- The browser starts writing the table in the same release (src/lib/
-- notificationPreferences.ts writes the table first and keeps mirroring
-- metadata). While both layers are written, the table wins and is never
-- contradicted — the client writes them together from one value.
--
-- Idempotent: the backfill only inserts rows that do not exist yet, so re-running
-- it can never overwrite a choice made through the new table.
begin;

-- 1. Backfill --------------------------------------------------------------
-- Metadata values arrived as real booleans (current client) or the browser's
-- 'on'/'off' strings (older builds), so normalise both. Unrecognised or missing
-- values are left alone and fall through to the table's `true` default on first
-- insert — matching the server rule that only an explicit opt-out suppresses.
with parsed as (
  select
    u.id as owner_id,
    case lower(trim(u.raw_user_meta_data ->> 'booking_notifications_enabled'))
      when 'false' then false
      when 'off'   then false
      when '0'     then false
      when 'no'    then false
      when 'disabled' then false
      when 'true'  then true
      when 'on'    then true
      when '1'     then true
      when 'yes'   then true
      when 'enabled' then true
      else null
    end as enabled
  from auth.users u
  where u.raw_user_meta_data ? 'booking_notifications_enabled'
    and jsonb_typeof(u.raw_user_meta_data -> 'booking_notifications_enabled') in ('boolean', 'string')
)
insert into public.notification_preferences
  (owner_id, booking_enabled, reminder_enabled, payment_enabled)
select owner_id, enabled, enabled, enabled
  from parsed
 where enabled is not null
on conflict (owner_id) do nothing;

-- 2. Server-side resolution ------------------------------------------------
-- The Edge senders ask one question: may this owner be alerted right now?
-- Answer it from the table, falling back to the legacy metadata read so an
-- owner whose account predates this migration is never silently muted.
--
-- Returns NULL when the account has no explicit choice at all, which the
-- existing TypeScript helper already treats as "enabled" (only an explicit
-- false suppresses). SECURITY DEFINER because the callers run as service_role
-- and must read the row regardless of the owner's own RLS session.
create or replace function public.owner_notification_preference(p_owner_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  row_pref public.notification_preferences;
  legacy   text;
  legacy_b boolean;
begin
  if p_owner_id is null then
    return null;
  end if;

  select * into row_pref
    from public.notification_preferences
   where owner_id = p_owner_id;

  if found then
    return jsonb_build_object(
      'booking',  row_pref.booking_enabled,
      'reminder', row_pref.reminder_enabled,
      'payment',  row_pref.payment_enabled,
      'source',   'table'
    );
  end if;

  -- Legacy fallback: the JSONB metadata the pre-table client wrote.
  select u.raw_user_meta_data ->> 'booking_notifications_enabled'
    into legacy
    from auth.users u
   where u.id = p_owner_id;

  legacy_b := case lower(trim(coalesce(legacy, '')))
    when 'false' then false
    when 'off'   then false
    when '0'     then false
    when 'no'    then false
    when 'disabled' then false
    when 'true'  then true
    when 'on'    then true
    when '1'     then true
    when 'yes'   then true
    when 'enabled' then true
    else null
  end;

  if legacy_b is null then
    return null;
  end if;

  return jsonb_build_object(
    'booking',  legacy_b,
    'reminder', legacy_b,
    'payment',  legacy_b,
    'source',   'metadata'
  );
end
$$;

revoke all on function public.owner_notification_preference(uuid)
  from public, anon, authenticated;
grant execute on function public.owner_notification_preference(uuid)
  to service_role;

commit;
