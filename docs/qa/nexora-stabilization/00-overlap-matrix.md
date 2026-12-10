# Phase 00 — pairwise overlap and conflict dispositions
Pinned main: `8c8b1f7c296d9a75abaecfbd872728c8e2ea6954`. Exact PR head SHAs are in `00-pr-inventory.md`. Shared paths are not merge conflicts.

| Pair | Shared paths | Actual disposable merge | Disposition |
|---|---|---|---|
| #139/#298 | `docs/integrations/restored-supabase-history.json`, `scripts/verify-sql-migrations.mjs` | NOT RUN | HOLD |
| #139/#302 | `docs/integrations/restored-supabase-history.json`, `package.json`, booking verifiers, owner workspace/dashboard | NOT RUN | HOLD |
| #298/#302 | `docs/integrations/release-pending-migrations.json`, `docs/integrations/restored-supabase-history.json` | NOT RUN | HOLD |

## Migration ordering / semantic risks
- #298: `supabase/migrations/20261209000100_studioflow_booking_reference_reconciliation.sql` (modified historical source; preserve applied checksum)
- #302: `supabase/migrations/20261210120000_studioflow_booking_slot_lifecycle.sql`
- #302: `supabase/migrations/20261210120100_studioflow_booking_lifecycle_push.sql`
- #302: `supabase/migrations/20261210120200_studioflow_booking_reminder_schedule.sql`
- #302: `supabase/migrations/20261210120300_harden_public_social_video_publication.sql` (pending)
- #139: `supabase/migrations/20261210120400_staff_attendance.sql` (unchanged SQL retimestamped after recorded production history; pending owner approval)

The staff-attendance draft originally sorted before later applied production history, which broke the local/remote migration-history verifier. It is now archived byte-identically under `supabase/reconciled-migrations/20261209090000_staff_attendance.sql` and the executable pending copy is timestamped `20261210120400`. Both remaining pending migrations are explicitly listed; neither has been applied or recorded as applied. #298 modifies historical `20261209000100`; do not rewrite its applied migration or checksum. Preserve deferred ACL and TEST-only voice migration exclusions.

The latest `origin/main` was merged into the #302 working branch; the only content conflict was this status document. That merge does not substitute for disposable pairwise merge testing among #139/#298/#302. GitHub reports #298 not mergeable with its base. No owner approval, migration apply, or production deployment was performed in this audit.

## Remaining validation
Exact conflicting hunks and pairwise `git merge-tree` results for #139/#298/#302 remain NOT RUN. Retest disposable pairwise worktrees with `npm ci`, `npm test`, and offline SQL/history suites before any cross-PR integration. Do not push speculative cross-PR patches.
