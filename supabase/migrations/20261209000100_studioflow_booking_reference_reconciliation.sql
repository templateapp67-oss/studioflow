-- NEXORA Phase 02: stable customer booking references and server-issued slot passes.
-- studioflow_bookings is the canonical booking table; UUID ids remain internal keys.

alter table public.studioflow_bookings
  add column if not exists booking_reference text,
  add column if not exists slot_pass_code text,
  add column if not exists slot_revision integer not null default 1;

drop trigger if exists studioflow_assign_customer_booking_pass on public.studioflow_bookings;
drop function if exists studioflow_private.assign_customer_booking_pass();

create or replace function studioflow_private.generate_booking_reference()
returns text language plpgsql volatile security definer set search_path = '' as $$
declare candidate text; attempt integer;
begin
  for attempt in 1..64 loop
    candidate := upper(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 12));
    -- Serialize identical candidates before testing; the unique index remains
    -- the final invariant. This avoids ordinary concurrent collision failures.
    perform pg_advisory_xact_lock(hashtextextended('booking-ref:' || candidate, 0));
    if not exists(select 1 from public.studioflow_bookings where booking_reference = candidate) then
      return candidate;
    end if;
  end loop;
  raise exception 'Could not allocate a unique booking reference after retries';
end;
$$;

-- Existing data may contain blanks or duplicate references from a partial rollout.
-- Normalize before installing the immutability trigger and unique index.
do $$
declare b record;
begin
  for b in
    select id from (
      select id, row_number() over (partition by booking_reference order by created_at, id) as ordinal
      from public.studioflow_bookings where nullif(btrim(booking_reference), '') is not null
    ) ranked where ordinal > 1
  loop
    update public.studioflow_bookings
      set booking_reference = studioflow_private.generate_booking_reference() where id = b.id;
  end loop;
  for b in select id from public.studioflow_bookings
    where booking_reference is null or btrim(booking_reference) = '' order by created_at, id
  loop
    update public.studioflow_bookings
      set booking_reference = studioflow_private.generate_booking_reference() where id = b.id;
  end loop;
end $$;

create or replace function studioflow_private.booking_reference_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if nullif(btrim(new.booking_reference), '') is null then
      new.booking_reference := studioflow_private.generate_booking_reference();
    end if;
  elsif old.booking_reference is not null and new.booking_reference is distinct from old.booking_reference then
    raise exception 'booking_reference is immutable';
  elsif nullif(btrim(new.booking_reference), '') is null then
    new.booking_reference := studioflow_private.generate_booking_reference();
  end if;
  return new;
end;
$$;

drop trigger if exists studioflow_booking_reference_guard on public.studioflow_bookings;
create trigger studioflow_booking_reference_guard
before insert or update of booking_reference on public.studioflow_bookings
for each row execute function studioflow_private.booking_reference_guard();

create unique index if not exists studioflow_bookings_booking_reference_uidx
  on public.studioflow_bookings(booking_reference);

create table if not exists public.studioflow_slot_passes (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null,
 owner_id uuid not null,
 customer_id uuid,
 pass_code text not null,
 slot_revision integer not null default 1 check(slot_revision>0),
 issued_at timestamptz not null default now(),
 invalidated_at timestamptz,
 invalidation_reason text,
 created_at timestamptz not null default now()
);

-- Owner/customer IDs are historical snapshots. Their deletion cannot cascade this
-- audit trail; deleting a booking is restricted while pass history exists.
alter table public.studioflow_slot_passes
 add column if not exists booking_id uuid,
 add column if not exists owner_id uuid,
 add column if not exists customer_id uuid,
 add column if not exists pass_code text,
 add column if not exists slot_revision integer default 1,
 add column if not exists issued_at timestamptz default now(),
 add column if not exists invalidated_at timestamptz,
 add column if not exists invalidation_reason text,
 add column if not exists created_at timestamptz default now();

do $$
declare c record;
begin
 for c in select conname from pg_constraint where conrelid='public.studioflow_slot_passes'::regclass and contype='f'
 loop execute format('alter table public.studioflow_slot_passes drop constraint %I',c.conname); end loop;
 for c in select conname from pg_constraint where conrelid='public.studioflow_slot_passes'::regclass and contype='c'
  and (pg_get_constraintdef(oid) ilike '%pass_code%' or pg_get_constraintdef(oid) ilike '%invalidation_reason%')
 loop execute format('alter table public.studioflow_slot_passes drop constraint %I',c.conname); end loop;
