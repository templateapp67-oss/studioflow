// Synthetic check-run fixtures for the Phase 05 release gate.
//
// The gate is the only thing standing between an unreviewed/broken revision and
// `main`, so its decision table is tested directly instead of being trusted.
// Every scenario here is offline and deterministic; `scripts/verify-release-gate.mjs`
// runs them as part of suite discovery, and `node scripts/release-gate.mjs
// --self-test` runs them from CI without any fixtures on disk.
import assert from 'node:assert/strict';
import { annotationsFor, evaluateGate, exitCodeFor, selectChangedFilesPull } from './release-gate.mjs';
import { GATE_CONFIG, REQUIRED_CHECKS } from './release-checks.mjs';

export const SHA = 'a'.repeat(40);
const OLD_SHA = 'b'.repeat(40);

const pullRequestCheckNames = REQUIRED_CHECKS
  .filter((entry) => !entry.selfEvaluating && (
    entry.classification === 'required'
    || (entry.classification === 'conditional' && entry.events?.includes('pull_request'))
  ))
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
  const created = [...new Set([...pullRequestCheckNames, ...Object.keys(conclusions)])];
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

/**
 * Branch mode: the revision exists but no pull request proposes it (a push to
 * `main`, a `workflow_run` on the default branch). Same check runs, no merge to
 * gate.
 */
export function branchFixture(options = {}) {
  const observations = fixture(options);
  return { ...observations, mode: 'branch', pullRequest: null, event: 'workflow_run' };
}

const scenario = (label, observations, expectation) => ({ label, observations, expectation });
const statusOf = (report, name) => report.checks.find((check) => check.name === name)?.status;

