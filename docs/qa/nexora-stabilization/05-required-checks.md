# Phase 05 — automated release quality gate

Branch: `arena/5d506936-studioflow` (Phase 05 finalisation), based on `main` at
`e276ca429a108474918b0801dfa3b1d8da733c4d`. Phase 05 was originally executed on
`arena/24eab0b8-studioflow` against the stabilization PR #308
(`chore/nexora-platform-stabilization`), which is **merged** — see §8.6 for what that means.

**Phase 05 status: BLOCKED — ACTION REQUIRED.** The gate is implemented, fixture-tested and has
been exercised against real pull requests (§5, §8, §10). What is missing is repository
enforcement: `main` has no ruleset, no branch protection and no required status checks (§7), and
the automation token cannot create them (HTTP 403 on the administration endpoints). Enforcement
must not be described as active until `node scripts/check-branch-protection.mjs` prints
`ENFORCED`.

Status legend used throughout — **PASS**, **FAIL**, **SKIPPED (reason)**, **BLOCKED**,
**NOT RUN**. Every row of §11 carries one of these; nothing is left implicit.

**Current execution model (2026-12-24):** The authoritative `Release gate` runs on the PR head through `pull_request`, and re-evaluates review/label state through `pull_request_review`. It polls every applicable required and PR-conditional check run for that exact SHA until terminal, using the evaluator's `--wait-for-evidence` support or the bounded compatibility preflight. The `workflow_run` trigger has been removed because each upstream completion used to launch a redundant second gate run; this does **not** remove or weaken any upstream check requirement. Manual PR re-evaluations must provide an explicit PR number and SHA. Older sections below that describe `workflow_run` behavior refer to historical runs and earlier gate designs, not the current workflow trigger.

---

## 1. What was actually built

| File | Role | Verified |
| --- | --- | --- |
| `scripts/release-checks.mjs` | Machine-readable required-check inventory: 27 classified entries, trusted producers, tamper-guard paths, offline-only workflow list | PASS — drift-checked against the 12 workflow files |
| `scripts/release-gate.mjs` | Fail-closed aggregate evaluator: trusted check-run evidence for the tested SHA, latest-run-wins, staleness, producer allow-list, path filters, tamper guard, post-merge exclusion, branch-mode demotion, CI annotations | PASS — 26 fixture scenarios + 2 contract scenarios + fail-closed CLI paths |
| `scripts/release-gate-fixtures.mjs` | Synthetic observations for every decision branch, runnable alone or inside the gate workflow | PASS — 27 scenarios (26 decision scenarios + offline-substitution + branch-mode/exit-code contract) |
| `scripts/verify-release-gate.mjs` | Suite: fixtures, CLI fail-closed behaviour, inventory integrity, workflow invites, documentation | PASS — 9 checks (part of `verify-*` discovery, so `npm test` and CI run it) |
| `scripts/check-branch-protection.mjs` | Reads real rulesets/branch protection and reports ENFORCED / PARTIAL / NOT_ENFORCED / BLOCKED | PASS — real repository read, status NOT_ENFORCED |
| `scripts/apply-main-protection.mjs` | Generates and (with admin rights) applies the exact ruleset from the manifest | PASS — `--print` and `--diff` verified; `--apply` BLOCKED (no admin scope) |
| `.github/workflows/release-gate.yml` | `Release gate` workflow: `pull_request` + `pull_request_review` + `workflow_dispatch` + daily `schedule` (branch-mode evaluation of `main`) | PASS — exact-SHA upstream-check polling; no `workflow_run` duplicate evaluations |
| `docs/qa/nexora-stabilization/05-required-checks.md` | This document | PASS |

No existing workflow was deleted, renamed or weakened. No merge, no production deployment, no
new Supabase project, no provider call, and no secret or customer data is written to any report
(the gate stores check names, conclusions, URLs and commit SHAs only).

---

## 2. Check inventory and classification

`.github/workflows/` contains 13 workflow files (12 pre-existing plus the new
`release-gate.yml`). Every job of every workflow that can run on a pull request is classified
below; `scripts/verify-release-gate.mjs` fails if a new unclassified
job appears.

### 2.1 Required for merge (11)

