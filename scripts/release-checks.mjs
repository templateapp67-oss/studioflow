// Phase 05 — required-check inventory for the NEXORA release quality gate.
//
// This manifest is the source of truth for what may block a merge to `main`.
// It is consumed by:
//   * scripts/release-gate.mjs            (evaluates trusted check-run evidence)
//   * scripts/verify-release-gate.mjs     (fixtures + drift guard against the workflow files)
//   * scripts/apply-main-protection.mjs   (ruleset payload for the administrator)
//   * docs/qa/nexora-stabilization/05-required-checks.md
//
// Classification rules:
//   required      runs on `pull_request` to main and must conclude `success`
//                 before merge; missing / failed / cancelled / timed-out /
//                 unexpected-skipped / stale evidence all block.
//   third-party   a check published by an app other than github-actions; it is
//                 recorded for visibility and never used as merge evidence.
//   conditional   exists but is not required for every PR (guarded by an event
//                 or fork condition); skipping is only allowed where this file
//                 says so AND, for checks with `forkAcknowledgementLabel`, only
//                 once a maintainer has re-run it and applied that label;
//                 documents the exact condition.
//   post-merge    runs only on push/dispatch to main (deployment or production
//                 audit). It is explicitly NOT evaluated pre-merge, so the gate
//                 can never deadlock waiting for a check that only exists after
//                 the merge.
//   disabled      declared in a workflow file but the workflow is disabled in
//                 the repository or the job can no longer run. Reported as a
//                 WARN (dead configuration), never as merge evidence.
//
// `evidence` distinguishes where the proof comes from. A hosted provider check
// is never satisfied by an offline job: the gate matches by exact check name
// against an allow-listed producer app, and `offlineOnlyWorkflows` fails an
// entry that claims hosted evidence while its producing workflow is offline.

/** Trusted check-run producers. A check from any other app is not evidence. */
export const TRUSTED_PRODUCERS = ['github-actions'];

/** Workflows that only prove offline behaviour (they never reach a provider). */
export const OFFLINE_ONLY_WORKFLOWS = [
  'CI',
  'NEXORA Jaipur Competition CI',
  'Supabase Free Plan migration validation',
  'StudioFlow dependency audit',
  'Security scans',
  'Cloudflare Bun Verification',
];

/** Files whose modification changes what the gate can trust. */
export const TAMPER_GUARD_PATHS = [
  '.github/workflows/',
  'scripts/release-gate.mjs',
  'scripts/release-checks.mjs',
  'scripts/verify-release-gate.mjs',
  'scripts/check-branch-protection.mjs',
];

/** Label that a reviewer may apply to acknowledge a deliberate gate change. */
export const CODEOWNERS_PATH = '.github/CODEOWNERS';

/**
 * Parse a CODEOWNERS file into `{ pattern, owners }` entries.
 *
 * Deliberately small and line-oriented (no dependency): comments skipped, the
 * first token is the pattern, every `@handle` after it is an owner. The same
 * parser is used by the verifier and by `apply-main-protection.mjs --preflight`
 * so the documented rule and the checked rule cannot disagree.
 */
export function parseCodeowners(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const [rawPattern, ...rest] = line.split(/\s+/);
      return {
        pattern: rawPattern.replace(/^\//, '').replace(/\/$/, ''),
        owners: rest.filter((token) => token.startsWith('@')),
      };
    });
}

/** True when `pattern` (a CODEOWNERS entry) covers the repository path `target`. */
export function codeownerPatternCovers(pattern, target) {
  const normalized = target.replace(/\/$/, '');
  return normalized === pattern || normalized.startsWith(`${pattern}/`) || pattern.startsWith(`${normalized}/`);
}

export const GATE_OVERRIDE_LABEL = 'release-gate-reviewed';

/**
 * Every entry below was produced by enumerating `.github/workflows/*.yml` in
 * this repository and cross-checking the job names that appear as check runs on
 * real pull requests (see docs/qa/nexora-stabilization/05-required-checks.md).
 */
