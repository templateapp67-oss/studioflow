-- Reassert the already applied profile safety contract after the pending identity and DOB-sync migrations replace its functions.
-- Customer profile recovery against the live identity schema; no account/contact backfill.
create or replace function studioflow_android_private.normalize_phone_e164(p_phone text)
returns text
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
declare
  v_input text := btrim(coalesce(p_phone, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if v_input = '' then return null; end if;

  if left(v_input, 1) = '+' then
    if v_digits ~ '^91[6-9][0-9]{9}$' then return '+' || v_digits; end if;
    if left(v_digits, 2) <> '91' and v_digits ~ '^[1-9][0-9]{7,14}$' then return '+' || v_digits; end if;
    return null;
  end if;

  if v_digits ~ '^0091[6-9][0-9]{9}$' then return '+91' || substr(v_digits, 5); end if;
  if v_digits ~ '^[6-9][0-9]{9}$' then return '+91' || v_digits; end if;
  if v_digits ~ '^91[6-9][0-9]{9}$' then return '+' || v_digits; end if;
  if v_digits ~ '^0[6-9][0-9]{9}$' then return '+91' || substr(v_digits, 2); end if;
  return null;
end;
$$;

-- Customer claims deliberately use the same canonical value, then restrict it
-- to Indian mobile numbers. This prevents the claim inventory and Auth guards
-- from disagreeing about any supported Indian spelling.
create or replace function studioflow_android_private.normalize_indian_phone(p_phone text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when phone_e164 ~ '^\+91[6-9][0-9]{9}$' then phone_e164
    else null
  end
  from (
    select studioflow_android_private.normalize_phone_e164(p_phone) as phone_e164
  ) normalized;
$$;

-- Real ambiguity is derived from the same three source ledgers as the existing guards.
-- This helper is private, accepts no browser-supplied identity, and exposes only
-- the count of the signed-in customer's own conflicting contact values.
create or replace function studioflow_android_private.customer_contact_overlap(p_uid uuid,p_phone text,p_whatsapp text)
returns integer language sql stable security invoker set search_path='' as $$
  with requested(n) as (
    select distinct n from (values (studioflow_android_private.normalize_phone_e164(p_phone)),(studioflow_android_private.normalize_phone_e164(p_whatsapp))) v(n)
    where n is not null
  )
  select count(*)::integer from requested r where
    exists (select 1 from public.studioflow_android_profiles ap where ap.customer_id<>p_uid and r.n in (studioflow_android_private.normalize_phone_e164(ap.phone),studioflow_android_private.normalize_phone_e164(ap.whatsapp_number)))
    or exists (select 1 from public.profiles p where p.id<>p_uid and r.n in (studioflow_android_private.normalize_phone_e164(p.phone),studioflow_android_private.normalize_phone_e164(p.phone_number),studioflow_android_private.normalize_phone_e164(p.whatsapp),studioflow_android_private.normalize_phone_e164(p.whatsapp_number)))
    or exists (select 1 from auth.users u where u.id<>p_uid and r.n in (studioflow_android_private.normalize_phone_e164(u.phone),studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'phone'),studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'phone_number'),studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'whatsapp_number')));
$$;
revoke all on function studioflow_android_private.customer_contact_overlap(uuid,text,text) from public,anon,authenticated;

create or replace function studioflow_android_private.own_customer_profile_result()
returns jsonb language sql stable security invoker set search_path='' as $$
  select (to_jsonb(p)-'referred_by') || jsonb_build_object(
    'full_name',coalesce(nullif(p.full_name,'null'),''),
    'phone',coalesce(nullif(p.phone,'null'),''),
    'whatsapp_number',coalesce(nullif(p.whatsapp_number,'null'),''),
    'date_of_birth',coalesce(p.date_of_birth::text,''),
    'verified_phone_e164',case when u.phone_confirmed_at is not null then studioflow_android_private.normalize_phone_e164(u.phone) else null end,
    'phone_identity_conflict_count',c.n,
    'phone_identity_status',case when c.n>0 then 'ambiguous' when u.phone_confirmed_at is not null and studioflow_android_private.normalize_phone_e164(u.phone) is not null then 'verified' else 'unverified' end
  )
  from public.studioflow_android_profiles p join auth.users u on u.id=p.customer_id
  cross join lateral (select studioflow_android_private.customer_contact_overlap(p.customer_id,p.phone,p.whatsapp_number) n) c
  where p.customer_id=auth.uid();
