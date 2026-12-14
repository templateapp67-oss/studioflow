begin;

-- A customer phone number is a login identity only after Supabase Auth has
-- verified it. Profile/WhatsApp numbers remain contact data until then.
create schema if not exists studioflow_android_private;
alter table public.profiles
  add column if not exists whatsapp_number text,
  add column if not exists date_of_birth date,
  add column if not exists customer_avatar_path text;

create or replace function studioflow_android_private.normalize_phone_e164(p_phone text)
returns text
language plpgsql
immutable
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
  if v_digits ~ '^[6-9][0-9]{9}$' then return '+91' || v_digits; end if;
  if v_digits ~ '^91[6-9][0-9]{9}$' then return '+' || v_digits; end if;
  if v_digits ~ '^0[6-9][0-9]{9}$' then return '+91' || substr(v_digits, 2); end if;
  return null;
end;
$$;
-- auth.users already has a unique phone index; the guard below stores the normalized value before it is checked.
revoke all on function studioflow_android_private.normalize_phone_e164(text) from public, anon, authenticated;

-- Preserve existing ambiguous legacy contacts for an explicit support review.
-- They are NOT merged automatically: a shared, unverified phone string is not
-- proof that two Auth users are the same person.
create table if not exists studioflow_android_private.phone_identity_conflicts (
  phone_e164 text primary key,
  customer_ids uuid[] not null,
  sources text[] not null,
  detected_at timestamptz not null default now()
);
revoke all on studioflow_android_private.phone_identity_conflicts from public, anon, authenticated;
grant select on studioflow_android_private.phone_identity_conflicts to service_role;

with contact_values as (
  select p.id as customer_id, v.value as raw_phone, v.source
  from public.profiles p
  cross join lateral (values
    (p.phone, 'profiles.phone'),
    (p.phone_number, 'profiles.phone_number'),
    (p.whatsapp, 'profiles.whatsapp'),
    (p.whatsapp_number, 'profiles.whatsapp_number')
  ) as v(value, source)
  union all
  select ap.customer_id, v.value, v.source
  from public.studioflow_android_profiles ap
  cross join lateral (values
    (ap.phone, 'studioflow_android_profiles.phone'),
    (ap.whatsapp_number, 'studioflow_android_profiles.whatsapp_number')
  ) as v(value, source)
),
normalized_contacts as (
  select customer_id,
         studioflow_android_private.normalize_phone_e164(raw_phone) as phone_e164,
         source
  from contact_values
),
conflicts as (
  select phone_e164,
         array_agg(distinct customer_id) as customer_ids,
         array_agg(distinct source) as sources
  from normalized_contacts
  where phone_e164 is not null
  group by phone_e164
  having count(distinct customer_id) > 1
)
insert into studioflow_android_private.phone_identity_conflicts(phone_e164, customer_ids, sources)
select phone_e164, customer_ids, sources from conflicts
on conflict (phone_e164) do update
set customer_ids = excluded.customer_ids,
    sources = excluded.sources,
    detected_at = now();

-- Repair the existing profile gaps by creating one shared profile row for each
-- Auth user. Customer-specific details seed the shared row when available.
insert into public.profiles (
  id, email, full_name, phone_number, phone, whatsapp, whatsapp_number,
  date_of_birth, customer_avatar_path, role
)
select
  u.id,
  u.email,
  coalesce(nullif(btrim(ap.full_name), ''), nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), nullif(btrim(u.raw_user_meta_data->>'name'), '')),
  coalesce(
    case when u.phone_confirmed_at is not null then studioflow_android_private.normalize_phone_e164(u.phone) end,
    nullif(btrim(ap.phone), ''),
    nullif(btrim(u.raw_user_meta_data->>'phone'), ''),
    nullif(btrim(u.raw_user_meta_data->>'phone_number'), '')
  ),
  coalesce(
    case when u.phone_confirmed_at is not null then studioflow_android_private.normalize_phone_e164(u.phone) end,
    nullif(btrim(ap.phone), ''),
    nullif(btrim(u.raw_user_meta_data->>'phone'), ''),
    nullif(btrim(u.raw_user_meta_data->>'phone_number'), '')
  ),
  coalesce(nullif(btrim(ap.whatsapp_number), ''), nullif(btrim(u.raw_user_meta_data->>'whatsapp_number'), '')),
  coalesce(nullif(btrim(ap.whatsapp_number), ''), nullif(btrim(u.raw_user_meta_data->>'whatsapp_number'), '')),
  ap.date_of_birth,
  ap.photo_path,
  case
    when u.raw_user_meta_data->>'role' in ('customer', 'owner') then u.raw_user_meta_data->>'role'
    when ap.customer_id is not null then 'customer'
    else null
  end
from auth.users u
left join public.studioflow_android_profiles ap on ap.customer_id = u.id
on conflict (id) do update set
  email = coalesce(excluded.email, public.profiles.email),
  full_name = case
    when nullif(btrim(public.profiles.full_name), '') is null
      or lower(btrim(public.profiles.full_name)) = 'user'
    then coalesce(excluded.full_name, public.profiles.full_name)
    else public.profiles.full_name
  end,
  phone_number = case
    when exists (
      select 1 from auth.users current_user
      where current_user.id = excluded.id and current_user.phone_confirmed_at is not null
    ) then excluded.phone_number
    else coalesce(nullif(btrim(public.profiles.phone_number), ''), excluded.phone_number)
  end,
  phone = case
    when exists (
      select 1 from auth.users current_user
      where current_user.id = excluded.id and current_user.phone_confirmed_at is not null
    ) then excluded.phone
    else coalesce(nullif(btrim(public.profiles.phone), ''), excluded.phone)
  end,
  whatsapp = coalesce(nullif(btrim(public.profiles.whatsapp), ''), excluded.whatsapp),
  whatsapp_number = coalesce(nullif(btrim(public.profiles.whatsapp_number), ''), excluded.whatsapp_number),
  date_of_birth = coalesce(public.profiles.date_of_birth, excluded.date_of_birth),
  customer_avatar_path = coalesce(public.profiles.customer_avatar_path, excluded.customer_avatar_path),
  role = coalesce(public.profiles.role, excluded.role),
  updated_at = now();

-- A verified Auth phone is authoritative; legacy phone/WhatsApp fields are
-- deliberately not upgraded into verified Auth identities by this migration.
update public.studioflow_android_profiles ap
set phone = studioflow_android_private.normalize_phone_e164(u.phone),
    updated_at = now()
from auth.users u
where u.id = ap.customer_id
  and u.phone_confirmed_at is not null
  and studioflow_android_private.normalize_phone_e164(u.phone) is not null
  and ap.phone is distinct from studioflow_android_private.normalize_phone_e164(u.phone);

