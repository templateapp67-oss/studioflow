-- Category 3 follow-up (Stock / Slot Mismatch): optional SKU uniqueness.
--
-- The branch inventory editor labels SKU "optional" and inserts sku:'' when the
-- field is left blank (src/components/BranchManagementPanel.tsx saveItem). The
-- table-level UNIQUE(site_id,branch_id,sku) treated that empty default as a real
-- value, so a branch could only ever hold ONE SKU-less product. Adding a second
-- distinct SKU-less product - or two staff members adding different SKU-less
-- products at the same time - failed with a raw 23505 duplicate-key error even
-- though the products are unrelated.
--
-- Fix: enforce SKU uniqueness only where a SKU was actually supplied. Real SKUs
-- keep their anti-duplicate guarantee (concurrent same-SKU inserts still
-- serialize to exactly one row), while blank SKUs no longer collide.
--
-- Forward-only and idempotent. The applied source of the original constraint is
-- 20261114115141_studioflow_branch_android_slots.sql:81.
begin;

alter table public.studioflow_branch_inventory
  drop constraint if exists studioflow_branch_inventory_site_id_branch_id_sku_key;

create unique index if not exists studioflow_branch_inventory_sku_unique
  on public.studioflow_branch_inventory (site_id, branch_id, sku)
  where sku <> '';

commit;
