-- Versioned Free Forever fallback for workspaces without an active paid or trial term.
-- ENTRY_PLANS specifies zero price but no booking cap; this migration therefore
-- enables core storefront/booking only and explicitly sets additional staff to zero.
-- plan_versions is append-only: existing versions are never updated or deleted.
begin;

insert into studioflow_commercial.plan_versions
  (plan_key, version, billing_period, currency, price_paise, entitlements)
values
  ('free', 1, 'legacy', 'INR', 0,
    jsonb_build_object(
      'limits', jsonb_build_object(
        'active_staff', jsonb_build_object('maximum', 0),
        'ai_credits', jsonb_build_object('configured', false),
        'whatsapp_credits', jsonb_build_object('configured', false)
      ),
      'features', '{"mini-website":true,"business-profile":true,"services":true,"service-pricing":true,"gallery":true,"location":true,"social":true,"sharing":true,"online-booking":true,"availability":true,"booking-management":true,"customer-database":false,"profiles":false,"booking-history":false,"notes":false,"crm":false,"segmentation":false,"repeat":false,"retention":false,"loyalty":false,"pos":false,"invoices":false,"service-billing":false,"payments":false,"daily-sales":false,"qr":false,"transactions":false,"expenses":false,"revenue":false,"staff-profiles":false,"staff-access":false,"scheduling":false,"staff-management":false,"permissions":false,"attendance":false,"performance":false,"notifications":false,"reminders":false,"follow-up":false,"whatsapp":false,"marketing":false,"whatsapp-api":false,"campaigns":false,"recall":false,"catalogue":false,"inventory":false,"stock":false,"alerts":false,"product-sales":false,"inventory-reports":false,"analytics":false,"booking-reports":false,"customer-reports":false,"revenue-analytics":false,"insights":false,"staff-reports":false,"stock-reports":false,"advanced-analytics":false,"multiple-staff":false,"performance-dashboard":false,"advanced-salon-management":false,"advanced-permissions":false,"branches":false,"priority-support":false,"premium-support":false}'::jsonb,
      'commission_bps', 0
    )
  )
on conflict (plan_key, version, billing_period) do nothing;

-- Fail closed if this version already exists with a different contract.
do $$
declare
  selected studioflow_commercial.plan_versions%rowtype;
  feature_count integer;
  included_count integer;
begin
  select * into selected
  from studioflow_commercial.plan_versions
  where plan_key = 'free' and version = 1 and billing_period = 'legacy';

  if not found or selected.currency <> 'INR' or selected.price_paise <> 0
     or selected.entitlements #>> '{limits,active_staff,maximum}' <> '0'
     or selected.entitlements->>'commission_bps' <> '0' then
    raise exception 'FREE_PLAN_VERSION_INVALID';
  end if;

  select count(*)::integer,
         count(*) filter (where value = 'true'::jsonb)::integer
  into feature_count, included_count
  from jsonb_each(selected.entitlements->'features');

  if feature_count <> 65 or included_count <> 11 then
    raise exception 'FREE_PLAN_ENTITLEMENT_MATRIX_INVALID';
  end if;
end;
$$;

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
  from studioflow_commercial.active_workspace_term(p_owner, now()) t
  join studioflow_commercial.plan_versions p on p.id = t.plan_version_id;

  if result is not null then
    return result;
  end if;

  -- No active subscription (including no subscription history) resolves to
  -- Free Forever. An active paid/trial term always takes precedence above.
  select entitlements into result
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