create or replace function studioflow_android_private.guard_verified_phone_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
begin
  if tg_op = 'UPDATE' and new.phone is not distinct from old.phone then
    return new;
  end if;
  if nullif(btrim(coalesce(new.phone, '')), '') is null then
    return new;
  end if;

  v_phone := studioflow_android_private.normalize_phone_e164(new.phone);
  if v_phone is null then
    raise exception 'Enter a valid phone number in E.164 format before using it for sign-in'
      using errcode = '22023';
  end if;
  new.phone := v_phone;

  if exists (
    select 1 from auth.users u
    where u.id <> new.id
      and studioflow_android_private.normalize_phone_e164(u.phone) = v_phone
  ) or exists (
    select 1
    from public.profiles p
    where p.id <> new.id
      and (
        studioflow_android_private.normalize_phone_e164(p.phone) = v_phone
        or studioflow_android_private.normalize_phone_e164(p.phone_number) = v_phone
        or studioflow_android_private.normalize_phone_e164(p.whatsapp) = v_phone
        or studioflow_android_private.normalize_phone_e164(p.whatsapp_number) = v_phone
      )
  ) or exists (
    select 1
    from public.studioflow_android_profiles ap
    where ap.customer_id <> new.id
      and (
        studioflow_android_private.normalize_phone_e164(ap.phone) = v_phone
        or studioflow_android_private.normalize_phone_e164(ap.whatsapp_number) = v_phone
      )
  ) then
    raise exception 'This phone number is already associated with another account contact. Sign in to the original account and verify the number there; ambiguous records must be reviewed before linking.'
      using errcode = '23505';
  end if;

  return new;
end;
$$;
revoke all on function studioflow_android_private.guard_verified_phone_identity() from public, anon, authenticated;

drop trigger if exists studioflow_guard_phone_identity_insert on auth.users;
create trigger studioflow_guard_phone_identity_insert
before insert on auth.users
for each row execute function studioflow_android_private.guard_verified_phone_identity();

drop trigger if exists studioflow_guard_phone_identity_update on auth.users;
create trigger studioflow_guard_phone_identity_update
before update of phone on auth.users
for each row execute function studioflow_android_private.guard_verified_phone_identity();

create or replace function studioflow_android_private.sync_customer_profile_to_shared()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  select u.email into v_email from auth.users u where u.id = new.customer_id;

  insert into public.profiles (
    id, email, full_name, phone_number, phone, whatsapp, whatsapp_number,
    date_of_birth, customer_avatar_path, role, updated_at
  ) values (
    new.customer_id, v_email, nullif(btrim(new.full_name), ''),
    nullif(btrim(new.phone), ''), nullif(btrim(new.phone), ''),
    nullif(btrim(new.whatsapp_number), ''), nullif(btrim(new.whatsapp_number), ''),
    new.date_of_birth, new.photo_path, 'customer', now()
  )
  on conflict (id) do update set
    email = coalesce(excluded.email, public.profiles.email),
    full_name = coalesce(excluded.full_name, public.profiles.full_name),
    phone_number = coalesce(excluded.phone_number, public.profiles.phone_number),
    phone = coalesce(excluded.phone, public.profiles.phone),
    whatsapp = coalesce(excluded.whatsapp, public.profiles.whatsapp),
    whatsapp_number = coalesce(excluded.whatsapp_number, public.profiles.whatsapp_number),
    date_of_birth = coalesce(excluded.date_of_birth, public.profiles.date_of_birth),
    customer_avatar_path = coalesce(excluded.customer_avatar_path, public.profiles.customer_avatar_path),
    role = coalesce(public.profiles.role, 'customer'),
    updated_at = now()
  where public.profiles.email is distinct from coalesce(excluded.email, public.profiles.email)
     or public.profiles.full_name is distinct from coalesce(excluded.full_name, public.profiles.full_name)
     or public.profiles.phone_number is distinct from coalesce(excluded.phone_number, public.profiles.phone_number)
     or public.profiles.phone is distinct from coalesce(excluded.phone, public.profiles.phone)
     or public.profiles.whatsapp is distinct from coalesce(excluded.whatsapp, public.profiles.whatsapp)
     or public.profiles.whatsapp_number is distinct from coalesce(excluded.whatsapp_number, public.profiles.whatsapp_number)
     or public.profiles.date_of_birth is distinct from coalesce(excluded.date_of_birth, public.profiles.date_of_birth)
     or public.profiles.customer_avatar_path is distinct from coalesce(excluded.customer_avatar_path, public.profiles.customer_avatar_path)
     or public.profiles.role is null;
  return new;
end;
$$;
revoke all on function studioflow_android_private.sync_customer_profile_to_shared() from public, anon, authenticated;

drop trigger if exists studioflow_customer_shared_profile_sync on public.studioflow_android_profiles;
create trigger studioflow_customer_shared_profile_sync
after insert or update on public.studioflow_android_profiles
for each row execute function studioflow_android_private.sync_customer_profile_to_shared();

create or replace function studioflow_android_private.sync_shared_profile_to_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := coalesce(nullif(btrim(new.phone), ''), nullif(btrim(new.phone_number), ''));
  v_whatsapp text := coalesce(nullif(btrim(new.whatsapp_number), ''), nullif(btrim(new.whatsapp), ''));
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
$$;
revoke all on function studioflow_android_private.sync_shared_profile_to_customer() from public, anon, authenticated;

drop trigger if exists studioflow_shared_customer_profile_sync on public.profiles;
create trigger studioflow_shared_customer_profile_sync
after update of full_name, phone, phone_number, whatsapp, whatsapp_number,
  date_of_birth, customer_avatar_path
on public.profiles
for each row
when (
  old.full_name is distinct from new.full_name
  or old.phone is distinct from new.phone
  or old.phone_number is distinct from new.phone_number
  or old.whatsapp is distinct from new.whatsapp
  or old.whatsapp_number is distinct from new.whatsapp_number
  or old.date_of_birth is distinct from new.date_of_birth
  or old.customer_avatar_path is distinct from new.customer_avatar_path
)
execute function studioflow_android_private.sync_shared_profile_to_customer();

create or replace function studioflow_android_private.sync_auth_user_to_shared_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_verified_phone text;
  v_name text;
  v_role text;
  v_whatsapp text;
  v_dob date;
  v_photo text;
