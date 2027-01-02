-- Only first-time Nexora customer registration. This migration is inert
-- while rollout.enabled=false. No existing Auth or profile rows are changed.
create table if not exists nexora_registration_private.activations (
  user_id uuid primary key references auth.users(id) on delete cascade deferrable initially deferred,
  phone_key text not null check(phone_key ~ '^[0-9a-f]{64}$'),
  method text not null check(method in ('email','phone','google','account')),
  verified_at timestamptz not null default statement_timestamp()
);
alter table nexora_registration_private.activations enable row level security;
revoke all on nexora_registration_private.activations from public,anon,authenticated,service_role;

-- The same 256-bit secret is configured in Vault and the dedicated Edge
-- service at release time. No key is stored in code, metadata or challenge
-- rows. Missing/invalid keys fail closed, not an optional bypass.
create or replace function nexora_registration_private.activation_hmac(p_domain text,p_value text)
returns text language plpgsql stable security invoker set search_path='' as $$
declare secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name='nexora_registration_hmac_key';
  if secret is null or secret !~* '^[0-9a-f]{64}$' or p_value is null then
    raise exception 'Registration verification unavailable' using errcode='42501';
  end if;
  return encode(extensions.hmac(convert_to('nexora-registration-v1:'||p_domain||':'||p_value,'UTF8'),decode(secret,'hex'),'sha256'),'hex');
end $$;

create or replace function nexora_registration_private.activation_phone(p_phone text)
returns text language sql immutable security invoker set search_path='' as $$
  select case when btrim(p_phone) ~ '^[6-9][0-9]{9}$' then '91'||btrim(p_phone)
    when btrim(p_phone) ~ '^\+?91[6-9][0-9]{9}$' then ltrim(btrim(p_phone),'+') else null end;
$$;

create or replace function nexora_registration_private.consume_activation(
  p_uid uuid,p_method text,p_subject text,p_phone text,p_id uuid,p_proof text
) returns void language plpgsql security invoker set search_path='' as $$
declare phone_key text;
begin
  if p_uid is null or p_method not in ('email','phone','google','account') or p_subject is null or p_phone is null or
     p_id is null or p_proof is null or p_proof !~ '^[0-9a-f]{64}$' then
    raise exception 'Verify your WhatsApp number before registration' using errcode='42501';
  end if;
  phone_key:=nexora_registration_private.activation_hmac('phone',p_phone);
  if not nexora_registration_private.consume(phone_key,
      nexora_registration_private.activation_hmac('subject',p_method||':'||p_subject),
      p_id,nexora_registration_private.activation_hmac('proof',p_proof)) then
    raise exception 'Verify your WhatsApp number before registration' using errcode='42501';
  end if;
  -- Both the consumed challenge and entitlement are rolled back on a later
  -- Auth uniqueness failure or failed profile insert. No client writes this.
  insert into nexora_registration_private.activations(user_id,phone_key,method)
    values(p_uid,phone_key,p_method);
end $$;
revoke all on function nexora_registration_private.activation_hmac(text,text) from public,anon,authenticated,service_role;
revoke all on function nexora_registration_private.activation_phone(text) from public,anon,authenticated,service_role;
revoke all on function nexora_registration_private.consume_activation(uuid,text,text,text,uuid,text) from public,anon,authenticated,service_role;

-- Standard email/password and existing phone/SMS signup use the same Auth
-- insert transaction, with actual new.email/new.phone as the subject. The two
-- opaque proof fields are untrusted input, validated against the private DB,
-- then removed before Auth stores metadata. They never become JWT claims.
create or replace function nexora_registration_private.guard_auth_signup()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  meta jsonb:=coalesce(new.raw_user_meta_data,'{}'::jsonb);
  id_text text:=meta->>'nexora_registration_challenge_id';
  proof text:=meta->>'nexora_registration_proof';
  phone text;
  method text;
  subject text;
begin
  new.raw_user_meta_data:=meta-'nexora_registration_challenge_id'-'nexora_registration_proof';
  if not exists(select 1 from nexora_registration_private.rollout where singleton and enabled) then return new;end if;
  if (meta ? 'customer_referral_code' or (meta->>'source'='studioflow' and meta->>'role'='customer')
      or id_text is not null or proof is not null) is not true then return new;end if;
  if id_text is null or id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Verify your WhatsApp number before registration' using errcode='42501';
  end if;
  phone:=nexora_registration_private.activation_phone(meta->>'whatsapp_number');
  if nullif(btrim(new.email),'') is not null then
    method:='email';subject:=lower(btrim(new.email));
  else
    method:='phone';subject:=nexora_registration_private.activation_phone(new.phone);
    if phone is distinct from subject then raise exception 'Verify your WhatsApp number before registration' using errcode='42501';end if;
  end if;
  perform nexora_registration_private.consume_activation(new.id,method,subject,phone,id_text::uuid,proof);
  return new;
