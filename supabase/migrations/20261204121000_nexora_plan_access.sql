begin;

-- Count the owner as one seat. Keep the integer maximum used by existing
-- invite admission and expose the unlimited distinction to billing.
create function studioflow_commercial.plan_access(p_plan text)
returns jsonb language sql immutable set search_path to '' as $$
  select jsonb_build_object('staff', jsonb_build_object(
    'maximum', case p_plan when 'lite' then 3 when 'grow' then 7 when 'standard' then 14 when 'premium' then 2147483647 else 0 end,
    'unlimited', p_plan = 'premium'
  ), 'features', (
    select jsonb_object_agg(feature, levels[case p_plan when 'lite' then 2 when 'grow' then 3 when 'standard' then 4 when 'premium' then 5 else 1 end])
    from (values
      ('marketplace-listing', array['included','included','included','included','included']),
      ('business-profile', array['included','included','included','included','included']),
      ('white-label-website', array[null,'included','included','included','included']),
      ('template-choices', array[null,'included','included','included','included']),
      ('appointment-booking', array['limited','included','included','included','included']),
      ('crm', array['basic','basic','included','advanced','advanced']),
      ('customer-reviews', array['included','included','included','included','included']),
      ('pos', array[null,'basic','included','included','included']),
      ('inventory', array[null,null,'included','included','included']),
      ('attendance', array[null,null,'included','included','included']),
      ('payroll', array[null,null,'basic','included','included']),
      ('memberships', array[null,null,'included','included','included']),
      ('coupons', array[null,'basic','included','included','included']),
      ('whatsapp-reminders', array[null,null,'basic','included','included']),
      ('whatsapp-api', array[null,null,null,'included','included']),
      ('ai-offer', array[null,null,'limited','included','included']),
      ('ai-poster', array[null,null,'limited','included','included']),
      ('ai-business-assistant', array[null,null,null,'included','advanced']),
      ('retention', array[null,null,'basic','included','advanced']),
      ('analytics', array[null,'basic','included','advanced','advanced']),
      ('custom-domain', array[null,null,'included','included','included']),
      ('multi-staff-services', array[null,null,null,'included','included']),
      ('branches', array[null,null,null,'add-on','included']),
      ('security', array['included','included','included','included','included']),
      ('advanced-security-reports', array[null,null,null,'included','included']),
      ('priority-support', array[null,null,null,'included','included'])
    ) as matrix(feature, levels)
  ));
$$;

create or replace function studioflow_commercial.effective_entitlements(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  selected studioflow_commercial.plan_versions;
  access jsonb;
begin
  select p.* into selected
  from studioflow_commercial.active_workspace_term(p_owner, now()) t
  join studioflow_commercial.plan_versions p on p.id = t.plan_version_id;

  if not found then
    select p.* into selected from studioflow_commercial.plan_versions p
    where plan_key = 'free' and billing_period = 'legacy' and price_paise = 0
    order by version desc limit 1;
  end if;

  if selected.id is null then
    raise exception 'BILLING_UNAVAILABLE';
  end if;

  access := studioflow_commercial.plan_access(selected.plan_key);
  return selected.entitlements || jsonb_build_object(
    'limits', coalesce(selected.entitlements->'limits', '{}'::jsonb)
      || jsonb_build_object('active_staff', access->'staff'),
    'feature_levels', access->'features'
  );
end;
$$;

create function studioflow_commercial.assert_plan_feature(p_owner uuid, p_feature text)
returns void language plpgsql stable security definer set search_path to '' as $$
begin
  if coalesce(studioflow_commercial.effective_entitlements(p_owner) #>> array['feature_levels', p_feature], '')
     not in ('included', 'basic', 'limited', 'advanced') then
    raise exception 'PLAN_FEATURE_UNAVAILABLE: %', p_feature using errcode = '42501';
  end if;
end;
$$;

create function studioflow_commercial.enforce_active_staff_limit()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  workspace_owner uuid := coalesce((to_jsonb(new)->>'owner_id')::uuid, (to_jsonb(new)->>'site_id')::uuid);
  previous_owner uuid;
  staff_limit integer;
  used_seats integer;
begin
  if not new.is_active or new.user_id = workspace_owner then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.is_active and old.user_id = new.user_id then
    previous_owner := coalesce((to_jsonb(old)->>'owner_id')::uuid, (to_jsonb(old)->>'site_id')::uuid);
    if previous_owner = workspace_owner then
      return new;
    end if;
  end if;

  perform 1 from public.studioflow_accounts a where a.user_id = workspace_owner for update;
  if not found then
    raise exception 'WORKSPACE_NOT_FOUND';
  end if;

  staff_limit := (studioflow_commercial.effective_entitlements(workspace_owner) #>> '{limits,active_staff,maximum}')::integer;
  select count(*)::integer into used_seats
  from (
    select m.user_id from public.studioflow_staff_members m
    where m.owner_id = workspace_owner and m.is_active
    union
    select m.user_id from public.studioflow_branch_staff_members m
    where m.site_id = workspace_owner and m.is_active
  ) members
  where members.user_id not in (workspace_owner, new.user_id);

  -- Allow the same staff login in additional branches even at the limit.
  if exists (select 1 from public.studioflow_staff_members m where m.owner_id = workspace_owner and m.user_id = new.user_id and m.is_active)
     or exists (select 1 from public.studioflow_branch_staff_members m where m.site_id = workspace_owner and m.user_id = new.user_id and m.is_active) then
    return new;
  end if;

  if staff_limit is null or used_seats >= staff_limit then
    raise exception 'STAFF_QUOTA_REACHED' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger enforce_nexora_active_staff_limit
before insert or update of is_active, owner_id, user_id on public.studioflow_staff_members
for each row execute function studioflow_commercial.enforce_active_staff_limit();

create trigger enforce_nexora_branch_staff_limit
before insert or update of is_active, site_id, user_id on public.studioflow_branch_staff_members
for each row execute function studioflow_commercial.enforce_active_staff_limit();

create function studioflow_commercial.enforce_inventory_access()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  perform studioflow_commercial.assert_plan_feature(new.site_id, 'inventory');
  return new;
end;
$$;

create trigger enforce_nexora_inventory_access
before insert or update on public.studioflow_branch_inventory
for each row execute function studioflow_commercial.enforce_inventory_access();

revoke all on function studioflow_commercial.plan_access(text),
  studioflow_commercial.assert_plan_feature(uuid,text),
  studioflow_commercial.enforce_active_staff_limit(),
  studioflow_commercial.enforce_inventory_access() from public, anon, authenticated;

commit;
