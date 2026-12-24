// Phase 03 regression guard for the QA plan itself.
//
// A quality matrix silently rots when a new scripts/verify-*.mjs suite exists
// but no QA mode runs it, or when a documented command stops matching
// package.json. This suite fails closed on both, and is itself part of
// `verify-*` discovery so `npm test` (and therefore every CI run) enforces it.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import {
  EXCLUDED_SUITES,
  EXCLUDED_SUITE_POLICY,
  QA_MODES,
  QA_PLANS,
  QA_STEPS,
  STANDALONE_AUDIT_SUITES,
} from './qa-plan.mjs';

const root = new URL('..', import.meta.url).pathname;
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const packageJson = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
const workflowsDir = `${root}.github/workflows`;
const workflowFiles = readdirSync(workflowsDir).filter((name) => /\.ya?ml$/.test(name));
const workflowText = new Map(
  workflowFiles.map((name) => [name, readFileSync(`${workflowsDir}/${name}`, 'utf8')]),
);
const verificationSuites = readdirSync(`${root}scripts`)
  .filter((name) => name.startsWith('verify-') && name.endsWith('.mjs'))
  .sort();

let checks = 0;
function check(label, fn) {
  fn();
  checks += 1;
  console.log(`PASS: ${label}`);
}

// ---------------------------------------------------------------------------
// 1. Plan integrity
// ---------------------------------------------------------------------------
check('every mode resolves only declared steps and no step is dead', () => {
  const used = new Set();
  for (const mode of QA_MODES) {
    const ids = QA_PLANS[mode];
    assert.ok(Array.isArray(ids) && ids.length > 0, `${mode} has steps`);
    assert.equal(new Set(ids).size, ids.length, `${mode} has no duplicate steps`);
    for (const id of ids) {
      assert.ok(QA_STEPS[id], `${mode} step ${id} exists in QA_STEPS`);
      used.add(id);
    }
  }
  const dead = Object.keys(QA_STEPS).filter((id) => !used.has(id));
  assert.deepEqual(dead, [], `every declared QA step belongs to a mode (dead: ${dead.join(', ') || 'none'})`);
});

check('targeted and regression are strict subsets of full', () => {
  const full = new Set(QA_PLANS.full);
  for (const mode of ['targeted', 'regression']) {
    for (const id of QA_PLANS[mode]) assert.ok(full.has(id), `${mode} step ${id} also runs in full`);
  }
});

check('full mode still reproduces the pre-existing `npm test` contract', () => {
  for (const id of [
    'typecheck-lint',
    'typecheck-edge',
    'build',
    'verification-suites',
    'unit-booking-receipts',
    'unit-platform',
    'unit-voice',
    'unit-phone-receptionist',
    'unit-aarti',
  ]) {
    assert.ok(QA_PLANS.full.includes(id), `full mode runs ${id}`);
  }
  assert.match(packageJson.scripts.test, /npm run lint/, 'package.json test still typechecks the app');
});

// ---------------------------------------------------------------------------
// 2. Verification-suite coverage
// ---------------------------------------------------------------------------
check('every verification suite is reachable from a QA mode', () => {
  const declared = new Set(
    Object.values(QA_STEPS).flatMap((step) => (step.scripts || []).map((path) => path.split('/').pop())),
  );
  const coversAll = QA_MODES.filter((mode) =>
    QA_PLANS[mode].some((id) => QA_STEPS[id].coversAllVerificationSuites),
  );
  assert.deepEqual(coversAll.sort(), ['full', 'regression'], 'regression and full run every verify-*.mjs suite');
  const runner = Object.values(QA_STEPS).find((step) => step.coversAllVerificationSuites);
  assert.match(runner.run.join(' '), /scripts\/run-all-verifications\.mjs/, 'the all-suites step uses the discovery runner');
  // The discovery runner is what makes a new scripts/verify-*.mjs reachable, so
  // its exclusion list must stay identical to this plan's exclusion list.
  const runnerSource = readFileSync(`${root}scripts/run-all-verifications.mjs`, 'utf8');
  const skipMatch = runnerSource.match(/const SKIP = new Set\(\[([^\]]*)\]\)/);
  assert.ok(skipMatch, 'scripts/run-all-verifications.mjs declares its SKIP set');
  const runnerSkips = [...skipMatch[1].matchAll(/'([^']+)'/g)].map((match) => match[1]).sort();
  assert.deepEqual(runnerSkips, Object.keys(EXCLUDED_SUITES).sort(),
    'the discovery runner and the QA plan exclude the same suites');
  const uncovered = verificationSuites.filter((name) => !declared.has(name) && !EXCLUDED_SUITES[name]);
  assert.ok(
    uncovered.length === 0 || Boolean(runner),
    `every verification suite is reachable (orphaned: ${uncovered.slice(0, 5).join(', ') || 'none'})`,
  );
  for (const name of Object.keys(EXCLUDED_SUITES)) {
    assert.ok(verificationSuites.includes(name), `excluded suite ${name} still exists`);
  }
  assert.match(EXCLUDED_SUITE_POLICY, /manual release gate/i, 'the excluded-suite policy is documented');
});

