import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { classifyCloudflareAuditGate } from './lib/cloudflare-deployment-gate.mjs';
import { waitForCloudflareWorkerHealth } from './cloudflare-worker-health.mjs';

const expectedSha = '27761bf3c41788550d6de9fa1ea3979941ba9c01';
const pending = JSON.parse(readFileSync('docs/integrations/release-pending-migrations.json', 'utf8'));
const history = JSON.parse(readFileSync('docs/integrations/restored-supabase-history.json', 'utf8'));
const observations = JSON.parse(readFileSync('docs/integrations/observed-production-migration-applications.json', 'utf8'));
const observedVersions = new Set(observations.migrations.map(item => item.version));
const ownerReviewVersions = [...new Set([
  ...(pending.migrations || [])
    .filter(item => item.status !== 'approved_pending_apply' || item.owner_review !== 'approved')
    .map(item => item.file.slice(0, 14)),
  ...(history.release_pending_migrations || [])
    .filter(item => item.status !== 'approved_pending_apply' || item.owner_review !== 'approved')
    .map(item => item.file.slice(0, 14)),
])].filter(version => !observedVersions.has(version)).sort();

const scenarios = [
  [{ repository: 'templateapp67-oss/studioflow', branch: 'main', productionRunConclusion: 'success', deployJobConclusion: 'skipped' }, 'pending'],
  [{ repository: 'templateapp67-oss/studioflow', branch: 'main', productionRunConclusion: 'failure', deployJobConclusion: 'skipped' }, 'pending'],
  [{ repository: 'templateapp67-oss/studioflow', branch: 'main', productionRunConclusion: 'failure', deployJobConclusion: 'failure', deployStepConclusion: 'failure' }, 'failure'],
  [{ repository: 'templateapp67-oss/studioflow', branch: 'main', productionRunConclusion: 'success', deployJobConclusion: 'success', deployStepConclusion: 'success' }, 'audit'],
  // Cloudflare Worker deployment completed but a later SEO step failed: still audit the live SHA.
  [{ repository: 'templateapp67-oss/studioflow', branch: 'main', productionRunConclusion: 'failure', deployJobConclusion: 'failure', deployStepConclusion: 'success' }, 'audit'],
  [{ repository: 'elsewhere/fork', branch: 'main', deployJobConclusion: 'success', deployStepConclusion: 'success' }, 'pending'],
];
for (const [input, expected] of scenarios) {
  assert.equal(classifyCloudflareAuditGate(input).decision, expected);
}

let calls = 0;
const success = await waitForCloudflareWorkerHealth({
  url: 'https://nexorasalon.online',
  expectedCommit: expectedSha,
  attempts: 3,
  intervalMs: 0,
  sleep: async () => {},
  fetchImpl: async () => {
    calls += 1;
    return calls === 1
      ? { status: 503, json: async () => ({}) }
      : { status: 200, json: async () => ({ status: 'ok', commit: expectedSha }) };
  },
});
assert.equal(success.attempt, 2);
assert.equal(success.commit, expectedSha);

let staleError = '';
try {
  await waitForCloudflareWorkerHealth({
    url: 'https://nexorasalon.online', expectedCommit: expectedSha,
    attempts: 2, intervalMs: 0, sleep: async () => {},
    fetchImpl: async () => ({ status: 200, json: async () => ({ status: 'ok', commit: 'old-release' }) }),
  });
} catch (error) { staleError = error.message; }
assert.match(staleError, /deployment mismatch/);
assert.match(staleError, /old-release/);
assert.match(staleError, new RegExp(expectedSha));

let unhealthyError = '';
try {
  await waitForCloudflareWorkerHealth({
    url: 'https://nexorasalon.online', expectedCommit: expectedSha,
    attempts: 1, intervalMs: 0, sleep: async () => {},
    fetchImpl: async () => ({ status: 503, json: async () => ({}) }),
  });
} catch (error) { unhealthyError = error.message; }
assert.match(unhealthyError, /health failed/);
assert.match(unhealthyError, /HTTP 503/);

// Exercise the same CLI migration-history parser used by Production and prove
// owner-review versions are separately surfaced, without connecting remotely.
const applied = new Set([
  ...history.applied_versions,
  ...(history.post_export_applied_versions || []).map(item => item.version),
  ...observedVersions,
]);
const versions = readdirSync('supabase/migrations')
  .filter(name => /^\d{14}_.+\.sql$/.test(name))
  .map(name => name.slice(0, 14))
  .sort();