$$;
revoke all on function studioflow_android_private.own_customer_profile_result() from public,anon,authenticated;
CREATE OR REPLACE FUNCTION studioflow_android_private.profile()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  meta jsonb;
  dob date;
  raw_dob text;
  v_name text;
  v_phone text;
  v_whatsapp text;
  v_verified_phone text;
  v_existing_name text;
  v_shared_phone text;
  v_shared_whatsapp text;
  v_shared_photo text;
begin
  if uid is null then raise exception 'Sign in required' using errcode='42501'; end if;
  -- Existing profiles are read-only: an INSERT ... ON CONFLICT runs INSERT
  -- triggers before conflict resolution and must not re-claim legacy contacts.
  if exists(select 1 from public.studioflow_android_profiles where customer_id=uid) then
    return studioflow_android_private.own_customer_profile_result();
  end if;

  select
    u.raw_user_meta_data,
    case when u.phone_confirmed_at is not null
      then studioflow_android_private.normalize_phone_e164(u.phone)
      else null end,
    nullif(btrim(p.full_name), ''),
    coalesce(nullif(btrim(p.phone), ''), nullif(btrim(p.phone_number), '')),
    coalesce(nullif(btrim(p.whatsapp_number), ''), nullif(btrim(p.whatsapp), '')),
    p.date_of_birth,
    p.customer_avatar_path
  into
    meta, v_verified_phone, v_existing_name, v_shared_phone,
    v_shared_whatsapp, dob, v_shared_photo
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = uid;

  if not found then raise exception 'Sign in required'; end if;

  v_name := left(coalesce(v_existing_name,
    nullif(nullif(btrim(meta->>'full_name'), ''), 'null'),
    nullif(nullif(btrim(meta->>'name'), ''), 'null'), ''), 150);

  v_whatsapp := coalesce(
    v_shared_whatsapp,
    nullif(nullif(btrim(meta->>'whatsapp_number'), ''), 'null')
  );
  v_whatsapp := studioflow_android_private.normalize_phone_e164(v_whatsapp);
  if v_whatsapp is not null and left(v_whatsapp, 3) <> '+91' then
    v_whatsapp := null;
  end if;

  v_phone := left(coalesce(
    v_verified_phone,
    studioflow_android_private.normalize_phone_e164(v_shared_phone),
    nullif(nullif(btrim(v_shared_phone), ''), 'null'),
    studioflow_android_private.normalize_phone_e164(meta->>'phone'),
    nullif(nullif(btrim(meta->>'phone'), ''), 'null'),
    studioflow_android_private.normalize_phone_e164(meta->>'phone_number'),
    nullif(nullif(btrim(meta->>'phone_number'), ''), 'null'),
    v_whatsapp, ''
  ), 30);

  raw_dob := meta->>'date_of_birth';
  if dob is null and raw_dob ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    begin
      dob := raw_dob::date;
    exception when datetime_field_overflow or invalid_datetime_format then
      dob := null;
    end;
  end if;
  if dob < date '1900-01-01'
     or dob > (now() at time zone 'Asia/Kolkata')::date then
    dob := null;
  end if;

  begin
    insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number,date_of_birth,photo_path)
      values(uid,v_name,v_phone,v_whatsapp,dob,v_shared_photo)
      on conflict(customer_id) do nothing;
  exception when unique_violation then
    if sqlerrm not like 'This phone or WhatsApp number is already associated with another Nexora account%' then raise; end if;
    insert into public.studioflow_android_profiles(customer_id,full_name,phone,date_of_birth,photo_path)
      values(uid,v_name,'',dob,v_shared_photo)
      on conflict(customer_id) do nothing;
  end;
  return studioflow_android_private.own_customer_profile_result();
end;
$function$
;

create or replace function studioflow_android_private.sync_customer_profile_to_shared()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  v_email text;
  v_phone_changed boolean := true;
  v_whatsapp_changed boolean := true;
