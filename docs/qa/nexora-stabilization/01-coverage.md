# Phase 01 coverage — partial, not merge ready

Pinned main: 043c2d4aa5b62782969a4214b69aaa7cbd4fb642; CI evidence head: c45fc781d82f40618f7178676eefc4e18b56fd47. Existing draft PR #301. Evidence recorded 2026-12-09. No runtime code fix claimed.

## Source inventory
- 2,840 repository blobs; 649 src paths; 376 component TSX paths; 11 API files; 32 server files; 59 Edge Function paths including 20 entrypoints; 280 migration SQL files; 460 scripts; 8 tests paths; 11 workflows.
- 271 verify-*.mjs scripts, of which one hosted Supabase suite is excluded by the offline runner. 264/264 executed suites passed; six optional suites skipped in that invocation (CI job 148473828958). Do not sum repeat runs as new coverage.
- 16 catalogue IDs, all 16 exercised by isolated browser job; 125 client RPCs, 51 RLS tables, 8 buckets and 6 baseline realtime tables reported by offline suite. 178 BOLA/RLS checks across 15 groups reported PASS.
- 0 individually verified coverage count for the complete component/API/Edge/migration universe: aggregate tests do not establish per-path coverage. Source inventory CSV explicitly marks individual execution and owner mapping unresolved.
- 11 CI jobs across six workflows passed on evidence head; two hosted Supabase steps skipped. No live provider tests or real charges/bookings/notifications performed.

## Evidence links
- https://github.com/templateapp67-oss/studioflow/actions/runs/48351726973/job/148473828958 : npm test, 264/264; isolated customer and 16 template browser checks.
- https://github.com/templateapp67-oss/studioflow/actions/runs/48351726973/job/148473828906 : disposable PostgreSQL booking concurrency.
- https://github.com/templateapp67-oss/studioflow/actions/runs/48351727018/job/148478105951 : exact-commit local app health and browser fixtures.
- https://github.com/templateapp67-oss/studioflow/actions/runs/48351727007/job/148473831259 : offline SQL, RLS, booking, payment and notification checks.
- https://github.com/templateapp67-oss/studioflow/actions/runs/48351727271 : Semgrep and Gitleaks.
- https://github.com/templateapp67-oss/studioflow/actions/runs/48351726993 : high/critical dependency audit.
- https://github.com/templateapp67-oss/studioflow/actions/runs/48351727034 : Render Bun verification.

## Skip accounting
npm test skips verify-booking-preview-browser.mjs and verify-postgres-booking-concurrency.mjs (covered by dedicated jobs); verify-live-seo-http.mjs (LIVE_SEO_URL); verify-nexora-interaction-responsiveness.mjs and verify-preview-browser-e2e.mjs (PLAYWRIGHT_PACKAGE_ROOT/PREVIEW_URL); verify-nexora-responsive-browser.mjs (BROWSER_TOOLS_ROOT/PREVIEW_URL). Separate coverage for latter four not established. verify-supabase.mjs excluded (network and configured test project required). Hosted Supabase CLI/install and dry-run skipped; offline required tests passed. Exact availability reason not verified.

## Blocker and retest
Current local command: git ls-remote https://github.com/templateapp67-oss/studioflow.git HEAD; exit 128, Could not resolve host: github.com. Owner: environment operator. Retest on network-enabled checkout: npm ci, npm test, then existing targeted browser suites with disposable fixtures. Live provider verification requires approved isolated test mode, never production customer data. Phase 00 conflicts remain unresolved. Full route-role-dependency mapping, semantic source review, production parity, accessibility and provider E2E remain open. No production infrastructure or existing PR modifications.
