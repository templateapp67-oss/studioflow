-- Align the recovered owner workspace RPC ACL with production when present.
-- Some clean-reset installations no longer include this legacy RPC; do not let
-- an optional compatibility ACL block the complete migration chain.
begin;
do $migration$
begin
  if to_regprocedure('public.nexora_save_owner_workspace(jsonb)') is null then
    raise notice 'Legacy nexora_save_owner_workspace(jsonb) is absent; no legacy RPC grants to align.';
    return;
  end if;

  execute 'revoke all on function public.nexora_save_owner_workspace(jsonb) from public, anon';
  execute 'grant execute on function public.nexora_save_owner_workspace(jsonb) to authenticated, service_role';
end $migration$;
commit;
