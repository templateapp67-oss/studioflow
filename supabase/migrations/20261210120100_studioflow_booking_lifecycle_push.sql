-- Phase 08: keep the existing Nexora push channel, but revision-bind queued
-- appointment alerts. No new event kind, device contract or external dispatcher
-- is introduced. Older queued alerts stop being current after a slot move.
begin;

do $migration$
begin
  if to_regclass('nexora_push_private.outbox') is null then
    return; -- deployment without the optional push pipeline
  end if;

  execute $push$
create or replace function nexora_push_private.enqueue()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if tg_table_name='studioflow_bookings' then
  if tg_op='INSERT' then
   if nexora_push_private.owner_alerts_enabled(new.owner_id,'booking_created') then
    insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label)
    values('booking_created:'||new.id,'booking_created',new.id,new.owner_id,new.status) on conflict do nothing;
   end if;
  elsif new.status='confirmed' and old.slot_revision is distinct from new.slot_revision
        and nexora_push_private.owner_alerts_enabled(new.owner_id,'booking_created') then
    insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label)
    values('booking_created:'||new.id||':r'||new.slot_revision,'booking_created',new.id,new.owner_id,new.status)
    on conflict do nothing;
  end if;
  if new.status='confirmed' and (tg_op='INSERT' or old.status is distinct from new.status) then
    insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label)
    values('booking_confirmed:'||new.id,'booking_confirmed',new.id,new.customer_id,'confirmed') on conflict do nothing;
  elsif new.status='confirmed' and old.slot_revision is distinct from new.slot_revision then
    insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label)
    values('booking_confirmed:'||new.id||':r'||new.slot_revision,'booking_confirmed',new.id,new.customer_id,'confirmed')
    on conflict do nothing;
  end if;
 elsif tg_table_name='growth_partner_reward_claims' then
  if (tg_op='INSERT' and new.status<>'not_eligible') or (tg_op='UPDATE' and old.status is distinct from new.status) then
    insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label)
    values('reward:'||new.id||':'||new.status||':'||gen_random_uuid(),'reward_updated',new.id,new.partner_user_id,new.status) on conflict do nothing;
  end if;
 elsif tg_table_name='growth_partner_commissions' then
  if tg_op='INSERT' or old.status is distinct from new.status then
    insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label)
    values('commission:'||new.id||':'||new.status||':'||gen_random_uuid(),'commission_updated',new.id,new.partner_user_id,new.status) on conflict do nothing;
  end if;
 end if;
 return new;
end;
$fn$;
$push$;

  execute $push$
create or replace function nexora_push_private.event_current(e nexora_push_private.outbox)
returns boolean language plpgsql stable security definer set search_path='' as $fn$
begin
 case e.kind
 when 'booking_created' then
  return nexora_push_private.owner_alerts_enabled(e.recipient_id,'booking_created')
   and exists(select 1 from public.studioflow_bookings b
    where b.id=e.source_id and b.owner_id=e.recipient_id and b.status not in ('cancelled')
      and ((e.event_key !~ ':r[0-9]+$' and b.slot_revision=1)
        or e.event_key='booking_created:'||b.id||':r'||b.slot_revision));
 when 'booking_confirmed' then
  return exists(select 1 from public.studioflow_bookings b
    where b.id=e.source_id and b.customer_id=e.recipient_id and b.status='confirmed'
      and ((e.event_key !~ ':r[0-9]+$' and b.slot_revision=1)
        or e.event_key='booking_confirmed:'||b.id||':r'||b.slot_revision));
 when 'legacy_booking_created' then return exists(select 1 from public.bookings b where b.id=e.source_id and nexora_push_private.legacy_booking_state(to_jsonb(b)) not in ('cancelled','expired','no_show') and (b.owner_id=e.recipient_id or b.owner_id is null and exists(select 1 from public.salons s join public.organization_members m on m.organization_id=s.organization_id where s.id=b.salon_id and m.user_id=e.recipient_id and m.role='owner' and m.status='active')));
 when 'legacy_booking_confirmed' then return exists(select 1 from public.bookings b where b.id=e.source_id and b.user_id=e.recipient_id and nexora_push_private.legacy_booking_state(to_jsonb(b))='confirmed');
 when 'reward_updated' then return exists(select 1 from public.growth_partner_reward_claims r where r.id=e.source_id and r.partner_user_id=e.recipient_id and r.status=e.status_label);
 when 'commission_updated' then return exists(select 1 from public.growth_partner_commissions c where c.id=e.source_id and c.partner_user_id=e.recipient_id and c.status=e.status_label);
 else return false;
 end case;
end;
$fn$;
$push$;

  execute 'drop trigger if exists nexora_push_booking on public.studioflow_bookings';
  execute 'create trigger nexora_push_booking after insert or update of status, starts_at, ends_at, stylist_id, branch_id, slot_revision on public.studioflow_bookings for each row execute function nexora_push_private.enqueue()';
end;
$migration$;

commit;
