-- Blank template staff rows remain editor drafts, not bookable staff records.
-- The clean-reset migration chain does not recreate the legacy RPC on every
-- installation. Apply this compatibility patch only when that RPC exists.
begin;
do $migration$
declare
  definition text;
  repaired text;
begin
  if to_regprocedure('public.nexora_save_owner_workspace(jsonb)') is null then
    raise notice 'Legacy nexora_save_owner_workspace(jsonb) is absent; compatibility patch not required.';
    return;
  end if;

  definition := pg_get_functiondef('public.nexora_save_owner_workspace(jsonb)'::regprocedure);
  repaired := replace(
    definition,
    'raise exception ''Staff name is required'' using errcode = ''22023'';',
    'continue; -- Unnamed staff remains in owner_editor_state as a draft.'
  );
  if repaired is distinct from definition then
    execute repaired;
  end if;
end $migration$;
notify pgrst,'reload schema';
commit;
