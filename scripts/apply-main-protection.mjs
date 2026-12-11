// Phase 05 — repository ruleset for `main`, generated from the verified manifest.
//
// This script never guesses: the required contexts come from
// scripts/release-checks.mjs, and the payload is printed for review before
// anything is applied. Applying requires repository administration permission;
// without it the script fails loudly and the administrator action stays
// documented in docs/qa/nexora-stabilization/05-required-checks.md §7.
//
// Usage:
//   node scripts/apply-main-protection.mjs --json             # the payload alone (pipeable)
//   node scripts/apply-main-protection.mjs --print            # payload + admin command
//   node scripts/apply-main-protection.mjs --diff              # compare with live rulesets
//   node scripts/apply-main-protection.mjs --preflight         # check the three prerequisites
//   node scripts/apply-main-protection.mjs --apply             # create/update (admin only)
// Env: GITHUB_TOKEN/GH_TOKEN with repository administration write permission.
import { existsSync, readFileSync } from 'node:fs';
import {
  CODEOWNERS_PATH,
  GATE_CONFIG,
  REQUIRED_CHECK_NAMES,
  TAMPER_GUARD_PATHS,
  codeownerPatternCovers,
  parseCodeowners,
} from './release-checks.mjs';

const RULESET_NAME = 'main release protection';
const apiBase = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
const repo = process.env.GITHUB_REPOSITORY || 'templateapp67-oss/studioflow';
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const branch = GATE_CONFIG.defaultBranch;
const mode = process.argv.includes('--apply')
  ? 'apply'
  : process.argv.includes('--diff')
    ? 'diff'
    : process.argv.includes('--json')
      ? 'json'
      : process.argv.includes('--preflight')
        ? 'preflight'
        : 'print';

/** The aggregate gate is required alongside every job check it aggregates. */
export const AGGREGATE_GATE_CHECK = 'Release gate';
const requiredContexts = [...new Set([...REQUIRED_CHECK_NAMES, AGGREGATE_GATE_CHECK])];

export function buildRulesetPayload() {
  return {
    name: RULESET_NAME,
    target: 'branch',
    enforcement: 'active',
    conditions: { ref_name: { include: [`refs/heads/${branch}`], exclude: [] } },
    // No bypass actors: administrators are bound by the same gate. Bypass is
    // exactly how an aggregate gate silently stops being a gate.
    bypass_actors: [],
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      {
        type: 'pull_request',
        parameters: {
          required_approving_review_count: 1,
          dismiss_stale_reviews_on_push: true,
          // Enabled on 2026-12-11 once a second collaborator with write access
          // existed (@promptaivideo4-coder). Safe because .github/CODEOWNERS
          // lists both accounts on the gate paths only: ordinary source pull
          // requests need no code-owner review, and a gate-file pull request
          // authored by one owner is approved by the other. Rollback is one
          // checkbox in the ruleset UI (or `false` here + --apply), not a
          // bypass actor.
          require_code_owner_review: true,
          require_last_push_approval: true,
          required_review_thread_resolution: true,
          allowed_merge_methods: ['merge', 'squash', 'rebase'],
        },
      },
      {
        type: 'required_status_checks',
        parameters: {
          strict_required_status_checks_policy: true,
          do_not_enforce_on_create: false,
          required_status_checks: requiredContexts.map((context) => ({ context })),
        },
      },
    ],
  };
}

async function api(path, init = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
      'user-agent': 'studioflow-ruleset',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
    },
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { ok: response.ok, status: response.status, body };
}

const payload = buildRulesetPayload();

if (mode === 'json') {
  // Machine-readable only: no comments, no hints, so it can be piped into
  // `gh api --input` without a sed filter stripping a doc line.
  console.log(JSON.stringify(payload, null, 2));
  process.exit(0);
}

if (mode === 'print') {
  console.log(JSON.stringify(payload, null, 2));
  console.log(`\n# Administrator command (requires repository administration write):`);
  console.log(`node scripts/apply-main-protection.mjs --json > /tmp/main-protection.json`);
  console.log(`gh api -X POST repos/${repo}/rulesets --input /tmp/main-protection.json   # create`);
  console.log(`gh api -X PUT  repos/${repo}/rulesets/<id>  --input /tmp/main-protection.json   # update an existing ruleset`);
  console.log(`\n# Required contexts (${requiredContexts.length}): ${requiredContexts.join(' | ')}`);
  console.log('\n# Prerequisites — run `node scripts/apply-main-protection.mjs --preflight`:');
  console.log('#   1. .github/CODEOWNERS must already exist on the base branch (ownership applies from there, not from a PR);');
  console.log('#   2. every TAMPER_GUARD_PATHS entry needs >= 2 @handle owners with write access (GitHub never counts a self-approval);');
  console.log('#   3. the applying token needs repository "Administration: write" (a repo role of admin is not enough).');
  process.exit(0);
}

