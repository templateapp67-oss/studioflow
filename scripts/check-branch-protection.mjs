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
//   BLOCKED       main reports protection but the token cannot read the detail,
//                 so enforcement cannot be verified either way.
//
// Exit codes: 0 ENFORCED, 1 NOT_ENFORCED/PARTIAL, 2 BLOCKED/could not determine.
//
// Env: GH_ADMIN_READ_TOKEN (preferred), GITHUB_TOKEN/GH_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL.
// Flags: --branch=<name> (default main), --repo=<owner/name>.
import { GATE_CONFIG, REQUIRED_CHECK_NAMES } from './release-checks.mjs';

const repo = process.env.GITHUB_REPOSITORY
  || (process.argv.find((argument) => argument.startsWith('--repo=')) || '').slice('--repo='.length)
  || 'templateapp67-oss/studioflow';
// Prefer a dedicated repository-scoped GitHub App/PAT token with Administration: read.
// GITHUB_TOKEN cannot be granted repository Administration through workflow permissions.
const token = process.env.GH_ADMIN_READ_TOKEN || process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const apiBase = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
const branch = (process.argv.find((argument) => argument.startsWith('--branch=')) || '').slice('--branch='.length)
  || GATE_CONFIG.defaultBranch;

const base = { repository: repo, branch, expectedChecks: REQUIRED_CHECK_NAMES };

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
    return { ok: response.ok, status: response.status, body: response.ok ? await response.json() : await response.text() };
  } catch (error) {
    return { ok: false, status: 0, body: `network error: ${error.message}` };
  }
}

if (!token) {
  emit({
    ...base,
    status: 'BLOCKED',
    blocker: 'GITHUB_TOKEN/GH_TOKEN is unavailable; repository enforcement cannot be verified.',
    enforcedChecks: [],
    missingChecks: REQUIRED_CHECK_NAMES,
    requiresReview: false,
    adminBypass: null,
    protectedFlag: null,
    legacyProtectionReadable: false,
  }, 2);
}

const branchInfo = await get(`/repos/${repo}/branches/${branch}`);
const rulesetList = await get(`/repos/${repo}/rulesets`);
const legacy = await get(`/repos/${repo}/branches/${branch}/protection`);

if (branchInfo.status === 0 || branchInfo.status === 401) {
  emit({
    ...base,
    status: 'BLOCKED',
    blocker: `The GitHub API is unreachable or the token is invalid (${branchInfo.body}).`,
    enforcedChecks: [],
    missingChecks: REQUIRED_CHECK_NAMES,
    requiresReview: false,
    adminBypass: null,
    protectedFlag: null,
    legacyProtectionReadable: false,
  }, 2);
}

const protectedFlag = branchInfo.ok ? Boolean(branchInfo.body.protected) : null;
const protectionUnreadable = [403, 404].includes(legacy.status);

// Active rulesets that target this branch.
const activeRulesets = [];
if (rulesetList.ok) {
  for (const entry of rulesetList.body) {
    if (entry.target !== 'branch') continue;
    const detail = await get(`/repos/${repo}/rulesets/${entry.id}`);
    if (!detail.ok) continue;
    const includes = (detail.body.conditions?.ref_name?.include || []).some((pattern) =>
      pattern === `refs/heads/${branch}` || pattern === '~DEFAULT_BRANCH' || pattern === '~ALL');
    if (includes && detail.body.enforcement === 'active') activeRulesets.push(detail.body);
  }
}

// A failed rulesets read is unknown, not an empty ruleset collection.
// Never classify an unreadable rulesets endpoint as NOT_ENFORCED or ENFORCED.
if (!rulesetList.ok) {
  emit({
    ...base,
    status: 'BLOCKED',
    enforcement: 'unknown',
    protectedFlag,
    legacyProtectionReadable: legacy.ok,
    rulesetsReadable: false,
    enforcedChecks: [],
    missingChecks: REQUIRED_CHECK_NAMES,
    requiresReview: false,
    adminBypass: null,
    blocker: `Repository rulesets could not be read (HTTP ${rulesetList.status}); active rules cannot be distinguished from no rulesets. The probe refuses to infer enforcement from missing API access.`,
    adminAction: [
      'Provide a repository-scoped GitHub App installation token or fine-grained PAT with Administration: read as GH_ADMIN_READ_TOKEN.',
      'Keep the token read-only and limited to this repository; do not add an unsupported administration permission to the GITHUB_TOKEN permissions block.',
      'Re-run node scripts/check-branch-protection.mjs and require a fully verified result before treating the probe as evidence.',
    ],
  }, 2);
}

