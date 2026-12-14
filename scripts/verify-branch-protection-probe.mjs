// Drives scripts/check-branch-protection.mjs against a local fake GitHub API.
// Every scenario asserts the verdict AND the exit code, because the enforcement
// workflow keys off the exit code: an API failure must never read as a verdict.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { REQUIRED_CHECK_NAMES } from './release-checks.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'owner/repo';
const ALL_CHECKS = [...REQUIRED_CHECK_NAMES, 'Release gate'];

const json = (status, body) => ({ status, body });
const notProtected = json(404, { message: 'Branch not protected' });
const forbidden = json(403, { message: 'Resource not accessible by integration' });
const ruleset = (overrides = {}) => ({
  id: 1, name: 'main-gate', target: 'branch', enforcement: 'active',
  conditions: { ref_name: { include: ['refs/heads/main'], exclude: [] } },
  bypass_actors: [],
  rules: [
    { type: 'required_status_checks', parameters: { required_status_checks: ALL_CHECKS.map((context) => ({ context })) } },
    { type: 'pull_request', parameters: { required_approving_review_count: 1 } },
  ],
  ...overrides,
});

/** routes: map of "path" -> response or array of responses (consumed in order, last repeats). */
async function run(routes, { branch = 'main', env = {} } = {}) {
  const hits = [];
  const server = createServer((req, res) => {
    const path = req.url.split('?')[0];
    hits.push(path);
    let route = routes[path];
    if (Array.isArray(route)) route = route.length > 1 ? route.shift() : route[0];
    if (!route) route = json(404, { message: 'Not Found' });
    res.writeHead(route.status, { 'content-type': 'application/json' });
    res.end(typeof route.body === 'string' ? route.body : JSON.stringify(route.body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const summary = join(mkdtempSync(join(tmpdir(), 'probe-')), 'summary.md');
  writeFileSync(summary, '');
  const child = spawn(process.execPath, ['scripts/check-branch-protection.mjs', `--branch=${branch}`], {
    cwd: root,
    env: {
      PATH: process.env.PATH, GITHUB_TOKEN: 'test-token', GITHUB_REPOSITORY: REPO,
      GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`, GITHUB_STEP_SUMMARY: summary,
      PROBE_RETRY_DELAY_MS: '0', ...env,
    },
  });
  let stdout = ''; let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const code = await new Promise((resolve) => child.on('close', resolve));
  server.close();
  let payload = null;
  try { payload = JSON.parse(stdout); } catch { /* asserted by callers via stdout */ }
  return { code, payload, stdout, stderr, summary: readFileSync(summary, 'utf8'), hits };
}

const P = `/repos/${REPO}`;
const base = (extra = {}) => ({
  [`${P}/branches/main`]: json(200, { name: 'main', protected: true }),
  [P]: json(200, { default_branch: 'main' }),
  [`${P}/rulesets`]: json(200, [{ id: 1, name: 'main-gate', target: 'branch', enforcement: 'active' }]),
  [`${P}/rulesets/1`]: json(200, ruleset()),
  [`${P}/branches/main/protection`]: notProtected,
  ...extra,
});

let checks = 0;
async function scenario(name, fn) {
  try { await fn(); checks += 1; console.log(`PASS: ${name}`); }
  catch (error) { console.error(`FAIL: ${name}\n${error.stack}`); process.exitCode = 1; }
}

await scenario('active ruleset with every check, review and no bypass is ENFORCED (exit 0)', async () => {
  const r = await run(base());
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.payload.status, 'ENFORCED');
  assert.equal(r.payload.releaseGateRequired, true);
  assert.equal(r.payload.adminBypass, false);
});

await scenario('the step summary goes to the summary file and never pollutes the JSON on stdout', async () => {
  const r = await run(base());
  assert.ok(r.payload, 'stdout is exactly one JSON document');
  assert.match(r.summary, /## Branch enforcement: ENFORCED/);
  assert.doesNotMatch(r.stdout, /## Branch enforcement/);
});

await scenario('truly unprotected branch (protected:false, rulesets readable) is NOT_ENFORCED (exit 1)', async () => {
  const r = await run(base({
    [`${P}/branches/main`]: json(200, { name: 'main', protected: false }),
    [`${P}/rulesets`]: json(200, []),
  }));
  assert.equal(r.code, 1);
  assert.equal(r.payload.status, 'NOT_ENFORCED');
});

await scenario('unprotected branch whose protection detail is 403 stays NOT_ENFORCED (documented token limit)', async () => {
  const r = await run(base({
    [`${P}/branches/main`]: json(200, { name: 'main', protected: false }),
    [`${P}/rulesets`]: json(200, []),
    [`${P}/branches/main/protection`]: forbidden,
  }));
  assert.equal(r.code, 1);
  assert.equal(r.payload.status, 'NOT_ENFORCED');
  assert.match(r.payload.blocker, /HTTP 403/);
});

await scenario('rulesets unreadable (403) never yields NOT_ENFORCED — BLOCKED (exit 2)', async () => {
  const r = await run(base({
    [`${P}/branches/main`]: json(200, { name: 'main', protected: false }),
    [`${P}/rulesets`]: forbidden,
    [`${P}/branches/main/protection`]: forbidden,
  }));
  assert.equal(r.code, 2);
  assert.equal(r.payload.status, 'BLOCKED');
});

await scenario('a 500 on the ruleset list is BLOCKED, not "no rulesets" (false NOT_ENFORCED/PARTIAL)', async () => {
  const r = await run(base({ [`${P}/rulesets`]: json(500, { message: 'boom' }) }));
  assert.equal(r.code, 2);
  assert.equal(r.payload.status, 'BLOCKED');
  assert.match(r.payload.blocker, /ruleset list/i);
});

await scenario('a 500 on branch-protection detail is BLOCKED', async () => {
  const r = await run(base({ [`${P}/branches/main/protection`]: json(502, { message: 'bad gateway' }) }));
  assert.equal(r.code, 2);
  assert.equal(r.payload.status, 'BLOCKED');
});

await scenario('a transient 503 is retried and the real verdict wins', async () => {
  const r = await run(base({ [`${P}/rulesets/1`]: [json(503, { message: 'retry' }), json(200, ruleset())] }));
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.payload.status, 'ENFORCED');
});

await scenario('a ruleset detail that fails with 500 is BLOCKED', async () => {
  const r = await run(base({ [`${P}/rulesets/1`]: json(500, { message: 'boom' }) }));
  assert.equal(r.code, 2);
});

await scenario('invalid token (401) is BLOCKED', async () => {
  const r = await run({ [`${P}/branches/main`]: json(401, { message: 'Bad credentials' }) });
  assert.equal(r.code, 2);
  assert.equal(r.payload.status, 'BLOCKED');
});

await scenario('missing branch (404) is BLOCKED with branchExists:false', async () => {
  const r = await run(base({ [`${P}/branches/main`]: json(404, { message: 'Branch not found' }) }));
  assert.equal(r.code, 2);
  assert.equal(r.payload.status, 'BLOCKED');
  assert.equal(r.payload.branchExists, false);
  assert.match(r.payload.blocker, /does not exist/);
});

await scenario('a feature/ branch name is URL-encoded per segment and checked', async () => {
  const r = await run({
    [`${P}/branches/release/2026.12`]: json(200, { name: 'release/2026.12', protected: true }),
    [P]: json(200, { default_branch: 'main' }),
    [`${P}/rulesets`]: json(200, [{ id: 7, name: 'releases', target: 'branch', enforcement: 'active' }]),
    [`${P}/rulesets/7`]: json(200, ruleset({ id: 7, name: 'releases', conditions: { ref_name: { include: ['refs/heads/release/*'], exclude: [] } } })),
    [`${P}/branches/release/2026.12/protection`]: notProtected,
  }, { branch: 'release/2026.12' });
  assert.equal(r.code, 0, r.stdout + r.stderr);
});

await scenario('hostile branch / repo input is rejected before any request', async () => {
  const r = await run(base(), { branch: 'main?x=1' });
  assert.equal(r.code, 2);
  assert.deepEqual(r.hits, []);
  const repoBad = await run(base(), { env: { GITHUB_REPOSITORY: 'owner/repo/../x' } });
  assert.equal(repoBad.code, 2);
});

await scenario('missing token is BLOCKED with no request', async () => {
  const r = await run(base(), { env: { GITHUB_TOKEN: '', GH_TOKEN: '' } });
  assert.equal(r.code, 2);
  assert.deepEqual(r.hits, []);
});

await scenario('ruleset in evaluate mode is not enforcement', async () => {
  const r = await run(base({
    [`${P}/branches/main`]: json(200, { name: 'main', protected: false }),
    [`${P}/rulesets`]: json(200, [{ id: 1, name: 'main-gate', target: 'branch', enforcement: 'evaluate' }]),
    [`${P}/rulesets/1`]: json(200, ruleset({ enforcement: 'evaluate' })),
  }));
  assert.equal(r.code, 1);
  assert.equal(r.payload.status, 'NOT_ENFORCED');
  assert.deepEqual(r.payload.evaluateOnlyRulesets, ['main-gate']);
});

await scenario('ruleset matching: glob include covers the branch', async () => {
  const r = await run(base({ [`${P}/rulesets/1`]: json(200, ruleset({ conditions: { ref_name: { include: ['refs/heads/ma*'], exclude: [] } } })) }));
  assert.equal(r.code, 0, r.stdout);
});

await scenario('ruleset matching: a glob that does not match leaves the branch uncovered', async () => {
  const r = await run(base({
    [`${P}/branches/main`]: json(200, { name: 'main', protected: false }),
    [`${P}/rulesets/1`]: json(200, ruleset({ conditions: { ref_name: { include: ['refs/heads/release/*'], exclude: [] } } })),
  }));
  assert.equal(r.code, 1);
  assert.equal(r.payload.status, 'NOT_ENFORCED');
});

await scenario('ruleset matching: `*` does not cross `/`, `**` does', async () => {
  const single = await run(base({
    [`${P}/branches/main`]: json(200, { name: 'main', protected: false }),
    [`${P}/rulesets/1`]: json(200, ruleset({ conditions: { ref_name: { include: ['refs/heads/*/*'], exclude: [] } } })),
  }));
  assert.equal(single.payload.status, 'NOT_ENFORCED');
  const double = await run(base({ [`${P}/rulesets/1`]: json(200, ruleset({ conditions: { ref_name: { include: ['refs/**'], exclude: [] } } })) }));
  assert.equal(double.payload.status, 'ENFORCED');
});

await scenario('ruleset matching: an exclude pattern removes the branch', async () => {
  const r = await run(base({
    [`${P}/branches/main`]: json(200, { name: 'main', protected: false }),
    [`${P}/rulesets/1`]: json(200, ruleset({ conditions: { ref_name: { include: ['~ALL'], exclude: ['refs/heads/main'] } } })),
  }));
  assert.equal(r.payload.status, 'NOT_ENFORCED');
});

await scenario('ruleset matching: ~DEFAULT_BRANCH only covers the default branch', async () => {
  const hit = await run(base({ [`${P}/rulesets/1`]: json(200, ruleset({ conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } } })) }));
  assert.equal(hit.payload.status, 'ENFORCED');
  const miss = await run(base({
    [P]: json(200, { default_branch: 'trunk' }),
    [`${P}/branches/main`]: json(200, { name: 'main', protected: false }),
    [`${P}/rulesets/1`]: json(200, ruleset({ conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } } })),
  }));
  assert.equal(miss.payload.status, 'NOT_ENFORCED', 'main is not the default branch, so ~DEFAULT_BRANCH does not cover it');
});

await scenario('~DEFAULT_BRANCH with an unreadable default branch is BLOCKED, never a verdict', async () => {
  const r = await run(base({
    [P]: json(500, { message: 'boom' }),
    [`${P}/branches/main`]: json(200, { name: 'main', protected: false }),
    [`${P}/rulesets/1`]: json(200, ruleset({ conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } } })),
  }));
  assert.equal(r.code, 2);
});

await scenario('an always-bypass actor of any type makes the ruleset PARTIAL', async () => {
  for (const actor_type of ['OrganizationAdmin', 'RepositoryRole', 'Team', 'Integration', 'DeployKey']) {
    const r = await run(base({ [`${P}/rulesets/1`]: json(200, ruleset({ bypass_actors: [{ actor_id: 1, actor_type, bypass_mode: 'always' }] })) }));
    assert.equal(r.code, 1, actor_type);
    assert.equal(r.payload.status, 'PARTIAL', actor_type);
  }
  const prOnly = await run(base({ [`${P}/rulesets/1`]: json(200, ruleset({ bypass_actors: [{ actor_id: 1, actor_type: 'Team', bypass_mode: 'pull_request' }] })) }));
  assert.equal(prOnly.code, 1);
  assert.equal(prOnly.payload.status, 'PARTIAL', 'pull_request-mode bypass can waive checks and approval');
});

await scenario('legacy enforce_admins:true cannot erase a ruleset bypass', async () => {
  const r = await run(base({
    [`${P}/rulesets/1`]: json(200, ruleset({ bypass_actors: [{ actor_id: 1, actor_type: 'RepositoryRole', bypass_mode: 'always' }] })),
    [`${P}/branches/main/protection`]: json(200, { enforce_admins: { enabled: true }, required_status_checks: { contexts: ALL_CHECKS } }),
  }));
  assert.equal(r.payload.adminBypass, true);
  assert.equal(r.payload.status, 'PARTIAL');
});

await scenario('legacy protection alone can be ENFORCED (contexts + checks + review + enforce_admins)', async () => {
  const r = await run({
    [`${P}/branches/main`]: json(200, { name: 'main', protected: true }),
    [P]: json(200, { default_branch: 'main' }),
    [`${P}/rulesets`]: json(200, []),
    [`${P}/branches/main/protection`]: json(200, {
      enforce_admins: { enabled: true },
      required_pull_request_reviews: { required_approving_review_count: 1 },
      required_status_checks: { contexts: REQUIRED_CHECK_NAMES, checks: [{ context: 'Release gate' }] },
    }),
  });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.payload.status, 'ENFORCED');
});

await scenario('missing checks are PARTIAL when everything was readable (exit 1)', async () => {
  const r = await run(base({ [`${P}/rulesets/1`]: json(200, ruleset({ rules: [{ type: 'pull_request', parameters: { required_approving_review_count: 1 } }] })) }));
  assert.equal(r.code, 1);
  assert.equal(r.payload.status, 'PARTIAL');
  assert.deepEqual(r.payload.missingChecks, REQUIRED_CHECK_NAMES, 'every manifest check is reported missing');
});

await scenario('PARTIAL is withheld (BLOCKED) when part of the configuration was unreadable', async () => {
  const r = await run(base({
    [`${P}/rulesets/1`]: json(200, ruleset({ rules: [{ type: 'pull_request', parameters: { required_approving_review_count: 1 } }] })),
    [`${P}/branches/main/protection`]: forbidden,
  }));
  assert.equal(r.code, 2);
  assert.equal(r.payload.status, 'BLOCKED');
});

await scenario('unreadable extra enforcement source prevents a verified verdict', async () => {
  const r = await run(base({ [`${P}/branches/main/protection`]: forbidden }));
  assert.equal(r.code, 2, r.stdout);
  assert.equal(r.payload.status, 'BLOCKED');
});

await scenario('protected:true but nothing readable is BLOCKED', async () => {
  const r = await run(base({ [`${P}/rulesets`]: forbidden, [`${P}/branches/main/protection`]: forbidden }));
  assert.equal(r.code, 2);
});

await scenario('aggregate Release gate missing is PARTIAL', async () => {
  const r = await run(base({ [`${P}/rulesets/1`]: json(200, ruleset({ rules: [
    { type: 'required_status_checks', parameters: { required_status_checks: REQUIRED_CHECK_NAMES.map((context) => ({ context })) } },
    { type: 'pull_request', parameters: { required_approving_review_count: 1 } },
  ] })) }));
  assert.equal(r.code, 1);
  assert.equal(r.payload.releaseGateRequired, false);
});
await scenario('omitted bypass actors cannot prove enforcement', async () => {
  const r = await run(base({ [`${P}/rulesets/1`]: json(200, ruleset({ bypass_actors: undefined })) }));
  assert.equal(r.code, 2);
  assert.equal(r.payload.status, 'BLOCKED');
});
await scenario('malformed branch flag cannot prove absence of protection', async () => {
  const r = await run(base({ [`${P}/branches/main`]: json(200, { name: 'main' }) }));
  assert.equal(r.code, 2);
  assert.equal(r.payload.status, 'BLOCKED');
});
console.log(`\nBranch protection probe verified: ${checks} scenarios.`);
