import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const previewWorkflow = readFileSync('.github/workflows/render-preview.yml', 'utf8');
const productionWorkflow = readFileSync('.github/workflows/render-production-audit.yml', 'utf8');
const production = readFileSync('.github/workflows/production.yml', 'utf8');
const phase08 = readFileSync('.github/workflows/phase08-production-verification.yml', 'utf8');
const liveAudit = readFileSync('scripts/audit-render-live.mjs', 'utf8');
const bookingAudit = readFileSync('scripts/verify-booking-preview-browser.mjs', 'utf8');
const healthCheck = readFileSync('scripts/render-production-health.mjs', 'utf8');
const migrationHistory = readFileSync('scripts/verify-supabase-migration-history.mjs', 'utf8');

assert.match(previewWorkflow, /pull_request:\s*\n\s*branches: \[main, fix\/render-auth-verification\]/,
  'Render Preview CI must continue to run for pull requests targeting main');
assert.doesNotMatch(previewWorkflow, /^  live:\s*$/m,
  'the PR preview workflow must not declare a production live-audit job');
assert.match(previewWorkflow, /^  local_browser:\s*\n\s*name: Render exact-commit local browser and health\s*\n\s*if: github\.event_name == 'pull_request'/m);
assert.match(previewWorkflow, /PREVIEW_URL: http:\/\/127\.0\.0\.1:4179/);
assert.match(previewWorkflow, /test "\$\(git rev-parse HEAD\)" = "\$GITHUB_SHA"/);
assert.match(previewWorkflow, /STUDIOFLOW_BOOKING_BROWSER_LOCAL: '1'/);
assert.match(previewWorkflow, /scripts\/verify-booking-preview-browser\.mjs/);
assert.doesNotMatch(previewWorkflow, /https:\/\/nexorasalon\.online/,
  'the PR preview workflow must never target the production domain');

assert.match(productionWorkflow, /^on:\s*\n\s{2}workflow_run:\s*\n\s{4}workflows: \[Production\]/m,
  'production audit must follow completion of the Production workflow');
assert.match(productionWorkflow, /branches: \[main\]/,
  'production audit must only follow main releases');
assert.equal([...productionWorkflow.matchAll(/ref: \$\{\{ github\.sha \}\}/g)].length, 2,
  'workflow_run jobs must execute only the trusted default-branch revision, never check out source-run code');
assert.doesNotMatch(productionWorkflow, /ref:\s*\$\{\{\s*(?:github\.event\.workflow_run\.head_sha|needs\.classify-release\.outputs\.head_sha)/,
  'the untrusted workflow_run payload SHA is audit data only and must never select checked-out code');
assert.match(productionWorkflow, /actions\/github-script@ed597411d8f924073f98dfc5c65a23a2325f34cd # v8\.0\.0/,
  'privileged workflow actions must be pinned to immutable commit SHAs');
assert.match(productionWorkflow, /actions: read/,
  'audit gate needs read-only access to the source run job outcomes');
assert.match(productionWorkflow, /name: Classify Production Render deployment outcome/);
assert.match(productionWorkflow, /needs\.classify-release\.outputs\.decision == 'audit'/,
  'live checks run only after the upstream Render deploy step succeeds');
assert.match(productionWorkflow, /needs\.classify-release\.outputs\.decision == 'pending'/,
  'gated/no-deploy releases are reported pending without probing stale production');
assert.match(productionWorkflow, /needs\.classify-release\.outputs\.decision == 'failure'/,
  'failed deployment attempts are surfaced separately from health mismatch');
assert.match(productionWorkflow, /EXPECTED_RENDER_SHA: \$\{\{ needs\.classify-release\.outputs\.head_sha \}\}/,
  'health probes must receive the source Production SHA explicitly');
assert.match(productionWorkflow, /RENDER_AUDIT_SHA: \$\{\{ needs\.classify-release\.outputs\.head_sha \}\}/);
assert.match(productionWorkflow, /PREVIEW_URL: https:\/\/nexorasalon\.online/);
assert.match(productionWorkflow, /scripts\/render-production-health\.mjs/);
assert.match(productionWorkflow, /scripts\/audit-render-live\.mjs/);
assert.match(productionWorkflow, /scripts\/verify-booking-preview-browser\.mjs/);
assert.doesNotMatch(productionWorkflow, /^\s{2}pull_request:/m);

assert.match(healthCheck, /health endpoint reports commit/);
assert.match(healthCheck, /Render deployment mismatch after/);
assert.match(healthCheck, /Render health failed after/);
assert.match(liveAudit, /process\.env\.RENDER_AUDIT_SHA \|\| process\.env\.GITHUB_SHA/,
  'live browser audit must verify the source Production SHA, not workflow_run GITHUB_SHA');
assert.match(liveAudit, /healthBody\.commit,expectedCommit/);
assert.match(bookingAudit, /origin\.hostname === 'nexorasalon\.online'/,
  'synthetic booking audit must remain restricted to the reviewed production host');

assert.match(production, /pending_owner_review_count: \$\{\{ steps\.migration_history\.outputs\.pending_owner_review_count \}\}/);
assert.match(production, /Block production apply while owner-review migrations remain/);
assert.match(production, /PENDING_OWNER_REVIEW_VERSIONS/);
assert.doesNotMatch(production, /studioflow-booking-emails/,
  'generic production function deploy must not redeploy the already-released Phase 08 function');
assert.doesNotMatch(production, /studioflow-email-retry/,
  'generic production function deploy must not redeploy the already-released Phase 08 function');
assert.doesNotMatch(production, /studioflow-payments/,
  'generic production function deploy must not redeploy the already-released Phase 08 function');
assert.match(migrationHistory, /pending_owner_review_count=/,
  'remote migration verification must export pending owner-review count');

assert.match(phase08, /verify_only\) ;;/,
  'the Phase 08 release gate is now verification-only');
assert.doesNotMatch(phase08, /supabase db push --remote=/,
  'the historical Phase 08 workflow must not apply already-applied migrations');
assert.doesNotMatch(phase08, /supabase functions deploy/,
  'the historical Phase 08 workflow must not redeploy already-deployed functions');
assert.match(phase08, /node scripts\/phase08-edge-deploy\.mjs --verify-only/);

assert.doesNotMatch(productionWorkflow + liveAudit + bookingAudit, /studioflow-6mhh\.onrender\.com/,
  'the retired Render hostname must not remain in the exact-commit audit path');
console.log('PASS: Render audits follow Production outcomes, classify gated releases as pending, diagnose exact-SHA health mismatches, and never auto-apply held migrations or redeploy the already-released Phase 08 functions.');