begin
  select
    nullif(btrim(ap.full_name), ''),
    nullif(btrim(ap.whatsapp_number), ''),
    ap.date_of_birth,
    ap.photo_path
  into v_name, v_whatsapp, v_dob, v_photo
  from public.studioflow_android_profiles ap
  where ap.customer_id = new.id;

  if v_name is null then
    v_name := nullif(btrim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')), '');
  end if;
  v_role := case when new.raw_user_meta_data->>'role' in ('customer', 'owner')
    then new.raw_user_meta_data->>'role' else null end;
  v_verified_phone := case
    when new.phone_confirmed_at is not null
    then studioflow_android_private.normalize_phone_e164(new.phone)
    else null
  end;

  insert into public.profiles (
    id, email, full_name, phone_number, phone, whatsapp, whatsapp_number,
    date_of_birth, customer_avatar_path, role
  ) values (
    new.id, new.email, v_name, v_verified_phone, v_verified_phone,
    v_whatsapp, v_whatsapp, v_dob, v_photo,
    coalesce(v_role, case when v_name is not null or v_verified_phone is not null then 'customer' else null end)
  )
  on conflict (id) do update set
    email = coalesce(excluded.email, public.profiles.email),
    full_name = case
      when nullif(btrim(public.profiles.full_name), '') is null
        or lower(btrim(public.profiles.full_name)) = 'user'
      then coalesce(excluded.full_name, public.profiles.full_name)
      else public.profiles.full_name
    end,
    phone_number = case when v_verified_phone is not null then v_verified_phone
      else coalesce(nullif(btrim(public.profiles.phone_number), ''), excluded.phone_number) end,
    phone = case when v_verified_phone is not null then v_verified_phone
      else coalesce(nullif(btrim(public.profiles.phone), ''), excluded.phone) end,
    whatsapp = coalesce(nullif(btrim(public.profiles.whatsapp), ''), excluded.whatsapp),
    whatsapp_number = coalesce(nullif(btrim(public.profiles.whatsapp_number), ''), excluded.whatsapp_number),
    date_of_birth = coalesce(public.profiles.date_of_birth, excluded.date_of_birth),
    customer_avatar_path = coalesce(public.profiles.customer_avatar_path, excluded.customer_avatar_path),
    role = coalesce(public.profiles.role, excluded.role),
    updated_at = now();

  if v_verified_phone is not null then
    update public.studioflow_android_profiles ap
    set phone = v_verified_phone, updated_at = now()
    where ap.customer_id = new.id
      and ap.phone is distinct from v_verified_phone;
  end if;

  return new;
end;
$$;
revoke all on function studioflow_android_private.sync_auth_user_to_shared_profile() from public, anon, authenticated;

drop trigger if exists studioflow_auth_user_shared_profile_insert on auth.users;
create trigger studioflow_auth_user_shared_profile_insert
after insert on auth.users
for each row execute function studioflow_android_private.sync_auth_user_to_shared_profile();

drop trigger if exists studioflow_auth_user_shared_profile_update on auth.users;
create trigger studioflow_auth_user_shared_profile_update
after update of email, raw_user_meta_data, phone, phone_confirmed_at on auth.users
for each row execute function studioflow_android_private.sync_auth_user_to_shared_profile();

-- Hydrate the customer extension from the Auth user and shared profile, while
-- never treating an unverified Auth phone or a WhatsApp contact as verified.
create or replace function studioflow_android_private.profile()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
begin
  if uid is null then raise exception 'Sign in required'; end if;

  select u.raw_user_meta_data,
         case when u.phone_confirmed_at is not null
           then studioflow_android_private.normalize_phone_e164(u.phone)
           else null end,
         nullif(btrim(p.full_name), '')
  into meta, v_verified_phone, v_existing_name
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = uid;

  if not found then raise exception 'Sign in required'; end if;

  v_name := left(coalesce(v_existing_name,
    nullif(nullif(btrim(meta->>'full_name'), ''), 'null'),
    nullif(nullif(btrim(meta->>'name'), ''), 'null'), ''), 150);

  v_whatsapp := nullif(nullif(btrim(meta->>'whatsapp_number'), ''), 'null');
  if v_whatsapp is not null and v_whatsapp !~ '^[+][9][1][6-9][0-9]{9}$' then
    v_whatsapp := null;
  end if;

  v_phone := left(coalesce(v_verified_phone,
    nullif(nullif(btrim(meta->>'phone'), ''), 'null'),
    nullif(nullif(btrim(meta->>'phone_number'), ''), 'null'),
    v_whatsapp, ''), 30);

  raw_dob := meta->>'date_of_birth';
  if raw_dob ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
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

  insert into public.studioflow_android_profiles as p (
    customer_id, full_name, phone, whatsapp_number, date_of_birth
  ) values (uid, v_name, v_phone, v_whatsapp, dob)
  on conflict (customer_id) do update set
    full_name = coalesce(nullif(nullif(btrim(p.full_name), ''), 'null'), excluded.full_name),
    phone = case when v_verified_phone is not null then v_verified_phone
      else coalesce(nullif(nullif(btrim(p.phone), ''), 'null'), nullif(excluded.phone, ''),
        nullif(nullif(btrim(p.whatsapp_number), ''), 'null'), '') end,
    whatsapp_number = coalesce(nullif(nullif(btrim(p.whatsapp_number), ''), 'null'), excluded.whatsapp_number),
    date_of_birth = coalesce(p.date_of_birth, excluded.date_of_birth);

  return (
    select (to_jsonb(p) - 'referred_by') || jsonb_build_object(
      'full_name', coalesce(nullif(p.full_name, 'null'), ''),
      'phone', coalesce(nullif(p.phone, 'null'), ''),
      'whatsapp_number', coalesce(nullif(p.whatsapp_number, 'null'), ''),
      'date_of_birth', coalesce(p.date_of_birth::text, '')
    )
    from public.studioflow_android_profiles p
    where p.customer_id = uid
  );
end;
$$;

notify pgrst, 'reload schema';
commit;
 then return '+' || v_digits; end if;
    if left(v_digits, 2) <> '91' and v_digits ~ '^[1-9][0-9]{7,14}
    return null;
  end if;

  if v_digits ~ '^[6-9][0-9]{9}$' then return '+91' || v_digits; end if;
  if v_digits ~ '^91[6-9][0-9]{9}$' then return '+' || v_digits; end if;
  if v_digits ~ '^0[6-9][0-9]{9}$' then return '+91' || substr(v_digits, 2); end if;
  return null;
end;
$$;
revoke all on function studioflow_android_private.normalize_phone_e164(text) from public, anon, authenticated;

-- Preserve existing ambiguous legacy contacts for an explicit support review.
-- They are NOT merged automatically: a shared, unverified phone string is not
-- proof that two Auth users are the same person.
create table if not exists studioflow_android_private.phone_identity_conflicts (
  phone_e164 text primary key,
  customer_ids uuid[] not null,
  sources text[] not null,
  detected_at timestamptz not null default now()
);
revoke all on studioflow_android_private.phone_identity_conflicts from public, anon, authenticated;
grant select on studioflow_android_private.phone_identity_conflicts to service_role;

with contact_values as (
  select p.id as customer_id, v.value as raw_phone, v.source
  from public.profiles p
  cross join lateral (values
    (p.phone, 'profiles.phone'),
    (p.phone_number, 'profiles.phone_number'),
    (p.whatsapp, 'profiles.whatsapp'),
    (p.whatsapp_number, 'profiles.whatsapp_number')
  ) as v(value, source)
  union all
  select ap.customer_id, v.value, v.source
  from public.studioflow_android_profiles ap
  cross join lateral (values
    (ap.phone, 'studioflow_android_profiles.phone'),
    (ap.whatsapp_number, 'studioflow_android_profiles.whatsapp_number')
  ) as v(value, source)
),
normalized_contacts as (
  select customer_id,
         studioflow_android_private.normalize_phone_e164(raw_phone) as phone_e164,
         source
  from contact_values
),
conflicts as (
  select phone_e164,
         array_agg(distinct customer_id) as customer_ids,
         array_agg(distinct source) as sources
  from normalized_contacts
  where phone_e164 is not null
  group by phone_e164
  having count(distinct customer_id) > 1
)
insert into studioflow_android_private.phone_identity_conflicts(phone_e164, customer_ids, sources)
select phone_e164, customer_ids, sources from conflicts
on conflict (phone_e164) do update
set customer_ids = excluded.customer_ids,
    sources = excluded.sources,
    detected_at = now();

-- Repair the existing profile gaps by creating one shared profile row for each
-- Auth user. Customer-specific details seed the shared row when available.
insert into public.profiles (
  id, email, full_name, phone_number, phone, whatsapp, whatsapp_number,
  date_of_birth, customer_avatar_path, role
)
select
  u.id,
  u.email,
  coalesce(nullif(btrim(ap.full_name), ''), nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), nullif(btrim(u.raw_user_meta_data->>'name'), '')),
  coalesce(
    case when u.phone_confirmed_at is not null then studioflow_android_private.normalize_phone_e164(u.phone) end,
    nullif(btrim(ap.phone), ''),
    nullif(btrim(u.raw_user_meta_data->>'phone'), ''),
    nullif(btrim(u.raw_user_meta_data->>'phone_number'), '')
  ),
  coalesce(
    case when u.phone_confirmed_at is not null then studioflow_android_private.normalize_phone_e164(u.phone) end,
    nullif(btrim(ap.phone), ''),
    nullif(btrim(u.raw_user_meta_data->>'phone'), ''),
    nullif(btrim(u.raw_user_meta_data->>'phone_number'), '')
  ),
  coalesce(nullif(btrim(ap.whatsapp_number), ''), nullif(btrim(u.raw_user_meta_data->>'whatsapp_number'), '')),
  coalesce(nullif(btrim(ap.whatsapp_number), ''), nullif(btrim(u.raw_user_meta_data->>'whatsapp_number'), '')),
  ap.date_of_birth,
  ap.photo_path,
  case
    when u.raw_user_meta_data->>'role' in ('customer', 'owner') then u.raw_user_meta_data->>'role'
    when ap.customer_id is not null then 'customer'
    else null
  end
