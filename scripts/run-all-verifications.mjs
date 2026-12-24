// Runs every offline verification suite. The live Supabase integration
// (verify-supabase.mjs) is excluded: it needs network access plus a configured
// test project with email autoconfirm. The headless public-site browser audit
// is included when its external browser tools and a running production preview
// are explicitly configured.
//
// Independent suites run with bounded parallelism so `npm test` completes well
// inside CI/sandbox timeouts instead of running 160+ suites strictly serially.
// Suites that touch workspace files run alone in a final serial phase to avoid
// filesystem races.
import { readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { availableParallelism } from 'node:os';
import { spawn } from 'node:child_process';

const SKIP = new Set(['verify-supabase.mjs']);
const staging = process.env.STUDIOFLOW_STAGING_GATE === '1';
if (staging) {
  const { stagingTarget } = await import('./staging-target.mjs');
  stagingTarget();
  SKIP.clear();
}
const OPTIONAL_ENV = new Map([
  ['verify-live-seo-http.mjs', ['LIVE_SEO_URL']],
  ['verify-nexora-responsive-browser.mjs', ['BROWSER_TOOLS_ROOT', 'PREVIEW_URL']],
  ['verify-preview-browser-e2e.mjs', ['PLAYWRIGHT_PACKAGE_ROOT', 'PREVIEW_URL']],
  ['verify-qa-cross-browser.mjs', ['PLAYWRIGHT_PACKAGE_ROOT', 'PREVIEW_URL']],
  ['verify-nexora-interaction-responsiveness.mjs', ['PLAYWRIGHT_PACKAGE_ROOT', 'PREVIEW_URL']],
  ['verify-nexora-subscription-browser-e2e.mjs', ['NEXORA_BROWSER_E2E', 'PLAYWRIGHT_PACKAGE_ROOT', 'PREVIEW_URL']],
  ['verify-booking-preview-browser.mjs', ['PLAYWRIGHT_PACKAGE_ROOT', 'PREVIEW_URL']],
  // Runs as a dedicated required CI job against a throwaway PostgreSQL service.
  ['verify-postgres-booking-concurrency.mjs', ['STUDIOFLOW_TEST_POSTGRES_URL', 'STUDIOFLOW_DISPOSABLE_POSTGRES']],
  // Compares the repository against LIVE production. It deliberately exits 2
  // rather than passing when it cannot reach a database, so the offline runner
  // must skip it explicitly; CI runs it with SUPABASE_DB_URL set. Its own
  // self-test (verify-production-schema-parity-selftest.mjs) runs offline and
  // proves the assertions can fail, which is what keeps this honest.
  ['verify-production-schema-parity.mjs', staging ? ['STUDIOFLOW_STAGING_DB_URL'] : ['SUPABASE_DB_URL']],
]);
// These suites create/update files inside the repo workspace while running, so
// they execute serially after the parallel pool to prevent any race.
const SERIAL_SUITES = new Set([
  'verify-edge-history-boundary.mjs',
  'verify-template15-media.mjs',
  // Headless browser suites run serially to avoid Chromium memory contention.
  'verify-nexora-interaction-responsiveness.mjs',
  'verify-nexora-responsive-browser.mjs',
  'verify-nexora-subscription-browser-e2e.mjs',
  'verify-preview-browser-e2e.mjs',
  'verify-booking-preview-browser.mjs',
  // Phase 03 browser suites: serial so engines do not compete for memory.
  'verify-qa-cross-browser.mjs',
]);

const allSuites = readdirSync('scripts')
  .filter((name) => name.startsWith('verify-') && name.endsWith('.mjs') && !SKIP.has(name))
  .sort();

// These checks are required by CI when a local production SSR preview is wired.
// They remain optional for a developer's plain `npm test`, but strict CI mode
// converts missing environment/configuration into a failure rather than a skip.
const REQUIRED_LOCAL_AUDITS = new Set([
  'verify-live-seo-http.mjs',
  'verify-nexora-interaction-responsiveness.mjs',
  'verify-nexora-responsive-browser.mjs',
  'verify-preview-browser-e2e.mjs',
  'verify-booking-preview-browser.mjs',
  'verify-qa-cross-browser.mjs',
  'verify-provider-webhook-concurrency.mjs',
  'verify-qa-plan-coverage.mjs',
  'verify-staff-attendance.mjs',
  'verify-staff-attendance-db.mjs',
  'verify-sql-migrations.mjs',
  'verify-edge-functions.mjs',
]);
const strictLocalAudits = process.env.STUDIOFLOW_REQUIRE_BROWSER_AUDITS === '1';
const configurationFailures = [];
if (strictLocalAudits) {
  for (const name of [
    'PREVIEW_URL',
    'LIVE_SEO_URL',
    'PLAYWRIGHT_PACKAGE_ROOT',
    'BROWSER_TOOLS_ROOT',
  ]) {
    if (!process.env[name]) configurationFailures.push(`required CI audit configuration is missing: ${name}`);
  }
  if (process.env.STUDIOFLOW_LOCAL_AUDIT !== '1') {
    configurationFailures.push('STUDIOFLOW_LOCAL_AUDIT must be 1 in strict CI mode');
  }
  if (process.env.E2E_OFFLINE_ORIGIN_ONLY !== '1') {
    configurationFailures.push('E2E_OFFLINE_ORIGIN_ONLY must be 1 to keep preview browser smoke external traffic isolated');
  }
  if (process.env.STUDIOFLOW_BOOKING_BROWSER_LOCAL !== '1') {
    configurationFailures.push('STUDIOFLOW_BOOKING_BROWSER_LOCAL must be 1 for the loopback customer browser audit');
  }
  try {
    const preview = new URL(process.env.PREVIEW_URL || '');
    const seo = new URL(process.env.LIVE_SEO_URL || '');
    const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
    if (!loopbackHosts.has(preview.hostname) || !loopbackHosts.has(seo.hostname)) {
      configurationFailures.push('strict CI browser and SEO audits must target loopback hosts only');
    }
    if (preview.origin !== seo.origin) {
      configurationFailures.push('PREVIEW_URL and LIVE_SEO_URL must target the same local SSR preview origin');
    }
  } catch {
    configurationFailures.push('PREVIEW_URL and LIVE_SEO_URL must be valid absolute URLs');
  }
  for (const suite of REQUIRED_LOCAL_AUDITS) {
    if (!allSuites.includes(suite)) configurationFailures.push(`required verification suite file is missing: scripts/${suite}`);
  }
}

const HOSTED_BROWSER_AUDITS = new Set([
  'verify-booking-preview-browser.mjs',
  'verify-nexora-subscription-browser-e2e.mjs',
  'verify-preview-browser-e2e.mjs',
  'verify-nexora-interaction-responsiveness.mjs',
  'verify-qa-cross-browser.mjs',
]);
const runnable = [];
const skipped = [...SKIP].map((suite) =>
  `${suite} (excluded: live integration requires a separately configured non-production Supabase test project)`,
);
for (const reason of skipped) console.log(`SKIPPED: ${reason}`);
for (const suite of allSuites) {
  if (process.env.STUDIOFLOW_SKIP_HOSTED_BROWSER_AUDITS === '1' && HOSTED_BROWSER_AUDITS.has(suite)) {
    skipped.push(suite);
    console.log(`skip ${suite} (hosted-only browser audit disabled for local PR verification)`);
    continue;
  }
  const missing = (OPTIONAL_ENV.get(suite) ?? []).filter((name) => !process.env[name]);
  if (missing.length) {
    const reason = `${suite} (missing ${missing.join(', ')})`;
    if (strictLocalAudits && REQUIRED_LOCAL_AUDITS.has(suite)) {
      configurationFailures.push(`required verification suite cannot run: ${reason}`);
      continue;
    }
    skipped.push(reason);
    console.log(`SKIPPED: ${reason}`);
    continue;
  }
  runnable.push(suite);
}

if (staging && skipped.length) configurationFailures.push('Staging gate requires every suite to run');
const parallelSuites = runnable.filter((suite) => !SERIAL_SUITES.has(suite));
const serialSuites = runnable.filter((suite) => SERIAL_SUITES.has(suite));

const parsedConcurrency = Number.parseInt(process.env.VERIFY_CONCURRENCY || '', 10);
const defaultConcurrency = Math.min(4, Math.max(2, availableParallelism()));
const concurrency = Number.isInteger(parsedConcurrency) && parsedConcurrency >= 1
  ? parsedConcurrency
  : defaultConcurrency;

function runSuite(suite) {
  return new Promise((resolve) => {
    const started = Date.now();
    const env = { ...process.env, NODE_ENV: 'test' };
    if (staging && suite === 'verify-production-schema-parity.mjs') {
      env.SUPABASE_DB_URL = env.STUDIOFLOW_STAGING_DB_URL;
    }
    if (suite !== 'verify-supabase.mjs') {
      for (const name of Object.keys(env)) if (name.startsWith('STUDIOFLOW_STAGING_')) delete env[name];
    }
    if (suite !== 'verify-production-schema-parity.mjs') delete env.SUPABASE_DB_URL;
    const previewVerification = process.env.STUDIOFLOW_LOCAL_AUDIT === '1'
      || process.env.STUDIOFLOW_PREVIEW_ISOLATION === '1';
    if (previewVerification && !['verify-supabase.mjs','verify-production-schema-parity.mjs'].includes(suite)) {
      // Every Node verifier in a preview run must resolve server-side Supabase
      // to the offline fixture too; VITE_* alone does not override the server's
      // bundled default. The preload blocks the production host in both fixture
      // and strict preview modes, while only browser suites keep the broader
      // external-network firewall.
      env.STUDIOFLOW_NODE_TEST_FIXTURE = '1';
      env.SUPABASE_URL = 'https://studioflow-preview.invalid';
      if (!HOSTED_BROWSER_AUDITS.has(suite)) {
        delete env.STUDIOFLOW_PREVIEW_ISOLATION;
      }
      env.NODE_OPTIONS = ((env.NODE_OPTIONS || '') + ' --require=' + JSON.stringify(process.cwd() + '/scripts/offline-browser.cjs')).trim();
    }
    const child = spawn(process.execPath, ['scripts/' + suite], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', (error) => {
      resolve({ suite, ok: false, seconds: ((Date.now() - started) / 1000).toFixed(1), stdout, stderr: `${stderr}\n${error.message}`.trim() });
    });
    child.once('close', (code, signal) => {
      resolve({
        suite,
        ok: code === 0 && !signal,
        seconds: ((Date.now() - started) / 1000).toFixed(1),
        stdout,
        stderr,
      });
    });
  });
}