check('typed verification suites are invoked by a discovered wrapper or package script', () => {
  // The discovery runner intentionally executes JavaScript entrypoints only,
  // but a number of UI regressions live in TS/TSX files bundled by .mjs
  // wrappers. Keep those typed suites reachable too: either a discovered
  // verification wrapper references the exact file, or a documented npm
  // script invokes it directly.
  const typedSuites = readdirSync(`${root}scripts`)
    .filter((name) => /^verify-.+\.(?:tsx|ts)$/.test(name))
    .sort();
  const verificationSources = verificationSuites.map((name) =>
    readFileSync(`${root}scripts/${name}`, 'utf8'));
  const packageCommands = Object.values(packageJson.scripts || {}).join(' ');
  const orphaned = typedSuites.filter((name) => {
    const exactPath = `scripts/${name}`;
    return !packageCommands.includes(exactPath)
      && !verificationSources.some((source) => source.includes(exactPath));
  });
  assert.deepEqual(orphaned, [],
    'typed verification suites must be run by a discovered .mjs wrapper or package script');
});

check('Phase 03 suites exist and are wired into a mode', () => {
  const declared = new Set(
    Object.values(QA_STEPS).flatMap((step) => (step.scripts || []).map((path) => path.split('/').pop())),
  );
  for (const path of STANDALONE_AUDIT_SUITES) {
    assert.ok(existsSync(`${root}${path}`), `${path} exists`);
    const name = path.split('/').pop();
    assert.ok(declared.has(name), `${path} is referenced by a QA step`);
  }
  const browserSteps = Object.values(QA_STEPS).filter((step) => /cross-browser/i.test(step.run.join(' ')));
  const browsers = browserSteps.map((step) => step.run.join(' ')).join(' ');
  assert.match(browsers, /verify-qa-cross-browser\.mjs/, 'a QA step runs the cross-browser audit');
  const webhookSteps = Object.values(QA_STEPS).filter((step) =>
    step.run.join(' ').includes('verify-provider-webhook-concurrency.mjs'));
  assert.ok(webhookSteps.length >= 2, 'webhook concurrency runs offline and against real PostgreSQL');
});

check('local Cloudflare Worker SSR smoke is part of regression and full QA', () => {
  const id = 'cloudflare-worker-smoke';
  assert.ok(QA_STEPS[id], 'the local Worker smoke step is declared');
  for (const mode of ['regression', 'full']) assert.ok(QA_PLANS[mode].includes(id), `${mode} runs the local Worker smoke`);
  assert.ok(!QA_PLANS.targeted.includes(id), 'the fast targeted mode remains independent of the Worker build');
  const step = QA_STEPS[id];
  assert.ok(step.run.join(' ').includes('scripts/cloudflare-worker-smoke.mjs'));
  assert.ok(step.requires.includes('dist'), 'the smoke runs against the production Worker bundle');
  const smoke = readFileSync(`${root}scripts/cloudflare-worker-smoke.mjs`, 'utf8');
  assert.ok(smoke.includes("WRANGLER_VERSION = '4.153.0'"), 'the local smoke pins a Wrangler version with route-origin opt-out');
  assert.ok(smoke.includes('--infer-origin-from-routes=false'), 'the smoke preserves the real loopback request origin');
  assert.ok(smoke.includes("'--ip', HOST"), 'the Worker listener is bound only to loopback');
  assert.ok(smoke.includes("const HOST = '127.0.0.1'"), 'the HTTPS exception is restricted to the IPv4 loopback address');
  assert.ok(smoke.includes("'--noproxy', '*'"), 'local curl requests never use an external HTTP proxy');
  assert.ok(smoke.includes("'--proto', '=https'"), 'the local probe accepts HTTPS only');
  assert.ok(smoke.includes("'--insecure'"), 'the self-signed certificate exception is in the loopback-only curl helper');
  assert.ok(smoke.includes('--dump-header'));
  assert.doesNotMatch(smoke, /rejectUnauthorized:\\s*false|NODE_TLS_REJECT_UNAUTHORIZED/, 'Node TLS verification is never globally or per-request disabled');
  assert.match(smoke, /x-nexora-worker-audit/, 'the smoke verifies Worker audit mode before storefront probes');
});