from auth.users u
left join public.studioflow_android_profiles ap on ap.customer_id = u.id
on conflict (id) do update set
  email = coalesce(excluded.email, public.profiles.email),
  full_name = case
    when nullif(btrim(public.profiles.full_name), '') is null
      or lower(btrim(public.profiles.full_name)) = 'user'
    then coalesce(excluded.full_name, public.profiles.full_name)
    else public.profiles.full_name
  end,
  phone_number = case
    when exists (
      select 1 from auth.users current_user
      where current_user.id = excluded.id and current_user.phone_confirmed_at is not null
    ) then excluded.phone_number
    else coalesce(nullif(btrim(public.profiles.phone_number), ''), excluded.phone_number)
  end,
  phone = case
    when exists (
      select 1 from auth.users current_user
      where current_user.id = excluded.id and current_user.phone_confirmed_at is not null
    ) then excluded.phone
    else coalesce(nullif(btrim(public.profiles.phone), ''), excluded.phone)
  end,
  whatsapp = coalesce(nullif(btrim(public.profiles.whatsapp), ''), excluded.whatsapp),
  whatsapp_number = coalesce(nullif(btrim(public.profiles.whatsapp_number), ''), excluded.whatsapp_number),
  date_of_birth = coalesce(public.profiles.date_of_birth, excluded.date_of_birth),
  customer_avatar_path = coalesce(public.profiles.customer_avatar_path, excluded.customer_avatar_path),
  role = coalesce(public.profiles.role, excluded.role),
  updated_at = now();

-- A verified Auth phone is authoritative; legacy phone/WhatsApp fields are
-- deliberately not upgraded into verified Auth identities by this migration.
update public.studioflow_android_profiles ap
set phone = studioflow_android_private.normalize_phone_e164(u.phone),
    updated_at = now()
from auth.users u
where u.id = ap.customer_id
  and u.phone_confirmed_at is not null
  and studioflow_android_private.normalize_phone_e164(u.phone) is not null
  and ap.phone is distinct from studioflow_android_private.normalize_phone_e164(u.phone);

create or replace function studioflow_android_private.guard_verified_phone_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
begin
  if tg_op = 'UPDATE' and new.phone is not distinct from old.phone then
    return new;
  end if;
  if nullif(btrim(coalesce(new.phone, '')), '') is null then
    return new;
  end if;

  v_phone := studioflow_android_private.normalize_phone_e164(new.phone);
  if v_phone is null then
    raise exception 'Enter a valid phone number in E.164 format before using it for sign-in'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.profiles p
    where p.id <> new.id
      and (
        studioflow_android_private.normalize_phone_e164(p.phone) = v_phone
        or studioflow_android_private.normalize_phone_e164(p.phone_number) = v_phone
        or studioflow_android_private.normalize_phone_e164(p.whatsapp) = v_phone
        or studioflow_android_private.normalize_phone_e164(p.whatsapp_number) = v_phone
      )
  ) or exists (
    select 1
    from public.studioflow_android_profiles ap
    where ap.customer_id <> new.id
      and (
        studioflow_android_private.normalize_phone_e164(ap.phone) = v_phone
        or studioflow_android_private.normalize_phone_e164(ap.whatsapp_number) = v_phone
      )
  ) then
    raise exception 'This phone number is already associated with another account contact. Sign in to the original account and verify the number there; ambiguous records must be reviewed before linking.'
      using errcode = '23505';
  end if;

  return new;
end;
$$;
revoke all on function studioflow_android_private.guard_verified_phone_identity() from public, anon, authenticated;

drop trigger if exists studioflow_guard_phone_identity_insert on auth.users;
create trigger studioflow_guard_phone_identity_insert
before insert on auth.users
for each row execute function studioflow_android_private.guard_verified_phone_identity();

drop trigger if exists studioflow_guard_phone_identity_update on auth.users;
create trigger studioflow_guard_phone_identity_update
before update of phone on auth.users
for each row execute function studioflow_android_private.guard_verified_phone_identity();

