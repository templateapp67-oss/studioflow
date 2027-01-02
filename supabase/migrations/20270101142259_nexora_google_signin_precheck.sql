-- Google sign-in lookup is a restricted, human-verified routing hint, never
-- authentication. Store only HMACs; no public access to Auth identities.
create table if not exists nexora_registration_private.google_signin_checks (
  id uuid primary key default gen_random_uuid(),
  email_key text not null check(email_key ~ '^[0-9a-f]{64}$'),
  source_key text not null check(source_key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default statement_timestamp()
);
alter table nexora_registration_private.google_signin_checks enable row level security;
revoke all on table nexora_registration_private.google_signin_checks from public,anon,authenticated,service_role;
create index if not exists nexora_google_signin_checks_time on nexora_registration_private.google_signin_checks(created_at);

create or replace function public.nexora_google_signin_precheck(p_email text,p_source text)
returns text language plpgsql security definer set search_path='' as $$
declare em text:=lower(btrim(p_email)); ek text; sk text; existing boolean; permitted boolean;
begin
  if em is null or length(em)>254 or em !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then return 'unavailable'; end if;
  if not exists(select 1 from nexora_registration_private.rollout where singleton and enabled) then return 'unavailable'; end if;
  ek:=nexora_registration_private.activation_hmac('google-signin-email',em);
  sk:=nexora_registration_private.activation_hmac('google-signin-source',coalesce(nullif(left(p_source,128),''),em));
  perform pg_advisory_xact_lock(20270101,419);
  delete from nexora_registration_private.google_signin_checks where created_at<=statement_timestamp()-interval '1 hour';
  if (select count(*) from nexora_registration_private.google_signin_checks)>=2000
    or (select count(*) from nexora_registration_private.google_signin_checks where source_key=sk and created_at>statement_timestamp()-interval '10 minutes')>=30
    or (select count(*) from nexora_registration_private.google_signin_checks where email_key=ek and created_at>statement_timestamp()-interval '10 minutes')>=8
    then return 'rate_limited';end if;
  insert into nexora_registration_private.google_signin_checks(email_key,source_key) values(ek,sk);
  select exists(select 1 from auth.users u where lower(btrim(u.email))=em),
         exists(select 1 from auth.users u where lower(btrim(u.email))=em and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=statement_timestamp()))
    into existing,permitted;
  if permitted then return 'signin';end if;
  if existing then return 'unavailable';end if;
  return 'signup';
end $$;
revoke all on function public.nexora_google_signin_precheck(text,text) from public,anon,authenticated,service_role;
grant execute on function public.nexora_google_signin_precheck(text,text) to service_role;