const migrationList = [
  'LOCAL | REMOTE | TIME (UTC)',
  '------|--------|----------',
  ...versions.map(version => `\`${version}\` | ${applied.has(version) ? `\`${version}\`` : ''} | ${applied.has(version) ? '`2026-11-19 00:00:00`' : ''}`),
].join('\n');
const temp = mkdtempSync(join(tmpdir(), 'studioflow-pending-owner-review-'));
try {
  const outputPath = join(temp, 'github-output');
  const result = spawnSync(process.execPath, ['scripts/verify-supabase-migration-history.mjs'], {
    cwd: process.cwd(), encoding: 'utf8',
    env: { ...process.env, SUPABASE_MIGRATION_LIST_OUTPUT: migrationList, GITHUB_OUTPUT: outputPath },
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const pendingVersions = versions.filter(version => !applied.has(version));
  const outputLines = readFileSync(outputPath, 'utf8').split('\n');
  assert.ok(outputLines.includes(`pending_migrations=${pendingVersions.length}`));
  assert.ok(outputLines.includes(`pending_owner_review_count=${ownerReviewVersions.length}`));
  assert.ok(outputLines.includes(`pending_owner_review_versions=${ownerReviewVersions.join(',')}`));
  // An observation is not a substitute for remote evidence: if any recorded
  // application disappears from the CLI history, fail closed without outputs.
  for (const version of observedVersions) {
    const missing = migrationList.replace(
      `\`${version}\` | \`${version}\` | \`2026-11-19 00:00:00\``,
      `\`${version}\` |  | `,
    );
    assert.notEqual(missing, migrationList, 'observed version must exist in fixture');
    const rejectedPath = join(temp, 'rejected-' + version);
    const rejected = spawnSync(process.execPath, ['scripts/verify-supabase-migration-history.mjs'], {
      cwd: process.cwd(), encoding: 'utf8',
      env: { ...process.env, SUPABASE_MIGRATION_LIST_OUTPUT: missing, GITHUB_OUTPUT: rejectedPath },
    });
    assert.notEqual(rejected.status, 0, 'missing observed remote version must fail closed');
    assert.match(rejected.stderr || '', new RegExp(version));
    assert.equal(existsSync(rejectedPath), false, 'failed verification must not emit release outputs');
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}

const productionWorkflow = readFileSync('.github/workflows/production.yml', 'utf8');
assert.match(productionWorkflow, /Block production apply while owner-review migrations remain/);
assert.match(productionWorkflow, /PENDING_OWNER_REVIEW_COUNT > 0/);
assert.match(productionWorkflow, /No migration or Edge Function deployment will run/);
function productionStep(name) {
  const marker = `      - name: ${name}\n`;
  const start = productionWorkflow.indexOf(marker);
  assert.notEqual(start, -1, `missing production workflow step: ${name}`);
  const next = productionWorkflow.indexOf('\n      - name: ', start + marker.length);
  return productionWorkflow.slice(start, next === -1 ? productionWorkflow.length : next);
}
const genericEdgeDeploy = productionStep('Deploy reviewed Edge Functions (manual apply_and_deploy only)');
assert.doesNotMatch(genericEdgeDeploy, /studioflow-booking-emails|studioflow-email-retry|studioflow-payments/,
  'Phase 08 functions must stay excluded from the generic Edge Function redeploy list');
const paymentsDeploy = productionStep('Deploy changed StudioFlow payments Edge Function (manual apply_and_deploy only)');
assert.match(paymentsDeploy, /if: github\.event_name == 'workflow_dispatch' && inputs\.release_mode == 'apply_and_deploy'/);
assert.match(paymentsDeploy, /run: supabase functions deploy studioflow-payments/);
const paymentsHealth = productionStep('Verify deployed StudioFlow payments health (read-only)');
assert.match(paymentsHealth, /if: github\.event_name == 'workflow_dispatch' && inputs\.release_mode == 'apply_and_deploy'/);
assert.match(paymentsHealth, /node scripts\/production-studioflow-payments-health\.mjs/);
assert.ok(
  productionWorkflow.indexOf('Apply production migrations (manual apply_and_deploy only)')
    < productionWorkflow.indexOf('Deploy changed StudioFlow payments Edge Function (manual apply_and_deploy only)'),
  'payments Edge Function deploy must follow the approved migration apply');
assert.ok(
  productionWorkflow.indexOf('Deploy changed StudioFlow payments Edge Function (manual apply_and_deploy only)')
    < productionWorkflow.indexOf('Verify deployed StudioFlow payments health (read-only)'),
  'payments health must be checked after the dedicated function deploy');
console.log('PASS: release gates remain strict; Phase 08 functions stay excluded from the generic deploy list; studioflow-payments deploys only in the owner-approved apply_and_deploy path after migrations, then runs a read-only health check.');
