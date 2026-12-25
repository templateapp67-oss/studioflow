begin;

-- Serialize existing-contact snapshot and migration writes before taking
-- individual table locks, so the inventory cannot change mid-backfill.
lock table auth.users, public.profiles, public.studioflow_android_profiles
  in share row exclusive mode;

-- Customer App identity is anchored to the verified Supabase Auth user. Legacy
-- profile phone/WhatsApp values remain contact data until the owner verifies
-- the number; they are never used to merge or sign in to an account.
alter table public.profiles
  add column if not exists verified_phone_e164 text,
  add column if not exists customer_photo_path text,
  add column if not exists date_of_birth date;

alter table public.studioflow_android_profiles
  add column if not exists verified_phone_e164 text,
  add column if not exists phone_identity_status text not null default 'unverified',
  add column if not exists phone_identity_conflict_count integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'studioflow_android_profiles_phone_identity_status_check'
      and conrelid = 'public.studioflow_android_profiles'::regclass
  ) then
    alter table public.studioflow_android_profiles
      add constraint studioflow_android_profiles_phone_identity_status_check
      check (phone_identity_status in ('unverified', 'ambiguous', 'verified'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'studioflow_android_profiles_phone_identity_conflict_count_check'
      and conrelid = 'public.studioflow_android_profiles'::regclass
  ) then
    alter table public.studioflow_android_profiles
      add constraint studioflow_android_profiles_phone_identity_conflict_count_check
      check (phone_identity_conflict_count >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'studioflow_android_profiles_verified_phone_e164_check'
      and conrelid = 'public.studioflow_android_profiles'::regclass
  ) then
    alter table public.studioflow_android_profiles
      add constraint studioflow_android_profiles_verified_phone_e164_check
      check (
        verified_phone_e164 is null
        or verified_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_verified_phone_e164_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_verified_phone_e164_check
      check (
        verified_phone_e164 is null
        or verified_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'
      );
  end if;
end;
$$;

create or replace function studioflow_android_private.normalize_indian_phone(p_phone text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  with normalized as (
    select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as digits
  )
  select case
    when length(digits) = 10
      and substring(digits, 1, 1) between '6' and '9'
      then '+91' || digits
    when length(digits) = 12
      and left(digits, 2) = '91'
      and substring(digits, 3, 1) between '6' and '9'
      then '+' || digits
    when length(digits) = 14
      and left(digits, 4) = '0091'
      and substring(digits, 5, 1) between '6' and '9'
      then '+91' || substring(digits, 5)
    else null
  end
  from normalized;
$$;

-- A customer cannot create a second account using a contact phone already
-- present on another customer profile. This is a duplicate-signup guard, not
-- an identity merge: the user must sign into the intended existing account
-- and complete Supabase Auth phone verification there.
create or replace function studioflow_android_private.reject_duplicate_customer_signup_phone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $phone_guard$
declare
  raw_phone text;
  normalized_phone text;
begin
  if lower(btrim(coalesce(new.raw_user_meta_data ->> 'role', ''))) <> 'customer'
     and not (coalesce(new.raw_user_meta_data, '{}'::jsonb) ? 'customer_referral_code') then
    return new;
  end if;

  raw_phone := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'whatsapp_number'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'phone'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'phone_number'), '')
  );
  if raw_phone is null then
    return new;
  end if;

  normalized_phone := studioflow_android_private.normalize_indian_phone(raw_phone);
  if normalized_phone is null then
    return new;
  end if;

  -- Serialize concurrent signups claiming the same normalized customer phone.
  -- The transaction lock is held until auth.users and the profile/contact-claim
  -- triggers commit, so the next signup sees the first claim before proceeding.
  perform pg_advisory_xact_lock(hashtextextended(normalized_phone, 94127));

  if exists (
    select 1
    from studioflow_android_private.customer_phone_contact_claims claims
    where claims.phone_e164 = normalized_phone
  ) or exists (
    select 1
    from auth.users existing_user
    where existing_user.phone_confirmed_at is not null
      and studioflow_android_private.normalize_indian_phone(existing_user.phone) = normalized_phone
  ) or exists (
    select 1
    from public.profiles existing_profile
    where studioflow_android_private.normalize_indian_phone(existing_profile.verified_phone_e164) = normalized_phone
       or studioflow_android_private.normalize_indian_phone(existing_profile.phone) = normalized_phone
       or studioflow_android_private.normalize_indian_phone(existing_profile.phone_number) = normalized_phone
       or studioflow_android_private.normalize_indian_phone(existing_profile.whatsapp) = normalized_phone
       or studioflow_android_private.normalize_indian_phone(existing_profile.whatsapp_number) = normalized_phone
       or studioflow_android_private.normalize_indian_phone(existing_profile.mobile) = normalized_phone
  ) then
    raise exception 'Phone number is already associated with an existing customer account. Sign in to that account and verify the phone instead of creating a new account.'
      using errcode = '23505', constraint = 'studioflow_customer_phone_signup_unique';
  end if;

  return new;
