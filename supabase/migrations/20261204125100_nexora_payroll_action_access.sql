begin;

-- This is the write boundary of staff_payroll_generate. Existing payroll
-- reviews, history and closing a prior payout do not create a new run.
create function studioflow_commercial.guard_payroll_run()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or public.staff_payroll_is_owner_salon(new.salon_id) is not true then
    raise exception 'PAYROLL_WORKSPACE_ACCESS_DENIED' using errcode = '42501';
  end if;
  perform studioflow_commercial.assert_plan_feature(actor, 'payroll');
  return new;
end;
$$;

create trigger enforce_nexora_payroll_run
before insert on public.staff_payout_runs
for each row execute function studioflow_commercial.guard_payroll_run();

revoke all on function studioflow_commercial.guard_payroll_run() from public, anon, authenticated;

commit;