export const REQUIRED_CHECKS = [
  {
    name: 'Lint, typecheck, test and build',
    workflow: 'CI',
    workflowFile: '.github/workflows/ci.yml',
    job: 'check',
    classification: 'required',
    evidence: 'offline',
    timeoutMinutes: 40,
    notes: 'Application type contracts, the offline verification suite and the browser/SEO audits on the exact PR commit.',
  },
  {
    name: 'PostgreSQL booking concurrency',
    workflow: 'CI',
    workflowFile: '.github/workflows/ci.yml',
    job: 'postgres-booking-concurrency',
    classification: 'required',
    evidence: 'offline',
    timeoutMinutes: 15,
    notes: 'Disposable PostgreSQL 17: booking slot races plus provider webhook claim races.',
  },
  {
    name: 'Production release-mode and Cloudflare deploy contract (Windows PowerShell)',
    workflow: 'CI',
    workflowFile: '.github/workflows/ci.yml',
    job: 'windows-powershell-release-mode',
    classification: 'required',
    evidence: 'offline',
    timeoutMinutes: 35,
    notes: 'Release-mode parsing and the protected Cloudflare production deploy contract on a Windows runner.',
  },
  {
    name: 'Supabase Free Plan migration validation',
    workflow: 'CI',
    workflowFile: '.github/workflows/ci.yml',
    job: 'supabase-free-plan',
    classification: 'required',
    evidence: 'offline',
    timeoutMinutes: 20,
    notes: 'Offline PGlite migration chain, RLS and Edge Function contracts. Not a substitute for hosted verification (see 05-required-checks.md §5).',
  },
  {
    name: 'TypeScript, build and offline verification suite',
    workflow: 'NEXORA Jaipur Competition CI',
    workflowFile: '.github/workflows/nexora-jaipur-competition.yml',
    job: 'full-verification',
    classification: 'conditional',
    evidence: 'offline',
    timeoutMinutes: 30,
    // The workflow itself is restricted by `paths:`; requiring it
    // unconditionally would block every pull request that legitimately does not
    // touch those files. The gate therefore requires it exactly when the path
    // filter matches the changed files, and prints the reason when it does not.
    paths: [
      'src/components/nexora-landing/NexoraPartnerRewardsPage.tsx',
      'src/components/nexora-landing/nexoraPartnerRewards.css',
      'src/lib/nexoraEcosystemSeo.ts',
      'src/AppRouter.tsx',
      'src/components/PublicHomepage.tsx',
      'backend/nexora-jaipur-competition.sql',
      'scripts/verify-nexora-jaipur-competition.mjs',
      'scripts/verify-nexora-ecosystem-routes.mjs',
      'scripts/prerender-public.tsx',
      'vercel.json',
      'package.json',
      'package-lock.json',
      '.github/workflows/nexora-jaipur-competition.yml',
    ],
    notes: 'Independent second build/verification path, required whenever the changed files match its path filter. Verified against real pull requests: #308 matched and ran it, #312 did not match and legitimately never produced it.',
  },
  {
    name: 'Cloudflare Bun Verification',
    workflow: 'Cloudflare Bun Verification',
    workflowFile: '.github/workflows/render-bun.yml',
    job: 'render-bun',
    classification: 'required',
    evidence: 'offline',
    timeoutMinutes: 30,
    notes: 'Cloudflare application build with a frozen Bun lockfile. The primary Cloudflare check uses the new name.',
  },
  {
    name: 'Cloudflare required build and regression',
    workflow: 'Cloudflare Preview CI',
    workflowFile: '.github/workflows/render-preview.yml',
    job: 'regression',
    classification: 'required',
    evidence: 'offline',
    timeoutMinutes: 45,
    notes: 'Cloudflare Worker bundle, runtime smoke, offline database publish and release-mode contracts. The primary Cloudflare check uses the new name.',
  },
  {
    name: 'Cloudflare exact-commit local browser and health',
    workflow: 'Cloudflare Preview CI',
    workflowFile: '.github/workflows/render-preview.yml',
    job: 'local_browser',
    classification: 'required',
    evidence: 'local-preview',
    timeoutMinutes: 60,
    events: ['pull_request'],
    allowSkippedWhen: ['fork'],
    // A fork cannot run the pull-request browser job, but a fork pull request
    // must not merge on that basis alone: a maintainer has to run the job
    // against the merge head and say so with this label.
    forkAcknowledgementLabel: 'browser-revalidated',
    notes: 'Exact-commit SSR health plus the 16-template and synthetic booking browser journey. Fails closed on a stale dist/ or a non-matching commit.',
  },
  {
    name: 'render-bun',
    workflow: 'Cloudflare Bun Verification',
    workflowFile: '.github/workflows/render-bun.yml',
    job: 'legacy_bun_check',
    classification: 'conditional',
    evidence: 'offline',
    timeoutMinutes: 5,
    events: ['pull_request'],
    notes: 'Temporary fail-closed compatibility check for the trusted base and existing rulesets. Requires the renamed primary job to succeed.',
  },
  {
    name: 'Render required build and regression',
    workflow: 'Cloudflare Preview CI',
    workflowFile: '.github/workflows/render-preview.yml',
    job: 'legacy_regression_check',
    classification: 'conditional',
    evidence: 'offline',
    timeoutMinutes: 5,
    events: ['pull_request'],
    notes: 'Temporary fail-closed compatibility check for the trusted base and existing rulesets. Requires the renamed primary job to succeed.',
  },
  {
    name: 'Render exact-commit local browser and health',
    workflow: 'Cloudflare Preview CI',
    workflowFile: '.github/workflows/render-preview.yml',
    job: 'legacy_local_browser_check',
    classification: 'conditional',
    evidence: 'local-preview',
    timeoutMinutes: 5,
    events: ['pull_request'],
    notes: 'Temporary fail-closed compatibility check for the trusted base and existing rulesets. Requires the renamed primary job to succeed.',
  },
  {
    name: 'Semgrep SAST',
    workflow: 'Security scans',
    workflowFile: '.github/workflows/security-scans.yml',
    job: 'semgrep',
    classification: 'required',
    evidence: 'offline',
    timeoutMinutes: 20,
    notes: 'Static analysis gate.',
  },
  {
    name: 'Gitleaks secret detection',
    workflow: 'Security scans',
    workflowFile: '.github/workflows/security-scans.yml',
    job: 'gitleaks',
    classification: 'required',
    evidence: 'offline',
    timeoutMinutes: 20,
    notes: 'Secret scanning gate.',
  },
  {
    name: 'High and critical dependency audit',
    workflow: 'StudioFlow dependency audit',
    workflowFile: '.github/workflows/studioflow-production-quality.yml',
    job: 'dependency-audit',
    classification: 'required',
    evidence: 'offline',
    timeoutMinutes: 15,
    notes: 'High and critical advisory gate.',
  },
  {
    name: 'Supabase Preview',
    workflow: 'Supabase Preview',
    workflowFile: '.github/workflows/supabase-preview.yml',
    job: 'supabase-preview',
    classification: 'required',
    evidence: 'offline',
    timeoutMinutes: 40,
    allowSkippedWhen: ['fork'],
    notes: 'Runs the offline migration/release-ledger validation and, only when SUPABASE_PREVIEW_ENABLED and the three preview secrets exist, an additional hosted dry-run on a separate non-production project.',
  },

  {
    name: 'Release gate',
    workflow: 'Release gate',
    workflowFile: '.github/workflows/release-gate.yml',
    job: 'release-gate',
    classification: 'required',
    evidence: 'offline',
    timeoutMinutes: 130,
    selfEvaluating: true,
    notes: 'The aggregate gate itself. It cannot use its own in-progress run as evidence, so the evaluator marks it SELF_NOT_EVALUATED and the ruleset enforces the finished check instead.',
  },

  // --- conditional ---------------------------------------------------------
  {
    name: 'Full QA matrix (PR, scheduled or manual)',
    workflow: 'CI',
    workflowFile: '.github/workflows/ci.yml',
    job: 'qa-full',
    classification: 'conditional',
    evidence: 'offline',
    timeoutMinutes: 90,
    events: ['pull_request', 'schedule', 'workflow_dispatch'],
    notes: 'Runs the strict multi-browser and Lighthouse matrix on pull requests, on the nightly schedule and manually. On pull requests this conditional check is required evidence.',
  },
  {
    name: 'Branch protection enforcement',
    workflow: 'Release gate enforcement',
    workflowFile: '.github/workflows/release-gate-enforcement.yml',
    job: 'protection-status',
    classification: 'conditional',
    evidence: 'offline',
    timeoutMinutes: 10,
    events: ['schedule', 'workflow_dispatch'],
    notes: 'Daily/manual probe of repository enforcement. Reports gaps and can fail when enforcement is required.',
  },
  {
    name: 'android',
    workflow: 'Nexora Android 15 verification',
    workflowFile: '.github/workflows/nexora-android-qa.yml',
    job: 'android',
    classification: 'conditional',
    evidence: 'offline',
    timeoutMinutes: 60,
    events: ['push', 'workflow_dispatch'],
    notes: 'Android build verification runs on main and on demand, not per PR.',
  },

  // --- post-merge ----------------------------------------------------------
  {
    name: 'Cloudflare Worker exact-commit live browser and health',
    workflow: 'Cloudflare Worker Production Audit',
    workflowFile: '.github/workflows/render-production-audit.yml',
    job: 'live',
    classification: 'post-merge',
    evidence: 'hosted',
    timeoutMinutes: 60,
    notes: 'Cloudflare production exact-commit audit. Belongs to post-deployment verification; requiring it pre-merge would deadlock the gate.',
  },
  {
    name: 'Required CI',
    workflow: 'Production',
    workflowFile: '.github/workflows/production.yml',
    job: 'ci',
    classification: 'post-merge',
    evidence: 'hosted',
    timeoutMinutes: 60,
    notes: 'Production release pipeline (reusable CI call, migration dry-run/apply, Cloudflare Worker deploy). Merge/deploy remains manual and approved.',
  },
  {
    name: 'Detect Supabase migration changes',
    workflow: 'Production',
    workflowFile: '.github/workflows/production.yml',
    job: 'changes',
    classification: 'post-merge',
    evidence: 'hosted',
    timeoutMinutes: 20,
  },
  {
    name: 'Supabase v3 migration dry-run / approved apply',
    workflow: 'Production',
    workflowFile: '.github/workflows/production.yml',
    job: 'migrate',
    classification: 'post-merge',
    evidence: 'hosted',
    timeoutMinutes: 45,
  },
  {
    name: 'Deploy studioflow-subscriptions Edge Function',
    workflow: 'Production',
    workflowFile: '.github/workflows/production.yml',
    job: 'deploy_subscription_function',
    classification: 'post-merge',
    evidence: 'hosted',
    timeoutMinutes: 30,
  },
  {
    name: 'Deploy to Cloudflare Workers',
    workflow: 'Production',
    workflowFile: '.github/workflows/production.yml',
    job: 'deploy',
    classification: 'post-merge',
    evidence: 'hosted',
    timeoutMinutes: 40,
  },
  {
    name: 'Required CI',
    workflow: 'Phase 08 Production Verification',
    workflowFile: '.github/workflows/phase08-production-verification.yml',
    job: 'ci',
    classification: 'post-merge',
    evidence: 'hosted',
    timeoutMinutes: 60,
  },
  {
    name: 'Reviewed Phase 08 production gate',
    workflow: 'Phase 08 Production Verification',
    workflowFile: '.github/workflows/phase08-production-verification.yml',
    job: 'release',
    classification: 'post-merge',
    evidence: 'hosted',
    timeoutMinutes: 45,
  },

  // --- disabled / third-party ---------------------------------------------
  {
    name: 'Convert remaining template heroes and verify PR',
    workflow: 'Vercel Preview',
    workflowFile: '.github/workflows/preview.yml',
    job: 'prepare-assets',
    classification: 'disabled',
    evidence: 'hosted',
    timeoutMinutes: 20,
    notes: 'The Vercel Preview workflow is disabled in the repository (workflow state: disabled_manually), and this job is a leftover template-conversion task. Tracked as dead configuration: it must be deleted or re-enabled, never treated as merge evidence.',
  },
  {
    name: 'Deploy preview',
    workflow: 'Vercel Preview',
    workflowFile: '.github/workflows/preview.yml',
    job: 'preview',
    classification: 'disabled',
    evidence: 'hosted',
    timeoutMinutes: 20,
    notes: 'Vercel account access is unavailable; deployment availability has never been merge evidence. Workflow safety checks guard against duplicate YAML keys (P05-03 resolved).',
    notes: 'The Vercel Preview workflow is disabled. Required preview build and browser validation run in Cloudflare Preview CI.',
  },
  {
    name: 'Preview Browser E2E (Playwright)',
    workflow: 'Vercel Preview',
    workflowFile: '.github/workflows/preview.yml',
    job: 'browser-e2e',
    classification: 'disabled',
    evidence: 'hosted',
    timeoutMinutes: 30,
    notes: 'Disabled with its workflow. Equivalent browser coverage is required pre-merge through `Cloudflare exact-commit local browser and health` and CI `qa:regression`.',
  },
  {
    name: 'Supabase Preview',
    workflow: 'Supabase Preview',
    workflowFile: '.github/workflows/supabase-preview.yml',
    job: 'supabase-preview',
    classification: 'third-party',
    evidence: 'hosted',
    timeoutMinutes: 40,
    producer: 'supabase',
    notes: 'The Supabase GitHub App publishes a same-named check that reports `skipped` whenever no preview branch database exists (Free Plan). It is recorded for visibility only; merge evidence comes from the github-actions job of the same name.',
  },
];

/** Checks that must be required for merge, in the order they are reported. */
export const REQUIRED_CHECK_NAMES = REQUIRED_CHECKS
  .filter((entry) => entry.classification === 'required' && !entry.selfEvaluating)
  .map((entry) => entry.name);

/** The aggregate gate check, enforced by the ruleset but never self-evaluated. */
export const AGGREGATE_GATE_CHECK = 'Release gate';

/** Names a ruleset may legitimately require (required + conditional-by-event). */
export const RULESET_REQUIRED_CHECKS = [...new Set(REQUIRED_CHECK_NAMES)];

export const GATE_CONFIG = {
  version: 1,
  defaultBranch: 'main',
  trustedProducers: TRUSTED_PRODUCERS,
  offlineOnlyWorkflows: OFFLINE_ONLY_WORKFLOWS,
  tamperGuardPaths: TAMPER_GUARD_PATHS,
  overrideLabel: GATE_OVERRIDE_LABEL,
  checks: REQUIRED_CHECKS,
};

export function findCheck(name, classification) {
  return REQUIRED_CHECKS.find((entry) =>
    entry.name === name && (classification ? entry.classification === classification : true));
}