end;
$$;

update public.studioflow_slot_passes p
 set owner_id=coalesce(p.owner_id,b.owner_id),
     customer_id=coalesce(p.customer_id,b.customer_id),
     slot_revision=greatest(coalesce(p.slot_revision,b.slot_revision,1),1),
     pass_code=coalesce(p.pass_code,b.slot_pass_code),
     issued_at=coalesce(p.issued_at,now()),
     created_at=coalesce(p.created_at,now())
 from public.studioflow_bookings b where b.id=p.booking_id;

alter table public.studioflow_slot_passes
 alter column booking_id set not null,
 alter column owner_id set not null,
 alter column pass_code set not null,
 alter column slot_revision set default 1,
 alter column slot_revision set not null,
 alter column issued_at set default now(),
 alter column issued_at set not null,
 alter column created_at set default now(),
 alter column created_at set not null,
 alter column customer_id drop not null;

alter table public.studioflow_slot_passes
 add constraint studioflow_slot_passes_invalidation_reason_check
 check(invalidation_reason is null or invalidation_reason in ('cancelled','rescheduled','replaced','status_changed'));

do $$
begin
 if not exists(select 1 from pg_constraint where conrelid='public.studioflow_slot_passes'::regclass
  and conname='studioflow_slot_passes_booking_restrict_fkey') then
  alter table public.studioflow_slot_passes add constraint studioflow_slot_passes_booking_restrict_fkey
   foreign key(booking_id) references public.studioflow_bookings(id) on delete restrict;
 end if;
end;
$$;
-- Keep prior single-column pass values in history. Legacy UUID-shaped codes
-- are retained as invalidated rows while only six-digit codes can remain active.
insert into public.studioflow_slot_passes(
 booking_id,owner_id,customer_id,pass_code,slot_revision,
 issued_at,invalidated_at,invalidation_reason,created_at
)
select b.id,b.owner_id,b.customer_id,b.slot_pass_code,greatest(coalesce(b.slot_revision,1),1),
 coalesce(b.created_at,now()),
 case when b.status='confirmed' and coalesce(b.payload->>'demo','false')<>'true'
           and b.slot_pass_code ~ '^NX-[0-9]{6}
-- Preserve one oldest row per booking and one active holder per code; invalidate all others.
with ranked as (
  select id, row_number() over (partition by booking_id order by issued_at, id) as booking_rank
  from public.studioflow_slot_passes where invalidated_at is null
)
update public.studioflow_slot_passes p
set invalidated_at = now(), invalidation_reason = 'replaced'
from ranked r where p.id = r.id and r.booking_rank > 1;
with ranked as (
  select id, row_number() over (partition by pass_code order by issued_at, id) as code_rank
  from public.studioflow_slot_passes where invalidated_at is null
)
update public.studioflow_slot_passes p
set invalidated_at = now(), invalidation_reason = 'replaced'
from ranked r where p.id = r.id and r.code_rank > 1;

create unique index if not exists studioflow_slot_pass_active_code_uidx
  on public.studioflow_slot_passes(pass_code) where invalidated_at is null;
create unique index if not exists studioflow_slot_pass_active_booking_uidx
  on public.studioflow_slot_passes(booking_id) where invalidated_at is null;
create index if not exists studioflow_slot_pass_history_idx
  on public.studioflow_slot_passes(booking_id, issued_at desc);

alter table public.studioflow_slot_passes enable row level security;
revoke all on table public.studioflow_slot_passes from public,anon,authenticated,service_role;
grant select on table public.studioflow_slot_passes to authenticated;
do $$
declare p record;
begin
 for p in select policyname from pg_policies where schemaname='public' and tablename='studioflow_slot_passes'
 loop execute format('drop policy %I on public.studioflow_slot_passes',p.policyname); end loop;
end;
$$;
create policy studioflow_slot_pass_read on public.studioflow_slot_passes
 for select to authenticated using(customer_id=(select auth.uid()) or owner_id=(select auth.uid()));
create index if not exists studioflow_slot_pass_owner_history_idx on public.studioflow_slot_passes(owner_id,issued_at desc);
create index if not exists studioflow_slot_pass_customer_history_idx on public.studioflow_slot_passes(customer_id,issued_at desc) where customer_id is not null;

create or replace function studioflow_private.issue_booking_slot_pass(p_booking uuid)
returns public.studioflow_slot_passes
language plpgsql security definer set search_path = '' as $$
declare b public.studioflow_bookings%rowtype; p public.studioflow_slot_passes%rowtype;
        entropy bytea; n bigint; candidate text; attempt integer;
