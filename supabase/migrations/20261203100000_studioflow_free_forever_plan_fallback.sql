-- Versioned Free Forever fallback for workspaces without an active paid or trial term.
-- The frontend ENTRY_PLANS contract specifies only id/name/zero price; it does not
-- define a booking cap. This seed therefore enables the core storefront/booking
-- surface and explicitly sets additional staff to zero without inventing a
-- booking quota or granting paid CRM, inventory, automation, reporting or POS tiers.
begin;

insert into studioflow_commercial.plan_versions
  (plan_key, version, billing_period, currency, price_paise, entitlements)
values
  (
    'free',
    1,
    'legacy',
    'INR',
    0,
    jsonb_build_object(
      'limits', jsonb_build_object(
        'active_staff', jsonb_build_object('maximum', 0),
        'ai_credits', jsonb_build_object('configured', false),
        'whatsapp_credits', jsonb_build_object('configured', false)
      ),
      'features', jsonb_build_object(
        'mini-website', true,
        'business-profile', true,
        'services', true,
        'service-pricing', true,
        'gallery', true,
        'location', true,
        'social', true,
        'sharing', true,
        'online-booking', true,
        'availability', true,
        'booking-management', true,
        'customer-database', false,
        'profiles', false,
        'booking-history', false,
        'notes', false,
        'crm', false,
        'segmentation', false,
        'repeat', false,
        'retention', false,
        'loyalty', false,
        'pos', false,
        'invoices', false,
        'service-billing', false,
        'payments', false,
        'daily-sales', false,
        'qr', false,
        'transactions', false,
        'expenses', false,
        'revenue', false,
        'staff-profiles', false,
        'staff-access', false,
        'scheduling', false,
        'staff-management', false,
        'permissions', false,
        'attendance', false,
        'performance', false,
        'notifications', false,
        'reminders', false,
        'follow-up', false,
        'whatsapp', false,
        'marketing', false,
        'whatsapp-api', false,
        'campaigns', false,
        'recall', false,
        'catalogue', false,
        'inventory', false,
        'stock', false,
        'alerts', false,
        'product-sales', false,
        'inventory-reports', false,
        'analytics', false,
        'booking-reports', false,
        'customer-reports', false,
        'revenue-analytics', false,
        'insights', false,
        'staff-reports', false,
        'stock-reports', false,
        'advanced-analytics', false,
        'multiple-staff', false,
        'performance-dashboard', false,
        'advanced-salon-management', false,
        'advanced-permissions', false,
        'branches', false,
        'priority-support', false,
        'premium-support', false
      ),
      'commission_bps', 0
    )
  )
on conflict (plan_key, version, billing_period)
do update set
  currency = excluded.currency,
  price_paise = excluded.price_paise,
  entitlements = excluded.entitlements;

create or replace function studioflow_commercial.effective_entitlements(p_owner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  result jsonb;
begin
  select p.entitlements
  into result
  from studioflow_commercial.active_workspace_term(
    p_owner,
    now()
  ) t
  join studioflow_commercial.plan_versions p
    on p.id = t.plan_version_id;

  if result is not null then
    return result;
  end if;

  -- No active subscription (including a workspace with no subscription history)
  -- resolves to the explicit Free Forever version. Paid/trial terms continue to
  -- take precedence above; the Free row is never eligible for paid checkout.
  select entitlements
  into result
  from studioflow_commercial.plan_versions
  where plan_key = 'free'
    and billing_period = 'legacy'
    and price_paise = 0
  order by version desc
  limit 1;

  if result is null then
    raise exception 'BILLING_UNAVAILABLE';
  end if;

  return result;
end;
$function$;

commit;
