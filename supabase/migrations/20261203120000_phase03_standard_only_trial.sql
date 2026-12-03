begin;

-- Phase 03 commercial decision: the one-time 14-day trial is Standard only.
-- Keep any historical Grow trial plan_versions row intact; this RPC must never
-- create a new Grow trial term after this migration is applied.
create or replace function studioflow_private.activate_trial(
  p_plan text default 'standard'::text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  actor uuid := auth.uid();
  selected_plan uuid;
  selected_policy uuid;
  new_term uuid;
  started timestamptz;
begin
  if actor is null then
    raise exception 'SIGN_IN_REQUIRED' using errcode = '42501';
  end if;

  if not public.studioflow_is_salon_owner(actor) then
    raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501';
  end if;

  -- Reject NULL, Grow and every other plan; the default is Standard.
  if p_plan is distinct from 'standard' then
    raise exception 'INVALID_TRIAL_PLAN';
  end if;

  -- Lock the workspace to prevent simultaneous activation.
  perform 1
  from public.studioflow_accounts
  where user_id = actor
  for update;

  if not found then
    raise exception 'WORKSPACE_NOT_FOUND';
  end if;

  if not studioflow_commercial.trial_eligible(actor) then
    raise exception 'TRIAL_NOT_ELIGIBLE';
  end if;

  -- Resolve only the immutable, zero-price Standard trial version.
  select id
  into selected_plan
  from studioflow_commercial.plan_versions
  where plan_key = 'standard'
    and billing_period = 'trial'
    and price_paise = 0
  order by version desc
  limit 1;

  select id
  into selected_policy
  from studioflow_commercial.policy_versions
  where policy_key = 'nexora_subscription'
  order by version desc
  limit 1;

  if selected_plan is null or selected_policy is null then
    raise exception 'BILLING_UNAVAILABLE';
  end if;

  started := clock_timestamp();

  insert into studioflow_commercial.workspace_terms
    (owner_id, plan_version_id, policy_version_id, starts_at, ends_at, request_key)
  values
    (actor, selected_plan, selected_policy, started, started + interval '14 days', 'one-time-trial')
  returning id into new_term;

  insert into studioflow_commercial.audit_events
    (owner_id, actor_id, event_type, subject_id, request_key)
  values
    (actor, actor, 'trial.activated', new_term, 'trial-activated');

  return jsonb_build_object(
    'success', true,
    'term_id', new_term,
    'plan', 'standard',
    'starts_at', started,
    'ends_at', started + interval '14 days',
    'trial_days', 14,
    'auto_charge', false,
    'commission_bps', 0
  );
end;
$function$;

commit;
