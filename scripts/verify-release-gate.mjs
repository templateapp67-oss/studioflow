// Phase 05 — release gate self-verification.
//
// Three properties are asserted, all offline:
//   1. behaviour — every fixture scenario in release-gate-fixtures.mjs, plus the
//      CLI fail-closed paths (no token, unreachable API, API 500);
//   2. inventory integrity — the required-check manifest matches the real
//      workflow files: every declared job exists, every job of every
//      pull-request-triggered workflow is classified, and the gate's own
//      workflow exists with the trusted-definition properties it claims;
//   3. documentation — 05-required-checks.md names every required check, every
//      command and the enforcement blocker, and every workflow path it links to
//      exists.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGGREGATE_GATE_CHECK,
  CODEOWNERS_PATH,
  GATE_CONFIG,
  REQUIRED_CHECKS,
  REQUIRED_CHECK_NAMES,
  TAMPER_GUARD_PATHS,
  TRUSTED_PRODUCERS,
  codeownerPatternCovers,
  parseCodeowners,
} from './release-checks.mjs';
import { assertPathMatcher, runSelfTest, offlineSubstitutionScenario, branchModeContract, fixture as makeGateFixture } from './release-gate-fixtures.mjs';
import { evaluateGate, waitForEvidence, unsettledEvidence } from './release-gate.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(join(root, relative), 'utf8');

let checks = 0;
const check = (label, fn) => {
  fn();
  checks += 1;
  console.log(`PASS: ${label}`);
};

check('protected-file approvals are head-specific and never waive CI', () => {
  const base = makeGateFixture({ changedFiles: ['.github/workflows/ci.yml'] });
  const review = (login, state = 'APPROVED', commit_id = base.sha) =>
    ({ user: { login }, state, commit_id });
  const gate = (reviews, author = 'contributor', conclusions = {}, labels = []) =>
    evaluateGate(makeGateFixture({ changedFiles: base.changedFiles, pr: { author, reviews, labels }, conclusions }));
  for (const owner of ['templateapp67-oss', 'promptaivideo4-coder']) {
    const approved = review(owner);
    assert.equal(gate([approved]).verdict, 'PASS');
    assert.equal(gate([approved, review(owner, 'COMMENTED')]).tamperGuard.approvedBy, owner);
    assert.equal(gate([approved], owner).verdict, 'BLOCK');
    assert.equal(gate([review(owner, 'APPROVED', 'old')]).verdict, 'BLOCK');
    for (const state of ['DISMISSED', 'CHANGES_REQUESTED']) {
      assert.equal(gate([approved, review(owner, state)]).verdict, 'BLOCK');
    }
    const failure = { 'Lint, typecheck, test and build': 'failure' };
    assert.equal(gate([approved], 'contributor', failure).verdict, 'BLOCK');
    assert.equal(gate([], 'contributor', failure, [GATE_CONFIG.overrideLabel]).verdict, 'BLOCK');
  }
  assert.equal(gate([review('unlisted')]).verdict, 'BLOCK');
});

const checkAsync = async (label, fn) => {
  await fn();
  checks += 1;
  console.log(`PASS: ${label}`);
};

// ---------------------------------------------------------------------------
// 1. Behaviour
// ---------------------------------------------------------------------------
check('all fixture scenarios decide as specified', () => {
  const passed = runSelfTest();
  assert.equal(passed, 30, `expected 30 fixture scenarios, ran ${passed}`);
  assert.equal(assertPathMatcher(), 14, 'the path-filter matcher matches GitHub semantics');
  const substitution = offlineSubstitutionScenario();
  assert.equal(substitution.verdict, 'BLOCK');
  assert.equal(substitution.checks[0].status, 'EVIDENCE_KIND_MISMATCH');
  // Exit codes and annotations are the gate's external contract.
  assert.ok(branchModeContract() > 2, 'branch mode announces its target and never raises an error annotation');
});