if (!token) {
  console.error('apply-main-protection: GITHUB_TOKEN/GH_TOKEN with administration write is required.');
  process.exit(2);
}

if (mode === 'preflight') {
  // Three prerequisites, each verified rather than assumed. Nothing is mutated:
  // the permission probe posts an intentionally invalid ruleset body, which
  // answers 422 when the token may write and 403 when it may not.
  const baseFile = await api(`/repos/${repo}/contents/${CODEOWNERS_PATH}?ref=${encodeURIComponent(branch)}`);
  const baseText = baseFile.ok && baseFile.body?.content
    ? Buffer.from(baseFile.body.content, 'base64').toString('utf8')
    : null;
  const localPath = CODEOWNERS_PATH;
  const localText = existsSync(localPath) ? readFileSync(localPath, 'utf8') : null;

  const sourceText = baseText ?? localText;
  const source = baseText ? `default branch ${branch}` : localText ? 'working tree (NOT on the default branch yet)' : null;
  const entries = sourceText ? parseCodeowners(sourceText) : [];
  const coverage = TAMPER_GUARD_PATHS.map((guarded) => {
    const target = guarded.replace(/\/$/, '');
    const match = entries.find(({ pattern }) => codeownerPatternCovers(pattern, target));
    return { path: guarded, owners: match?.owners ?? [], covered: Boolean(match) };
  });
  const thin = coverage.filter((entry) => entry.owners.length < 2);

  // Owners must be able to review: a handle with no write access cannot satisfy
  // "Require review from Code Owners" — GitHub marks it invalid and the rule can
  // never be met. Verified per handle instead of trusted from the file.
  const handles = [...new Set(coverage.flatMap((entry) => entry.owners))];
  const access = [];
  for (const handle of handles) {
    const permission = await api(`/repos/${repo}/collaborators/${handle.replace(/^@/, '')}/permission`);
    const level = permission.ok ? permission.body?.permission ?? null : null;
    access.push({
      handle,
      permission: level,
      ok: permission.ok ? ['admin', 'maintain', 'write'].includes(level) : false,
      detail: permission.ok
        ? `${level} access`
        : permission.status === 403
          ? 'unverified: the token may not read collaborator permissions (HTTP 403)'
          : `HTTP ${permission.status} — not a collaborator of this repository`,
      unverified: permission.status === 403,
    });
  }
  const unverifiedAccess = access.filter((entry) => entry.unverified);
  const withoutWrite = access.filter((entry) => !entry.ok && !entry.unverified);

  const writeProbe = await api(`/repos/${repo}/rulesets`, { method: 'POST', body: JSON.stringify({}) });
  // 422 = authenticated + authorized, body rejected; 403 = no administration write.
  const canWrite = writeProbe.status === 422;

  const prerequisites = {
    codeownersOnBaseBranch: {
      ok: Boolean(baseText),
      detail: baseText
        ? `${CODEOWNERS_PATH} exists on ${branch}`
        : `${CODEOWNERS_PATH} is absent from ${branch}: ownership only applies from the base branch, so merge it there first`,
    },
    twoOwnersPerGatePath: {
      ok: Boolean(entries.length) && thin.length === 0,
      minimumOwners: coverage.length ? Math.min(...coverage.map((entry) => entry.owners.length)) : 0,
      source,
      uncovered: coverage.filter((entry) => !entry.covered).map((entry) => entry.path),
      thin: thin.map((entry) => ({ path: entry.path, owners: entry.owners })),
    },
    codeownerWriteAccess: {
      ok: access.length > 0 && withoutWrite.length === 0,
      owners: access.map(({ handle, permission, ok }) => ({ handle, permission, ok })),
      unverified: unverifiedAccess.map((entry) => entry.handle),
      withoutWrite: withoutWrite.map((entry) => ({ handle: entry.handle, detail: entry.detail })),
    },
    administrationWrite: {
      ok: canWrite,
      httpStatus: writeProbe.status,
      detail: canWrite
        ? 'token may create rulesets'
        : `HTTP ${writeProbe.status} — requires repository "Administration: write"; a role of admin on the repository is not sufficient for an installation token`,
    },
  };
  const blockers = Object.entries(prerequisites)
    .filter(([, value]) => !value.ok)
    .map(([name]) => name);

  console.log(JSON.stringify({
    repository: repo,
    branch,
    prerequisites,
    warnings: unverifiedAccess.length
      ? ['could not verify write access for ' + unverifiedAccess.map((entry) => entry.handle).join(', ') + ': the token may not read collaborator permissions']
      : [],
    blockers,
    verdict: blockers.length ? 'NOT_READY' : 'READY',
    nextStep: blockers.includes('administrationWrite')
      ? 'A repository administrator must apply the ruleset: Settings -> Rules -> Rulesets -> New branch ruleset (see docs §7.3 Option A), or run --apply with an admin-capable token.'
      : blockers.length
        ? 'Resolve the failing prerequisites, then re-run --preflight.'
        : 'Run --apply (or follow the UI steps), then --diff (IN_SYNC) and check-branch-protection.mjs (ENFORCED).',
  }, null, 2));
  process.exit(blockers.length ? 1 : 0);
}

