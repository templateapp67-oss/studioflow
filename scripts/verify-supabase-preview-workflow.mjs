import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const workflow = readFileSync('.github/workflows/supabase-preview.yml', 'utf8');
const guard = workflow.match(/id: availability[\s\S]*?run: \|\n((?: {10}[^\n]*\n|\n)+)/)?.[1];
assert.ok(guard, 'hosted preview secret and project guard shell body exists');
assert.ok(workflow.includes('types: [opened, synchronize, reopened, ready_for_review]'),
  'Supabase Preview must run on opened, updated, reopened and ready PRs');
assert.ok(workflow.includes('name: Verify offline migration and Edge Function contracts'),
  'offline Supabase validation always runs');
assert.ok(workflow.includes('environment:\n      name: ' + '$' + '{{ vars.SUPABASE_PREVIEW_ENVIRONMENT }}'),
  'hosted dry-run must bind the Environment that already contains preview secrets');
assert.ok(workflow.includes("vars.SUPABASE_PREVIEW_ENVIRONMENT != ''"),
  'hosted dry-run is gated until an existing Environment name is provided');
assert.doesNotMatch(workflow, /environment:\n      name: production-db/,
  'preview credentials must not be read from production-db by assumption');
assert.doesNotMatch(workflow, /secrets\.SUPABASE_ACCESS_TOKEN|secrets\.SUPABASE_DB_PASSWORD|secrets\.SUPABASE_PROJECT_REF/,
  'preview workflow must not reference production secret names');
for (const script of [
  'verify-supabase-migration-history.mjs',
  'verify-whatsapp-release-plan.mjs',
  'verify-edge-functions.mjs',
  'verify-sql-migrations.mjs',
  'verify-publish-e2e.mjs',
]) {
  assert.ok(workflow.includes('node scripts/' + script),
    script + ' must run in the unconditional offline preview step');
}
assert.match(workflow, /supabase db push --dry-run --remote="\$SUPABASE_PREVIEW_PROJECT_REF"/);
assert.match(guard, /SUPABASE_PREVIEW_PROJECT_REF SUPABASE_PREVIEW_ACCESS_TOKEN SUPABASE_PREVIEW_DB_PASSWORD/);
assert.match(guard, /zilwgiuiygqqardzutxi\|ckgrgnokgxgjxzfeoigg/);
assert.match(guard, /echo "::error::/);

const directory = mkdtempSync(join(tmpdir(), 'studioflow-preview-'));
const output = join(directory, 'output');
const summary = join(directory, 'summary');
function evaluate(options) {
  writeFileSync(output, '');
  writeFileSync(summary, '');
  const result = spawnSync('bash', ['-c', guard.replace(/^ {10}/gm, '')], {
    env: { PATH: process.env.PATH, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, ...options },
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  return { status: result.status, output: readFileSync(output, 'utf8'), stdout: result.stdout, stderr: result.stderr };
}
const valid = {
  SUPABASE_PREVIEW_PROJECT_REF: 'a'.repeat(20),
  SUPABASE_PREVIEW_ACCESS_TOKEN: 'fixture-token',
  SUPABASE_PREVIEW_DB_PASSWORD: 'fixture-password',
};
try {
  const missing = evaluate({ ...valid, SUPABASE_PREVIEW_ACCESS_TOKEN: '' });
  assert.equal(missing.status, 1, 'missing secret in selected Environment must fail hosted dry-run');
  assert.match(missing.stdout + missing.stderr, /does not expose/);
  assert.doesNotMatch(missing.stdout + missing.stderr, /fixture-password|fixture-token/);
  for (const ref of ['zilwgiuiygqqardzutxi', 'ckgrgnokgxgjxzfeoigg']) {
    const production = evaluate({ ...valid, SUPABASE_PREVIEW_PROJECT_REF: ref });
    assert.equal(production.status, 1);
    assert.match(production.stdout + production.stderr, /Production Supabase project references are forbidden/);
  }
  const invalid = evaluate({ ...valid, SUPABASE_PREVIEW_PROJECT_REF: 'https://example.test' });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stdout + invalid.stderr, /20-character Supabase ref/);
  const ready = evaluate(valid);
  assert.equal(ready.status, 0);
  assert.match(ready.output, /^configured=true$/m);
  console.log('PASS: hosted dry-run reads existing secrets from the selected Environment, rejects production refs and does not print credential values.');
} finally {
  rmSync(directory, { force: true, recursive: true });
}