create or replace function studioflow_android_private.sync_customer_profile_to_shared()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  select u.email into v_email from auth.users u where u.id = new.customer_id;

  insert into public.profiles (
    id, email, full_name, phone_number, phone, whatsapp, whatsapp_number,
    date_of_birth, customer_avatar_path, role, updated_at
  ) values (
    new.customer_id, v_email, nullif(btrim(new.full_name), ''),
    nullif(btrim(new.phone), ''), nullif(btrim(new.phone), ''),
    nullif(btrim(new.whatsapp_number), ''), nullif(btrim(new.whatsapp_number), ''),
    new.date_of_birth, new.photo_path, 'customer', now()
  )
  on conflict (id) do update set
    email = coalesce(excluded.email, public.profiles.email),
    full_name = coalesce(excluded.full_name, public.profiles.full_name),
    phone_number = coalesce(excluded.phone_number, public.profiles.phone_number),
    phone = coalesce(excluded.phone, public.profiles.phone),
    whatsapp = coalesce(excluded.whatsapp, public.profiles.whatsapp),
    whatsapp_number = coalesce(excluded.whatsapp_number, public.profiles.whatsapp_number),
    date_of_birth = coalesce(excluded.date_of_birth, public.profiles.date_of_birth),
    customer_avatar_path = coalesce(excluded.customer_avatar_path, public.profiles.customer_avatar_path),
    role = coalesce(public.profiles.role, 'customer'),
    updated_at = now()
  where public.profiles.email is distinct from coalesce(excluded.email, public.profiles.email)
     or public.profiles.full_name is distinct from coalesce(excluded.full_name, public.profiles.full_name)
     or public.profiles.phone_number is distinct from coalesce(excluded.phone_number, public.profiles.phone_number)
     or public.profiles.phone is distinct from coalesce(excluded.phone, public.profiles.phone)
     or public.profiles.whatsapp is distinct from coalesce(excluded.whatsapp, public.profiles.whatsapp)
     or public.profiles.whatsapp_number is distinct from coalesce(excluded.whatsapp_number, public.profiles.whatsapp_number)
     or public.profiles.date_of_birth is distinct from coalesce(excluded.date_of_birth, public.profiles.date_of_birth)
     or public.profiles.customer_avatar_path is distinct from coalesce(excluded.customer_avatar_path, public.profiles.customer_avatar_path);
  return new;
end;
$$;
revoke all on function studioflow_android_private.sync_customer_profile_to_shared() from public, anon, authenticated;

drop trigger if exists studioflow_customer_shared_profile_sync on public.studioflow_android_profiles;
create trigger studioflow_customer_shared_profile_sync
after insert or update on public.studioflow_android_profiles
for each row execute function studioflow_android_private.sync_customer_profile_to_shared();

create or replace function studioflow_android_private.sync_shared_profile_to_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := coalesce(nullif(btrim(new.phone), ''), nullif(btrim(new.phone_number), ''));
  v_whatsapp text := coalesce(nullif(btrim(new.whatsapp_number), ''), nullif(btrim(new.whatsapp), ''));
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
$$;
revoke all on function studioflow_android_private.sync_shared_profile_to_customer() from public, anon, authenticated;

drop trigger if exists studioflow_shared_customer_profile_sync on public.profiles;
create trigger studioflow_shared_customer_profile_sync
after update of full_name, phone, phone_number, whatsapp, whatsapp_number,
  date_of_birth, customer_avatar_path
on public.profiles
for each row
when (
  old.full_name is distinct from new.full_name
  or old.phone is distinct from new.phone
  or old.phone_number is distinct from new.phone_number
  or old.whatsapp is distinct from new.whatsapp
  or old.whatsapp_number is distinct from new.whatsapp_number
  or old.date_of_birth is distinct from new.date_of_birth
  or old.customer_avatar_path is distinct from new.customer_avatar_path
)
execute function studioflow_android_private.sync_shared_profile_to_customer();

create or replace function studioflow_android_private.sync_auth_user_to_shared_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_verified_phone text;
  v_name text;
  v_role text;
  v_whatsapp text;
  v_dob date;
  v_photo text;
