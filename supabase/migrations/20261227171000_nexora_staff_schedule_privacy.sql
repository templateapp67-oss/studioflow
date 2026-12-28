-- Private recurring staff schedules and service mappings.
-- Published customer availability continues through the scoped SECURITY DEFINER
-- availability RPCs; raw cross-salon schedule rows are never a public API.
begin;

do $migration$
declare
  target_table text;
  target_policy record;
  v_column_name text;
begin
  foreach target_table in array array['staff_schedules', 'staff_services'] loop
    -- These tables contain tenant-specific data. Fail closed even if a target
    -- environment drifted and had RLS disabled before this migration.
    execute format('alter table public.%I enable row level security', target_table);

    -- Remove every anonymous/PUBLIC SELECT policy whose predicate is the
    -- unconditional TRUE rule, including historical policy-name variants.
    for target_policy in
      select policyname
      from pg_catalog.pg_policies
      where schemaname = 'public'
        and tablename = target_table
        and cmd = 'SELECT'
        and ('anon' = any(roles) or 'public' = any(roles))
        and coalesce(qual, '') ~* '^\s*\(*true\)*\s*$'
    loop
      execute format('drop policy %I on public.%I', target_policy.policyname, target_table);
    end loop;

    -- Revoke broad anonymous/PUBLIC grants, including any column-level grant.
    execute format('revoke all privileges on table public.%I from public, anon', target_table);
    for v_column_name in
      select cp.column_name
      from information_schema.column_privileges cp
      where table_schema = 'public'
        and table_name = target_table
        and grantee in ('PUBLIC', 'anon')
    loop
      execute format(
        'revoke all privileges (%I) on table public.%I from public, anon',
        v_column_name, target_table
      );
    end loop;

    -- Owners retain direct reads governed by the existing tenant-scoped RLS
    -- policies. Service-role grants are deliberately untouched.
    execute format('grant select on table public.%I to authenticated', target_table);
  end loop;
end
$migration$;

notify pgrst, 'reload schema';
commit;
