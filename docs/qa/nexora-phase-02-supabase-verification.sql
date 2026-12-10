-- Read-only aggregate checks after 20261210120500_studioflow_slot_pass_ownership_history.sql.
select count(*) filter (where booking_reference is null or btrim(booking_reference) = '') as blank_references,
       count(booking_reference) - count(distinct booking_reference) as duplicate_references
from public.studioflow_bookings;

select count(*) filter (where owner_id_at_issue is null) as missing_owner_snapshots,
       count(*) filter (where invalidated_at is not null) as retained_invalidated_passes
from public.studioflow_booking_slot_passes;

select count(*) as duplicate_active_booking_passes
from (
  select booking_id
  from public.studioflow_booking_slot_passes
  where invalidated_at is null
  group by booking_id
  having count(*) > 1
) as duplicates;

select
  has_table_privilege('anon', 'public.studioflow_booking_slot_passes', 'SELECT, INSERT, UPDATE, DELETE') as anon_history_access,
  has_table_privilege('authenticated', 'public.studioflow_booking_slot_passes', 'SELECT, INSERT, UPDATE, DELETE') as browser_history_access,
  has_function_privilege('authenticated', 'studioflow_private.capture_booking_pass_ownership()', 'EXECUTE') as browser_capture_execute,
  has_function_privilege('authenticated', 'public.studioflow_customer_booking_pass(uuid)', 'EXECUTE') as customer_read_execute;
