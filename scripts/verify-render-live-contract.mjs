import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync('.github/workflows/render-preview.yml', 'utf8');
const liveAudit = readFileSync('scripts/audit-render-live.mjs', 'utf8');
const bookingAudit = readFileSync('scripts/verify-booking-preview-browser.mjs', 'utf8');

assert.match(workflow, /push:\s*\n\s*branches: \[main, fix\/render-auth-verification, 'arena\/\*\*'\]/,
  'Render live verification must be triggered for main pushes');
assert.match(workflow, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/,
  'exact-commit browser and health audit must run on main pushes, not only the legacy feature branch');
assert.match(workflow, /PREVIEW_URL: https:\/\/nexorasalon\.online/,
  'the live audit must target the primary Render production domain');
assert.match(workflow, /assert\.equal\(health\.commit, process\.env\.GITHUB_SHA\)/,
  'the workflow must wait for the exact pushed commit before browser testing');
assert.match(workflow, /www\.nexorasalon\.online/,
  'the live check must retain the WWW-to-primary redirect assertion');
assert.match(liveAudit, /const base = 'https:\/\/nexorasalon\.online'/,
  'the read-only live browser audit must use the actual primary domain');
assert.match(liveAudit, /healthBody\.commit,process\.env\.GITHUB_SHA/,
  'the browser audit must independently confirm the deployed commit');
assert.match(bookingAudit, /origin\.hostname === 'nexorasalon\.online'/,
  'the synthetic booking browser audit must allow only the reviewed production host in Render audit mode');
assert.doesNotMatch(workflow + liveAudit + bookingAudit, /studioflow-6mhh\.onrender\.com/,
  'the retired Render hostname must not remain in the exact-commit audit path');
console.log('PASS: Render exact-commit live health and read-only browser audits target main and verify the pushed commit on nexorasalon.online.');
