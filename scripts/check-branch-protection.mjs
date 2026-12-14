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
//   BLOCKED       enforcement cannot be verified either way: the branch does not
//                 exist, the API failed or rate-limited, or the token cannot read
//                 enough of the configuration to support a negative verdict.
//
// A negative verdict (NOT_ENFORCED / PARTIAL) is only ever reported from evidence
// that was read successfully. An API error, an unreadable endpoint or a missing
// branch is never converted into "not enforced" — it is BLOCKED.
//
// Exit codes: 0 ENFORCED, 1 NOT_ENFORCED/PARTIAL, 2 BLOCKED/could not determine.
//
// Env: GITHUB_TOKEN/GH_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL,
//      GITHUB_STEP_SUMMARY, PROBE_RETRY_DELAY_MS (default 1000).
// Flags: --branch=<n> (default main), --repo=<owner/name>.
import { appendFileSync } from 'node:fs';
import { GATE_CONFIG, REQUIRED_CHECK_NAMES } from './release-checks.mjs';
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
const retryDelayMs = Number(process.env.PROBE_RETRY_DELAY_MS ?? 1000);

const expectedChecks = [...REQUIRED_CHECK_NAMES, AGGREGATE_GATE_CHECK];
const base = { repository: repo, branch, expectedChecks };

// Fields every payload carries so the summary and downstream readers never see `undefined`.
const EMPTY = {
  enforcedChecks: [],
  missingChecks: REQUIRED_CHECK_NAMES,
  requiresReview: false,
  adminBypass: null,
  protectedFlag: null,
  legacyProtectionReadable: false,
};