const results = [];
const failed = [...configurationFailures];
const executedAndPassed = [];
let ran = 0;

function report(result) {
  ran += 1;
  results.push({ suite: result.suite, status: result.ok ? 'PASS' : 'FAIL', durationMs: Math.round(Number(result.seconds) * 1000) });
  if (result.stdout) process.stdout.write(result.stdout.endsWith('\n') ? result.stdout : `${result.stdout}\n`);
  if (!result.ok && result.stderr) {
    process.stderr.write(result.stderr.endsWith('\n') ? result.stderr : `${result.stderr}\n`);
  }
  if (!result.ok) {
    failed.push(result.suite);
    console.error(`FAIL ${result.suite} (${result.seconds}s)`);
  } else {
    executedAndPassed.push(result.suite);
    console.log(`ok ${result.suite} (${result.seconds}s)`);
  }
}

let cursor = 0;
async function worker() {
  while (cursor < parallelSuites.length) {
    const suite = parallelSuites[cursor++];
    const result = await runSuite(suite);
    report(result);
  }
}

const totalStarted = Date.now();
await Promise.all(
  Array.from({ length: Math.min(concurrency, parallelSuites.length) }, () => worker()),
);

for (const suite of serialSuites) {
  const result = await runSuite(suite);
  report(result);
}

