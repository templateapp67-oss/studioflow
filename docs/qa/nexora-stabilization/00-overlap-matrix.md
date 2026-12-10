# Phase 00 pairwise overlap
Shared paths from GitHub PR files; not proof of textual conflicts.
- 298/274: docs/integrations/release-pending-migrations.json
- 298/169: docs/integrations/restored-supabase-history.json
- 298/139: docs/integrations/restored-supabase-history.json, scripts/verify-sql-migrations.mjs
- 274/169: none
- 274/139: package.json, scripts/verify-owner-modules.tsx, server.ts, src/components/OwnerWorkspace.tsx, src/lib/ownerNavigation.ts, src/lib/staffPermissions.ts
- 169/139: docs/integrations/restored-supabase-history.json

Actual pairwise merges NOT RUN. GitHub reports #298 dirty against base. All dispositions HOLD. No patches claimed.
Migration paths in lexical order:
- #169 supabase/migrations/20261125100000_studioflow_auth_access_hardening.sql (added)
- #169 supabase/migrations/20261126040000_harden_unpublished_storefront_rpcs.sql (added)
- #274 supabase/pending-features/20261206002000_voice_phone_fixture_idempotency.sql (pending feature)
- #298 supabase/migrations/20261209000100_studioflow_booking_reference_reconciliation.sql (modified)
- #139 supabase/migrations/20261209090000_staff_attendance.sql (added)
Ledger alignment, SQL semantics and migration execution order unverified. Do not activate deferred voice migration.
