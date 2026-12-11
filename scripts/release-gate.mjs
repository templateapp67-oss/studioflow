// Phase 05 — fail-closed aggregate release gate.
//
// The gate answers one question: "is there trusted, current, successful CI
// evidence for this exact revision?" It never trusts a claim made by the pull
// request itself:
//
//   * merge evidence comes from GitHub check runs restricted to the
//     `TRUSTED_PRODUCERS` app allow-list, on the exact tested SHA;
//   * the newest check run for a name wins (an older success cannot mask a
//     newer failure);
//   * the workflow definition that produced the check is recorded, and a PR that
//     modifies gate-relevant files (workflows, this script, the manifest) blocks
//     unless a reviewer applies the documented override label;
//   * missing, pending, cancelled, timed-out, unexpected-skipped and stale
//     checks all block; a documented conditional skip (fork PR) is the only
//     allowed gap, and it is reported with its reason;
//   * post-merge-only checks are excluded explicitly, so the gate cannot
//     deadlock on a workflow that only exists after the merge;
//   * any API/observation failure is an ERROR (exit 2), never a pass — the gate
//     is fail-closed by construction.
//
// Usage:
//   node scripts/release-gate.mjs --pr 308 [--sha <sha>] [--json <path>] [--wait-for-checks]
//   node scripts/release-gate.mjs --sha <sha>            # branch/revision without a PR
//   node scripts/release-gate.mjs --self-test             # built-in fixture smoke test
// Env: GITHUB_TOKEN / GH_TOKEN, GITHUB_REPOSITORY (owner/name), GITHUB_API_URL.
//
// Exit codes: 0 = merge evidence complete, 1 = blocked, 2 = gate could not run.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import {
  GATE_CONFIG,
  REQUIRED_CHECKS,
  TRUSTED_PRODUCERS,
} from './release-checks.mjs';

/* ------------------------------------------------------------------ */
/* Pure evaluation                                                     */
/* ------------------------------------------------------------------ */

const BLOCKING_CONCLUSIONS = {
  failure: 'FAILED',
  timed_out: 'TIMED_OUT',
  cancelled: 'CANCELLED',
  action_required: 'ACTION_REQUIRED',
  startup_failure: 'STARTUP_FAILURE',
  stale: 'STALE',
  neutral: 'UNEXPECTED_NEUTRAL',
};

/**
 * Minimal path-filter matcher (GitHub `paths:` semantics for the subset used in
 * this repository): exact paths, `*` within a segment, `**` across segments.
 */
function matchSegment(pattern, segment) {
  let p = 0;
  let s = 0;
  let star = -1;
  let mark = 0;
  while (s < segment.length) {
    if (p < pattern.length && pattern[p] === segment[s]) {
      p += 1;
      s += 1;
    } else if (p < pattern.length && pattern[p] === '*') {
      star = p;
      p += 1;
      mark = s;
    } else if (star >= 0) {
      p = star + 1;
      mark += 1;
      s = mark;
    } else {
      return false;
    }
  }
  while (p < pattern.length && pattern[p] === '*') p += 1;
  return p === pattern.length;
}

function matchSegments(patterns, segments) {
  if (patterns.length === 0) return segments.length === 0;
  const [head, ...rest] = patterns;
  if (head === '**') {
    for (let i = 0; i <= segments.length; i += 1) {
      if (matchSegments(rest, segments.slice(i))) return true;
    }
    return false;
  }
  if (segments.length === 0) return false;
  return matchSegment(head, segments[0]) && matchSegments(rest, segments.slice(1));
}

/**
 * Matches one changed file against one `paths:` filter entry using GitHub's
 * subset semantics (`*` inside a segment, `**` across segments). Implemented
 * segment by segment on literal strings: no dynamic regular expression is built
 * from filter data, so a filter can never become a ReDoS vector.
 */
export function pathMatches(pattern, file) {
  if (!pattern.includes('*')) return pattern === file;
  return matchSegments(pattern.split('/'), file.split('/'));
}

const matchesPathFilter = (paths, files) => (paths || []).some((pattern) =>
  (files || []).some((file) => pathMatches(pattern, file)));

