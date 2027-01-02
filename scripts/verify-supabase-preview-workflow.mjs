import assert from 'node:assert/strict';
import { previewDryRun } from './supabase-preview-dry-run.mjs';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const workflow = readFileSync('.github/workflows/supabase-preview.yml', 'utf8').replace(/\r\n/g, '\n');
const availability = workflow.match(/id: availability[\s\S]*?run: \|\n((?: {10}[^\n]*\n|\n)+)/)?.[1];
assert.match(workflow, /environment: supabase-preview/, 'hosted preview job must load the dedicated non-production Supabase preview environment');
assert.ok(availability, 'preview configuration step has a shell body');
assert.doesNotMatch(workflow, /supabase db pull\b/);
assert.match(workflow, /node scripts\/supabase-preview-dry-run\.mjs/);
// Keep the pooler regression running inside the already-reviewed workflow contract.
const poolerFixture = spawnSync(process.execPath, ['scripts/verify-supabase-preview-pooler.mjs'], { encoding: 'utf8' });
assert.equal(poolerFixture.status, 0, poolerFixture.stderr);
console.log(poolerFixture.stdout.trim());
// Missing credentials and protected project refs select offline-only
// validation. Unsafe hosted targets must never run; hosted tests stay conditional.
const requiredSteps = [
  'Install locked dependencies',
  'Verify migration and Edge Function source contracts',
  'Verify offline SQL migrations and database integration',
  'Verify offline RLS and cross-tenant security',
  'Verify offline booking payments and notifications',
  'Verify Edge Function types and preview workflow contract',
  'Record successful offline validation',
];
for (const name of requiredSteps) {
  const step = workflow.split('      - name: ' + name + '\n')[1]?.split('\n      - ')[0];
  assert.ok(step, name + ' must exist');
  assert.doesNotMatch(step, /^\s*if:|continue-on-error:|\|\| true/m, name + ' must run and fail normally');
}
for (const script of ['verify-sql-migrations.mjs', 'verify-publish-e2e.mjs', 'verify-domain-rls.mjs', 'verify-bola-and-rls.mjs', 'verify-web-booking-receipts.mjs', 'verify-payment-reliability.mjs', 'verify-booking-notification-guard.mjs', 'verify-booking-email-security.mjs', 'verify-edge-functions.mjs', 'tests/bookingReceipts.test.ts']) {
  assert.ok(workflow.includes(script), script + ' must run in offline validation');
}
const hosted = workflow.split('      - name: Dry-run migrations against the preview database\n')[1];
assert.ok(hosted, 'hosted dry-run step must exist');
assert.match(hosted, /if: steps\.availability\.outputs\.enabled == 'true'/);
assert.doesNotMatch(hosted.split('\n      - ')[0], /continue-on-error:|\|\| true/);

// The hosted step must use a project-validated session pooler, retain dry-run,
// reject protected/foreign targets before the CLI, and propagate real failure.
const dryEnv = {
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'templateapp67-oss/studioflow',
  GITHUB_EVENT_NAME: 'pull_request', SUPABASE_PREVIEW_PROJECT_REF: 'a'.repeat(20),
  SUPABASE_ACCESS_TOKEN: 'fixture-token', SUPABASE_DB_PASSWORD: 'fixture @/#password',
};
const encodedPassword = encodeURIComponent(dryEnv.SUPABASE_DB_PASSWORD);
const fixtureUri = 'postgresql://postgres.' + dryEnv.SUPABASE_PREVIEW_PROJECT_REF + ':' + encodedPassword
  + '@aws-0-ap-south-1.pooler.supabase.com:5432/postgres';
