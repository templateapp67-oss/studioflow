alter table nexora_registration_private.rollout add column if not exists new_owner_since timestamptz;
update nexora_registration_private.rollout set new_owner_since=now() where singleton and enabled and new_owner_since is null;
-- Keep one registered number across customer and owner paths.
create unique index if not exists nexora_registration_activation_phone_unique
  on nexora_registration_private.activations(phone_key);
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
  if not exists(select 1 from nexora_registration_private.rollout where singleton and enabled) then
    if id_text is not null or proof is not null then
      raise exception 'Registration verification unavailable' using errcode='42501';
    end if;
    return new;
  end if;
  if (meta ? 'customer_referral_code' or (meta->>'source'='studioflow' and meta->>'role' in ('customer','owner'))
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

-- Do not authorize a new workspace via mutable role metadata.
create or replace function nexora_registration_private.guard_owner_activation()
returns trigger language plpgsql security definer set search_path='' as $$
declare cutoff timestamptz;
begin
  select new_owner_since into cutoff from nexora_registration_private.rollout where singleton and enabled;
  if cutoff is null then return new;end if;
  if exists(select 1 from auth.users u where u.id=new.user_id and u.created_at<cutoff)
    or exists(select 1 from public.studioflow_accounts a where a.user_id=new.user_id)
    or exists(select 1 from nexora_registration_private.activations a where a.user_id=new.user_id) then return new;end if;
  raise exception 'Verify your WhatsApp number before registration' using errcode='42501';
end $$;
revoke all on function nexora_registration_private.guard_owner_activation() from public,anon,authenticated,service_role;
create or replace trigger nexora_registration_owner_activation_guard before insert on public.studioflow_accounts
for each row execute function nexora_registration_private.guard_owner_activation();

-- Existing owner accounts remain untouched: only new owner identities pending
-- after the owner cutoff are gated, including direct workspace access.
create or replace function public.nexora_owner_registration_pending()
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from nexora_registration_private.rollout r join auth.users u on u.id=auth.uid()
    where r.singleton and r.enabled and r.new_owner_since is not null and u.created_at>=r.new_owner_since
      and not exists(select 1 from public.studioflow_accounts w where w.user_id=u.id)
      and not exists(select 1 from nexora_registration_private.activations a where a.user_id=u.id));
$$;
revoke all on function public.nexora_owner_registration_pending() from public,anon,authenticated,service_role;
grant execute on function public.nexora_owner_registration_pending() to authenticated;

-- Owner OAuth/account completion uses the verified Auth identity and
-- consumes the same unique proof, without inserting a customer profile.
create or replace function public.nexora_registration_complete_owner(
  p_uid uuid,p_kind text,p_phone text,p_id uuid,p_proof text,p_name text
) returns boolean language plpgsql security definer set search_path='' as $$
declare phone text:=nexora_registration_private.activation_phone(p_phone); verified_email text;
begin
  if p_uid is null or phone is null or p_kind not in ('google','account')
    or p_name is null or length(btrim(p_name)) not between 2 and 150 then return false;end if;
  if not public.nexora_registration_intent_eligible(p_kind,p_uid::text,phone) then return false;end if;
  if p_kind='google' then
    select lower(btrim(u.email)) into verified_email from auth.users u
      where u.id=p_uid and u.email_confirmed_at is not null
      and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='google');
    if verified_email is null then return false;end if;
    perform nexora_registration_private.consume_activation(p_uid,'email',verified_email,phone,p_id,p_proof);
    update nexora_registration_private.activations set method='google' where user_id=p_uid;
  else
    perform nexora_registration_private.consume_activation(p_uid,'account',p_uid::text,phone,p_id,p_proof);
  end if;
  -- Save verified contact on the existing shared profile: activation is the
  -- authority for verification, the profile is only the display/contact data.
  update public.profiles set whatsapp_number='+'||phone where id=p_uid;
  if not found then raise exception 'Owner profile unavailable' using errcode='42501';end if;
  return true;
end $$;
revoke all on function public.nexora_registration_complete_owner(uuid,text,text,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.nexora_registration_complete_owner(uuid,text,text,uuid,text,text) to service_role;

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
  if exists(select 1 from nexora_registration_private.activations a where a.phone_key=nexora_registration_private.activation_hmac('phone',p_phone)) then return false;end if;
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

-- Test-only global quota: 30/day and 150/calendar month, India time.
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
  -- Retain reservation history for the agreed testing period. No data deletion.
  if exists (select 1 from nexora_registration_private.challenges
      where subject_key=p_subject and expires_at > statement_timestamp()
      and phase in ('reserved','sent','verifying','verified')) then return false; end if;
  if (select count(*) from nexora_registration_private.reservations where created_at >= (date_trunc('month',statement_timestamp() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')) >= 150
      or (select count(*) from nexora_registration_private.reservations where created_at >= (date_trunc('day',statement_timestamp() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')) >= 30
      or (select count(*) from nexora_registration_private.reservations
          where created_at > statement_timestamp()-interval '1 hour') >= 30
      or (select count(*) from nexora_registration_private.reservations
          where (phone_key=p_phone or subject_key=p_subject) and created_at>statement_timestamp()-interval '24 hours') >= 5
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
