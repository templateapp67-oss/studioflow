# Phase 00 — pairwise overlap and conflict dispositions
Pinned main: 3371681458d5e8d5256ca0dd3abf4febef92dc30. Exact PR head SHAs are in 00-pr-inventory.md. Shared paths are not merge conflicts.

| Pair | Shared paths | Actual disposable merge | Disposition |
|---|---|---|---|
| #139/#298 | 2: `docs/integrations/restored-supabase-history.json`, `scripts/verify-sql-migrations.mjs` | NOT RUN | HOLD |
| #139/#302 | 5: `docs/integrations/restored-supabase-history.json`, `package.json`, `scripts/verify-booking-confirmation-email.mjs`, `src/components/OwnerWorkspace.tsx`, `src/components/SaaSDashboard.tsx` | NOT RUN | HOLD |
| #298/#302 | 2: `docs/integrations/release-pending-migrations.json`, `docs/integrations/restored-supabase-history.json` | NOT RUN | HOLD |

## Migration ordering / semantic risks
- #139: supabase/migrations/20261209090000_staff_attendance.sql
- #298: supabase/migrations/20261209000100_studioflow_booking_reference_reconciliation.sql
- #302: supabase/migrations/20261210120000_studioflow_booking_slot_lifecycle.sql
- #302: supabase/migrations/20261210120100_studioflow_booking_lifecycle_push.sql
- #302: supabase/migrations/20261210120200_studioflow_booking_reminder_schedule.sql
- #302: supabase/migrations/20261210120300_harden_public_social_video_publication.sql
- #298 modifies historical 20261209000100; do not rewrite applied migration or checksum. #302 introduces lifecycle migrations at 20261210120000/20100/20200 and moves social-publication guard to 20261210120300; pinned main already uses timestamp 20261210120000 for the social-publication guard. Reconcile by exact live identity and content, not timestamp alone. #139 attendance timestamp predates recorded production history; review forward migration and dependency order. Preserve deferred ACL and TEST-only voice migration exclusions.
- GitHub reports #298 not mergeable with its base; #139 and #302 mergeable individually. Exact conflicting hunks and pairwise merge results NOT RUN. No verified conflict-resolution patch produced.
- Owner: execution environment operator + repository reviewer. Retest: clone pinned main, fetch all three exact heads, run git merge-tree --write-tree against main and each pair; then test combined disposable worktrees with npm ci, npm test and offline SQL/history suites. Do not push speculative patches.