begin
  select
    nullif(btrim(ap.full_name), ''),
    nullif(btrim(ap.whatsapp_number), ''),
    ap.date_of_birth,
    ap.photo_path
  into v_name, v_whatsapp, v_dob, v_photo
  from public.studioflow_android_profiles ap
  where ap.customer_id = new.id;

  if v_name is null then
    v_name := nullif(btrim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')), '');
  end if;
  v_role := case when new.raw_user_meta_data->>'role' in ('customer', 'owner')
    then new.raw_user_meta_data->>'role' else null end;
  v_verified_phone := case
    when new.phone_confirmed_at is not null
    then studioflow_android_private.normalize_phone_e164(new.phone)
    else null
  end;

  insert into public.profiles (
    id, email, full_name, phone_number, phone, whatsapp, whatsapp_number,
    date_of_birth, customer_avatar_path, role
  ) values (
    new.id, new.email, v_name, v_verified_phone, v_verified_phone,
    v_whatsapp, v_whatsapp, v_dob, v_photo,
    coalesce(v_role, case when v_name is not null or v_verified_phone is not null then 'customer' else null end)
  )
  on conflict (id) do update set
    email = coalesce(excluded.email, public.profiles.email),
    full_name = case
      when nullif(btrim(public.profiles.full_name), '') is null
        or lower(btrim(public.profiles.full_name)) = 'user'
      then coalesce(excluded.full_name, public.profiles.full_name)
      else public.profiles.full_name
    end,
    phone_number = case when v_verified_phone is not null then v_verified_phone
      else coalesce(nullif(btrim(public.profiles.phone_number), ''), excluded.phone_number) end,
    phone = case when v_verified_phone is not null then v_verified_phone
      else coalesce(nullif(btrim(public.profiles.phone), ''), excluded.phone) end,
    whatsapp = coalesce(nullif(btrim(public.profiles.whatsapp), ''), excluded.whatsapp),
    whatsapp_number = coalesce(nullif(btrim(public.profiles.whatsapp_number), ''), excluded.whatsapp_number),
    date_of_birth = coalesce(public.profiles.date_of_birth, excluded.date_of_birth),
    customer_avatar_path = coalesce(public.profiles.customer_avatar_path, excluded.customer_avatar_path),
    role = coalesce(public.profiles.role, excluded.role),
    updated_at = now();

  if v_verified_phone is not null then
    update public.studioflow_android_profiles ap
    set phone = v_verified_phone, updated_at = now()
    where ap.customer_id = new.id
      and ap.phone is distinct from v_verified_phone;
  end if;

  return new;
end;
$$;
revoke all on function studioflow_android_private.sync_auth_user_to_shared_profile() from public, anon, authenticated;

drop trigger if exists studioflow_auth_user_shared_profile_insert on auth.users;
create trigger studioflow_auth_user_shared_profile_insert
after insert on auth.users
for each row execute function studioflow_android_private.sync_auth_user_to_shared_profile();

drop trigger if exists studioflow_auth_user_shared_profile_update on auth.users;
create trigger studioflow_auth_user_shared_profile_update
after update of email, raw_user_meta_data, phone, phone_confirmed_at on auth.users
for each row execute function studioflow_android_private.sync_auth_user_to_shared_profile();

-- Hydrate the customer extension from the Auth user and shared profile, while
-- never treating an unverified Auth phone or a WhatsApp contact as verified.
create or replace function studioflow_android_private.profile()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
begin
  if uid is null then raise exception 'Sign in required'; end if;

  select u.raw_user_meta_data,
         case when u.phone_confirmed_at is not null
           then studioflow_android_private.normalize_phone_e164(u.phone)
           else null end,
         nullif(btrim(p.full_name), '')
  into meta, v_verified_phone, v_existing_name
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = uid;

  if not found then raise exception 'Sign in required'; end if;

  v_name := left(coalesce(v_existing_name,
    nullif(nullif(btrim(meta->>'full_name'), ''), 'null'),
    nullif(nullif(btrim(meta->>'name'), ''), 'null'), ''), 150);

  v_whatsapp := nullif(nullif(btrim(meta->>'whatsapp_number'), ''), 'null');
  if v_whatsapp is not null and v_whatsapp !~ '^[+][9][1][6-9][0-9]{9}$' then
    v_whatsapp := null;
  end if;

  v_phone := left(coalesce(v_verified_phone,
    nullif(nullif(btrim(meta->>'phone'), ''), 'null'),
    nullif(nullif(btrim(meta->>'phone_number'), ''), 'null'),
    v_whatsapp, ''), 30);

  raw_dob := meta->>'date_of_birth';
  if raw_dob ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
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

  insert into public.studioflow_android_profiles as p (
    customer_id, full_name, phone, whatsapp_number, date_of_birth
  ) values (uid, v_name, v_phone, v_whatsapp, dob)
  on conflict (customer_id) do update set
    full_name = coalesce(nullif(nullif(btrim(p.full_name), ''), 'null'), excluded.full_name),
    phone = case when v_verified_phone is not null then v_verified_phone
      else coalesce(nullif(nullif(btrim(p.phone), ''), 'null'), nullif(excluded.phone, ''),
        nullif(nullif(btrim(p.whatsapp_number), ''), 'null'), '') end,
    whatsapp_number = coalesce(nullif(nullif(btrim(p.whatsapp_number), ''), 'null'), excluded.whatsapp_number),
    date_of_birth = coalesce(p.date_of_birth, excluded.date_of_birth);

  return (
    select (to_jsonb(p) - 'referred_by') || jsonb_build_object(
      'full_name', coalesce(nullif(p.full_name, 'null'), ''),
      'phone', coalesce(nullif(p.phone, 'null'), ''),
      'whatsapp_number', coalesce(nullif(p.whatsapp_number, 'null'), ''),
      'date_of_birth', coalesce(p.date_of_birth::text, '')
    )
    from public.studioflow_android_profiles p
    where p.customer_id = uid
  );
end;
$$;

notify pgrst, 'reload schema';
commit;
 then return '+' || v_digits; end if;
    return null;
  end if;

  if v_digits ~ '^[6-9][0-9]{9}$' then return '+91' || v_digits; end if;
  if v_digits ~ '^91[6-9][0-9]{9}$' then return '+' || v_digits; end if;
  if v_digits ~ '^0[6-9][0-9]{9}$' then return '+91' || substr(v_digits, 2); end if;
  return null;
end;
$$;
revoke all on function studioflow_android_private.normalize_phone_e164(text) from public, anon, authenticated;

-- Preserve existing ambiguous legacy contacts for an explicit support review.
-- They are NOT merged automatically: a shared, unverified phone string is not
-- proof that two Auth users are the same person.
create table if not exists studioflow_android_private.phone_identity_conflicts (
  phone_e164 text primary key,
  customer_ids uuid[] not null,
  sources text[] not null,
  detected_at timestamptz not null default now()
);
revoke all on studioflow_android_private.phone_identity_conflicts from public, anon, authenticated;
grant select on studioflow_android_private.phone_identity_conflicts to service_role;

with contact_values as (
  select p.id as customer_id, v.value as raw_phone, v.source
  from public.profiles p
  cross join lateral (values
    (p.phone, 'profiles.phone'),
    (p.phone_number, 'profiles.phone_number'),
    (p.whatsapp, 'profiles.whatsapp'),
    (p.whatsapp_number, 'profiles.whatsapp_number')
  ) as v(value, source)
  union all
  select ap.customer_id, v.value, v.source
  from public.studioflow_android_profiles ap
  cross join lateral (values
    (ap.phone, 'studioflow_android_profiles.phone'),
    (ap.whatsapp_number, 'studioflow_android_profiles.whatsapp_number')
  ) as v(value, source)
),
normalized_contacts as (
  select customer_id,
         studioflow_android_private.normalize_phone_e164(raw_phone) as phone_e164,
         source
  from contact_values
),
conflicts as (
  select phone_e164,
         array_agg(distinct customer_id) as customer_ids,
         array_agg(distinct source) as sources
  from normalized_contacts
  where phone_e164 is not null
  group by phone_e164
  having count(distinct customer_id) > 1
)
insert into studioflow_android_private.phone_identity_conflicts(phone_e164, customer_ids, sources)
select phone_e164, customer_ids, sources from conflicts
on conflict (phone_e164) do update
set customer_ids = excluded.customer_ids,
    sources = excluded.sources,
    detected_at = now();

-- Repair the existing profile gaps by creating one shared profile row for each
-- Auth user. Customer-specific details seed the shared row when available.
insert into public.profiles (
  id, email, full_name, phone_number, phone, whatsapp, whatsapp_number,
  date_of_birth, customer_avatar_path, role
)
select
  u.id,
  u.email,
  coalesce(nullif(btrim(ap.full_name), ''), nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), nullif(btrim(u.raw_user_meta_data->>'name'), '')),
  coalesce(
    case when u.phone_confirmed_at is not null then studioflow_android_private.normalize_phone_e164(u.phone) end,
    nullif(btrim(ap.phone), ''),
    nullif(btrim(u.raw_user_meta_data->>'phone'), ''),
    nullif(btrim(u.raw_user_meta_data->>'phone_number'), '')
  ),
  coalesce(
    case when u.phone_confirmed_at is not null then studioflow_android_private.normalize_phone_e164(u.phone) end,
    nullif(btrim(ap.phone), ''),
    nullif(btrim(u.raw_user_meta_data->>'phone'), ''),
    nullif(btrim(u.raw_user_meta_data->>'phone_number'), '')
  ),
  coalesce(nullif(btrim(ap.whatsapp_number), ''), nullif(btrim(u.raw_user_meta_data->>'whatsapp_number'), '')),
  coalesce(nullif(btrim(ap.whatsapp_number), ''), nullif(btrim(u.raw_user_meta_data->>'whatsapp_number'), '')),
  ap.date_of_birth,
  ap.photo_path,
  case
    when u.raw_user_meta_data->>'role' in ('customer', 'owner') then u.raw_user_meta_data->>'role'
    when ap.customer_id is not null then 'customer'
    else null
  end