await checkAsync('release gate waits for complete evidence despite failures and policy blockers', async () => {
  let clock = 0;
  let polls = 0;
  const missing = makeGateFixture({
    omit: ['Lint, typecheck, test and build'],
  });
  const pending = makeGateFixture({
    conclusions: {
      'Lint, typecheck, test and build': { status: 'in_progress', conclusion: null },
    },
  });
  const complete = makeGateFixture();
  const synchronized = await waitForEvidence({
    observe: async () => {
      polls += 1;
      return polls === 1 ? missing : (polls === 2 ? pending : complete);
    },
    timeoutMs: 100,
    pollIntervalMs: 10,
    now: () => clock,
    sleep: async (milliseconds) => { clock += milliseconds; },
  });
  assert.equal(synchronized.timedOut, false);
  assert.equal(synchronized.attempts, 3, 'missing evidence is observed, then polled until it becomes terminal');
  assert.equal(synchronized.report.verdict, 'PASS', 'only terminal successful evidence passes');
  assert.deepEqual(unsettledEvidence(synchronized.report), []);

  const previewCheck = complete.checkRuns.find((run) => run.name === 'Supabase Preview');
  const newerPreview = { ...previewCheck, id: 9000, started_at: '2026-12-11T10:00:00Z' };
  let previewPolls = 0;
  const readyForReview = await waitForEvidence({
    observe: async () => {
      previewPolls += 1;
      const latest = previewPolls === 1
        ? { ...newerPreview, status: 'in_progress', conclusion: null, completed_at: null }
        : { ...newerPreview, completed_at: '2026-12-11T10:05:00Z' };
      return { ...complete, checkRuns: [...complete.checkRuns, latest] };
    },
    timeoutMs: 100,
    pollIntervalMs: 10,
    now: () => clock,
    sleep: async (milliseconds) => { clock += milliseconds; },
  });
  assert.equal(previewPolls, 2, 'a newer Supabase Preview rerun supersedes its earlier success');
  assert.equal(readyForReview.report.verdict, 'PASS');

  let failurePolls = 0;
  const failureWithPendingEvidence = makeGateFixture({
    conclusions: {
      'Semgrep SAST': 'failure',
      'Lint, typecheck, test and build': { status: 'in_progress', conclusion: null },
    },
  });
  const failureWithCompleteEvidence = makeGateFixture({
    conclusions: { 'Semgrep SAST': 'failure' },
  });
  const failed = await waitForEvidence({
    observe: async () => {
      failurePolls += 1;
      return failurePolls === 1 ? failureWithPendingEvidence : failureWithCompleteEvidence;
    },
    timeoutMs: 100,
    pollIntervalMs: 10,
    now: () => clock,
    sleep: async (milliseconds) => { clock += milliseconds; },
  });
  assert.equal(failurePolls, 2, 'a terminal failure does not hide a different check that is still running');
  assert.equal(failed.report.verdict, 'BLOCK');
  assert.equal(failed.report.blockers.find((item) => item.name === 'Semgrep SAST')?.status, 'FAILED');
  assert.equal(unsettledEvidence(failed.report).length, 0, 'the final report includes terminal evidence for every required check');

  let tamperPolls = 0;
  const tamperWithPendingEvidence = makeGateFixture({
    changedFiles: ['.github/workflows/release-gate.yml'],
    conclusions: { 'Lint, typecheck, test and build': { status: 'in_progress', conclusion: null } },
  });
  const tamperWithCompleteEvidence = makeGateFixture({
    changedFiles: ['.github/workflows/release-gate.yml'],
  });
  const tampered = await waitForEvidence({
    observe: async () => {
      tamperPolls += 1;
      return tamperPolls === 1 ? tamperWithPendingEvidence : tamperWithCompleteEvidence;
    },
    timeoutMs: 100,
    pollIntervalMs: 10,
    now: () => clock,
    sleep: async (milliseconds) => { clock += milliseconds; },
  });
  assert.equal(tamperPolls, 2, 'GATE_FILES_MODIFIED must not short-circuit evidence synchronization');
  assert.equal(tampered.report.verdict, 'BLOCK', 'the human-review guard remains fail-closed');
  assert.ok(tampered.report.blockers.some((item) => item.status === 'GATE_FILES_MODIFIED'));
  assert.equal(unsettledEvidence(tampered.report).length, 0, 'the tampered revision still receives a complete check report');

  clock = 0;
  const timedOut = await waitForEvidence({
    observe: async () => pending,
    timeoutMs: 20,
    pollIntervalMs: 10,
    now: () => clock,
    sleep: async (milliseconds) => { clock += milliseconds; },
  });
  assert.equal(timedOut.timedOut, true);
  assert.equal(timedOut.report.verdict, 'BLOCK', 'timeout cannot turn missing/pending evidence into a pass');
  assert.ok(unsettledEvidence(timedOut.report).some((item) => item.name === 'Lint, typecheck, test and build'));
  assert.ok(timedOut.report.warnings.some((item) => /Timed out waiting/.test(item.detail)));

  const superseded = makeGateFixture({ pr: { headSha: 'b'.repeat(40) } });
  const staleResult = await waitForEvidence({
    observe: async () => superseded,
    timeoutMs: 100_000,
    pollIntervalMs: 10_000,
    now: () => clock,
    sleep: async (milliseconds) => { clock += milliseconds; },
  });
  assert.equal(staleResult.superseded, true, 'a newer PR head stops obsolete-SHA polling');
  assert.equal(staleResult.report.verdict, 'BLOCK');
  assert.ok(staleResult.report.blockers.some((item) => item.status === 'STALE_PULL_REQUEST_HEAD'));

  const reviewObservation = makeGateFixture({
    omit: ['Full QA matrix (PR, scheduled or manual)'],
  });
  reviewObservation.event = 'pull_request';
  reviewObservation.triggerEvent = 'pull_request_review';
  const reviewReport = evaluateGate(reviewObservation);
  assert.equal(reviewReport.event, 'pull_request_review', 'report records the review notification event');
  assert.equal(reviewReport.sourceEvent, 'pull_request', 'review events retain pull-request requirement applicability');
  assert.equal(
    reviewReport.checks.find((item) => item.name === 'Full QA matrix (PR, scheduled or manual)')?.status,
    'MISSING',
    'review-triggered evaluation preserves the PR-required Full QA matrix',
  );
});

check('the gate CLI fails closed when it cannot evaluate', () => {
  const env = { ...process.env, GITHUB_API_URL: 'http://127.0.0.1:9', GITHUB_REPOSITORY: 'templateapp67-oss/studioflow' };
  delete env.GITHUB_TOKEN;
  delete env.GH_TOKEN;
  const noToken = spawnSync(process.execPath, ['scripts/release-gate.mjs', '--sha', 'a'.repeat(40)], { cwd: root, env, encoding: 'utf8' });
  assert.equal(noToken.status, 2, `missing token must exit 2, received ${noToken.status}`);
  assert.match(noToken.stderr, /GITHUB_TOKEN/, 'the missing-token error names the requirement');

  const unreachable = spawnSync(process.execPath, ['scripts/release-gate.mjs', '--sha', 'a'.repeat(40)], {
    cwd: root,
    env: { ...env, GITHUB_TOKEN: 'placeholder-token-for-cli-test' },
    encoding: 'utf8',
  });
  assert.equal(unreachable.status, 2, `unreachable API must exit 2, received ${unreachable.status}`);
  assert.match(unreachable.stderr, /ERROR/, 'the unreachable-API path reports ERROR');

  // `--self-test` must be usable as the CI entry point: it runs the fixtures in
  // their own process and must not deadlock on the module import cycle.
  const selfTest = spawnSync(process.execPath, ['scripts/release-gate.mjs', '--self-test'], { cwd: root, encoding: 'utf8' });
  assert.equal(selfTest.status, 0, `--self-test must exit 0, received ${selfTest.status}`);
  assert.match(selfTest.stdout, /release-gate fixture scenarios passed/, '--self-test runs the fixtures');
  assert.match(selfTest.stdout, /branch mode never blocks/, '--self-test covers the branch-mode contract');
  assert.doesNotMatch(selfTest.stderr, /unsettled top-level await/, '--self-test must not deadlock on the import cycle');
});

// ---------------------------------------------------------------------------
// 2. Inventory integrity against the real workflow files
// ---------------------------------------------------------------------------
/**
 * Minimal, strict workflow inspector (no YAML dependency: adding one would
 * change the frozen `bun.lock` that Cloudflare Bun Verification checks).
 * It understands exactly the subset the inventory needs and throws on anything
 * it cannot decide, so a new exotic workflow fails the suite instead of being
 * silently unclassified.
 */
