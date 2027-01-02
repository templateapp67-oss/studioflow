-- Private registration state only. No auth triggers, existing user changes, or public endpoints.
-- Activation remains blocked until the trusted registration boundary is implemented.
-- Trusted server computes keyed, domain-separated HMAC digests from canonical
-- phone and verified registration subject. Raw OTP, phone, email and proof
-- secrets never enter this store. The caller must authenticate Google subject
-- and validate email/password signup subject before issuing a challenge.
create schema if not exists nexora_registration_private;
revoke all on schema nexora_registration_private from public, anon, authenticated;
grant usage on schema nexora_registration_private to service_role;

create table if not exists nexora_registration_private.challenges (
  phone_key text primary key check (phone_key ~ '^[0-9a-f]{64}$'),
  challenge_id uuid unique not null,
  subject_key text not null check (subject_key ~ '^[0-9a-f]{64}$'),
  phase text not null check (phase in ('reserved','sent','verifying','verified','consumed','failed')),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  proof_hash text unique check (proof_hash is null or proof_hash ~ '^[0-9a-f]{64}$'),
  verify_operation uuid,
  check (expires_at > created_at)
);
alter table nexora_registration_private.challenges enable row level security;
revoke all on table nexora_registration_private.challenges from public, anon, authenticated;
grant select, insert, update, delete on table nexora_registration_private.challenges to service_role;
drop policy if exists trusted_server on nexora_registration_private.challenges;
create policy trusted_server on nexora_registration_private.challenges
  for all to service_role using (true) with check (true);