export const SCENARIOS = [
  scenario('every required check succeeded', fixture(), {
    verdict: 'PASS', expect: (report) => {
      assert.equal(report.counts.PASSED, pullRequestCheckNames.length, 'every required check is PASSED');
      assert.equal(report.blockers.length, 0);
    },
  }),
  scenario('a PR-applicable conditional check is required when its workflow runs on pull requests', fixture({
    omit: ['Full QA matrix (PR, scheduled or manual)'],
  }), {
    verdict: 'BLOCK', expect: (report) => {
      assert.equal(statusOf(report, 'Full QA matrix (PR, scheduled or manual)'), 'MISSING');
      assert.ok(report.blockers.some((blocker) => blocker.name === 'Full QA matrix (PR, scheduled or manual)'));
    },
  }),
  scenario('a required check failed', fixture({ conclusions: { 'Cloudflare exact-commit local browser and health': 'failure' } }), {
    verdict: 'BLOCK', expect: (report) => {
      assert.equal(statusOf(report, 'Cloudflare exact-commit local browser and health'), 'FAILED');
      assert.equal(report.blockers[0].name, 'Cloudflare exact-commit local browser and health');
    },
  }),
  scenario('a failed compatibility check cannot satisfy the gate', fixture({
    conclusions: { 'render-bun': 'failure' },
  }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'render-bun'), 'FAILED'),
  }),
  scenario('a successful compatibility check cannot replace the renamed primary check', fixture({
    omit: ['Cloudflare Bun Verification'],
  }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'Cloudflare Bun Verification'), 'MISSING'),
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
  scenario('a fork pull request that skipped the browser journey blocks until a maintainer re-runs it', fixture({
    conclusions: { 'Cloudflare exact-commit local browser and health': 'skipped' },
    pr: { fromFork: true },
  }), {
    verdict: 'BLOCK', expect: (report) => {
      const check = report.checks.find((entry) => entry.name === 'Cloudflare exact-commit local browser and health');
      assert.equal(check.status, 'SKIPPED_FORK_UNVERIFIED');
      assert.equal(check.blocking, true);
      assert.match(check.detail, /browser-revalidated/);
      assert.ok(report.blockers.some((blocker) => blocker.status === 'SKIPPED_FORK_UNVERIFIED'));
    },
  }),
  scenario('a fork pull request is accepted once a maintainer acknowledges the re-run', fixture({
    conclusions: { 'Cloudflare exact-commit local browser and health': 'skipped' },
    pr: { fromFork: true, labels: ['browser-revalidated'] },
  }), {
    verdict: 'PASS', expect: (report) => {
      assert.equal(statusOf(report, 'Cloudflare exact-commit local browser and health'), 'SKIPPED_ALLOWED_FORK');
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
    conclusions: { 'Cloudflare Bun Verification': { head_sha: OLD_SHA, conclusion: 'success' } },
  }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'Cloudflare Bun Verification'), 'STALE_REVISION'),
  }),
  scenario('a success is reported by an untrusted app', fixture({ apps: { 'Semgrep SAST': 'some-random-app' } }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'Semgrep SAST'), 'UNTRUSTED_PRODUCER'),
  }),
  scenario('an older success cannot mask a newer failure', fixture({
    extraRuns: [{
      id: 999_999,
      name: 'Cloudflare required build and regression',
      status: 'completed',
      conclusion: 'failure',
      head_sha: SHA,
      started_at: '2026-12-10T11:00:00Z',
      completed_at: '2026-12-10T11:20:00Z',
      app: { slug: 'github-actions' },
    }],
  }), {
    verdict: 'BLOCK', expect: (report) => assert.equal(statusOf(report, 'Cloudflare required build and regression'), 'FAILED'),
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
  scenario('post-merge production checks are excluded instead of awaited', fixture({ omit: ['Deploy to Cloudflare Workers', 'Cloudflare Worker exact-commit live browser and health'] }), {
    verdict: 'PASS', expect: (report) => {
      assert.equal(statusOf(report, 'Deploy to Cloudflare Workers'), 'NOT_APPLICABLE_PRE_MERGE');
      assert.equal(statusOf(report, 'Cloudflare Worker exact-commit live browser and health'), 'NOT_APPLICABLE_PRE_MERGE');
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
  scenario('branch protection enforcement is not required for a pull request', fixture({ omit: ['Branch protection enforcement'] }), {
    verdict: 'PASS', expect: (report) => assert.equal(statusOf(report, 'Branch protection enforcement'), 'NOT_REQUIRED_FOR_EVENT'),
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
  scenario('branch mode reports an edited gate definition without blocking', branchFixture({
    changedFiles: ['.github/workflows/ci.yml', 'scripts/release-gate.mjs'],
  }), {
    verdict: 'NOT_APPLICABLE', expect: (report) => {
      assert.equal(report.mode, 'branch');
      assert.equal(report.blockers.length, 0, 'branch mode must never produce a blocker');
      assert.ok(report.demotedBlockers.some((blocker) => blocker.status === 'GATE_FILES_MODIFIED'));
      assert.ok(report.warnings.some((warning) => warning.kind === 'branch-mode'));
      assert.equal(exitCodeFor(report), 0);
      assert.ok(!annotationsFor(report).some((line) => line.startsWith('::error')));
    },
  }),
  scenario('branch mode reports a failed required check without blocking', branchFixture({
    conclusions: { 'Lint, typecheck, test and build': 'failure' },
  }), {
    verdict: 'NOT_APPLICABLE', expect: (report) => {
      assert.equal(statusOf(report, 'Lint, typecheck, test and build'), 'NOT_APPLICABLE_WITHOUT_MERGE');
      assert.equal(report.blockers.length, 0);
      assert.equal(exitCodeFor(report), 0);
      const notice = annotationsFor(report).find((line) => line.startsWith('::notice'));
      assert.match(notice, /no pull request/, 'the annotation states that no pull request proposes the revision');
    },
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

// Exit codes and annotations are what CI and reviewers actually consume, so they
// are asserted directly: a branch evaluation can never fail the build, a
// pull-request evaluation with a blocker always does, and an unevaluable gate
// exits 2. Annotations must name the evaluated target before anything else.
export function branchModeContract() {
  const branch = evaluateGate(branchFixture({ changedFiles: ['.github/workflows/ci.yml'] }), GATE_CONFIG);
  const blocked = evaluateGate(fixture({ conclusions: { 'Lint, typecheck, test and build': 'failure' } }), GATE_CONFIG);
  const passed = evaluateGate(fixture(), GATE_CONFIG);
  const errored = { verdict: 'ERROR', error: 'api unreachable' };

  assert.equal(exitCodeFor(branch), 0, 'branch mode exits 0');
  assert.equal(blocked.verdict, 'BLOCK');
  assert.equal(exitCodeFor(blocked), 1, 'a blocked pull request exits 1');
  assert.equal(exitCodeFor(passed), 0, 'a passing pull request exits 0');
  assert.equal(exitCodeFor(errored), 2, 'an unevaluable gate exits 2');
  assert.equal(exitCodeFor(null), 2, 'a missing report exits 2');

  const branchAnnotations = annotationsFor(branch);
  assert.ok(branchAnnotations[0].startsWith('::notice title=Release gate target::'), 'the target is announced first');
  assert.match(branchAnnotations[0], /no pull request/);
  assert.ok(!branchAnnotations.some((line) => line.startsWith('::error')), 'branch mode adds no error annotation');
  assert.ok(branchAnnotations.some((line) => line.startsWith('::warning title=Release gate warning (branch-mode)')));

  const blockedAnnotations = annotationsFor(blocked);
  assert.match(blockedAnnotations[0], /PR #308/);
  assert.ok(blockedAnnotations.some((line) => line.startsWith('::error title=Release gate blocker (FAILED)')), 'each blocker is an annotation');
  assert.ok(!blockedAnnotations.some((line) => line.includes('declared-disabled')), 'declared-disabled noise stays out of annotations');
  assert.match(annotationsFor(errored)[0], /^::error title=Release gate error::/);
  assert.deepEqual(annotationsFor(null), []);

  // `--sha` runs resolve an open pull request from the revision; the changed-file
  // list must come from that pull request instead of being dropped (dropping it
  // silently disabled the tamper guard and the path-filter rule).
  assert.equal(selectChangedFilesPull({ pr: null, pullRequest: { number: 314 } }), 314);
  assert.equal(selectChangedFilesPull({ pr: 308, pullRequest: { number: 314 } }), 308);
  assert.equal(selectChangedFilesPull({ pr: null, pullRequest: null }), null);
  return branchAnnotations.length + blockedAnnotations.length;
}

// The offline-substitution rule needs a workflow that only proves offline
// behaviour to be declared as hosted evidence, which the shipped manifest never
// does. The fixture builds that misconfiguration explicitly, proving the gate
// refuses it rather than trusting a green name.
export function offlineSubstitutionScenario() {
  const config = {
    ...GATE_CONFIG,
    checks: [{
      name: 'Cloudflare Worker exact-commit live browser and health',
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
      name: 'Cloudflare Worker exact-commit live browser and health',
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
  branchModeContract();
  console.log('PASS: branch mode never blocks, and exit codes / annotations match the contract');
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
