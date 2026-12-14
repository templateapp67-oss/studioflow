-- Expose only the configured salon GSTIN to the public salon catalogue so
-- customer appointment receipts can display the issuer registration number.
-- Billing address, legal name, state, PIN, and other private billing fields
-- remain service-role only and are not returned to public catalogue readers.
begin;

-- The owner invoice settings RPC and receipt projection share this single
-- issuer identity record. Keep it private to the service-role workflow.
create table if not exists studioflow_commercial.billing_profiles (
  owner_id uuid primary key references public.studioflow_accounts(user_id) on delete cascade,
  legal_name text not null,
  gstin text,
  billing_address text not null,
  state_code text not null,
  postal_code text not null,
  updated_at timestamptz not null default now(),
  check (char_length(btrim(legal_name)) between 2 and 180),
  check (char_length(btrim(billing_address)) between 5 and 1000),
  check (state_code ~ '^[0-9]{2}
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'templates', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',t.id,
        'title',t.config->>'title',
        'shortName',t.config->>'shortName',
        'tagline',t.config->>'tagline',
        'coverImageUrl',t.config->>'coverImageUrl',
        'themePreset',t.config->>'themePreset',
        'subCategories',coalesce(t.config->'subCategories','[]'::jsonb),
        'services',coalesce(t.config->'services','[]'::jsonb),
        'stylists',(
          select coalesce(jsonb_agg(jsonb_build_object(
            'id',s->>'id',
            'name',s->>'name',
            'role',s->>'role',
            'avatarUrl',s->>'avatarUrl',
            'specialties',coalesce(s->'specialties','[]'::jsonb)
          )),'[]'::jsonb)
          from jsonb_array_elements(coalesce(t.config->'stylists','[]'::jsonb)) s
        ),
        'demoOffer',t.config->'customerDemoOffer'
      ) order by t.id),'[]'::jsonb)
      from public.studioflow_templates t
      where t.active
    ),
    'salons', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'slug',w.slug,
        'owner_id',w.owner_id,
        'content',jsonb_set(
          coalesce(w.content,'{}'::jsonb),
          '{profile}',
          coalesce(w.content->'profile','{}'::jsonb) ||
            case
              when nullif(btrim(bp.gstin),'') is not null
               and upper(btrim(bp.gstin)) ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
              then jsonb_build_object('gstin',upper(btrim(bp.gstin)))
              else '{}'::jsonb
            end,
          true
        )
      ) order by w.published_at desc),'[]'::jsonb)
      from public.studioflow_websites w
      left join studioflow_commercial.billing_profiles bp
        on bp.owner_id=w.owner_id
      where w.slug not like 'studioflow-qa-%'
    )
  );
$function$;

revoke all on function public.studioflow_customer_catalog() from public, anon, authenticated;
grant execute on function public.studioflow_customer_catalog() to anon, authenticated, service_role;

commit;
),
  check (postal_code ~ '^[1-9][0-9]{5}
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'templates', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',t.id,
        'title',t.config->>'title',
        'shortName',t.config->>'shortName',
        'tagline',t.config->>'tagline',
        'coverImageUrl',t.config->>'coverImageUrl',
        'themePreset',t.config->>'themePreset',
        'subCategories',coalesce(t.config->'subCategories','[]'::jsonb),
        'services',coalesce(t.config->'services','[]'::jsonb),
        'stylists',(
          select coalesce(jsonb_agg(jsonb_build_object(
            'id',s->>'id',
            'name',s->>'name',
            'role',s->>'role',
            'avatarUrl',s->>'avatarUrl',
            'specialties',coalesce(s->'specialties','[]'::jsonb)
          )),'[]'::jsonb)
          from jsonb_array_elements(coalesce(t.config->'stylists','[]'::jsonb)) s
        ),
        'demoOffer',t.config->'customerDemoOffer'
      ) order by t.id),'[]'::jsonb)
      from public.studioflow_templates t
      where t.active
    ),
    'salons', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'slug',w.slug,
        'owner_id',w.owner_id,
        'content',jsonb_set(
          coalesce(w.content,'{}'::jsonb),
          '{profile}',
          coalesce(w.content->'profile','{}'::jsonb) ||
            case
              when nullif(btrim(bp.gstin),'') is not null
               and upper(btrim(bp.gstin)) ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
              then jsonb_build_object('gstin',upper(btrim(bp.gstin)))
              else '{}'::jsonb
            end,
          true
        )
      ) order by w.published_at desc),'[]'::jsonb)
      from public.studioflow_websites w
      left join studioflow_commercial.billing_profiles bp
        on bp.owner_id=w.owner_id
      where w.slug not like 'studioflow-qa-%'
    )
  );
$function$;

