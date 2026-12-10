// Synthetic check-run fixtures for the Phase 05 release gate.
//
// The gate is the only thing standing between an unreviewed/broken revision and
// `main`, so its decision table is tested directly instead of being trusted.
// Every scenario here is offline and deterministic; `scripts/verify-release-gate.mjs`
// runs them as part of suite discovery, and `node scripts/release-gate.mjs
// --self-test` runs them from CI without any fixtures on disk.
import assert from 'node:assert/strict';
import { evaluateGate } from './release-gate.mjs';
import { GATE_CONFIG, REQUIRED_CHECKS } from './release-checks.mjs';

export const SHA = 'a'.repeat(40);
const OLD_SHA = 'b'.repeat(40);

const requiredNames = REQUIRED_CHECKS
  .filter((entry) => entry.classification === 'required' && !entry.selfEvaluating)
  .map((entry) => entry.name);

/**
 * Builds observations for every required check, all successful by default.
 * `conclusions` maps a check name to a conclusion (or to a full override).
 * `omit` removes a check entirely, which is the "missing" case.
 */
export function fixture({ sha = SHA, conclusions = {}, omit = [], apps = {}, pr = {}, changedFiles = [], extraRuns = [] } = {}) {
  const checkRuns = [];
  // A conclusion implies the check exists, even for conditional checks that the
  // default fixture does not create.
  const created = [...new Set([...requiredNames, ...Object.keys(conclusions)])];
  for (const name of created) {
    if (omit.includes(name)) continue;
    const override = typeof conclusions[name] === 'object' ? conclusions[name] : null;
    checkRuns.push({
      id: checkRuns.length + 1000,
      name,
      status: override?.status || 'completed',
      conclusion: override ? override.conclusion : (conclusions[name] ?? 'success'),
      head_sha: override?.head_sha || sha,
      started_at: override?.started_at || '2026-12-10T10:00:00Z',
      completed_at: override?.completed_at || '2026-12-10T10:12:00Z',
      details_url: `https://github.com/templateapp67-oss/studioflow/runs/${1000 + checkRuns.length}`,
      app: { slug: apps[name] || 'github-actions' },
    });
  }
  checkRuns.push(...extraRuns);
  return {
    sha,
    event: 'pull_request',
    checkRuns,
    changedFiles,
    pullRequest: { number: 308, headSha: sha, fromFork: false, labels: [], ...pr },
    notes: [],
  };
}

const scenario = (label, observations, expectation) => ({ label, observations, expectation });
const statusOf = (report, name) => report.checks.find((check) => check.name === name)?.status;

