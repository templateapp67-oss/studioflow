-- Dedicated registration Preview only; never a canonical migration.
-- The historical preference migration explicitly depends on an unrecorded
-- private push pipeline. Restore just its required schema from the read-only
-- hosted catalog (2026-12-31): outbox shape, constraints, index and actual
-- legacy status calculation. No records, dispatcher, credentials or cron.
do $preview_push$
begin
  if exists(select from auth.users) or exists(select from public.studioflow_bookings)
     or exists(select from public.bookings) then
    raise exception 'Preview push baseline requires empty Auth and bookings';
  end if;
  if to_regclass('nexora_push_private.outbox') is not null then
    if exists(select from nexora_push_private.outbox) then
      raise exception 'Preview push baseline requires empty outbox';
    end if;
  end if;
end $preview_push$;
create schema if not exists nexora_push_private;
revoke all on schema nexora_push_private from public,anon,authenticated,service_role;
grant usage on schema nexora_push_private to service_role;

create table if not exists nexora_push_private.outbox (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  kind text not null check(kind in ('booking_created','booking_confirmed','legacy_booking_created','legacy_booking_confirmed','reward_updated','commission_updated')),
  source_id uuid not null,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  status_label text not null,
  state text not null default 'pending' check(state in ('pending','processing','retry','accepted','no_subscription','expired','failed','superseded')),
  attempts integer not null default 0,
  lease_id uuid,
  lease_until timestamptz,
  next_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists nexora_push_pending on nexora_push_private.outbox(state,next_at);
alter table nexora_push_private.outbox enable row level security;
revoke all on nexora_push_private.outbox from public,anon,authenticated,service_role;

create or replace function nexora_push_private.legacy_booking_state(b jsonb)
returns text language sql immutable set search_path = '' as $function$
 select case when coalesce(nullif(b->>'booking_status',''),b->>'status')='confirmed'
  and coalesce((b->>'advance_paise')::numeric,0)>coalesce((b->>'advance_paid_amount')::numeric,0)*100
  and coalesce(b->>'payment_status','pending') not in ('paid','paid_deposit','paid_advance','success','completed')
 then 'pending_payment' else coalesce(nullif(b->>'booking_status',''),b->>'status') end;
$function$;
revoke all on function nexora_push_private.legacy_booking_state(jsonb) from public,anon,authenticated,service_role;