check('read-only pricing preview stubs app-version polling and marks subscription conflict fixtures', () => {
  const preview = readFileSync(`${root}scripts/verify-preview-browser-e2e.mjs`, 'utf8');
  const diagnostics = readFileSync(`${root}scripts/browser-failure-details.mjs`, 'utf8');
  for (const token of [
    "requestUrl.pathname === '/app-version.json'",
    'report.stubbedAppVersionRequests.push',
    "'x-studioflow-preview-fixture': 'app-version'",
    'report.abortedAppVersionRequests',
    "'x-studioflow-preview-fixture': 'subscription-order-conflict'",
    "assert.deepEqual(report.unexpectedSupabaseRequests, []",
    "assert.deepEqual(report.failedRequests, []",
  ]) assert.ok(preview.includes(token), `pricing preview E2E includes ${token}`);
  assert.ok(!preview.includes('report.expectedNavigationCancellations'),
    'app-version request aborts must fail the preview smoke instead of being waived');
  for (const token of [
    "res.headers()['x-studioflow-preview-fixture'] === 'subscription-order-conflict'",
    "msg.text().includes('409 (Conflict)')",
    "record('fixture-response'",
    "record('fixture-console'",
  ]) assert.ok(diagnostics.includes(token), `browser diagnostics handles only marked fixture conflicts: ${token}`);
  assert.ok(preview.includes("msg.text().includes('409 (Conflict)')"),
    'the pricing smoke must correlate the 409 console line with a marked fixture response');
});

check('every step command target exists', () => {
  for (const step of Object.values(QA_STEPS)) {
    const [command, ...rest] = step.run;
    assert.ok(['npm', 'node'].includes(command), `${step.id} uses a known executable (${command})`);
    assert.ok(Number.isInteger(step.timeoutMs) && step.timeoutMs > 0, `${step.id} declares a time budget`);
    if (command === 'node') {
      const script = rest.find((value) => value.endsWith('.mjs') || value.endsWith('.ts'));
      assert.ok(script, `${step.id} names a Node entrypoint`);
      assert.ok(existsSync(`${root}${script}`), `${step.id} entrypoint ${script} exists`);
    } else {
      const npmScript = rest[1];
      assert.ok(packageJson.scripts[npmScript], `${step.id} npm script ${npmScript} is defined`);
    }
  }
});

// ---------------------------------------------------------------------------
// 3. Documented commands
// ---------------------------------------------------------------------------
check('package.json qa:* commands dispatch to the plan runner', () => {
  for (const mode of QA_MODES) {
    const command = packageJson.scripts[`qa:${mode}`];
    assert.ok(command, `qa:${mode} is defined`);
    assert.match(command, /node scripts\/run-qa\.mjs/, `qa:${mode} runs scripts/run-qa.mjs`);
    assert.match(command, new RegExp(`--mode=${mode}\\b`), `qa:${mode} selects mode ${mode}`);
  }
  assert.ok(existsSync(`${root}scripts/run-qa.mjs`), 'scripts/run-qa.mjs exists');
  assert.ok(existsSync(`${root}scripts/qa-plan.mjs`), 'scripts/qa-plan.mjs exists');
});

check('Phase 03 evidence document exists and matches this plan', () => {
  const docPath = `${root}docs/qa/nexora-stabilization/03-quality-coverage.md`;
  assert.ok(existsSync(docPath), 'docs/qa/nexora-stabilization/03-quality-coverage.md exists');
  const doc = readFileSync(docPath, 'utf8');
  for (const mode of QA_MODES) {
    assert.ok(doc.includes(`npm run qa:${mode}`), `document lists "npm run qa:${mode}"`);
  }
  for (const token of [
    'scripts/run-qa.mjs',
    'scripts/qa-plan.mjs',
    'test-results/qa/',
    'scripts/verify-qa-cross-browser.mjs',
    'scripts/verify-provider-webhook-concurrency.mjs',
    'scripts/verify-qa-plan-coverage.mjs',
  ]) {
    assert.ok(doc.includes(token), `document references ${token}`);
  }
  const referencedWorkflows = [...doc.matchAll(/\.github\/workflows\/([A-Za-z0-9._-]+\.ya?ml)/g)]
    .map((match) => match[1]);
  assert.ok(referencedWorkflows.length > 0, 'document links at least one CI workflow');
  for (const name of new Set(referencedWorkflows)) {
    assert.ok(existsSync(`${workflowsDir}/${name}`), `documented workflow ${name} exists`);
  }
});

