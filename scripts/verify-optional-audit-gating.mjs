import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const scripts = [
  ['scripts/verify-live-seo-http.mjs', 'LIVE_SEO_URL'],
  ['scripts/verify-preview-browser-e2e.mjs', 'PREVIEW_URL'],
  ['scripts/verify-booking-preview-browser.mjs', 'PREVIEW_URL'],
];
const temp = mkdtempSync(join(tmpdir(), 'studioflow-optional-audits-'));
function run(script, env) {
  return spawnSync(process.execPath, [script], {
    cwd: process.cwd(),
    encoding: 'utf8',
    windowsHide: true,
    // These cases intentionally fail when configuration is missing. Keep the
    // simulated results out of the enclosing GitHub Actions job summary.
    env: { ...process.env, ...env, GITHUB_STEP_SUMMARY: '' },
  });
}
try {
  for (const [script, requiredVariable] of scripts) {
    const optional = run(script, {
      LIVE_SEO_URL: '',
      PREVIEW_URL: '',
      PLAYWRIGHT_PACKAGE_ROOT: '',
      STUDIOFLOW_REQUIRE_BROWSER_AUDITS: '',
      SEO_REPORT_PATH: '',
      E2E_ARTIFACTS_DIR: join(temp, script.replaceAll('/', '-')),
    });
    assert.equal(optional.status, 0, `${script} should skip cleanly without ${requiredVariable}: ${optional.stderr}`);
    assert.match(optional.stdout, /SKIPPED:/, `${script} must state why it skipped`);
    assert(!existsSync(join(temp, script.replaceAll('/', '-'))), `${script} created browser artifacts during an optional skip`);

    const strict = run(script, {
      LIVE_SEO_URL: '',
      PREVIEW_URL: '',
      PLAYWRIGHT_PACKAGE_ROOT: '',
      STUDIOFLOW_REQUIRE_BROWSER_AUDITS: '1',
      SEO_REPORT_PATH: '',
      E2E_ARTIFACTS_DIR: join(temp, `strict-${script.replaceAll('/', '-')}`),
    });
    assert.notEqual(strict.status, 0, `${script} must fail closed when strict CI audit config is missing`);
    assert.match(`${strict.stdout}\n${strict.stderr}`, /configuration missing|LIVE_SEO_URL is unset|PREVIEW_URL was empty|Pinned Playwright installation was not found/i);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
console.log('PASS: missing optional live/browser environment cleanly skips without artifacts; strict CI mode fails closed with actionable missing-configuration diagnostics.');