let dryRuns = 0;
const logs = [];
const dryDeps = {
  discover: async input => {
    assert.deepEqual(input, { projectRef: dryEnv.SUPABASE_PREVIEW_PROJECT_REF,
      accessToken: dryEnv.SUPABASE_ACCESS_TOKEN, password: dryEnv.SUPABASE_DB_PASSWORD });
    return fixtureUri;
  },
  run: (file, args) => {
    ++dryRuns;
    assert.equal(file, 'supabase');
    assert.deepEqual(args, ['db', 'push', '--dry-run', '--remote=' + fixtureUri + '?sslmode=require']);
    return { status: 0, stdout: 'Target: ' + fixtureUri, stderr: dryEnv.SUPABASE_DB_PASSWORD };
  },
  log: line => logs.push(line),
};
await previewDryRun(dryEnv, dryDeps);
assert.equal(dryRuns, 1);
// The dedicated preview's owner-confirmed host needs no Management API call.
// The project ref is part of the username, the port is session mode, and
// the existing environment password is the only database credential used.
const reviewedRef = 'jocmdjrqdhesvbmrlnko';
const reviewedEnv = { ...dryEnv, SUPABASE_PREVIEW_PROJECT_REF: reviewedRef };
const reviewedUri = 'postgresql://postgres.' + reviewedRef + ':' + encodedPassword
  + '@aws-0-ap-south-1.pooler.supabase.com:5432/postgres';
const reviewedLogs = [];
let reviewedRuns = 0;
const reviewedDeps = {
  discover: () => assert.fail('reviewed preview does not require Management API discovery'),
  request: () => assert.fail('reviewed preview cannot call Management API'),
  run: (file, args) => {
    ++reviewedRuns;
    assert.equal(file, 'supabase');
    assert.deepEqual(args, ['db', 'push', '--dry-run', '--remote=' + reviewedUri + '?sslmode=require']);
    return { status: 0, stdout: 'Target: ' + reviewedUri, stderr: reviewedEnv.SUPABASE_DB_PASSWORD };
  },
  log: line => reviewedLogs.push(line),
};
await previewDryRun(reviewedEnv, reviewedDeps);
assert.equal(reviewedRuns, 1);
await previewDryRun({ ...reviewedEnv, SUPABASE_ACCESS_TOKEN: '' }, reviewedDeps);
assert.equal(reviewedRuns, 2, 'dedicated Preview dry-run must not require a Management API token');
assert.ok(reviewedLogs.some(line => line.includes('owner-confirmed IPv4 session pooler')));
for (const secret of [reviewedUri, encodedPassword, reviewedEnv.SUPABASE_DB_PASSWORD, reviewedEnv.SUPABASE_ACCESS_TOKEN]) {
  assert.ok(reviewedLogs.every(line => !line.includes(secret)));
}
await assert.rejects(previewDryRun(reviewedEnv, { ...reviewedDeps,
  run: () => ({ status: 1, stderr: 'database offline' }) }), /evidence is not passed/);
await assert.rejects(previewDryRun({ ...reviewedEnv, SUPABASE_DB_PASSWORD: '' }, {
  ...reviewedDeps, run: () => assert.fail('missing password must not reach CLI'),
}), /non-production preview/);
console.log('PASS: owner-confirmed pooler is pinned to the exact dedicated Preview; API is not called, failed dry-run blocks.');

assert.ok(logs.some(line => line.includes('dry-run passed')));
for (const secret of [fixtureUri, encodedPassword, dryEnv.SUPABASE_DB_PASSWORD, dryEnv.SUPABASE_ACCESS_TOKEN]) {
  assert.ok(logs.every(line => !line.includes(secret)), 'credentials must never appear in diagnostics');
}
for (const overrides of [
  { GITHUB_ACTIONS: 'false' }, { GITHUB_EVENT_NAME: 'schedule' }, { GITHUB_REPOSITORY: 'other/studioflow' },
  ...['zilwgiuiygqqardzutxi', 'nuwhwhlbhirzcrwzquzg', 'ckgrgnokgxgjxzfeoigg', 'nkcjuspxzuhfohghvoqx', 'invalid']
    .map(ref => ({ SUPABASE_PREVIEW_PROJECT_REF: ref })),
  { SUPABASE_DB_PASSWORD: '' }, { SUPABASE_ACCESS_TOKEN: '' },
]) {
  await assert.rejects(previewDryRun({ ...dryEnv, ...overrides }, {
    ...dryDeps, discover: () => assert.fail('unsafe input must not reach discovery'),
    run: () => assert.fail('unsafe input must not reach CLI'),
  }), /non-production preview/);
}
for (const uri of [
  fixtureUri.replace('postgres.' + 'a'.repeat(20), 'postgres.' + 'b'.repeat(20)),
  fixtureUri.replace(':5432/', ':6543/'),
  'postgresql://postgres:password@db.' + 'a'.repeat(20) + '.supabase.co:5432/postgres',
]) {
  await assert.rejects(previewDryRun(dryEnv, { ...dryDeps, discover: async () => uri,
    run: () => assert.fail('unsafe target must not reach CLI') }), /reviewed preview session pooler/);
}
await assert.rejects(previewDryRun(dryEnv, { ...dryDeps,
  run: () => ({ status: 1, stderr: 'connection failed' }) }), /evidence is not passed/);
