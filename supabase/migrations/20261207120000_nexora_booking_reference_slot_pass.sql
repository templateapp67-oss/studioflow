-- NEXORA Phase 02: stable human reference and server-issued reservation passes.
-- Pass codes are identifiers only; they are not authorization credentials.

alter table public.appointments
  add column if not exists booking_reference text,
  add column if not exists slot_revision integer not null default 1;

create or replace function public.nexora_make_booking_reference()
returns text language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare candidate text;
begin
  -- Eight hexadecimal characters are human-readable while the UUID remains
  -- the immutable internal primary key. Unique constraint handles collisions.
  candidate := upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 8));
  return candidate;
end;
$$;

create or replace function public.nexora_ensure_booking_reference()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' and nullif(btrim(new.booking_reference), '') is null then
    new.booking_reference := public.nexora_make_booking_reference();
  elsif tg_op = 'UPDATE' and new.booking_reference is distinct from old.booking_reference then
    raise exception 'booking_reference is immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_nexora_booking_reference on public.appointments;
create trigger trg_nexora_booking_reference
before insert or update of booking_reference on public.appointments
for each row execute function public.nexora_ensure_booking_reference();

-- Existing rows are backfilled in-place; no notification/event table is written.
update public.appointments
set booking_reference = public.nexora_make_booking_reference()
where booking_reference is null or btrim(booking_reference) = '';

create unique index if not exists appointments_booking_reference_uidx
  on public.appointments(booking_reference);

create table if not exists public.nexora_slot_passes (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  pass_code text not null,
  slot_revision integer not null,
  issued_at timestamptz not null default now(),
  invalidated_at timestamptz,
  created_at timestamptz not null default now(),
  constraint nexora_slot_pass_format check (pass_code ~ '^NX-[0-9]{6}$'),
  constraint nexora_slot_pass_revision_positive check (slot_revision > 0)
);

-- A code cannot identify two concurrently valid reservations. Historical rows
-- remain retained; a code can only be reused after its prior pass is invalidated.
create unique index if not exists nexora_slot_pass_active_code_uidx
  on public.nexora_slot_passes(pass_code) where invalidated_at is null;
create unique index if not exists nexora_slot_pass_active_appointment_uidx
  on public.nexora_slot_passes(appointment_id) where invalidated_at is null;
create index if not exists nexora_slot_passes_appointment_idx
  on public.nexora_slot_passes(appointment_id, issued_at desc);

alter table public.nexora_slot_passes enable row level security;
drop policy if exists nexora_slot_pass_owner_select on public.nexora_slot_passes;
create policy nexora_slot_pass_owner_select on public.nexora_slot_passes
  for select using (owner_id = auth.uid());
-- No authenticated insert/update/delete policies: issuance/invalidation is trusted-server only.

create or replace function public.nexora_issue_slot_pass(p_appointment_id uuid)
returns table(pass_code text, booking_reference text, slot_revision integer, issued_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare a public.appointments%rowtype; generated text; attempt integer; active public.nexora_slot_passes%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'trusted server role required' using errcode = '42501';
  end if;
  select * into a from public.appointments where id = p_appointment_id for update;
  if not found then raise exception 'booking not found'; end if;
  if lower(coalesce(a.status, '')) <> 'confirmed' then
    raise exception 'only confirmed bookings may receive a slot pass';
  end if;
  select * into active from public.nexora_slot_passes
   where appointment_id = a.id and invalidated_at is null for update;
  if found then
    return query select active.pass_code, a.booking_reference, active.slot_revision, active.issued_at;
    return;
  end if;
  for attempt in 1..32 loop
    generated := 'NX-' || lpad(((get_byte(gen_random_bytes(4), 0)::bigint * 16777216
      + get_byte(gen_random_bytes(4), 1)::bigint * 65536
      + get_byte(gen_random_bytes(4), 2)::bigint * 256
      + get_byte(gen_random_bytes(4), 3)::bigint) % 1000000)::text, 6, '0');
    begin
      insert into public.nexora_slot_passes(appointment_id, owner_id, pass_code, slot_revision)
      values (a.id, a.owner_id, generated, greatest(coalesce(a.slot_revision, 1), 1));
      return query select p.pass_code, a.booking_reference, p.slot_revision, p.issued_at
      from public.nexora_slot_passes p where p.appointment_id = a.id and p.invalidated_at is null;
      return;
    exception when unique_violation then
      -- If another transaction inserted for this booking, return that stable pass;
      -- otherwise retry a cryptographically fresh candidate after the collision.
      select * into active from public.nexora_slot_passes
       where appointment_id = a.id and invalidated_at is null;
      if found then
        return query select active.pass_code, a.booking_reference, active.slot_revision, active.issued_at;
        return;
      end if;
    end;
  end loop;
  raise exception 'could not allocate a unique active slot pass after retries';
end;
$$;

revoke all on function public.nexora_make_booking_reference() from public, anon, authenticated;
revoke all on function public.nexora_ensure_booking_reference() from public, anon, authenticated;
revoke all on function public.nexora_issue_slot_pass(uuid) from public, anon, authenticated;
grant execute on function public.nexora_issue_slot_pass(uuid) to service_role;

-- Do not auto-issue pass codes during migration: this avoids generating passes
-- for legacy records whose confirmation/payment status has not been reconciled.
