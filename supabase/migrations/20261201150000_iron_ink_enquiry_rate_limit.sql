-- G-03 · Per-IP and per-site ceilings for the public Template 12 enquiry intake.
--
-- `submit_ink_enquiry` is `security definer` and granted to `anon`, and RLS also
-- allows anonymous inserts into `public.ink_enquiries`, so the Edge Function is
-- not a chokepoint: anything enforced only in `iron-ink-public` can be bypassed
-- with the publishable key. The existing `ink_enquiries_rate_limit` trigger caps
-- 5 enquiries per 10 minutes per `(site_id, email)`/`(site_id, phone)`, but both
-- keys are attacker-supplied, so rotating the contact field bypasses it.
--
-- This migration adds a ceiling on the table itself, keyed by data the caller
-- cannot choose:
--   * per client address — 5 enquiries / 10 minutes, bucketed by a hash of the
--     proxy-reported address from the PostgREST request headers;
--   * per site — 60 enquiries / 10 minutes, which bounds a distributed flood on
--     one studio inbox.
-- Nothing here reads tenant data, changes RLS on existing tables, or replaces an
-- existing function or trigger; the contact-key trigger keeps running unchanged.
begin;

create table if not exists public.ink_enquiry_rate_limits (
  bucket_key text primary key,
  request_count integer not null default 0 check (request_count >= 0),
  window_started_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '10 minutes')
);
create index if not exists ink_enquiry_rate_limits_expiry_idx
  on public.ink_enquiry_rate_limits (expires_at);

-- Only the security-definer trigger below may touch the counters.
alter table public.ink_enquiry_rate_limits enable row level security;
revoke all on table public.ink_enquiry_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.ink_enquiry_rate_limits to service_role;

-- Client address from the request headers PostgREST exposes to the transaction.
-- The bucket is derived here, so an anonymous caller cannot choose or clear it;
-- a request without a usable address falls back to the per-site ceiling only.
create or replace function studioflow_ink_private.client_address_bucket()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_headers json := '{}'::json;
  v_address text;
begin
  begin
    v_headers := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  exception when others then
    v_headers := '{}'::json;
  end;
  v_address := btrim(split_part(
    coalesce(v_headers ->> 'cf-connecting-ip', v_headers ->> 'x-forwarded-for', ''),
    ',',
    1
  ));
  if v_address = '' or length(v_address) > 64 then
    return null;
  end if;
  -- md5 is enough here: the digest only stops the counter table from storing raw
  -- addresses, and the address space is far too small for the hash to be secret.
  return 'ip:' || md5('ink-enquiry:' || v_address);
end $$;
revoke all on function studioflow_ink_private.client_address_bucket() from public, anon, authenticated;

-- Atomic claim: one row per bucket, incremented or reset inside the statement, so
-- parallel inserts across Edge isolates cannot lose an increment.
create or replace function studioflow_ink_private.claim_enquiry_bucket(
  p_bucket_key text,
  p_window_seconds integer,
  p_max_attempts integer
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_bucket_key is null or p_bucket_key = ''
     or p_window_seconds is null or p_window_seconds not between 1 and 86400
     or p_max_attempts is null or p_max_attempts not between 1 and 100000 then
    raise exception 'Invalid enquiry rate limit parameters' using errcode = '22023';
  end if;

  insert into public.ink_enquiry_rate_limits as limits
    (bucket_key, request_count, window_started_at, expires_at)
  values (
    p_bucket_key,
    1,
    statement_timestamp(),
    statement_timestamp() + make_interval(secs => p_window_seconds)
  )
  on conflict (bucket_key) do update set
    request_count = case
      when limits.expires_at <= statement_timestamp() then 1
      when limits.request_count < 2147483647 then limits.request_count + 1
      else 2147483647
    end,
    window_started_at = case
      when limits.expires_at <= statement_timestamp() then statement_timestamp()
      else limits.window_started_at
    end,
    expires_at = case
      when limits.expires_at <= statement_timestamp() then statement_timestamp() + make_interval(secs => p_window_seconds)
      else limits.expires_at
    end
  returning limits.request_count into v_count;

  return v_count;
end $$;
revoke all on function studioflow_ink_private.claim_enquiry_bucket(text, integer, integer) from public, anon, authenticated;

create or replace function studioflow_ink_private.enforce_enquiry_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bucket text;
  v_count integer;
begin
  v_bucket := studioflow_ink_private.client_address_bucket();
  if v_bucket is not null then
    v_count := studioflow_ink_private.claim_enquiry_bucket(v_bucket, 600, 5);
    if v_count > 5 then
      raise exception 'Too many enquiries from this connection. Please try again later.'
        using errcode = '22023';
    end if;
  end if;

  v_count := studioflow_ink_private.claim_enquiry_bucket('site:' || new.site_id::text, 600, 60);
  if v_count > 60 then
    raise exception 'This studio is receiving too many enquiries right now. Please try again later.'
      using errcode = '22023';
  end if;

  return new;
end $$;
revoke all on function studioflow_ink_private.enforce_enquiry_rate_limit() from public, anon, authenticated;

drop trigger if exists ink_enquiries_ip_rate_limit on public.ink_enquiries;
create trigger ink_enquiries_ip_rate_limit
  before insert on public.ink_enquiries
  for each row execute function studioflow_ink_private.enforce_enquiry_rate_limit();

commit;