function emit(payload, exitCode) {
  const full = { ...EMPTY, ...payload };
  console.log(JSON.stringify(full, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) {
    // The summary goes to the step-summary file, never to stdout: workflows redirect
    // stdout into the JSON evidence file and mixed-in markdown would corrupt it.
    const lines = [
      `## Branch enforcement: ${full.status}`,
      '',
      `- Repository \`${repo}\` · branch \`${branch}\``,
      `- Required checks expected: ${full.expectedChecks.length}; enforced: ${full.enforcedChecks.length}`,
      `- \`protected\` flag: ${full.protectedFlag}; legacy protection readable: ${full.legacyProtectionReadable}`,
      `- Requires review: ${full.requiresReview}; admin bypass: ${full.adminBypass}`,
      ...(full.missingChecks?.length ? ['', `- Missing from enforcement: ${full.missingChecks.map((name) => `\`${name}\``).join(', ')}`] : []),
      ...(full.blocker ? ['', `**Blocker:** ${full.blocker}`] : []),
      ...(full.adminAction?.length ? ['', '### Required administrator action', '', ...full.adminAction.map((line) => `- ${line}`)] : []),
    ];
    try {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
    } catch (error) {
      console.error(`could not write the step summary: ${error.message}`);
    }
  }
  process.exit(exitCode);
}

function blocked(blocker, extra = {}) {
  emit({ ...base, status: 'BLOCKED', enforcement: 'unknown', blocker, ...extra }, 2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const transient = (status) => status === 0 || status === 429 || status >= 500;

/** One GET with bounded retries on transient failures (network, 429, 5xx). */
async function get(path) {
  let last;
  for (let attempt = 0; attempt < 3; attempt += 1) {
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
      const text = await response.text();
      let body = text;
      try { body = text ? JSON.parse(text) : null; } catch { /* keep the raw text */ }
      const message = typeof body === 'object' && body ? String(body.message || '') : String(text).slice(0, 200);
      last = { ok: response.ok, status: response.status, body: response.ok ? body : text, message, path };
    } catch (error) {
      last = { ok: false, status: 0, body: `network error: ${error.message}`, message: `network error: ${error.message}`, path };
    }
    if (!transient(last.status) || attempt === 2) break;
    await sleep(retryDelayMs * (attempt + 1));
  }
  return last;
}

/** Follow `page=` pagination for list endpoints. Reports a truncated list as incomplete. */
async function getAll(path, { maxPages = 10 } = {}) {
  const items = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const result = await get(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    if (!result.ok) return { ...result, items: null };
    if (!Array.isArray(result.body)) return { ...result, ok: false, status: 0, message: 'unexpected non-array response', items: null };
    items.push(...result.body);
    if (result.body.length < 100) return { ok: true, status: 200, items, truncated: false };
  }
  return { ok: true, status: 200, items, truncated: true };
}

/** GitHub ref-name patterns: `*` stays inside a path segment, `**` crosses `/`, `?` is one non-`/` character. */
function refPatternMatches(pattern, ref) {
  // Dynamic programming avoids regex compilation and exponential backtracking.
  // Each row represents the ref prefixes matched by the pattern so far.
  let previous = new Uint8Array(ref.length + 1);
  previous[0] = 1;
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    const next = new Uint8Array(ref.length + 1);
    if (char === '*') {
      const crossesSlash = pattern[index + 1] === '*';
      if (crossesSlash) index += 1;
      next[0] = previous[0];
      for (let pos = 1; pos <= ref.length; pos += 1) {
        next[pos] = previous[pos] || ((crossesSlash || ref[pos - 1] !== '/') && next[pos - 1]) ? 1 : 0;
      }
    } else {
      for (let pos = 1; pos <= ref.length; pos += 1) {
        next[pos] = previous[pos - 1] && (char === '?' ? ref[pos - 1] !== '/' : char === ref[pos - 1]) ? 1 : 0;
      }
    }
    previous = next;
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
  return previous[ref.length] === 1;
}

/**
 * Does a ruleset's ref_name condition cover this branch?
 * Returns true / false, or null when the answer depends on the default branch name and it is unknown.
 */
function rulesetCoversBranch(refName, branchName, defaultBranch) {
  const ref = `refs/heads/${branchName}`;
  const matches = (pattern) => {
    if (pattern === '~ALL') return true;
    if (pattern === '~DEFAULT_BRANCH') return defaultBranch === null ? null : defaultBranch === branchName;
    return refPatternMatches(pattern, ref);
  };
  let unknown = false;
  const test = (patterns) => {
    let hit = false;
    for (const pattern of patterns) {
      const result = matches(pattern);
      if (result === null) unknown = true;
      else if (result) hit = true;
    }
    return hit;
  };
  const included = test(refName?.include || []);
  const excluded = test(refName?.exclude || []);
  if (unknown && !(included && excluded)) return null;
  return included && !excluded;
}

if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
  blocked(`The repository "${repo}" is not a valid owner/name pair.`);
}
if (!/^[A-Za-z0-9_.\-/]+$/.test(branch) || branch.includes('..') || branch.startsWith('/') || branch.endsWith('/')) {
  blocked(`The branch name "${branch}" contains unsupported characters.`);
}
if (!token) {
  blocked('GITHUB_TOKEN/GH_TOKEN is unavailable; repository enforcement cannot be verified.');
}

const branchPath = branch.split('/').map(encodeURIComponent).join('/');
const apiFailure = (result, what) =>
  `${what} could not be read (HTTP ${result.status || 'network'}: ${String(result.message || result.body).slice(0, 160)}).`;

// 1. The branch itself. A missing branch has nothing to enforce and nothing to verify.
const branchInfo = await get(`/repos/${repo}/branches/${branchPath}`);
if (branchInfo.status === 404) {
  blocked(`Branch \`${branch}\` does not exist in ${repo} (HTTP 404), so there is no protection to verify.`, {
    branchExists: false,
    adminAction: [`Create or restore \`${branch}\`, or pass --branch=<existing branch>, then re-run the probe.`],
  });
}
if (!branchInfo.ok) {
  blocked(apiFailure(branchInfo, `Branch \`${branch}\``) + ' No verdict is possible.');
}
if (typeof branchInfo.body?.protected !== 'boolean') blocked('Malformed branch protection flag; no verdict is possible.');
const protectedFlag = branchInfo.body.protected;

// 2. Default branch name (only needed to resolve `~DEFAULT_BRANCH` ruleset targets).
const repoInfo = await get(`/repos/${repo}`);
const defaultBranch = repoInfo.ok && repoInfo.body?.default_branch ? String(repoInfo.body.default_branch) : null;

// 3. Rulesets, then legacy branch protection.
const rulesetList = await getAll(`/repos/${repo}/rulesets`);
if (!rulesetList.ok && transient(rulesetList.status)) {
  blocked(apiFailure(rulesetList, 'The ruleset list') + ' No verdict is possible.', { protectedFlag });
}
const legacy = await get(`/repos/${repo}/branches/${branchPath}/protection`);
if (transient(legacy.status) || legacy.status === 401) {
  blocked(apiFailure(legacy, 'Branch-protection detail') + ' No verdict is possible.', { protectedFlag });
}
// "Branch not protected" is GitHub's definitive answer that no legacy rule exists. Any other 403/404
// means the token is not allowed to see the rule, which is an unknown, not a negative.
const legacyAbsent = legacy.status === 404 && /branch not protected/i.test(legacy.message);
const legacyUnreadable = !legacy.ok && !legacyAbsent;

const gaps = [];
if (!rulesetList.ok) gaps.push(`rulesets unreadable (HTTP ${rulesetList.status})`);
if (rulesetList.ok && rulesetList.truncated) gaps.push('ruleset list truncated at 1000 entries');
if (legacyUnreadable) gaps.push(`legacy branch-protection detail unreadable (HTTP ${legacy.status})`);

const activeRulesets = [];
const evaluateOnlyRulesets = [];
if (rulesetList.ok) {
  for (const entry of rulesetList.items) {
    if (entry.target !== 'branch') continue;
    if (entry.enforcement === 'disabled') continue;
    const detail = await get(`/repos/${repo}/rulesets/${entry.id}`);
    if (!detail.ok) {
      if (transient(detail.status) || detail.status === 401) {
        blocked(apiFailure(detail, `Ruleset ${entry.id}`) + ' No verdict is possible.', { protectedFlag });
      }
      gaps.push(`ruleset "${entry.name || entry.id}" unreadable (HTTP ${detail.status})`);
      continue;
    }
    if (!detail.body || !Array.isArray(detail.body.rules) || !Array.isArray(detail.body.conditions?.ref_name?.include) || !Array.isArray(detail.body.conditions?.ref_name?.exclude)) {
      blocked(`Malformed ruleset ${entry.id}; no verdict is possible.`, { protectedFlag });
    }
    const covers = rulesetCoversBranch(detail.body.conditions.ref_name, branch, defaultBranch);
    if (covers === null) {
      gaps.push(`ruleset "${detail.body.name || entry.id}" targets ~DEFAULT_BRANCH and the default branch is unknown`);
      continue;
    }
    if (!covers) continue;
    if (detail.body.enforcement === 'active') activeRulesets.push(detail.body);
    else evaluateOnlyRulesets.push(detail.body.name || String(entry.id));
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

// 4. Collect what is actually enforced.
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
  // Pull-request bypass can also waive required checks and approvals. Missing actor data is not evidence of no bypass.
  if (!Array.isArray(ruleset.bypass_actors)) blocked('Ruleset bypass actors are unreadable; no verdict is possible.', { protectedFlag });
  if (ruleset.bypass_actors.length > 0) adminBypass = true;
  else if (adminBypass === null) adminBypass = false;
}
if (legacy.ok) {
  const required = legacy.body.required_status_checks || {};
  for (const context of required.contexts || []) enforced.add(context);
  for (const check of required.checks || []) if (check?.context) enforced.add(check.context);
  if ((legacy.body.required_pull_request_reviews?.required_approving_review_count || 0) >= 1) requiresReview = true;
  // A bypass found anywhere stays a bypass: legacy `enforce_admins: true` must not erase a ruleset bypass.
  if (legacy.body.enforce_admins?.enabled === false) adminBypass = true;
  else if (legacy.body.enforce_admins?.enabled === true && adminBypass !== true) adminBypass = false;
}

const enforcedChecks = [...enforced];
const missingChecks = REQUIRED_CHECK_NAMES.filter((name) => !enforced.has(name));
const gateCheckRequired = enforced.has('Release gate');
const configured = activeRulesets.length > 0 || legacy.ok;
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

const common = {
  ...base,
  status,
  enforcement: { ENFORCED: 'verified-active', PARTIAL: 'not-verified', NOT_ENFORCED: 'none' }[status],
  protectedFlag,
  legacyProtectionReadable: legacy.ok,
  rulesetsReadable: true,
  rulesetCount: rulesets.length,
  activeRulesets: activeRulesets.map((ruleset) => ruleset.name),
  evaluateOnlyRulesets,
  evidenceGaps: gaps,
  enforcedChecks,
  missingChecks,
  requiresReview,
  adminBypass,
};

if (!configured) {
  // `protected: false` is authoritative only when rulesets were fully readable: nothing was hidden from us.
  if (protectedFlag === false && rulesetList.ok && !rulesetList.truncated && !gaps.some((gap) => gap.startsWith('ruleset '))) {
    emit({
      ...common,
      status: 'NOT_ENFORCED',
      enforcement: 'none',
      rulesetCount: rulesetList.items.length,
      requiresReview: false,
      adminBypass: null,
      enforcedChecks: [],
      missingChecks: REQUIRED_CHECK_NAMES,
      blocker: `${branch} is unprotected (\`protected: false\`) and no active ruleset targets it${legacyUnreadable ? `; the branch-protection detail endpoint returns HTTP ${legacy.status}, so this token cannot configure it either` : ''}. Merge is possible without any required check.`,
      adminAction: [
        ...(legacyUnreadable ? ['Grant the automation identity repository "Administration: read and write" (or run the commands below with an administrator token).'] : []),
        'As a repository administrator, apply the ruleset in docs/qa/nexora-stabilization/05-required-checks.md §7 — `node scripts/apply-main-protection.mjs --print` emits the exact payload.',
        'Require the `Release gate` check in addition to the twelve job checks, so the aggregate gate itself blocks merge.',
        'Re-run `node scripts/check-branch-protection.mjs`; enforcement may only be reported once it prints status ENFORCED.',
      ],
    }, 1);
  }
  blocked(`${branch} reports \`protected: ${protectedFlag}\` but its configuration could not be read in full (${gaps.join('; ') || 'no readable rule found'}); enforcement cannot be verified.`, {
    ...common,
    adminAction: ['Grant the automation identity repository "Administration: read", then re-run this probe.'],
  });
}

const complete = protectedFlag && requiresReview && adminBypass === false && missingChecks.length === 0 && gateCheckRequired;
if (gaps.length) {
  // Unreadable configuration cannot establish absence of bypass or missing requirements.
  blocked(`Readable rules on ${branch} are incomplete, but ${gaps.join('; ')}; the missing requirements may live in what could not be read, so no PARTIAL verdict is given.`, {
    ...common,
    adminAction: ['Grant the automation identity repository "Administration: read", then re-run this probe.'],
  });
}

const status = complete ? 'ENFORCED' : 'PARTIAL';
emit({
  ...common,
  status,
  enforcement: status === 'ENFORCED' ? 'verified-active' : 'not-verified',
  releaseGateRequired: gateCheckRequired,
  blocker: status === 'ENFORCED'
    ? (gateCheckRequired ? null : 'Individual job checks are enforced but the aggregate `Release gate` check is not, so new required checks can be added without enforcement.')
    : `${branch} is not fully enforced: merge is still possible without every required check and a reviewed pull request.`,
  adminAction: status === 'ENFORCED' && gateCheckRequired ? [] : [
    ? null
    : `Branch ${branch} does not enforce all required checks, a reviewed pull request, and an empty bypass list.`,
  adminAction: status === 'ENFORCED' ? [] : [
    'Apply the ruleset in docs/qa/nexora-stabilization/05-required-checks.md §7 with an administrator token.',
    'Require the `Release gate` check as well as the other required checks, and enable "Do not allow bypassing the above settings".',
    'Re-run `node scripts/check-branch-protection.mjs` and attach the ENFORCED output to the Phase 05 report.',
  ],
}, status === 'ENFORCED' ? 0 : 1);
