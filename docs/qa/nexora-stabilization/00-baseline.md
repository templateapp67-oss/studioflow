# Phase 00 baseline and execution evidence

**INCOMPLETE — NOT MERGE READY.** Opening main was [27761bf3c41788550d6de9fa1ea3979941ba9c01](https://github.com/templateapp67-oss/studioflow/commit/27761bf3c41788550d6de9fa1ea3979941ba9c01). The refreshed base is [700082cddba0471a1d71f5b28ab85b9563ed2495](https://github.com/templateapp67-oss/studioflow/commit/700082cddba0471a1d71f5b28ab85b9563ed2495), which added only the Phase 02 evidence file through [#307](https://github.com/templateapp67-oss/studioflow/pull/307) during this audit. The continuation uses the same branch, `chore/nexora-platform-stabilization`, with five evidence files. The [inventory](00-pr-inventory.md) records both ref snapshots. The [overlap evidence](00-overlap-matrix.md) contains the verified ledger repair and remaining SQL failures.

## Reproduce the local run

Fetch the refs into a disposable clone. Resolve the opening merge checks by the pinned SHAs from the inventory if the moving refs have advanced. For the refreshed run, main is `700082cd` and #298 is `8959c7e6`.

```sh
git init studioflow
cd studioflow
git remote add origin https://github.com/templateapp67-oss/studioflow.git
GIT_TERMINAL_PROMPT=0 git -c http.version=HTTP/1.1 fetch --no-tags origin \
  refs/heads/main:refs/remotes/origin/main \
  refs/pull/298/head:refs/audit/pr-298 \
  refs/pull/307/head:refs/audit/pr-307
git switch --detach 27761bf3c41788550d6de9fa1ea3979941ba9c01
git merge-base 27761bf3 868df08d
git merge-base 27761bf3 6eca3946
git merge-base 6eca3946 868df08d
git merge-tree --write-tree --name-only 27761bf3 868df08d
git merge-tree --write-tree --name-only 27761bf3 6eca3946
git merge-tree --write-tree --name-only 6eca3946 868df08d
git merge-tree --write-tree --name-only 700082cd 8959c7e6
npm ci --no-audit --no-fund --fetch-retries=1
npm run typecheck
node scripts/verify-supabase-migration-history.mjs
node scripts/verify-sql-migrations.mjs
node scripts/verify-booking-slot-lifecycle.mjs
npm test
```

Repeat the install-backed checks at `700082cddba0471a1d71f5b28ab85b9563ed2495`. The refreshed local worktree reused the installed locked dependencies. Both runs used disposable offline databases and synthetic fixtures.

| Check | Local result |
| --- | --- |
| GitHub ref refresh and checkout | PASS. `git ls-remote` and the fetch agreed on the pinned main SHA. |
| Toolchain and install | PASS. Git 2.56.1, Node 24.22.3, npm 11.21.3, 264 packages installed. CI targets Node 22. npm reported a proxy config warning and four package install-script advisories. |
| `npm run typecheck` | PASS, exit 0. App and Edge TypeScript checks ran. |
| Migration history | PASS, exit 0. 285 local migration sources matched the reviewed history version list. |
| Offline SQL | PASS, exit 0. All 58 backend migrations applied in the fixture's dependency order. Attendance, catalog/RPC contracts, cross-tenant admin booking RLS and booking constraints passed. |
| Canonical slot lifecycle | PASS, exit 0. The disposable test exercised revisioned passes, stale-pass rejection, cancellation/reschedule and revision-bound notifications. |
| `npm test` | Opening main PASS, exit 0. Build, app lint and Edge lint passed. The built runner recorded 274 passed, 0 failed and 7 skipped. Receipt, security, Aarti, voice and receptionist suites passed. Refreshed main repeated the same result, exit 0, with 274 passed, 0 failed and 7 skipped. |
| Disposable #298 SQL at both audited heads | FAIL, exit 1 at `scripts/fixtures/booking-slot-pass-phase02.mjs:64`. See the overlap evidence for the exact error, owner and retest. |

Local optional skips reported by the built verification runner:

- `verify-supabase.mjs` needs a separately configured non-production Supabase target.
- `verify-booking-preview-browser.mjs`, `verify-nexora-interaction-responsiveness.mjs`, `verify-nexora-responsive-browser.mjs` and `verify-preview-browser-e2e.mjs` need browser tools and a preview URL.
- `verify-live-seo-http.mjs` needs `LIVE_SEO_URL`.
- `verify-postgres-booking-concurrency.mjs` needs a disposable PostgreSQL URL and the disposable-database flag. The [separate exact-main CI job](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898714/job/149074140438) passed.

## GitHub Actions on opening main

| Check | Result |
| --- | --- |
| Production required CI | [Lint, typecheck, test and build](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898714/job/149074140845), [PostgreSQL concurrency](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898714/job/149074140438), [Supabase Free Plan migration validation](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898714/job/149074141327) and [Windows release-mode contract](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898714/job/149074141285) PASS. |
| Supabase remote dry-run | [PASS](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898714/job/149079124234). 285 local sources, 283 remote applied versions and two listed pending versions. Apply, production Edge deployment and Render deployment SKIPPED under the manual release gates. |
| Render Preview CI | [Build and regression](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898664/job/149066511563) PASS. [Exact-commit local browser and health for the main push](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898664/job/149070260973) SKIPPED. The earlier #307 snapshot's [local browser and health job](https://github.com/templateapp67-oss/studioflow/actions/runs/48527142472/job/149087768985) passed. |
| Security and dependencies | [Security scans](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898458) and [dependency audit](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898478) PASS. |
| Render production audit | [FAIL](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898671/job/149066676405). The job step **Wait for exact Render deployment and health** exited 1. It observed `4c47d54aee08ddcda582eb848ac06723f24d9574`, expected `27761bf3c41788550d6de9fa1ea3979941ba9c01`. The custom-domain, browser and synthetic-booking steps SKIPPED. |

On refreshed main, [required application CI](https://github.com/templateapp67-oss/studioflow/actions/runs/48529795614/job/149093914991), [PostgreSQL concurrency](https://github.com/templateapp67-oss/studioflow/actions/runs/48529795614/job/149093915118), [Supabase offline validation](https://github.com/templateapp67-oss/studioflow/actions/runs/48529795614/job/149093915002), [Windows contract](https://github.com/templateapp67-oss/studioflow/actions/runs/48529795614/job/149093914918) and the [read-only migration gate](https://github.com/templateapp67-oss/studioflow/actions/runs/48529795614/job/149097509998) passed. Production Edge and Render deployments were skipped. [Render build and regression](https://github.com/templateapp67-oss/studioflow/actions/runs/48529795566/job/149093914851) passed, and the main-push [local browser check](https://github.com/templateapp67-oss/studioflow/actions/runs/48529795566/job/149096269578) was skipped. [Security scans](https://github.com/templateapp67-oss/studioflow/actions/runs/48529795784) and [dependency audit](https://github.com/templateapp67-oss/studioflow/actions/runs/48529795847) passed. The refreshed [Render Production Audit](https://github.com/templateapp67-oss/studioflow/actions/runs/48529795619) was still running at the CI snapshot.

The read-only `curl -fsS --max-time 15 <origin>/api/health | jq -er '.commit'` probe returned `4c47d54aee08ddcda582eb848ac06723f24d9574` for both the Render URL and the primary custom domain. HTTP and SHA extraction passed, and exact-commit comparison against `700082cd` failed. No live booking or production apply was run in this audit.

## Current workflows and repository settings

`git ls-tree --name-only HEAD:.github/workflows` enumerated 12 workflows. This captured the checked-in workflow inventory separately from the workflows triggered on the pinned commit.

- `ci.yml`, `preview.yml`, `production.yml`
- `nexora-android-qa.yml`, `nexora-jaipur-competition.yml`, `phase08-production-verification.yml`
- `render-bun.yml`, `render-preview.yml`, `render-production-audit.yml`
- `security-scans.yml`, `studioflow-production-quality.yml`, `supabase-preview.yml`

The public `GET /repos/templateapp67-oss/studioflow/branches/main` returned `protected: false`. `GET .../rules/branches/main` and `GET .../rulesets` returned `[]`. `GET .../branches/main/protection` returned HTTP 401 with `Requires authentication`. The authenticated connector reported pull, push and triage permissions and excluded admin and maintain. See the [freeze policy](00-feature-freeze-policy.md) for the enforcement status.

## Remaining gates

| Requirement | Owner and action | Retest |
| --- | --- | --- |
| #298 integration | Booking and database maintainers. Reconcile six-digit code and retention requirements with the canonical lifecycle and resolve the reproduced disposable SQL failure. Preserve the applied migration. | Repeat the pairwise worktree merge, offline SQL and slot lifecycle tests and review the proposed migration order. |
| Render release alignment | Release owner. Review the exact-SHA mismatch and the manual deployment gate. Production deployment requires separate approval. | Rerun the Render production audit and verify the exact commit on the service and primary domain, including all browser and booking steps. |
| Freeze enforcement | Repository administrator, if technical enforcement is requested. Inspect authenticated rules and protection settings. This phase records the working policy. | Repeat effective rules and branch-protection reads after separately authorized settings changes. |

Phase 01 eligibility is held under this Phase 00 rerun while #298 integration remains unresolved. The existing Phase 01 evidence remains available.
