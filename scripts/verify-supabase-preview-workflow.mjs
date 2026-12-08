import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const prWorkflow = readFileSync('.github/workflows/supabase-preview.yml', 'utf8');
const hostedWorkflow = readFileSync('.github/workflows/supabase-hosted-preview.yml', 'utf8');
const workflow = readFileSync('.github/workflows/supabase-preview.yml', 'utf8');
const availability = workflow.match(/id: availability[\s\S]*?run: \|\n((?: {10}[^\n]*\n|\n)+)/)?.[1];
assert.ok(availability, 'preview configuration step has a shell body');
assert.doesNotMatch(workflow, /supabase db pull\b/);
assert.match(workflow, /supabase db push --dry-run --remote="\$SUPABASE_PREVIEW_PROJECT_REF"/);
// Missing credentials select offline validation. Complete but unsafe
// hosted configuration must fail closed, and hosted tests stay conditional.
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
assert.match(hosted, /if: steps\.availability\.outputs\.enabled == 'true'/);

// Offline source contracts (migration history, release ledger, Edge Function
// boundaries) must always run, never gated on hosted preview availability.
const contractsIdx = workflow.indexOf('- name: Verify migration and Edge Function source contracts');
assert.ok(contractsIdx >= 0, 'offline Supabase source-contract step exists');
const contractsChunk = workflow.slice(contractsIdx, workflow.indexOf('- name:', contractsIdx + 10));
assert.match(contractsChunk, /node scripts\/verify-supabase-migration-history\.mjs/);
assert.doesNotMatch(contractsChunk, /^\s+if:/m, 'offline contracts must not be gated on hosted preview configuration');

assert.match(prWorkflow, /^on:\n  pull_request:/m, 'PR workflow trigger exists');
assert.match(prWorkflow, /types: \[opened, synchronize, reopened, ready_for_review\]/,
  'Supabase validation runs for new and updated PRs');
assert.match(prWorkflow, /name: Supabase offline migration contracts/,
  'offline migration and Edge Function contract job exists');
assert.match(prWorkflow, /name: Verify offline migration and Edge Function contracts/,
  'offline migration contracts are executed');
for (const name of [
  'verify-supabase-migration-history.mjs',
  'verify-whatsapp-release-plan.mjs',
  'verify-edge-functions.mjs',
  'verify-sql-migrations.mjs',
  'verify-publish-e2e.mjs',
]) {
  assert.ok(prWorkflow.includes('node scripts/' + name), name + ' runs in the PR workflow');
}
assert.match(prWorkflow, /name: Booking migration and lifecycle Postgres fixture validation/,
  'isolated booking migration validation job exists');
assert.match(prWorkflow, /node --import tsx --test tests\/nexoraBookingIdentifiers\.test\.mjs/,
  'the exact Phase 02 migrations and lifecycle are exercised against the isolated Postgres-compatible fixture');
assert.match(prWorkflow, /Postgres-compatible PGlite fixture/,
  'the validation summary accurately identifies the isolated database engine');
assert.doesNotMatch(prWorkflow, /supabase db (?:start|reset)|supabase migration list --local/,
  'PR validation does not replay unrelated legacy migrations against an incomplete reset baseline');
assert.doesNotMatch(prWorkflow, /supabase db push --dry-run --remote=/,
  'PR workflow never connects to a remote project');
assert.doesNotMatch(prWorkflow, /secrets\.SUPABASE_(?:PREVIEW_)?(?:ACCESS_TOKEN|DB_PASSWORD|PROJECT_REF)/,
  'PR workflow does not need hosted credentials');

assert.match(hostedWorkflow, /^on:\n  workflow_dispatch:/m,
  'hosted dry-run is an explicit manual workflow');
assert.match(hostedWorkflow, /secret_scope:[\s\S]*?repository[\s\S]*?environment/,
  'manual workflow requires the user to choose where existing secrets are stored');
assert.match(hostedWorkflow, /environment:\n      name: \$\{\{ inputs\.environment_name \}\}/,
  'environment secrets are read only from the selected exact Environment');
assert.match(hostedWorkflow, /supabase db push --dry-run --remote=/,
  'hosted workflow performs a real remote dry-run after validation');
assert.match(hostedWorkflow, /zilwgiuiygqqardzutxi\|ckgrgnokgxgjxzfeoigg\|gsahfgwhhpjwtpmhozkm/g,
  'both hosted credential scopes reject production and unrelated Supabase projects');
assert.doesNotMatch(hostedWorkflow, /secrets\.SUPABASE_ACCESS_TOKEN|secrets\.SUPABASE_DB_PASSWORD|secrets\.SUPABASE_PROJECT_REF/,
  'hosted workflow never reads unscoped production secret names');

