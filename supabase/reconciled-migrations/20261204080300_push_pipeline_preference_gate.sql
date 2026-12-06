-- Make the notification switch actually silence the live push pipeline.
--
-- Production already runs a push pipeline that the repository never recorded:
-- schema `nexora_push_private` with `links`, `outbox` and `tickets`, an
-- `enqueue()` trigger on `public.studioflow_bookings`, a `bridge()` dispatcher,
-- and a per-minute cron job `nexora-beauty-business-push` calling `kick()`.
--
-- That pipeline never consults the owner's preference. `enqueue()` writes a
-- `booking_created` outbox row for every insert addressed to `owner_id`, and
-- `event_current()` only checks whether the booking is still live. So before
-- this migration the switch saved a preference that nothing read: turning
-- alerts OFF did not stop a single push.
--
-- This migration closes that loop for OWNER-directed events only. Customer
-- events (`booking_confirmed`, rewards, commissions) are a different consent and
-- are deliberately left alone — silencing an owner must not stop the customer
-- from being told their booking was confirmed.
--
-- Both function bodies below are the live definitions with the gate spliced in;
-- nothing else about them is altered.
--
-- Depends on 20261204080100 (the preference table). Idempotent: it replaces the
-- trigger function body and re-creates the trigger, both safe to re-run.
begin;

-- 1. The gate -------------------------------------------------------------
-- One place decides whether an owner-directed event may be delivered. Kept as
-- its own function so `enqueue()` stays readable and so the rule can be tested
-- without touching the trigger.
--
-- Fail-open: a missing row or a null owner means "deliver". Only an explicit
-- `false` suppresses, matching the guard in
-- supabase/functions/_shared/bookingNotificationPreference.ts.
create or replace function nexora_push_private.owner_alerts_enabled(p_owner uuid, p_kind text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  row_pref public.notification_preferences;
begin
  if p_owner is null then
    return true;
  end if;

  select * into row_pref
    from public.notification_preferences
   where owner_id = p_owner;

  if not found then
    return true;
  end if;

  -- Owner-directed event kinds, and the flag that governs each one. Kinds not
  -- listed here are not the owner's to silence, so they always pass.
  return case p_kind
    when 'booking_created' then row_pref.booking_enabled
    else true
  end;
end
$fn$;

revoke all on function nexora_push_private.owner_alerts_enabled(uuid, text)
  from public, anon, authenticated;
grant execute on function nexora_push_private.owner_alerts_enabled(uuid, text)
  to service_role;

-- 2. Enqueue, with the gate in front of the owner's booking alert ----------
-- Identical to the live body except that the `booking_created` insert is
-- skipped when that owner has switched booking alerts off. Event keys, conflict
-- targets, the customer confirmation, the reward and the commission events are
-- byte-for-byte unchanged.
create or replace function nexora_push_private.enqueue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
 if tg_table_name='studioflow_bookings' then
  if tg_op='INSERT' then
   if nexora_push_private.owner_alerts_enabled(new.owner_id,'booking_created') then
    insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label) values('booking_created:'||new.id,'booking_created',new.id,new.owner_id,new.status) on conflict do nothing;
   end if;
  end if;
  if new.status='confirmed' and (tg_op='INSERT' or old.status is distinct from new.status) then insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label) values('booking_confirmed:'||new.id,'booking_confirmed',new.id,new.customer_id,'confirmed') on conflict do nothing;end if;
 elsif tg_table_name='growth_partner_reward_claims' then
  if (tg_op='INSERT' and new.status<>'not_eligible') or (tg_op='UPDATE' and old.status is distinct from new.status) then insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label) values('reward:'||new.id||':'||new.status||':'||gen_random_uuid(),'reward_updated',new.id,new.partner_user_id,new.status) on conflict do nothing;end if;
 elsif tg_table_name='growth_partner_commissions' then
  if tg_op='INSERT' or old.status is distinct from new.status then insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label) values('commission:'||new.id||':'||new.status||':'||gen_random_uuid(),'commission_updated',new.id,new.partner_user_id,new.status) on conflict do nothing;end if;
 end if;
 return new;
end;
$fn$;

-- The live trigger keeps its name, timing and event list; recreating it here
-- makes this migration the recorded source of the wiring.
drop trigger if exists nexora_push_booking on public.studioflow_bookings;
create trigger nexora_push_booking
  after insert or update of status on public.studioflow_bookings
  for each row execute function nexora_push_private.enqueue();

-- 3. Stop queued alerts the owner has since switched off ------------------
-- A row can already be sitting in the outbox when the switch is flipped. The
-- dispatcher re-checks `event_current()` before sending, so extending that
-- function is what actually cancels an in-flight owner alert. Every other branch
-- is the live logic unchanged.
create or replace function nexora_push_private.event_current(e nexora_push_private.outbox)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
 case e.kind
 when 'booking_created' then return nexora_push_private.owner_alerts_enabled(e.recipient_id,'booking_created') and exists(select 1 from public.studioflow_bookings b where b.id=e.source_id and b.owner_id=e.recipient_id and b.status not in ('cancelled'));
 when 'booking_confirmed' then return exists(select 1 from public.studioflow_bookings b where b.id=e.source_id and b.customer_id=e.recipient_id and b.status='confirmed');
 when 'legacy_booking_created' then return exists(select 1 from public.bookings b where b.id=e.source_id and nexora_push_private.legacy_booking_state(to_jsonb(b)) not in ('cancelled','expired','no_show') and (b.owner_id=e.recipient_id or b.owner_id is null and exists(select 1 from public.salons s join public.organization_members m on m.organization_id=s.organization_id where s.id=b.salon_id and m.user_id=e.recipient_id and m.role='owner' and m.status='active')));
 when 'legacy_booking_confirmed' then return exists(select 1 from public.bookings b where b.id=e.source_id and b.user_id=e.recipient_id and nexora_push_private.legacy_booking_state(to_jsonb(b))='confirmed');
 when 'reward_updated' then return exists(select 1 from public.growth_partner_reward_claims r where r.id=e.source_id and r.partner_user_id=e.recipient_id and r.status=e.status_label);
 when 'commission_updated' then return exists(select 1 from public.growth_partner_commissions c where c.id=e.source_id and c.partner_user_id=e.recipient_id and c.status=e.status_label);
 else return false;
 end case;
end;
$fn$;

commit;
