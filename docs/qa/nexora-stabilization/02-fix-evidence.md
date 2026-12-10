# Phase 02 — permanent bug fixes, 2026-12-10
Status: BLOCKED — ACTION REQUIRED. Base and CI-tested application SHA: 27761bf3c41788550d6de9fa1ea3979941ba9c01. Historical baseline 043c2d4aa5b62782969a4214b69aaa7cbd4fb642 is not a release. Existing stabilization branch chore/nexora-platform-stabilization; previous PR #306 merged, only open feature PR at observation #298 (draft, mergeable=false, head 868df08d14c2fb6b6f30454d87c202f3f41cce04). No feature branches or production changed in this phase.

## Actual local execution
- git --version: 2.47.3; node --version: v22.16.0; npm --version: 10.9.2 (PASS).
- GIT_TERMINAL_PROMPT=0 timeout 12 git ls-remote https://github.com/templateapp67-oss/studioflow.git refs/heads/main: FAIL, git fatal unable to access URL: Could not resolve host: github.com (checkout BLOCKED). Owner: execution environment operator. Required action: network-enabled repository checkout and dependency cache or authorized development runner. Retest ls-remote, checkout pinned SHA, npm ci, targeted regression, npm run typecheck, relevant disposable DB tests, npm run build, npm test. These latter commands NOT RUN locally; no source patch pushed without required tests.

## Register dispositions (original register retained as historical evidence)
| ID | Current evidence/disposition | Residual risk |
|---|---|---|
| A01 | PASS fixture scope: current CI logs all 16 direct templates and directory isolated browser fixture | full journey not proven |
| A02 | BLOCKED: no isolated auth provider test session | OTP/session live test required |
| A03 | PASS offline only: current required CI success and 15/15 booking receipt tests | Razorpay test-mode capture/refund not run |
| A04 | PASS offline only: current CI; Phase 08 verification historical | isolated provider delivery/retry not run |
| A05 | PASS offline scope; current disposable DB CI | live RLS/grants parity not independently established |
| A06 | Existing fix in merged #302: attendance migration retimestamped to 20261210120400_staff_attendance.sql; required migration CI and dry-run PASS | role/tenant end-to-end journey and production apply not verified |
| A07 | BLOCKED: #298 remains nonmergeable. #302 revision-safe lifecycle merged; do not rewrite historical migrations or assume #298 retention semantics are equivalent | actual disposable integration and retained pass history comparison required |
| A08 | PASS fixture scope: current CI headless preview log reports eight marketing routes, responsive/keyboard/contrast/hydration/SEO | comprehensive route/role accessibility matrix not run |
| A09 | Existing fix verified: production run 48521898714 job 149079124234 reports 285 local sources, 283 applied remote, 2 reviewed pending; private schema preflight and dry-run PASS | pending migrations require separate approval; no full live schema parity assertion |
| A10 | BLOCKED: actual local DNS failure this session | network access required |
| A11 | PASS automated scan scope: run 48521898458 | manual privilege audit not run |
| A12 | FAIL: run 48521898671 job 149066676405 expected 27761bf3c41788550d6de9fa1ea3979941ba9c01, served 4c47d54aee08ddcda582eb848ac06723f24d9574 | deployment gates and exact live audit require release owner approval; no settings changes |
| A13 | BLOCKED: complete source inventory unavailable without checkout | full mapping and missing wiring review not run |

## Additional verified historical source defect
Duplicate package.json test keys: current raw source has exactly one test key. It invokes lint, edge lint, build, test:built, test:voice and test:phone-receptionist; test:built retains booking receipt, security/database and Aarti suites. Existing correction in current main (not authored this phase); exact separate voice/phone test results not independently confirmed in the inspected log excerpts. Do not add duplicate test runners.

## CI evidence
- [Production run](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898714): six jobs PASS, two deployment jobs SKIPPED (pending migrations/release mode); required CI job 149074140845 PASS, 15/15 booking receipts, 32/32 security/database, 7/7 Aarti in inspected output. PostgreSQL concurrency, Free Plan migration validation and Windows release contract PASS.
- [Render preview](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898664), [security](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898458), [dependency audit](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898478): workflow success.
- [Render production audit](https://github.com/templateapp67-oss/studioflow/actions/runs/48521898671): FAIL exact SHA check; owner: release owner. Retest after approved release, not by bypassing gate.

No new application source changes, regression tests, migrations or production mutations performed in Phase 02. Evidence-only update; not a completed bug-fix phase. No speculative patches. Next phase not eligible until remaining critical/high defects and mandatory verification gates are resolved. Existing Phase 01 register remains historical; this table is the current per-ID disposition, with no fabricated fix SHA.