end;
$phone_guard$;

revoke all on function studioflow_android_private.reject_duplicate_customer_signup_phone() from public, anon, authenticated;

-- Private contact claims are deliberately non-unique: historical contact
-- numbers can collide. A collision is recorded as ambiguous and never
-- automatically selects, merges, or signs in to one of those Auth users.
create table if not exists studioflow_android_private.customer_phone_contact_claims (
  customer_id uuid not null references auth.users(id) on delete cascade,
  phone_e164 text not null check (phone_e164 ~ '^\+91[6-9][0-9]{9}$'),
  source text not null check (source in ('phone', 'whatsapp', 'verified_auth')),
  created_at timestamptz not null default now(),
  primary key (customer_id, phone_e164, source)
);

create index if not exists customer_phone_contact_claims_phone_idx
  on studioflow_android_private.customer_phone_contact_claims(phone_e164, customer_id);

alter table studioflow_android_private.customer_phone_contact_claims enable row level security;
revoke all on studioflow_android_private.customer_phone_contact_claims from public, anon, authenticated;

-- A signed-in user may link a verified phone only when that normalized number
-- is not already saved as a contact on another account. This prevents linking
-- a shared legacy contact to the wrong Auth identity.
create or replace function studioflow_android_private.reject_duplicate_verified_phone_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $phone_link_guard$
declare
  normalized_phone text;
begin
  if new.phone_confirmed_at is null or new.phone is null then
    return new;
  end if;

  normalized_phone := studioflow_android_private.normalize_indian_phone(new.phone);
  if normalized_phone is null then
    return new;
  end if;

  if exists (
    select 1
    from studioflow_android_private.customer_phone_contact_claims claims
    where claims.phone_e164 = normalized_phone
      and claims.customer_id <> new.id
  ) or exists (
    select 1
    from public.profiles profile
    where profile.id <> new.id
      and (
        studioflow_android_private.normalize_indian_phone(profile.verified_phone_e164) = normalized_phone
        or studioflow_android_private.normalize_indian_phone(profile.phone) = normalized_phone
        or studioflow_android_private.normalize_indian_phone(profile.phone_number) = normalized_phone
        or studioflow_android_private.normalize_indian_phone(profile.whatsapp) = normalized_phone
        or studioflow_android_private.normalize_indian_phone(profile.whatsapp_number) = normalized_phone
        or studioflow_android_private.normalize_indian_phone(profile.mobile) = normalized_phone
      )
  ) then
    raise exception 'This phone number is already saved on another customer profile. Sign in to the intended account with its email, or resolve the existing contact conflict before linking the phone.'
      using errcode = '23505', constraint = 'studioflow_customer_phone_link_unique';
  end if;

  return new;
end;
$phone_link_guard$;

revoke all on function studioflow_android_private.reject_duplicate_verified_phone_link() from public, anon, authenticated;

