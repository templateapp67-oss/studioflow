// Phase 05 — repository enforcement probe.
//
// The release gate only *is* a merge gate if the repository actually requires
// the checks and a reviewed pull request. This probe reads the real
// configuration and reports it honestly instead of assuming it:
//
//   ENFORCED      main is protected/ruleset-governed, every required check is
//                 enforced, review is required, and administrators cannot bypass.
//   PARTIAL       something is configured but a requirement is missing.
//   NOT_ENFORCED  main is unprotected (`protected: false`) or no active ruleset
//                 covers it. Merge is possible without the gate.
//   BLOCKED       Required enforcement evidence is unreadable or incomplete.
//
// Exit codes: 0 ENFORCED, 1 NOT_ENFORCED/PARTIAL, 2 BLOCKED/could not determine.
//
// Env: GH_ADMIN_READ_TOKEN (preferred), GITHUB_TOKEN/GH_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL.
// Flags: --branch=<name> (default main), --repo=<owner/name>.
import { AGGREGATE_GATE_CHECK, GATE_CONFIG, REQUIRED_CHECK_NAMES } from './release-checks.mjs';

const repo = process.env.GITHUB_REPOSITORY
  || (process.argv.find((argument) => argument.startsWith('--repo=')) || '').slice('--repo='.length)
  || 'templateapp67-oss/studioflow';
// Prefer a dedicated repository-scoped GitHub App/PAT token with Administration: read.
// GITHUB_TOKEN cannot be granted repository Administration through workflow permissions.
const token = process.env.GH_ADMIN_READ_TOKEN || process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const apiBase = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
const branch = (process.argv.find((argument) => argument.startsWith('--branch=')) || '').slice('--branch='.length)
  || GATE_CONFIG.defaultBranch;

const expectedChecks = [...REQUIRED_CHECK_NAMES, AGGREGATE_GATE_CHECK];
const base = { repository: repo, branch, expectedChecks };

