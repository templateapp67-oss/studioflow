import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync('.github/workflows/render-preview.yml', 'utf8');
const productionAuditWorkflow = readFileSync('.github/workflows/render-production-audit.yml', 'utf8');
const liveAudit = readFileSync('scripts/audit-render-live.mjs', 'utf8');
const bookingAudit = readFileSync('scripts/verify-booking-preview-browser.mjs', 'utf8');

assert.match(workflow, /push:\s*\n\s*branches: \[main, fix\/render-auth-verification, 'arena\/\*\*'\]/,
  'Render regression and isolated browser verification must run for supported feature pushes');
assert.match(workflow, /pull_request:\s*\n\s*types: \[opened, synchronize, reopened, ready_for_review\]/,
  'Render regression and isolated browser verification must run for PR updates');
assert.match(workflow, /name: Render isolated PR browser and 16-template booking audit/,
  'the isolated feature/PR browser audit remains a named check');
assert.match(workflow, /if: \$\{\{ \(github\.event_name == 'pull_request' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository\) \|\| \(github\.event_name == 'push' && github\.ref != 'refs\/heads\/main'\) \}\}/,
  'isolated browser audit runs for same-repository PRs and non-main feature pushes');
assert.match(workflow, /PREVIEW_URL: http:\/\/127\.0\.0\.1:4173/,
  'PR/feature branch browser checks use an isolated local app');
assert.match(workflow, /STUDIOFLOW_BOOKING_BROWSER_LOCAL: '1'/,
  'PR/feature branch browser checks use the synthetic local booking backend');
assert.doesNotMatch(workflow, /PREVIEW_URL: https:\/\/nexorasalon\.online/,
  'feature branch and PR checks must not target the production domain');
assert.doesNotMatch(workflow, /\n  live:\n/,
  'the production live audit must not be attached to PR or feature-push workflow runs');

assert.match(productionAuditWorkflow, /^on:\n  push:\n    branches: \[main\]/m,
  'production live verification is isolated to main pushes');
assert.match(productionAuditWorkflow, /name: Render exact-commit live browser and health/,
  'the exact-commit production health audit remains available on the release workflow');
assert.match(productionAuditWorkflow, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/,
  'production health audit cannot run for a PR or feature branch');
assert.match(productionAuditWorkflow, /PREVIEW_URL: https:\/\/nexorasalon\.online/,
  'the live audit must target the primary Render production domain');
assert.match(productionAuditWorkflow, /assert\.equal\(health\.commit, process\.env\.GITHUB_SHA\)/,
  'the workflow must wait for the exact pushed commit before browser testing');
assert.match(productionAuditWorkflow, /www\.nexorasalon\.online/,
  'the live check must retain the WWW-to-primary redirect assertion');
assert.match(liveAudit, /const base = 'https:\/\/nexorasalon\.online'/,
  'the read-only live browser audit must use the actual primary domain');
assert.match(liveAudit, /healthBody\.commit,process\.env\.GITHUB_SHA/,
  'the browser audit must independently confirm the deployed commit');
assert.match(bookingAudit, /origin\.hostname === 'nexorasalon\.online'/,
  'the synthetic booking browser audit must allow only the reviewed production host in Render audit mode');
assert.doesNotMatch(workflow + productionAuditWorkflow + liveAudit + bookingAudit, /studioflow-6mhh\.onrender\.com/,
  'the retired Render hostname must not remain in the exact-commit audit path');
console.log('PASS: Render PR/feature browser checks are isolated; production exact-commit health/browser audit runs only from main.');