-- Reservation history is intentionally separate from the replaceable challenge.
-- Retain only the last 24 hours; HMAC keys avoid storing raw contacts.
create table if not exists nexora_registration_private.reservations (
  challenge_id uuid primary key,
  phone_key text not null check (phone_key ~ '^[0-9a-f]{64}$'),
  subject_key text not null check (subject_key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null
);
create index if not exists nexora_registration_reservation_time on nexora_registration_private.reservations(created_at);
alter table nexora_registration_private.reservations enable row level security;
revoke all on table nexora_registration_private.reservations from public, anon, authenticated;
grant select, insert, delete on table nexora_registration_private.reservations to service_role;
drop policy if exists trusted_server on nexora_registration_private.reservations;
create policy trusted_server on nexora_registration_private.reservations
  for all to service_role using (true) with check (true);

-- Only one current challenge per phone, with a bounded cooldown. An expired
-- row can be replaced, but concurrent attempts cannot overwrite a live OTP.
create or replace function nexora_registration_private.reserve(p_phone text,p_subject text,p_id uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  if p_phone is null or p_phone !~ '^[0-9a-f]{64}$' or
     p_subject is null or p_subject !~ '^[0-9a-f]{64}$' or p_id is null then
    return false;
  end if;
  -- Serialize short database reservations across processes. Never hold this
  -- transaction while calling a network provider.
  perform pg_advisory_xact_lock(20261230,410);
  delete from nexora_registration_private.reservations
    where created_at <= statement_timestamp() - interval '24 hours';
  if exists (select 1 from nexora_registration_private.challenges
      where subject_key=p_subject and expires_at > statement_timestamp()
      and phase in ('reserved','sent','verifying','verified')) then return false; end if;
  if (select count(*) from nexora_registration_private.reservations) >= 150
      or (select count(*) from nexora_registration_private.reservations
          where created_at > statement_timestamp()-interval '1 hour') >= 30
      or (select count(*) from nexora_registration_private.reservations
          where phone_key=p_phone or subject_key=p_subject) >= 5
      or (select count(*) from nexora_registration_private.reservations
          where (phone_key=p_phone or subject_key=p_subject)
          and created_at > statement_timestamp()-interval '1 hour') >= 3
      or exists (select 1 from nexora_registration_private.reservations where challenge_id=p_id)
    then return false; end if;
  insert into nexora_registration_private.challenges(phone_key,challenge_id,subject_key,phase,created_at,expires_at)
    values(p_phone,p_id,p_subject,'reserved',statement_timestamp(),statement_timestamp()+interval '5 minutes')
    on conflict(phone_key) do update set
    challenge_id=excluded.challenge_id,subject_key=excluded.subject_key,phase='reserved',
    created_at=excluded.created_at,expires_at=excluded.expires_at,attempts=0,proof_hash=null,verify_operation=null
    where nexora_registration_private.challenges.expires_at <= statement_timestamp();
  get diagnostics n = row_count;
  if n=1 then
    insert into nexora_registration_private.reservations(challenge_id,phone_key,subject_key,created_at)
      values(p_id,p_phone,p_subject,statement_timestamp());
  end if;
  return n=1;
end $$;

-- Only positive provider send acknowledgement can mark sent. A failed or
-- uncertain send remains closed until expiry, avoiding late-send races.
create or replace function nexora_registration_private.sent(p_phone text,p_subject text,p_id uuid,p_success boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  update nexora_registration_private.challenges
  set phase=case when p_success is true then 'sent' else 'failed' end
  where phone_key=p_phone and subject_key=p_subject and challenge_id=p_id
    and phase='reserved' and expires_at>statement_timestamp();
  get diagnostics n = row_count;return n=1;
end $$;

-- Reserve exactly one verify operation; overlapping requests cannot verify
-- or increment independently. Each attempted provider verification counts.
create or replace function nexora_registration_private.begin_verify(p_phone text,p_subject text,p_id uuid,p_operation uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  if p_operation is null then return false;end if;
  update nexora_registration_private.challenges set phase='verifying',attempts=attempts+1,verify_operation=p_operation
  where phone_key=p_phone and subject_key=p_subject and challenge_id=p_id
    and phase='sent' and expires_at>statement_timestamp() and attempts<5;
  get diagnostics n = row_count;return n=1;
end $$;

-- Caller is the trusted service, not a browser. It passes a cryptographic
-- proof hash only after explicit gateway success. Network/ambiguous failures
-- must be terminal; the same OTP may already have been consumed upstream.
create or replace function nexora_registration_private.finish_verify(p_phone text,p_subject text,p_id uuid,p_operation uuid,p_outcome text,p_proof text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  if p_outcome not in ('verified','wrong_code','uncertain') or p_outcome is null then return false;end if;
  if p_outcome='verified' and (p_proof is null or p_proof !~ '^[0-9a-f]{64}$') then return false;end if;
  if p_outcome<>'verified' and p_proof is not null then return false;end if;
  update nexora_registration_private.challenges set
    phase=case when p_outcome='verified' then 'verified' when p_outcome='wrong_code' and attempts<5 then 'sent' else 'failed' end,
    proof_hash=case when p_outcome='verified' then p_proof else null end,
    verify_operation=null
  where phone_key=p_phone and subject_key=p_subject and challenge_id=p_id
    and phase='verifying' and verify_operation=p_operation and expires_at>statement_timestamp();
  get diagnostics n = row_count;return n=1;
end $$;

-- Must run within the same database transaction as authorized new-account
-- activation. A rolled-back registration also rolls back consumption.
create or replace function nexora_registration_private.consume(p_phone text,p_subject text,p_id uuid,p_proof text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  update nexora_registration_private.challenges set phase='consumed',proof_hash=null
  where phone_key=p_phone and subject_key=p_subject and challenge_id=p_id
    and phase='verified' and proof_hash=p_proof and expires_at>statement_timestamp();
  get diagnostics n = row_count;return n=1;
end $$;
revoke all on all functions in schema nexora_registration_private from public,anon,authenticated;
grant execute on all functions in schema nexora_registration_private to service_role;

-- Narrow PostgREST bridge for the trusted Edge service. The private schema
-- is not exposed and the activation proof consumer is deliberately absent.
create or replace function public.nexora_registration_challenge_rpc(
  p_action text, p_phone text, p_subject text, p_id uuid,
  p_success boolean default null, p_operation uuid default null,
  p_outcome text default null, p_proof text default null
) returns boolean language plpgsql security invoker set search_path='' as $$
begin
  case p_action
    when 'reserve' then
      if p_success is not null or p_operation is not null or p_outcome is not null or p_proof is not null then return false; end if;
      return nexora_registration_private.reserve(p_phone,p_subject,p_id);
    when 'sent' then
      if p_success is null or p_operation is not null or p_outcome is not null or p_proof is not null then return false; end if;
      return nexora_registration_private.sent(p_phone,p_subject,p_id,p_success);
    when 'begin_verify' then
      if p_success is not null or p_operation is null or p_outcome is not null or p_proof is not null then return false; end if;
      return nexora_registration_private.begin_verify(p_phone,p_subject,p_id,p_operation);
    when 'finish_verify' then
      if p_success is not null or p_operation is null or p_outcome is null then return false; end if;
      return nexora_registration_private.finish_verify(p_phone,p_subject,p_id,p_operation,p_outcome,p_proof);
    else return false;
  end case;
end $$;
revoke all on function public.nexora_registration_challenge_rpc(text,text,text,uuid,boolean,uuid,text,text) from public,anon,authenticated;
grant execute on function public.nexora_registration_challenge_rpc(text,text,text,uuid,boolean,uuid,text,text) to service_role;

-- Registration is deliberately disabled until the reviewed signup enforcement
-- and the live dedicated sender are accepted. Only a database administrator
-- may change the switch/cutover. No migration enables or modifies users.
create table if not exists nexora_registration_private.rollout (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  new_customer_since timestamptz,
  check (not enabled or new_customer_since is not null)
);
alter table nexora_registration_private.rollout enable row level security;
revoke all on nexora_registration_private.rollout from public,anon,authenticated,service_role;
insert into nexora_registration_private.rollout(singleton) values(true) on conflict do nothing;

-- The endpoint never trusts a caller-supplied Google user id. It passes the uid
-- from Auth getUser(access_token). No contact data, user record or reason
-- leaves this service-role-only boolean lookup.
create or replace function public.nexora_registration_intent_eligible(p_kind text,p_value text,p_phone text)
returns boolean language plpgsql security definer set search_path='' as $$
declare cutoff timestamptz; actor uuid;
begin
  select new_customer_since into cutoff from nexora_registration_private.rollout
    where singleton and enabled;
  if cutoff is null or p_value is null or p_phone is null or p_phone !~ '^91[6-9][0-9]{9}$' then return false; end if;
  if p_kind in ('google','account') then
    if p_value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
    actor:=p_value::uuid;
  else actor:=gen_random_uuid(); end if;
  -- Reuse the same canonical collision inventory as existing customer Auth.
  -- Never send a first-registration OTP to another account's claimed contact.
  if studioflow_android_private.customer_contact_overlap(actor,'+'||p_phone,'+'||p_phone)>0 then return false; end if;
  if p_kind='email' then
    if length(p_value)>254 or p_value !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        or p_value<>lower(btrim(p_value)) then return false; end if;
    return not exists(select 1 from auth.users u where lower(btrim(u.email))=p_value);
  elsif p_kind='phone' then
    if p_value !~ '^91[6-9][0-9]{9}$' then return false; end if;
    return not exists(select 1 from auth.users u where ltrim(u.phone,'+')=p_value);
  elsif p_kind in ('google','account') then
    if p_value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
    return exists(select 1 from auth.users u where u.id=p_value::uuid and u.created_at>=cutoff
      and not coalesce(u.is_anonymous,false)
      and (p_kind='account' or exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='google'))
      and not exists(select 1 from public.studioflow_android_profiles p where p.customer_id=u.id));
  end if;
  return false;
end $$;
revoke all on function public.nexora_registration_intent_eligible(text,text,text) from public,anon,authenticated;
grant execute on function public.nexora_registration_intent_eligible(text,text,text) to service_role;