function emit(payload, exitCode) {
  console.log(JSON.stringify(payload, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      `## Branch enforcement: ${payload.status}`,
      '',
      `- Repository \`${repo}\` · branch \`${branch}\``,
      `- Required checks expected: ${payload.expectedChecks.length}; enforced: ${payload.enforcedChecks.length}`,
      `- \`protected\` flag: ${payload.protectedFlag}; legacy protection readable: ${payload.legacyProtectionReadable}`,
      `- Requires review: ${payload.requiresReview}; admin bypass: ${payload.adminBypass}`,
      ...(payload.missingChecks?.length ? ['', `- Missing from enforcement: ${payload.missingChecks.map((name) => `\`${name}\``).join(', ')}`] : []),
      ...(payload.blocker ? ['', `**Blocker:** ${payload.blocker}`] : []),
      ...(payload.adminAction?.length ? ['', '### Required administrator action', '', ...payload.adminAction.map((line) => `- ${line}`)] : []),
    ];
    console.log(`\n${lines.join('\n')}`);
  }
  process.exit(exitCode);
}

async function get(path) {
  try {
    const response = await fetch(`${apiBase}${path}`, {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'studioflow-enforcement-probe',
      },
      signal: AbortSignal.timeout(30000),
    });
    return { ok: response.ok, status: response.status, body: response.ok ? await response.json() : null };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

const readAccessAction =
  'Provide a repository-scoped token with repository read permissions as GH_ADMIN_READ_TOKEN.';

function blocked(blocker, evidence = {}, adminAction = [readAccessAction]) {
  emit({
    ...base,
    status: 'BLOCKED',
    enforcement: 'unknown',
    protectedFlag: null,
    legacyProtectionReadable: false,
    rulesetsReadable: false,
    enforcedChecks: [],
    missingChecks: expectedChecks,
    requiresReview: false,
    adminBypass: null,
    ...evidence,
    blocker,
    adminAction,
  }, 2);
}

if (!token) {
  blocked('GH_ADMIN_READ_TOKEN, GITHUB_TOKEN and GH_TOKEN are unavailable.');
}

const repositoryPath = `/repos/${repo}`;
const branchPath = `${repositoryPath}/branches/${encodeURIComponent(branch)}`;
const branchInfo = await get(branchPath);
if (!branchInfo.ok || typeof branchInfo.body?.protected !== 'boolean') {
  blocked(`Branch protection status could not be read (HTTP ${branchInfo.status}).`);
}
const protectedFlag = branchInfo.body.protected;
const legacy = await get(`${branchPath}/protection`);
const evidence = { protectedFlag, legacyProtectionReadable: legacy.ok };
if ((!legacy.ok && ![403, 404].includes(legacy.status))
  || (legacy.ok && typeof legacy.body?.enforce_admins?.enabled !== 'boolean')) {
  blocked(`Classic branch protection could not be verified (HTTP ${legacy.status}).`, evidence);
}

const rulesets = [];
const pageSize = 100;
for (let page = 1; ; page += 1) {
  const list = await get(`${repositoryPath}/rulesets?per_page=${pageSize}&page=${page}`);
  if (!list.ok || !Array.isArray(list.body)) {
    blocked(`Repository rulesets could not be read (HTTP ${list.status}, page ${page}).`, evidence);
  }
  rulesets.push(...list.body);
  if (list.body.length < pageSize) break;
}

const rulesetEvidence = { ...evidence, rulesetsReadable: true, rulesetCount: rulesets.length };
const activeRulesets = [];
const ref = `refs/heads/${branch}`;
let defaultBranch;
for (const entry of rulesets) {
  if (!entry || typeof entry.target !== 'string' || typeof entry.enforcement !== 'string') {
    blocked('The rulesets list contains incomplete metadata.', rulesetEvidence);
  }
  if (entry.target !== 'branch' || entry.enforcement !== 'active') continue;
  if (!Number.isSafeInteger(entry.id) || entry.id <= 0) {
    blocked('An active branch ruleset is missing a valid ID.', rulesetEvidence);
  }
  const detail = await get(`${repositoryPath}/rulesets/${entry.id}`);
  if (!detail.ok || detail.body?.enforcement !== 'active') {
    blocked(`Active branch ruleset ${entry.id} could not be verified (HTTP ${detail.status}).`, rulesetEvidence);
  }
  const { include, exclude } = detail.body.conditions?.ref_name ?? {};
  if (!Array.isArray(include) || !Array.isArray(exclude)) {
    blocked(`Active branch ruleset ${entry.id} has incomplete ref conditions.`, rulesetEvidence);
  }
  const patterns = [...include, ...exclude];
  if (patterns.some(pattern => typeof pattern !== 'string' || /[?*\[\]\\]/.test(pattern))) {
    blocked(`Active branch ruleset ${entry.id} needs manual verification of its ref patterns.`, rulesetEvidence,
      ['Inspect the ruleset ref conditions in GitHub before recording verified enforcement.']);
  }
  if (patterns.includes('~DEFAULT_BRANCH') && defaultBranch === undefined) {
    const metadata = await get(repositoryPath);
    if (!metadata.ok || typeof metadata.body?.default_branch !== 'string') {
      blocked(`The ruleset targets the default branch, which could not be verified (HTTP ${metadata.status}).`, rulesetEvidence);
    }
    defaultBranch = metadata.body.default_branch;
  }
  const matches = pattern => pattern === ref || pattern === '~ALL'
    || (pattern === '~DEFAULT_BRANCH' && branch === defaultBranch);
  if (!include.some(matches) || exclude.some(matches)) continue;

  if (!Array.isArray(detail.body.rules) || !Array.isArray(detail.body.bypass_actors)) {
    blocked(`Rules or bypass actors for active branch ruleset ${entry.id} are unavailable.`, rulesetEvidence,
      ['Have a ruleset administrator verify the rules and bypass list in GitHub.']);
  }
  activeRulesets.push(detail.body);
}

// Collect enforced contexts from rulesets and legacy protection.
const enforced = new Set();
let requiresReview = false;
let adminBypass = activeRulesets.length ? false : null;
for (const ruleset of activeRulesets) {
  for (const rule of ruleset.rules || []) {
    if (rule.type === 'required_status_checks') {
      for (const check of rule.parameters?.required_status_checks || []) enforced.add(check.context);
    }
    if (rule.type === 'pull_request' && (rule.parameters?.required_approving_review_count || 0) >= 1) requiresReview = true;
  }
  if (ruleset.bypass_actors.length) adminBypass = true;
}
if (legacy.ok) {
  for (const context of legacy.body?.required_status_checks?.contexts || []) enforced.add(context);
  for (const check of legacy.body?.required_status_checks?.checks || []) enforced.add(check.context);
  if ((legacy.body?.required_pull_request_reviews?.required_approving_review_count || 0) >= 1) requiresReview = true;
  const allow = legacy.body.required_pull_request_reviews?.bypass_pull_request_allowances;
  const classicBypass = ['users', 'teams', 'apps'].some(kind => allow?.[kind]?.length > 0)
    || legacy.body.enforce_admins.enabled === false;
  adminBypass = classicBypass || adminBypass === true;
}

const enforcedChecks = [...enforced];
const missingChecks = expectedChecks.filter((name) => !enforced.has(name));
const gateCheckRequired = enforced.has(AGGREGATE_GATE_CHECK);
const configured = protectedFlag || legacy.ok || activeRulesets.length > 0;

if (configured && adminBypass === null) {
  blocked('The branch protection or administrator bypass configuration could not be verified.', {
    ...rulesetEvidence, enforcedChecks, missingChecks, requiresReview, adminBypass,
  });
}

const status = !configured
  ? 'NOT_ENFORCED'
  : (missingChecks.length || !requiresReview || adminBypass === true ? 'PARTIAL' : 'ENFORCED');

emit({
  ...base,
  status,
  enforcement: { ENFORCED: 'verified-active', PARTIAL: 'not-verified', NOT_ENFORCED: 'none' }[status],
  protectedFlag,
  legacyProtectionReadable: legacy.ok,
  rulesetsReadable: true,
  rulesetCount: rulesets.length,
  activeRulesets: activeRulesets.map((ruleset) => ruleset.name),
  enforcedChecks,
  missingChecks,
  requiresReview,
  adminBypass,
  releaseGateRequired: gateCheckRequired,
  blocker: status === 'ENFORCED'
    ? null
    : `Branch ${branch} does not enforce all required checks, a reviewed pull request, and an empty bypass list.`,
  adminAction: status === 'ENFORCED' ? [] : [
    'Apply the ruleset in docs/qa/nexora-stabilization/05-required-checks.md §7 with an administrator token.',
    'Require the `Release gate` check as well as the other required checks, and enable "Do not allow bypassing the above settings".',
    'Re-run `node scripts/check-branch-protection.mjs` and attach the ENFORCED output to the Phase 05 report.',
  ],
}, status === 'ENFORCED' ? 0 : 1);