export const SCENARIOS = [
  scenario('every required check succeeded', fixture(), {
    verdict: 'PASS', expect: (report) => {
      assert.equal(report.counts.PASSED, requiredNames.length, 'every required check is PASSED');
      assert.equal(report.blockers.length, 0);
    },
  }),
  scenario('a required check failed', fixture({ conclusions: { 'Render exact-commit local browser and health': 'failure' } }), {
    verdict: 'BLOCK', expect: (report) => {
      assert.equal(statusOf(report, 'Render exact-commit local browser and health'), 'FAILED');
      assert.equal(report.blockers[0].name, 'Render exact-commit local browser and health');
    },
  }),
  scenario('a required check is missing', fixture({ omit: ['Gitleaks secret detection'] }), {
    verdict: 'BLOCK', expect: (report) => {
      assert.equal(statusOf(report, 'Gitleaks secret detection'), 'MISSING');
      assert.equal(report.blockers.length, 1);
    },
  }),
  scenario('a required check was cancelled', fixture({ conclusions: { 'Semgrep SAST': 'cancelled' } }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'Semgrep SAST'), 'CANCELLED'),
  }),
  scenario('a required check timed out', fixture({ conclusions: { 'PostgreSQL booking concurrency': 'timed_out' } }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'PostgreSQL booking concurrency'), 'TIMED_OUT'),
  }),
  scenario('a required check is still running', fixture({
    conclusions: { 'Lint, typecheck, test and build': { status: 'in_progress', conclusion: null } },
  }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'Lint, typecheck, test and build'), 'PENDING'),
  }),
  scenario('a required check was skipped without a documented reason', fixture({ conclusions: { 'Supabase Preview': 'skipped' } }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'Supabase Preview'), 'SKIPPED_UNEXPECTED'),
  }),
  scenario('a fork pull request legitimately skips the browser journey', fixture({
    conclusions: { 'Render exact-commit local browser and health': 'skipped' },
    pr: { fromFork: true },
  }), {
    verdict: 'PASS', expect: (report) => {
      assert.equal(statusOf(report, 'Render exact-commit local browser and health'), 'SKIPPED_ALLOWED_FORK');
      assert.ok(report.warnings.some((warning) => warning.kind === 'skip'));
    },
  }),
  scenario('a non-allow-listed check skips and blocks even on a fork', fixture({
    conclusions: { 'Semgrep SAST': 'skipped' },
    pr: { fromFork: true },
  }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'Semgrep SAST'), 'SKIPPED_UNEXPECTED'),
  }),
  scenario('a check belongs to an older revision', fixture({
    conclusions: { 'render-bun': { head_sha: OLD_SHA, conclusion: 'success' } },
  }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'render-bun'), 'STALE_REVISION'),
  }),
  scenario('a success is reported by an untrusted app', fixture({ apps: { 'Semgrep SAST': 'some-random-app' } }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'Semgrep SAST'), 'UNTRUSTED_PRODUCER'),
  }),
  scenario('an older success cannot mask a newer failure', fixture({
    extraRuns: [{
      id: 999_999,
      name: 'Render required build and regression',
      status: 'completed',
      conclusion: 'failure',
      head_sha: SHA,
      started_at: '2026-12-10T11:00:00Z',
      completed_at: '2026-12-10T11:20:00Z',
      app: { slug: 'github-actions' },
    }],
  }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'Render required build and regression'), 'FAILED'),
  }),
  scenario('the pull request edits the gate definition', fixture({ changedFiles: ['.github/workflows/ci.yml'] }), {
    verdict: 'BLOCK', expect: (report) => {
      assert.equal(report.tamperGuard.blocked, true);
      assert.ok(report.blockers.some((blocker) => blocker.status === 'GATE_FILES_MODIFIED'));
    },
  }),
  scenario('the pull request edits the gate definition with review acknowledgement', fixture({
    changedFiles: ['.github/workflows/ci.yml'],
    pr: { labels: [GATE_CONFIG.overrideLabel] },
  }), {
    verdict: 'PASS', expect: (report) => {
      assert.equal(report.tamperGuard.blocked, false);
      assert.ok(report.warnings.some((warning) => warning.kind === 'tamper-acknowledged'));
    },
  }),
  scenario('an unrelated source change is not a tamper signal', fixture({ changedFiles: ['src/App.tsx'] }), {
    verdict: 'PASS', expect: (report) => assert.deepEqual(report.tamperGuard.files, []),
  }),
  scenario('post-merge production checks are excluded instead of awaited', fixture({ omit: ['Deploy to Render', 'Render exact-commit live browser and health'] }), {
    verdict: 'PASS', expect: (report) => {
      assert.equal(statusOf(report, 'Deploy to Render'), 'NOT_APPLICABLE_PRE_MERGE');
      assert.equal(statusOf(report, 'Render exact-commit live browser and health'), 'NOT_APPLICABLE_PRE_MERGE');
    },
  }),
  scenario('a path-filtered workflow is not required when its paths did not change', fixture({
    omit: ['TypeScript, build and offline verification suite'],
    changedFiles: ['docs/README.md'],
  }), {
    verdict: 'PASS', expect: (report) => {
      const check = report.checks.find((entry) => entry.name === 'TypeScript, build and offline verification suite');
      assert.equal(check.status, 'NOT_TRIGGERED_BY_PATHS');
      assert.equal(check.blocking, false);
    },
  }),
  scenario('a path-filtered workflow is required when its paths changed', fixture({
    omit: ['TypeScript, build and offline verification suite'],
    changedFiles: ['src/AppRouter.tsx'],
  }), {
    verdict: 'BLOCK', expect: (report) => {
      const check = report.checks.find((entry) => entry.name === 'TypeScript, build and offline verification suite');
      assert.equal(check.status, 'MISSING');
      assert.equal(check.blocking, true);
    },
  }),
  scenario('a path-filtered workflow is required when a nested path filter matches', fixture({
    omit: ['TypeScript, build and offline verification suite'],
    changedFiles: ['scripts/verify-nexora-jaipur-competition.mjs'],
  }), {
    verdict: 'BLOCK', expect: (report) => {
      assert.equal(report.checks.find((entry) => entry.name === 'TypeScript, build and offline verification suite').status, 'MISSING');
    },
  }),
  scenario('a red path-filtered check still blocks even when its paths did not change', fixture({
    conclusions: { 'TypeScript, build and offline verification suite': 'failure' },
    changedFiles: ['docs/README.md'],
  }), {
    verdict: 'BLOCK', expect: (report) => {
      assert.equal(report.checks.find((entry) => entry.name === 'TypeScript, build and offline verification suite').status, 'FAILED');
    },
  }),
  scenario('the scheduled full matrix is not required for a pull request', fixture({ omit: ['Full QA matrix (scheduled or manual)'] }), {
    verdict: 'PASS', expect: (report) => assert.equal(statusOf(report, 'Full QA matrix (scheduled or manual)'), 'NOT_REQUIRED_FOR_EVENT'),
  }),
  scenario('a disabled workflow is reported but does not block', fixture({ omit: ['Deploy preview'] }), {
    verdict: 'PASS', expect: (report) => {
      assert.equal(statusOf(report, 'Deploy preview'), 'DECLARED_DISABLED');
      assert.ok(report.warnings.some((warning) => warning.kind === 'declared-disabled'));
    },
  }),
  scenario('a skipped third-party check is not merge evidence', fixture({
    extraRuns: [{
      id: 4242,
      name: 'Supabase Preview',
      status: 'completed',
      conclusion: 'skipped',
      head_sha: SHA,
      started_at: '2026-12-10T10:30:00Z',
      completed_at: '2026-12-10T10:31:00Z',
      app: { slug: 'supabase' },
    }],
  }), {
    verdict: 'PASS', expect: (report) => {
      assert.equal(statusOf(report, 'Supabase Preview'), 'PASSED');
      assert.ok(report.checks.some((check) => check.classification === 'third-party' && check.status === 'OBSERVED_SKIPPED'));
    },
  }),
  scenario('the evaluated revision is not the pull request head', fixture({ pr: { headSha: OLD_SHA } }), {
    verdict: 'BLOCK', expect: (report) => assert.ok(report.blockers.some((blocker) => blocker.status === 'STALE_PULL_REQUEST_HEAD')),
  }),
];

