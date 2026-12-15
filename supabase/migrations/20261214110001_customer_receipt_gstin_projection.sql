-- Expose only the configured issuer GSTIN for salons already present in the public customer catalogue.
-- The existing customer-catalogue RPC is intentionally left unchanged.
begin;

create or replace function public.studioflow_customer_catalog_gstins(p_slugs text[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(jsonb_object_agg(w.slug, upper(btrim(bp.gstin))), '{}'::jsonb)
    from public.studioflow_websites w
    join studioflow_commercial.billing_profiles bp on bp.owner_id=w.owner_id
   where w.slug = any(coalesce(p_slugs, array[]::text[]))
     and nullif(btrim(bp.gstin),'') is not null
     and upper(btrim(bp.gstin)) ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$';
$function$;

revoke all on function public.studioflow_customer_catalog_gstins(text[]) from public, anon, authenticated;
grant execute on function public.studioflow_customer_catalog_gstins(text[]) to anon, authenticated, service_role;

commit;