revoke all on function public.studioflow_customer_catalog() from public, anon, authenticated;
grant execute on function public.studioflow_customer_catalog() to anon, authenticated, service_role;

commit;
),
  check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'templates', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',t.id,
        'title',t.config->>'title',
        'shortName',t.config->>'shortName',
        'tagline',t.config->>'tagline',
        'coverImageUrl',t.config->>'coverImageUrl',
        'themePreset',t.config->>'themePreset',
        'subCategories',coalesce(t.config->'subCategories','[]'::jsonb),
        'services',coalesce(t.config->'services','[]'::jsonb),
        'stylists',(
          select coalesce(jsonb_agg(jsonb_build_object(
            'id',s->>'id',
            'name',s->>'name',
            'role',s->>'role',
            'avatarUrl',s->>'avatarUrl',
            'specialties',coalesce(s->'specialties','[]'::jsonb)
          )),'[]'::jsonb)
          from jsonb_array_elements(coalesce(t.config->'stylists','[]'::jsonb)) s
        ),
        'demoOffer',t.config->'customerDemoOffer'
      ) order by t.id),'[]'::jsonb)
      from public.studioflow_templates t
      where t.active
    ),
    'salons', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'slug',w.slug,
        'owner_id',w.owner_id,
        'content',jsonb_set(
          coalesce(w.content,'{}'::jsonb),
          '{profile}',
          coalesce(w.content->'profile','{}'::jsonb) ||
            case
              when nullif(btrim(bp.gstin),'') is not null
               and upper(btrim(bp.gstin)) ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
              then jsonb_build_object('gstin',upper(btrim(bp.gstin)))
              else '{}'::jsonb
            end,
          true
        )
      ) order by w.published_at desc),'[]'::jsonb)
      from public.studioflow_websites w
      left join studioflow_commercial.billing_profiles bp
        on bp.owner_id=w.owner_id
      where w.slug not like 'studioflow-qa-%'
    )
  );
$function$;

revoke all on function public.studioflow_customer_catalog() from public, anon, authenticated;
grant execute on function public.studioflow_customer_catalog() to anon, authenticated, service_role;

commit;
),
  check (gstin is null or left(gstin, 2) = state_code)
);

alter table studioflow_commercial.billing_profiles enable row level security;
revoke all on studioflow_commercial.billing_profiles from public, anon, authenticated, service_role;
grant all on studioflow_commercial.billing_profiles to service_role;

do $policy$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname='studioflow_commercial'
      and tablename='billing_profiles'
      and policyname='billing_profiles_service_access'
  ) then
    execute 'create policy billing_profiles_service_access on studioflow_commercial.billing_profiles for all to service_role using (true) with check (true)';
  end if;
end;
$policy$;

create or replace function public.studioflow_customer_catalog()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'templates', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',t.id,
        'title',t.config->>'title',
        'shortName',t.config->>'shortName',
        'tagline',t.config->>'tagline',
        'coverImageUrl',t.config->>'coverImageUrl',
        'themePreset',t.config->>'themePreset',
        'subCategories',coalesce(t.config->'subCategories','[]'::jsonb),
        'services',coalesce(t.config->'services','[]'::jsonb),
        'stylists',(
          select coalesce(jsonb_agg(jsonb_build_object(
            'id',s->>'id',
            'name',s->>'name',
            'role',s->>'role',
            'avatarUrl',s->>'avatarUrl',
            'specialties',coalesce(s->'specialties','[]'::jsonb)
          )),'[]'::jsonb)
          from jsonb_array_elements(coalesce(t.config->'stylists','[]'::jsonb)) s
        ),
        'demoOffer',t.config->'customerDemoOffer'
      ) order by t.id),'[]'::jsonb)
      from public.studioflow_templates t
      where t.active
    ),
    'salons', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'slug',w.slug,
        'owner_id',w.owner_id,
        'content',jsonb_set(
          coalesce(w.content,'{}'::jsonb),
          '{profile}',
          coalesce(w.content->'profile','{}'::jsonb) ||
            case
              when nullif(btrim(bp.gstin),'') is not null
               and upper(btrim(bp.gstin)) ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
              then jsonb_build_object('gstin',upper(btrim(bp.gstin)))
              else '{}'::jsonb
            end,
          true
        )
      ) order by w.published_at desc),'[]'::jsonb)
      from public.studioflow_websites w
      left join studioflow_commercial.billing_profiles bp
        on bp.owner_id=w.owner_id
      where w.slug not like 'studioflow-qa-%'
    )
  );
$function$;

revoke all on function public.studioflow_customer_catalog() from public, anon, authenticated;
grant execute on function public.studioflow_customer_catalog() to anon, authenticated, service_role;

commit;
