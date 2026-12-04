-- Version-control the device pairing token mint.
--
-- `public.nexora_create_notification_link()` is called by the web client
-- (src/components/BusinessNotificationLink.tsx) and the token it returns is a
-- 64-hex one-time device credential. It existed only in
-- backend/studioflow-android-foundation.sql, which is NOT part of the ordered
-- supabase/migrations/ chain, so a fresh deploy never created the function or
-- the table it writes to, and the "Create pairing link" button failed.
--
-- Idempotent: safe on a fresh project, on a project where the backend file was
-- applied by hand, and on a project where neither exists. Re-running it never
-- invalidates an already-minted token.
begin;

-- pgcrypto supplies gen_random_bytes(); the function deliberately references it
-- as extensions.gen_random_bytes() because it runs with an empty search_path.
do $$ begin
  create extension if not exists pgcrypto with schema extensions;
exception when insufficient_privilege then
  -- Already installed in the default schema by a superuser migration; the
  -- fully-qualified fallback below tolerates that placement.
  null;
end $$;

-- 1. Pairing tokens -------------------------------------------------------
-- One row per minted token. The device claims it once, which records used_at;
-- the owner can only ever read their own rows (the column is a credential).
create table if not exists public.studioflow_notification_links (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users(id) on delete cascade,
  token      text not null unique,
  created_at timestamptz not null default now(),
  used_at    timestamptz
);

-- Repair a pre-existing hand-applied copy that is missing the used_at column,
-- so "claimed once" stays observable rather than silently unenforced.
alter table public.studioflow_notification_links
  add column if not exists used_at timestamptz;

create index if not exists idx_studioflow_notification_links_owner_created
  on public.studioflow_notification_links (owner_id, created_at desc);

alter table public.studioflow_notification_links enable row level security;

-- 2. Row-level security: the owner reads their own tokens, nothing more -----
-- No insert/update/delete policy exists, so even if a write grant were added by
-- accident the policies still deny it. Minting goes through the SECURITY DEFINER
-- function below, which sets owner_id from auth.uid() and cannot be spoofed.
drop policy if exists notification_links_read_own on public.studioflow_notification_links;
create policy notification_links_read_own on public.studioflow_notification_links
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- Column-level select only: token is scoped to the owner by the policy above.
revoke all on public.studioflow_notification_links from public, anon, authenticated;
grant select (id, owner_id, token, created_at, used_at)
  on public.studioflow_notification_links to authenticated;
grant all on public.studioflow_notification_links to service_role;

-- 3. Mint ------------------------------------------------------------------
-- SECURITY DEFINER with an empty search_path and fully-qualified references, so
-- a shadowed function/operator cannot hijack the call. It only ever returns the
-- caller's own new token and cannot be told to mint for a different owner.
create or replace function public.nexora_create_notification_link()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  token text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  token := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.studioflow_notification_links (owner_id, token)
  values (auth.uid(), token);

  return token;
end
$$;

revoke all on function public.nexora_create_notification_link()
  from public, anon, authenticated;
grant execute on function public.nexora_create_notification_link()
  to authenticated, service_role;

commit;
