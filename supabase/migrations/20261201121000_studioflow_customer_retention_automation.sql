begin;

-- Existing private customer profile and CRM contact remain the sources of DOB.
create function studioflow_private.retention_valid_dob(p_dob date)
returns boolean language sql stable set search_path = ''
as $$
  select coalesce(p_dob between date '1900-01-01' and (now() at time zone 'Asia/Kolkata')::date, false)
$$;

create function public.studioflow_save_booking_birth_date(p_dob date)
returns void language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Sign in before saving your date of birth.' using errcode = '42501'; end if;
  if not studioflow_private.retention_valid_dob(p_dob) then
    raise exception 'Enter a valid date of birth to continue booking.' using errcode = '22023';
  end if;
  insert into public.studioflow_android_profiles (customer_id, date_of_birth)
  values (actor, p_dob)
  on conflict (customer_id) do update
    set date_of_birth = excluded.date_of_birth, updated_at = now()
    where studioflow_android_profiles.date_of_birth is distinct from excluded.date_of_birth;
end
$$;

create function studioflow_private.require_crm_birth_date()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if not studioflow_private.retention_valid_dob(new.date_of_birth) then
    raise exception 'Enter a valid date of birth for this customer.' using errcode = '22023';
  end if;
  return new;
end
$$;

create trigger studioflow_require_crm_birth_date
before insert or update on studioflow_android_private.crm_contacts
for each row execute function studioflow_private.require_crm_birth_date();

create table studioflow_private.retention_settings (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  revisit_enabled boolean not null default false,
  birthday_enabled boolean not null default false,
  revisit_message text not null default 'Hi {{customer_name}}, it has been 45 days since your last visit to {{salon_name}}. Book your next session here: {{booking_link}}' check (length(btrim(revisit_message)) between 1 and 650),
  birthday_message text not null default 'Happy birthday, {{customer_name}}! Wishing you a wonderful day from {{salon_name}}. Book a birthday treat here: {{booking_link}} {{offer_code}}' check (length(btrim(birthday_message)) between 1 and 650),
  birthday_offer text not null default '' check (length(birthday_offer) <= 40)
);

create table studioflow_private.retention_customers (
  owner_id uuid not null references auth.users(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  last_visit_date date,
  last_reminder_sent_at timestamptz,
  last_birthday_wish_year integer,
  primary key (owner_id, customer_id)
);

create table studioflow_private.retention_deliveries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('revisit', 'birthday')),
  cycle date not null,
  status text not null default 'sending' check (status in ('sending', 'accepted', 'failed', 'unknown', 'skipped')),
  provider_message_id text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (owner_id, customer_id, kind, cycle)
);

create table studioflow_private.retention_worker (
  id boolean primary key default true check (id),
  secret_id uuid not null,
  token_hash bytea not null
);

alter table studioflow_private.retention_settings enable row level security;
alter table studioflow_private.retention_customers enable row level security;
alter table studioflow_private.retention_deliveries enable row level security;
alter table studioflow_private.retention_worker enable row level security;
revoke all on studioflow_private.retention_settings, studioflow_private.retention_customers,
  studioflow_private.retention_deliveries, studioflow_private.retention_worker from public, anon, authenticated;

create index studioflow_retention_completed_idx on public.studioflow_bookings (owner_id, customer_id, starts_at desc)
  where status = 'completed';

insert into studioflow_private.retention_customers (owner_id, customer_id, last_visit_date)
select owner_id, customer_id, (max(starts_at) at time zone 'Asia/Kolkata')::date
from public.studioflow_bookings
where status = 'completed' and owner_id is not null and customer_id is not null
group by owner_id, customer_id;

