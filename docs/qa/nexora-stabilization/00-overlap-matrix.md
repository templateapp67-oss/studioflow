# Phase 00 overlap and conflict evidence

See [the inventory](00-pr-inventory.md) for the exact source commits. The run used the pinned main checkout and temporary refs for both open PR heads.

| Pair | Files changed by both sides since their merge base | `git merge-tree --write-tree --name-only` | Disposition |
| --- | --- | --- | --- |
| Opening main / #307 | None | PASS, exit 0, tree `c88bb743202cd97560e639415d86cef0930686c0` | Reuse #307. |
| Opening main / original #298 | `docs/integrations/release-pending-migrations.json`, `docs/integrations/restored-supabase-history.json`, `scripts/verify-sql-migrations.mjs` | FAIL, exit 1. Content conflict in `release-pending-migrations.json`. The other two paths auto-merged. | Hold #298. The pending-ledger conflict has a verified resolution. The combined SQL candidate still fails. |
| Opening #307 / original #298 | The same three paths as main / #298 | FAIL, exit 1. Same sole content conflict. A separate worktree merge reproduced it. | Keep the candidate in the disposable worktree. |
| Refreshed main / refreshed #298 | None. Main is now an ancestor of #298. | PASS for Git merge, exit 0, tree `8d6145277ebc99229a0e4321043df4de71a00b54`. | The new commit left the pending ledger malformed. Local migration history, SQL and slot lifecycle tests failed. |

Direct comparison of the seven #298 changes and the one #307 change showed zero shared paths. The pairwise merge still conflicts through main changes inherited by #307. The historical overlap paths `server.ts`, `package.json`, `OwnerWorkspace.tsx`, `ownerNavigation.ts` and `staffPermissions.ts` did not appear in the current pairs.

## Verified conflict-resolution patch

[00-pr-298-pending-ledger.patch](00-pr-298-pending-ledger.patch) repairs the pending ledger on the refreshed #298 head `8959c7e6bd4424b6aa2fc0b1f7abddbd5571c266`. It restores the pinned main ledger, including both reviewed pending migrations and the deferred ACL and test-only entries. The patch is committed as evidence on the stabilization branch. The feature branch was left alone.

```sh
git worktree add --detach ../phase00-current-298 8959c7e6bd4424b6aa2fc0b1f7abddbd5571c266
git -C ../phase00-current-298 apply --check /absolute/path/to/00-pr-298-pending-ledger.patch
git -C ../phase00-current-298 apply /absolute/path/to/00-pr-298-pending-ledger.patch
git -C ../phase00-current-298 diff --exit-code 700082cddba0471a1d71f5b28ab85b9563ed2495 -- docs/integrations/release-pending-migrations.json
cd ../phase00-current-298
node scripts/verify-supabase-migration-history.mjs
node scripts/verify-sql-migrations.mjs
```

The diagnostic worktree used the installed baseline dependencies through a local symlink. Before the repair, `node scripts/verify-supabase-migration-history.mjs` exited 1 with `SyntaxError: Expected ',' or '}' after property value in JSON at position 590 (line 8 column 3)`. The [refreshed Supabase Preview job](https://github.com/templateapp67-oss/studioflow/actions/runs/48529950290/job/149094458217) also failed at the migration source contract. After applying the patch, the file matched the pinned main ledger byte for byte, the JSON pending-version check passed and migration history passed for all 285 versions. The SQL fixture failure persisted.

For the original #307/#298 heads, `git worktree add --detach` and `git -c rerere.enabled=false merge --no-commit --no-ff` reproduced the original conflict. Restoring the #307 ledger resolved its one unmerged path. The refreshed patch performs the same ledger repair against the later #298 head.

## Migration order and unresolved integration

| Version | Current-main disposition |
| --- | --- |
| `20261209000100_studioflow_booking_reference_reconciliation.sql` | Observed applied. Main blob `83a056cba2005e58dba86f6b3b9542c80f28fcf8` matches the restored ledger. The #298 blob is `73d26d7fc0542e8786da2e9491c13e5be51dc162`. Preserve the main blob and ledger entry. |
| `20261210110000`, `20261210120000`, `20261210120100`, `20261210120200` | Observed applied. Strict customer ownership precedes revisioned slot-pass history, lifecycle push and reminder scheduling. |
| `20261210120300_harden_public_social_video_publication.sql`, `20261210120400_staff_attendance.sql` | Pending owner approval. Confirmed by the [pinned-main production read-only dry-run](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898714/job/149079124234). |

The original disposable merge with the repaired ledger passed `node scripts/verify-supabase-migration-history.mjs`, which validated versions. The direct Git blob comparison above exposes the historical SQL edit. In the same disposable worktree, `node scripts/verify-sql-migrations.mjs` exited 1 at `scripts/fixtures/booking-slot-pass-phase02.mjs:64` with `TypeError: Cannot read properties of undefined (reading 'booking_reference')`. The refreshed head reproduced the same SQL failure before and after the ledger repair. A disposable diagnostic supplied the fixture's explicit ID, status and payload alongside the required columns. The fixture passed the missing-row assertion and then failed when the immutable-reference trigger rejected its direct rewrite. The diagnostic was reverted. It also failed `node scripts/verify-booking-slot-lifecycle.mjs` before and after the ledger repair at line 40, which expects `/^NX-.+-R1$/`. The [original #298 CI](https://github.com/templateapp67-oss/studioflow/actions/runs/48229049733/job/148047928357) failed at the same assertion. The #298 SQL and fixture remain in the disposable integration worktrees.

Main's `node scripts/verify-booking-slot-lifecycle.mjs` passed on a disposable database. It verifies revision history through cancellation and reschedule and rejects stale passes. Main uses `NX-…-R…` codes and a pass-history foreign key with `ON DELETE CASCADE`. #298 proposes six-digit codes, deletion protection and a second history table. **Owner** booking and database maintainers. Confirm the retention and code-format requirements against the canonical lifecycle, then implement any needed compatibility changes in a new forward migration and use the existing tables and RPCs. Retest the full migration chain, slot lifecycle, deletion and ownership behavior, and the pairwise merge before release.
