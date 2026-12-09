-- Read-only Phase 02 checks for Supabase SQL Editor.
-- Run after migration 20261209000100_studioflow_booking_reference_reconciliation.sql.

-- A. No blank or duplicate references should remain.
select
  count(*) filter (where booking_reference is null or btrim(booking_reference) = '') as missing_references,
  (select coalesce(sum(duplicate_count - 1), 0)
   from (select count(*) as duplicate_count from public.studioflow_bookings
         where booking_reference is not null and btrim(booking_reference) <> ''
         group by booking_reference having count(*) > 1) duplicates) as duplicate_reference_rows
from public.studioflow_bookings;

-- B. Confirmed bookings should have exactly one active pass; all other statuses
-- should have no active pass. Expected result: zero rows.
select b.id, b.status, b.slot_pass_code,
       count(p.id) filter (where p.invalidated_at is null) as active_passes
from public.studioflow_bookings b
left join public.studioflow_slot_passes p on p.booking_id = b.id
group by b.id, b.status, b.slot_pass_code
having (
      b.status = 'confirmed'
      and coalesce(b.payload->>'demo','false') <> 'true'
      and count(p.id) filter (where p.invalidated_at is null) <> 1
    )
    or (
      (b.status <> 'confirmed' or coalesce(b.payload->>'demo','false') = 'true')
      and count(p.id) filter (where p.invalidated_at is null) <> 0
    )
    or (
      b.status = 'confirmed'
      and coalesce(b.payload->>'demo','false') <> 'true'
      and b.slot_pass_code is distinct from
        max(p.pass_code) filter (where p.invalidated_at is null)
    );

-- C. No duplicate active pass code or duplicate active pass per booking.
select 'duplicate active code' as issue, pass_code as key, count(*) as rows
from public.studioflow_slot_passes where invalidated_at is null
group by pass_code having count(*) > 1
union all
select 'multiple active passes for booking', booking_id::text, count(*)
from public.studioflow_slot_passes where invalidated_at is null
group by booking_id having count(*) > 1;

-- D. No pass should be current for a cancelled or superseded slot revision.
select p.booking_id, p.pass_code, p.slot_revision, b.status, b.slot_revision as current_revision
from public.studioflow_slot_passes p
join public.studioflow_bookings b on b.id = p.booking_id
where p.invalidated_at is null
  and (b.status <> 'confirmed' or p.slot_revision <> greatest(b.slot_revision, 1));

-- E. Confirm the issuer is service-role-only and customer lookup is authenticated-only.
select
  has_function_privilege('anon', 'public.studioflow_issue_booking_slot_pass(uuid)', 'EXECUTE') as anon_can_issue,
  has_function_privilege('authenticated', 'public.studioflow_issue_booking_slot_pass(uuid)', 'EXECUTE') as authenticated_can_issue,
  has_function_privilege('service_role', 'public.studioflow_issue_booking_slot_pass(uuid)', 'EXECUTE') as service_role_can_issue,
  has_function_privilege('authenticated', 'public.studioflow_customer_booking_pass(uuid)', 'EXECUTE') as customer_can_read_pass,
  c.relrowsecurity as slot_pass_rls_enabled
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'studioflow_slot_passes';

-- F. Inspect the exact RLS policies (customer/owner must be the only readers).
select policyname, roles, cmd, qual
from pg_policies
where schemaname = 'public' and tablename = 'studioflow_slot_passes'
order by policyname;