create function studioflow_private.refresh_retention_visit(p_owner uuid, p_customer uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_owner is null or p_customer is null then return; end if;
  -- Serialize recalculations per salon/customer and then read the latest committed visits.
  insert into studioflow_private.retention_customers (owner_id, customer_id)
  values (p_owner, p_customer) on conflict do nothing;
  perform 1 from studioflow_private.retention_customers
    where owner_id = p_owner and customer_id = p_customer for update;
  update studioflow_private.retention_customers c
  set last_visit_date = (
    select (max(b.starts_at) at time zone 'Asia/Kolkata')::date
    from public.studioflow_bookings b
    where b.owner_id = p_owner and b.customer_id = p_customer and b.status = 'completed'
  )
  where c.owner_id = p_owner and c.customer_id = p_customer;
end
$$;

create function studioflow_private.track_retention_visit()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op <> 'DELETE' and new.status = 'completed' then
    perform studioflow_private.refresh_retention_visit(new.owner_id, new.customer_id);
  end if;
  if tg_op <> 'INSERT' and old.status = 'completed' then
    if tg_op = 'DELETE' then
      -- An account cascade may already have deleted the state row.
      if exists (select 1 from auth.users where id = old.customer_id)
         and exists (select 1 from auth.users where id = old.owner_id) then
        perform studioflow_private.refresh_retention_visit(old.owner_id, old.customer_id);
      end if;
    elsif new.status <> 'completed' or
      (old.owner_id, old.customer_id) is distinct from (new.owner_id, new.customer_id) then
      perform studioflow_private.refresh_retention_visit(old.owner_id, old.customer_id);
    end if;
  end if;
  return null;
end
$$;

create trigger studioflow_track_retention_visit
after insert or update of status, starts_at, owner_id, customer_id or delete on public.studioflow_bookings
for each row execute function studioflow_private.track_retention_visit();

create function public.studioflow_owner_retention_settings(p_settings jsonb default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  settings studioflow_private.retention_settings;
begin
  if owner is null or not exists (select 1 from public.studioflow_accounts where user_id = owner) then
    raise exception 'Salon owner access required.' using errcode = '42501';
  end if;
  insert into studioflow_private.retention_settings (owner_id) values (owner) on conflict do nothing;
  if p_settings is not null then
    update studioflow_private.retention_settings
    set revisit_enabled = (p_settings->>'revisit_enabled')::boolean,
        birthday_enabled = (p_settings->>'birthday_enabled')::boolean,
        revisit_message = btrim(p_settings->>'revisit_message'),
        birthday_message = btrim(p_settings->>'birthday_message'),
        birthday_offer = btrim(coalesce(p_settings->>'birthday_offer', ''))
    where owner_id = owner;
  end if;
  select * into settings from studioflow_private.retention_settings where owner_id = owner;
  return to_jsonb(settings) - 'owner_id';
end
$$;

create function studioflow_private.retention_candidates(p_owner uuid default null, p_customer uuid default null)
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

create function public.studioflow_retention_claim()
returns setof uuid language sql security definer set search_path = ''
as $$
  insert into studioflow_private.retention_deliveries (owner_id, customer_id, kind, cycle)
  select c.owner_id, c.customer_id, c.kind, c.cycle
  from studioflow_private.retention_candidates() c
  where not exists (
    select 1 from studioflow_private.retention_deliveries d
    where (d.owner_id, d.customer_id, d.kind, d.cycle) = (c.owner_id, c.customer_id, c.kind, c.cycle)
  )
  order by c.owner_id, c.customer_id, c.kind limit 40
  on conflict (owner_id, customer_id, kind, cycle) do nothing
  returning id
$$;

create function public.studioflow_retention_recipient(p_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select to_jsonb(c) from studioflow_private.retention_deliveries d
  cross join lateral studioflow_private.retention_candidates(d.owner_id, d.customer_id) c
  where d.id = p_id and d.status = 'sending' and (c.kind, c.cycle) = (d.kind, d.cycle)
$$;

create function public.studioflow_retention_finish(p_id uuid, p_status text, p_message_id text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare job studioflow_private.retention_deliveries;
begin
  if p_status not in ('accepted', 'failed', 'unknown', 'skipped') then raise exception 'Invalid retention status'; end if;
  update studioflow_private.retention_deliveries
    set status = p_status, provider_message_id = left(p_message_id, 200), finished_at = now()
    where id = p_id and status = 'sending'
    returning * into job;
  if not found or p_status <> 'accepted' then return; end if;
  insert into studioflow_private.retention_customers (owner_id, customer_id, last_reminder_sent_at, last_birthday_wish_year)
  values (job.owner_id, job.customer_id, case when job.kind = 'revisit' then now() end,
    case when job.kind = 'birthday' then extract(year from job.cycle)::int end)
  on conflict (owner_id, customer_id) do update set
    last_reminder_sent_at = coalesce(excluded.last_reminder_sent_at, retention_customers.last_reminder_sent_at),
    last_birthday_wish_year = coalesce(excluded.last_birthday_wish_year, retention_customers.last_birthday_wish_year);

  insert into studioflow_android_private.crm_activities
    (owner_id, customer_id, activity_type, channel, direction, summary, details, actor_id)
  values (job.owner_id, job.customer_id, 'whatsapp', 'whatsapp', 'outbound',
    case when job.kind = 'birthday' then 'Automatic birthday wish'
      else 'Automatic 45-day re-visit reminder' end,
    'Accepted by WhatsApp for sending.', job.owner_id);
end
$$;

do $$
declare token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into studioflow_private.retention_worker (secret_id, token_hash)
  values (vault.create_secret(token, 'studioflow_customer_retention_worker', 'Customer retention worker authentication'),
          sha256(convert_to(token, 'UTF8')));
end
$$;

create function public.studioflow_verify_retention_worker(p_token text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from studioflow_private.retention_worker
    where p_token ~ '^[a-f0-9]{64}$' and token_hash = sha256(convert_to(p_token, 'UTF8')))
$$;

create function studioflow_private.dispatch_retention_worker()
returns void language plpgsql security definer set search_path = ''
as $$
declare token text;
begin
  select v.decrypted_secret into token from vault.decrypted_secrets v
  join studioflow_private.retention_worker w on w.secret_id = v.id;
  if token is null then return; end if;
  perform net.http_post(
    url := 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-customer-retention',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-worker-token', token),
    body := '{}'::jsonb, timeout_milliseconds := 90000);
end
$$;

revoke all on function studioflow_private.retention_valid_dob(date), studioflow_private.require_crm_birth_date(),
  studioflow_private.refresh_retention_visit(uuid, uuid), studioflow_private.track_retention_visit(),
  studioflow_private.retention_candidates(uuid, uuid), studioflow_private.dispatch_retention_worker(),
  public.studioflow_save_booking_birth_date(date), public.studioflow_owner_retention_settings(jsonb),
  public.studioflow_retention_claim(), public.studioflow_retention_recipient(uuid),
  public.studioflow_retention_finish(uuid, text, text), public.studioflow_verify_retention_worker(text)
  from public, anon, authenticated;
-- The CRM trigger runs under the caller of the existing CRM definer RPC.
grant execute on function public.studioflow_save_booking_birth_date(date),
  public.studioflow_owner_retention_settings(jsonb) to authenticated;
grant execute on function public.studioflow_retention_claim(), public.studioflow_retention_recipient(uuid),
  public.studioflow_retention_finish(uuid, text, text), public.studioflow_verify_retention_worker(text) to service_role;

-- Daily IST processing window, drained in bounded batches. Unique cycle
-- claims make repeated dispatches safe, including uncertain provider outcomes.
select cron.schedule('studioflow-customer-retention', '*/10 4-11 * * *',
  'select studioflow_private.dispatch_retention_worker()');

notify pgrst, 'reload schema';
commit;