drop trigger if exists studioflow_customer_verified_phone_link_guard on auth.users;
create trigger studioflow_customer_verified_phone_link_guard
before update of phone, phone_confirmed_at on auth.users
for each row execute function studioflow_android_private.reject_duplicate_verified_phone_link();

create or replace function studioflow_android_private.refresh_customer_phone_claims(p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_keys text[] := array[]::text[];
  new_keys text[] := array[]::text[];
  affected_keys text[] := array[]::text[];
begin
  select coalesce(array_agg(distinct phone_e164), array[]::text[])
    into old_keys
  from studioflow_android_private.customer_phone_contact_claims
  where customer_id = p_customer_id;

  delete from studioflow_android_private.customer_phone_contact_claims
  where customer_id = p_customer_id;

  insert into studioflow_android_private.customer_phone_contact_claims(customer_id, phone_e164, source)
  select p_customer_id, normalized.phone_e164, normalized.source
  from public.studioflow_android_profiles p
  cross join lateral (
    values
      (studioflow_android_private.normalize_indian_phone(p.phone), 'phone'::text),
      (studioflow_android_private.normalize_indian_phone(p.whatsapp_number), 'whatsapp'::text),
      (studioflow_android_private.normalize_indian_phone(p.verified_phone_e164), 'verified_auth'::text)
  ) as normalized(phone_e164, source)
  where p.customer_id = p_customer_id
    and normalized.phone_e164 is not null
  on conflict (customer_id, phone_e164, source) do nothing;

  select coalesce(array_agg(distinct phone_e164), array[]::text[])
    into new_keys
  from studioflow_android_private.customer_phone_contact_claims
  where customer_id = p_customer_id;

  select coalesce(array_agg(distinct value), array[]::text[])
    into affected_keys
  from unnest(old_keys || new_keys) as keys(value);

  -- Refresh the affected customer's status and every other customer sharing
  -- one of the old/new contact numbers. Only verified Auth phones are usable
  -- as authentication identities.
  update public.studioflow_android_profiles p
  set phone_identity_conflict_count = coalesce((
        select max(counts.customer_count - 1)
        from (
          select count(distinct claims.customer_id)::integer as customer_count
          from studioflow_android_private.customer_phone_contact_claims claims
          where claims.phone_e164 in (
            select own.phone_e164
            from studioflow_android_private.customer_phone_contact_claims own
            where own.customer_id = p.customer_id
          )
          group by claims.phone_e164
        ) counts
      ), 0),
      phone_identity_status = case
        when p.verified_phone_e164 is not null then 'verified'
        when coalesce((
          select max(counts.customer_count - 1)
          from (
            select count(distinct claims.customer_id)::integer as customer_count
            from studioflow_android_private.customer_phone_contact_claims claims
            where claims.phone_e164 in (
              select own.phone_e164
              from studioflow_android_private.customer_phone_contact_claims own
              where own.customer_id = p.customer_id
            )
            group by claims.phone_e164
          ) counts
        ), 0) > 0 then 'ambiguous'
        else 'unverified'
      end
  where p.customer_id = p_customer_id
     or p.customer_id in (
       select claims.customer_id
       from studioflow_android_private.customer_phone_contact_claims claims
       where claims.phone_e164 = any(affected_keys)
     );
end;
$$;

create or replace function studioflow_android_private.sync_customer_identity(p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  auth_user auth.users%rowtype;
  customer_profile public.studioflow_android_profiles%rowtype;
  verified_phone text;
  profile_phone text;
  profile_name text;
  whatsapp_phone text;
  customer_role text;
begin
  select * into auth_user
  from auth.users
  where id = p_customer_id;

  if not found then
    return;
  end if;

  select * into customer_profile
  from public.studioflow_android_profiles
  where customer_id = p_customer_id;

  if not found then
    return;
  end if;

  verified_phone := case
    when auth_user.phone_confirmed_at is not null
      and auth_user.phone ~ '^\+[1-9][0-9]{7,14}$'
      then auth_user.phone
    else null
  end;

  -- This field is the verified authentication number. It is separate from
  -- the legacy phone/WhatsApp contact values and cannot be populated by
  -- user-editable metadata.
  update public.studioflow_android_profiles
  set verified_phone_e164 = verified_phone
  where customer_id = p_customer_id
    and verified_phone_e164 is distinct from verified_phone;

  perform studioflow_android_private.refresh_customer_phone_claims(p_customer_id);

  profile_name := coalesce(
    nullif(btrim(customer_profile.full_name), ''),
    nullif(btrim(auth_user.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(auth_user.raw_user_meta_data ->> 'name'), '')
  );
  whatsapp_phone := nullif(btrim(customer_profile.whatsapp_number), '');
  profile_phone := coalesce(
    verified_phone,
    nullif(btrim(customer_profile.phone), ''),
    whatsapp_phone
  );
  customer_role := case
    when auth_user.raw_user_meta_data ->> 'role' in ('customer', 'owner')
      then auth_user.raw_user_meta_data ->> 'role'
    else null
  end;

  insert into public.profiles (
    id,
    email,
    full_name,
    phone_number,
    phone,
    whatsapp,
    whatsapp_number,
    customer_photo_path,
    date_of_birth,
    verified_phone_e164,
    role,
    updated_at
  ) values (
    p_customer_id,
    nullif(lower(btrim(auth_user.email)), ''),
    profile_name,
    profile_phone,
    profile_phone,
    whatsapp_phone,
    whatsapp_phone,
    customer_profile.photo_path,
    customer_profile.date_of_birth,
    verified_phone,
    customer_role,
    now()
  )
  on conflict (id) do update set
    email = coalesce(excluded.email, public.profiles.email),
    -- A customer identity sync does not claim a new name for an existing salon owner.
    full_name = case
      when nullif(btrim(to_jsonb(profiles)->>'salon_name'), '') is not null
        then public.profiles.full_name
      else coalesce(nullif(btrim(excluded.full_name), ''), public.profiles.full_name)
    end,
    phone_number = coalesce(
      excluded.verified_phone_e164,
      nullif(btrim(excluded.phone_number), ''),
      public.profiles.phone_number
    ),
    phone = coalesce(
      excluded.verified_phone_e164,
      nullif(btrim(excluded.phone), ''),
      public.profiles.phone
    ),
    whatsapp = coalesce(
      nullif(btrim(excluded.whatsapp), ''),
      public.profiles.whatsapp
    ),
    whatsapp_number = coalesce(
      nullif(btrim(excluded.whatsapp_number), ''),
      public.profiles.whatsapp_number
    ),
    customer_photo_path = coalesce(excluded.customer_photo_path, public.profiles.customer_photo_path),
    date_of_birth = coalesce(excluded.date_of_birth, public.profiles.date_of_birth),
    verified_phone_e164 = excluded.verified_phone_e164,
    role = coalesce(public.profiles.role, excluded.role),
    updated_at = now();
end;
$$;

create or replace function studioflow_android_private.sync_customer_profile_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform studioflow_android_private.sync_customer_identity(new.customer_id);
  return new;
end;
$$;

create or replace function studioflow_android_private.sync_customer_auth_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform studioflow_android_private.sync_customer_identity(new.id);
  return new;
end;
$$;

revoke all on function studioflow_android_private.normalize_indian_phone(text) from public, anon, authenticated;
revoke all on function studioflow_android_private.refresh_customer_phone_claims(uuid) from public, anon, authenticated;
revoke all on function studioflow_android_private.sync_customer_identity(uuid) from public, anon, authenticated;
revoke all on function studioflow_android_private.sync_customer_profile_trigger() from public, anon, authenticated;
revoke all on function studioflow_android_private.sync_customer_auth_trigger() from public, anon, authenticated;

drop trigger if exists studioflow_customer_profile_identity_insert on public.studioflow_android_profiles;
create trigger studioflow_customer_profile_identity_insert
after insert on public.studioflow_android_profiles
for each row execute function studioflow_android_private.sync_customer_profile_trigger();

drop trigger if exists studioflow_customer_profile_identity_update on public.studioflow_android_profiles;
create trigger studioflow_customer_profile_identity_update
after update of full_name, phone, whatsapp_number, photo_path, date_of_birth
on public.studioflow_android_profiles
for each row execute function studioflow_android_private.sync_customer_profile_trigger();

drop trigger if exists studioflow_customer_signup_phone_guard on auth.users;
create trigger studioflow_customer_signup_phone_guard
before insert on auth.users
for each row execute function studioflow_android_private.reject_duplicate_customer_signup_phone();

drop trigger if exists studioflow_customer_auth_identity_insert on auth.users;
create trigger studioflow_customer_auth_identity_insert
after insert on auth.users
for each row execute function studioflow_android_private.sync_customer_auth_trigger();

drop trigger if exists studioflow_customer_auth_identity_update on auth.users;
create trigger studioflow_customer_auth_identity_update
after update of email, phone, phone_confirmed_at, raw_user_meta_data
on auth.users
for each row execute function studioflow_android_private.sync_customer_auth_trigger();

-- The deployed 20261214090000 guards validate INSERT values even when an
-- UPSERT resolves to an existing shared profile. The later 20261218135542
-- same-account hydration policy must be available before this backfill.
-- Refresh the private collision inventory from existing persisted contacts
-- under a write-blocking transaction lock; no user/contact is reassigned.
-- The explicit Auth verified-phone guards are not relaxed.
do $legacy_inventory$
begin
  -- The predecessor exists in the release chain; isolated feature fixtures
  -- without the predecessor's triggers do not require its inventory.
  if to_regclass('studioflow_android_private.phone_identity_conflicts') is not null then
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
      union all
      select u.id, v.value, v.source
      from auth.users u
      cross join lateral (values
        (u.phone, 'auth.users.phone'),
        (u.raw_user_meta_data->>'phone', 'auth.users.raw_user_meta_data.phone'),
        (u.raw_user_meta_data->>'phone_number', 'auth.users.raw_user_meta_data.phone_number'),
        (u.raw_user_meta_data->>'whatsapp_number', 'auth.users.raw_user_meta_data.whatsapp_number')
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
  end if;
end;
$legacy_inventory$;

create or replace function studioflow_android_private.guard_customer_contact_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_phone text;
  v_whatsapp text;
begin
  if tg_op = 'INSERT' then
    v_phone := studioflow_android_private.normalize_phone_e164(new.phone);
    v_whatsapp := studioflow_android_private.normalize_phone_e164(new.whatsapp_number);
  else
    v_phone := case when new.phone is distinct from old.phone
      then studioflow_android_private.normalize_phone_e164(new.phone) end;
    v_whatsapp := case when new.whatsapp_number is distinct from old.whatsapp_number
      then studioflow_android_private.normalize_phone_e164(new.whatsapp_number) end;
  end if;

  if v_phone is null and v_whatsapp is null then
    return new;
  end if;

  -- Keep the same deterministic lock order used by the Auth-phone guard.
  if v_phone is not null and v_whatsapp is not null then
    if v_phone <= v_whatsapp then
      perform pg_advisory_xact_lock(hashtextextended(v_phone, 20261214));
      if v_whatsapp <> v_phone then
        perform pg_advisory_xact_lock(hashtextextended(v_whatsapp, 20261214));
      end if;
    else
      perform pg_advisory_xact_lock(hashtextextended(v_whatsapp, 20261214));
      perform pg_advisory_xact_lock(hashtextextended(v_phone, 20261214));
    end if;
  elsif v_phone is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_phone, 20261214));
  else
    perform pg_advisory_xact_lock(hashtextextended(v_whatsapp, 20261214));
  end if;

  -- Only a collision that was inventoried before this migration can pass.
  -- Membership is checked against the same customer_id; another account
  -- cannot borrow the exception by choosing a number from the inventory.
  if exists (
    with requested(phone_e164) as (
      select v_phone where v_phone is not null
      union
      select v_whatsapp where v_whatsapp is not null
    )
    select 1
    from requested r
    where not exists (
      select 1
      from studioflow_android_private.phone_identity_conflicts legacy
      where legacy.phone_e164 = r.phone_e164
        and new.customer_id = any(legacy.customer_ids)
    )
    and (
      exists (
        select 1
        from public.studioflow_android_profiles ap
        where ap.customer_id <> new.customer_id
          and (
            studioflow_android_private.normalize_phone_e164(ap.phone) = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(ap.whatsapp_number) = r.phone_e164
          )
      )
      or exists (
        select 1
        from public.profiles p
        where p.id <> new.customer_id
          and (
            studioflow_android_private.normalize_phone_e164(p.phone) = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(p.phone_number) = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(p.whatsapp) = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(p.whatsapp_number) = r.phone_e164
          )
      )
      or exists (
        select 1
        from auth.users u
        where u.id <> new.customer_id
          and (
            studioflow_android_private.normalize_phone_e164(u.phone) = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'phone') = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'phone_number') = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'whatsapp_number') = r.phone_e164
          )
      )
    )
  ) then
    raise exception 'This phone or WhatsApp number is already associated with another Nexora account. Sign in to the original account and verify the number there; ambiguous legacy contacts require review.'
      using errcode = '23505';
  end if;

  return new;
