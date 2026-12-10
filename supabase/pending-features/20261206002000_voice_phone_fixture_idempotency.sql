-- Shared, TEST-fixture-only idempotency ledger for synthetic voice phone events.
-- This migration only defines storage and an RPC; it does not enable the phone
-- fixture, configure credentials, connect SIP, or place/accept a real call.
--
-- The API stores SHA-256 hashes only. Raw fixture call IDs and event IDs are
-- never persisted. The function is callable only by service_role.

create schema if not exists private;

create table if not exists private.studioflow_voice_phone_fixture_events (
  key_hash text primary key
    check (key_hash ~ '^[0-9a-f]{64}$'),
  fingerprint text not null
    check (fingerprint ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null
);

create index if not exists studioflow_voice_phone_fixture_events_expiry_idx
  on private.studioflow_voice_phone_fixture_events (expires_at);

alter table private.studioflow_voice_phone_fixture_events enable row level security;

revoke all privileges on table private.studioflow_voice_phone_fixture_events
  from public, anon, authenticated, service_role;

grant usage on schema private to service_role;

create or replace function public.studioflow_voice_phone_fixture_claim(
  p_key_hash text,
  p_fingerprint text,
  p_ttl_seconds integer default 600
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
  inserted_rows integer := 0;
  stored_fingerprint text;
  now_at timestamptz := clock_timestamp();
begin
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$'
    or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid fixture idempotency hash'
      using errcode = '22023';
  end if;

  if p_ttl_seconds is null or p_ttl_seconds < 60 or p_ttl_seconds > 1800 then
    raise exception 'invalid fixture idempotency TTL'
      using errcode = '22023';
  end if;

  -- Bound cleanup work; the target key is also expired explicitly below.
  delete from private.studioflow_voice_phone_fixture_events
   where key_hash in (
     select key_hash
       from private.studioflow_voice_phone_fixture_events
      where expires_at <= now_at
      order by expires_at asc
      limit 100
   );

  delete from private.studioflow_voice_phone_fixture_events
   where key_hash = p_key_hash
     and expires_at <= now_at;

  insert into private.studioflow_voice_phone_fixture_events (
    key_hash,
    fingerprint,
    created_at,
    expires_at
  )
  values (
    p_key_hash,
    p_fingerprint,
    now_at,
    now_at + make_interval(secs => p_ttl_seconds::double precision)
  )
  on conflict (key_hash) do nothing;

  get diagnostics inserted_rows = row_count;

  if inserted_rows = 1 then
    return jsonb_build_object('status', 'created');
  end if;

  select fingerprint
    into stored_fingerprint
    from private.studioflow_voice_phone_fixture_events
   where key_hash = p_key_hash
     and expires_at > now_at;

  if stored_fingerprint = p_fingerprint then
    return jsonb_build_object('status', 'duplicate');
  end if;

  return jsonb_build_object('status', 'conflict');
end;
$$;

revoke all privileges on function public.studioflow_voice_phone_fixture_claim(text, text, integer)
  from public, anon, authenticated;
grant execute on function public.studioflow_voice_phone_fixture_claim(text, text, integer)
  to service_role;

comment on function public.studioflow_voice_phone_fixture_claim(text, text, integer) is
  'Atomically claims a hashed synthetic TEST phone fixture event; service_role only; never calls SIP or creates bookings.';