function extractRunBody(source, stepName) {
  const marker = '- name: ' + stepName;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, 'workflow step exists: ' + stepName);
  const runMarker = '        run: |\n';
  const runAt = source.indexOf(runMarker, start);
  assert.notEqual(runAt, -1, 'workflow step has a shell body: ' + stepName);
  const bodyStart = runAt + runMarker.length;
  const rest = source.slice(bodyStart);
  const lines = rest.split('\n');
  const body = [];
  for (const line of lines) {
    if (line.trim() === '') {
      body.push('');
      continue;
    }
    // Stop at the next YAML sibling (including the next job), not only at
    // another list item. This also supports a final step in a job.
    if (!line.startsWith('          ')) break;
    body.push(line.slice(10));
  }
  return body.join('\n');
}

const directory = mkdtempSync(join(tmpdir(), 'studioflow-preview-workflow-'));
const output = join(directory, 'output');
const summary = join(directory, 'summary');
function evaluate(body, options = {}) {
  writeFileSync(output, '');
  writeFileSync(summary, '');
  const result = spawnSync('bash', ['-euo', 'pipefail', '-c', body], {
    env: { PATH: process.env.PATH, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, ...options },
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  return {
    status: result.status,
    output: readFileSync(output, 'utf8'),
    summary: readFileSync(summary, 'utf8'),
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

const valid = {
  SUPABASE_PREVIEW_PROJECT_REF: 'a'.repeat(20),
  SUPABASE_PREVIEW_ACCESS_TOKEN: 'fixture-token',
  SUPABASE_PREVIEW_DB_PASSWORD: 'fixture-password',
};
try {
  const repoGuard = extractRunBody(hostedWorkflow, 'Validate existing preview-only repository secrets');
  const envGuard = extractRunBody(hostedWorkflow, 'Validate existing preview-only Environment secrets');
  for (const [label, guard] of [['repository', repoGuard], ['Environment', envGuard]]) {
    const missing = evaluate(guard, { ...valid, SUPABASE_PREVIEW_ACCESS_TOKEN: '' });
    assert.notEqual(missing.status, 0, label + ' scope fails closed when a preview secret is missing');
    assert.doesNotMatch(missing.stdout + missing.stderr, /fixture-password|fixture-token/,
      label + ' scope never prints credential values');

    const invalid = evaluate(guard, { ...valid, SUPABASE_PREVIEW_PROJECT_REF: 'not-a-valid-ref' });
    assert.notEqual(invalid.status, 0, label + ' scope rejects invalid project references');

    for (const ref of ['zilwgiuiygqqardzutxi', 'ckgrgnokgxgjxzfeoigg', 'gsahfgwhhpjwtpmhozkm']) {
      const forbidden = evaluate(guard, { ...valid, SUPABASE_PREVIEW_PROJECT_REF: ref });
      assert.notEqual(forbidden.status, 0, label + ' scope rejects protected project ' + ref);
      assert.match(forbidden.stdout + forbidden.stderr, /forbidden/,
        label + ' scope explains that the project is forbidden');
    }

    const ready = evaluate(guard, valid);
    assert.equal(ready.status, 0, label + ' scope accepts a valid isolated preview configuration');
  }

  const inputGuard = extractRunBody(hostedWorkflow, 'Validate selected credential scope');
  const missingEnvironment = evaluate(inputGuard, {
    SECRET_SCOPE: 'environment',
    ENVIRONMENT_NAME: '',
  });
  assert.notEqual(missingEnvironment.status, 0, 'Environment scope requires an exact existing Environment name');

  console.log('PASS: PR Supabase workflow is local-only; hosted dry-run validates existing scopes and rejects production/unrelated refs without exposing secret values.');
  const disabled = evaluateConfiguration({});
  assert.equal(disabled.status, 0);
  assert.match(disabled.output, /^enabled=false$/m);
  assert.match(disabled.summary, /dry-run (?:unavailable|skipped)/);
  assert.match(disabled.summary, /offline validation/);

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

  for (const ref of ['zilwgiuiygqqardzutxi', 'ckgrgnokgxgjxzfeoigg', 'nkcjuspxzuhfohghvoqx']) {
    const excluded = evaluateConfiguration({ ...ready, SUPABASE_PREVIEW_PROJECT_REF: ref });
    assert.equal(excluded.status, 1, `${ref} must fail closed`);
    assert.doesNotMatch(excluded.output, /enabled=true/);
  }

  const configured = evaluateConfiguration(ready);
  assert.equal(configured.status, 0);
  assert.match(configured.output, /^enabled=true$/m);
  console.log('PASS: missing credentials select required offline validation; unsafe hosted configuration fails closed; valid hosted credentials enable only an additional dry-run.');
} finally {
  rmSync(directory, { force: true, recursive: true });
}