await assert.rejects(previewDryRun(dryEnv, { ...dryDeps,
  run: () => ({ status: null, error: new Error('timeout') }) }), /evidence is not passed/);
// A restricted Management API token is not evidence of a successful dry-run.
// The original reviewed project-ref path may succeed on an IPv6-capable runner;
// its failure must still block the step. Never fallback for invalid discovery data.
const directLogs = [];
let directCount = 0;
const unavailableDeps = {
  request: async () => ({ ok: false, status: 403 }),
  run: (file, args) => {
    ++directCount;
    assert.equal(file, 'supabase');
    assert.deepEqual(args, ['db', 'push', '--dry-run', '--remote=' + dryEnv.SUPABASE_PREVIEW_PROJECT_REF,
      '--password', dryEnv.SUPABASE_DB_PASSWORD]);
    return { status: 0, stdout: 'direct passed' };
  },
  log: line => directLogs.push(line),
};
await previewDryRun(dryEnv, unavailableDeps);
assert.equal(directCount, 1);
assert.ok(directLogs.some(line => line.includes('HTTP 403')));
assert.ok(directLogs.some(line => line.includes('direct project-ref connection')));
await assert.rejects(previewDryRun(dryEnv, {
  ...unavailableDeps, run: () => ({ status: 1, stderr: 'IPv6 is not supported' }),
}), /evidence is not passed/);
await assert.rejects(previewDryRun(dryEnv, {
  ...unavailableDeps, request: async () => ({ ok: true, status: 200, json: async () => [] }),
  run: () => assert.fail('malformed/unvalidated pooler data must fail closed'),
}), /could not validate the response/);
console.log('PASS: API-unavailable direct fallback remains a real dry-run; invalid discovery and failed connections block.');
console.log('PASS: IPv4 session pooler dry-run is project-pinned, protects credentials and fails closed.');

const availabilityStep = workflow.split('      - name: Evaluate Supabase preview availability\n')[1]?.split('\n      - ')[0];
assert.ok(availabilityStep, 'availability step must exist');
const mappings = [
  ['SUPABASE_PREVIEW_PROJECT_REF', 'SUPABASE_PROJECT_REF', 'SUPABASE_PREVIEW_PROJECT_REF'],
  ['SUPABASE_PREVIEW_ACCESS_TOKEN', 'SUPABASE_ACCESS_TOKEN', 'SUPABASE_ACCESS_TOKEN'],
  ['SUPABASE_PREVIEW_DB_PASSWORD', 'SUPABASE_DB_PASSWORD', 'SUPABASE_DB_PASSWORD'],
];
for (const [availabilityKey, secret, hostedKey] of mappings) {
  const mappingLine = key => '          ' + key + ': $' + '{{ secrets.' + secret + ' }}';
  assert.ok(availabilityStep.split('\n').includes(mappingLine(availabilityKey)), 'availability step must map ' + secret);
  assert.ok(hosted.split('\n').includes(mappingLine(hostedKey)), 'hosted dry-run step must map ' + secret);
}

// Offline source contracts (migration history, release ledger, Edge Function
// boundaries) must always run, never gated on hosted preview availability.
const contractsIdx = workflow.indexOf('- name: Verify migration and Edge Function source contracts');
assert.ok(contractsIdx >= 0, 'offline Supabase source-contract step exists');
const contractsChunk = workflow.slice(contractsIdx, workflow.indexOf('- name:', contractsIdx + 10));
assert.match(contractsChunk, /node scripts\/verify-supabase-migration-history\.mjs/);
assert.doesNotMatch(contractsChunk, /^\s+if:/m, 'offline contracts must not be gated on hosted preview configuration');

