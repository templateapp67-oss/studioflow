import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const previewWorkflow = readFileSync('.github/workflows/render-preview.yml', 'utf8');
const productionWorkflow = readFileSync('.github/workflows/render-production-audit.yml', 'utf8');
const liveAudit = readFileSync('scripts/audit-render-live.mjs', 'utf8');
const bookingAudit = readFileSync('scripts/verify-booking-preview-browser.mjs', 'utf8');

assert.match(previewWorkflow, /pull_request:\s*\n\s*branches: \[main, fix\/render-auth-verification\]/,
  'Render Preview CI must continue to run for pull requests targeting main');
assert.doesNotMatch(previewWorkflow, /^  live:\s*$/m,
  'PR preview workflow must not declare a production-only job that is skipped on pull_request');
assert.doesNotMatch(previewWorkflow, /https:\/\/nexorasalon\.online/,
  'PR preview workflow must never target the production domain');

assert.match(productionWorkflow, /^on:\s*\n\s{2}push:\s*\n\s{4}branches: \[main\]/m,
  'exact-commit production audit must run after main pushes only');
assert.doesNotMatch(productionWorkflow, /^\s{2}pull_request:/m,
  'production audit must not run on pull requests');
assert.match(productionWorkflow, /name: Render exact-commit live browser and health/,
  'main-only workflow must preserve the expected exact-commit check name');
assert.match(productionWorkflow, /PREVIEW_URL: https:\/\/nexorasalon\.online/,
  'live audit must target the primary Render production domain');
assert.match(productionWorkflow, /assert\.equal\(health\.commit, process\.env\.GITHUB_SHA\)/,
  'workflow must wait for the exact pushed commit before browser testing');
assert.match(productionWorkflow, /www\.nexorasalon\.online/,
  'live check must retain the WWW-to-primary redirect assertion');
assert.match(productionWorkflow, /scripts\/audit-render-live\.mjs/,
  'main-only workflow must execute the read-only live browser audit');
assert.match(productionWorkflow, /scripts\/verify-booking-preview-browser\.mjs/,
  'main-only workflow must retain the 16-template synthetic booking browser audit');
  'the PR preview workflow must not declare a production live-audit job that becomes skipped on pull_request');
assert.match(previewWorkflow, /^  local_browser:\s*\n\s*name: Render exact-commit local browser and health\s*\n\s*if: github\.event_name == 'pull_request'/m);
assert.match(previewWorkflow, /PREVIEW_URL: http:\/\/127\.0\.0\.1:4179/);
assert.match(previewWorkflow, /test "\$\(git rev-parse HEAD\)" = "\$GITHUB_SHA"/);
assert.match(previewWorkflow, /STUDIOFLOW_BOOKING_BROWSER_LOCAL: '1'/);
assert.match(previewWorkflow, /scripts\/verify-booking-preview-browser\.mjs/);
assert.doesNotMatch(previewWorkflow, /https:\/\/nexorasalon\.online/,
  'the PR preview workflow must never target the production domain');

assert.match(productionWorkflow, /^on:\s*\n\s{2}push:\s*\n\s{4}branches: \[main\]/m,
  'the exact-commit production audit must be triggered by main pushes only');
assert.doesNotMatch(productionWorkflow, /^\s{2}pull_request:/m,
  'the production audit must not run on pull requests');
assert.match(productionWorkflow, /name: Render exact-commit live browser and health/,
  'the main-only workflow must preserve the exact-commit live check name');
assert.match(productionWorkflow, /PREVIEW_URL: https:\/\/nexorasalon\.online/,
  'the live audit must target the primary Render production domain');
assert.match(productionWorkflow, /assert\.equal\(health\.commit, process\.env\.GITHUB_SHA\)/,
  'the workflow must wait for the exact pushed commit before browser testing');
assert.match(productionWorkflow, /www\.nexorasalon\.online/,
  'the live check must retain the WWW-to-primary redirect assertion');
assert.match(productionWorkflow, /scripts\/audit-render-live\.mjs/,
  'the main-only workflow must execute the read-only live browser audit');
assert.match(productionWorkflow, /scripts\/verify-booking-preview-browser\.mjs/,
  'the main-only workflow must retain the 16-template synthetic booking browser audit');

assert.match(liveAudit, /const base = 'https:\/\/nexorasalon\.online'/,
  'read-only live browser audit must use the actual primary domain');
assert.match(liveAudit, /healthBody\.commit,process\.env\.GITHUB_SHA/,
  'browser audit must independently confirm the deployed commit');
assert.match(bookingAudit, /origin\.hostname === 'nexorasalon\.online'/,
  'synthetic booking browser audit must allow only the reviewed production host in Render audit mode');
assert.doesNotMatch(productionWorkflow + liveAudit + bookingAudit, /studioflow-6mhh\.onrender\.com/,
  'retired Render hostname must not remain in the exact-commit audit path');
console.log('PASS: PR Render workflow excludes production live audit; main-only workflow verifies exact commit and read-only browser routes.');
  'the synthetic booking browser audit must allow only the reviewed production host in Render audit mode');
assert.doesNotMatch(productionWorkflow + liveAudit + bookingAudit, /studioflow-6mhh\.onrender\.com/,
  'the retired Render hostname must not remain in the exact-commit audit path');
console.log('PASS: PR Render checks retain local browser audit and exclude production live audit; main-only production workflow verifies exact commit and read-only browser routes.');
