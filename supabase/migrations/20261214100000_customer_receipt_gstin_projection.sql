-- Expose only the configured salon GSTIN to the public salon catalogue so
-- customer appointment receipts can display the issuer registration number.
-- Billing address, legal name, state, PIN, and other private billing fields
-- remain service-role only and are not returned to public catalogue readers.
begin;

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