if (protectedFlag === false && activeRulesets.length === 0 && protectionUnreadable) {
  emit({
    ...base,
    status: 'NOT_ENFORCED',
    enforcement: 'none',
    protectedFlag,
    legacyProtectionReadable: false,
    rulesetsReadable: rulesetList.ok,
    rulesetCount: rulesetList.ok ? rulesetList.body.length : null,
    enforcedChecks: [],
    missingChecks: REQUIRED_CHECK_NAMES,
    requiresReview: false,
    adminBypass: null,
    blocker: `main is unprotected (\`protected: false\`), no active ruleset targets it, and the branch-protection detail endpoint returns HTTP ${legacy.status}, so this token cannot configure it either. Merge is possible without any required check.`,
    adminAction: [
      'Grant the automation identity repository "Administration: read and write" (or run the commands below with an administrator token).',
      'As a repository administrator, apply the ruleset in docs/qa/nexora-stabilization/05-required-checks.md §7 — `node scripts/apply-main-protection.mjs --print` emits the exact payload.',
      'Require the `Release gate` check in addition to the twelve job checks, so the aggregate gate itself blocks merge.',
      'Re-run `node scripts/check-branch-protection.mjs`; enforcement may only be reported once it prints status ENFORCED.',
    ],
  }, 1);
}

// Collect enforced contexts from rulesets and legacy protection.
const enforced = new Set();
let requiresReview = false;
let adminBypass = null;
for (const ruleset of activeRulesets) {
  for (const rule of ruleset.rules || []) {
    if (rule.type === 'required_status_checks') {
      for (const check of rule.parameters?.required_status_checks || []) enforced.add(check.context);
    }
    if (rule.type === 'pull_request' && (rule.parameters?.required_approving_review_count || 0) >= 1) requiresReview = true;
  }
  for (const bypass of ruleset.bypass_actors || []) {
    if (bypass.bypass_mode === 'always' && ['OrganizationAdmin', 'RepositoryRole', 'Team'].includes(bypass.actor_type)) adminBypass = true;
  }
}
if (legacy.ok) {
  for (const context of legacy.body.required_status_checks?.contexts || []) enforced.add(context);
  if ((legacy.body.required_pull_request_reviews?.required_approving_review_count || 0) >= 1) requiresReview = true;
  if (legacy.body.enforce_admins?.enabled === false) adminBypass = true;
  else if (legacy.body.enforce_admins?.enabled === true) adminBypass = false;
}

const enforcedChecks = [...enforced];
const missingChecks = REQUIRED_CHECK_NAMES.filter((name) => !enforced.has(name));
const gateCheckRequired = enforced.has('Release gate');
const configured = protectedFlag === true || activeRulesets.length > 0;

if (!configured && protectionUnreadable) {
  emit({
    ...base,
    status: 'BLOCKED',
    enforcement: 'unknown',
    protectedFlag,
    legacyProtectionReadable: false,
    enforcedChecks,
    missingChecks,
    requiresReview,
    adminBypass,
    blocker: `main reports \`protected: ${protectedFlag}\` and branch-protection detail returns HTTP ${legacy.status}; enforcement cannot be verified.`,
    adminAction: ['Grant the automation identity repository "Administration: read", then re-run this probe.'],
  }, 2);
}

const status = !configured
  ? 'NOT_ENFORCED'
  : (missingChecks.length || !requiresReview || adminBypass === true ? 'PARTIAL' : 'ENFORCED');

emit({
  ...base,
  status,
  enforcement: status === 'ENFORCED' ? 'verified-active' : 'not-verified',
  protectedFlag,
  legacyProtectionReadable: legacy.ok,
  rulesetsReadable: rulesetList.ok,
  activeRulesets: activeRulesets.map((ruleset) => ruleset.name),
  enforcedChecks,
  missingChecks,
  requiresReview,
  adminBypass,
  releaseGateRequired: gateCheckRequired,
  blocker: status === 'ENFORCED'
    ? (gateCheckRequired ? null : 'Individual job checks are enforced but the aggregate `Release gate` check is not, so new required checks can be added without enforcement.')
    : 'main is not fully enforced: merge is still possible without every required check and a reviewed pull request.',
  adminAction: status === 'ENFORCED' && gateCheckRequired ? [] : [
    'Apply the ruleset in docs/qa/nexora-stabilization/05-required-checks.md §7 with an administrator token.',
    'Require the `Release gate` check as well as the twelve job checks, and enable "Do not allow bypassing the above settings".',
    'Re-run `node scripts/check-branch-protection.mjs` and attach the ENFORCED output to the Phase 05 report.',
  ],
}, status === 'ENFORCED' ? 0 : 1);