const newest = (runs) => [...runs].sort((a, b) => {
  const left = Date.parse(a.started_at || a.completed_at || 0);
  const right = Date.parse(b.started_at || b.completed_at || 0);
  if (left !== right) return right - left;
  return (b.id || 0) - (a.id || 0);
})[0];

function tamperVerdict(observations, config) {
  const changed = observations.changedFiles || [];
  const hits = changed.filter((file) =>
    config.tamperGuardPaths.some((guarded) => file === guarded || file.startsWith(guarded)));
  if (!hits.length) return { blocked: false, files: [] };
  const labels = (observations.pullRequest?.labels || []).map((label) =>
    typeof label === 'string' ? label : label.name);
  const overridden = labels.includes(config.overrideLabel);
  return { blocked: !overridden, files: hits, overridden };
}

function evaluateCheck(entry, observations, config) {
  const result = {
    name: entry.name,
    workflow: entry.workflow,
    classification: entry.classification,
    evidence: entry.evidence,
    status: 'UNKNOWN',
    blocking: true,
    detail: '',
    url: null,
    observedAt: null,
  };

  if (observations.mode === 'branch') {
    // Pre-merge requirements are, by definition, requirements on a proposed
    // change. Evaluating them against a branch head with no pull request would
    // produce permanent red noise (CI does not run per push) and would teach
    // reviewers to ignore the gate. They are reported, never silently dropped.
    if (entry.classification === 'required') {
      result.status = 'NOT_APPLICABLE_WITHOUT_MERGE';
      result.blocking = false;
      result.detail = 'no pull request proposes this revision; the merge gate does not apply';
      return result;
    }
  }
  if (entry.selfEvaluating) {
    result.status = 'SELF_NOT_EVALUATED';
    result.blocking = false;
    result.detail = 'the aggregate gate cannot use its own run as evidence; the ruleset enforces the finished check';
    return result;
  }
  if (entry.classification === 'post-merge') {
    result.status = 'NOT_APPLICABLE_PRE_MERGE';
    result.blocking = false;
    result.detail = 'declared post-merge; evaluated by post-deployment verification, never pre-merge';
    return result;
  }
  if (entry.classification === 'disabled') {
    result.status = 'DECLARED_DISABLED';
    result.blocking = false;
    result.detail = entry.notes || 'workflow disabled in the repository';
    return result;
  }
  if (entry.classification === 'third-party') {
    const thirdParty = (observations.checkRuns || []).filter((run) =>
      run.name === entry.name && (run.app?.slug || '') === (entry.producer || 'unknown'));
    const latest = newest(thirdParty);
    result.status = latest ? `OBSERVED_${String(latest.conclusion || latest.status).toUpperCase()}` : 'NOT_OBSERVED';
    result.blocking = false;
    result.url = latest?.details_url || latest?.html_url || null;
    result.detail = 'recorded for visibility only; not merge evidence';
    return result;
  }
  const evidenceEvent = observations.pullRequest ? 'pull_request' : observations.event || 'pull_request';
  if (entry.classification === 'conditional' && entry.events && !entry.events.includes(evidenceEvent)) {
    result.status = 'NOT_REQUIRED_FOR_EVENT';
    result.blocking = false;
    result.detail = `only runs for ${(entry.events || []).join('/')}`;
    return result;
  }
  // A path-filtered workflow is required exactly when the changed files match
  // its filter; when they do not, its absence is expected, not a gap.
  const pathFiltered = Boolean(entry.paths?.length);
  const pathMatched = pathFiltered
    ? matchesPathFilter(entry.paths, observations.changedFiles || [])
    : true;
  if (pathFiltered) {
    result.pathFilterMatched = pathMatched;
  }

  const producers = [entry.producer || TRUSTED_PRODUCERS[0], ...TRUSTED_PRODUCERS.filter((app) => app !== (entry.producer || TRUSTED_PRODUCERS[0]))];
  const candidates = (observations.checkRuns || []).filter((run) => run.name === entry.name);
  const trusted = candidates.filter((run) => producers.includes(run.app?.slug));

  const companion = config.checks.find((check) => check.classification === 'third-party' && check.name === entry.name);
  const onlyCompanion = companion && candidates.every((run) => run.app?.slug === companion.producer);
  if (!candidates.length || onlyCompanion) {
    if (pathFiltered && !pathMatched) {
      result.status = 'NOT_TRIGGERED_BY_PATHS';
      result.blocking = false;
      result.detail = `workflow is restricted to ${entry.paths.length} paths and no changed file matches`;
      return result;
    }
    result.status = 'MISSING';
    result.detail = pathFiltered
      ? 'the changed files match this workflow\'s path filter, but no check run exists for the tested revision'
      : 'no check run with this name exists for the tested revision';
    return result;
  }
  if (!trusted.length) {
    result.status = 'UNTRUSTED_PRODUCER';
    result.detail = `only produced by ${[...new Set(candidates.map((run) => run.app?.slug || 'unknown'))].join(', ')}`;
    result.url = candidates[0].details_url || null;
    return result;
  }

  const latest = newest(trusted);
  result.url = latest.details_url || latest.html_url || null;
  result.observedAt = latest.completed_at || latest.started_at || null;

  if (latest.head_sha && observations.sha && latest.head_sha !== observations.sha) {
    result.status = 'STALE_REVISION';
    result.detail = `check ran on ${latest.head_sha.slice(0, 12)}, tested revision is ${observations.sha.slice(0, 12)}`;
    return result;
  }
  if (latest.status !== 'completed') {
    result.status = 'PENDING';
    result.detail = `check is ${latest.status}`;
    return result;
  }

  const conclusion = String(latest.conclusion || 'unknown').toLowerCase();
  if (conclusion === 'success') {
    // Hosted evidence must never be satisfied by an offline-only workflow.
    if (entry.evidence === 'hosted' && config.offlineOnlyWorkflows.includes(entry.workflow)) {
      result.status = 'EVIDENCE_KIND_MISMATCH';
      result.detail = `hosted evidence required but ${entry.workflow} only proves offline behaviour`;
      return result;
    }
    result.status = 'PASSED';
    result.blocking = false;
    result.detail = 'success on the tested revision';
    return result;
  }
  if (conclusion === 'skipped' || conclusion === 'neutral') {
    const fromFork = observations.pullRequest?.fromFork === true;
    const allowed = fromFork && (entry.allowSkippedWhen || []).includes('fork');
    if (allowed && entry.forkAcknowledgementLabel) {
      // A fork cannot run pull-request jobs, but "the fork could not run it" is
      // not evidence. The gap is closed by a maintainer running the job against
      // the merge head and acknowledging it with a label; until then it blocks.
      const labels = (observations.pullRequest?.labels || [])
        .map((label) => (typeof label === 'string' ? label : label.name));
      const acknowledged = labels.includes(entry.forkAcknowledgementLabel);
      result.status = acknowledged ? 'SKIPPED_ALLOWED_FORK' : 'SKIPPED_FORK_UNVERIFIED';
      result.blocking = !acknowledged;
      result.detail = acknowledged
        ? `skipped for a fork pull request and acknowledged with the "${entry.forkAcknowledgementLabel}" label`
        : `a fork pull request cannot run this job; a maintainer must run it against the merge head and apply the "${entry.forkAcknowledgementLabel}" label`;
      return result;
    }
    result.status = allowed ? 'SKIPPED_ALLOWED_FORK' : (conclusion === 'neutral' ? 'UNEXPECTED_NEUTRAL' : 'SKIPPED_UNEXPECTED');
    result.blocking = !allowed;
    result.detail = allowed
      ? 'skipped because the pull request comes from a fork, where the job cannot run; documented non-applicable case'
      : 'the check was skipped, which is not proof that the requirement passed';
    return result;
  }
  result.status = BLOCKING_CONCLUSIONS[conclusion] || `UNEXPECTED_${conclusion.toUpperCase()}`;
  result.detail = `conclusion ${conclusion}`;
  return result;
}

