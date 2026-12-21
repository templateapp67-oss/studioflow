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
//     unless a designated reviewer approves this head or the fallback label is present;
//   * missing, pending, cancelled, timed-out, unexpected-skipped and stale
//     checks all block; a documented conditional skip (fork PR) is the only
//     allowed gap, and it is reported with its reason;
//   * post-merge-only checks are excluded explicitly, so the gate cannot
//     deadlock on a workflow that only exists after the merge;
//   * any API/observation failure is an ERROR (exit 2), never a pass — the gate
//     is fail-closed by construction.
//
// Usage:
//   node scripts/release-gate.mjs --pr 308 [--sha <sha>] [--json <path>] [--summary <path>]
//   node scripts/release-gate.mjs --sha <sha>            # branch/revision without a PR
//   node scripts/release-gate.mjs --self-test             # built-in fixture smoke test
// Env: GITHUB_TOKEN / GH_TOKEN, GITHUB_REPOSITORY (owner/name), GITHUB_API_URL.
//
// Exit codes: 0 = merge evidence complete, 1 = blocked, 2 = gate could not run.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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

const gateReviewers = new Set(['templateapp67-oss', 'promptaivideo4-coder']);

function currentApprover(pr, sha) {
  if (!pr?.author || !sha || pr.headSha !== sha) return null;
  // GitHub lists reviews chronologically. Comments do not replace a decision.
  const latest = new Map();
  for (const review of pr.reviews || []) {
    const login = review.user?.login?.toLowerCase();
    if (!gateReviewers.has(login) || login === pr.author.toLowerCase()) continue;
    if (review.state === 'COMMENTED' || review.state === 'PENDING') continue;
    latest.set(login, review);
  }
  for (const [login, review] of latest) {
    if (review.state === 'APPROVED' && review.commit_id === sha) return login;
  }
  return null;
}

function tamperVerdict(observations, config) {
  const changed = observations.changedFiles || [];
  const hits = changed.filter((file) =>
    config.tamperGuardPaths.some((guarded) => file === guarded || file.startsWith(guarded)));
  if (!hits.length) return { blocked: false, files: [] };
  const labels = (observations.pullRequest?.labels || []).map((label) =>
    typeof label === 'string' ? label : label.name);
  const approvedBy = currentApprover(observations.pullRequest, observations.sha);
  const overridden = !approvedBy && labels.includes(config.overrideLabel);
  return { blocked: !approvedBy && !overridden, files: hits, overridden, approvedBy };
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
  if (entry.classification === 'conditional' && entry.events && !entry.events.includes(observations.event || 'pull_request')) {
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

  if (!candidates.length) {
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
      detail: `pull request modifies merge-evidence definitions (${tamper.files.join(', ')}); a non-author approval from ${[...gateReviewers].join(" or ")} on this SHA is required unless the "${config.overrideLabel}" fallback is applied`,
    });
  } else if (tamper.files.length) {
    warnings.push({ kind: 'tamper-acknowledged', detail: `gate files acknowledged by ${tamper.approvedBy || config.overrideLabel}: ${tamper.files.join(', ')}` });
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
    // event is the invocation event; sourceEvent created upstream checks and
    // controls conditional requirement applicability.
    event: observations.triggerEvent || observations.event || null,
    sourceEvent: observations.event || null,
    counts,
    blockers,
    demotedBlockers,
    warnings,
    checks,
    tamperGuard: { blocked: tamper.blocked, files: tamper.files, overridden: Boolean(tamper.overridden), approvedBy: tamper.approvedBy || null },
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
 * Check-run annotations. A workflow_run evaluation of a pull request head looks
 * identical to a `main` evaluation from the outside unless the target is stated,
 * so the first annotation always names the revision and the mode, and every
 * blocker/warning becomes its own annotation instead of hiding inside a log.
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
/* Evidence synchronization                                            */
/* ------------------------------------------------------------------ */

const defaultSleep = (milliseconds) =>
  new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));

/**
 * Missing and in-progress check runs are not terminal evidence. The workflow
 * waits for them to appear/finish, even when a separate policy blocker (such as
 * an unacknowledged gate-file change) or a terminal check failure is already
 * known. This produces a complete report without changing the fail-closed
 * verdict; timeout leaves every missing/pending requirement blocking.
 */