const directory = mkdtempSync(join(tmpdir(), 'studioflow-preview-'));
const output = join(directory, 'output');
const summary = join(directory, 'summary');

function evaluateConfiguration(options) {
  writeFileSync(output, '');
  writeFileSync(summary, '');
  const result = spawnSync('bash', ['-c', availability.replace(/^ {10}/gm, '')], {
    env: { PATH: process.env.PATH, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, ...options },
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  return { status: result.status, output: readFileSync(output, 'utf8'), summary: readFileSync(summary, 'utf8') };
}

const ready = {
  SUPABASE_PREVIEW_ENABLED: 'true',
  SUPABASE_PREVIEW_PROJECT_REF: 'a'.repeat(20),
  SUPABASE_PREVIEW_ACCESS_TOKEN: 'fixture-token',
  SUPABASE_PREVIEW_DB_PASSWORD: 'fixture-password',
};

try {
  const disabled = evaluateConfiguration({});
  assert.equal(disabled.status, 0);
  assert.match(disabled.output, /^enabled=false$/m);
  assert.match(disabled.summary, /dry-run (?:unavailable|skipped)/);
  assert.match(disabled.summary, /offline validation/);
  assert.match(disabled.summary, /Environments → \*\*supabase-preview\*\*/);
  for (const [, secret] of mappings) assert.ok(disabled.summary.includes('- **' + secret + '**'));

  for (const field of Object.keys(ready).filter(key => key !== 'SUPABASE_PREVIEW_ENABLED')) {
    const missing = evaluateConfiguration({ ...ready, [field]: '' });
    assert.equal(missing.status, 0, field + ' must skip, not fail, when hosted validation is incompletely configured');
    assert.match(missing.output, /^enabled=false$/m);
    assert.match(missing.summary, /dry-run (?:unavailable|skipped)/);
    assert.match(missing.summary, /offline validation/);
    assert.doesNotMatch(missing.output, /enabled=true/);
  }

  const invalid = evaluateConfiguration({ ...ready, SUPABASE_PREVIEW_PROJECT_REF: 'https://example.test' });
  assert.equal(invalid.status, 0, 'an invalid project ref skips offline-only validation');
  assert.match(invalid.output, /^enabled=false$/m);
  assert.match(invalid.summary, /dry-run (?:unavailable|skipped)/);
  assert.doesNotMatch(invalid.output, /enabled=true/);

  for (const ref of ['zilwgiuiygqqardzutxi', 'nuwhwhlbhirzcrwzquzg', 'ckgrgnokgxgjxzfeoigg', 'nkcjuspxzuhfohghvoqx']) {
    const excluded = evaluateConfiguration({ ...ready, SUPABASE_PREVIEW_PROJECT_REF: ref });
    assert.equal(excluded.status, 0, `${ref} must select the offline-only path without attempting hosted access`);
    assert.match(excluded.output, /^enabled=false$/m);
    assert.ok(excluded.summary.includes('SKIPPED (NOT PASSED)'));
    assert.ok(excluded.summary.includes('protected production/staging project'));
    assert.match(excluded.summary, /offline validation/);
    assert.doesNotMatch(excluded.output, /enabled=true/);
  }

  const dedicated = evaluateConfiguration({ ...ready, SUPABASE_PREVIEW_PROJECT_REF: 'jocmdjrqdhesvbmrlnko', SUPABASE_PREVIEW_ACCESS_TOKEN: '' });
  assert.equal(dedicated.status, 0);
  assert.match(dedicated.output, /^enabled=false$/m, 'reviewed workflow requires its existing credential settings');
  assert.match(dedicated.summary, /SKIPPED \(NOT PASSED\)/);
  const dedicatedConfigured = evaluateConfiguration({ ...ready, SUPABASE_PREVIEW_PROJECT_REF: 'jocmdjrqdhesvbmrlnko' });
  assert.match(dedicatedConfigured.output, /^enabled=true$/m, 'configured dedicated Preview must execute hosted dry-run');
  const dedicatedMissingPassword = evaluateConfiguration({ ...ready, SUPABASE_PREVIEW_PROJECT_REF: 'jocmdjrqdhesvbmrlnko', SUPABASE_PREVIEW_ACCESS_TOKEN: '', SUPABASE_PREVIEW_DB_PASSWORD: '' });
  assert.match(dedicatedMissingPassword.output, /^enabled=false$/m);
  assert.match(dedicatedMissingPassword.summary, /SKIPPED \(NOT PASSED\)/);
  const configured = evaluateConfiguration(ready);
  assert.equal(configured.status, 0);
  assert.match(configured.output, /^enabled=true$/m);
  console.log('PASS: missing credentials and protected project refs select required offline-only validation; valid hosted credentials enable an additional automated dry-run.');
} finally {
  rmSync(directory, { force: true, recursive: true });
}

// Explicit manual Preview initialization: prove the shell guard rejects every
// wrong event, repo, branch, mode or project before invoking any CLI.
const init = workflow.split('      - name: Initialize dedicated registration Preview database\n')[1];
assert.ok(init, 'manual Preview initialization step exists');
assert.match(init, /if: github\.event_name == 'workflow_dispatch' && inputs\.preview_mode == 'initialize_studioflow_preview'/);
assert.match(workflow, /default: dry_run/);
const initShell = init.match(/run: \|\n((?: {10}[^\n]*\n|\n)+)/)?.[1]?.replace(/^ {10}/gm, '');
assert.ok(initShell);
const validInit = {
  GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REPOSITORY: 'templateapp67-oss/studioflow',
  GITHUB_REF: 'refs/heads/feat/openwa-registration-otp', PREVIEW_MODE: 'initialize_studioflow_preview',
  PREVIEW_AVAILABLE: 'true', SUPABASE_PREVIEW_PROJECT_REF: 'jocmdjrqdhesvbmrlnko',
  SUPABASE_ACCESS_TOKEN: 'fixture-token', SUPABASE_DB_PASSWORD: 'fixture-password', GITHUB_STEP_SUMMARY: '/dev/null',
};
function runInit(overrides = {}) {
  const stub = 'node() { printf "CLI %s\\n" "$*"; }\n';
  return spawnSync('bash', ['-c', stub + initShell], { env: { PATH: process.env.PATH, ...validInit, ...overrides }, encoding: 'utf8' });
}
for (const [key,value] of Object.entries({ GITHUB_EVENT_NAME:'pull_request', GITHUB_REPOSITORY:'other/studioflow', GITHUB_REF:'refs/heads/main', PREVIEW_MODE:'dry_run', PREVIEW_AVAILABLE:'false', SUPABASE_PREVIEW_PROJECT_REF:'zilwgiuiygqqardzutxi', SUPABASE_ACCESS_TOKEN:'', SUPABASE_DB_PASSWORD:'' })) {
  const result = runInit({ [key]: value });
  assert.notEqual(result.status,0,key+' guard must fail');
  assert.doesNotMatch(result.stdout,/CLI /,key+' must fail before mutation');
}
const initialized = runInit();
assert.equal(initialized.status,0);
assert.equal(initialized.stdout.split('CLI ').length-1,1);
assert.match(initialized.stdout,/CLI scripts\/initialize-registration-preview\.mjs/);
const plan = spawnSync(process.execPath, ['scripts/initialize-registration-preview.mjs','--plan'], { encoding: 'utf8' });
assert.equal(plan.status,0,plan.stderr);
assert.match(plan.stdout,/no stub/);
assert.match(plan.stdout,/Prerequisites before 20261121120000: 3 archived definitions\./,
  'legacy catalogue columns must exist before the domain RLS and column privacy migrations');
assert.match(plan.stdout,/Prerequisites before 20261203184000: 1 archived definitions\./, 'catalog-derived legacy payroll prerequisites precede the original payroll migration');
console.log('PASS: registration Preview initialization is explicit, exact-target and manual-only.');

const isolation = spawnSync(process.execPath, ['scripts/verify-preview-registration-isolation.mjs'], { encoding: 'utf8' });
assert.equal(isolation.status,0,isolation.stderr);
console.log(isolation.stdout.trim());

const writer = spawnSync(process.execPath, ['scripts/verify-registration-preview-writer.mjs'], { encoding: 'utf8' });
assert.equal(writer.status,0,writer.stderr);
console.log(writer.stdout.trim());