const list = await api(`/repos/${repo}/rulesets`);
if (!list.ok) {
  console.error(`apply-main-protection: cannot read rulesets (HTTP ${list.status}): ${JSON.stringify(list.body).slice(0, 300)}`);
  console.error('The token lacks repository administration permission. See docs/qa/nexora-stabilization/05-required-checks.md §7 for the exact administrator action.');
  process.exit(2);
}

const existing = (list.body || []).find((entry) => entry.name === payload.name && entry.target === 'branch');

if (mode === 'diff') {
  const detail = existing ? await api(`/repos/${repo}/rulesets/${existing.id}`) : { ok: true, body: null };
  const live = detail.ok ? detail.body : null;
  const liveContexts = new Set();
  for (const rule of live?.rules || []) {
    if (rule.type === 'required_status_checks') {
      for (const check of rule.parameters?.required_status_checks || []) liveContexts.add(check.context);
    }
  }
  const missing = requiredContexts.filter((context) => !liveContexts.has(context));
  const rules = live?.rules || [];
  const reviewRule = rules.find((rule) => rule.type === 'pull_request');
  const statusRule = rules.find((rule) => rule.type === 'required_status_checks');
  console.log(JSON.stringify({
    repository: repo,
    branch,
    rulesetPresent: Boolean(existing),
    rulesetId: existing?.id ?? null,
    rulesetEnforcement: live?.enforcement || null,
    liveRuleTypes: rules.map((rule) => rule.type),
    liveRequiredApprovals: reviewRule?.parameters?.required_approving_review_count ?? null,
    liveRequireCodeOwnerReview: reviewRule?.parameters?.require_code_owner_review ?? null,
    liveStrictPolicy: statusRule?.parameters?.strict_required_status_checks_policy ?? null,
    liveRequiredContexts: [...liveContexts],
    missingContexts: missing,
    bypassActors: (live?.bypass_actors || []).length,
    verdict: existing && !missing.length && (live?.bypass_actors || []).length === 0 ? 'IN_SYNC' : 'DRIFTED',
  }, null, 2));
  process.exit(existing && !missing.length && (live?.bypass_actors || []).length === 0 ? 0 : 1);
}

const result = existing
  ? await api(`/repos/${repo}/rulesets/${existing.id}`, { method: 'PUT', body: JSON.stringify(payload) })
  : await api(`/repos/${repo}/rulesets`, { method: 'POST', body: JSON.stringify(payload) });

if (!result.ok) {
  console.error(`apply-main-protection: HTTP ${result.status} ${JSON.stringify(result.body).slice(0, 500)}`);
  console.error('Not applied. Required administrator permission: repository "Administration: write" (or a classic token with `admin:repo_hook`/repo admin scope).');
  process.exit(2);
}
console.log(JSON.stringify({ applied: true, rulesetId: result.body?.id, name: result.body?.name, enforcement: result.body?.enforcement, requiredContexts }, null, 2));
console.log('\nVerify with: node scripts/check-branch-protection.mjs');