begin
  select * into b from public.studioflow_bookings where id = p_booking for update;
  if not found then raise exception 'Booking not found'; end if;
  if b.status <> 'confirmed' or coalesce(b.payload->>'demo','false')='true' then raise exception 'Only confirmed non-demo bookings can receive a slot pass'; end if;
  select * into p from public.studioflow_slot_passes
   where booking_id = b.id and invalidated_at is null and slot_revision=greatest(coalesce(b.slot_revision,1),1) for update;
  if found then
    update public.studioflow_bookings set slot_pass_code=p.pass_code where id=b.id and slot_pass_code is distinct from p.pass_code;
    return p;
  end if;
  for attempt in 1..64 loop
    entropy := extensions.gen_random_bytes(4);
    n := (get_byte(entropy,0)::bigint * 16777216 + get_byte(entropy,1)::bigint * 65536
      + get_byte(entropy,2)::bigint * 256 + get_byte(entropy,3)::bigint) % 1000000;
    candidate := 'NX-' || lpad(n::text, 6, '0');
    perform pg_advisory_xact_lock(hashtextextended('slot-pass:' || candidate, 0));
    if exists(select 1 from public.studioflow_slot_passes
              where pass_code = candidate) then continue; end if;
    begin
      insert into public.studioflow_slot_passes(booking_id, owner_id, customer_id, pass_code, slot_revision)
      values (b.id, b.owner_id, b.customer_id, candidate, greatest(b.slot_revision,1)) returning * into p;
      update public.studioflow_bookings set slot_pass_code=p.pass_code where id=b.id and slot_pass_code is distinct from p.pass_code;
      return p;
    exception when unique_violation then
      -- Index-level race or a simultaneous creation: return the winner for this booking,
      -- otherwise retry with fresh cryptographic entropy.
      select * into p from public.studioflow_slot_passes
       where booking_id = b.id and invalidated_at is null;
      if found then
        update public.studioflow_bookings set slot_pass_code=p.pass_code where id=b.id and slot_pass_code is distinct from p.pass_code;
        return p;
      end if;
    end;
  end loop;
  raise exception 'Could not allocate a unique active slot pass after retries';
end;
$$;

create or replace function studioflow_private.booking_slot_pass_lifecycle()
returns trigger language plpgsql security definer set search_path='' as $$
declare slot_changed boolean:=false; demo_activated boolean:=false; temporary_cancel boolean:=false;
begin
 if tg_op='INSERT' then new.slot_revision:=1; new.slot_pass_code:=null; return new; end if;
 slot_changed:=new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
   or new.stylist_id is distinct from old.stylist_id or new.branch_id is distinct from old.branch_id;
 demo_activated:=coalesce(new.payload->>'demo','false')='true' and coalesce(old.payload->>'demo','false')<>'true';
 temporary_cancel:=old.status='confirmed' and new.status='cancelled'
   and coalesce(current_setting('studioflow.android_temporary_move',true),'')='yes';
 new.slot_revision:=greatest(coalesce(old.slot_revision,1),1);
 if slot_changed then
  new.slot_revision:=greatest(coalesce(old.slot_revision,1),1)+1;
  update public.studioflow_slot_passes set invalidated_at=now(),
    invalidation_reason=case when new.status='cancelled' then 'cancelled'
      when new.status<>'confirmed' then 'status_changed' else 'rescheduled' end
    where booking_id=old.id and invalidated_at is null;
  new.slot_pass_code:=null;
 elsif old.status='confirmed' and new.status is distinct from 'confirmed' and not temporary_cancel then
  update public.studioflow_slot_passes set invalidated_at=now(),
    invalidation_reason=case when new.status='cancelled' then 'cancelled' else 'status_changed' end
    where booking_id=old.id and invalidated_at is null;
  new.slot_pass_code:=null;
 elsif demo_activated then
  update public.studioflow_slot_passes set invalidated_at=now(),invalidation_reason='status_changed'
    where booking_id=old.id and invalidated_at is null;
  new.slot_pass_code:=null;
 elsif new.status<>'confirmed' and not temporary_cancel then new.slot_pass_code:=null;
 end if;
 return new;
end;
$$;