/**
 * Evaluates merge evidence for one revision.
 * `observations` is plain data so fixtures can exercise every branch offline:
 *   { sha, event, checkRuns, changedFiles, pullRequest: { number, headSha, fromFork, labels } }
 */
export function evaluateGate(observations, config = GATE_CONFIG) {
  const mode = observations.mode || 'pull-request';
  const checks = config.checks.map((entry) => evaluateCheck(entry, observations, config));
  const tamper = tamperVerdict(observations, config);
  const blockers = [];
  const warnings = [];

  for (const check of checks) {
    if (check.blocking) blockers.push({ kind: 'check', name: check.name, status: check.status, detail: check.detail, url: check.url });
    if (check.status === 'SKIPPED_ALLOWED_FORK') warnings.push({ kind: 'skip', name: check.name, detail: check.detail });
    if (check.status === 'DECLARED_DISABLED') warnings.push({ kind: 'declared-disabled', name: check.name, detail: check.detail });
  }

  if (observations.pullRequest?.headSha && observations.sha && observations.pullRequest.headSha !== observations.sha) {
    blockers.push({
      kind: 'revision',
      status: 'STALE_PULL_REQUEST_HEAD',
      detail: `evaluated ${observations.sha.slice(0, 12)} but the pull request head is ${observations.pullRequest.headSha.slice(0, 12)}`,
    });
  }
  if (tamper.blocked) {
    blockers.push({
      kind: 'tamper',
      status: 'GATE_FILES_MODIFIED',
      detail: `pull request modifies merge-evidence definitions (${tamper.files.join(', ')}); a reviewer must apply the "${config.overrideLabel}" label after review`,
    });
  } else if (tamper.files.length) {
    warnings.push({ kind: 'tamper-acknowledged', detail: `gate files modified with review acknowledgement: ${tamper.files.join(', ')}` });
  }

  const notes = observations.notes || [];
  for (const note of notes) warnings.push({ kind: 'note', detail: note });

  // A branch evaluation answers "is this revision mergeable?", and a revision
  // with no pull request has no merge to gate. Blocking there can only be fixed
  // by opening a pull request, so it would paint `main` red for work in
  // progress and teach everyone to ignore the gate. Every blocker is therefore
  // demoted to a finding: the underlying statuses stay visible (a FAILED check
  // still reads FAILED), only the verdict and the exit code change. Pull-request
  // evaluation keeps the fail-closed behaviour.
  const demotedBlockers = mode === 'branch' ? blockers.splice(0) : [];
  for (const blocker of demotedBlockers) {
    warnings.push({
      kind: 'branch-mode',
      status: blocker.status,
      name: blocker.name,
      detail: `${blocker.detail} (recorded, not blocking: no pull request proposes this revision)`,
    });
  }

  const counts = checks.reduce((acc, check) => {
    acc[check.status] = (acc[check.status] || 0) + 1;
    return acc;
  }, {});

  return {
    schemaVersion: 1,
    kind: 'studioflow-release-gate',
    mode,
    verdict: blockers.length ? 'BLOCK' : (mode === 'branch' ? 'NOT_APPLICABLE' : 'PASS'),
    sha: observations.sha || null,
    pullRequest: observations.pullRequest?.number ?? null,
    event: observations.event || null,
    counts,
    blockers,
    demotedBlockers,
    warnings,
    checks,
    tamperGuard: { blocked: tamper.blocked, files: tamper.files, overridden: Boolean(tamper.overridden) },
    evaluatedAt: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Presentation: exit codes and CI annotations                         */
/* ------------------------------------------------------------------ */

/**
 * Exit codes: 0 = nothing to block, 1 = merge evidence incomplete,
 * 2 = the gate could not evaluate (never a pass). Branch mode can only ever
 * return 0 or 2, by construction: every blocker is demoted to a finding there.
 */
export function exitCodeFor(report) {
  if (!report || report.verdict === 'ERROR') return 2;
  return report.verdict === 'BLOCK' ? 1 : 0;
}

const escapeAnnotation = (value) =>
  String(value).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

/**
 * State the tested revision and evaluation mode in the first annotation.
 */
export function annotationsFor(report) {
  if (!report) return [];
  if (report.verdict === 'ERROR') {
    return [`::error title=Release gate error::${escapeAnnotation(report.error || 'the gate could not evaluate merge evidence')}`];
  }
  const target = report.pullRequest
    ? `PR #${report.pullRequest} at ${(report.sha || 'unknown').slice(0, 12)}`
    : `revision ${(report.sha || 'unknown').slice(0, 12)} (no pull request)`;
  const lines = [
    `::notice title=Release gate target::Evaluated ${target} in ${report.mode} mode on event ${report.event || 'unknown'} — ${report.verdict}, ${report.blockers.length} blocker(s), ${report.warnings.length} warning(s).`,
  ];
  for (const blocker of report.blockers) {
    const name = blocker.name ? ` — ${blocker.name}` : '';
    lines.push(`::error title=Release gate blocker (${blocker.status})${name}::${escapeAnnotation(blocker.detail)}`);
  }
  // Declared-disabled workflows are reported in the summary of every run; the
  // annotation stream carries only what changed a decision.
  for (const warning of report.warnings.filter((entry) => entry.kind !== 'declared-disabled').slice(0, 20)) {
    const name = warning.name ? ` — ${warning.name}` : '';
    lines.push(`::warning title=Release gate warning (${warning.kind})${name}::${escapeAnnotation(warning.detail)}`);
  }
  return lines;
}

/* ------------------------------------------------------------------ */
/* GitHub API adapter                                                  */
/* ------------------------------------------------------------------ */

function apiBase() {
  return (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
}

async function api(path, { token, method = 'GET', body } = {}) {
  const response = await fetch(`${apiBase()}${path}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
      'user-agent': 'studioflow-release-gate',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`${method} ${path} -> HTTP ${response.status}: ${text.slice(0, 300)}`);
  }
  return response.json();
}

async function paginate(path, { token }) {
  const results = [];
  for (let page = 1; page <= 20; page += 1) {
    const separator = path.includes('?') ? '&' : '?';
    const data = await api(`${path}${separator}per_page=100&page=${page}`, { token });
    const items = Array.isArray(data) ? data : data.check_runs || [];
    results.push(...items);
    if (items.length < 100) break;
  }
  return results;
}

function config_defaultBranch() {
  return GATE_CONFIG.defaultBranch;
}

/**
 * Which pull request's changed files describe the revision under evaluation.
 * Explicit `--pr <n>` wins; otherwise the open pull request resolved from the
 * SHA; otherwise there is no pull request and therefore no changed-file list
 * (branch mode).
 */
export function selectChangedFilesPull({ pr, pullRequest }) {
  if (pr) return Number(pr);
  return pullRequest?.number ?? null;
}

/** Collects trusted observations for a revision. Throws on any API failure. */
async function observe({ repo, token, sha, pr }) {
  const observations = { sha, event: 'pull_request', checkRuns: [], changedFiles: [], pullRequest: null, notes: [] };

  if (pr) {
    const pull = await api(`/repos/${repo}/pulls/${pr}`, { token });
    observations.pullRequest = {
      number: pull.number,
      headSha: pull.head.sha,
      fromFork: pull.head.repo?.full_name !== pull.base.repo?.full_name,
      baseRef: pull.base.ref,
      labels: pull.labels || [],
      draft: Boolean(pull.draft),
      state: pull.state,
    };
    sha = sha || pull.head.sha;
    observations.sha = sha;
    if (pull.state !== 'open') observations.notes.push(`pull request is ${pull.state}; evidence is historical`);
  }
  if (!sha) throw new Error('no revision to evaluate: pass --sha or --pr');

  // When only a SHA is supplied, resolve the open pull request for that revision.
  if (!pr) {
    try {
      const pulls = await api(`/repos/${repo}/commits/${sha}/pulls`, { token });
      const open = (Array.isArray(pulls) ? pulls : []).find((pull) =>
        pull.state === 'open' && pull.head?.sha === sha && pull.base?.ref === config_defaultBranch());
      if (open) {
        observations.pullRequest = {
          number: open.number,
          headSha: open.head.sha,
          fromFork: open.head.repo?.full_name !== open.base.repo?.full_name,
          baseRef: open.base.ref,
          labels: open.labels || [],
          draft: Boolean(open.draft),
          state: open.state,
        };
      }
    } catch (error) {
      // A failed lookup must not become a silent "no pull request": that would
      // turn an unevaluable gate into a pass.
      throw new Error(`pull request lookup for ${sha.slice(0, 12)} failed: ${error.message}`);
    }
  }
  observations.mode = observations.pullRequest ? 'pull-request' : 'branch';
  observations.event = process.env.GITHUB_EVENT_NAME
    || (observations.pullRequest ? 'pull_request' : 'branch');

  // Use the same pull request for the changed paths and the tamper guard.
  const filesPull = selectChangedFilesPull({ pr, pullRequest: observations.pullRequest });
  if (filesPull) {
    const files = await paginate(`/repos/${repo}/pulls/${filesPull}/files`, { token });
    observations.changedFiles = files.map((file) => file.filename);
  }

  const checkRuns = await paginate(`/repos/${repo}/commits/${sha}/check-runs`, { token });
  observations.checkRuns = checkRuns.map((run) => ({
    id: run.id,
    name: run.name,
    status: run.status,
    conclusion: run.conclusion,
    head_sha: run.head_sha,
    started_at: run.started_at,
    completed_at: run.completed_at,
    details_url: run.details_url,
    html_url: run.html_url,
    app: { slug: run.app?.slug || 'unknown' },
    check_suite_id: run.check_suite?.id || null,
  }));

  // Legacy commit statuses are recorded so a status-only requirement is never
  // silently ignored; only the manifest can turn one into evidence.
  try {
    const combined = await api(`/repos/${repo}/commits/${sha}/status`, { token });
    const failed = (combined.statuses || []).filter((status) => ['failure', 'error'].includes(status.state));
    if (failed.length) {
      observations.notes.push(`${failed.length} commit status(es) report failure: ${failed.map((status) => `${status.context}=${status.state}`).join(', ')}`);
    }
  } catch (error) {
    observations.notes.push(`commit statuses unavailable: ${error.message}`);
  }

  return observations;
}

const CHECK_POLL_INTERVAL_MS = 30_000;
const CHECK_WAIT_MS = 115 * 60_000;

export async function waitForGateEvidence(readObservations, {
  waitMs = 0,
  now = Date.now,
  sleep = delay,
  onWait = () => {},
} = {}) {
  const deadline = now() + waitMs;
  let observations = await readObservations();
  while (true) {
    const report = evaluateGate(observations);
    const remaining = deadline - now();
    if (remaining <= 0 || report.verdict !== 'BLOCK' || observations.pullRequest?.state === 'closed'
      || !report.blockers.every(({ status }) => status === 'MISSING' || status === 'PENDING')) {
      return report;
    }

    onWait(report);
    await sleep(Math.min(CHECK_POLL_INTERVAL_MS, remaining));
    // Manual evaluations without --sha lock to the first observed PR head.
    observations = await readObservations(report.sha);
  }
}

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */

const args = process.argv.slice(2);

function writeReport(report, jsonPath) {
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
  if (report.verdict === 'ERROR') {
    const summary = `## Release gate: ERROR\n\n${report.error}\n`;
    writeFileSync(resolve(dirname(jsonPath), 'summary.md'), summary);
    if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, summary, { flag: 'a' });
    return;
  }
  const lines = [
    `## Release gate: ${report.verdict}`,
    '',
    `Revision \`${(report.sha || 'unknown').slice(0, 12)}\`${report.pullRequest ? ` · PR #${report.pullRequest}` : ''} · ${report.blockers.length} blocker(s), ${report.warnings.length} warning(s)`,
    '',
    '| Check | Classification | Status | Evidence |',
    '| --- | --- | --- | --- |',
    ...report.checks.map((check) => `| ${check.name} | ${check.classification} | ${check.status} | ${check.url || check.detail} |`),
  ];
  if (report.blockers.length) {
    lines.push('', '### Blockers', '', ...report.blockers.map((blocker) => `- **${blocker.status}** ${blocker.name || ''} — ${blocker.detail}`));
  }
  if (report.warnings.length) {
    lines.push('', '### Warnings', '', ...report.warnings.map((warning) => `- **${warning.kind}** ${warning.name || ''} — ${warning.detail}`));
  }
  const summary = `${lines.join('\n')}\n`;
  writeFileSync(resolve(dirname(jsonPath), 'summary.md'), summary);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, summary, { flag: 'a' });
  return summary;
}

const has = (flag) => args.includes(`--${flag}`);
const value = (name) => {
  const inline = args.find((argument) => argument.startsWith(`--${name}=`));
  if (inline) return inline.slice(name.length + 3);
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] && !args[index + 1].startsWith('--') ? args[index + 1] : null;
};

