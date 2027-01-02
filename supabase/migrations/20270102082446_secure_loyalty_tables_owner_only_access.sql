
begin;

-- Remove the broad public-read policies that bypass tenant ownership checks.
drop policy if exists loyalty_config_public_read on public.loyalty_config;
drop policy if exists loyalty_rewards_public_read on public.loyalty_rewards;

-- Keep one authenticated owner-scoped ALL policy per table.
-- Remove redundant PUBLIC policies; the authenticated owner policies remain authoritative.
drop policy if exists loyalty_config_delete_owner on public.loyalty_config;
drop policy if exists loyalty_config_insert_owner on public.loyalty_config;
drop policy if exists loyalty_config_select_owner on public.loyalty_config;
drop policy if exists loyalty_config_update_owner on public.loyalty_config;

drop policy if exists rewards_delete_owner on public.loyalty_rewards;
drop policy if exists rewards_insert_owner on public.loyalty_rewards;
drop policy if exists rewards_select_owner on public.loyalty_rewards;
drop policy if exists rewards_update_owner on public.loyalty_rewards;

-- RLS stays enabled. Remove anonymous table-level read grants.
revoke select on table public.loyalty_config from anon;
revoke select on table public.loyalty_rewards from anon;

-- Preserve authenticated access; RLS restricts it to rows owned by auth.uid().
grant select, insert, update, delete on table public.loyalty_config to authenticated;
grant select, insert, update, delete on table public.loyalty_rewards to authenticated;

commit;