end;
$function$;

revoke all on function studioflow_android_private.guard_customer_contact_identity() from public, anon, authenticated;

create or replace function studioflow_android_private.guard_shared_profile_contact_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_contacts text[] := array[]::text[];
  v_contact text;
begin
  if tg_op = 'INSERT' then
    v_contacts := array[
      studioflow_android_private.normalize_phone_e164(new.phone),
      studioflow_android_private.normalize_phone_e164(new.phone_number),
      studioflow_android_private.normalize_phone_e164(new.whatsapp),
      studioflow_android_private.normalize_phone_e164(new.whatsapp_number)
    ];
  else
    if new.phone is distinct from old.phone then
      v_contacts := array_append(v_contacts, studioflow_android_private.normalize_phone_e164(new.phone));
    end if;
    if new.phone_number is distinct from old.phone_number then
      v_contacts := array_append(v_contacts, studioflow_android_private.normalize_phone_e164(new.phone_number));
    end if;
    if new.whatsapp is distinct from old.whatsapp then
      v_contacts := array_append(v_contacts, studioflow_android_private.normalize_phone_e164(new.whatsapp));
    end if;
    if new.whatsapp_number is distinct from old.whatsapp_number then
      v_contacts := array_append(v_contacts, studioflow_android_private.normalize_phone_e164(new.whatsapp_number));
    end if;
  end if;

  for v_contact in
    select distinct value
    from unnest(v_contacts) as contacts(value)
    where value is not null
    order by value
  loop
    perform pg_advisory_xact_lock(hashtextextended(v_contact, 20261214));

    -- Preserve only the pre-migration value belonging to this same Auth ID.
    -- The Auth verified-phone guard is intentionally not changed by this
    -- exception, so legacy contacts still cannot become login identities.
    if exists (
      select 1
      from studioflow_android_private.phone_identity_conflicts legacy
      where legacy.phone_e164 = v_contact
        and new.id = any(legacy.customer_ids)
    ) then
      continue;
    end if;

    if exists (
      select 1
      from public.profiles p
      where p.id <> new.id
        and (
          studioflow_android_private.normalize_phone_e164(p.phone) = v_contact
          or studioflow_android_private.normalize_phone_e164(p.phone_number) = v_contact
          or studioflow_android_private.normalize_phone_e164(p.whatsapp) = v_contact
          or studioflow_android_private.normalize_phone_e164(p.whatsapp_number) = v_contact
        )
    ) or exists (
      select 1
      from public.studioflow_android_profiles ap
      where ap.customer_id <> new.id
        and (
          studioflow_android_private.normalize_phone_e164(ap.phone) = v_contact
          or studioflow_android_private.normalize_phone_e164(ap.whatsapp_number) = v_contact
        )
    ) or exists (
      select 1
      from auth.users u
      where u.id <> new.id
        and (
          studioflow_android_private.normalize_phone_e164(u.phone) = v_contact
          or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'phone') = v_contact
          or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'phone_number') = v_contact
          or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'whatsapp_number') = v_contact
        )
    ) then
      raise exception 'This phone or WhatsApp number is already associated with another Nexora account. Sign in to the original account and verify the number there; ambiguous legacy contacts require review.'
        using errcode = '23505';
    end if;
  end loop;

  return new;