export function runSelfTest() {
  let passed = 0;
  for (const { label, observations, expectation } of SCENARIOS) {
    const report = evaluateGate(observations, GATE_CONFIG);
    assert.equal(report.verdict, expectation.verdict, `${label}: expected ${expectation.verdict}, received ${report.verdict}`);
    expectation.expect(report);
    passed += 1;
    console.log(`PASS: ${label} -> ${report.verdict}`);
  }
  return passed;
}

// The offline-substitution rule needs a workflow that only proves offline
// behaviour to be declared as hosted evidence, which the shipped manifest never
// does. The fixture builds that misconfiguration explicitly, proving the gate
// refuses it rather than trusting a green name.
export function offlineSubstitutionScenario() {
  const config = {
    ...GATE_CONFIG,
    checks: [{
      name: 'Render exact-commit live browser and health',
      workflow: 'CI',
      workflowFile: '.github/workflows/ci.yml',
      job: 'check',
      classification: 'required',
      evidence: 'hosted',
      timeoutMinutes: 10,
    }],
  };
  const observations = {
    sha: SHA,
    event: 'pull_request',
    changedFiles: [],
    pullRequest: { number: 308, headSha: SHA, fromFork: false, labels: [] },
    checkRuns: [{
      id: 1,
      name: 'Render exact-commit live browser and health',
      status: 'completed',
      conclusion: 'success',
      head_sha: SHA,
      started_at: '2026-12-10T10:00:00Z',
      completed_at: '2026-12-10T10:05:00Z',
      app: { slug: 'github-actions' },
    }],
    notes: [],
  };
  return evaluateGate(observations, config);
}

if (process.argv[1]?.endsWith('release-gate-fixtures.mjs')) {
  const passed = runSelfTest();
  const substitution = offlineSubstitutionScenario();
  assert.equal(substitution.verdict, 'BLOCK', 'offline evidence must not satisfy a hosted requirement');
  assert.equal(substitution.checks[0].status, 'EVIDENCE_KIND_MISMATCH');
  console.log(`PASS: offline validation cannot substitute for hosted evidence -> ${substitution.checks[0].status}`);
  console.log(`\n${passed + 1} release-gate fixture scenarios passed.`);
}

/** Exercises the path-filter matcher directly (exported for the verify suite). */
export function assertPathMatcher() {
  const { pathMatches } = require_pathMatcher();
  assert.equal(pathMatches('src/AppRouter.tsx', 'src/AppRouter.tsx'), true);
  assert.equal(pathMatches('src/AppRouter.tsx', 'src/AppRouter.tsx.bak'), false);
  assert.equal(pathMatches('scripts/*.mjs', 'scripts/verify-release-gate.mjs'), true);
  assert.equal(pathMatches('scripts/*.mjs', 'scripts/lib/release-gate.mjs'), false);
  assert.equal(pathMatches('.github/workflows/*.yml', '.github/workflows/ci.yml'), true);
  assert.equal(pathMatches('.github/workflows/*.yml', '.github/workflows/nested/ci.yml'), false);
  assert.equal(pathMatches('docs/**', 'docs/qa/nexora-stabilization/05-required-checks.md'), true);
  assert.equal(pathMatches('docs/**', 'docsx/a.md'), false);
  assert.equal(pathMatches('src/**/*.ts', 'src/lib/nexoraEcosystemSeo.ts'), true);
  assert.equal(pathMatches('src/**/*.ts', 'src/app.ts'), true);
  assert.equal(pathMatches('**/*.md', 'README.md'), true);
  assert.equal(pathMatches('scripts/*.mjs', 'scripts/a.b.mjs'), true);
  assert.equal(pathMatches('scripts/*.mjs', 'scripts/axbmjs'), false);
  assert.equal(pathMatches('scripts/*.mjs', 'scripts/a/b.mjs'), false);
  return 14;
}

import { pathMatches as pathMatchesFn } from './release-gate.mjs';
function require_pathMatcher() {
  return { pathMatches: pathMatchesFn };
}
