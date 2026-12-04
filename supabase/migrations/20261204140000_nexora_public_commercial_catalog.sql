begin;

-- Public read model over the same versioned catalogue used at checkout.
-- Publish only prices, commission, staff capacity and public feature levels.
create function public.studioflow_public_commercial_catalog()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'plan', p.plan_key,
    'period', p.billing_period,
    'pricePaise', p.price_paise,
    'commissionBps', (p.entitlements->>'commission_bps')::integer,
    'staffSeats', case when (access->'staff'->>'unlimited')::boolean then null
                       else (access->'staff'->>'maximum')::integer + 1 end,
    'features', access->'features'
  ) order by p.plan_key, p.billing_period), '[]'::jsonb)
  from (
    select distinct on (plan_key, billing_period)
      plan_key, billing_period, price_paise, entitlements
    from studioflow_commercial.plan_versions
    where (
      (plan_key in ('lite', 'grow', 'standard', 'premium')
        and billing_period in ('days_30', 'annual') and price_paise > 0
        and entitlements->>'commission_bps' = '0')
      or (plan_key = 'free' and billing_period = 'legacy' and price_paise = 0
        and entitlements->>'commission_bps' = '0')
      or (plan_key = 'marketplace_partner' and billing_period = 'partner'
        and price_paise = 0 and entitlements->>'commission_bps' = '1000')
    )
    order by plan_key, billing_period, version desc
  ) p
  cross join lateral (select studioflow_commercial.plan_access(p.plan_key) as access) a;
$$;

revoke all on function public.studioflow_public_commercial_catalog() from public, anon, authenticated;
grant execute on function public.studioflow_public_commercial_catalog() to anon, authenticated;

commit;