-- The BEFORE lifecycle trigger handles revision and invalidation; issuance must
-- happen AFTER the row exists so the history FK is valid.
create or replace function studioflow_private.issue_confirmed_booking_slot_pass()
returns trigger language plpgsql security definer set search_path='' as $$
declare should_issue boolean:=false;
begin
 if new.status<>'confirmed' or coalesce(new.payload->>'demo','false')='true' then return new; end if;
 if tg_op='INSERT' then should_issue:=true;
 else
  should_issue:=old.status is distinct from 'confirmed'
   or new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
   or new.stylist_id is distinct from old.stylist_id or new.branch_id is distinct from old.branch_id
   or new.slot_pass_code is distinct from old.slot_pass_code
   or (coalesce(old.payload->>'demo','false')='true' and coalesce(new.payload->>'demo','false')<>'true');
 end if;
 if should_issue then perform studioflow_private.issue_booking_slot_pass(new.id); end if;
 return new;
end;
$$;

drop trigger if exists studioflow_booking_slot_pass_lifecycle on public.studioflow_bookings;
create trigger studioflow_booking_slot_pass_lifecycle
before insert or update of status, starts_at, ends_at, stylist_id, branch_id, slot_revision, slot_pass_code, payload on public.studioflow_bookings
for each row execute function studioflow_private.booking_slot_pass_lifecycle();
drop trigger if exists studioflow_issue_confirmed_slot_pass on public.studioflow_bookings;
drop trigger if exists studioflow_a_issue_confirmed_slot_pass on public.studioflow_bookings;
create trigger studioflow_a_issue_confirmed_slot_pass
after insert or update of status, starts_at, ends_at, stylist_id, branch_id, slot_pass_code, payload on public.studioflow_bookings
for each row execute function studioflow_private.issue_confirmed_booking_slot_pass();

