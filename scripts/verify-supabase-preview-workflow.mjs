import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const workflow = readFileSync('.github/workflows/supabase-preview.yml', 'utf8');
const availability = workflow.match(/id: availability[\s\S]*?run: \|\n((?: {10}[^\n]*\n|\n)+)/)?.[1];
assert.ok(availability, 'preview configuration step has a shell body');
assert.ok(workflow.includes('types: [opened, synchronize, reopened, ready_for_review]'),
  'the required Supabase Preview workflow must run when a PR is opened, updated, reopened or marked ready');
assert.ok(workflow.includes('name: Verify offline migration and Edge Function contracts'),
  'offline Supabase validation must run even when hosted preview credentials are unavailable');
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
assert.doesNotMatch(workflow, /supabase db pull\b/);
assert.match(workflow, /supabase db push --dry-run --remote="\$SUPABASE_PREVIEW_PROJECT_REF"/);
// Missing or invalid preview configuration must skip with a warning, never
// fail the job: no error annotations and no hard exits in the availability step.
assert.doesNotMatch(workflow, /::error::/);
assert.doesNotMatch(availability, /exit 1/);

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
  assert.match(disabled.summary, /(?:skipped|not configured)/i);

  for (const field of Object.keys(ready).filter(key => key !== 'SUPABASE_PREVIEW_ENABLED')) {
    const missing = evaluateConfiguration({ ...ready, [field]: '' });
    assert.equal(missing.status, 0, field + ' must skip, not fail, when hosted validation is incompletely configured');
    assert.match(missing.output, /^enabled=false$/m);
    assert.match(missing.summary, /(?:skipped|not configured)/i);
    assert.doesNotMatch(missing.output, /enabled=true/);
  }

  for (const ref of ['https://example.test', 'zilwgiuiygqqardzutxi', 'ckgrgnokgxgjxzfeoigg']) {
    const excluded = evaluateConfiguration({ ...ready, SUPABASE_PREVIEW_PROJECT_REF: ref });
    assert.equal(excluded.status, 0);
    assert.match(excluded.output, /^enabled=false$/m);
    assert.match(excluded.summary, /(?:skipped|not configured)/i);
    assert.doesNotMatch(excluded.output, /enabled=true/);
  }

  const configured = evaluateConfiguration(ready);
  assert.equal(configured.status, 0);
  assert.match(configured.output, /^enabled=true$/m);
  console.log('PASS: disabled or incompletely configured hosted previews skip with a warning; fully configured previews require a separate valid project and a dry-run.');
} finally {
  rmSync(directory, { force: true, recursive: true });
}
