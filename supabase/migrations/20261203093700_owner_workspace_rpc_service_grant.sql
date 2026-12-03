-- Align the recovered owner workspace RPC ACL with production.
-- The RPC still validates auth.uid() and rejects service-role calls without a user.
begin;
revoke all on function public.nexora_save_owner_workspace(jsonb) from public, anon;
grant execute on function public.nexora_save_owner_workspace(jsonb) to authenticated, service_role;
commit;
