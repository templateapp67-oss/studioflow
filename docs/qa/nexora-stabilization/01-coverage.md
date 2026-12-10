# NEXORA Phase 01 — coverage and execution record

Status: INCOMPLETE — NOT MERGE READY.
Current main SHA observed: `8c8b1f7c296d9a75abaecfbd872728c8e2ea6954` (2026-12-10).
Tested application SHA: `8c8b1f7c296d9a75abaecfbd872728c8e2ea6954` through GitHub Actions run #275.
Stabilization branch: `chore/nexora-platform-stabilization`.
Prior Phase 00 PR #301 and continuation #305 are closed/merged; a new draft continuation PR is required. Existing feature PRs #298 and #302 remain separate and were not modified.

## Inventory denominators

| Inventory class | Current denominator | Individually mapped/tested |
|---|---:|---:|
| Routes and route aliases | NOT ENUMERATED | NOT RUN |
| React components | NOT ENUMERATED | NOT RUN |
| API routes/handlers | NOT ENUMERATED | NOT RUN |
| Edge Function entrypoints/shared modules | NOT ENUMERATED | NOT RUN |
| SQL migrations and RPCs | NOT ENUMERATED | NOT RUN |
| Provider integrations | NOT ENUMERATED | NOT RUN |
| Authentication roles and tenant permissions | NOT ENUMERATED | NOT RUN |
| Templates | 16 catalogue IDs (prior CI evidence) | Aggregate template suite PASS; each template's complete journey NOT individually established |
| Workflows | 11 historical workflow files in Phase 00 inventory; current full tree count NOT REGENERATED | Current-main run names observed: Production, Security scans, StudioFlow dependency audit, Render Production Audit, Render Preview CI |

Historical source counts from the 2026-12-09 Phase 00 report (2,840 blobs, 649 src paths, 376 component TSX paths, 11 API files, 32 server files, 59 Edge Function paths/20 entrypoints, 280 migration files, 460 scripts, 8 test paths) are NOT REVERIFIED against this SHA and must not be treated as current denominators.

## Exact-main GitHub Actions evidence

Tested SHA: `8c8b1f7c296d9a75abaecfbd872728c8e2ea6954`.
Production workflow: [run #275](https://github.com/templateapp67-oss/studioflow/actions/runs/48514686708).

- PASS — Required CI / Lint, typecheck, test and build: [job 149042486538](https://github.com/templateapp67-oss/studioflow/actions/runs/48514686708/job/149042486538). Log records 276 `verify-*.mjs` PASS lines, 2 SKIP lines, FAILED (0); 11 booking receipt tests, 32 security/database tests and 7 Aarti tests pass. CI job conclusion success.
- PASS — Required CI / PostgreSQL booking concurrency: job 149042486567. Disposable PostgreSQL 17 started, concurrency test ran, database removed.
- PASS — Required CI / Supabase Free Plan migration validation: job 149042486895. Offline migration chain, attendance UI/Edge/RLS contracts and related checks passed.
- PASS — Required CI / Production release-mode and deploy contract (Windows PowerShell): job 149042486534.
- FAIL — Supabase v3 migration history gate: [job 149047044780](https://github.com/templateapp67-oss/studioflow/actions/runs/48514686708). Sanitized assertion: `Local/remote migration history is not aligned with the reviewed release plan.` Local-only pending version: `20261209090000`. Ledger pending versions: `20261209090000`, `20261210110000`, `20261210120000`. Remote history output contains `20261210120000`, but does not contain `20261209090000` or `20261210110000`. Remote dry-run, production apply, Edge deploy and Render deploy were skipped after this failure.
- SKIPPED — Deploy `studioflow-subscriptions` Edge Function and Deploy to Render, because the migration-history gate failed. This is intentional release gating, not a pass.
- PASS — Security scans: [run 1252](https://github.com/templateapp67-oss/studioflow/actions/runs/48514685162).
- PASS — StudioFlow dependency audit: [run 2013](https://github.com/templateapp67-oss/studioflow/actions/runs/48514685110).
- PASS — Render Preview CI: [run 476](https://github.com/templateapp67-oss/studioflow/actions/runs/48514685308).
- IN PROGRESS at observation — Render Production Audit: [run 21](https://github.com/templateapp67-oss/studioflow/actions/runs/48514685254). No final conclusion recorded here.

## Reproduction commands and evidence limits

The hosted workflow executed the repository's required CI steps on the exact main SHA. The local machine/session did not perform `npm ci`, `npm test`, `npm run build`, or a local checkout in this Phase 01 session; do not misrepresent GitHub Actions as local execution.

Reproduce from a network-enabled checkout:
1. `git fetch origin main`
2. `git checkout --detach 8c8b1f7c296d9a75abaecfbd872728c8e2ea6954`
3. `npm ci`
4. `npm test`
5. `npm run build`
6. Run the existing route, auth, booking, payment, refund, invoice, subscription, notification, RLS, migration, template and responsive scripts using disposable test infrastructure.
7. Run `git diff --check` and capture sanitized output.

The Phase 00 local network attempt recorded `git ls-remote https://github.com/templateapp67-oss/studioflow.git HEAD` exit 128, `Could not resolve host: github.com`. This Phase 01 session relied on GitHub's remote source and workflow evidence; local commands remain NOT RUN.

## Explicitly uncovered paths

- Full source-derived route/component/API/Edge/migration/provider/template inventory with owner, auth role, dependencies and tests: NOT RUN.
- Signup/login/OTP against isolated provider test credentials: NOT RUN.
- Full customer/owner/staff journeys, manual attendance tenant flow, every template action/form, accessibility keyboard/screen-reader/contrast and mobile/tablet/desktop matrix: NOT RUN.
- Live Razorpay test-mode checkout/capture/refund, invoice delivery, Resend/WhatsApp provider retries: NOT RUN.
- Production RLS/grants/SECURITY DEFINER parity and webhook replay/idempotency against isolated provider test systems: NOT RUN.
- Read-only production health and served SHA: NOT RUN pending Render Production Audit completion.
- Pairwise integration of open PRs #298 and #302 with main and each other: NOT RUN; no PR branch was changed.
- No real booking, payment, refund, email, WhatsApp message or production migration was executed.

## Highest-priority blocker

Production migration history gate failed on exact main SHA. Owner: database/release owner. Required action: read-only compare exact migration identities, hashes and applied status for `20261209090000`, `20261210110000`, and `20261210120000` against the existing production history and reviewed release ledger. Do not insert/delete migration history rows, apply SQL, or deploy until the owner approves a reviewed forward-only reconciliation. Retest: rerun `scripts/verify-supabase-migration-history.mjs` and the production workflow history gate; only then evaluate dry-run and deployment gates.

Phase 01 acceptance is not satisfied: unknown inventory denominators and untested journeys remain; one critical release-history gate is FAIL. No application fix or production change is claimed.