export function unsettledEvidence(report) {
  return (report?.blockers || []).filter((blocker) =>
    blocker.kind === 'check' && ['MISSING', 'PENDING'].includes(blocker.status));
}

/**
 * Re-observe GitHub until all applicable check evidence is terminal, the PR head
 * is superseded, or the bounded deadline expires. Injectable clock/sleep make
 * the synchronization contract deterministic in offline tests.
 */
export async function waitForEvidence({
  observe: observeEvidence,
  timeoutMs = 7_200_000,
  pollIntervalMs = 60_000,
  now = Date.now,
  sleep = defaultSleep,
  onWait = null,
} = {}) {
  if (typeof observeEvidence !== 'function') throw new TypeError('waitForEvidence requires an observe function');
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) throw new RangeError('timeoutMs must be a non-negative finite number');
  if (!Number.isFinite(pollIntervalMs) || pollIntervalMs <= 0) throw new RangeError('pollIntervalMs must be a positive finite number');
  if (typeof now !== 'function' || typeof sleep !== 'function') throw new TypeError('now and sleep must be functions');
  if (onWait !== null && typeof onWait !== 'function') throw new TypeError('onWait must be a function when provided');

  const deadline = now() + timeoutMs;
  let attempts = 0;

  for (;;) {
    const observations = await observeEvidence();
    attempts += 1;
    const report = evaluateGate(observations);

    // A newer push supersedes this run. Do not spend the full wait window
    // collecting evidence for an obsolete SHA; the queued synchronize event
    // must evaluate the new head instead.
    const superseded = Boolean(
      observations.pullRequest?.headSha
      && observations.sha
      && observations.pullRequest.headSha !== observations.sha
    );
    if (report.mode !== 'pull-request' || superseded) {
      return { observations, report, attempts, timedOut: false, superseded };
    }

    const waiting = unsettledEvidence(report);
    // A policy blocker (for example GATE_FILES_MODIFIED) does not mean that
    // upstream CI has settled. Keep polling so the final report includes every
    // applicable check. Terminal failures remain blocking; they simply do not
    // hide other checks that are still queued or running.
    if (!waiting.length) {
      return { observations, report, attempts, timedOut: false, superseded: false };
    }

    const remainingMs = deadline - now();
    if (remainingMs <= 0) {
      const note = `Timed out waiting for terminal check evidence after ${Math.ceil(timeoutMs / 1000)} seconds; still missing/in-progress: ${waiting.map((item) => item.name).join(', ')}. These requirements remain blocking.`;
      const timedOutObservations = {
        ...observations,
        notes: [...(observations.notes || []), note],
      };
      return {
        observations: timedOutObservations,
        report: evaluateGate(timedOutObservations),
        attempts,
        timedOut: true,
        superseded: false,
      };
    }

    if (onWait) onWait({ attempts, waiting, remainingMs });
    await sleep(Math.min(pollIntervalMs, remainingMs));
  }
}

/* ------------------------------------------------------------------ */
/* GitHub API adapter                                                  */
/* ------------------------------------------------------------------ */

function apiBase() {
  return (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
}

async function api(path, { token } = {}) {
  const requestUrl = `${apiBase()}${path}`;
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'x-github-api-version': '2022-11-28',
    'user-agent': 'studioflow-release-gate',
  };
  for (let attempt = 1; ; attempt += 1) {
    let response;
    try {
      response = await fetch(requestUrl, { headers, signal: AbortSignal.timeout(30000) });
    } catch (error) {
      if (attempt === 3) throw new Error(`GET ${path} failed: ${error.message}`, { cause: error });
      await defaultSleep(attempt * 2000);
      continue;
    }
    if (response.ok) return response.json();
    const detail = (await response.text()).slice(0, 300);
    if (attempt === 3 || (response.status !== 429 && response.status < 500)) {
      throw new Error(`GET ${path} -> HTTP ${response.status}: ${detail}`);
    }
    await defaultSleep(attempt * 2000);
  }
}