async function main() {
  if (has('self-test')) {
    // Run the fixtures as their own process. Importing them here would close an
    // import cycle (gate -> fixtures -> gate) around this module's top-level
    // await, which leaves the process waiting forever.
    const { spawnSync } = await import('node:child_process');
    const result = spawnSync(process.execPath, [resolve(dirname(fileURLToPath(import.meta.url)), 'release-gate-fixtures.mjs')], {
      stdio: 'inherit',
    });
    process.exit(result.status ?? 2);
  } else {
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    const repo = value('repo') || process.env.GITHUB_REPOSITORY;
    const jsonPath = resolve(value('json') || 'test-results/release-gate/report.json');
    if (!token) {
      console.error('release-gate: GITHUB_TOKEN/GH_TOKEN is required; refusing to guess evidence.');
      process.exit(2);
    }
    if (!repo) {
      console.error('release-gate: --repo owner/name or GITHUB_REPOSITORY is required.');
      process.exit(2);
    }
    try {
      const prArg = value('pr');
      if (has('pr') && !/^[1-9]\d*$/.test(prArg || '')) throw new Error('--pr must be a positive pull request number');
      const pr = prArg ? Number(prArg) : null;
      const report = await waitForGateEvidence(
        (sha = value('sha')) => observe({ repo, token, sha, pr }),
        {
          waitMs: has('wait-for-checks') ? CHECK_WAIT_MS : 0,
          onWait: ({ sha, blockers }) => {
            console.log(`release-gate: waiting on ${sha.slice(0, 12)}: ${blockers.map(({ name, status }) => `${name} (${status})`).join(', ')}`);
          },
        },
      );
      writeReport(report, jsonPath);
      console.log(`release-gate: ${report.verdict} (mode ${report.mode}) for ${(report.sha || '').slice(0, 12)} (${report.blockers.length} blocker(s))`);
      if (report.verdict === 'NOT_APPLICABLE') {
        console.log('release-gate: no pull request proposes this revision, so there is no merge to gate. Required pre-merge checks are reported as NOT_APPLICABLE_WITHOUT_MERGE.');
      }
      for (const blocker of report.blockers) console.error(`BLOCK ${blocker.status} ${blocker.name || ''} — ${blocker.detail}`);
      for (const warning of report.warnings) console.log(`WARN ${warning.kind} ${warning.name || ''} — ${warning.detail}`);
      // Annotations are how the decision becomes readable from the checks UI,
      // where the log archive may not be available to a reviewer.
      if (process.env.GITHUB_ACTIONS === 'true' || has('annotate')) {
        for (const line of annotationsFor(report)) console.log(line);
      }
      process.exit(exitCodeFor(report));
    } catch (error) {
      // Fail closed: an unevaluable gate is never a pass.
      const report = {
        schemaVersion: 1,
        kind: 'studioflow-release-gate',
        verdict: 'ERROR',
        error: error.message,
        evaluatedAt: new Date().toISOString(),
      };
      try { writeReport(report, jsonPath); } catch { /* report writing is best-effort on error */ }
      if (process.env.GITHUB_ACTIONS === 'true' || has('annotate')) {
        for (const line of annotationsFor(report)) console.log(line);
      }
      console.error(`release-gate: ERROR ${error.message}`);
      process.exit(2);
    }
  }
}

// Only run the CLI when this file is the entry point (not when it is imported
// by the fixtures or the verification suite).
const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
const modulePath = fileURLToPath(import.meta.url);
if (invokedPath === modulePath) {
  await main();
}
