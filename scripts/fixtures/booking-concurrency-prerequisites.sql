-- Synthetic Supabase surface for scripts/verify-postgres-booking-concurrency.mjs.
-- The normalized fixture and the actual historical Iron Ink migration are
-- loaded separately; all records, auth identities and email addresses are fake.
create schema studioflow_private;
create schema studioflow_android_private;
create table auth.users(id uuid primary key,email text,banned_until timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
-- Disposable schema support for the pending Section 02 payment-order MFA migration.
-- Synthetic only: this fixture never connects to or alters the production database.
create table public.studioflow_payment_orders(
  id uuid primary key default gen_random_uuid(),
  -- The production payment-order ledger permits one registered order per booking.
  booking_id uuid not null unique,
  order_id text not null unique,
  amount_paise bigint not null,
  currency text not null default 'INR',
  status text not null default 'created',
  payment_id text,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.studioflow_payment_orders enable row level security;
grant select,insert,update,delete on public.studioflow_payment_orders to service_role;
grant select on public.studioflow_payment_orders to authenticated;
create function studioflow_private.mfa_session_allowed()
returns boolean language sql stable set search_path=''
as $function$ select coalesce(auth.jwt()->>'aal'='aal2',false) $function$;

-- Existing attendance and approved-leave tables used by the universal availability migration.
create table public.salon_staff_attendance_profiles(
  owner_id uuid not null,
  staff_key text not null,
  active boolean not null default true,
  primary key(owner_id,staff_key)
);
create table public.salon_staff_attendance_shifts(
  owner_id uuid not null,
  staff_key text not null,
  weekday smallint not null,
  is_weekly_off boolean not null default false,
  primary key(owner_id,staff_key,weekday)
);
create table public.salon_staff_attendance_records(
  owner_id uuid not null,
  staff_key text not null,
  attendance_date date not null,
  status text,
  active_break_started_at timestamptz,
  check_out timestamptz,
  primary key(owner_id,staff_key,attendance_date)
);
create table public.salon_staff_leave_requests(
  owner_id uuid not null,
  staff_key text not null,
  start_date date not null,
  end_date date not null,
  status text not null
);
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text,owner uuid,metadata jsonb);
create function storage.foldername(name text) returns text[] language sql immutable as $$select string_to_array(name,'/')$$;
create publication supabase_realtime;
create table public.studioflow_accounts(user_id uuid primary key,draft jsonb);
create table public.studioflow_websites(owner_id uuid primary key,slug text unique,content jsonb,published_at timestamptz);
create table public.studioflow_templates(id text primary key,title text,config jsonb,active boolean,updated_at timestamptz);
create table public.branches(id uuid primary key default gen_random_uuid(),site_id uuid,name text,city text default '',address text default '',phone text default '',is_active boolean,operating_hours jsonb,created_at timestamptz default now(),updated_at timestamptz default now(),unique(site_id,name),unique(site_id,id));
create table public.studioflow_staff_branch_schedules(site_id uuid,branch_id uuid,staff_id text,day_of_week text,starts_at time,ends_at time,is_active boolean,updated_at timestamptz default now(),unique(site_id,branch_id,staff_id,day_of_week));
create table public.salon_staff_attendance_profiles(owner_id uuid,staff_key text,active boolean default true);
create table public.salon_staff_attendance_shifts(owner_id uuid,staff_key text,weekday smallint,is_weekly_off boolean default false);
create table public.salon_staff_attendance_records(owner_id uuid,staff_key text,attendance_date date,status text,active_break_started_at timestamptz,check_out timestamptz);
create table public.salon_staff_leave_requests(owner_id uuid,staff_key text,start_date date,end_date date,status text);
create table public.organization_members(organization_id uuid,user_id uuid,role text,status text);
create table public.studioflow_services(owner_id uuid,service_id text,branch_ids uuid[]);
create table public.studioflow_bookings(id uuid primary key default gen_random_uuid(),owner_id uuid,customer_id uuid,stylist_id text,starts_at timestamptz,ends_at timestamptz,status text,payload jsonb,created_at timestamptz default now(),hold_expires_at timestamptz,branch_id uuid);
create table public.studioflow_android_requests(customer_id uuid,request_id uuid,fingerprint text,booking_id uuid,primary key(customer_id,request_id));
create table public.studioflow_demo_bookings(id uuid primary key default gen_random_uuid(),customer_id uuid,owner_id uuid,request_id uuid,status text default 'confirmed',payload jsonb,created_at timestamptz default now(),unique(customer_id,request_id));
alter table public.studioflow_bookings enable row level security;
grant select on public.studioflow_bookings to authenticated;
grant select,insert,update,delete on public.studioflow_bookings to service_role;
create policy booking_read on public.studioflow_bookings for select to authenticated using(owner_id=auth.uid() or customer_id=auth.uid());
-- Emulate the reviewed service_role RLS bypass without altering cluster roles.
create policy booking_service on public.studioflow_bookings for all to service_role using(true) with check(true);
create function studioflow_private.service_catalogue_available_at_branch(p_owner uuid,p_services jsonb,p_branch uuid) returns boolean language sql stable security definer set search_path='' as $$
 select not exists(select 1 from public.studioflow_services s where s.owner_id=p_owner and p_services ? s.service_id and cardinality(s.branch_ids)>0 and (p_branch is null or not p_branch=any(s.branch_ids)))
$$;
create function studioflow_private.booking_staff_profiles(p_slug text,p_ids jsonb) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(s),'[]'::jsonb) from public.studioflow_websites w cross join lateral jsonb_array_elements(w.content->'stylists') s where w.slug=p_slug and p_ids ? (s->>'id')
$$;
create function studioflow_private.mens_service(s jsonb) returns boolean language sql immutable as $$select coalesce(s->>'mensTemplateId'='mens_hair_studio',false)$$;
create function studioflow_private.availability(p_slug text,p_service_id text,p_date date,p_stylist_id text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare selected text:=nullif(current_setting('studioflow.branch_id',true),''); begin
 if selected is not null then return studioflow_private.branch_slots(p_slug,jsonb_build_array(p_service_id),p_date,p_stylist_id,selected::uuid); end if;
 return studioflow_private.availability_unbranched(p_slug,p_service_id,p_date,p_stylist_id); end $$;
create function studioflow_private.validate_studioflow_booking_branch() returns trigger language plpgsql security definer set search_path='' as $$begin return new; end$$;
create trigger studioflow_booking_branch_guard before insert or update of branch_id,stylist_id,starts_at,ends_at on public.studioflow_bookings for each row execute function studioflow_private.validate_studioflow_booking_branch();
grant usage on schema public,auth,studioflow_private,studioflow_android_private to anon,authenticated,service_role;
