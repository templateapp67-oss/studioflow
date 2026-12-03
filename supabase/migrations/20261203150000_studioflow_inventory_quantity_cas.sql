-- Category 3 (Stock / Slot Mismatch): branch inventory lost-update race.
--
-- public.studioflow_branch_inventory.quantity is numeric(12,2) with a
-- CHECK(quantity>=0), but that only stops negative stock - it does not stop a
-- lost update. The browser editor (src/components/BranchManagementPanel.tsx
-- updateQuantity) used to write an ABSOLUTE quantity read from a stale onBlur
-- defaultValue. Two concurrent owner/staff editors (or two tabs) both load
-- quantity=10; one sets 8 after selling 2, the other sets 7 after selling 3;
-- the last write wins and one decrement is silently lost.
--
-- Fix: a compare-and-swap RPC. The caller supplies the quantity it loaded
-- (p_expected); the row is locked FOR UPDATE so concurrent adjustments
-- serialize, and the update only applies while the stored quantity still
-- matches. A stale expected quantity raises 40001 (serialization_failure) so
-- the editor reloads and retries instead of overwriting another device's stock.
--
-- SECURITY INVOKER keeps the existing owner / inventory-capable-staff RLS
-- policies as the only permission surface (no DEFINER escalation, no duplicated
-- permission logic). Forward-only and idempotent: safe to replay.
begin;

create or replace function public.studioflow_set_branch_inventory_quantity(
  p_item uuid,
  p_expected numeric,
  p_quantity numeric
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_current numeric;
  v_next numeric;
begin
  if p_item is null then
    raise exception 'Choose an inventory item to update' using errcode = '22023';
  end if;
  if p_expected is null or p_expected < 0 then
    raise exception 'Expected stock must be a non-negative number' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'Stock quantity must be a non-negative number' using errcode = '22023';
  end if;
  v_next := round(p_quantity, 2);
  if v_next > 9999999999.99 then
    raise exception 'Stock quantity exceeds the supported maximum' using errcode = '22023';
  end if;

  -- Lock the row so simultaneous stock edits serialize. Invoker security means
  -- RLS restricts this SELECT to the owner or inventory-capable branch staff;
  -- an unauthorized or missing item is indistinguishable from "not found".
  select quantity into v_current
    from public.studioflow_branch_inventory
   where id = p_item
   for update;
  if not found then
    raise exception 'Inventory item not found or access denied' using errcode = '42501';
  end if;

  -- Compare-and-swap: reject a stale baseline rather than silently overwriting
  -- a concurrent stock change. 40001 marks the conflict retryable.
  if v_current <> p_expected then
    raise exception 'Stock changed on another device. The latest quantity was reloaded - review it and try again.'
      using errcode = '40001';
  end if;

  update public.studioflow_branch_inventory
     set quantity = v_next, updated_at = now()
   where id = p_item
   returning quantity into v_current;

  return jsonb_build_object('id', p_item, 'quantity', v_current);
end;
$$;

revoke all on function public.studioflow_set_branch_inventory_quantity(uuid, numeric, numeric) from public, anon;
grant execute on function public.studioflow_set_branch_inventory_quantity(uuid, numeric, numeric) to authenticated;

commit;
