begin;

-- The conflict inventory is internal review metadata, never a public/customer
-- lookup table. Keep it inaccessible to client roles even if schema usage is
-- granted for other private RPCs. service_role retains read-only access.
alter table studioflow_android_private.phone_identity_conflicts
  enable row level security;

revoke all on table studioflow_android_private.phone_identity_conflicts
  from public, anon, authenticated;

grant select on table studioflow_android_private.phone_identity_conflicts
  to service_role;

commit;