from auth.users u
left join public.studioflow_android_profiles ap on ap.customer_id = u.id
on conflict (id) do update set
  email = coalesce(excluded.email, public.profiles.email),
  full_name = case
    when nullif(btrim(public.profiles.full_name), '') is null
      or lower(btrim(public.profiles.full_name)) = 'user'
    then coalesce(excluded.full_name, public.profiles.full_name)
    else public.profiles.full_name
  end,
  phone_number = case
    when exists (
      select 1 from auth.users current_user
      where current_user.id = excluded.id and current_user.phone_confirmed_at is not null
    ) then excluded.phone_number
    else coalesce(nullif(btrim(public.profiles.phone_number), ''), excluded.phone_number)
  end,
  phone = case
    when exists (
      select 1 from auth.users current_user
      where current_user.id = excluded.id and current_user.phone_confirmed_at is not null
    ) then excluded.phone
    else coalesce(nullif(btrim(public.profiles.phone), ''), excluded.phone)
  end,
  whatsapp = coalesce(nullif(btrim(public.profiles.whatsapp), ''), excluded.whatsapp),
  whatsapp_number = coalesce(nullif(btrim(public.profiles.whatsapp_number), ''), excluded.whatsapp_number),
  date_of_birth = coalesce(public.profiles.date_of_birth, excluded.date_of_birth),
  customer_avatar_path = coalesce(public.profiles.customer_avatar_path, excluded.customer_avatar_path),
  role = coalesce(public.profiles.role, excluded.role),
  updated_at = now();

-- A verified Auth phone is authoritative; legacy phone/WhatsApp fields are
-- deliberately not upgraded into verified Auth identities by this migration.
update public.studioflow_android_profiles ap
set phone = studioflow_android_private.normalize_phone_e164(u.phone),
    updated_at = now()
from auth.users u
where u.id = ap.customer_id
  and u.phone_confirmed_at is not null
  and studioflow_android_private.normalize_phone_e164(u.phone) is not null
  and ap.phone is distinct from studioflow_android_private.normalize_phone_e164(u.phone);

create or replace function studioflow_android_private.guard_verified_phone_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
begin
  if tg_op = 'UPDATE' and new.phone is not distinct from old.phone then
    return new;
  end if;
  if nullif(btrim(coalesce(new.phone, '')), '') is null then
    return new;
  end if;

  v_phone := studioflow_android_private.normalize_phone_e164(new.phone);
  if v_phone is null then
    raise exception 'Enter a valid phone number in E.164 format before using it for sign-in'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.profiles p
    where p.id <> new.id
      and (
        studioflow_android_private.normalize_phone_e164(p.phone) = v_phone
        or studioflow_android_private.normalize_phone_e164(p.phone_number) = v_phone
        or studioflow_android_private.normalize_phone_e164(p.whatsapp) = v_phone
        or studioflow_android_private.normalize_phone_e164(p.whatsapp_number) = v_phone
      )
  ) or exists (
    select 1
    from public.studioflow_android_profiles ap
    where ap.customer_id <> new.id
      and (
        studioflow_android_private.normalize_phone_e164(ap.phone) = v_phone
        or studioflow_android_private.normalize_phone_e164(ap.whatsapp_number) = v_phone
      )
  ) then
    raise exception 'This phone number is already associated with another account contact. Sign in to the original account and verify the number there; ambiguous records must be reviewed before linking.'
      using errcode = '23505';
  end if;

  return new;
end;
$$;
revoke all on function studioflow_android_private.guard_verified_phone_identity() from public, anon, authenticated;

drop trigger if exists studioflow_guard_phone_identity_insert on auth.users;
create trigger studioflow_guard_phone_identity_insert
before insert on auth.users
for each row execute function studioflow_android_private.guard_verified_phone_identity();

drop trigger if exists studioflow_guard_phone_identity_update on auth.users;
create trigger studioflow_guard_phone_identity_update
before update of phone on auth.users
for each row execute function studioflow_android_private.guard_verified_phone_identity();

create or replace function studioflow_android_private.sync_customer_profile_to_shared()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  select u.email into v_email from auth.users u where u.id = new.customer_id;

  insert into public.profiles (
    id, email, full_name, phone_number, phone, whatsapp, whatsapp_number,
    date_of_birth, customer_avatar_path, role, updated_at
  ) values (
    new.customer_id, v_email, nullif(btrim(new.full_name), ''),
    nullif(btrim(new.phone), ''), nullif(btrim(new.phone), ''),
    nullif(btrim(new.whatsapp_number), ''), nullif(btrim(new.whatsapp_number), ''),
    new.date_of_birth, new.photo_path, 'customer', now()
  )
  on conflict (id) do update set
    email = coalesce(excluded.email, public.profiles.email),
    full_name = coalesce(excluded.full_name, public.profiles.full_name),
    phone_number = coalesce(excluded.phone_number, public.profiles.phone_number),
    phone = coalesce(excluded.phone, public.profiles.phone),
    whatsapp = coalesce(excluded.whatsapp, public.profiles.whatsapp),
    whatsapp_number = coalesce(excluded.whatsapp_number, public.profiles.whatsapp_number),
    date_of_birth = coalesce(excluded.date_of_birth, public.profiles.date_of_birth),
    customer_avatar_path = coalesce(excluded.customer_avatar_path, public.profiles.customer_avatar_path),
    role = coalesce(public.profiles.role, 'customer'),
    updated_at = now()
  where public.profiles.email is distinct from coalesce(excluded.email, public.profiles.email)
     or public.profiles.full_name is distinct from coalesce(excluded.full_name, public.profiles.full_name)
     or public.profiles.phone_number is distinct from coalesce(excluded.phone_number, public.profiles.phone_number)
     or public.profiles.phone is distinct from coalesce(excluded.phone, public.profiles.phone)
     or public.profiles.whatsapp is distinct from coalesce(excluded.whatsapp, public.profiles.whatsapp)
     or public.profiles.whatsapp_number is distinct from coalesce(excluded.whatsapp_number, public.profiles.whatsapp_number)
     or public.profiles.date_of_birth is distinct from coalesce(excluded.date_of_birth, public.profiles.date_of_birth)
     or public.profiles.customer_avatar_path is distinct from coalesce(excluded.customer_avatar_path, public.profiles.customer_avatar_path);
  return new;
end;
$$;
revoke all on function studioflow_android_private.sync_customer_profile_to_shared() from public, anon, authenticated;

drop trigger if exists studioflow_customer_shared_profile_sync on public.studioflow_android_profiles;
create trigger studioflow_customer_shared_profile_sync
after insert or update on public.studioflow_android_profiles
for each row execute function studioflow_android_private.sync_customer_profile_to_shared();

create or replace function studioflow_android_private.sync_shared_profile_to_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := coalesce(nullif(btrim(new.phone), ''), nullif(btrim(new.phone_number), ''));
  v_whatsapp text := coalesce(nullif(btrim(new.whatsapp_number), ''), nullif(btrim(new.whatsapp), ''));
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
$$;
revoke all on function studioflow_android_private.sync_shared_profile_to_customer() from public, anon, authenticated;