// ---------------------------------------------------------------------------
// 4. CI wiring
// ---------------------------------------------------------------------------
check('existing CI workflows execute a QA mode and retain JSON evidence', () => {
  const wiring = workflowFiles.filter((name) =>
    /run-qa\.mjs|npm run qa:(full|targeted|regression)/.test(workflowText.get(name)));
  assert.ok(wiring.length >= 2, `at least two workflows run a QA mode (found: ${wiring.join(', ') || 'none'})`);
  assert.ok(wiring.includes('ci.yml'), 'ci.yml runs a QA mode');
  const ci = workflowText.get('ci.yml');
  assert.match(ci, /test-results\/qa/, 'ci.yml uploads the QA report directory');
  assert.match(ci, /upload-artifact/, 'ci.yml publishes artifacts');
  assert.match(ci, /if: always\(\)/, 'QA evidence is uploaded even when the gate fails');
  for (const name of wiring) {
    const text = workflowText.get(name);
    assert.match(text, /QA_AGGREGATE_REPORT_PATH|--json=test-results\/qa/, `${name} pins the aggregate report path`);
  }
  assert.ok(
    workflowFiles.some((name) => /verify-qa-cross-browser\.mjs/.test(workflowText.get(name))),
    'a workflow runs the cross-browser audit',
  );
  assert.ok(
    workflowFiles.some((name) => /verify-provider-webhook-concurrency\.mjs/.test(workflowText.get(name))),
    'a workflow runs provider webhook concurrency',
  );
});

check('Full QA provisions disposable loopback PostgreSQL for the real concurrency layers', () => {
  const ci = workflowText.get('ci.yml');
  const start = ci.indexOf('  qa-full:');
  const end = ci.indexOf('\n  postgres-booking-concurrency:', start);
  assert.ok(start >= 0 && end > start, 'ci.yml has a bounded qa-full job');
  const qaFull = ci.slice(start, end);
  assert.ok(
    qaFull.includes('STUDIOFLOW_TEST_POSTGRES_URL: postgresql://postgres:disposable-test-only@127.0.0.1:55432/postgres'),
    'full QA connects only to the loopback disposable PostgreSQL maintenance database',
  );
  assert.ok(
    qaFull.includes('STUDIOFLOW_DISPOSABLE_POSTGRES: "yes"'),
    'full QA explicitly acknowledges disposable server destruction',
  );
  assert.ok(
    qaFull.includes('docker run --detach --name studioflow-full-qa-test-pg --network host'),
    'full QA uses host networking so PostgreSQL itself reports a loopback server address',
  );
  assert.ok(
    qaFull.includes('-c listen_addresses=127.0.0.1 -c port=55432'),
    'disposable PostgreSQL listens only on loopback',
  );
  assert.ok(
    qaFull.includes('docker rm -f studioflow-full-qa-test-pg'),
    'full QA removes its temporary PostgreSQL server even after a failed test',
  );
});

check('Regression QA provisions disposable PostgreSQL and fails closed on missing prerequisites', () => {
  const ci = workflowText.get('ci.yml');
  const regression = ci.slice(ci.indexOf('  check:'), ci.indexOf('  qa-full:'));
  for (const token of [
    'STUDIOFLOW_TEST_POSTGRES_URL: postgresql://postgres:disposable-test-only@127.0.0.1:55433/postgres',
    'STUDIOFLOW_DISPOSABLE_POSTGRES: "yes"',
    "QA_STRICT: '1'",
    'docker run --detach --name studioflow-regression-test-pg --network host',
    '-c listen_addresses=127.0.0.1 -c port=55433',
    'docker exec studioflow-regression-test-pg pg_isready -q -U postgres -h 127.0.0.1 -p 55433',
    'docker rm -f studioflow-regression-test-pg',
  ]) assert.ok(regression.includes(token), 'regression QA must include ' + token);
  assert.match(regression, /Remove disposable PostgreSQL for regression QA\s+if: always\(\)/);
  for (const name of ['ci.yml', 'cloudflare-preview.yml', 'supabase-preview.yml', 'security-scans.yml', 'nexora-jaipur-competition.yml']) {
    const workflow = workflowText.get(name);
    assert.match(workflow, /cancel-in-progress: false/, name + ' must not cancel active verification');
    assert.ok(workflow.split('\n').some(line => line.startsWith('  group:') && line.includes('github.sha') && line.includes('github.event_name')), name + ' must isolate revisions and events');
  }
});

check('generated QA evidence stays out of version control', () => {
  const gitignore = readFileSync(`${root}.gitignore`, 'utf8');
  assert.match(gitignore, /^test-results\/$/m, 'test-results/ is gitignored');
});

console.log(`\nQA plan coverage verified across ${checks} checks, ${verificationSuites.length} verification suites and ${workflowFiles.length} workflows.`);
