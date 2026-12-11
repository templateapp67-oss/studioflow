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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CODEOWNERS_PATH,
  GATE_CONFIG,
  REQUIRED_CHECKS,
  REQUIRED_CHECK_NAMES,
  TAMPER_GUARD_PATHS,
  TRUSTED_PRODUCERS,
  codeownerPatternCovers,
  parseCodeowners,
} from './release-checks.mjs';
import { assertPathMatcher, runSelfTest, offlineSubstitutionScenario, branchModeContract } from './release-gate-fixtures.mjs';
import { waitForGateEvidence } from './release-gate.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(join(root, relative), 'utf8');

let checks = 0;
const check = (label, fn) => {
  fn();
  checks += 1;
  console.log(`PASS: ${label}`);
};

// ---------------------------------------------------------------------------
// 1. Behaviour
// ---------------------------------------------------------------------------
check('all fixture scenarios decide as specified', () => {
  const passed = runSelfTest();
  assert.equal(passed, 27, `expected 27 fixture scenarios, ran ${passed}`);
  assert.equal(assertPathMatcher(), 14, 'the path-filter matcher matches GitHub semantics');
  const substitution = offlineSubstitutionScenario();
  assert.equal(substitution.verdict, 'BLOCK');
  assert.equal(substitution.checks[0].status, 'EVIDENCE_KIND_MISMATCH');
  // Exit codes and annotations are the gate's external contract.
  assert.ok(branchModeContract() > 2, 'branch mode announces its target and never raises an error annotation');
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

const sha = 'a'.repeat(40);
const reports = REQUIRED_CHECKS.filter(({ classification, selfEvaluating }) =>
  classification === 'required' && !selfEvaluating).map(({ name }, id) => ({
  id,
  name,
  head_sha: sha,
  app: { slug: 'github-actions' },
  status: 'completed',
  conclusion: 'success',
}));
const lastCheck = reports.at(-1);
const observed = (checkRuns, headSha = sha) => ({
  sha,
  mode: 'pull-request',
  event: 'workflow_dispatch',
  pullRequest: { number: 123, headSha, state: 'open' },
  checkRuns,
});

const pending = observed([...reports.slice(0, -1), { ...lastCheck, status: 'in_progress', conclusion: null }]);
const onlyThirdParty = observed([...reports.slice(0, -1), { ...lastCheck, app: { slug: 'supabase' }, conclusion: 'skipped' }]);
const passed = observed(reports);
const failed = observed([...reports.slice(0, -1), { ...lastCheck, conclusion: 'failure' }]);
const skipped = observed([...reports.slice(0, -1), { ...lastCheck, conclusion: 'skipped' }]);
const stale = observed(reports, 'b'.repeat(40));

let elapsed;
let revisions;
async function poll(samples, waitMs = 60_000) {
  elapsed = 0;
  revisions = [];
  return waitForGateEvidence(async (revision) => {
    revisions.push(revision);
    return samples[Math.min(revisions.length - 1, samples.length - 1)];
  }, {
    waitMs,
    now: () => elapsed,
    sleep: async (ms) => { elapsed += ms; },
  });
}

const waited = await poll([onlyThirdParty, pending, passed]);
assert.equal(waited.verdict, 'PASS');
assert.deepEqual(revisions, [undefined, sha, sha], 'dispatch keeps the revision pinned while polling');
assert.equal(waited.checks.find(({ name }) => name === 'Full QA matrix (scheduled or manual)').status, 'NOT_REQUIRED_FOR_EVENT');
const timedOut = await poll([pending], 45_000);
assert.equal(elapsed, 45_000);
assert.equal(timedOut.blockers[0].status, 'PENDING');
for (const [sample, status] of [[failed, 'FAILED'], [skipped, 'SKIPPED_UNEXPECTED'], [stale, 'STALE_PULL_REQUEST_HEAD']]) {
  const blocked = await poll([sample, passed]);
  assert.equal(blocked.blockers[0].status, status);
  assert.equal(elapsed, 0, 'terminal evidence blocks without waiting');
}
console.log('PASS: gate waits for trusted PR checks, pins the revision and blocks on timeouts or terminal failures');
checks += 1;

// ---------------------------------------------------------------------------
// 2. Inventory integrity against the real workflow files
// ---------------------------------------------------------------------------
/**
 * Minimal, strict workflow inspector (no YAML dependency: adding one would
 * change the frozen `bun.lock` that the `render-bun` required check verifies).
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
    'Render required build and regression',
  ]) {
    assert.ok(REQUIRED_CHECK_NAMES.includes(required), `${required} is required`);
  }
  assert.ok(TRUSTED_PRODUCERS.includes('github-actions'), 'github-actions is a trusted producer');
  assert.ok(!REQUIRED_CHECKS.some((entry) => entry.classification === 'required' && entry.evidence === 'hosted'),
    'no pull-request requirement claims hosted evidence it cannot have');
});

check('post-merge checks are excluded so the gate cannot deadlock', () => {
  const postMerge = REQUIRED_CHECKS.filter((entry) => entry.classification === 'post-merge').map((entry) => entry.name);
  for (const name of ['Deploy to Render', 'Render exact-commit live browser and health', 'Required CI']) {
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

check('the scheduled enforcement probe is report-only unless armed, and strict when armed', () => {
  // The probe step is shell embedded in YAML, so "it looks right" is not evidence.
  // Extract the run block and execute it against a stub probe: three outcomes must
  // hold — unarmed warning path exits 0, armed path exits with the probe status,
  // and an ENFORCED probe passes with a notice.
  const workflow = read('.github/workflows/release-gate-enforcement.yml').replace(/\r\n?/g, '\n');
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
    const env = { ...process.env, GITHUB_STEP_SUMMARY: summary, GITHUB_REPOSITORY: 'owner/repo' };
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

  const inaccessible = runProbe({ probeExit: 2, required: 'true' });
  assert.equal(inaccessible.result.status, 2, 'strict mode fails when the API cannot verify enforcement');
  assert.match(inaccessible.summary, /NOT VERIFIED/, 'API errors report unverified enforcement');

  const enforced = runProbe({ probeExit: 0, required: 'true' });
  assert.equal(enforced.result.status, 0, `an ENFORCED probe must pass (exit ${enforced.result.status})`);
  assert.match(enforced.result.stdout, /::notice title=Repository enforcement::ENFORCED/, 'the protected path is a notice');
});

check('tamper-guard paths all exist in the repository', () => {
  for (const path of TAMPER_GUARD_PATHS) {
    assert.ok(existsSync(join(root, path)), `tamper-guard path ${path} exists`);
  }
  assert.ok(GATE_CONFIG.overrideLabel.length > 0, 'an override label is documented');
});

check('the gate workflow keeps the trusted-definition properties it claims', () => {
  const gate = parsed.get('release-gate.yml');
  assert.ok(gate, '.github/workflows/release-gate.yml exists');
  const triggers = gate.triggers;
  assert.ok(triggers.includes('pull_request'), 'runs on pull_request so the check attaches to the head SHA');
  assert.ok(!triggers.includes('pull_request_target'), 'does not use pull_request_target');
  assert.ok(!triggers.includes('workflow_run'), 'upstream notifications cannot start redundant evaluations');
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
  assert.match(text, /--wait-for-checks/, 'the PR gate waits for required checks');
  assert.equal(gate.jobs['release-gate'].name, 'Release gate');
  assert.deepEqual(Object.keys(gate.jobs), ['release-gate'], 'the enforcement probe never appears skipped on a PR');
  assert.doesNotMatch(text, /^concurrency:/m, 'a shared concurrency group can evict queued evaluations');

  const enforcement = parsed.get('release-gate-enforcement.yml');
  assert.ok(enforcement?.jobs['protection-status'], 'the standalone enforcement probe exists');
  assert.deepEqual(enforcement.triggers.sort(), ['schedule', 'workflow_dispatch']);
  const probe = read('.github/workflows/release-gate-enforcement.yml');
  assert.match(probe, /node scripts\/check-branch-protection\.mjs/, 'probes real enforcement');
  assert.match(probe, /GATE_ENFORCEMENT_REQUIRED/, 'the enforcement probe retains its strict mode');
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
