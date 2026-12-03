-- Manual empty-schema rollback. Once records exist, preserve history and use
-- a reviewed forward migration. A dependency outside this schema aborts DROP.
begin;

lock table studioflow_commercial.plan_versions, studioflow_commercial.policy_versions,
  studioflow_commercial.workspace_terms, studioflow_commercial.booking_snapshots,
  studioflow_commercial.subscription_payment_events, studioflow_commercial.earnings_entries,
  studioflow_commercial.consent_events, studioflow_commercial.audit_events in access exclusive mode;

do $$
begin
  if exists (select 1 from studioflow_commercial.plan_versions)
    or exists (select 1 from studioflow_commercial.policy_versions)
    or exists (select 1 from studioflow_commercial.workspace_terms)
    or exists (select 1 from studioflow_commercial.booking_snapshots)
    or exists (select 1 from studioflow_commercial.subscription_payment_events)
    or exists (select 1 from studioflow_commercial.earnings_entries)
    or exists (select 1 from studioflow_commercial.consent_events)
    or exists (select 1 from studioflow_commercial.audit_events) then
    raise exception 'Commercial history exists. Preserve it and use a forward migration.';
  end if;
end;
$$;

drop function studioflow_commercial.active_workspace_term(uuid, timestamptz);
drop table studioflow_commercial.earnings_entries, studioflow_commercial.subscription_payment_events,
  studioflow_commercial.booking_snapshots, studioflow_commercial.workspace_terms,
  studioflow_commercial.consent_events, studioflow_commercial.audit_events,
  studioflow_commercial.policy_versions, studioflow_commercial.plan_versions;
drop function studioflow_commercial.check_booking_snapshot(), studioflow_commercial.check_subscription_refund(),
  studioflow_commercial.check_earnings_entry(), studioflow_commercial.reject_history_changes();
drop schema studioflow_commercial;

commit;