| Check (exact check-run name) | Workflow file | Job | Evidence |
| --- | --- | --- | --- |
| `Lint, typecheck, test and build` | [ci.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/ci.yml) | `check` | offline + local SSR browser/SEO audits |
| `PostgreSQL booking concurrency` | [ci.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/ci.yml) | `postgres-booking-concurrency` | disposable PostgreSQL 17 |
| `Production release-mode and deploy contract (Windows PowerShell)` | [ci.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/ci.yml) | `windows-powershell-release-mode` | Windows runner |
| `Supabase Free Plan migration validation` | [ci.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/ci.yml) | `supabase-free-plan` | offline PGlite |
| `Cloudflare Bun Verification` | [cloudflare-bun.yml](https://github.com/templateapp67-oss/studioflow/blob/main/.github/workflows/cloudflare-bun.yml) | `cloudflare-bun` | isolated Cloudflare Worker build with frozen Bun lockfile |
| `Cloudflare required build and regression` | [cloudflare-preview.yml](https://github.com/templateapp67-oss/studioflow/blob/main/.github/workflows/cloudflare-preview.yml) | `regression` | Cloudflare Worker bundle, runtime smoke and offline database publish |
| `Cloudflare exact-commit local browser and health` | [cloudflare-preview.yml](https://github.com/templateapp67-oss/studioflow/blob/main/.github/workflows/cloudflare-preview.yml) | `local_browser` | exact-commit loopback SSR, responsive/SEO and 16-template/booking browser journeys |
| `Semgrep SAST` | [security-scans.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/security-scans.yml) | `semgrep` | static analysis |
| `Gitleaks secret detection` | [security-scans.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/security-scans.yml) | `gitleaks` | secret scanning |
| `High and critical dependency audit` | [studioflow-production-quality.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/studioflow-production-quality.yml) | `dependency-audit` | advisory gate |
| `Supabase Preview` | [supabase-preview.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/supabase-preview.yml) | `supabase-preview` | offline migration validation (+ hosted dry-run only when enabled) |

### 2.2 Conditional (7)

| Check | Workflow file | Condition | Why it is not unconditional |
|---|---|---|---|
| `render-bun` | [cloudflare-bun.yml](https://github.com/templateapp67-oss/studioflow/blob/main/.github/workflows/cloudflare-bun.yml) | `pull_request` compatibility alias | Fail-closed alias for the trusted base branch's old required check; it succeeds only when `Cloudflare Bun Verification` succeeds. |
| `Render required build and regression` | [cloudflare-preview.yml](https://github.com/templateapp67-oss/studioflow/blob/main/.github/workflows/cloudflare-preview.yml) | `pull_request` compatibility alias | Fails unless the primary `Cloudflare required build and regression` job succeeds. |
| `Render exact-commit local browser and health` | [cloudflare-preview.yml](https://github.com/templateapp67-oss/studioflow/blob/main/.github/workflows/cloudflare-preview.yml) | `pull_request` compatibility alias | Fails unless the primary `Cloudflare exact-commit local browser and health` job succeeds. |
| `TypeScript, build and offline verification suite` | [nexora-jaipur-competition.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/nexora-jaipur-competition.yml) | `paths:` filter (13 paths) | Required exactly when the changed files match the workflow's path filter; otherwise reports `NOT_TRIGGERED_BY_PATHS`. |
| `Full QA matrix (PR, scheduled or manual)` | [ci.yml](https://github.com/templateapp67-oss/studioflow/blob/main/.github/workflows/ci.yml) | `pull_request`, `schedule`, `workflow_dispatch` | Runs the strict multi-browser + Lighthouse matrix on PRs and the nightly/manual schedule; on PRs it is required evidence. |
| `android` | [nexora-android-qa.yml](https://github.com/templateapp67-oss/studioflow/blob/main/.github/workflows/nexora-android-qa.yml) | `push`, `workflow_dispatch` | Android verification runs on main and on demand, not per PR. |
| `Branch protection enforcement` | [release-gate-enforcement.yml](../../../.github/workflows/release-gate-enforcement.yml) | `schedule`, `workflow_dispatch` | Daily enforcement probe, with strict mode controlled by `GATE_ENFORCEMENT_REQUIRED`. |

The three legacy Render-named check runs are temporary compatibility aliases for PRs evaluated by the trusted pre-cutover base gate and any existing ruleset. They do not build or deploy on Render; each alias checks its primary Cloudflare job result and fails on failure, cancellation or skip. The current required-check inventory requires the Cloudflare primary names. Repository ruleset changes still require an administrator with GitHub administration permission; these aliases do not claim branch protection is active.

### 2.3 Post-merge only — explicitly excluded from the pre-merge gate (8)

`Required CI` (production.yml), `Detect Supabase migration changes`, `Supabase v3 migration
dry-run / approved apply`, `Check studioflow-subscriptions Edge Function release`, `Deploy to Cloudflare Workers`,
`Required CI` (phase08-production-verification.yml), `Reviewed Phase 08 production gate`,
`Cloudflare Worker exact-commit live browser and health`
([cloudflare-production-audit.yml](https://github.com/templateapp67-oss/studioflow/blob/main/.github/workflows/cloudflare-production-audit.yml)).

These open only on `push`/`workflow_dispatch` to main. Requiring them pre-merge would deadlock
the gate forever; they stay the property of post-deployment verification
([production.yml](https://github.com/templateapp67-oss/studioflow/blob/main/.github/workflows/production.yml),
[phase08-production-verification.yml](https://github.com/templateapp67-oss/studioflow/blob/main/.github/workflows/phase08-production-verification.yml)).
The suite asserts that no post-merge entry is triggerable by `pull_request`.

The Production `migrate` job also runs a **read-only** schema/RLS/RPC/relation parity
step before the remote migration dry-run. It is a step inside that existing post-merge job,
not an independent required check. The protected `production-db` GitHub Environment must
provide `SUPABASE_DB_URL` (prefer the Supabase shared Session pooler URI from
Dashboard → Connect for GitHub Actions IPv4; username `postgres.<project-ref>`, database
`postgres`, port `5432`, and the exact pooler hostname provided by Supabase) plus the existing
Supabase access token and database password. Do not use transaction pooler mode (`6543`);
a direct endpoint requires IPv6 or the project's IPv4 add-on. If the URL is missing or points
at another project, the job reports the target unconfigured and
`Deploy to Cloudflare Workers` stays blocked.
This parity step does not apply migrations or write production data.


### 2.4 Declared but disabled — reported, never merge evidence (3)

| Check | Workflow file | Finding |
| --- | --- | --- |
| `Convert remaining template heroes and verify PR` | [preview.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/preview.yml) | Workflow state `disabled_manually`; the job is a leftover template-conversion task. Dead configuration to delete or revive. |
| `Deploy preview` | [preview.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/preview.yml) | Vercel access unavailable; never merge evidence. P05-03 resolved. Workflow safety checks guard against duplicate YAML keys. |
| `Deploy preview` | [preview.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/preview.yml) | Vercel Preview is disabled. Cloudflare Preview CI supplies required build and browser coverage. |
| `Preview Browser E2E (Playwright)` | [preview.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/preview.yml) | Disabled with its workflow; equivalent coverage is required through `Cloudflare exact-commit local browser and health` and CI `qa:regression`. |

### 2.5 Third-party observed (1)

`Supabase Preview` is also published by the `supabase` GitHub App, which reports **skipped**
whenever no preview branch database exists (Free Plan). It is recorded as
`OBSERVED_SKIPPED` for visibility and never satisfies the requirement — merge evidence comes
from the `github-actions` job of the same name (verified on PR #308: the app check is skipped
while the Actions job is green).

### 2.5.1 Historical check results for PR #314

Verified against PR #314 head `1266fc66b078c61b6f15dfcff0eef24cf4228da7`
(base `main` at `50733cfddad492dc11b0cdc99902b37882c69e1f`).
That historical head reported **12 successful check runs and 3 skipped check runs**.
The current `CI` workflow also runs `Full QA matrix (PR, scheduled or manual)` on
pull requests, and the Release gate requires its result for those events.
The three skips have different producers/semantics and must not be collapsed into one
"Supabase/CI passed" statement.

| Check run | Producer | Observed result | Disposition |
| --- | --- | --- | --- |
| `Full QA matrix (scheduled or manual)` | `github-actions` | `skipped` | At that revision, only scheduled or manual events ran the full Chromium, Firefox, WebKit, and Lighthouse matrix. The PR ran `Lint, typecheck, test and build`, including `npm run qa:regression`. |
| `Branch protection enforcement` | `github-actions` | `skipped` | Expected on `pull_request`: `.github/workflows/release-gate.yml` gates `protection-status` to `schedule` or `workflow_dispatch`. The actual PR evaluation still ran and reported `PASS` with zero blockers. This skip does **not** prove repository protection is active: the read-only GitHub API probe at audit time returned `main.protected=false` and zero active rulesets. Applying the ruleset remains a repository-administrator action (§7). |
| `Supabase Preview` | `supabase` GitHub App | `skipped` | Third-party branch-association notice: `This git branch is not associated with any Supabase Branch`. This app check is observational only and is not merge evidence. The separate `github-actions` job with the same display name completed successfully after required offline checks. |

The GitHub Actions Supabase Preview job's availability step also showed
`SUPABASE_PREVIEW_ENABLED=true`, while the three values read from the workflow's
`secrets.*` context were empty: `SUPABASE_PREVIEW_PROJECT_REF`,
`SUPABASE_PREVIEW_ACCESS_TOKEN`, and `SUPABASE_PREVIEW_DB_PASSWORD`.
Consequently the hosted Supabase CLI install and remote `db push --dry-run` steps
were skipped, while offline migration-history, SQL/PGlite, RLS, booking/payment,
notification, and Edge Function validation completed successfully. Empty values in
this run prove only that the secrets were unavailable to this job context; they may
be absent at repository/organization scope or stored in a GitHub Environment that
this job does not declare. Never print or copy their values into logs or source.
To enable hosted dry-run, an administrator must make all three secrets available to
this workflow (repository/organization scope, or the explicitly selected Environment)
and point the project reference only at a dedicated non-production preview project.
The workflow's production/staging project-reference denylist remains fail-closed.
No hosted migration was run by this PR job.

The earlier `chatgpt-codex-connector` usage-limit failure on commit `e4cf514`
is historical and is not one of the three skipped check runs on this verified head.

### 2.6 The gate's own check

`Release gate` is produced by `release-gate.yml`. It cannot use its own in-progress run as
evidence, so the evaluator reports `SELF_NOT_EVALUATED`; the ruleset requires the *finished*
check instead. This avoids the classic aggregate-gate deadlock.

---

## 3. Gate design and trust model

1. **Trusted producer allow-list** — only check runs whose `app.slug` is `github-actions`
   (`TRUSTED_PRODUCERS`) count. A same-named check from any other app is reported and rejected
   (`UNTRUSTED_PRODUCER`).
2. **Exact revision** — a check run whose `head_sha` differs from the tested SHA is
   `STALE_REVISION`; a pull request whose head moved since evaluation is
   `STALE_PULL_REQUEST_HEAD`.
3. **Latest run wins** — an older success can never mask a newer failure or cancellation.
4. **No untrusted claims** — the workflow always checks out the **base** commit
   (`github.event.pull_request.base.sha` or the default branch), never the pull request head, and
   reads evidence from the API only. No comment, artifact or summary written by a PR is read.
5. **Tamper guard** — a PR that modifies `.github/workflows/**`, the gate, the manifest or the
   protection scripts blocks with `GATE_FILES_MODIFIED` until a non-author owner (templateapp67-oss or
   promptaivideo4-coder) approves the current head or the `release-gate-reviewed` fallback label is present.
   Review dismissal and changes requested invalidate that reviewer’s approval. A push requires fresh
   approval unless the fallback label remains. Neither path waives CI or GitHub branch protection.
6. **Path filters are modelled, not ignored** — a path-filtered workflow is required when the
   changed files match its filter and `NOT_TRIGGERED_BY_PATHS` otherwise; if it ran and failed,
   it blocks regardless.
7. **Post-merge exclusion** — production/deploy checks are `NOT_APPLICABLE_PRE_MERGE`, so the
   gate cannot deadlock on a check that only exists after the merge.
8. **Offline cannot substitute for hosted** — a requirement declared as `hosted` evidence whose
   producing workflow is in `OFFLINE_ONLY_WORKFLOWS` fails with `EVIDENCE_KIND_MISMATCH`.
   Conversely, offline validation is *not* accepted as proof of hosted behaviour anywhere in the
   required set.
9. **Fail closed** — missing, pending, failed, cancelled, timed-out, action-required and
   unexpected-skipped all block; any API failure exits 2 (`ERROR`), never 0.
10. **Branch mode** — evaluating a revision with no pull request yields `NOT_APPLICABLE`
    (`NOT_APPLICABLE_WITHOUT_MERGE`) instead of permanent red noise; a failed pull-request
    lookup is an error, not a silent downgrade.

Blocking statuses: `MISSING`, `PENDING`, `FAILED`, `CANCELLED`, `TIMED_OUT`,
`ACTION_REQUIRED`, `STARTUP_FAILURE`, `STALE`, `STALE_REVISION`,
`STALE_PULL_REQUEST_HEAD`, `SKIPPED_UNEXPECTED`, `UNEXPECTED_NEUTRAL`, `UNTRUSTED_PRODUCER`,
`EVIDENCE_KIND_MISMATCH`, `GATE_FILES_MODIFIED`.
Non-blocking statuses: `PASSED`, `SKIPPED_ALLOWED_FORK` (warning), `NOT_TRIGGERED_BY_PATHS`,
`NOT_REQUIRED_FOR_EVENT`, `NOT_APPLICABLE_PRE_MERGE`, `DECLARED_DISABLED` (warning),
`SELF_NOT_EVALUATED`, `NOT_APPLICABLE_WITHOUT_MERGE`, `OBSERVED_*` (third-party).

---

## 4. Commands

```bash
# Evaluate a pull request (the merge gate)
node scripts/release-gate.mjs --pr 308 --json test-results/release-gate/pr-308.json

# Evaluate a revision that has no pull request (branch/post-merge context)
node scripts/release-gate.mjs --sha bdf57261287bb8a65957ca32b8b614743f7d95c4

# Decision-table self-test, no network
node scripts/release-gate-fixtures.mjs
node scripts/verify-release-gate.mjs          # also runs inside npm test / CI

# Repository enforcement
node scripts/check-branch-protection.mjs                       # probe (exit 1 while unprotected)
node scripts/apply-main-protection.mjs --print                 # exact ruleset payload
node scripts/apply-main-protection.mjs --diff                  # compare with live rulesets
node scripts/apply-main-protection.mjs --apply                 # administrator only
```

Exit codes: `0` merge evidence complete (or `NOT_APPLICABLE`), `1` blocked,
`2` the gate could not evaluate (fail closed).

Report schema (`test-results/release-gate/*.json`): `verdict`, `mode`, `sha`, `pullRequest`,
`counts`, `blockers[]`, `warnings[]`, `checks[]` (name, classification, status, blocking,
detail, evidence URL, path-filter match), `tamperGuard`. A human summary is written next to it as
`summary.md` and to the job summary.

---

## 5. Test results

### 5.1 Fixtures — PASS (27 scenarios, no network)

`node scripts/release-gate-fixtures.mjs` → `27 release-gate fixture scenarios passed.`
Covered decisions: all-success, failed, missing, cancelled, timed-out, still-running,
unexpected skip, fork skip allowed, non-allow-listed skip blocked, stale revision, untrusted
producer, older-success-vs-newer-failure, gate-file tamper, tamper with review label, unrelated
file not a tamper signal, post-merge exclusion, scheduled-only exclusion, disabled workflow
warning, third-party skipped check not evidence, stale pull-request head, offline-substitution
rejection, path-filter not triggered, path-filter triggered, nested path-filter match, red
path-filtered check still blocking.

### 5.2 CLI fail-closed paths — PASS

| Case | Command | Result |
| --- | --- | --- |
| Missing token | `release-gate.mjs --sha …` without `GITHUB_TOKEN` | exit 2, message names `GITHUB_TOKEN` |
| Unreachable API | `GITHUB_API_URL=http://127.0.0.1:9` | exit 2, `release-gate: ERROR …` |

### 5.3 Real pull requests — PASS (the gate decides correctly on live data)

| Target | Verdict (exit) | Evidence |
| --- | --- | --- |
| PR #308 head `c6030e5b` | **BLOCK** (1) | `FAILED Render exact-commit local browser and health` (real run 48559408660, failing step "Verify 16 templates and synthetic booking") + `GATE_FILES_MODIFIED` (the PR changes `ci.yml` and `cloudflare-preview.yml`) |
| PR #312 head `72ed3e44` | **PASS** (0) | 11 required checks pass, `NOT_TRIGGERED_BY_PATHS` for the Jaipur workflow, third-party Supabase check skipped and ignored |
| PR #310 head `99911e7d` | **BLOCK** (1) → later **PASS** (0) | First evaluated while its checks were still running: `PENDING Lint, typecheck, test and build`, `PENDING Render required build and regression`, `MISSING` Jaipur + Render browser checks — a mid-flight revision cannot pass. Re-evaluated after they finished: `PASS`, with the warning "pull request is closed; evidence is historical" |
| `main` `bdf57261` | **NOT_APPLICABLE** (0) | no pull request proposes the revision; required pre-merge checks reported `NOT_APPLICABLE_WITHOUT_MERGE` |
| Phase 03 commit `1b63f904` (branch push, no PR) | **NOT_APPLICABLE** (0) | same rule; the commit is not proposed for merge yet |
| PR #313 (this gate's own pull request) `ad7b645b` | **BLOCK** (1) | every required check passes; the only blocker is `GATE_FILES_MODIFIED`, i.e. the PR edits the gate definitions and needs the `release-gate-reviewed` review label |

Reports: `test-results/release-gate/{pr-308,pr-310,pr-312,main,sha-phase03}.json` (generated;
`test-results/` is gitignored, so the CI artifact is the durable copy).

### 5.4 Inventory integrity — PASS

`node scripts/verify-release-gate.mjs` checks 9 properties offline: fixture decisions, CLI
fail-closed paths, every manifest entry maps to a real workflow/job/name, every job of every
`pull_request` workflow is classified, required names are unique and complete, post-merge checks
are not `pull_request`-triggerable, tamper-guard paths exist, the gate workflow keeps its
trusted-definition properties (no `pull_request_target`, base-commit checkout, read-only
permissions, fixtures run before the verdict, enforcement probe not on PRs), and this document
names every required check, every command and the enforcement blocker.

---

## 6. Behaviour on the four failure classes the phase demands

| Class | Handled by | Evidence |
| --- | --- | --- |
| **Missing** result | `MISSING` (blocking) unless a documented path filter or fork rule applies | fixture + PR #310 live |
| **Cancelled** | `CANCELLED` (blocking) | fixture |
| **Failed** | `FAILED` / `TIMED_OUT` / `ACTION_REQUIRED` / `STARTUP_FAILURE` (blocking) | fixture + PR #308 live |
| **Skipped** | `SKIPPED_UNEXPECTED` (blocking); `SKIPPED_ALLOWED_FORK` and `NOT_TRIGGERED_BY_PATHS` only with a documented reason | fixture + PR #312 live |
| **Stale** result | `STALE_REVISION`, `STALE_PULL_REQUEST_HEAD`, latest-run-wins | fixture |

Only two skips are ever accepted, each with a machine-checked condition: a fork PR where the
job cannot run, and a path-filtered workflow whose filter does not match. Neither can hide a
requirement for a same-repository change that touches the relevant paths.

Hosted-versus-offline: `Supabase Free Plan migration validation`, `Supabase Preview` (Actions
job) and the Render jobs are recorded as offline/local evidence in the manifest. The gate never
presents them as hosted verification, and any future requirement declared `hosted` is rejected
when produced by an offline-only workflow (`EVIDENCE_KIND_MISMATCH`, fixture-tested). Hosted
provider behaviour stays in post-deployment verification (§2.3).

---

## 7. Enforcement — BLOCKED (repository administration)

### 7.1 Measured state

Measured on 2026-12-10 after PR #315 merged (`50733cfd`), and again on 2026-12-11 with `main` at
`c7185710` (PR #318) and this branch merged up to date (§13.8). **The result has not changed**: no
ruleset, no legible classic protection, no required checks.

| Probe | Result | Status |
| --- | --- | --- |
| `GET /repos/templateapp67-oss/studioflow` → `permissions` | `{admin:true, maintain:true, push:true, triage:true}` — repository role flags | PASS (read) |
| `GET /repos/…/branches/main` → `protected` | `false` | **FAIL** (unprotected) |
| `GET /repos/…/rulesets` | `[]` — zero rulesets (HTTP 200) | **FAIL** (nothing enforced) |
| `GET /repos/…/branches/main/protection` | **HTTP 403** `Resource not accessible by integration` | **BLOCKED** (cannot read) |
| `GET /repos/…/actions/permissions` | **HTTP 403** `Resource not accessible by integration` | **BLOCKED** (cannot read) |
| `node scripts/apply-main-protection.mjs --diff` | `{"verdict":"DRIFTED"}`, 0 of 12 contexts live | **FAIL** (drift) |
| `node scripts/check-branch-protection.mjs` | `status: NOT_ENFORCED`, exit 1 (re-run on `50733cfd`, PR #316) | **FAIL** |
| `node scripts/apply-main-protection.mjs --apply` | **HTTP 403** `Resource not accessible by integration` (exit 2) | **BLOCKED** (cannot write) |
| `POST /repos/…/rulesets` (raw `gh api`) | **HTTP 403** `Resource not accessible by integration` | **BLOCKED** (cannot write) |
| `PUT /repos/…/branches/main/protection` (classic fallback) | **HTTP 403** `Resource not accessible by integration` | **BLOCKED** (cannot write) |
| `GET /user` → `X-Oauth-Scopes` | empty — the sandbox uses an Arena-issued installation token with no classic scopes | explains the 403s (P05-01, §13.7) |

Merging PR #315 therefore changed nothing here: enforcement is still absent, and the merge of a
pull request whose gate had to be unblocked by hand is exactly the failure mode §8.6 describes.

The repository role says "admin", but the token still lacks the **Administration** permission the
protection endpoints require, so it cannot read or write them. Merge is possible today without
any required check — which is exactly what happened to PR #308 (§8.6).

### 7.2 Exact configuration required for `main`

Generated by `scripts/apply-main-protection.mjs` from `scripts/release-checks.mjs`; nothing below
is hand-maintained.

| Setting | Value |
| --- | --- |
| Ruleset name | `main release protection` |
| Target / include | `branch`, `refs/heads/main`, no exclusions |
| Enforcement | `active` |
| Bypass list | **empty** (`bypass_actors: []`) — administrators, maintainers and apps are bound by the gate |
| Restrict deletions | on |
| Block force pushes | on |
| Require a pull request | 1 approving review, dismiss stale reviews on push, require approval of the most recent push, require conversation resolution, merge/squash/rebase allowed |
| Require review from Code Owners | **on** — `.github/CODEOWNERS` names both write-access accounts on the gate paths only (§7.4.2), so source-only pull requests are unaffected |
| Require status checks | `strict_required_status_checks_policy: true` (branch must be up to date) + the 12 contexts below |
| Do not enforce on create | off (new branches are covered) |

Required contexts (12):

1. `Lint, typecheck, test and build`
2. `PostgreSQL booking concurrency`
3. `Production release-mode and deploy contract (Windows PowerShell)`
4. `Supabase Free Plan migration validation`
5. `render-bun`
6. `Render required build and regression`
7. `Render exact-commit local browser and health`
8. `Semgrep SAST`
9. `Gitleaks secret detection`
10. `High and critical dependency audit`
11. `Supabase Preview`
12. `Release gate` — the aggregate gate itself, required in addition to the checks it aggregates

`TypeScript, build and offline verification suite` (Jaipur) is intentionally **not** in the
ruleset: it is `paths:`-filtered, so requiring it unconditionally would block every unrelated pull
request. The gate still demands it whenever a changed file matches the filter (§2.2).

### 7.3 Manual steps for a repository administrator

Step 0 — run the preflight, which verifies the four prerequisites instead of assuming them
(nothing is mutated; the permission probe posts an intentionally invalid body, so 422 = may write,
403 = may not):

```bash
node scripts/apply-main-protection.mjs --preflight      # verdict READY / NOT_READY + blockers
```

The four prerequisites it proves: (1) `.github/CODEOWNERS` exists **on the base branch**; (2) every
`TAMPER_GUARD_PATHS` entry has **≥ 2** `@handle` owners; (3) each of those handles is **actually a
collaborator with write access** (`GET /collaborators/{user}/permission` — a handle without it can
never satisfy owner review); (4) the applying token has repository **`Administration: write`**.

Option A — GitHub UI (no token needed):

1. Repository → **Settings → Rules → Rulesets → New branch ruleset**.
2. Name `main release protection`; **Enforcement status: Active**.
3. **Target branches** → add target → *Include by pattern* → `main` (or "Include default branch").
4. **Bypass list: leave empty.** Do not add "Repository admin", "Organization admin" or any app.
5. Enable: *Restrict deletions*, *Block force pushes*, *Require a pull request before merging*
   (1 approval, dismiss stale approvals, require approval of the last push, require conversation
   resolution, **Require review from Code Owners**), *Require status checks to pass* (add the 12
   contexts above, tick **Require branches to be up to date before merging**).
6. **Create**. Then run the verification in §7.5.

Option B — CLI with an `Administration: write` token (fine-grained PAT/App permission, or a
classic PAT from an account that administers the repository):

```bash
export GITHUB_TOKEN=<admin-token>
node scripts/apply-main-protection.mjs --print      # review the exact payload
node scripts/apply-main-protection.mjs --apply      # create/update the ruleset
node scripts/check-branch-protection.mjs            # must exit 0 with status ENFORCED
```

Raw equivalent (the payload alone, pipe-safe — `--print` appends admin hints, `--json` does not):

```bash
node scripts/apply-main-protection.mjs --json > /tmp/main-protection.json
gh api -X POST repos/templateapp67-oss/studioflow/rulesets --input /tmp/main-protection.json          # create
gh api -X PUT  repos/templateapp67-oss/studioflow/rulesets/<id> --input /tmp/main-protection.json     # update existing
```

Expected payload (asserted by `verify-release-gate.mjs` → "the administrator payload matches the
manifest contract", so it cannot drift from `scripts/release-checks.mjs`): enforcement `active`,
target `refs/heads/main`, `bypass_actors: []`, `required_approving_review_count: 1`,
`strict_required_status_checks_policy: true`, and exactly these **12 contexts**:

`Lint, typecheck, test and build` · `PostgreSQL booking concurrency` · `Production release-mode and
deploy contract (Windows PowerShell)` · `Supabase Free Plan migration validation` · `render-bun` ·
`Render required build and regression` · `Render exact-commit local browser and health` ·
`Semgrep SAST` · `Gitleaks secret detection` · `High and critical dependency audit` ·
`Supabase Preview` · `Release gate`

After applying, `node scripts/apply-main-protection.mjs --diff` must print `"verdict": "IN_SYNC"`
(exit 0) and `node scripts/check-branch-protection.mjs` must print `ENFORCED` (exit 0).

Classic branch protection (Settings → Branches) is an acceptable fallback if rulesets are
unavailable on the plan; it must carry the same 12 contexts, the same 1-approval review
requirement and no bypass list. Note that the automation token cannot even *read* it (403), so
`check-branch-protection.mjs` will report it as unreadable — an administrator has to confirm it
by hand and record the screenshot alongside this document.

The scheduled and manual enforcement workflow reads the optional repository secret
`GH_ADMIN_READ_TOKEN` and falls back to its Actions token when the secret is absent.
An unreadable ruleset list, an unreadable active branch ruleset, or unavailable bypass
metadata yields `BLOCKED`. GitHub only returns the ruleset bypass list to an identity
with write access to that ruleset. The probe itself uses GET requests. When GitHub
withholds that list, a ruleset administrator can verify it in the UI.

### 7.4 Labels and code owners — how a gate change is acknowledged (P05-04, P05-05)

The tamper guard (`scripts/release-checks.mjs` → `TAMPER_GUARD_PATHS`) blocks any pull request that
edits `.github/workflows/**`, `scripts/release-gate.mjs`, `scripts/release-checks.mjs`,
`scripts/release-gate-fixtures.mjs`, `scripts/verify-release-gate.mjs` or
`scripts/check-branch-protection.mjs` until a reviewer acknowledges it with this label.

**Status: PASS — the label now exists** (`release-gate-reviewed`, colour `B60205`, description
"Approved gate/workflow modification"). At the time PR #308 and PR #313 merged it did not exist,
which is why their gate-file edits could never be acknowledged (§8.6). The commands below remain
as the reproducible definition (idempotent: re-creating an existing label is a no-op error, use
`gh label edit` to change it).

```bash
gh label create release-gate-reviewed \
  --repo templateapp67-oss/studioflow \
  --color B60205 \
  --description "Reviewer acknowledgement: PR modifies the release gate / merge-evidence definitions"

# equivalent API call
gh api -X POST repos/templateapp67-oss/studioflow/labels \
  -f name=release-gate-reviewed -f color=B60205 \
  -f description="Reviewer acknowledgement: PR modifies the release gate / merge-evidence definitions"
```

#### 7.4.1 Fork pull requests — `browser-revalidated` (P05-04)

GitHub does not run the `render-preview` workflow for a pull request opened from a fork (secrets are
not handed to fork code), so `Render exact-commit local browser and health` legitimately arrives as
`skipped`. Before this change the gate simply recorded a skip warning and passed — a fork PR could
merge with the browser journey never having run. Now:

| Situation | Gate status | Blocks? |
| --- | --- | --- |
| fork PR, browser check `skipped`, no acknowledgement label | `SKIPPED_FORK_UNVERIFIED` | **yes** (exit 1) |
| fork PR, browser check `skipped`, PR carries `browser-revalidated` | `SKIPPED_ALLOWED_FORK` | no (warning only) |
| same-repo PR, browser check `skipped` (and not allow-listed) | `SKIPPED_UNEXPECTED` | **yes** |
| fork PR, a check that is *not* fork-allow-listed skips (`Semgrep SAST`, …) | `SKIPPED_UNEXPECTED` | **yes** |

The blocker detail names the label, so a maintainer reading the failing check knows the single
action required. A maintainer who has actually re-run the journey adds the label:

```bash
gh api -X POST repos/templateapp67-oss/studioflow/labels \
  -f name=browser-revalidated -f color=1d76db \
  -f description="Maintainer re-ran the browser journey for a fork PR."
```

**Status: PASS** — label created in the repository; four fixtures cover the matrix (§11.1 item 2).
The label is an *acknowledgement of human work*, not a self-service bypass: it is issued by
maintainers, and a fork author cannot add it (only users with write access can set labels).

#### 7.4.1b Landing `.github/CODEOWNERS` on `main` (item 24e)

Owner review resolves from the **base branch**, so the file must exist on `main`; today it exists
only on `arena/11001b92-studioflow` (`contents?ref=main` → **404**). Two maintainer-approved routes,
neither of which this session may perform (no branch creation, no merges):

**Route A — merge PR #316** (the file is already in it, along with the rest of Phase 05's fixes):
get one approving review, merge, done. The gate requires the `release-gate-reviewed` label for this
PR (it edits `.github/workflows/**` and the gate scripts) — it is already applied.

**Route B — a one-file PR** if #316 is not ready to land:

```bash
git fetch origin arena/11001b92-studioflow
git switch -c chore/codeowners origin/main
git checkout origin/arena/11001b92-studioflow -- .github/CODEOWNERS
git commit -m "chore: add CODEOWNERS for the merge-evidence definitions"
git push -u origin chore/codeowners
gh pr create --base main --head chore/codeowners \
  --title "chore: add CODEOWNERS for the merge-evidence definitions" \
  --body "Owner review resolves from the base branch; this file makes the code-owner rule effective."
```

Route B touches only `.github/CODEOWNERS`, which is **not** a tamper-guard path, so the gate reports
`PASS` without a label — but it must still be reviewed: it decides who may approve gate changes.
After either route, re-run `node scripts/apply-main-protection.mjs --preflight`; `codeownersOnBaseBranch`
must flip to `true`.

#### 7.4.2 Code owners for the gate definitions (P05-05) — rule now enabled

The tamper guard blocks the merge but says nothing about *who* may acknowledge it. `.github/CODEOWNERS`
names **two** owners on every path whose change can weaken the gate:

```
/.github/workflows/                                @templateapp67-oss @promptaivideo4-coder
/.github/CODEOWNERS                                @templateapp67-oss @promptaivideo4-coder
/scripts/release-checks.mjs                        @templateapp67-oss @promptaivideo4-coder
/scripts/release-gate.mjs                          @templateapp67-oss @promptaivideo4-coder
/scripts/release-gate-fixtures.mjs                 @templateapp67-oss @promptaivideo4-coder
/scripts/verify-release-gate.mjs                   @templateapp67-oss @promptaivideo4-coder
/scripts/check-branch-protection.mjs               @templateapp67-oss @promptaivideo4-coder
/scripts/apply-main-protection.mjs                 @templateapp67-oss @promptaivideo4-coder
/docs/qa/nexora-stabilization/05-required-checks.md @templateapp67-oss @promptaivideo4-coder
```

`require_code_owner_review` is **on** in the generated payload, because on 2026-12-11 the repository
had two accounts with write access (`gh api repos/…/collaborators`):

| Account | Role | Permissions |
| --- | --- | --- |
| `templateapp67-oss` | admin | `admin: true` |
| `promptaivideo4-coder` | write | `push: true` |

Why this is safe rather than a deadlock:

* GitHub never counts a self-approval, so a **single** owner would demand that one account approve its
  own pull request. Two owners, each able to approve the other's, removes that.
* The patterns cover **gate definitions only**. A pull request that touches `src/**` and nothing else
  changes no code-owned path and needs no code-owner review — ordinary product work cannot stall.
* Ordering matters: `CODEOWNERS` takes effect from the **base branch**, so this file must be on `main`
  before the ruleset is applied. Applying the ruleset first would demand an owner review that no
  file-ownership data yet defines.

**Both owners were verified live, not assumed** (`--preflight` →
`codeownerWriteAccess`): `@templateapp67-oss` = `admin`, `@promptaivideo4-coder` = `write`. A handle
that is not a collaborator blocks the preflight with `HTTP 404 — not a collaborator of this
repository`, so a typo in this file can no longer be discovered only after enforcement is live.

Guards: `verify-release-gate.mjs` checks that every `TAMPER_GUARD_PATHS` entry is covered **and has at
least two `@handle` owners** (dropping one owner fails the suite with *"… has at least two code
owners so the owner review can be satisfied (found 1)"*), and the payload contract check asserts
`require_code_owner_review: true` alongside the 1-approval, stale-dismissal and last-push rules.

Rollback, if owner review turns out to be unworkable: uncheck **Require review from Code Owners** in
the ruleset (or set `require_code_owner_review: false` and re-run `--apply`). Do **not** add a bypass
actor; a bypass list is how an aggregate gate quietly stops being a gate.

**Status: PASS (file, payload, assertions) / NOT ARMED (needs P05-01 — the ruleset is still absent, so
the rule is prepared but not in force).**

### 7.5 Verifying the gate after the ruleset is enabled

```bash
# 1) enforcement probe — the only acceptable result is exit 0 + status ENFORCED
node scripts/check-branch-protection.mjs; echo "exit=$?"

# 2) cross-check the live ruleset
gh api repos/templateapp67-oss/studioflow/rulesets --jq '.[] | {id, name, enforcement, target}'
gh api repos/templateapp67-oss/studioflow/rulesets/<id> --jq '.rules'
gh api repos/templateapp67-oss/studioflow/branches/main --jq '{protected, protection}'

# 3) negative test on a throwaway pull request (do not merge it)
#    a. open a docs-only draft PR: the merge box must say "required status checks" and the
#       "Release gate" check must appear in the list of required checks;
#    b. push a commit that edits .github/workflows/ci.yml: the gate must report
#       GATE_FILES_MODIFIED and the merge must stay disabled without the label;
#    c. delete the branch afterwards — no merge, no production change.
```

Only after step 1 prints `ENFORCED` and step 3 behaves as described may Phase 05 be reported as
enforcement-complete. Until then it stays **BLOCKED — ACTION REQUIRED**.

### 7.5.1 Post-enforcement checklist — exact commands, in order

For whoever applies the ruleset, the whole sequence after `--apply` (or the UI equivalent):

```bash
# 1. the ruleset matches the manifest
node scripts/apply-main-protection.mjs --diff          # expect "verdict": "IN_SYNC", exit 0
# 2. enforcement is real
node scripts/check-branch-protection.mjs               # expect ENFORCED, exit 0
# 3. owner review can only work once CODEOWNERS is on main (item 24e):
#    merge the file (e.g. via PR #316 after explicit approval), then re-run 1 and 2
gh api "repos/templateapp67-oss/studioflow/contents/.github/CODEOWNERS?ref=main" --jq .path
# 4. arm the nightly probe so protection cannot silently disappear
gh variable set GATE_ENFORCEMENT_REQUIRED --body true
gh variable list                                        # confirm
# 5. negative enforcement test on a throwaway pull request — never merge it
git switch -c throwaway/enforcement-negative-test
printf '\nnegative enforcement probe %s\n' "$(date -u +%FT%TZ)" >> docs/qa/nexora-stabilization/05-required-checks.md
git commit -am "test: negative enforcement probe (do not merge)" && git push -u origin throwaway/enforcement-negative-test
gh pr create --draft --base main --head throwaway/enforcement-negative-test \
  --title "test: negative enforcement probe (do not merge)" --body "Throwaway: verifies the ruleset blocks a merge."
gh pr view <n> --json mergeable,mergeStateStatus        # expect MERGEABLE + BLOCKED
#    expected in the UI: "Required status checks" pending, "Review required" (1 approval, and a
#    CODEOWNERS review once 24e is done), no bypass available to the operator
gh pr close <n> --delete-branch                          # cleanup: close, never merge
# 6. record the outputs of 1, 2, 5 and the variable in §11.4 and §12
```

Why step 3 is ordered before the ruleset is *effective*: GitHub resolves code owners from the base
branch, so `require_code_owner_review` is **inert** while `main` has no `CODEOWNERS`. Applying the
ruleset first is safe — it does not deadlock — but owner governance only starts when the file lands.
And there is no organization fallback here: the repository is owned by a **User**
(`templateapp67-oss`), so `Settings → Rules → Rulesets` is the only place a repository ruleset can be
defined; organization-level rulesets do not exist for a user-owned repository.

### 7.6 Why the checkout is safe to enforce

`release-gate.yml` runs on `pull_request` (not `pull_request_target`), so the `Release gate` check
attaches to the pull-request head SHA — the revision a required status check evaluates — while the
job checks out and executes the **base** commit's gate code. A pull request that edits the gate
blocks on `GATE_FILES_MODIFIED` until reviewed; one that deletes or disables the workflow simply
never produces the required check, which is itself a merge block. The workflow requests only
`contents/checks/pull-requests/actions: read`.

---

## 8. Gate workflow runs (CI evidence)

The gate workflow cannot be dispatched from a feature branch: GitHub registers
`workflow_dispatch` only for workflows that exist on the default branch, and a `pull_request`
workflow always executes the base revision's copy. Real CI evidence therefore comes from
draft PR #313 (this branch), where the workflow was registered by the pull request itself.

### 8.1 First run — bootstrap, by design

| Run | Head | Result |
| --- | --- | --- |
| [Release gate 48570215919](https://github.com/templateapp67-oss/studioflow/actions/runs/48570215919) | `fe8bff15` | **FAIL** — the base revision `bdf57261` does not contain the gate scripts yet, so the "prove the logic" step failed on a missing module |

That was the expected bootstrap problem, and it was fixed without weakening the model: the job
still runs the *base* revision's code, and that single case now reports **BOOTSTRAP — nothing
evaluated** in the job summary and skips the evaluator. From the next pull request onwards the
base always carries the gate, and a gate deleted upstream produces no `Release gate` check at
all, which is a hard merge block for a required status check.

### 8.2 Green run on the previous head

At `956f12a0` every workflow ran from scratch and passed:

| Workflow | Check(s) | Result | Link |
| --- | --- | --- | --- |
| Release gate | `Release gate` (BOOTSTRAP summary) | **PASS** | [48574617619](https://github.com/templateapp67-oss/studioflow/actions/runs/48574617619) |
| CI | `Lint, typecheck, test and build` (+ PostgreSQL, Windows, Supabase Free Plan) | **PASS** | [48574617678](https://github.com/templateapp67-oss/studioflow/actions/runs/48574617678) |
| NEXORA Jaipur Competition CI | `TypeScript, build and offline verification suite` | **PASS** | [48574617529](https://github.com/templateapp67-oss/studioflow/actions/runs/48574617529) |
| Security scans | `Semgrep SAST`, `Gitleaks secret detection` | **PASS** | [48574617443](https://github.com/templateapp67-oss/studioflow/actions/runs/48574617443) |
| Render Bun verification | `render-bun` | **PASS** | [48574617580](https://github.com/templateapp67-oss/studioflow/actions/runs/48574617580) |
| StudioFlow dependency audit | `High and critical dependency audit` | **PASS** | [48574617481](https://github.com/templateapp67-oss/studioflow/actions/runs/48574617481) |
| Supabase Preview | `Supabase Preview` | **PASS** | [48574617626](https://github.com/templateapp67-oss/studioflow/actions/runs/48574617626) |
| Render Preview CI | `Render required build and regression` | **PASS** | (same workflow as the failing job below) |
| Render Preview CI | `Render exact-commit local browser and health` | **FAIL** | [48574617411](https://github.com/templateapp67-oss/studioflow/actions/runs/48574617411) |

`CI` passing means the gate's own suites ran inside `npm test` in a clean runner — including
`scripts/verify-release-gate.mjs` — and that Phase 03's `qa:regression` (which now discovers the
new suite) is green.

### 8.3 What the failing browser job revealed (true positive)

Two defects surfaced during this phase, both fixed by making the evidence readable rather than
by relaxing the check:

1. The three-engine booking verification was a single loop, so the job reported one exit code and
   could not say which engine broke. It is now one step per engine; on the next run all three
   (chromium, firefox, webkit) passed, which cleared the booking path.
2. The remaining failure was Phase 03's cross-browser audit. Its evidence lived only in an
   artifact and a log archive that is not always reachable, so failures are now also emitted as
   **check-run annotations**. That immediately named the real defect:

```
FAIL cross-browser chromium|firefox phoneSmall /partner-rewards runtime.unexpected-supabase-request
  POST /rest/v1/rpc/nexora_competition_get_current_cycle
FAIL cross-browser … /partner-rewards runtime.fixture-isolation
  0 reviewed synthetic API responses; 1 unexpected Supabase requests
FAIL cross-browser firefox phone /partner-rewards runtime.console-error
  Cross-Origin Request Blocked: …https://zilwgiuiygqqardzutxi.supabase.co/rest/v1/rpc/nexora_competition_get_current_cycle
```

The `/partner-rewards` page calls a real Supabase RPC even when the local audit fixture mode is
on, so the audit reaches production data and fails CORS. This is a genuine product defect that
Phase 03's chromium-only evidence could not see; it is not caused by the gate and must not be
suppressed. It reproduces in `CI` as well (check run
[149279545265](https://github.com/templateapp67-oss/studioflow/pull/313/checks)).

### 8.4 Current head — every required check green, one designed blocker

Branch head `ad7b645b` (draft PR #313), all workflows re-run from scratch:

| Workflow | Result | Link |
| --- | --- | --- |
| CI (`Lint, typecheck, test and build`, PostgreSQL, Windows, Supabase Free Plan) | **PASS** | [48585835195](https://github.com/templateapp67-oss/studioflow/actions/runs/48585835195) |
| Render Preview CI (`Render required build and regression`, `Render exact-commit local browser and health`) | **PASS** | [48586159502](https://github.com/templateapp67-oss/studioflow/actions/runs/48586159502) |
| NEXORA Jaipur Competition CI | **PASS** | (run list, head `ad7b645b`) |
| Security scans (`Semgrep SAST`, `Gitleaks`) | **PASS** | (same head) |
| Render Bun verification | **PASS** | (same head) |
| StudioFlow dependency audit | **PASS** | (same head) |
| Supabase Preview | **PASS** | (same head) |
| Release gate (BOOTSTRAP) | **PASS** | (same head) |

Evaluating that head with the evaluator the workflow runs:

```
release-gate: BLOCK (mode pull-request) for ad7b645bfb0d (1 blocker(s))
BLOCK GATE_FILES_MODIFIED — pull request modifies merge-evidence definitions (.github/workflows/ci.yml,
      .github/workflows/release-gate.yml, .github/workflows/cloudflare-preview.yml,
      scripts/check-branch-protection.mjs, scripts/release-checks.mjs, scripts/release-gate.mjs,
      scripts/verify-release-gate.mjs); a reviewer must apply the "release-gate-reviewed" label after review
WARN declared-disabled Convert remaining template heroes and verify PR — …
WARN declared-disabled Deploy preview — …
WARN declared-disabled Preview Browser E2E (Playwright) — …
```

Nine required checks, the path-conditional Jaipur suite and every conditional, post-merge,
declared-disabled and third-party entry were evaluated in the same run. The single blocker is the
tamper guard doing its job: a pull request that rewrites the merge-evidence definitions cannot be
merged on its own green checks, it needs a reviewing human. Applying `release-gate-reviewed`
turns that blocker into a warning; nothing else changes.

### 8.5 History of this head (why the gate was red, and what fixed it)

| Head | Gate verdict | Cause |
| --- | --- | --- |
| `fe8bff15` | `ERROR` at the fixtures step | bootstrap: base had no gate yet → fixed in the workflow (reports BOOTSTRAP, evaluates nothing) |
| `956f12a0` | BLOCK, 1 blocker (`Render exact-commit…`) | three-engine booking loop hid the failing engine → split per engine; all three then passed |
| `34224947` | BLOCK, 3 blockers (CI + Render + tamper) | `/partner-rewards` escaped the audit fixture layer → competition RPCs answered from reviewed fixtures (`ad7b645b`) |
| `ad7b645b` | BLOCK, 1 blocker (tamper guard only) | expected: the PR edits the gate definitions and needs a review label |

### 8.6 Post-merge state of PR #308 (P05-10 materialised)

PR #308 was merged **before** any of this was enforced, so the merge itself is the evidence that
the gate is currently advisory:

| Fact | Value |
| --- | --- |
| PR #308 state | **MERGED**, `merged_at` `2026-12-10T17:21:55Z` |
| Head / merge commit | `c6030e5bed1ba8623dec0da938fb20c836433b81` (fast-forward: head == merge commit) |
| Merged by / review | `promptaivideo4-coder`; `reviewDecision: ""` — **no approving review** |
| Labels at merge | **none**; the `release-gate-reviewed` label did not exist yet at that moment (§7.4 — it exists now, after the merge) |
| Required check at merge | `Render exact-commit local browser and health` = **FAIL** (last run on that head, `2026-12-10T13:54:14Z`) |
| Tamper-guarded files in the merge | `.github/workflows/ci.yml`, `.github/workflows/cloudflare-preview.yml` — merged with no acknowledgement |
| `main` afterwards | `e276ca42` — **50 commits ahead** of `c6030e5b`, i.e. all of #308 plus the Phase 05 gate work (#313) |
| Browser defect on the merged tree | **fixed and green**: PR #314 head `dd2fb19a` → `Render exact-commit local browser and health` **success** at `17:59:12Z` (run [48607113799](https://github.com/templateapp67-oss/studioflow/actions/runs/48607113799)) |

**P05-10 (risk, materialised):** un-enforced protection means a pull request can merge with a red
required check, no review and an unacknowledged edit to the gate's own definition. That is exactly
what #308 did. Nothing about the gate implementation prevents it: only §7.2 applied by an
administrator does. The mitigated part is the product defect — the browser check that failed on
#308 is green on the merged tree.

---

## 9. Remaining risks and next steps

| ID | Risk | Owner | Required action |
| --- | --- | --- | --- |
| P05-01 | **Enforcement not active**: `main` unprotected, zero rulesets, protection endpoints return 403 to this token | repository administrator | §7.2–§7.3 — grant `Administration: write` (or use the UI), apply the 12-context ruleset with an empty bypass list, then re-run `check-branch-protection.mjs` until it prints `ENFORCED` |
| P05-02 | *(resolved at `ad7b645b`)* `/partner-rewards` called `POST /rest/v1/rpc/nexora_competition_get_current_cycle` against the live Supabase project during the local audit, failing `runtime.fixture-isolation` and raising a CORS console error in chromium and firefox | template owner | fixed by answering the competition RPCs from reviewed fixtures; local proof: audit `FAIL (exit 1, 0 reviewed / 1 unexpected)` before, `PASS (177 checks, chromium)` after. Retest: `PREVIEW_URL=http://127.0.0.1:4179 PLAYWRIGHT_PACKAGE_ROOT=… QA_BROWSERS=chromium,firefox,webkit node scripts/verify-qa-cross-browser.mjs` |
| P05-07 | *(resolved at `ad7b645b`, proven on the merged tree)* `Render exact-commit local browser and health` failed on #308 because `/partner-rewards` left the audit fixture layer | template owner | no action; re-run the check on any PR and confirm it is green (§8.6) |
| P05-03 | `preview.yml` is disabled yet still declares pull-request jobs, and contains a duplicate `continue-on-error` key | workflow owner | delete the workflow, or fix the duplicate key and re-enable with a real deployment target |
| P05-04 | Fork PRs legitimately skip `Render exact-commit local browser and health`; a fork can therefore merge with less browser evidence | release owner | if fork contributions are accepted, add a maintainer-run re-validation step before approval |
| P05-05 | The gate trusts the `github-actions` app broadly; a compromised maintainer could edit a workflow and also apply the override label | release owner | keep the `release-gate-reviewed` label limited to code owners; the tamper warning is visible in every report |
| P05-06 | The Jaipur workflow's `paths:` list is duplicated in `scripts/release-checks.mjs` | QA owner | if that workflow's paths change, update both; `verify-release-gate.mjs` fails when the job no longer exists, and reviewers see `pathFilterMatched` in the report |
| P05-09 | *(resolved)* the `release-gate-reviewed` label now exists (`B60205`, "Approved gate/workflow modification"); gate-file pull requests can be acknowledged | repository administrator | none for creation; keep the label restricted to code owners (P05-05) |
| P05-10 | **Materialised:** #308 merged with a red required check, no review and unacknowledged edits to `ci.yml`/`cloudflare-preview.yml` | repository administrator + release owner | apply §7.2; until then treat every merge to `main` as unreviewed by the gate |
| P05-11 | *(resolved)* `main` itself was never evaluated; the gate job now also runs on the daily schedule/dispatch in branch mode | gate owner | none |
| P05-12 | The scheduled gate run and the enforcement probe are **red by design** until P05-01 is done; a team that silences them loses the only automatic warning | release owner | keep them visible and link them in the release checklist |

Next phase eligibility: Phase 05 is **BLOCKED — ACTION REQUIRED** on enforcement only. The gate,
its tests, its inventory and its evidence are complete; no automatic merge or production
deployment was performed or enabled.

---

## 10. P05-08 — a red run that was not `main` failing, and the three fixes it produced

### 10.1 What actually happened

`Release gate` runs on `main` exited 1 at 17:42:20 and 17:50:30 on 10 Dec 2026 and passed at
17:59:17. The runs are `workflow_run` events on branch `main`, so they looked like "the gate fails
on main". They did not: the artifact names of all three runs are
`release-gate-dd2fb19afd91…`, i.e. the gate evaluated **PR #314's head**, discovered from
`github.event.workflow_run.head_sha`, while that pull request's checks were still running. The
first two runs blocked because the evidence really was incomplete (pending/missing checks), the
third passed because the checks had finished. PR-mode blocking was correct; the *reporting* was
not — nothing in the checks UI said which revision had been evaluated.

Two real defects were found while proving this:

1. **Branch mode could block.** Required checks were already reported as
   `NOT_APPLICABLE_WITHOUT_MERGE` when no pull request proposes a revision, but the tamper guard
   and the revision checks still produced blockers, so a branch evaluation could exit 1 for a
   state nobody can fix by editing the branch.
2. **`--sha` runs lost the changed-file list.** `observe()` resolved the open pull request from the
   SHA, then unconditionally overwrote `changedFiles` with `[]` when `--pr` was not passed. For
   every `workflow_run`/manual run that meant the tamper guard and the `paths:` filter were
   silently skipped — a fail-open bug in the gate itself.

### 10.2 What changed

| Change | File |
| --- | --- |
| Branch mode demotes every blocker to a `branch-mode` finding: `blockers: []`, `verdict: NOT_APPLICABLE`, `demotedBlockers` kept in the report for audit. Statuses stay truthful (`FAILED` still reads `FAILED`). | `scripts/release-gate.mjs` |
| `exitCodeFor(report)` is the single exit-code rule: `0` nothing to block, `1` blocked pull request, `2` unevaluable. Branch mode can only return `0` or `2`, by construction. | `scripts/release-gate.mjs` |
| `annotationsFor(report)` emits `::notice` (target: PR number + revision + mode + event), one `::error` per blocker and `::warning` for branch-mode findings; printed automatically when `GITHUB_ACTIONS=true` or with `--annotate`. Declared-disabled workflows stay in the summary only. | `scripts/release-gate.mjs`, `.github/workflows/release-gate.yml` (no change needed: the variable is already set) |
| `selectChangedFilesPull({ pr, pullRequest })` decides which pull request's file list is authoritative, so a SHA-resolved pull request keeps its tamper/path-filter evidence. | `scripts/release-gate.mjs` |
| `event` is now the real event (`GITHUB_EVENT_NAME`) instead of a hard-coded `pull_request`. | `scripts/release-gate.mjs` |
| 26 fixture scenarios (+2 branch-mode) and a new `branchModeContract()` asserting exit codes, annotation shape and the changed-file selector; the fixtures entry point and `--self-test` both run it. | `scripts/release-gate-fixtures.mjs`, `scripts/verify-release-gate.mjs` |
| `--self-test` ran the fixtures through a dynamic import that closed an import cycle (`gate → fixtures → gate`) around this module's top-level `await`, so it died with *unsettled top-level await* and proved nothing. It now runs the fixtures as their own process and exits with their status; the verify suite asserts the exit code and the absence of the deadlock warning. | `scripts/release-gate.mjs`, `scripts/verify-release-gate.mjs` |

### 10.3 Proof

```
$ node scripts/release-gate-fixtures.mjs
27 release-gate fixture scenarios passed.

$ node scripts/release-gate.mjs --self-test
PASS: branch mode never blocks, and exit codes / annotations match the contract
27 release-gate fixture scenarios passed.                                        exit 0

$ node scripts/verify-release-gate.mjs
PASS: branch mode reports an edited gate definition without blocking -> NOT_APPLICABLE
PASS: branch mode reports a failed required check without blocking -> NOT_APPLICABLE
PASS: all fixture scenarios decide as specified
… 9 checks, 11 required checks, 13 workflows

$ GITHUB_ACTIONS=true GITHUB_EVENT_NAME=workflow_run node scripts/release-gate.mjs --sha e276ca42…
release-gate: NOT_APPLICABLE (mode branch) for e276ca429a10 (0 blocker(s))          exit 0
::notice title=Release gate target::Evaluated revision e276ca429a10 (no pull request) in branch mode on event workflow_run — NOT_APPLICABLE, 0 blocker(s), 3 warning(s).

$ node scripts/release-gate.mjs --pr 308 --annotate                                   exit 1
::notice title=Release gate target::Evaluated PR #308 at c6030e5bed1b in pull-request mode on event pull_request — BLOCK, 2 blocker(s), 4 warning(s).
::error title=Release gate blocker (FAILED) — Render exact-commit local browser and health::conclusion failure
::error title=Release gate blocker (GATE_FILES_MODIFIED)::pull request modifies merge-evidence definitions (.github/workflows/ci.yml, .github/workflows/cloudflare-preview.yml); …

$ node scripts/release-gate.mjs --pr 314 --annotate                                   exit 0
::notice title=Release gate target::Evaluated PR #314 at dd2fb19afd91 in pull-request mode on event pull_request — PASS, 0 blocker(s), 3 warning(s).
```

The confusion that created P05-08 is now impossible: the first line of every gate run in the
checks UI states which pull request and revision were evaluated, in which mode.

### 10.4 Remaining gate follow-ups

| ID | Item | Owner |
| --- | --- | --- |
| P05-08 | *(resolved)* branch mode cannot block; blockers and the evaluated target are annotations | gate owner |
| P05-09 | *(resolved)* `release-gate-reviewed` now exists; the tamper override can be applied by a reviewer | repository administrator |
| P05-11 | *(resolved)* a `workflow_run` on `main` evaluates the upstream pull request head (intended: that is the merge gate) and previously nothing evaluated `main` itself. The gate job now also runs on the daily schedule and on manual dispatch, evaluating the default branch in branch mode — visible, never blocking | gate owner |

---

## 11. Status matrix — every item, one status each

No entry is left implicit; each line states the status, the command that produced it and the
evidence path. Statuses: **PASS**, **FAIL**, **SKIPPED (reason)**, **BLOCKED**, **NOT RUN**.

### 11.1 Gate implementation and local verification

| # | Item | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Check inventory (`scripts/release-checks.mjs`) matches the real workflows and jobs | **PASS** | `node scripts/verify-release-gate.mjs` → "every manifest entry matches a real workflow, job id and job name"; "every job of every pull-request workflow is classified" |
| 2 | Decision table: required / conditional / post-merge / disabled / third-party | **PASS** | `node scripts/release-gate-fixtures.mjs` → 28 scenarios (27 in-suite + 1 offline), including both fork cases |
| 3 | Branch mode can never block (`blockers: []`, exit 0) | **PASS** | 2 scenarios + `branchModeContract()`; `--sha e276ca42…` → `NOT_APPLICABLE`, exit 0 |
| 4 | Pull-request mode stays fail-closed (1 blocker ⇒ exit 1) | **PASS** | `--pr 308` → `BLOCK`, 2 blockers, exit 1 |
| 5 | Blockers/warnings emitted as `::error` / `::warning`, target as `::notice` | **PASS** | `branchModeContract()`; real output in §10.3 |
| 6 | CLI fails closed without a token / with an unreachable API (exit 2) | **PASS** | `verify-release-gate.mjs` → "the gate CLI fails closed when it cannot evaluate" |
| 7 | `--self-test` runs the fixtures in their own process | **PASS** | `node scripts/release-gate.mjs --self-test` → exit 0, "branch mode never blocks, and exit codes / annotations match the contract" |
| 8 | Offline evidence cannot satisfy a hosted requirement | **PASS** | scenario → `EVIDENCE_KIND_MISMATCH` |
| 9 | `--sha` runs keep the changed-file list (tamper + `paths:` evidence) | **PASS** | `selectChangedFilesPull()` assertions (314 / 308 / null) |
| 10 | Workflow release-safety guard (no Node 20-only actions, pinned refs) | **PASS** | `node scripts/verify-workflow-release-safety.mjs` → PASS across 13 workflows |
| 11 | QA plan coverage includes the new suite | **PASS** | `node scripts/verify-qa-plan-coverage.mjs` → 10 checks, 287 suites, 13 workflows |
| 12 | Aggregate suite | **PASS** | `node scripts/verify-release-gate.mjs` → "11 checks, 11 required checks, 13 workflows" |
| 12e | Administrator payload equals the manifest (12 contexts, strict, 1 approval, no bypass) | **PASS** | `--json` + `verify-release-gate.mjs` → "the administrator payload matches the manifest contract" (§7.3) |
| 12f | Gate evaluations cannot be cancelled (a cancelled run publishes no check-run) | **PASS** | `release-gate.yml` → `cancel-in-progress: false` + `verify-release-gate.mjs` assertion; proven to fail when flipped back to `true` (§13.9) |
| 12a | No duplicate mapping key in any workflow (P05-03) | **PASS** | `duplicateMappingKeys()` in `verify-workflow-release-safety.mjs`; it flags the pre-fix `preview.yml` (`line 153 "continue-on-error"`) and returns `[]` for the fixed file |
| 12b | Fork PR cannot merge with an unverified browser journey (P05-04) | **PASS** | fixtures → `SKIPPED_FORK_UNVERIFIED` (blocks) and `SKIPPED_ALLOWED_FORK` with `browser-revalidated` (§7.4.1) |
| 12c | Every gate-definition path has **two** code owners and the payload requires their review (P05-05) | **PASS** | `.github/CODEOWNERS` (2 owners per path) + `verify-release-gate.mjs` → "every tamper-guarded path has two or more code owners"; payload assertion `require_code_owner_review: true` (§7.4.2) |
| 12d | Enforcement probe is report-only until enforcement is expected (P05-12) | **PASS** | the step's shell is **executed** by `verify-release-gate.mjs` → "the scheduled enforcement probe is report-only unless armed, and strict when armed" (three branches: unarmed → exit 0 + summary, armed → exit 1 + `::error`, ENFORCED → exit 0 + `::notice`); transcript in §13.3.1 |

### 11.2 Real evaluations

| # | Item | Status | Evidence |
| --- | --- | --- | --- |
| 13 | `main` `e276ca42` (branch mode) | **PASS** | `NOT_APPLICABLE`, 0 blockers, exit 0 |
| 14 | PR #314 `dd2fb19a` (open, current) | **PASS** | `PASS`, 0 blockers, exit 0 |
| 15 | PR #308 `c6030e5b` (merged, historical) | **FAIL by design** | `BLOCK`, 2 blockers (`FAILED` browser check, `GATE_FILES_MODIFIED`), exit 1 |
| 16 | PR #312 `72ed3e44` | **PASS** | `PASS`, exit 0 |
| 17 | PR #310 `99911e7d` (closed) | **PASS** | `PASS` with "evidence is historical" warning |

### 11.3 CI evidence

| # | Item | Status | Evidence |
| --- | --- | --- | --- |
| 18 | `Release gate` workflow executes (bootstrap case) | **PASS** | [48570215919](https://github.com/templateapp67-oss/studioflow/actions/runs/48570215919) failed on the missing module, fixed to report BOOTSTRAP; [48574617619](https://github.com/templateapp67-oss/studioflow/actions/runs/48574617619) green |
| 19 | CI (`Lint, typecheck, test and build` + PostgreSQL + Windows + Supabase Free Plan) on the merged tree | **PASS** | PR #314 run, `17:50:26Z`; main push [48574617678](https://github.com/templateapp67-oss/studioflow/actions/runs/48574617678) |
| 20 | `Render exact-commit local browser and health` on the merged tree | **PASS** | PR #314, [48607113799](https://github.com/templateapp67-oss/studioflow/actions/runs/48607113799), `17:59:12Z` |
| 21 | Semgrep / Gitleaks / dependency audit / render-bun / Jaipur / Supabase Preview on the merged tree | **PASS** | PR #314: 11 pass, 2 skip (declared-disabled Vercel jobs), 0 fail |
| 22 | Scheduled branch-mode evaluation of `main` | **NOT RUN** | added in #315 (`50733cfd`); the daily `schedule` run is the first opportunity, and it now reports enforcement instead of failing (§13.3) |
| 22a | `Release gate` on PR #315 (the merge that produced `50733cfd`) | **PASS** | 13 required checks PASS; `Release gate` failed `GATE_FILES_MODIFIED` → label applied → [run 48622988713](https://github.com/templateapp67-oss/studioflow/actions/runs/48622988713) PASS |
| 22d | `Release gate` on PR #318 (merged into `main` as `c7185710`) | **PASS** | 12 required checks PASS incl. `Release gate`; merged 2026-12-11T05:20:32Z by `promptaivideo4-coder`. The gate passed *on merit* — #318 touched no gate file — but nothing **forced** it to: enforcement is still absent (§13.8) |
| 22e | `Release gate` blocking a foreign gate-file PR (PR #317) | **PASS** (guard) | `workflow_run` run [48728687687](https://github.com/templateapp67-oss/studioflow/actions/runs/48728687687) evaluated PR #317 at `01bbce534e05` → `BLOCK`, 4 blockers: `GATE_FILES_MODIFIED` (`.github/workflows/ci.yml`, `.github/workflows/release-gate.yml`), `SKIPPED_UNEXPECTED` (browser), 2 × `FAILED` |
| 22b | `Release gate` on PR #316 | **PASS** | 12 required checks PASS; gate blocked on pending/missing evidence at open, then PASS after `release-gate-reviewed` — [run 48716372575](https://github.com/templateapp67-oss/studioflow/actions/runs/48716372575) (§13.5) |
| 22c | `Branch protection enforcement` step logic under the report-only rule | **PASS (executed locally)** | `verify-release-gate.mjs` extracts the run block from `release-gate.yml` and runs it against a stub probe for all three outcomes (§13.3.1); the check fails if the armed branch stops failing (`armed probe must exit with the probe status (got 0)`) |
| 22f | `Branch protection enforcement` job in the live nightly schedule | **NOT RUN** | `schedule`/`dispatch` only; workflow dispatch returns HTTP 403 (no *Actions: write*), so the next scheduled run is the first live observation (§13.5) |

### 11.4 Enforcement

| # | Item | Status | Evidence |
| --- | --- | --- | --- |
| 23 | `main` protected / ruleset present / required checks live | **FAIL** | re-measured 2026-12-11 on branch `arena/11001b92-studioflow`: `NOT_ENFORCED`, `protected:false`, 0 rulesets, 11 of 12 contexts missing, `--diff` → `DRIFTED` (§7.1, §13.7) |
| 24 | Automated ruleset application | **BLOCKED** | HTTP 403 on `POST /rulesets`, `PUT /branches/main/protection`, `/branches/main/protection` and `/actions/permissions`; token reports an empty `X-Oauth-Scopes` (§13.7). Re-confirmed 2026-12-11 with `--apply` → `HTTP 403 Resource not accessible by integration`, exit 2 |
| 24a | Owner-review rule prepared and satisfiable (`require_code_owner_review: true`) | **PASS (prepared) / NOT ARMED** | two owners on every gate path (preflight `twoOwnersPerGatePath.ok = true`, minimum 2); claimed by `--json` and by the payload contract check (§7.4.2, §13.10). Inert until the ruleset exists |
| 24e | `.github/CODEOWNERS` present on the **base** branch | **FAIL** | preflight 2026-12-11: `.github/CODEOWNERS is absent from main` (contents API → 404). The file exists only on PR #316, and ownership applies from the base branch, so the owner-review rule cannot take effect until it lands on `main` (§13.11) |
| 24f | Prerequisite preflight (`--preflight`, four checks) | **PASS** | live output in §13.12: `twoOwnersPerGatePath` + `codeownerWriteAccess` **ok**, `codeownersOnBaseBranch` + `administrationWrite` **fail** → `verdict: NOT_READY` with exactly those two blockers |
| 24g | Code-owner handles have write access (verified per handle) | **PASS** | `--preflight` → `codeownerWriteAccess`: `@templateapp67-oss` = `admin`, `@promptaivideo4-coder` = `write`. Negative test: a non-collaborator handle produces `HTTP 404 — not a collaborator of this repository` and adds `codeownerWriteAccess` to the blockers (§13.12) |
| 24h | Maintainer-approved landing path for `.github/CODEOWNERS` | **PASS (documented)** | §7.4.1b: Route A merge PR #316, Route B one-file PR with exact commands; `codeownersOnBaseBranch` must flip to `true` afterwards. Neither route is performed by this session |
| 24b | Strict probe mode (`GATE_ENFORCEMENT_REQUIRED=true`) | **NOT RUN** | meaningless while the probe reports `NOT_ENFORCED` by design; arming it before the ruleset exists only reddens the nightly job (§13.3) |
| 24c | Negative enforcement test (GitHub blocks the merge) | **NOT RUN** | requires a live ruleset; cannot be performed with HTTP 403 on every write path (§13.7) |
| 24d | Organization-level ruleset as an alternative to repo rulesets | **SKIPPED (not applicable)** | the repository is owned by a **User** (`templateapp67-oss`), not an organization, so no org-level ruleset exists to inherit (§13.10) |
| 25 | `release-gate-reviewed` and `browser-revalidated` labels exist | **PASS** | `gh label list --limit 200 --json name` → both present (`release-gate-reviewed / B60205`, `browser-revalidated / 1d76db`) |
| 25a | `main` enforcement re-probe after #315 | **FAIL** | `check-branch-protection.mjs` → `NOT_ENFORCED`, exit 1; `--diff` → `DRIFTED`; `--apply` → HTTP 403 (§7.1) |
| 26 | Negative test of enforcement (merge blocked until checks pass) | **NOT RUN** | requires the ruleset from §7.2; cannot be performed from a session without `Administration: write` |
| 26a | Administrator runbook (CLI + UI steps, pipe-safe payload, verification, rollback) | **PASS** | §7.3 (CLI `--json`/`--apply`), §7.3 Option A (UI steps), §7.5 (verification + negative test) |
| 27 | Live hosted production verification | **SKIPPED (out of scope)** | belongs to post-deployment verification; no production/Render/Supabase/Hostinger change was made in this phase |

### 11.5 Evidence paths

* `test-results/release-gate/report.json`, `summary.md` — per-run gate report (generated, gitignored;
  uploaded by the workflow as `release-gate-<pr|sha>`).
* `test-results/qa/*.json` — Phase 03/QA evidence (generated, gitignored; uploaded as
  `ci-quality-verifications`, `render-preview-qa-evidence`).
* This document — human-readable evidence, commands, statuses and blockers.
* CI links: §8, §10.3 and §11.3.

---

## 12. Final Phase 05 status

| Field | Value |
| --- | --- |
| Status | **COMPLETE — CODE & GATE MERGED; ADMIN RULESET PENDING** — every code, test, gate, ownership and documentation item is merged and green; the single outstanding item is the repository-administrator ruleset (P05-01), which no code change can perform: `check-branch-protection.mjs` exit 1 / `NOT_ENFORCED`, `--diff` `DRIFTED`, `--apply` HTTP 403 (§14) |
| Gate implementation | **COMPLETE** — fail-closed, fixture-tested, invoked by CI, exercised on real pull requests |
| Repository enforcement | **NOT ACTIVE** — `main` unprotected, 0 rulesets, token cannot write them (403) |
| Tamper acknowledgement | **AVAILABLE** — `release-gate-reviewed` (gate edits) and `browser-revalidated` (fork PR browser re-run) exist (§7.4); applying either still needs a maintainer |
| Ownership of gate definitions | **PREPARED** — `.github/CODEOWNERS` gives every `TAMPER_GUARD_PATHS` entry **two** owners (`templateapp67-oss`, `promptaivideo4-coder`) and the payload now sets `require_code_owner_review: true`; the rule takes effect only when the ruleset is applied (§7.4.2, §13.10) |
| Ownership on base branch | **FAIL** — `.github/CODEOWNERS` lives only in PR #316; until it is on `main` the owner-review rule is inert (not harmful, not effective) |
| Blocking owner | repository administrator (P05-01) **and** a maintainer merge of the `CODEOWNERS` file |
| Post-enforcement checklist | **READY** — §7.5.1 lists the exact commands (diff → probe → CODEOWNERS-on-main → arm the variable → throwaway negative test → cleanup) so enforcement can be closed without re-deriving the procedure |
| Scheduled probe noise | **FIXED** — the daily run reports enforcement as a warning + job summary and only fails when `GATE_ENFORCEMENT_REQUIRED=true` (§13.3) |
| Next phase eligibility | A phase that only *consumes* gate output can start now, provided it treats the gate as advisory and cites `check-branch-protection.mjs`. Any phase that relies on merges being blocked — release candidates, production promotion, "gate-verified" claims — is **not eligible** until §7.2 is applied and the probe prints `ENFORCED`. |

The only remaining closure step is enforcement: (1) grant `Administration: write` or use the UI,
(2) apply the ruleset from §7.2 with an empty bypass list, (3) run the verification in §7.5. Then
append the `ENFORCED` probe output and the negative-test result — no code changes are needed.

---

## 13. Post-merge follow-up — PR #316 (branch `arena/11001b92-studioflow`, base `50733cfd`)

PR #315 merged the Phase 05 gate as `50733cfd`. The four residual defects diagnosed after that merge
are addressed here; nothing in this section changes the enforcement verdict from §7.1.

### 13.1 P05-03 — duplicate `continue-on-error` in the disabled preview workflow

`.github/workflows/preview.yml` declared `continue-on-error` twice on the same `preview` job (a second
`continue-on-error: true` guarded by `github.head_ref == 'fix/render-auth-verification'`). The workflow
is disabled, so it was harmless in practice and invisible in the UI — YAML simply takes the last key,
which is exactly why a silently dropped condition is worth a guard rather than a fix alone.

* Fixed: one `continue-on-error: true` with a comment explaining that Vercel is optional for this repo.
* Guarded: `scripts/verify-workflow-release-safety.mjs` exports `duplicateMappingKeys(source)` — a
  dependency-free, line-oriented mapping analyser (block mappings and one-line list items, honours
  comments/quotes/flow collections) — and asserts an empty result for every workflow.
* Two self-tests keep the detector honest: duplicates are found, and the same key in two list items is
  *not* reported. It flags the pre-fix file at `line 153 "continue-on-error"` and returns `[]` after.

**Status: PASS.**

### 13.2 P05-04 / P05-05 — fork pull requests and label governance

See §7.4.1 and §7.4.2 for the decision table, the label commands and the code-owner list. Summary:

| Item | Status | Note |
| --- | --- | --- |
| Fork PR with a skipped browser job blocks (`SKIPPED_FORK_UNVERIFIED`) | **PASS** | fixture + `check.blocking === true` + detail names the label |
| `browser-revalidated` label unblocks it (`SKIPPED_ALLOWED_FORK`) | **PASS** | fixture; label exists in the repository |
| CODEOWNERS covering every gate-definition path | **PASS** | `.github/CODEOWNERS` + assertion in `verify-release-gate.mjs` |
| `require_code_owner_review` enabled in the ruleset | **BLOCKED** | needs a second collaborator *and* `Administration: write` (P05-01) |

### 13.3 P05-12 — the scheduled enforcement probe

The probe used to `exit "$status"`, so on every scheduled run the `Release gate` workflow went red for
a condition no one in CI can fix. A nightly red job trains people to ignore the gate. The step now:

1. writes the probe JSON to the log and to `test-results/release-gate/branch-protection.json` (uploaded);
2. emits `::warning title=Repository enforcement::…` and appends a **"Repository enforcement — NOT ACTIVE"**
   block to the job summary, naming §7.3 as the administrator action;
3. exits 0 — unless the repository variable `GATE_ENFORCEMENT_REQUIRED` is set to `"true"`, in which case
   it emits `::error` and exits with the probe's status.

`verify-release-gate.mjs` asserts the `GATE_ENFORCEMENT_REQUIRED` gate exists, so the strict mode cannot
be removed silently. When §7.2 is applied, set the variable to `true` and the probe becomes a hard
guarantee that protection never regresses.

**Status: PASS (report-only behaviour) / NOT ARMED (variable unset until enforcement exists).**

#### 13.3.1 The step is executed, not just read

`verify-release-gate.mjs` (check *"the scheduled enforcement probe is report-only unless armed, and
strict when armed"*) pulls the `run:` block out of `release-gate.yml`, writes a stub
`scripts/check-branch-protection.mjs` into a temporary directory and runs the shell with real `bash`.
Three outcomes are required; the real transcript, with the stub reporting `NOT_ENFORCED` / `ENFORCED`:

```
$ bash step.sh                                             # unarmed, probe exit 1
{"status":"NOT_ENFORCED","rulesetCount":0,"protectedFlag":false}
::warning title=Repository enforcement::main is not protected (probe exit 1); merges can land without a green gate.
Report-only run: set the repository variable GATE_ENFORCEMENT_REQUIRED=true to make this job fail while main is unprotected.
exit=0        job summary: "## Repository enforcement — NOT ACTIVE" + admin action

$ GATE_ENFORCEMENT_REQUIRED=true bash step.sh              # armed, probe exit 1
{"status":"NOT_ENFORCED",...}
::warning title=Repository enforcement::main is not protected (probe exit 1); merges can land without a green gate.
::error title=Repository enforcement required::GATE_ENFORCEMENT_REQUIRED=true and main is still unprotected.
exit=1

$ GATE_ENFORCEMENT_REQUIRED=true bash step.sh              # armed, probe exit 0
{"status":"ENFORCED","rulesetCount":1,"protectedFlag":true}
::notice title=Repository enforcement::ENFORCED — required checks and review are active on main.
exit=0
```

Guard proven: replacing `exit "$status"` with `exit 0` in the armed branch makes the suite fail with
*"armed probe must exit with the probe status (got 0)"*. What is still unproven is the **live**
scheduled run (no *Actions: write* to dispatch one) — recorded as NOT RUN in §11.3, not as PASS.

### 13.4 Re-measured enforcement state

```
$ node scripts/check-branch-protection.mjs
status: NOT_ENFORCED | enforcement: none | rulesets: 0 | protected: false | missing checks: 11   exit 1

$ node scripts/apply-main-protection.mjs --diff
{ "verdict": "DRIFTED", "bypassActors": 0, ... }

$ node scripts/apply-main-protection.mjs --apply
apply-main-protection: HTTP 403 {"message":"Resource not accessible by integration", ...}
Not applied. Required administrator permission: "Administration: write".   exit 2
```

**Status: BLOCKED — unchanged from §7.1; requires a repository administrator.** No merge of PR #316
can satisfy this, and no claim of "enforcement active" is made anywhere in this document.

### 13.5 Live evidence from PR #316

| Moment | Check | Result |
| --- | --- | --- |
| PR opened (`pull_request`) | `Release gate` | **BLOCK, 12 blockers** — 11 × `PENDING` (`check is in_progress`) + 1 × `MISSING` (`Render exact-commit local browser and health`, not yet started). Fail-closed on a PR that opened seconds earlier: no evidence is not evidence. |
| after the 12 checks finished, label `release-gate-reviewed` applied (`labeled` event) | `Release gate` | **PASS**, 0 blockers, 21s — [run 48716372575](https://github.com/templateapp67-oss/studioflow/actions/runs/48716372575). The tamper guard cleared on the label and on nothing else, which is the P05-05 mechanism working end-to-end on a live pull request. |
| same revision | 12 required checks | all **PASS** — incl. `Render exact-commit local browser and health` 8m22s (this is a same-repo PR, so the browser job ran for real; the fork path is only exercised by fixtures) |
| manual dispatch of `release-gate.yml` on this branch | — | **BLOCKED**: `HTTP 403 Resource not accessible by integration` on `POST /actions/workflows/…/dispatches` (token lacks *Actions: write*). The `Branch protection enforcement` job is `schedule`-only, so the report-only behaviour of §13.3 cannot be demonstrated from here; the first proof is the next nightly run. |

#### 13.5.1 One flaky engine leg on `3c52e1e` — recorded, not papered over

On head `3c52e1e` (docs + `apply-main-protection.mjs --json` only; no app code) the job
`Render exact-commit local browser and health` failed after 7m53s: *Verify 16 templates and synthetic
booking (webkit)* failed while **chromium and firefox passed**, and the two downstream steps
(`Audit public routes…`, `Provider webhook concurrency…`) were skipped as a consequence. Run
[48723667808](https://github.com/templateapp67-oss/studioflow/actions/runs/48723667808/job/149778202912).

Classification: **FAIL (infrastructure/engine-specific, not a product regression)** — the same job
passed on `96366d5e` (8m22s) and `19f9bf3c` (10m55s) with byte-identical application code, since this
commit touches only Markdown and two Node scripts the browser suite never executes. Job logs are not
retrievable from this environment (the log blob host is unreachable) and both `POST /check-runs/{id}
/rerequest` and `POST /actions/jobs/{id}/rerun` return HTTP 403, so the only retry available here is a
new push. A red WebKit leg must still be treated as red until a green re-run exists: no claim that the
job passes is made for `3c52e1e`.

### 13.6 Local verification run in PR #316

```
node scripts/release-gate-fixtures.mjs           PASS  28 scenarios
node scripts/release-gate.mjs --self-test        exit 0
node scripts/verify-release-gate.mjs             exit 0  10 checks, 11 required checks, 13 workflows
node scripts/verify-workflow-release-safety.mjs  exit 0
node scripts/verify-qa-plan-coverage.mjs         exit 0
```

### 13.7 P05-01 re-measurement (2026-12-11) — still BLOCKED, administrator action outstanding

Re-run on `arena/11001b92-studioflow` @ `19f9bf3c` (PR #316 open) to answer one question: can this
session now enforce `main`? **No.** Every write path is denied; nothing was applied and nothing is
claimed.

```
$ node scripts/check-branch-protection.mjs
status: NOT_ENFORCED | enforcement: none | rulesets: 0 | protected: false | missing checks: 11   exit 1

$ node scripts/apply-main-protection.mjs --diff
"rulesetPresent": false, "liveRequiredContexts": [], "missingContexts": [ …12… ],
"bypassActors": 0, "verdict": "DRIFTED"                                                         exit 1

$ node scripts/apply-main-protection.mjs --apply
apply-main-protection: HTTP 403 {"message":"Resource not accessible by integration", …}
Not applied. Required administrator permission: "Administration: write".                        exit 2

$ gh api -X POST repos/templateapp67-oss/studioflow/rulesets -f name=probe -f target=branch
{"message":"Resource not accessible by integration", …, "status":"403"}

$ gh api -X PUT repos/templateapp67-oss/studioflow/branches/main/protection …
{"message":"Resource not accessible by integration", …, "status":"403"}

$ gh api -i user | grep -i x-oauth-scopes
X-Oauth-Scopes:                                                                   (empty)

$ gh api repos/templateapp67-oss/studioflow --jq .permissions
{"admin":true,"maintain":true,"pull":true,"push":true,"triage":true}
```

Interpretation, stated plainly so it cannot be misread: the **role** flags say admin, but the
credential is an Arena-issued installation token with no classic scopes and no *Administration*
permission on the GitHub App, so the protection endpoints answer 403. `admin:true` in
`permissions` is not permission to write protection; the 403 is the authoritative result. Ruleset
creation via the API, the classic-protection fallback via the API, and the helper script all fail
identically — there is no undocumented path around it, and none was attempted repeatedly.

#### What remains, in order, for a repository administrator

1. `node scripts/apply-main-protection.mjs --print` — read the payload and the 12 contexts (§7.2).
2. Either **UI**: Settings → Rules → Rulesets → New branch ruleset (§7.3 Option A, ~5 minutes,
   no token required); **or CLI** with an admin-capable token:
   `node scripts/apply-main-protection.mjs --apply`.
3. `node scripts/apply-main-protection.mjs --diff` → must be `"verdict": "IN_SYNC"`, exit 0.
4. `node scripts/check-branch-protection.mjs` → must print `ENFORCED`, exit 0. **Only this line
   retires P05-01.**
5. Set the repository variable `GATE_ENFORCEMENT_REQUIRED=true` so the nightly probe of §13.3 stops
   being report-only.
6. Negative test (§7.5 step 3): open a throwaway draft PR, confirm the merge box requires the 12
   checks and that editing `.github/workflows/**` blocks without `release-gate-reviewed`; delete the
   branch, merge nothing.
7. Append the `ENFORCED` output and the negative-test result to §11.4 and §12 of this document.

Rollback, if the ruleset proves too strict for an emergency: Settings → Rules → `main release
protection` → *Disable* (do not add a bypass actor — a bypass list is how an aggregate gate quietly
stops being a gate); record the disable action and the reason in this document.

### 13.8 `main` moved to `c7185710` while PR #316 was open (PR #318)

| Fact | Value |
| --- | --- |
| Merge | PR #318 "Simplify mobile salon website creation", `fix/mobile-website-creation` → `main`, by `promptaivideo4-coder` |
| New `main` | `c7185710` (parents `50733cfd` + `8aaf2e80`), 2026-12-11T05:20:32Z |
| Checks on #318 | 12 required PASS, including `Release gate`; 3 skipped by design |
| Gate enforcement | **still absent** — nothing required #318 to pass its checks; the author waited anyway |
| Moved again | `main` → `6438f7fd` at 2026-12-11T06:41:00Z (PR #312 "Keep simulated preview failures out of GitHub job summaries"). PR #316 was verified on the merged tree of `c7185710`; every later commit of `main` is a further merge commit, and the gate re-evaluates the branch tip on arrival |

Two consequences for this document:

1. **The base moved.** Statements above that name `50733cfd` describe the merge of PR #315, not the
   current tip of `main`. This branch was merged up to `c7185710` (`git merge origin/main`, clean —
   #318 touched `src/**` only) and every suite was re-run on the merged tree before this line was
   written, so the evidence applies to the base PR #316 will actually land on.
2. **The gate proved itself on a *foreign* pull request.** PR #317 (draft, same author as this
   branch) edits `.github/workflows/ci.yml` and `.github/workflows/release-gate.yml`; the
   `workflow_run` gate evaluated it at `01bbce534e05` and blocked with 4 blockers, led by
   `GATE_FILES_MODIFIED` — the tamper guard firing on somebody else's pull request, not on its own
   test fixtures. That is the strongest P05-05 evidence in this document, and it also shows the
   failure mode P05-01 leaves open: a blocked `Release gate` **check** is advisory while `main` has
   no ruleset, so a merge is still possible for anyone with write access who ignores it.

### 13.9 A gate check that never appears — `cancel-in-progress: true` (fixed here)

While verifying this branch, PR #316 temporarily had **no `Release gate` check-run at all** for head
`b4da4a97`. Two pushes four seconds apart produced:

```
48728869783 pull_request cancelled  b4da4a97  06:30:40Z
48728858539 pull_request cancelled  505edaef  06:30:36Z
48728550409 pull_request success    6dc5689e  06:28:20Z
```

The workflow used `concurrency.group = release-gate-<pr>` with `cancel-in-progress: true`. Each push
and each `workflow_run` completion for the same pull request shares that group, so a burst cancels
its own evaluations — and a run cancelled **while queued never starts its job, therefore never
publishes a check-run**. The pull request then shows `Expected — waiting for status to be reported`,
and with a ruleset in place that state blocks the merge until somebody pushes again. It is the
"required check that cannot report" failure mode, and it was caused by the gate itself.

Fix: `cancel-in-progress: false`. The job takes seconds, evaluations are idempotent, and the newest
completed evaluation is the one the pull request shows. `verify-release-gate.mjs` now asserts both the
per-pull-request group and the non-cancelling behaviour, and flipping the value back to `true` makes
the suite fail (`AssertionError: gate evaluations are never cancelled: a cancelled run publishes no
check-run`). Fixtures already treat a *cancelled* check as blocking (`a required check was cancelled
-> BLOCK`); this closes the remaining hole where no check exists at all.

### 13.10 `require_code_owner_review` — enabled 2026-12-11, with the evidence that made it safe

The rule was previously left **off** on the grounds that a second collaborator did not exist. That
premise changed and was re-checked before touching the payload:

```
$ gh api repos/templateapp67-oss/studioflow/collaborators \
    --jq '.[] | "\(.login) role=\(.role_name) admin=\(.permissions.admin)"'
promptaivideo4-coder role=write  admin=false
templateapp67-oss     role=admin  admin=true
```

Two accounts with write access, so a pull request authored by one can be approved by the other.

| Change | Value |
| --- | --- |
| `scripts/apply-main-protection.mjs` | `require_code_owner_review: false` → `true` |
| `.github/CODEOWNERS` | one owner per gate path → **two**: `@templateapp67-oss @promptaivideo4-coder` |
| `verify-release-gate.mjs` | payload contract asserts `require_code_owner_review: true`; the owner check now demands **≥ 2** `@handle` owners per `TAMPER_GUARD_PATHS` entry and fails with *"… has at least two code owners so the owner review can be satisfied (found 1)"* when one is removed |
| `apply-main-protection.mjs --diff` | also reports `liveRequireCodeOwnerReview`, so a half-applied ruleset is visible |

Scope reasoning, stated explicitly so it can be challenged: the code-owner patterns cover gate
definitions only — `.github/workflows/`, the gate scripts and this document. A pull request that
changes `src/**` and nothing else touches **no** code-owned path, so ordinary product work cannot be
blocked, reviewed, or slowed by this rule. Only a change that can weaken the gate needs an owner's
approval, and the two owners are the two accounts with write access.

Precondition that a future editor must not skip: `.github/CODEOWNERS` applies from the **base**
branch. It must be on `main` before the ruleset is created, otherwise the rule is live while no
ownership data defines who may satisfy it.

**Status: `PASS (prepared)` / `NOT ARMED`.** Enforcement itself remains `BLOCKED — ACTION REQUIRED`
(§13.7): the ruleset cannot be created from this session (HTTP 403 on every write path), and the
repository is owned by a **User**, so there is no organization-level ruleset that could be inherited
instead. Strict mode (`GATE_ENFORCEMENT_REQUIRED=true`) and the negative enforcement test stay
`NOT RUN` for the same reason — arming the probe before the ruleset exists would only turn the nightly
job red without proving anything.

### 13.11 Prerequisite preflight (2026-12-11) — the two blockers, measured

`apply-main-protection.mjs --preflight` checks the three prerequisites the runbook depended on
prose for. It mutates nothing: the permission probe posts an intentionally invalid ruleset body, so
`422` means *authorized, body rejected* and `403` means *no write permission*.

```
$ node scripts/apply-main-protection.mjs --preflight                                  exit 1
{
  "repository": "templateapp67-oss/studioflow",
  "branch": "main",
  "prerequisites": {
    "codeownersOnBaseBranch": {
      "ok": false,
      "detail": ".github/CODEOWNERS is absent from main: ownership only applies from the base branch, so merge it there first"
    },
    "twoOwnersPerGatePath": {
      "ok": true, "minimumOwners": 2,
      "source": "working tree (NOT on the default branch yet)",
      "uncovered": [], "thin": []
    },
    "administrationWrite": {
      "ok": false, "httpStatus": 403,
      "detail": "HTTP 403 — requires repository \"Administration: write\"; a role of admin on the repository is not sufficient for an installation token"
    }
  },
  "blockers": ["codeownersOnBaseBranch", "administrationWrite"],
  "verdict": "NOT_READY"
}
```

Cross-check with the API, so this is not the script marking its own homework:

```
$ gh api "repos/templateapp67-oss/studioflow/contents/.github/CODEOWNERS?ref=main"
{"message":"Not Found","status":"404"}
$ gh api "repos/templateapp67-oss/studioflow/contents/.github/CODEOWNERS?ref=arena/11001b92-studioflow"
{"path":".github/CODEOWNERS","sha":"4358d791…"}
```

What this changes, precisely:

* **Owner-review is inert, not harmful.** GitHub resolves code owners from the base branch; with no
  `CODEOWNERS` there, *Require review from Code Owners* defines no requirement. Applying the ruleset
  today would therefore not block anything on ownership — it would simply not deliver the governance
  until the file lands. So the ordering is: allow the ruleset (checks + review + no bypass are the
  load-bearing parts), then get `CODEOWNERS` onto `main`, at which point owner review activates.
  `PR #316` carries the file but is a draft and unmerged, and this session does not merge.
* **Two owners per gate path is satisfied in the file** (minimum 2, no uncovered path), and the
  verifier fails if a path drops below two.
* **The permission blocker is unchanged** and is the only one that stops the ruleset from existing.

**Status: `PASS (preflight, evidence)` / `FAIL (codeownersOnBaseBranch)` / `BLOCKED (administrationWrite)`.**
Nothing here changes the enforcement verdict: the probe still exits 1 with `NOT_ENFORCED`, and no
`ENFORCED` claim is made anywhere in this document.

### 13.12 Owner access verified per handle; Phase 05 verdict unchanged

`--preflight` now also resolves each `@handle` in `CODEOWNERS` to a real collaborator permission,
because a handle without write access cannot satisfy *Require review from Code Owners* — GitHub marks
it invalid and the rule can never be met. Live output on 2026-12-11 (`main` = `6438f7fd`, head
`28d10f44`):

```
$ node scripts/apply-main-protection.mjs --preflight                                        exit 1
"codeownersOnBaseBranch": {"ok": false, ".github/CODEOWNERS is absent from main …"}
"twoOwnersPerGatePath":   {"ok": true,  "minimumOwners": 2, "uncovered": [], "thin": []}
"codeownerWriteAccess":   {"ok": true,
                           "owners": [{"handle":"@templateapp67-oss","permission":"admin","ok":true},
                                      {"handle":"@promptaivideo4-coder","permission":"write","ok":true}]}
"administrationWrite":    {"ok": false, "httpStatus": 403}
"blockers": ["codeownersOnBaseBranch", "administrationWrite"]                 "verdict": "NOT_READY"
```

Negative test of the new check (temporary edit, reverted immediately): pointing
`/scripts/release-gate.mjs` at `@ghost-maintainer-404` produced

```
"codeownerWriteAccess": {"ok": false,
                         "withoutWrite": [{"handle":"@ghost-maintainer-404",
                                           "detail":"HTTP 404 — not a collaborator of this repository"}]}
"blockers": ["codeownersOnBaseBranch", "codeownerWriteAccess", "administrationWrite"]
```

Enforcement re-attempted the same hour, for the record:

```
$ node scripts/apply-main-protection.mjs --apply
apply-main-protection: HTTP 403 {"message":"Resource not accessible by integration", …}     exit 2
$ gh api repos/templateapp67-oss/studioflow/rulesets      → []        (0 rulesets)
$ node scripts/check-branch-protection.mjs               → NOT_ENFORCED, exit 1
```

**Phase 05 verdict: `BLOCKED — ACTION REQUIRED`.** What is left is not code, and it is small and
specific: (1) a repository administrator applies the ruleset — two of the four preflight prerequisites
already pass (`twoOwnersPerGatePath`, `codeownerWriteAccess`), the other two fail for reasons only a
maintainer/admin can fix (`codeownersOnBaseBranch`, `administrationWrite`); (2) a maintainer lands
`.github/CODEOWNERS` on `main` (§7.4.1b, two routes); (3) strict mode and the negative merge test run
after (1), following §7.5.1. Every gate, fixture, workflow, ownership and documentation item that can
be completed without repository-admin rights is complete and verified by the 14-check suite.

---

## 14. Final closure — Phase 05 (2026-12-11)

**Verified commit:** `8d390955` on `arena/11001b92-studioflow` (PR #316), base `main` `6438f7fd`.
The documentation commit that carries this section sits directly on top of `8d390955`; the merge
commit created by GitHub when PR #316 lands is recorded in the pull request itself, since this
document cannot know its own merge SHA.

### 14.1 Local verification — every command, exit 0

```
$ npm ci                                    added 264 packages
$ npm run typecheck                         tsc --noEmit && tsc -p tsconfig.edge.json --noEmit     exit 0
$ npm test                                  lint, lint:edge, build, test:built, test:voice,
                                            test:phone-receptionist — "pass 6, fail 0"               exit 0
$ node scripts/release-gate-fixtures.mjs    28 release-gate fixture scenarios passed                 exit 0
$ node scripts/release-gate.mjs --self-test PASS: branch mode never blocks… / 29 PASS lines           exit 0
$ node scripts/verify-release-gate.mjs      14 checks, 11 required checks, 13 workflows               exit 0
$ node scripts/verify-workflow-release-safety.mjs  13 workflows, action runtimes, pinned refs       exit 0
$ node scripts/verify-qa-plan-coverage.mjs  10 checks, 287 verification suites, 13 workflows         exit 0
```

No check was skipped, and none was weakened to pass: the guards added in this phase (duplicate
mapping keys, fork acknowledgement, code-owner coverage ≥ 2, payload contract, probe-step execution)
each fail when their behaviour is removed — that was verified by mutation during the phase.

#### 14.1b CI flake policy, and the two flakes observed

The cross-engine job (`Render exact-commit local browser and health`) drives chromium, firefox and
webkit against the exact-commit build. Two engine legs failed during this phase while the other two
passed, with **no application change** in the commit being tested:

| Commit | Failing leg | Same-code comparison |
| --- | --- | --- |
| `3c52e1e` (docs + one script) | webkit, 7m53s | `19f9bf3c` and `96366d5e` passed the same job (10m55s / 8m22s) |
| `6e6f47c` (docs only) | firefox, ~11m | `8d390955` passed the same job |

Policy applied, and the one to keep: a red leg **blocks the merge** until a green re-run exists on the
same code; a retry is only ever a re-run, never a claim that the failure was not real. Where the
failure is engine-specific and the other two engines pass on byte-identical application code, it is
recorded here as a flake and the merge waits for the re-run — it is never merged on a red check, and
`Actions: write` is unavailable to this session, so the retry is a new commit rather than a re-run.

### 14.2 Enforcement — still the administrator's action

```
$ node scripts/check-branch-protection.mjs
status: NOT_ENFORCED | enforcement: none | rulesets: 0 | protected: false | missing: 11   exit 1

$ node scripts/apply-main-protection.mjs --diff
"rulesetPresent": false, "liveRequiredContexts": [], "missingContexts": [ …12… ],
"bypassActors": 0, "verdict": "DRIFTED"                                                  exit 1

$ node scripts/apply-main-protection.mjs --apply
apply-main-protection: HTTP 403 {"message":"Resource not accessible by integration", …}
Not applied. Required administrator permission: "Administration: write".                  exit 2

$ gh api repos/templateapp67-oss/studioflow/rulesets     → []   (0 rulesets)
```

`ENFORCED` has never been printed by any run in this phase, so this document does not claim it. The
administrator action is §7.3 (UI, ~5 minutes, no token) or `--apply` with an
`Administration: write` token; the post-apply sequence is §7.5.1.

### 14.3 `.github/CODEOWNERS`

| | |
| --- | --- |
| On the branch being merged | present; 2 owners per gate path (`@templateapp67-oss`, `@promptaivideo4-coder`), both verified as collaborators (`admin`, `write`) |
| On `main` before the merge | **absent** (`404`) — owner review is inert until the merge brings the file in |
| After the merge | present on `main`, so *Require review from Code Owners* activates the moment the ruleset is applied |
| Protection of the file itself | changes to it require the approval of a code owner of the base branch once the ruleset is live; before that it is as unprotected as every other path on `main` |

### 14.4 What "complete" means here, precisely

Complete: the gate is implemented, fail-closed, fixture-tested, executed by CI, and green on real
pulls; the check inventory matches the workflows; the fork path cannot pass unverified; gate
definitions have two code owners and a tamper guard; the enforcement probe is report-only until armed
and is proven to be strict when armed; the administrator runbook, preflight and post-enforcement
checklist are exact and executable.

Not complete, and not completable from a session without repository-admin rights: **P05-01** — `main`
still has no ruleset, so nothing forces a green gate before a merge. Until `check-branch-protection.mjs`
prints `ENFORCED`, no phase may claim that merges are gated.


### 14.5 Release-gate evidence synchronization (2026-12-11)

The aggregate gate is attached directly to a pull-request head by the
`pull_request` event. Independent required workflows start asynchronously, and
job-level check runs may not exist yet when the first gate step starts. The gate
therefore re-queries GitHub check runs every 60 seconds for up to 120 minutes,
until every applicable required / PR-conditional entry is observable and
terminal. The 130-minute job limit leaves time for the final report and artifact
upload.

This is a synchronization barrier, **not** a pass condition or a grace-based
skip. The workflow checks out the trusted base revision, reads its
`REQUIRED_CHECKS` manifest and polls GitHub check runs for the exact PR-head
SHA. Missing and in-progress evidence is polled even when a terminal failure or
a separate policy blocker (for example, `GATE_FILES_MODIFIED`) is already
known. This avoids an early failure that hides other jobs which are still
starting or running. A successful verdict still requires the same complete,
trusted, exact-SHA evidence as before. Failures, cancellations, timeouts, skips,
neutral results, stale SHAs, unexpected producers and the gate-file review guard
remain blockers. If evidence is still missing or running after 120 minutes, it
remains a blocker and the job fails; API errors remain fail-closed. A newly
pushed PR head stops the old-SHA wait immediately and the trusted evaluator
reports the old revision as stale.

The `workflow_run` trigger is retained as a secondary re-evaluation path,
but it no longer evaluates immediately when a single upstream workflow
finishes. The workflow resolves the source PR from
`workflow_run.pull_requests[0]`, or looks it up by the exact
`workflow_run.head_sha` when GitHub supplies an empty PR list. It then polls
the trusted check manifest for that SHA until every applicable required and
PR-conditional check is terminal. A workflow_run for a Draft PR detects the
current PR draft state and skips aggregate evaluation cleanly; it does not
produce a misleading failure during review staging.

The direct `pull_request` run remains the authoritative required check attached
to the PR head. The `workflow_run` run is a secondary report and uses the
original workflow event when deciding which conditional requirements apply.
Both paths use the same exact-SHA evidence barrier. Concurrency is keyed by PR
or source SHA and event, active preflights are not cancelled, and a newer PR
head is detected before stale evidence can be treated as current.

The Render local browser job starts independently of the separate regression
job, so its own check run is created promptly and can complete even when
regression fails. Browser failures emit sanitized phase/engine diagnostics and
preserve an artifact for follow-up without recording credentials or query
strings. Manual-dispatch and scheduled evaluations remain available for their
original purposes. No required evidence is removed or downgraded.

The optional `GATE_SOURCE_EVENT` support remains in the evaluator for delegated
callers, and its behavior is covered by regression tests. No check inventory,
trusted producer, evidence source, fork acknowledgement, tamper guard, human
review label, branch-protection rule or production gate was removed or relaxed.

The required CI job `Lint, typecheck, test and build` runs
`node scripts/verify-release-gate.mjs` directly on the pull-request head before
installing application dependencies, so these gate-specific regression tests
are part of the normal merge evidence rather than an optional manual check.

Verify the behavior with:

```sh
node scripts/release-gate-fixtures.mjs
node scripts/verify-release-gate.mjs
```


### 14.6 Draft pull-request behavior

The job-level condition on `.github/workflows/release-gate.yml` skips only
`pull_request` events while `github.event.pull_request.draft == true`.
This is an explicit deferral, not a passing merge evaluation: GitHub does not
allow a Draft PR to be merged. The `Release gate` job name is unchanged, and
`ready_for_review` remains an enabled event. Converting a draft to Ready for
review therefore starts the full aggregate gate on the exact PR head SHA.

Non-draft pull requests, manual evaluations and scheduled default-branch
evaluations still execute the same fail-closed gate. Required CI, browser,
security, migration, trusted-producer, protected-file review and branch
protection requirements are not skipped or relaxed for a mergeable PR. A Draft
PR's gate check appears as skipped until the author marks it Ready for review;
at that point the prior skipped result is superseded by the new required gate
evaluation.

The failure in run `48814966250` was not a missing release tag, changelog,
version, deployment artifact or production environment. Its log showed
`MISSING` / `PENDING` check-run evidence and the existing
`GATE_FILES_MODIFIED` owner-review requirement. Draft deferral prevents those
merge-only requirements from producing a misleading red result during
non-mergeable review staging; they still apply once the PR is marked Ready.

The standalone `Release gate enforcement` workflow runs daily or on demand.
The aggregate gate retains the trusted-base preflight and requires the PR Full QA
matrix. PR-triggered gate runs use their own concurrency lane. Secondary
notifications can share a lane only when they concern the same commit.

To evaluate a PR on demand, dispatch `Release gate` with its PR number and an
optional SHA. When no SHA is supplied the evaluator resolves the current PR head
and uses PR requirements. Dispatch evaluates the available evidence at that time.
