-- Both cohorts need an explicit activation boundary. No existing user or
-- rollout state is changed by this migration.
alter table nexora_registration_private.rollout
  add constraint nexora_registration_enabled_owner_cutoff
  check (not enabled or new_owner_since is not null);