end $$;
revoke all on function nexora_registration_private.guard_auth_signup() from public,anon,authenticated,service_role;
drop trigger if exists nexora_registration_auth_signup_guard on auth.users;
create trigger nexora_registration_auth_signup_guard before insert on auth.users
for each row execute function nexora_registration_private.guard_auth_signup();

-- Shared Auth is also used by owners/staff/other apps, so it is not globally
-- blocked. A new identity cannot create a Nexora customer profile by omitting
-- metadata, calling old direct RPCs, or supplying a forged client success flag.
-- Ignore an incidental legacy nested Auth trigger's attempt to make a customer
-- shell for an unrelated signup rather than rejecting that other app's account.
create or replace function nexora_registration_private.guard_customer_activation()
returns trigger language plpgsql security definer set search_path='' as $$
declare cutoff timestamptz;
begin
  select new_customer_since into cutoff from nexora_registration_private.rollout where singleton and enabled;
  if cutoff is null then return new;end if;
  if exists(select 1 from auth.users u where u.id=new.customer_id and u.created_at<cutoff)
    or exists(select 1 from nexora_registration_private.activations a where a.user_id=new.customer_id) then return new;end if;
  if auth.uid() is null and pg_trigger_depth()>1 then return null;end if;
  raise exception 'Verify your WhatsApp number before registration' using errcode='42501';
end $$;
revoke all on function nexora_registration_private.guard_customer_activation() from public,anon,authenticated,service_role;
drop trigger if exists nexora_registration_customer_activation_guard on public.studioflow_android_profiles;
create trigger nexora_registration_customer_activation_guard before insert on public.studioflow_android_profiles
for each row execute function nexora_registration_private.guard_customer_activation();

-- Server-owned status rather than an OAuth intent/localStorage heuristic.
-- Anonymous callers can learn only whether new signup verification is enabled;
-- authenticated callers can learn only their own current requirement.
create or replace function public.nexora_registration_required()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from nexora_registration_private.rollout where singleton and enabled);
$$;
revoke all on function public.nexora_registration_required() from public,anon,authenticated,service_role;
grant execute on function public.nexora_registration_required() to anon,authenticated,service_role;

create or replace function public.nexora_registration_pending()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from nexora_registration_private.rollout r join auth.users u on u.id=auth.uid()
    where r.singleton and r.enabled and u.created_at>=r.new_customer_since
    and not exists(select 1 from nexora_registration_private.activations a where a.user_id=u.id));
$$;
revoke all on function public.nexora_registration_pending() from public,anon,authenticated,service_role;
grant execute on function public.nexora_registration_pending() to authenticated;

-- Google and any already-authenticated newly created shared identity complete
-- the Nexora profile only through this trusted, service-role-only transaction.
-- Caller obtains uid from verified Auth getUser, never from request JSON.
create or replace function public.nexora_registration_complete_account(
  p_uid uuid,p_kind text,p_phone text,p_id uuid,p_proof text,p_name text,p_birth_date date
) returns boolean language plpgsql security definer set search_path='' as $$
declare phone text:=nexora_registration_private.activation_phone(p_phone);
begin
  if p_kind not in ('google','account') or p_uid is null or phone is null or
    p_name is null or length(btrim(p_name)) not between 2 and 150 or
    p_birth_date is null or p_birth_date<date '1900-01-01' or p_birth_date>(now() at time zone 'Asia/Kolkata')::date then return false;end if;
  if not public.nexora_registration_intent_eligible(p_kind,p_uid::text,phone) then return false;end if;
  perform nexora_registration_private.consume_activation(p_uid,p_kind,p_uid::text,phone,p_id,p_proof);
  -- Existing identity/phone uniqueness and shared-profile sync triggers still
  -- run; failures roll back both activation and challenge consumption.
  insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number,date_of_birth)
    values(p_uid,btrim(p_name),'+'||phone,'+'||phone,p_birth_date);
  return true;
end $$;
revoke all on function public.nexora_registration_complete_account(uuid,text,text,uuid,text,text,date) from public,anon,authenticated,service_role;
grant execute on function public.nexora_registration_complete_account(uuid,text,text,uuid,text,text,date) to service_role;