drop trigger if exists studioflow_shared_customer_profile_sync on public.profiles;
create trigger studioflow_shared_customer_profile_sync
after update of full_name, phone, phone_number, whatsapp, whatsapp_number,
  date_of_birth, customer_avatar_path
on public.profiles
for each row
when (
  old.full_name is distinct from new.full_name
  or old.phone is distinct from new.phone
  or old.phone_number is distinct from new.phone_number
  or old.whatsapp is distinct from new.whatsapp
  or old.whatsapp_number is distinct from new.whatsapp_number
  or old.date_of_birth is distinct from new.date_of_birth
  or old.customer_avatar_path is distinct from new.customer_avatar_path
)
execute function studioflow_android_private.sync_shared_profile_to_customer();

create or replace function studioflow_android_private.sync_auth_user_to_shared_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_verified_phone text;
  v_name text;
  v_role text;
  v_whatsapp text;
  v_dob date;
  v_photo text;
begin
  select
    nullif(btrim(ap.full_name), ''),
    nullif(btrim(ap.whatsapp_number), ''),
    ap.date_of_birth,
    ap.photo_path
  into v_name, v_whatsapp, v_dob, v_photo
  from public.studioflow_android_profiles ap
  where ap.customer_id = new.id;

  if v_name is null then
    v_name := nullif(btrim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')), '');
  end if;
  v_role := case when new.raw_user_meta_data->>'role' in ('customer', 'owner')
    then new.raw_user_meta_data->>'role' else null end;
  v_verified_phone := case
    when new.phone_confirmed_at is not null
    then studioflow_android_private.normalize_phone_e164(new.phone)
    else null
  end;

  insert into public.profiles (
    id, email, full_name, phone_number, phone, whatsapp, whatsapp_number,
    date_of_birth, customer_avatar_path, role
  ) values (
    new.id, new.email, v_name, v_verified_phone, v_verified_phone,
    v_whatsapp, v_whatsapp, v_dob, v_photo,
    coalesce(v_role, case when v_name is not null or v_verified_phone is not null then 'customer' else null end)
  )
  on conflict (id) do update set
    email = coalesce(excluded.email, public.profiles.email),
    full_name = case
      when nullif(btrim(public.profiles.full_name), '') is null
        or lower(btrim(public.profiles.full_name)) = 'user'
      then coalesce(excluded.full_name, public.profiles.full_name)
      else public.profiles.full_name
    end,
    phone_number = case when v_verified_phone is not null then v_verified_phone
      else coalesce(nullif(btrim(public.profiles.phone_number), ''), excluded.phone_number) end,
    phone = case when v_verified_phone is not null then v_verified_phone
      else coalesce(nullif(btrim(public.profiles.phone), ''), excluded.phone) end,
    whatsapp = coalesce(nullif(btrim(public.profiles.whatsapp), ''), excluded.whatsapp),
    whatsapp_number = coalesce(nullif(btrim(public.profiles.whatsapp_number), ''), excluded.whatsapp_number),
    date_of_birth = coalesce(public.profiles.date_of_birth, excluded.date_of_birth),
    customer_avatar_path = coalesce(public.profiles.customer_avatar_path, excluded.customer_avatar_path),
    role = coalesce(public.profiles.role, excluded.role),
    updated_at = now();

  if v_verified_phone is not null then
    update public.studioflow_android_profiles ap
    set phone = v_verified_phone, updated_at = now()
    where ap.customer_id = new.id
      and ap.phone is distinct from v_verified_phone;
  end if;

  return new;
end;
$$;
revoke all on function studioflow_android_private.sync_auth_user_to_shared_profile() from public, anon, authenticated;

drop trigger if exists studioflow_auth_user_shared_profile_insert on auth.users;
create trigger studioflow_auth_user_shared_profile_insert
after insert on auth.users
for each row execute function studioflow_android_private.sync_auth_user_to_shared_profile();

drop trigger if exists studioflow_auth_user_shared_profile_update on auth.users;
create trigger studioflow_auth_user_shared_profile_update
after update of email, raw_user_meta_data, phone, phone_confirmed_at on auth.users
for each row execute function studioflow_android_private.sync_auth_user_to_shared_profile();

-- Hydrate the customer extension from the Auth user and shared profile, while
-- never treating an unverified Auth phone or a WhatsApp contact as verified.
create or replace function studioflow_android_private.profile()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
begin
  if uid is null then raise exception 'Sign in required'; end if;

  select u.raw_user_meta_data,
         case when u.phone_confirmed_at is not null
           then studioflow_android_private.normalize_phone_e164(u.phone)
           else null end,
         nullif(btrim(p.full_name), '')
  into meta, v_verified_phone, v_existing_name
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = uid;

  if not found then raise exception 'Sign in required'; end if;

  v_name := left(coalesce(v_existing_name,
    nullif(nullif(btrim(meta->>'full_name'), ''), 'null'),
    nullif(nullif(btrim(meta->>'name'), ''), 'null'), ''), 150);

  v_whatsapp := nullif(nullif(btrim(meta->>'whatsapp_number'), ''), 'null');
  if v_whatsapp is not null and v_whatsapp !~ '^[+][9][1][6-9][0-9]{9}$' then
    v_whatsapp := null;
  end if;

  v_phone := left(coalesce(v_verified_phone,
    nullif(nullif(btrim(meta->>'phone'), ''), 'null'),
    nullif(nullif(btrim(meta->>'phone_number'), ''), 'null'),
    v_whatsapp, ''), 30);

  raw_dob := meta->>'date_of_birth';
  if raw_dob ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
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

  insert into public.studioflow_android_profiles as p (
    customer_id, full_name, phone, whatsapp_number, date_of_birth
  ) values (uid, v_name, v_phone, v_whatsapp, dob)
  on conflict (customer_id) do update set
    full_name = coalesce(nullif(nullif(btrim(p.full_name), ''), 'null'), excluded.full_name),
    phone = case when v_verified_phone is not null then v_verified_phone
      else coalesce(nullif(nullif(btrim(p.phone), ''), 'null'), nullif(excluded.phone, ''),
        nullif(nullif(btrim(p.whatsapp_number), ''), 'null'), '') end,
    whatsapp_number = coalesce(nullif(nullif(btrim(p.whatsapp_number), ''), 'null'), excluded.whatsapp_number),
    date_of_birth = coalesce(p.date_of_birth, excluded.date_of_birth);

  return (
    select (to_jsonb(p) - 'referred_by') || jsonb_build_object(
      'full_name', coalesce(nullif(p.full_name, 'null'), ''),
      'phone', coalesce(nullif(p.phone, 'null'), ''),
      'whatsapp_number', coalesce(nullif(p.whatsapp_number, 'null'), ''),
      'date_of_birth', coalesce(p.date_of_birth::text, '')
    )
    from public.studioflow_android_profiles p
    where p.customer_id = uid
  );
end;
$$;

notify pgrst, 'reload schema';
commit;