end;
$function$;

revoke all on function studioflow_android_private.guard_shared_profile_contact_identity() from public, anon, authenticated;

-- Keep the predecessor's existing customer-to-shared sync from re-claiming an owner name.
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
    full_name = case when nullif(btrim(to_jsonb(profiles)->>'salon_name'), '') is not null then public.profiles.full_name else coalesce(excluded.full_name, public.profiles.full_name) end,
    phone_number = coalesce(excluded.phone_number, public.profiles.phone_number),
    phone = coalesce(excluded.phone, public.profiles.phone),
    whatsapp = coalesce(excluded.whatsapp, public.profiles.whatsapp),
    whatsapp_number = coalesce(excluded.whatsapp_number, public.profiles.whatsapp_number),
    date_of_birth = coalesce(excluded.date_of_birth, public.profiles.date_of_birth),
    customer_avatar_path = coalesce(excluded.customer_avatar_path, public.profiles.customer_avatar_path),
    role = coalesce(public.profiles.role, 'customer'),
    updated_at = now()
  where public.profiles.email is distinct from coalesce(excluded.email, public.profiles.email)
     or public.profiles.full_name is distinct from case when nullif(btrim(to_jsonb(profiles)->>'salon_name'), '') is not null then public.profiles.full_name else coalesce(excluded.full_name, public.profiles.full_name) end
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