async function paginate(path, { token }) {
  const results = [];
  for (let page = 1; page <= 20; page += 1) {
    const separator = path.includes('?') ? '&' : '?';
    const data = await api(`${path}${separator}per_page=100&page=${page}`, { token });
    const items = Array.isArray(data) ? data : data.check_runs || [];
    results.push(...items);
    if (items.length < 100) return results;
  }
  throw new Error(`GitHub API ${path} exceeded the pagination limit; refusing truncated merge evidence.`);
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
      author: pull.user?.login,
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

  // workflow_run and manual runs only know the SHA; resolve the open pull
  // request from it so tamper detection and head-staleness still apply.
  if (!pr) {
    try {
      const pulls = await paginate(`/repos/${repo}/commits/${sha}/pulls`, { token });
      const open = pulls.find((pull) =>
        pull.state === 'open' && pull.head?.sha === sha && pull.base?.ref === config_defaultBranch());
      if (open) {
        observations.pullRequest = {
          number: open.number,
          headSha: open.head.sha,
          author: open.user?.login,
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
  const triggerEvent = process.env.GITHUB_EVENT_NAME
    || (observations.pullRequest ? 'pull_request' : 'branch');
  // A PR always needs its PR checks, including when evaluated on demand.
  // For branch evidence use the source workflow event when available.
  observations.event = observations.pullRequest
    ? 'pull_request'
    : process.env.GATE_SOURCE_EVENT || triggerEvent;
  observations.triggerEvent = triggerEvent;

  // The pull whose file list defines the changed paths is the one under
  // evaluation, whichever way it was discovered. `--sha` runs (workflow_run,
  // manual) resolve the open pull request above, and that file list must not be
  // thrown away: dropping it silently disabled the tamper guard and the
  // path-filter rule.
  const filesPull = selectChangedFilesPull({ pr, pullRequest: observations.pullRequest });
  if (filesPull) {
    const files = await paginate(`/repos/${repo}/pulls/${filesPull}/files`, { token });
    observations.changedFiles = files.flatMap(file =>
      file.previous_filename ? [file.filename, file.previous_filename] : [file.filename]);
    // Avoid review API calls for ordinary changes and the existing label fallback.
    if (tamperVerdict(observations, GATE_CONFIG).blocked) {
      observations.pullRequest.reviews = await paginate(`/repos/${repo}/pulls/${filesPull}/reviews`, { token });
    }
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

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */

const args = process.argv.slice(2);

function writeReport(report, jsonPath) {
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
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
      const observeArgs = {
        repo,
        token,
        sha: value('sha'),
        pr: value('pr') ? Number(value('pr')) : null,
      };
      let report;
      if (has('wait-for-evidence')) {
        const waitSeconds = Number(value('wait-seconds') || process.env.RELEASE_GATE_WAIT_SECONDS || 7200);
        const pollSeconds = Number(value('poll-seconds') || process.env.RELEASE_GATE_POLL_SECONDS || 60);
        if (!Number.isSafeInteger(waitSeconds) || waitSeconds < 1) {
          throw new Error('--wait-seconds / RELEASE_GATE_WAIT_SECONDS must be a positive integer');
        }
        if (!Number.isSafeInteger(pollSeconds) || pollSeconds < 1) {
          throw new Error('--poll-seconds / RELEASE_GATE_POLL_SECONDS must be a positive integer');
        }
        const synchronized = await waitForEvidence({
          observe: () => observe(observeArgs),
          timeoutMs: waitSeconds * 1000,
          pollIntervalMs: pollSeconds * 1000,
          onWait: ({ attempts, waiting, remainingMs }) => {
            const names = waiting.map((item) => item.name).join(', ');
            console.log(`release-gate: poll ${attempts}; waiting for ${waiting.length} check(s): ${names}; ${Math.ceil(remainingMs / 1000)}s remain`);
          },
        });
        report = synchronized.report;
        if (synchronized.timedOut) {
          console.error('release-gate: evidence wait timed out; unresolved requirements remain BLOCKING.');
        } else if (synchronized.superseded) {
          console.error('release-gate: tested SHA was superseded by a newer PR head; this run remains BLOCKED as stale evidence.');
        }
      } else {
        report = evaluateGate(await observe(observeArgs));
      }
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