function inspectWorkflow(text, file) {
  const lines = text.split(/\r?\n/);
  const unquote = (value) => value.trim().replace(/^['"]|['"]$/g, '');
  const stripComment = (value) => {
    const trimmed = value.trim();
    if (trimmed.startsWith('"') || trimmed.startsWith("'")) return trimmed;
    const hash = trimmed.search(/\s#/);
    return (hash === -1 ? trimmed : trimmed.slice(0, hash)).trim();
  };
  const result = { name: null, triggers: [], jobs: {} };
  let section = null;
  let currentJob = null;
  for (const raw of lines) {
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    const indent = raw.match(/^ */)[0].length;
    const line = raw.trim();
    if (indent === 0) {
      const key = line.slice(0, line.indexOf(':'));
      currentJob = null;
      section = null;
      if (key === 'name') result.name = unquote(stripComment(line.slice(5)));
      else if (key === 'on') {
        section = 'on';
        const inline = stripComment(line.slice(3));
        if (inline) {
          const list = inline.replace(/^\[|\]$/g, '').split(',').map(unquote).filter(Boolean);
          result.triggers.push(...list);
          section = null;
        }
      } else if (key === 'jobs') section = 'jobs';
      continue;
    }
    if (section === 'on' && indent === 2) {
      const key = line.slice(0, line.indexOf(':'));
      if (/^[A-Za-z_]+$/.test(key)) result.triggers.push(key);
      continue;
    }
    if (section === 'jobs') {
      if (indent === 2) {
        currentJob = line.slice(0, line.indexOf(':')).replace(/^['"]|['"]$/g, '');
        result.jobs[currentJob] = { name: null, if: null };
        continue;
      }
      if (indent === 4 && currentJob && line.startsWith('name:')) {
        result.jobs[currentJob].name = unquote(stripComment(line.slice(5)));
      }
      if (indent === 4 && currentJob && line.startsWith('if:')) {
        result.jobs[currentJob].if = stripComment(line.slice(3));
      }
    }
  }
  if (!result.name) throw new Error(`${file}: no workflow name`);
  if (!Object.keys(result.jobs).length) throw new Error(`${file}: no jobs found`);
  if (!result.triggers.length) throw new Error(`${file}: no triggers found`);
  return result;
}

const workflowDir = join(root, '.github/workflows');
const workflowFiles = readdirSync(workflowDir).filter((name) => /\.ya?ml$/.test(name));
const parsed = new Map();
for (const name of workflowFiles) {
  parsed.set(name, inspectWorkflow(readFileSync(join(workflowDir, name), 'utf8'), name));
}

check('every manifest entry matches a real workflow, job id and job name', () => {
  const preview = REQUIRED_CHECKS.find(entry => entry.workflowFile === ".github/workflows/preview.yml" && entry.job === "preview");
  assert.equal(preview?.classification, "disabled");
  assert.doesNotMatch(preview.notes, /carries a duplicate|YAML duplicate-key defect/i);
  for (const entry of REQUIRED_CHECKS) {
    const file = entry.workflowFile.replace('.github/workflows/', '');
    assert.ok(existsSync(join(workflowDir, file)), `${entry.name}: ${file} exists`);
    const document = parsed.get(file);
    assert.equal(document.name, entry.workflow, `${entry.name}: workflow name is "${document.name}"`);
    const job = document.jobs?.[entry.job];
    assert.ok(job, `${entry.name}: job "${entry.job}" exists in ${file}`);
    const jobName = job.name || entry.job;
    // The third-party entry intentionally shares its name with the CI job it mirrors.
    if (entry.classification !== 'third-party') {
      assert.equal(jobName, entry.name, `${entry.name}: job "${entry.job}" in ${file} is named "${jobName}"`);
    }
  }
});

check('every job of every pull-request workflow is classified', () => {
  const classified = new Set(REQUIRED_CHECKS.map((entry) => `${entry.workflowFile}::${entry.job}`));
  const unclassified = [];
  for (const [file, document] of parsed) {
    if (!document.triggers.includes('pull_request')) continue;
    for (const [jobId, job] of Object.entries(document.jobs || {})) {
      const key = `.github/workflows/${file}::${jobId}`;
      if (!classified.has(key)) unclassified.push(`${file}#${jobId}${job?.name ? ` (${job.name})` : ''}`);
    }
  }
  assert.deepEqual(unclassified, [], `unclassified pull-request jobs: ${unclassified.join(', ') || 'none'}`);
});

check('required checks are unique, non-empty and include every mandatory workflow', () => {
  assert.equal(new Set(REQUIRED_CHECK_NAMES).size, REQUIRED_CHECK_NAMES.length, 'required check names are unique');
  assert.ok(REQUIRED_CHECK_NAMES.length >= 11, `at least eleven required checks (found ${REQUIRED_CHECK_NAMES.length})`);
  const pathFiltered = REQUIRED_CHECKS.filter((entry) => entry.paths?.length);
  assert.ok(pathFiltered.length >= 1, 'path-filtered workflows are declared with their paths');
  for (const entry of pathFiltered) {
    assert.notEqual(entry.classification, 'required', `${entry.name} cannot be unconditionally required`);
    assert.ok(entry.paths.every((path) => typeof path === 'string' && path.length), `${entry.name} lists its path filters`);
  }
  for (const required of [
    'Lint, typecheck, test and build',
    'PostgreSQL booking concurrency',
    'Semgrep SAST',
    'Gitleaks secret detection',
    'High and critical dependency audit',
    'Cloudflare required build and regression',
  ]) {
    assert.ok(REQUIRED_CHECK_NAMES.includes(required), `${required} is required`);
  }
  assert.ok(TRUSTED_PRODUCERS.includes('github-actions'), 'github-actions is a trusted producer');
  assert.ok(!REQUIRED_CHECKS.some((entry) => entry.classification === 'required' && entry.evidence === 'hosted'),
    'no pull-request requirement claims hosted evidence it cannot have');
});

check('post-merge checks are excluded so the gate cannot deadlock', () => {
  const postMerge = REQUIRED_CHECKS.filter((entry) => entry.classification === 'post-merge').map((entry) => entry.name);
  for (const name of ['Deploy to Cloudflare Workers', 'Cloudflare Worker exact-commit live browser and health', 'Required CI']) {
    assert.ok(postMerge.includes(name), `${name} is classified post-merge`);
  }
  for (const entry of REQUIRED_CHECKS) {
    if (entry.classification !== 'post-merge') continue;
    const document = parsed.get(entry.workflowFile.replace('.github/workflows/', ''));
    assert.ok(!document.triggers.includes('pull_request'), `${entry.name} must not be triggerable by pull_request`);
  }
});

check('every tamper-guarded path has two or more code owners', () => {
  const codeownersPath = join(root, CODEOWNERS_PATH);
  assert.ok(existsSync(codeownersPath), `${CODEOWNERS_PATH} exists`);
  const entries = parseCodeowners(readFileSync(codeownersPath, 'utf8'));
  assert.ok(entries.length > 0, 'CODEOWNERS declares at least one pattern');
  // `require_code_owner_review` is enabled, and GitHub never counts a self-approval:
  // a single owner per gate path would demand that one account approve its own pull
  // request, i.e. a deadlock on every gate change.
  for (const guarded of TAMPER_GUARD_PATHS) {
    const target = guarded.replace(/\/$/, '');
    const match = entries.find(({ pattern }) => codeownerPatternCovers(pattern, target));
    assert.ok(match, `CODEOWNERS covers ${guarded} (a change here can weaken the gate)`);
    assert.ok(match.owners.length >= 2, `${guarded} has at least two code owners so the owner review can be satisfied (found ${match.owners.length})`);
    for (const owner of match.owners) assert.match(owner, /^@[A-Za-z0-9-]+$/, `code owner ${owner} is a plain @handle`);
  }
});

check('the administrator payload matches the manifest contract', () => {
  // The ruleset an administrator is told to apply must be exactly the manifest:
  // 12 contexts including the aggregate gate, strict up-to-date policy, one
  // approval and an empty bypass list. Spawned, because importing the script
  // would execute its CLI and exit this process.
  const printed = spawnSync(process.execPath, ['scripts/apply-main-protection.mjs', '--json'], { cwd: root, encoding: 'utf8' });
  assert.equal(printed.status, 0, `--json must exit 0, received ${printed.status}`);
  let payload;
  assert.doesNotThrow(() => { payload = JSON.parse(printed.stdout); }, '--json emits parseable JSON and nothing else');
  assert.equal(payload.enforcement, 'active', 'the ruleset is active, not evaluate-only');
  assert.deepEqual(payload.conditions.ref_name.include, ['refs/heads/main'], 'the ruleset targets main only');
  assert.deepEqual(payload.bypass_actors, [], 'no bypass actors: administrators are bound by the gate');
  const review = payload.rules.find((rule) => rule.type === 'pull_request');
  assert.equal(review.parameters.required_approving_review_count, 1, 'one approving review is required');
  assert.equal(review.parameters.require_code_owner_review, true, 'a code owner of the changed gate path must approve (enabled once a second collaborator existed)');
  assert.equal(review.parameters.dismiss_stale_reviews_on_push, true, 'stale approvals are dismissed on push');
  assert.equal(review.parameters.require_last_push_approval, true, 'the last push needs its own approval');
  const statuses = payload.rules.find((rule) => rule.type === 'required_status_checks');
  assert.equal(statuses.parameters.strict_required_status_checks_policy, true, 'branches must be up to date before merging');
  const contexts = statuses.parameters.required_status_checks.map((entry) => entry.context);
  assert.deepEqual(contexts, [...REQUIRED_CHECK_NAMES, 'Release gate'], 'the payload requires exactly the manifest contexts plus the aggregate gate');
});

check('the shared CODEOWNERS parser behaves like CODEOWNERS', () => {
  const entries = parseCodeowners('# comment\n\n/.github/workflows/ @a @b\n* @fallback\n');
  assert.deepEqual(entries[0], { pattern: '.github/workflows', owners: ['@a', '@b'] }, 'a directory pattern keeps its owners');
  assert.deepEqual(entries[1], { pattern: '*', owners: ['@fallback'] }, 'a fallback pattern parses too');
  assert.ok(codeownerPatternCovers('.github/workflows', '.github/workflows/'), 'a directory pattern covers itself');
  assert.ok(codeownerPatternCovers('.github/workflows', '.github/workflows/ci.yml'), 'a directory pattern covers files below it');
  assert.ok(!codeownerPatternCovers('scripts/release-gate.mjs', 'scripts/verify-release-gate.mjs'), 'a sibling file is not covered');
});

check('the administrator runbook names the preflight prerequisites', () => {
  const printed = spawnSync(process.execPath, ['scripts/apply-main-protection.mjs', '--print'], { cwd: root, encoding: 'utf8' });
  assert.equal(printed.status, 0, `--print must exit 0, received ${printed.status}`);
  assert.match(printed.stdout, /--preflight/, 'the runbook points at the preflight command');
  assert.match(printed.stdout, /CODEOWNERS must already exist on the base branch/, 'the base-branch ordering is stated');
  assert.match(printed.stdout, />= 2 @handle owners/, 'the two-owner requirement is stated');
  assert.match(printed.stdout, /Administration: write/, 'the permission requirement is stated');
});

check('the read-only enforcement probe fails closed on incomplete evidence', () => {
  const mainRef = 'refs/heads/main';
  const required = [...REQUIRED_CHECK_NAMES, AGGREGATE_GATE_CHECK];
  const entry = { id: 42, target: 'branch', enforcement: 'active' };
  const detail = {
    name: 'main protection',
    enforcement: 'active',
    conditions: { ref_name: { include: [mainRef], exclude: [] } },
    bypass_actors: [],
    rules: [
      { type: 'pull_request', parameters: { required_approving_review_count: 1 } },
      { type: 'required_status_checks', parameters: {
        required_status_checks: required.map(context => ({ context })),
      } },
    ],
  };
  const legacy = {
    required_status_checks: { checks: required.map(context => ({ context })) },
    required_pull_request_reviews: { required_approving_review_count: 1 },
    enforce_admins: { enabled: true },
  };
  const workspace = mkdtempSync(join(tmpdir(), 'branch-protection-read-fixtures-'));
  const loader = join(workspace, 'fetch.mjs');
  writeFileSync(loader, `
    const fixture = JSON.parse(process.env.PROTECTION_FIXTURE);
    globalThis.fetch = async (input, options) => {
      const url = new URL(input);
      if (url.origin !== 'https://fixture.invalid' || (options.method ?? 'GET') !== 'GET') {
        throw new Error('unexpected request');
      }
      if (options.headers.authorization !== 'Bearer ' + fixture.token) return new Response(null, { status: 401 });
      const reply = fixture.responses[url.pathname.slice('/repos/owner/repo'.length) + url.search];
      if (!reply) return new Response(null, { status: 404 });
      return Response.json(reply.body ?? {}, { status: reply.status ?? 200 });
    };
  `);
  const list = '/rulesets?per_page=100&page=1';
  const secondPage = '/rulesets?per_page=100&page=2';
  const branch = '/branches/main';
  const baseResponses = {
    [branch]: { body: { protected: false } },
    [branch + '/protection']: { status: 404, body: { message: 'Branch not protected' } },
    [list]: { body: [] },
  };
  // An active branch ruleset means this test branch is protected even when the
  // classic branch-protection endpoint has no legacy rule (GitHub returns the
  // documented "Branch not protected" 404 for that endpoint).
  const activeResponses = {
    [branch]: { body: { protected: true } },
    [list]: { body: [entry] },
    '/rulesets/42': { body: detail },
  };
  const cases = [
    { name: '403 on ruleset list', responses: { [list]: { status: 403 } }, status: 'BLOCKED', exit: 2 },
    { name: 'branch unreadable', responses: { [branch]: { status: 403 } }, status: 'BLOCKED', exit: 2 },
    { name: 'malformed ruleset list', responses: { [list]: { body: {} } }, status: 'BLOCKED', exit: 2 },
    { name: 'visible empty list', responses: {}, status: 'NOT_ENFORCED', exit: 1, count: 0 },
    { name: 'unreadable active entry', responses: { [list]: { body: [entry] } }, status: 'BLOCKED', exit: 2 },
    { name: 'ruleset plus aggregate gate', responses: activeResponses, status: 'ENFORCED', exit: 0 },
    { name: 'second page contributes evidence', responses: {
      ...activeResponses,
      [list]: { body: Array.from({ length: 100 }, (_, i) => ({ id: i + 100, target: 'tag', enforcement: 'active' })) },
      [secondPage]: { body: [entry] },
    }, status: 'ENFORCED', exit: 0, count: 101 },
    { name: 'missing aggregate gate', responses: {
      ...activeResponses,
      '/rulesets/42': { body: { ...detail, rules: [
        detail.rules[0], { ...detail.rules[1], parameters: { required_status_checks:
          REQUIRED_CHECK_NAMES.map(context => ({ context })) } },
      ] } },
    }, status: 'PARTIAL', exit: 1 },
    { name: 'excluded branch', responses: {
      ...activeResponses,
      [branch]: { body: { protected: false } },
      '/rulesets/42': { body: { ...detail, conditions: { ref_name: { include: ['~ALL'], exclude: [mainRef] } } } },
    }, status: 'NOT_ENFORCED', exit: 1 },
    { name: 'hidden bypass list', responses: {
      ...activeResponses, '/rulesets/42': { body: { ...detail, bypass_actors: undefined } },
    }, status: 'BLOCKED', exit: 2 },
    { name: 'legacy admin restriction cannot erase ruleset bypass', responses: {
      ...activeResponses, [branch]: { body: { protected: true } }, [branch + '/protection']: { body: legacy },
      '/rulesets/42': { body: { ...detail, bypass_actors: [{ actor_type: 'Integration', bypass_mode: 'always' }] } },
    }, status: 'PARTIAL', exit: 1 },
    { name: 'legacy allows an app to bypass pull request review', responses: {
      [branch]: { body: { protected: true } },
      [branch + '/protection']: { body: { ...legacy, required_pull_request_reviews: {
        ...legacy.required_pull_request_reviews, bypass_pull_request_allowances: { apps: [{ id: 15 }] },
      } } },
    }, status: 'PARTIAL', exit: 1 },
    { name: 'classic endpoint unavailable', responses: {
      [branch + '/protection']: { status: 500 },
    }, status: 'BLOCKED', exit: 2 },
    { name: 'GitHub and gh fallbacks with classic protection', responses: {
      [branch]: { body: { protected: true } }, [branch + '/protection']: { body: legacy },
    }, status: 'ENFORCED', exit: 0 },
  ];
  try {
    for (const sample of cases) {
      const fallbacks = sample.name.startsWith('GitHub and gh');
      for (const token of fallbacks ? ['github-fixture', 'gh-fixture'] : ['admin-fixture']) {
        const env = {
          ...process.env,
          GITHUB_API_URL: 'https://fixture.invalid',
          GITHUB_REPOSITORY: 'owner/repo',
          GITHUB_STEP_SUMMARY: '',
          GH_ADMIN_READ_TOKEN: fallbacks ? '' : 'admin-fixture',
          GITHUB_TOKEN: token === 'gh-fixture' ? '' : 'github-fixture',
          GH_TOKEN: 'gh-fixture',
          PROTECTION_FIXTURE: JSON.stringify({ token, responses: { ...baseResponses, ...sample.responses } }),
        };
        const result = spawnSync(process.execPath, ['--import', loader, 'scripts/check-branch-protection.mjs'], {
          cwd: root, env, encoding: 'utf8', timeout: 10_000,
        });
        assert.equal(result.status, sample.exit, `${sample.name}: ${result.stderr || result.stdout}`);
        const report = JSON.parse(result.stdout);
        assert.equal(report.status, sample.status, sample.name);
        if (sample.status === 'BLOCKED') assert.equal(report.enforcement, 'unknown', sample.name);
        if (sample.status === 'NOT_ENFORCED') assert.equal(report.enforcement, 'none', sample.name);
        if (sample.count !== undefined) assert.equal(report.rulesetCount, sample.count, sample.name);
      }
    }
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

check('the scheduled enforcement probe is report-only unless armed, and strict when armed', () => {
  // The probe step is shell embedded in YAML, so "it looks right" is not evidence.
  // Extract the run block and execute it against a stub probe: three outcomes must
  // hold — unarmed warning path exits 0, armed path exits with the probe status,
  // and an ENFORCED probe passes with a notice.
  const workflow = read('.github/workflows/release-gate-enforcement.yml').replace(/\r\n?/g, '\n');
  assert.ok(workflow.includes('GH_ADMIN_READ_TOKEN: ${{ secrets.GH_ADMIN_READ_TOKEN }}'), 'workflow passes the preferred optional token');
  const lines = workflow.split('\n');
  const startIndex = lines.findIndex((line) => line.trim() === '- name: Probe repository enforcement');
  assert.ok(startIndex >= 0, 'the probe step exists');
  const runIndex = lines.findIndex((line, index) => index > startIndex && line.trim() === 'run: |');
  assert.ok(runIndex > startIndex, 'the probe step has a run block');
  const blockIndent = lines[runIndex].search(/\S/);
  const body = [];
  for (let index = runIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() && line.search(/\S/) <= blockIndent) break;
    body.push(line.slice(blockIndent + 2));
  }
  const script = body.join('\n');
  assert.match(script, /GATE_ENFORCEMENT_REQUIRED/, 'the run block reads the arming variable');

  const runProbe = ({ probeExit, required }) => {
    const workspace = mkdtempSync(join(tmpdir(), 'enforcement-probe-'));
    mkdirSync(join(workspace, 'scripts'), { recursive: true });
    writeFileSync(
      join(workspace, 'scripts', 'check-branch-protection.mjs'),
      `console.log(JSON.stringify({ status: ${probeExit === 0 ? "'ENFORCED'" : "'NOT_ENFORCED'"} }));\nprocess.exit(${probeExit});\n`,
    );
    const summary = join(workspace, 'summary.md');
    writeFileSync(summary, '');
    // This shell fixture changes cwd to a temporary workspace that does not
    // contain the repository-relative offline-browser preload.
    const env = { ...process.env, NODE_OPTIONS: '', GITHUB_STEP_SUMMARY: summary, GITHUB_REPOSITORY: 'owner/repo' };
    if (required === undefined) delete env.GATE_ENFORCEMENT_REQUIRED;
    else env.GATE_ENFORCEMENT_REQUIRED = required;
    const result = spawnSync('bash', ['-c', script], { cwd: workspace, env, encoding: 'utf8' });
    return { result, summary: readFileSync(summary, 'utf8') };
  };

  const unarmed = runProbe({ probeExit: 1 });
  assert.equal(unarmed.result.status, 0, `unarmed probe must not fail the job (exit ${unarmed.result.status}): ${unarmed.result.stderr}`);
  assert.match(unarmed.result.stdout, /::warning title=Repository enforcement::/, 'the unarmed path warns');
  assert.match(unarmed.summary, /Repository enforcement — NOT VERIFIED/, 'the unarmed path writes a job summary');
  assert.match(unarmed.result.stdout, /GATE_ENFORCEMENT_REQUIRED=true/, 'the unarmed path says how to arm it');

  const armed = runProbe({ probeExit: 1, required: 'true' });
  assert.equal(armed.result.status, 1, `armed probe must exit with the probe status (got ${armed.result.status})`);
  assert.match(armed.result.stdout, /::error title=Repository enforcement required::/, 'the armed path is an error annotation');

  const blocked = runProbe({ probeExit: 2, required: 'true' });
  assert.equal(blocked.result.status, 2, 'strict mode preserves an unknown enforcement result');

  const enforced = runProbe({ probeExit: 0, required: 'true' });
  assert.equal(enforced.result.status, 0, `an ENFORCED probe must pass (exit ${enforced.result.status})`);
  assert.match(enforced.result.stdout, /::notice title=Repository enforcement::ENFORCED/, 'the protected path is a notice');
});

check('the enforcement probe never turns an API error, missing branch or unreadable rule into a verdict', () => {
  // 28 scenarios against a fake GitHub API: API failures, dead branches, ruleset matching,
  // bypass handling, stdout/summary separation. Run as a child so its exit code is the evidence.
  const probe = spawnSync(process.execPath, ['scripts/verify-branch-protection-probe.mjs'], { cwd: root, encoding: 'utf8' });
  assert.equal(probe.status, 0, `branch-protection probe scenarios must pass:\n${probe.stdout}\n${probe.stderr}`);
  assert.match(probe.stdout, /Branch protection probe verified: \d+ scenarios/, 'the probe suite reports completion');
});

check('release-gate workflows grant least privilege: no workflow-wide scope, no write, no unused actions scope', () => {
  for (const file of ['release-gate.yml', 'release-gate-enforcement.yml']) {
    const text = read(`.github/workflows/${file}`).replace(/\r\n?/g, '\n');
    assert.match(text, /^permissions: \{\}$/m, `${file} grants nothing workflow-wide`);
    assert.doesNotMatch(text, /^\s+[a-z-]+:\s*write\s*$/m, `${file} requests no write scope`);
    assert.doesNotMatch(text, /^\s+actions:\s*read\s*$/m, `${file} does not request the unused actions scope`);
  }
  const gate = read('.github/workflows/release-gate.yml').replace(/\r\n?/g, '\n');
  const jobBlock = gate.slice(gate.indexOf('\njobs:'));
  assert.match(jobBlock, /permissions:\n      contents: read\n      checks: read\n      pull-requests: read\n/, 'the gate job declares exactly contents/checks/pull-requests read');
  const enforcement = read('.github/workflows/release-gate-enforcement.yml').replace(/\r\n?/g, '\n');
  assert.match(enforcement.slice(enforcement.indexOf('\njobs:')), /permissions:\n      contents: read\n/, 'the probe job declares contents read only');
});

check('tamper-guard paths all exist in the repository', () => {
  for (const path of TAMPER_GUARD_PATHS) {
    assert.ok(existsSync(join(root, path)), `tamper-guard path ${path} exists`);
  }
  assert.ok(GATE_CONFIG.overrideLabel.length > 0, 'an override label is documented');
});

check('Cloudflare exact-commit browser evidence starts independently of regression', () => {
  const workflow = parsed.get('cloudflare-preview.yml');
  assert.ok(workflow.triggers.includes('pull_request'), 'Cloudflare Preview CI runs for PRs targeting main');
  assert.equal(workflow.jobs.local_browser?.name, 'Cloudflare exact-commit local browser and health',
    'the primary local-browser check uses its Cloudflare name');
  assert.ok(workflow.triggers.includes('push'), 'Cloudflare Preview CI also runs on pushes');
  assert.equal(workflow.jobs.local_browser?.if, null,
    'the local-browser job runs unconditionally for both PR and push triggers');
  assert.ok(!workflow.jobs.local_browser?.needs,
    'the exact-commit browser check is not hidden behind the regression job');

  const entry = REQUIRED_CHECKS.find((item) => item.name === 'Cloudflare exact-commit local browser and health');
  assert.ok(entry, 'the primary local-browser check is present in the required manifest');
  assert.equal(entry.workflow, 'Cloudflare Preview CI');
  assert.equal(entry.workflowFile, '.github/workflows/cloudflare-preview.yml');
  assert.equal(entry.job, 'local_browser');
  assert.equal(entry.classification, 'required');
  assert.deepEqual(entry.events, ['pull_request']);
});

check('Cloudflare primary checks and legacy aliases are fail-closed and synchronized', () => {
  const bun = parsed.get('cloudflare-bun.yml');
  const preview = parsed.get('cloudflare-preview.yml');
  assert.equal(bun.jobs['cloudflare-bun']?.name, 'Cloudflare Bun Verification');
  assert.equal(preview.jobs.regression?.name, 'Cloudflare required build and regression');
  for (const [document, alias, primary, legacyName] of [
    [bun, 'legacy_bun_check', 'cloudflare-bun', 'render-bun'],
    [preview, 'legacy_regression_check', 'regression', 'Render required build and regression'],
    [preview, 'legacy_local_browser_check', 'local_browser', 'Render exact-commit local browser and health'],
  ]) {
    assert.equal(document.jobs[alias]?.name, legacyName, alias + ' preserves the exact old check name');
    const workflowSource = document === bun
      ? read('.github/workflows/cloudflare-bun.yml').replace(/\r\n?/g, '\n')
      : read('.github/workflows/cloudflare-preview.yml').replace(/\r\n?/g, '\n');
    const aliasBlock = workflowSource.split(`\n  ${alias}:\n`)[1]?.split(/\n  [A-Za-z0-9_-]+:\n/)[0] || '';
    assert.ok(aliasBlock.includes(`needs: ${primary}`), alias + ' waits for its primary Cloudflare job in the workflow source');
    assert.ok((document.jobs[alias]?.if || '').includes('always()'),
      alias + ' executes its result check even when the primary job fails or skips');
  }
  for (const primaryName of [
    'Cloudflare Bun Verification',
    'Cloudflare required build and regression',
    'Cloudflare exact-commit local browser and health',
  ]) assert.ok(REQUIRED_CHECK_NAMES.includes(primaryName), primaryName + ' is required');
  for (const legacyName of [
    'render-bun',
    'Render required build and regression',
    'Render exact-commit local browser and health',
  ]) {
    assert.ok(!REQUIRED_CHECK_NAMES.includes(legacyName), legacyName + ' is only a compatibility alias');
    const entry = REQUIRED_CHECKS.find((item) => item.name === legacyName);
    assert.ok(entry && entry.classification === 'conditional' && entry.events?.includes('pull_request'),
      legacyName + ' remains a PR-only compatibility requirement for the trusted base transition');
  }
});

check('the gate workflow keeps the trusted-definition properties it claims', () => {
  const gate = parsed.get('release-gate.yml');
  assert.ok(gate, '.github/workflows/release-gate.yml exists');
  const triggers = gate.triggers;
  assert.ok(triggers.includes('push'), 'the recovery branch produces the gate on GitHub App-authored pushes');
  assert.ok(triggers.includes('pull_request'), 'runs on pull_request so the check attaches to the head SHA');
  assert.ok(!triggers.includes('pull_request_target'), 'does not use pull_request_target');
  assert.ok(!triggers.includes('workflow_run'),
    'does not create redundant gate executions after each upstream job; the PR gate owns exact-SHA polling');
  assert.ok(triggers.includes('workflow_dispatch'), 'can be verified manually');
  const permissionText = read('.github/workflows/release-gate.yml').split(/\r?\n/)
    .filter((line) => /^\s{2}[a-z-]+:\s*write\s*$/.test(line));
  assert.deepEqual(permissionText, [], 'requests no write permission');
  const text = read('.github/workflows/release-gate.yml');
  assert.match(text, /ref: \$\{\{ github\.event\.pull_request\.base\.sha \|\| github\.event\.repository\.default_branch \}\}/,
    'checks out the base commit, never the pull request head');
  assert.doesNotMatch(text, /github\.event\.pull_request\.head\.sha \}\}\s*$[\s\S]*?ref:/, 'never checks out head sha');
  assert.match(text, /node scripts\/release-gate\.mjs/, 'runs the evaluator');
  assert.match(text, /node scripts\/release-gate-fixtures\.mjs/, 'proves the gate logic before trusting it');
  assert.ok(gate.jobs['release-gate'].name === 'Release gate', 'the check is named "Release gate"');
  assert.equal(
    gate.jobs['release-gate'].if,
    "github.event_name != 'pull_request_review' || github.event.pull_request.base.ref == 'main'",
    'draft and ready PRs both execute the fail-closed gate',
  );
  assert.ok(triggers.includes('pull_request_review'));
  assert.match(text, /pull_request_review:\s+types: \[submitted, edited, dismissed\]/);
  assert.match(text, /ready_for_review/, 'converting a draft to Ready for review triggers full gate enforcement');

  assert.equal(gate.jobs['protection-status'], undefined, 'PR checks do not include the standalone enforcement probe');
  const enforcement = parsed.get('release-gate-enforcement.yml');
  assert.ok(enforcement?.jobs['protection-status'], 'the standalone enforcement probe exists');
  assert.deepEqual([...enforcement.triggers].sort(), ['schedule', 'workflow_dispatch']);
  const enforcementText = read('.github/workflows/release-gate-enforcement.yml');
  assert.match(enforcementText, /node scripts\/check-branch-protection\.mjs/, 'probes real enforcement');
  assert.match(enforcementText, /GATE_ENFORCEMENT_REQUIRED/, 'the enforcement probe retains its strict mode');

  // PR-head and review-triggered runs share one concurrency lane for the same
  // PR revision. This coalesces pending duplicate events; the active gate is
  // never cancelled, and its replacement must still complete all exact-SHA checks.
  const concurrencyBlock = text.slice(text.indexOf('concurrency:'), text.indexOf('jobs:'));
  assert.match(concurrencyBlock,
    /group:.*github\.event\.pull_request\.number \|\| inputs\.pr.*github\.event\.pull_request\.head\.sha \|\| inputs\.sha \|\| github\.sha/,
    'PR and manual evaluations are keyed by PR identity and exact revision');
  assert.match(concurrencyBlock, /cancel-in-progress: false/, 'active gate evaluations are never cancelled');
  assert.doesNotMatch(concurrencyBlock, /cancel-in-progress: true/, 'no evaluation may cancel an active PR gate');
  assert.doesNotMatch(text, /github\.event\.workflow_run|workflow_run:/,
    'the workflow has no upstream-completion trigger or stale workflow_run payload dependency');
  assert.match(text, /timeout-minutes: 130/, 'the gate job deadline exceeds the bounded evidence wait');
  assert.match(text, /Wait for all applicable exact-SHA check runs to finish/,
    'the trusted-base workflow has a preflight barrier even when the base evaluator predates polling support');
  assert.match(text, /import \{ REQUIRED_CHECKS, TRUSTED_PRODUCERS \}/,
    'the preflight reads the trusted base-branch check manifest');
  assert.match(text, /check-runs/,
    'the preflight polls GitHub check runs for the exact PR-head SHA');
  assert.match(text, /pathMatches/,
    'the preflight honours manifest path filters instead of waiting for unrelated jobs');
  assert.match(text, /RELEASE_GATE_WAIT_SECONDS/,
    'the preflight has a bounded wait');
  assert.match(text, /GATE_PR: \$\{\{ github\.event\.pull_request\.number \|\| inputs\.pr \}\}/,
    'the preflight uses the PR event or an explicit manual PR input');
  assert.match(text, /GATE_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \|\| inputs\.sha \}\}/,
    'the preflight is pinned to the exact PR head or explicitly supplied SHA');
  assert.match(text, /GATE_SOURCE_EVENT: \$\{\{ github\.event_name == 'pull_request_review' && 'pull_request' \|\| github\.event_name \}\}/,
    'review events retain pull_request conditional-check applicability');
  assert.match(text, /GATE_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \|\| inputs\.sha \|\| github\.sha \}\}/,
    'push-triggered gate runs stay pinned to the exact pushed SHA');
  assert.match(text, /github\.event_name == 'push' && github\.ref_name == 'arena\/4c4b1ebb-studioflow'/,
    'push-triggered gate waits for terminal evidence before evaluating the PR');
  assert.match(text, /if \(!repo \|\| !sha \|\| !token\)/,
    'the preflight fails closed without repository, exact SHA or API credentials');
  assert.match(text, /associatedPulls\.find/,
    'manual SHA-only checks can associate an open PR by exact commit SHA');
  assert.doesNotMatch(text, /currentPr\.draft/,
    'draft PRs are not skipped by the preflight');
  assert.doesNotMatch(text, /steps\.preflight\.outputs\.skip/,
    'draft PRs must reach the trusted evaluator');
  assert.match(text, /grep -Fq "has\('wait-for-evidence'\)" scripts\/release-gate\.mjs/,
    'discover polling support on the trusted base evaluator');
  assert.match(text, /GATE_WAIT_FOR_EVIDENCE: \$\{\{ steps\.bootstrap\.outputs\.supports_evidence_wait == 'true'/,
    'enable evaluator polling only when the trusted base supports it');
  assert.match(text, /if \[ "\$\{GATE_WAIT_FOR_EVIDENCE\}" = "true" \]; then\n\s+args\+=\(--wait-for-evidence\)/,
    'poll and report in one evaluator invocation to avoid a separate evidence fetch');

  const waitStep = text.match(/      - name: Wait for all applicable exact-SHA check runs to finish([\s\S]*?)(?=\n      - name: Evaluate trusted merge evidence)/)?.[1];
  assert.ok(waitStep, 'the compatibility preflight is present before trusted gate evaluation');
  assert.match(waitStep, /steps\.bootstrap\.outputs\.supports_evidence_wait != 'true'/,
    'the compatibility preflight runs only for base evaluators without polling support');
  const nodeSource = waitStep.match(/node --input-type=module <<'NODE'\n([\s\S]*?)\n          NODE/)?.[1];
  assert.ok(nodeSource, 'the preflight contains an inline Node module');
  const syntax = spawnSync(process.execPath, ['--check', '--input-type=module'], { input: nodeSource, encoding: 'utf8' });
  assert.equal(syntax.status, 0, 'the inline preflight JavaScript parses: '+syntax.stderr);


});

// ---------------------------------------------------------------------------
// 3. Documentation
// ---------------------------------------------------------------------------
check('05-required-checks.md documents the inventory, commands and blocker', () => {
  const docPath = 'docs/qa/nexora-stabilization/05-required-checks.md';
  assert.ok(existsSync(join(root, docPath)), `${docPath} exists`);
  const doc = read(docPath);
  for (const name of REQUIRED_CHECK_NAMES) {
    assert.ok(doc.includes(name), `document names the required check "${name}"`);
  }
  for (const token of [
    'node scripts/release-gate.mjs',
    'node scripts/release-gate-fixtures.mjs',
    'node scripts/check-branch-protection.mjs',
    'node scripts/apply-main-protection.mjs',
    'scripts/release-checks.mjs',
    'NOT_ENFORCED',
  ]) {
    assert.ok(doc.includes(token), `document references ${token}`);
  }
  const linked = [...doc.matchAll(/\.github\/workflows\/([A-Za-z0-9._-]+\.ya?ml)/g)].map((match) => match[1]);
  assert.ok(linked.length > 0, 'document links at least one workflow');
  for (const name of new Set(linked)) {
    assert.ok(existsSync(join(workflowDir, name)), `documented workflow ${name} exists`);
  }
});

console.log(`\nRelease gate verified: ${checks} checks, ${REQUIRED_CHECK_NAMES.length} required checks, ${workflowFiles.length} workflows.`);
