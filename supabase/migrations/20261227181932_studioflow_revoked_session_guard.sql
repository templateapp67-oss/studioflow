begin;

-- Auth access JWTs can remain cryptographically valid after global sign-out.
-- Bind authenticated API access to the still-existing Auth session instead of
-- treating possession of an unexpired token as proof of an active session.
create or replace function studioflow_private.auth_session_is_active()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.sessions s
    where s.user_id = (select auth.uid())
      and s.id = case
        when (auth.jwt()->>'session_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (auth.jwt()->>'session_id')::uuid
        else null
      end
      and (s.not_after is null or s.not_after > now())
  );
$$;
revoke all on function studioflow_private.auth_session_is_active() from public, anon, authenticated;
grant execute on function studioflow_private.auth_session_is_active() to authenticated;

-- Keep the configured Data API pre-request hook and its existing MFA/recovery
-- semantics intact. Anonymous and service-role requests remain unchanged.
create or replace function public.studioflow_check_rest_session()
returns void
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if auth.jwt()->>'role' = 'authenticated' then
    if not studioflow_private.auth_session_is_active() then
      raise exception 'Sign in again: your session is no longer active' using errcode = '42501';
    end if;
    if not studioflow_private.mfa_session_allowed() then
      raise exception 'Verify your authenticator before continuing' using errcode = '42501';
    end if;
  end if;
end;
$$;
revoke all on function public.studioflow_check_rest_session() from public;
grant execute on function public.studioflow_check_rest_session() to anon, authenticated, service_role;

-- The notification publication is also consumed through Realtime, which does
-- not execute the Data API's pre-request hook. Preserve the existing tenant
-- policies and grants; this additional restrictive policy can only deny.
drop policy if exists studioflow_notification_active_session on public.in_app_notifications;
create policy studioflow_notification_active_session on public.in_app_notifications
  as restrictive for all to authenticated
  using ((select studioflow_private.auth_session_is_active()))
  with check ((select studioflow_private.auth_session_is_active()));

notify pgrst, 'reload schema';
commit;