begin
  if tg_op='UPDATE' then
    v_phone_changed := new.phone is distinct from old.phone;
    v_whatsapp_changed := new.whatsapp_number is distinct from old.whatsapp_number;
  else
    -- A minimal recovery shell cannot erase contacts already present in the shared profile.
    v_phone_changed := nullif(btrim(new.phone),'') is not null;
    v_whatsapp_changed := nullif(btrim(new.whatsapp_number),'') is not null;
  end if;
  select email into v_email from auth.users where id=new.customer_id;
  update public.profiles p set
    email=coalesce(v_email,p.email), full_name=case when nullif(btrim(to_jsonb(p)->>'salon_name'), '') is not null then p.full_name else coalesce(nullif(btrim(new.full_name),''),p.full_name) end,
    phone=case when v_phone_changed then nullif(btrim(new.phone),'') else p.phone end,
    phone_number=case when v_phone_changed then nullif(btrim(new.phone),'') else p.phone_number end,
    whatsapp=case when v_whatsapp_changed then nullif(btrim(new.whatsapp_number),'') else p.whatsapp end,
    whatsapp_number=case when v_whatsapp_changed then nullif(btrim(new.whatsapp_number),'') else p.whatsapp_number end,
    date_of_birth=coalesce(new.date_of_birth,p.date_of_birth),
    customer_avatar_path=coalesce(new.photo_path,p.customer_avatar_path),
    role=coalesce(p.role,'customer'), updated_at=now()
  where p.id=new.customer_id and (p.email is distinct from coalesce(v_email,p.email)
    or p.full_name is distinct from case when nullif(btrim(to_jsonb(p)->>'salon_name'), '') is not null then p.full_name else coalesce(nullif(btrim(new.full_name),''),p.full_name) end
    or (v_phone_changed and (p.phone is distinct from nullif(btrim(new.phone),'') or p.phone_number is distinct from nullif(btrim(new.phone),'')))
    or (v_whatsapp_changed and (p.whatsapp is distinct from nullif(btrim(new.whatsapp_number),'') or p.whatsapp_number is distinct from nullif(btrim(new.whatsapp_number),'')))
    or p.date_of_birth is distinct from coalesce(new.date_of_birth,p.date_of_birth)
    or p.customer_avatar_path is distinct from coalesce(new.photo_path,p.customer_avatar_path) or p.role is null);
  -- If a shared row already exists, even a no-op UPDATE must not attempt INSERT.
  if not found and not exists(select 1 from public.profiles where id=new.customer_id) then
    insert into public.profiles(id,email,full_name,phone_number,phone,whatsapp,whatsapp_number,date_of_birth,customer_avatar_path,role,updated_at)
    values(new.customer_id,v_email,nullif(btrim(new.full_name),''),case when v_phone_changed then nullif(btrim(new.phone),'') end,case when v_phone_changed then nullif(btrim(new.phone),'') end,case when v_whatsapp_changed then nullif(btrim(new.whatsapp_number),'') end,case when v_whatsapp_changed then nullif(btrim(new.whatsapp_number),'') end,new.date_of_birth,new.photo_path,'customer',now())
    on conflict(id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function studioflow_android_private.sync_customer_profile_to_shared() from public,anon,authenticated;
create or replace function studioflow_android_private.sync_shared_profile_to_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_phone text := case
    when new.phone_number is distinct from old.phone_number
      and new.phone is not distinct from old.phone
      then nullif(btrim(new.phone_number), '')
    when new.phone is distinct from old.phone
      and new.phone_number is not distinct from old.phone_number
      then nullif(btrim(new.phone), '')
    when new.phone_number is distinct from old.phone_number
      or new.phone is distinct from old.phone
      then coalesce(nullif(btrim(new.phone_number), ''), nullif(btrim(new.phone), ''))
    else null
  end;
  v_whatsapp text := case
    when new.whatsapp_number is distinct from old.whatsapp_number
      and new.whatsapp is not distinct from old.whatsapp
      then nullif(btrim(new.whatsapp_number), '')
    when new.whatsapp is distinct from old.whatsapp
      and new.whatsapp_number is not distinct from old.whatsapp_number
      then nullif(btrim(new.whatsapp), '')
    when new.whatsapp_number is distinct from old.whatsapp_number
      or new.whatsapp is distinct from old.whatsapp
      then coalesce(nullif(btrim(new.whatsapp_number), ''), nullif(btrim(new.whatsapp), ''))
    else null
  end;
begin
  update public.studioflow_android_profiles ap
  set full_name = coalesce(nullif(btrim(new.full_name), ''), ap.full_name),
      phone = coalesce(v_phone, ap.phone),
      whatsapp_number = coalesce(v_whatsapp, ap.whatsapp_number),
      date_of_birth = coalesce(new.date_of_birth, ap.date_of_birth),
      photo_path = coalesce(new.customer_avatar_path, ap.photo_path),
      updated_at = now()
  where ap.customer_id = new.id
    and (
      (nullif(btrim(new.full_name), '') is not null and ap.full_name is distinct from btrim(new.full_name))
      or (v_phone is not null and ap.phone is distinct from v_phone)
      or (v_whatsapp is not null and ap.whatsapp_number is distinct from v_whatsapp)
      or (new.date_of_birth is not null and ap.date_of_birth is distinct from new.date_of_birth)
      or (new.customer_avatar_path is not null and ap.photo_path is distinct from new.customer_avatar_path)
    );

  return new;
end;
$function$;

revoke all on function studioflow_android_private.sync_shared_profile_to_customer()
  from public, anon, authenticated;

create or replace function studioflow_android_private.ensure_customer_profile_shell()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  if exists (select 1 from public.studioflow_android_profiles where customer_id = auth.uid()) then return; end if;
  perform set_config('studioflow.customer_profile_minimal_write', 'yes', true);
  insert into public.studioflow_android_profiles(customer_id, full_name)
  values (auth.uid(), '')
  on conflict (customer_id) do nothing;
  perform set_config('studioflow.customer_profile_minimal_write', 'no', true);
end;
$$;

create or replace function studioflow_android_private.update_customer_non_contact_details(
  p_name text,
  p_birth_date date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if p_name is null or length(btrim(p_name)) not between 2 and 150 then
    raise exception 'Enter a valid name';
  end if;
  if p_birth_date is null
     or p_birth_date < date '1900-01-01'
     or p_birth_date > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Enter a valid date of birth';
  end if;

  perform studioflow_android_private.ensure_customer_profile_shell();

  update public.studioflow_android_profiles
  set full_name = btrim(p_name),
      date_of_birth = p_birth_date,
      updated_at = now()
  where customer_id = auth.uid()
    and (
      full_name is distinct from btrim(p_name)
      or date_of_birth is distinct from p_birth_date
    );
end;
$$;

create or replace function studioflow_android_private.update_customer_contact_details(
  p_phone text,
  p_whatsapp text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_phone text;
  v_current_whatsapp text;
  v_next_phone text;
  v_next_whatsapp text;
  v_current_phone_e164 text;
  v_next_phone_e164 text;
  v_current_whatsapp_e164 text;
  v_next_whatsapp_e164 text;
  v_contact text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if p_phone is null or length(btrim(p_phone)) > 30 then
    raise exception 'Enter a valid contact phone';
  end if;
  if p_whatsapp is null or length(btrim(p_whatsapp)) > 30 then
    raise exception 'Enter a valid WhatsApp number';
  end if;
  v_next_whatsapp_e164 := studioflow_android_private.normalize_indian_phone(btrim(p_whatsapp));
  if v_next_whatsapp_e164 is null then
    raise exception 'Enter a valid +91 WhatsApp number';
  end if;

  perform studioflow_android_private.ensure_customer_profile_shell();

  select phone, whatsapp_number
  into v_current_phone, v_current_whatsapp
  from public.studioflow_android_profiles
  where customer_id = auth.uid();

  v_current_phone_e164 := studioflow_android_private.normalize_phone_e164(v_current_phone);
  v_next_phone_e164 := studioflow_android_private.normalize_phone_e164(btrim(p_phone));
  v_current_whatsapp_e164 := studioflow_android_private.normalize_indian_phone(v_current_whatsapp);
  v_next_whatsapp_e164 := studioflow_android_private.normalize_indian_phone(btrim(p_whatsapp));

  -- Formatting-only edits keep the original stored representation and do not
  -- re-trigger a duplicate-contact guard for the same canonical number.
  v_next_phone := case
    when v_current_phone_e164 is not null and v_current_phone_e164 = v_next_phone_e164
      then v_current_phone
    else btrim(p_phone)
  end;
  v_next_whatsapp := case
    when v_current_whatsapp_e164 is not null and v_current_whatsapp_e164 = v_next_whatsapp_e164
      then v_current_whatsapp
    else btrim(p_whatsapp)
  end;

  -- Lock only newly introduced contact keys, then recheck against all account sources.
  for v_contact in
    select distinct c from (values
      (case when v_next_phone is distinct from v_current_phone then v_next_phone_e164 end),
      (case when v_next_whatsapp is distinct from v_current_whatsapp then v_next_whatsapp_e164 end)
    ) as changes(c) where c is not null order by c
  loop
    perform pg_advisory_xact_lock(hashtextextended(v_contact, 20261214));
    if studioflow_android_private.customer_contact_overlap(auth.uid(),v_contact,null)>0 then
      raise exception 'This phone or WhatsApp number is already associated with another Nexora account. Choose a number you control.' using errcode='23505';
    end if;
  end loop;
  if v_next_phone is distinct from v_current_phone
     or v_next_whatsapp is distinct from v_current_whatsapp then
    update public.studioflow_android_profiles
    set phone = v_next_phone,
        whatsapp_number = v_next_whatsapp,
        updated_at = now()
    where customer_id = auth.uid();
  end if;
end;
$$;

-- Backwards-compatible RPC: old clients still submit all fields together.
create or replace function studioflow_android_private.update_customer_details(
  p_name text,
  p_phone text,
  p_whatsapp text,
  p_birth_date date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform studioflow_android_private.update_customer_non_contact_details(p_name, p_birth_date);
  perform studioflow_android_private.update_customer_contact_details(p_phone, p_whatsapp);
end;
$$;

create or replace function public.studioflow_customer_update_non_contact_details(
  p_name text,
  p_birth_date date
)
returns void
language sql
security invoker
set search_path = ''
as $$ select studioflow_android_private.update_customer_non_contact_details(p_name, p_birth_date) $$;

create or replace function public.studioflow_customer_update_contact_details(
  p_phone text,
  p_whatsapp text
)
returns void
language sql
security invoker
set search_path = ''
as $$ select studioflow_android_private.update_customer_contact_details(p_phone, p_whatsapp) $$;

create or replace function public.studioflow_customer_update_details(
  p_name text,
  p_phone text,
  p_whatsapp text,
  p_birth_date date
)
returns void
language sql
security invoker
set search_path = ''
as $$ select studioflow_android_private.update_customer_details(p_name, p_phone, p_whatsapp, p_birth_date) $$;

revoke all on function studioflow_android_private.ensure_customer_profile_shell() from public, anon, authenticated;
revoke all on function studioflow_android_private.update_customer_non_contact_details(text, date) from public, anon, authenticated;
revoke all on function studioflow_android_private.update_customer_contact_details(text, text) from public, anon, authenticated;
revoke all on function studioflow_android_private.update_customer_details(text, text, text, date) from public, anon, authenticated;
revoke all on function public.studioflow_customer_update_non_contact_details(text, date) from public, anon, authenticated;
revoke all on function public.studioflow_customer_update_contact_details(text, text) from public, anon, authenticated;
revoke all on function public.studioflow_customer_update_details(text, text, text, date) from public, anon, authenticated;

grant execute on function studioflow_android_private.update_customer_non_contact_details(text, date) to authenticated, service_role;
grant execute on function studioflow_android_private.update_customer_contact_details(text, text) to authenticated, service_role;
grant execute on function studioflow_android_private.update_customer_details(text, text, text, date) to authenticated, service_role;
grant execute on function public.studioflow_customer_update_non_contact_details(text, date) to authenticated, service_role;
grant execute on function public.studioflow_customer_update_contact_details(text, text) to authenticated, service_role;
grant execute on function public.studioflow_customer_update_details(text, text, text, date) to authenticated, service_role;


notify pgrst, 'reload schema';
