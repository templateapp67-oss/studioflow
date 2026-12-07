import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const prWorkflow = readFileSync('.github/workflows/supabase-preview.yml', 'utf8');
const hostedWorkflow = readFileSync('.github/workflows/supabase-hosted-preview.yml', 'utf8');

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
} finally {
  rmSync(directory, { force: true, recursive: true });
}
