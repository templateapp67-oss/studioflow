import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const workflow = readFileSync('.github/workflows/supabase-preview.yml', 'utf8').replace(/\r\n/g, '\n');
const availability = workflow.match(/id: availability[\s\S]*?run: \|\n((?: {10}[^\n]*\n|\n)+)/)?.[1];
assert.match(workflow, /environment: supabase-preview/, 'hosted preview job must load the dedicated non-production Supabase preview environment');
assert.match(workflow, /SUPABASE_PREVIEW_PROJECT_REF: \$\{\{ secrets\.SUPABASE_PROJECT_REF \}\}/, 'preview project ref must map from the environment secret');
assert.match(workflow, /SUPABASE_PREVIEW_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/, 'preview access token must map from the environment secret');
assert.match(workflow, /SUPABASE_PREVIEW_DB_PASSWORD: \$\{\{ secrets\.SUPABASE_DB_PASSWORD \}\}/, 'preview database password must map from the environment secret');
assert.ok(availability, 'preview configuration step has a shell body');
assert.doesNotMatch(workflow, /supabase db pull\b/);
assert.match(workflow, /supabase db push --dry-run --remote="\$SUPABASE_PREVIEW_PROJECT_REF"/);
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
assert.match(hosted, /if: steps\.availability\.outputs\.enabled == 'true'/);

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
    assert.equal(excluded.status, 0, `${ref} must select the offline-only path without attempting hosted access`);
    assert.match(excluded.output, /^enabled=false$/m);
    assert.ok(excluded.summary.includes('SKIPPED (NOT PASSED)'));
    assert.ok(excluded.summary.includes('protected production/staging project'));
    assert.match(excluded.summary, /offline validation/);
    assert.doesNotMatch(excluded.output, /enabled=true/);
  }

  const configured = evaluateConfiguration(ready);
  assert.equal(configured.status, 0);
  assert.match(configured.output, /^enabled=true$/m);
  console.log('PASS: missing credentials and protected project refs select required offline-only validation; valid hosted credentials enable only an additional dry-run.');
} finally {
  rmSync(directory, { force: true, recursive: true });
}