-- Backfill customer identity records only. Existing user IDs, bookings, points,
-- referral ownership and private photos are not merged, reassigned or deleted.
do $$
declare
  customer record;
begin
  for customer in
    select customer_id
    from public.studioflow_android_profiles
    order by customer_id
  loop
    perform studioflow_android_private.sync_customer_identity(customer.customer_id);
  end loop;
end;
$$;

create unique index if not exists studioflow_android_profiles_verified_phone_uidx
  on public.studioflow_android_profiles(verified_phone_e164)
  where verified_phone_e164 is not null;

create index if not exists profiles_verified_phone_e164_idx
  on public.profiles(verified_phone_e164)
  where verified_phone_e164 is not null;

comment on column public.studioflow_android_profiles.phone is
  'Legacy/customer contact value. It is not an authentication identity unless separately verified in Supabase Auth.';
comment on column public.studioflow_android_profiles.whatsapp_number is
  'Customer WhatsApp contact value. It is not an authentication identity unless separately verified in Supabase Auth.';
comment on column public.studioflow_android_profiles.verified_phone_e164 is
  'Phone number verified by Supabase Auth for this exact auth.users.id; the only customer phone value accepted for phone OTP sign-in.';
comment on column public.studioflow_android_profiles.phone_identity_status is
  'verified = confirmed Supabase Auth phone; ambiguous = legacy contact shared by multiple customer IDs; unverified = contact is not an authenticated identifier.';
comment on column public.profiles.customer_photo_path is
  'Private Nexora customer avatar path, scoped to the matching auth.users.id.';

notify pgrst, 'reload schema';
commit;