const totalSeconds = ((Date.now() - totalStarted) / 1000).toFixed(1);
console.log(`\nVerification suites completed in ${totalSeconds}s (concurrency=${concurrency}).`);
console.log(`EXECUTED & PASSED (${executedAndPassed.length}):`);
for (const suite of executedAndPassed) console.log(`  PASS ${suite}`);
console.log(`SKIPPED (${skipped.length}):`);
for (const suite of skipped) console.log(`  SKIP ${suite}`);
console.log(`FAILED (${failed.length}):`);
for (const item of failed) console.log(`  FAIL ${item}`);
if (process.env.QA_REPORT_PATH) {
  const records = [
    ...results,
    ...skipped.map(reason => ({ suite: reason.split(' ')[0], status: 'SKIPPED', reason })),
    ...configurationFailures.map(reason => ({ status: 'BLOCKED', reason })),
  ];
  const counts = Object.fromEntries(['PASS', 'FAIL', 'SKIPPED', 'BLOCKED'].map(status => [status, records.filter(record => record.status === status).length]));
  mkdirSync(dirname(process.env.QA_REPORT_PATH), { recursive: true });
  writeFileSync(process.env.QA_REPORT_PATH, JSON.stringify({
    schemaVersion: 1, scope: 'verification suites (not individual assertions)',
    commit: process.env.GITHUB_SHA || null,
    environment: { node: process.version, platform: process.platform, strictLocalAudits },
    durationMs: Date.now() - totalStarted, counts, records,
  }, null, 2) + '\n');
}
if (failed.length) process.exitCode = 1;
