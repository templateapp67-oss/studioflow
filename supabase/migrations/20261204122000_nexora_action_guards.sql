begin;

create function studioflow_commercial.guard_additional_branch()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if not new.is_active then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.is_active and old.site_id = new.site_id then
    return new;
  end if;
  perform 1 from public.studioflow_accounts where user_id = new.site_id for update;
  if exists (select 1 from public.branches b where b.site_id = new.site_id and b.is_active and b.id <> new.id) then
    perform studioflow_commercial.assert_plan_feature(new.site_id, 'branches');
  end if;
  return new;
end;
$$;

create trigger enforce_nexora_additional_branch
before insert or update of is_active, site_id on public.branches
for each row execute function studioflow_commercial.guard_additional_branch();

create function studioflow_commercial.guard_retention_settings()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.revisit_enabled or new.birthday_enabled then
    perform studioflow_commercial.assert_plan_feature(new.owner_id, 'retention');
  end if;
  return new;
end;
$$;

create trigger enforce_nexora_retention_settings
before insert or update on studioflow_private.retention_settings
for each row execute function studioflow_commercial.guard_retention_settings();

create function studioflow_commercial.guard_whatsapp_connection()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if tg_table_name = 'salon_whatsapp_oauth_states' then
    perform studioflow_commercial.assert_plan_feature(new.owner_id, 'whatsapp-api');
  elsif new.connection_status = 'connected' then
    perform studioflow_commercial.assert_plan_feature(new.owner_id, 'whatsapp-api');
  end if;
  return new;
end;
$$;

create trigger enforce_nexora_whatsapp_oauth
before insert on public.salon_whatsapp_oauth_states
for each row execute function studioflow_commercial.guard_whatsapp_connection();

create trigger enforce_nexora_whatsapp_connection
before insert or update of connection_status, owner_id, access_token_ciphertext on public.salon_whatsapp_connections
for each row execute function studioflow_commercial.guard_whatsapp_connection();

revoke all on function studioflow_commercial.guard_additional_branch(),
  studioflow_commercial.guard_retention_settings(),
  studioflow_commercial.guard_whatsapp_connection() from public, anon, authenticated;

create or replace function studioflow_private.retention_candidates(p_owner uuid default null, p_customer uuid default null)
returns table (owner_id uuid, customer_id uuid, kind text, cycle date,
  phone text, customer_name text, salon_name text, slug text, message text, offer text)
language sql stable security definer set search_path = ''
as $$
  with today as (select (now() at time zone 'Asia/Kolkata')::date as day)
  select settings.owner_id, profile.customer_id, event.kind, event.cycle,
    case when length(contact.phone) = 10 then '91' || contact.phone else contact.phone end,
    coalesce(nullif(btrim(profile.full_name), ''), 'there'),
    coalesce(nullif(website.content->'profile'->>'businessName', ''), 'your salon'),
    website.slug, event.message, event.offer
  from studioflow_private.retention_settings settings
  join public.studioflow_customer_marketing_preferences pref
    on pref.owner_id = settings.owner_id and pref.whatsapp_opt_in
  join public.studioflow_android_profiles profile on profile.customer_id = pref.customer_id
  left join studioflow_private.retention_customers state
    on state.owner_id = settings.owner_id and state.customer_id = profile.customer_id
  left join public.studioflow_owner_contact_notes notes
    on notes.owner_id = settings.owner_id and notes.customer_id = profile.customer_id
  join lateral (
    select w.slug, w.content
    from public.studioflow_websites w where w.owner_id = settings.owner_id and w.published_at is not null
    order by w.published_at desc, w.slug limit 1
  ) website on true
  cross join today
  cross join lateral (select regexp_replace(coalesce(nullif(profile.whatsapp_number, ''), profile.phone, ''), '[^0-9]', '', 'g') as phone) contact
  cross join lateral (
    select 'birthday'::text, make_date(extract(year from today.day)::int, 1, 1), settings.birthday_message, settings.birthday_offer
    where settings.birthday_enabled and pref.birthday_opt_in
      and extract(month from profile.date_of_birth) = extract(month from today.day)
      and extract(day from profile.date_of_birth) = extract(day from today.day)
      and state.last_birthday_wish_year is distinct from extract(year from today.day)::int
    union all
    select 'revisit'::text, state.last_visit_date, settings.revisit_message, ''::text
    where settings.revisit_enabled and state.last_visit_date = today.day - 45
      and not exists (
        select 1 from public.studioflow_bookings b
        where b.owner_id = settings.owner_id and b.customer_id = profile.customer_id and b.starts_at >= now()
          and lower(b.status) not in ('cancelled', 'rejected', 'no_show', 'completed')
          and (lower(b.status) <> 'pending' or b.hold_expires_at is null or b.hold_expires_at > now())
      )
  ) event(kind, cycle, message, offer)
  where (p_owner is null or settings.owner_id = p_owner)
    and (p_customer is null or profile.customer_id = p_customer)
    and studioflow_commercial.effective_entitlements(settings.owner_id)
      #>> '{feature_levels,retention}' in ('basic', 'included', 'advanced')
    and studioflow_private.retention_valid_dob(profile.date_of_birth)
    and not coalesce(notes.do_not_contact, false)
    and contact.phone ~ '^[1-9][0-9]{9,14}$'
    and exists (
      select 1 from public.salon_whatsapp_connections c
      where c.owner_id = settings.owner_id and c.connection_status = 'connected' and c.webhook_subscribed
    )
    and not exists (
      select 1 from studioflow_android_private.crm_contacts m
      where m.owner_id = settings.owner_id and m.do_not_contact
        and right(regexp_replace(m.phone, '[^0-9]', '', 'g'), 10) = right(contact.phone, 10)
    )
$$;

commit;