create or replace function public.studioflow_issue_booking_slot_pass(p_booking uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.studioflow_slot_passes%rowtype; b public.studioflow_bookings%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted server role required' using errcode = '42501';
  end if;
  p := studioflow_private.issue_booking_slot_pass(p_booking);
  select * into b from public.studioflow_bookings where id = p_booking;
  return jsonb_build_object('id',b.id,'booking_reference',b.booking_reference,
    'slot_pass_code',p.pass_code,'slot_revision',p.slot_revision,'issued_at',p.issued_at);
end $$;
revoke all on function studioflow_private.generate_booking_reference() from public, anon, authenticated, service_role;
revoke all on function studioflow_private.booking_reference_guard() from public, anon, authenticated, service_role;
revoke all on function studioflow_private.issue_booking_slot_pass(uuid) from public, anon, authenticated, service_role;
revoke all on function studioflow_private.booking_slot_pass_lifecycle() from public, anon, authenticated, service_role;
revoke all on function studioflow_private.issue_confirmed_booking_slot_pass() from public, anon, authenticated, service_role;
revoke all on function public.studioflow_issue_booking_slot_pass(uuid) from public, anon, authenticated, service_role;
grant execute on function public.studioflow_issue_booking_slot_pass(uuid) to service_role;

-- Invalidate incompatible active history without deleting historical rows.
update public.studioflow_slot_passes p
 set invalidated_at=now(),
     invalidation_reason=case
       when b.status='cancelled' then 'cancelled'
       when b.status<>'confirmed' or coalesce(b.payload->>'demo','false')='true' then 'status_changed'
       when p.pass_code !~ '^NX-[0-9]{6}$' then 'replaced'
       else 'rescheduled' end
 from public.studioflow_bookings b
 where b.id=p.booking_id and p.invalidated_at is null
  and (b.status<>'confirmed' or coalesce(b.payload->>'demo','false')='true'
    or p.slot_revision<>greatest(coalesce(b.slot_revision,1),1) or p.pass_code !~ '^NX-[0-9]{6}$');

-- Backfill all legacy confirmed rows through the same locked, idempotent issuer.
do $$
declare b record;
begin
  for b in select id from public.studioflow_bookings where status = 'confirmed' and coalesce(payload->>'demo','false') <> 'true' order by created_at, id
  loop
    perform studioflow_private.issue_booking_slot_pass(b.id);
  end loop;
end $$;
 then null else now() end,
 case when b.status='confirmed' and coalesce(b.payload->>'demo','false')<>'true'
           and b.slot_pass_code ~ '^NX-[0-9]{6}
-- Preserve one oldest row per booking and one active holder per code; invalidate all others.
with ranked as (
  select id, row_number() over (partition by booking_id order by issued_at, id) as booking_rank
  from public.studioflow_slot_passes where invalidated_at is null
)
update public.studioflow_slot_passes p
set invalidated_at = now(), invalidation_reason = 'replaced'
from ranked r where p.id = r.id and r.booking_rank > 1;
with ranked as (
  select id, row_number() over (partition by pass_code order by issued_at, id) as code_rank
  from public.studioflow_slot_passes where invalidated_at is null
)
update public.studioflow_slot_passes p
set invalidated_at = now(), invalidation_reason = 'replaced'
from ranked r where p.id = r.id and r.code_rank > 1;

create unique index if not exists studioflow_slot_pass_active_code_uidx
  on public.studioflow_slot_passes(pass_code) where invalidated_at is null;
create unique index if not exists studioflow_slot_pass_active_booking_uidx
  on public.studioflow_slot_passes(booking_id) where invalidated_at is null;
create index if not exists studioflow_slot_pass_history_idx
  on public.studioflow_slot_passes(booking_id, issued_at desc);

alter table public.studioflow_slot_passes enable row level security;
revoke all on public.studioflow_slot_passes from anon, authenticated;
grant select on public.studioflow_slot_passes to authenticated;
drop policy if exists studioflow_slot_pass_read on public.studioflow_slot_passes;
create policy studioflow_slot_pass_read on public.studioflow_slot_passes
for select to authenticated using (
  customer_id = (select auth.uid()) or owner_id = (select auth.uid())
);

create or replace function studioflow_private.issue_booking_slot_pass(p_booking uuid)
returns public.studioflow_slot_passes
language plpgsql security definer set search_path = '' as $$
declare b public.studioflow_bookings%rowtype; p public.studioflow_slot_passes%rowtype;
        entropy bytea; n bigint; candidate text; attempt integer;
begin
  select * into b from public.studioflow_bookings where id = p_booking for update;
  if not found then raise exception 'Booking not found'; end if;
  if b.status <> 'confirmed' then raise exception 'Only confirmed bookings can receive a slot pass'; end if;
  select * into p from public.studioflow_slot_passes
   where booking_id = b.id and invalidated_at is null for update;
  if found then
    update public.studioflow_bookings set slot_pass_code=p.pass_code where id=b.id and slot_pass_code is distinct from p.pass_code;
    return p;
  end if;
  for attempt in 1..64 loop
    entropy := extensions.gen_random_bytes(4);
    n := (get_byte(entropy,0)::bigint * 16777216 + get_byte(entropy,1)::bigint * 65536
      + get_byte(entropy,2)::bigint * 256 + get_byte(entropy,3)::bigint) % 1000000;
    candidate := 'NX-' || lpad(n::text, 6, '0');
    perform pg_advisory_xact_lock(hashtextextended('slot-pass:' || candidate, 0));
    if exists(select 1 from public.studioflow_slot_passes
              where pass_code = candidate and invalidated_at is null) then continue; end if;
    begin
      insert into public.studioflow_slot_passes(booking_id, owner_id, customer_id, pass_code, slot_revision)
      values (b.id, b.owner_id, b.customer_id, candidate, greatest(b.slot_revision,1)) returning * into p;
      update public.studioflow_bookings set slot_pass_code=p.pass_code where id=b.id and slot_pass_code is distinct from p.pass_code;
      return p;
    exception when unique_violation then
      -- Index-level race or a simultaneous creation: return the winner for this booking,
      -- otherwise retry with fresh cryptographic entropy.
      select * into p from public.studioflow_slot_passes
       where booking_id = b.id and invalidated_at is null;
      if found then
        update public.studioflow_bookings set slot_pass_code=p.pass_code where id=b.id and slot_pass_code is distinct from p.pass_code;
        return p;
      end if;
    end;
  end loop;
  raise exception 'Could not allocate a unique active slot pass after retries';
end;
$$;

create or replace function studioflow_private.booking_slot_pass_lifecycle()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (
    new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
    or new.stylist_id is distinct from old.stylist_id or new.branch_id is distinct from old.branch_id
  ) then
    new.slot_revision := greatest(coalesce(old.slot_revision,1),1) + 1;
  end if;

  if tg_op = 'UPDATE' and new.status = 'cancelled' and old.status is distinct from new.status then
    update public.studioflow_slot_passes set invalidated_at = now(), invalidation_reason = 'cancelled'
      where booking_id = old.id and invalidated_at is null;
    new.slot_pass_code := null;
    return new;
  end if;

  if tg_op = 'UPDATE' and (
    new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
    or new.stylist_id is distinct from old.stylist_id or new.branch_id is distinct from old.branch_id
  ) then
    update public.studioflow_slot_passes set invalidated_at = now(), invalidation_reason = 'rescheduled'
      where booking_id = old.id and invalidated_at is null;
    new.slot_pass_code := null;
  end if;

  return new;
end;
$$;

-- The BEFORE lifecycle trigger handles revision and invalidation; issuance must
-- happen AFTER the row exists so the history FK is valid.
create or replace function studioflow_private.issue_confirmed_booking_slot_pass()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status is distinct from 'confirmed'
    or new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
    or new.stylist_id is distinct from old.stylist_id) then
    perform studioflow_private.issue_booking_slot_pass(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists studioflow_booking_slot_pass_lifecycle on public.studioflow_bookings;
create trigger studioflow_booking_slot_pass_lifecycle
before update of status, starts_at, ends_at, stylist_id, branch_id on public.studioflow_bookings
for each row execute function studioflow_private.booking_slot_pass_lifecycle();
drop trigger if exists studioflow_issue_confirmed_slot_pass on public.studioflow_bookings;
drop trigger if exists studioflow_a_issue_confirmed_slot_pass on public.studioflow_bookings;
create trigger studioflow_a_issue_confirmed_slot_pass
after insert or update of status, starts_at, ends_at, stylist_id, branch_id on public.studioflow_bookings
for each row execute function studioflow_private.issue_confirmed_booking_slot_pass();

create or replace function public.studioflow_issue_booking_slot_pass(p_booking uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.studioflow_slot_passes%rowtype; b public.studioflow_bookings%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted server role required' using errcode = '42501';
  end if;
  p := studioflow_private.issue_booking_slot_pass(p_booking);
  select * into b from public.studioflow_bookings where id = p_booking;
  return jsonb_build_object('id',b.id,'booking_reference',b.booking_reference,
    'slot_pass_code',p.pass_code,'slot_revision',p.slot_revision,'issued_at',p.issued_at);
end $$;
revoke all on function studioflow_private.generate_booking_reference() from public, anon, authenticated;
revoke all on function studioflow_private.booking_reference_guard() from public, anon, authenticated;
revoke all on function studioflow_private.issue_booking_slot_pass(uuid) from public, anon, authenticated;
revoke all on function studioflow_private.booking_slot_pass_lifecycle() from public, anon, authenticated;
revoke all on function studioflow_private.issue_confirmed_booking_slot_pass() from public, anon, authenticated;
revoke all on function public.studioflow_issue_booking_slot_pass(uuid) from public, anon, authenticated;
grant execute on function public.studioflow_issue_booking_slot_pass(uuid) to service_role;

-- Retire stale passes left by interrupted/partial rollouts before re-issuing.
update public.studioflow_slot_passes p
set invalidated_at = now(),
    invalidation_reason = case when b.status = 'cancelled' then 'cancelled' else 'rescheduled' end
from public.studioflow_bookings b
where b.id = p.booking_id and p.invalidated_at is null
  and (b.status = 'cancelled' or p.slot_revision <> greatest(b.slot_revision,1));
update public.studioflow_bookings b set slot_pass_code = null
where b.status <> 'confirmed' and b.slot_pass_code is not null;

-- Backfill all legacy confirmed rows through the same locked, idempotent issuer.
do $$
declare b record;
begin
  for b in select id from public.studioflow_bookings where status = 'confirmed' order by created_at, id
  loop
    perform studioflow_private.issue_booking_slot_pass(b.id);
  end loop;
end $$;
 then null
      when b.status='cancelled' then 'cancelled' else 'replaced' end,
 now()
from public.studioflow_bookings b
where b.slot_pass_code is not null and not exists(
 select 1 from public.studioflow_slot_passes p where p.booking_id=b.id
 and p.pass_code=b.slot_pass_code and p.slot_revision=greatest(coalesce(b.slot_revision,1),1)
);

-- Heal partial/legacy rollouts with duplicate active rows before unique indexes.
-- Preserve one oldest row per booking and one active holder per code; invalidate all others.
with ranked as (
  select id, row_number() over (partition by booking_id order by issued_at, id) as booking_rank
  from public.studioflow_slot_passes where invalidated_at is null
)
update public.studioflow_slot_passes p
set invalidated_at = now(), invalidation_reason = 'replaced'
from ranked r where p.id = r.id and r.booking_rank > 1;
with ranked as (
  select id, row_number() over (partition by pass_code order by issued_at, id) as code_rank
  from public.studioflow_slot_passes where invalidated_at is null
)
update public.studioflow_slot_passes p
set invalidated_at = now(), invalidation_reason = 'replaced'
from ranked r where p.id = r.id and r.code_rank > 1;

create unique index if not exists studioflow_slot_pass_active_code_uidx
  on public.studioflow_slot_passes(pass_code) where invalidated_at is null;
create unique index if not exists studioflow_slot_pass_active_booking_uidx
  on public.studioflow_slot_passes(booking_id) where invalidated_at is null;
create index if not exists studioflow_slot_pass_history_idx
  on public.studioflow_slot_passes(booking_id, issued_at desc);

alter table public.studioflow_slot_passes enable row level security;
revoke all on public.studioflow_slot_passes from anon, authenticated;
grant select on public.studioflow_slot_passes to authenticated;
drop policy if exists studioflow_slot_pass_read on public.studioflow_slot_passes;
create policy studioflow_slot_pass_read on public.studioflow_slot_passes
for select to authenticated using (
  customer_id = (select auth.uid()) or owner_id = (select auth.uid())
);

create or replace function studioflow_private.issue_booking_slot_pass(p_booking uuid)
returns public.studioflow_slot_passes
language plpgsql security definer set search_path = '' as $$
declare b public.studioflow_bookings%rowtype; p public.studioflow_slot_passes%rowtype;
        entropy bytea; n bigint; candidate text; attempt integer;
begin
  select * into b from public.studioflow_bookings where id = p_booking for update;
  if not found then raise exception 'Booking not found'; end if;
  if b.status <> 'confirmed' then raise exception 'Only confirmed bookings can receive a slot pass'; end if;
  select * into p from public.studioflow_slot_passes
   where booking_id = b.id and invalidated_at is null for update;
  if found then
    update public.studioflow_bookings set slot_pass_code=p.pass_code where id=b.id and slot_pass_code is distinct from p.pass_code;
    return p;
  end if;
  for attempt in 1..64 loop
    entropy := extensions.gen_random_bytes(4);
    n := (get_byte(entropy,0)::bigint * 16777216 + get_byte(entropy,1)::bigint * 65536
      + get_byte(entropy,2)::bigint * 256 + get_byte(entropy,3)::bigint) % 1000000;
    candidate := 'NX-' || lpad(n::text, 6, '0');
    perform pg_advisory_xact_lock(hashtextextended('slot-pass:' || candidate, 0));
    if exists(select 1 from public.studioflow_slot_passes
              where pass_code = candidate and invalidated_at is null) then continue; end if;
    begin
      insert into public.studioflow_slot_passes(booking_id, owner_id, customer_id, pass_code, slot_revision)
      values (b.id, b.owner_id, b.customer_id, candidate, greatest(b.slot_revision,1)) returning * into p;
      update public.studioflow_bookings set slot_pass_code=p.pass_code where id=b.id and slot_pass_code is distinct from p.pass_code;
      return p;
    exception when unique_violation then
      -- Index-level race or a simultaneous creation: return the winner for this booking,
      -- otherwise retry with fresh cryptographic entropy.
      select * into p from public.studioflow_slot_passes
       where booking_id = b.id and invalidated_at is null;
      if found then
        update public.studioflow_bookings set slot_pass_code=p.pass_code where id=b.id and slot_pass_code is distinct from p.pass_code;
        return p;
      end if;
    end;
  end loop;
  raise exception 'Could not allocate a unique active slot pass after retries';
end;
$$;

create or replace function studioflow_private.booking_slot_pass_lifecycle()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (
    new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
    or new.stylist_id is distinct from old.stylist_id or new.branch_id is distinct from old.branch_id
  ) then
    new.slot_revision := greatest(coalesce(old.slot_revision,1),1) + 1;
  end if;

  if tg_op = 'UPDATE' and new.status = 'cancelled' and old.status is distinct from new.status then
    update public.studioflow_slot_passes set invalidated_at = now(), invalidation_reason = 'cancelled'
      where booking_id = old.id and invalidated_at is null;
    new.slot_pass_code := null;
    return new;
  end if;

  if tg_op = 'UPDATE' and (
    new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
    or new.stylist_id is distinct from old.stylist_id or new.branch_id is distinct from old.branch_id
  ) then
    update public.studioflow_slot_passes set invalidated_at = now(), invalidation_reason = 'rescheduled'
      where booking_id = old.id and invalidated_at is null;
    new.slot_pass_code := null;
  end if;

  return new;
end;
$$;

-- The BEFORE lifecycle trigger handles revision and invalidation; issuance must
-- happen AFTER the row exists so the history FK is valid.
create or replace function studioflow_private.issue_confirmed_booking_slot_pass()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status is distinct from 'confirmed'
    or new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
    or new.stylist_id is distinct from old.stylist_id) then
    perform studioflow_private.issue_booking_slot_pass(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists studioflow_booking_slot_pass_lifecycle on public.studioflow_bookings;
create trigger studioflow_booking_slot_pass_lifecycle
before update of status, starts_at, ends_at, stylist_id, branch_id on public.studioflow_bookings
for each row execute function studioflow_private.booking_slot_pass_lifecycle();
drop trigger if exists studioflow_issue_confirmed_slot_pass on public.studioflow_bookings;
drop trigger if exists studioflow_a_issue_confirmed_slot_pass on public.studioflow_bookings;
create trigger studioflow_a_issue_confirmed_slot_pass
after insert or update of status, starts_at, ends_at, stylist_id, branch_id on public.studioflow_bookings
for each row execute function studioflow_private.issue_confirmed_booking_slot_pass();

create or replace function public.studioflow_issue_booking_slot_pass(p_booking uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.studioflow_slot_passes%rowtype; b public.studioflow_bookings%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted server role required' using errcode = '42501';
  end if;
  p := studioflow_private.issue_booking_slot_pass(p_booking);
  select * into b from public.studioflow_bookings where id = p_booking;
  return jsonb_build_object('id',b.id,'booking_reference',b.booking_reference,
    'slot_pass_code',p.pass_code,'slot_revision',p.slot_revision,'issued_at',p.issued_at);
end $$;
revoke all on function studioflow_private.generate_booking_reference() from public, anon, authenticated;
revoke all on function studioflow_private.booking_reference_guard() from public, anon, authenticated;
revoke all on function studioflow_private.issue_booking_slot_pass(uuid) from public, anon, authenticated;
revoke all on function studioflow_private.booking_slot_pass_lifecycle() from public, anon, authenticated;
revoke all on function studioflow_private.issue_confirmed_booking_slot_pass() from public, anon, authenticated;
revoke all on function public.studioflow_issue_booking_slot_pass(uuid) from public, anon, authenticated;
grant execute on function public.studioflow_issue_booking_slot_pass(uuid) to service_role;

-- Retire stale passes left by interrupted/partial rollouts before re-issuing.
update public.studioflow_slot_passes p
set invalidated_at = now(),
    invalidation_reason = case when b.status = 'cancelled' then 'cancelled' else 'rescheduled' end
from public.studioflow_bookings b
where b.id = p.booking_id and p.invalidated_at is null
  and (b.status = 'cancelled' or p.slot_revision <> greatest(b.slot_revision,1));
update public.studioflow_bookings b set slot_pass_code = null
where b.status <> 'confirmed' and b.slot_pass_code is not null;

-- Backfill all legacy confirmed rows through the same locked, idempotent issuer.
do $$
declare b record;
begin
  for b in select id from public.studioflow_bookings where status = 'confirmed' order by created_at, id
  loop
    perform studioflow_private.issue_booking_slot_pass(b.id);
  end loop;
end $$;

create or replace function public.studioflow_customer_booking_pass(p_booking uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'reference',b.booking_reference,
  'slotPass',case when b.status='confirmed' and b.ends_at>now() and coalesce(b.payload->>'demo','false')<>'true'
   then (select p.pass_code from public.studioflow_slot_passes p where p.booking_id=b.id and p.invalidated_at is null
     and p.slot_revision=greatest(coalesce(b.slot_revision,1),1) order by p.issued_at desc limit 1)
   else null end,
  'status',b.status,'startsAt',b.starts_at,'endsAt',b.ends_at,
  'emailStatus',coalesce((select r.status from public.studioflow_booking_receipts r where r.booking_id=b.id and r.channel='customer_email'),'not_queued'),
  'whatsappStatus',coalesce((select r.status from public.studioflow_booking_receipts r where r.booking_id=b.id and r.channel='whatsapp'),'not_queued')
 )
 from public.studioflow_bookings b where b.id=p_booking and b.customer_id=(select auth.uid())
  and coalesce(b.payload->>'demo','false')<>'true';
$$;
revoke all on function public.studioflow_customer_booking_pass(uuid) from public,anon,authenticated,service_role;
grant execute on function public.studioflow_customer_booking_pass(uuid) to authenticated;
