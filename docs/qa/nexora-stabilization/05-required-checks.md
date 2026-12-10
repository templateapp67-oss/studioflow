# Phase 05 — automated release quality gate

Base: `chore/nexora-platform-stabilization` (PR #308). Branch: `arena/24eab0b8-studioflow`
(Phase 03 + Phase 05 commits). Main refreshed at execution time:
`bdf57261287bb8a65957ca32b8b614743f7d95c4`. Open pull requests at execution time: #308
(stabilization), #310, #312.

Historical status was "Blocked — admin permission previously unavailable". Re-verified in §7:
admin **is** available on the repository, but the automation token still cannot read or write
branch protection/rulesets, so enforcement remains **BLOCKED — ACTION REQUIRED**. The gate
itself is implemented, fixture-tested and exercised against real pull requests.

Status legend used throughout: **PASS**, **FAIL**, **SKIPPED (reason)**, **BLOCKED**,
**NOT RUN**.

---

## 1. What was actually built

| File | Role | Verified |
| --- | --- | --- |
| `scripts/release-checks.mjs` | Machine-readable required-check inventory: 27 classified entries, trusted producers, tamper-guard paths, offline-only workflow list | PASS — drift-checked against the 12 workflow files |
| `scripts/release-gate.mjs` | Fail-closed aggregate evaluator: trusted check-run evidence for the tested SHA, latest-run-wins, staleness, producer allow-list, path filters, tamper guard, post-merge exclusion | PASS — 24 fixture scenarios + fail-closed CLI paths |
| `scripts/release-gate-fixtures.mjs` | Synthetic observations for every decision branch, runnable alone or inside the gate workflow | PASS — 25 scenarios |
| `scripts/verify-release-gate.mjs` | Suite: fixtures, CLI fail-closed behaviour, inventory integrity, workflow invites, documentation | PASS — 9 checks (part of `verify-*` discovery, so `npm test` and CI run it) |
| `scripts/check-branch-protection.mjs` | Reads real rulesets/branch protection and reports ENFORCED / PARTIAL / NOT_ENFORCED / BLOCKED | PASS — real repository read, status NOT_ENFORCED |
| `scripts/apply-main-protection.mjs` | Generates and (with admin rights) applies the exact ruleset from the manifest | PASS — `--print` and `--diff` verified; `--apply` BLOCKED (no admin scope) |
| `.github/workflows/release-gate.yml` | `Release gate` workflow: `pull_request` + `workflow_run` + `workflow_dispatch` + daily `schedule` (branch-mode evaluation of `main` and the enforcement probe) | PASS — see §8, §10 |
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
| `render-bun` | [render-bun.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/render-bun.yml) | `render-bun` | Render runtime parity |
| `Render required build and regression` | [render-preview.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/render-preview.yml) | `regression` | Render build contract |
| `Render exact-commit local browser and health` | [render-preview.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/render-preview.yml) | `local_browser` | exact-commit SSR + 16-template booking journey |
| `Semgrep SAST` | [security-scans.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/security-scans.yml) | `semgrep` | static analysis |
| `Gitleaks secret detection` | [security-scans.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/security-scans.yml) | `gitleaks` | secret scanning |
| `High and critical dependency audit` | [studioflow-production-quality.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/studioflow-production-quality.yml) | `dependency-audit` | advisory gate |
| `Supabase Preview` | [supabase-preview.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/supabase-preview.yml) | `supabase-preview` | offline migration validation (+ hosted dry-run only when enabled) |

### 2.2 Conditional (4)

| Check | Workflow file | Condition | Why it is not unconditional |
| --- | --- | --- | --- |
| `TypeScript, build and offline verification suite` | [nexora-jaipur-competition.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/nexora-jaipur-competition.yml) | `paths:` filter (13 paths) | Verified against real PRs: #308 matched the filter and produced the check; #312 did not match and legitimately never produced it. The gate requires it exactly when a changed file matches the filter, and prints `NOT_TRIGGERED_BY_PATHS` otherwise. |
| `Full QA matrix (scheduled or manual)` | [ci.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/ci.yml) | `schedule`, `workflow_dispatch` | Nightly/manual only (all browser engines + Lighthouse). Never valid as PR evidence. |
| `android` | [nexora-android-qa.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/nexora-android-qa.yml) | `push`, `workflow_dispatch` | Android verification runs on main and on demand, not per PR. |
| `Branch protection enforcement` | [release-gate.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/release-gate.yml) | `schedule`, `workflow_dispatch` | Daily enforcement probe; never runs on PRs (it would be permanently red while enforcement is blocked). |

### 2.3 Post-merge only — explicitly excluded from the pre-merge gate (8)

`Required CI` (production.yml), `Detect Supabase migration changes`, `Supabase v3 migration
dry-run / approved apply`, `Deploy studioflow-subscriptions Edge Function`, `Deploy to Render`,
`Required CI` (phase08-production-verification.yml), `Reviewed Phase 08 production gate`,
`Render exact-commit live browser and health`
([render-production-audit.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/render-production-audit.yml)).

These open only on `push`/`workflow_dispatch` to main. Requiring them pre-merge would deadlock
the gate forever; they stay the property of post-deployment verification
([production.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/production.yml),
[phase08-production-verification.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/phase08-production-verification.yml)).
The suite asserts that no post-merge entry is triggerable by `pull_request`.

### 2.4 Declared but disabled — reported, never merge evidence (3)

| Check | Workflow file | Finding |
| --- | --- | --- |
| `Convert remaining template heroes and verify PR` | [preview.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/preview.yml) | Workflow state `disabled_manually`; the job is a leftover template-conversion task. Dead configuration to delete or revive. |
| `Deploy preview` | [preview.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/preview.yml) | Vercel access unavailable; never merge evidence. The job also carries a **duplicate `continue-on-error` key** (lines 150 and 153), a real YAML duplicate-key defect that silently overrides the `fix/render-auth-verification` condition. |
| `Preview Browser E2E (Playwright)` | [preview.yml](https://github.com/templateapp67-oss/studioflow/blob/chore/nexora-platform-stabilization/.github/workflows/preview.yml) | Disabled with its workflow; equivalent coverage is required through `Render exact-commit local browser and health` and CI `qa:regression`. |

### 2.5 Third-party observed (1)

`Supabase Preview` is also published by the `supabase` GitHub App, which reports **skipped**
whenever no preview branch database exists (Free Plan). It is recorded as
`OBSERVED_SKIPPED` for visibility and never satisfies the requirement — merge evidence comes
from the `github-actions` job of the same name (verified on PR #308: the app check is skipped
while the Actions job is green).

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
   protection scripts blocks with `GATE_FILES_MODIFIED` until a reviewer applies the
   `release-gate-reviewed` label (and the label is then reported as an acknowledged change).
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

### 5.1 Fixtures — PASS (25 scenarios, no network)

`node scripts/release-gate-fixtures.mjs` → `25 release-gate fixture scenarios passed.`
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
| PR #308 head `c6030e5b` | **BLOCK** (1) | `FAILED Render exact-commit local browser and health` (real run 48559408660, failing step "Verify 16 templates and synthetic booking") + `GATE_FILES_MODIFIED` (the PR changes `ci.yml` and `render-preview.yml`) |
| PR #312 head `72ed3e44` | **PASS** (0) | 11 required checks pass, `NOT_TRIGGERED_BY_PATHS` for the Jaipur workflow, third-party Supabase check skipped and ignored |
| PR #310 head `99911e7d` | **BLOCK** (1) | `PENDING Lint, typecheck, test and build`, `PENDING Render required build and regression`, `MISSING` Jaipur + Render browser checks while the run was still in flight — a moving gate cannot pass a mid-flight revision |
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

## 7. Enforcement — BLOCKED (admin permission)

Verified at execution time with the repository API:

| Probe | Result |
| --- | --- |
| `GET /repos/templateapp67-oss/studioflow` | `permissions.admin: true` (the identity is an administrator of the repository) |
| `GET /repos/…/branches/main` | `protected: false` |
| `GET /repos/…/rulesets` | `[]` — zero rulesets (readable: HTTP 200) |
| `GET /repos/…/branches/main/protection` | **HTTP 403** `Resource not accessible by integration` |
| `GET /repos/…/actions/permissions` | **HTTP 403** `Resource not accessible by integration` |

So: `main` has no branch protection, no ruleset, and the automation token lacks the
`administration` permission needed to read the protection detail or to configure it. The gate is
therefore **not enforced**. `node scripts/check-branch-protection.mjs` prints exactly this and
exits 1:

```json
{"status":"NOT_ENFORCED","protectedFlag":false,"legacyProtectionReadable":false,
 "rulesetsReadable":true,"rulesetCount":0,"missingChecks":[ …12 entries… ]}
```

Enforcement must **not** be reported as active. The gate blocks nothing at the repository level
until an administrator applies the ruleset below.

### 7.1 Exact administrator action

1. Grant the automation identity repository **Administration: read and write** (fine-grained
   token/App permission), or run the two commands below with an administrator session.
2. Apply the generated ruleset (13 required contexts = the 11 required checks + the
   path-conditional ones that always exist for relevant changes are *not* forced, plus
   `Release gate`):

```bash
node scripts/apply-main-protection.mjs --print      # review: { name, target, enforcement, conditions, bypass_actors: [], rules[ deletion, non_fast_forward, pull_request, required_status_checks ] }
node scripts/apply-main-protection.mjs --apply       # requires Administration: write
node scripts/check-branch-protection.mjs             # must print status ENFORCED
```

Ruleset properties (generated, not hand-written):

* target `branch`, include `refs/heads/main`, `enforcement: active`;
* `bypass_actors: []` — administrators are bound by the same gate (bypass is exactly how an
  aggregate gate stops being one);
* require a pull request with **1** approving review, dismiss stale reviews on push, require
  approval of the last push, require resolved review threads;
* `required_status_checks` with `strict_required_status_checks_policy: true` (branch must be up
  to date) and the 12 contexts: the eleven required job checks plus `Release gate`;
* block deletion and force-pushes to `main`.

3. Re-run the probe and attach the `ENFORCED` output to the Phase 05 report. Only then may
   Phase 05 acceptance be claimed.

### 7.2 Why the checkout is safe to enforce

`release-gate.yml` runs on `pull_request` (not `pull_request_target`) so the `Release gate`
check attaches to the pull-request head SHA — the revision a required status check evaluates —
while the job checks out and executes the **base** commit's gate code. A pull request that
edits the gate blocks on `GATE_FILES_MODIFIED` until reviewed; one that deletes or disables the
workflow simply never produces the required check, which is itself a merge block. The workflow
requests only `contents/checks/pull-requests/actions: read`.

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
      .github/workflows/release-gate.yml, .github/workflows/render-preview.yml,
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

## 9. Remaining risks and next steps

| ID | Risk | Owner | Required action |
| --- | --- | --- | --- |
| P05-01 | Enforcement not active: `main` unprotected, rulesets empty, token lacks `administration` | repository administrator | §7.1 — grant permission, apply ruleset, re-run probe until ENFORCED |
| P05-02 | *(resolved at `ad7b645b`)* `/partner-rewards` called `POST /rest/v1/rpc/nexora_competition_get_current_cycle` against the live Supabase project during the local audit, failing `runtime.fixture-isolation` and raising a CORS console error in chromium and firefox | template owner | fixed by answering the competition RPCs from reviewed fixtures; local proof: audit `FAIL (exit 1, 0 reviewed / 1 unexpected)` before, `PASS (177 checks, chromium)` after. Retest: `PREVIEW_URL=http://127.0.0.1:4179 PLAYWRIGHT_PACKAGE_ROOT=… QA_BROWSERS=chromium,firefox,webkit node scripts/verify-qa-cross-browser.mjs` |
| P05-07 | PR #308 (`chore/nexora-platform-stabilization`) still fails `Render exact-commit local browser and health` (run 48559408660) and edits tamper-guarded workflows | stabilization owner | after P05-02 lands on that branch, re-run the gate on #308; the `release-gate-reviewed` label is required because the PR changes `ci.yml` and `render-preview.yml` |
| P05-03 | `preview.yml` is disabled yet still declares pull-request jobs, and contains a duplicate `continue-on-error` key | workflow owner | delete the workflow, or fix the duplicate key and re-enable with a real deployment target |
| P05-04 | Fork PRs legitimately skip `Render exact-commit local browser and health`; a fork can therefore merge with less browser evidence | release owner | if fork contributions are accepted, add a maintainer-run re-validation step before approval |
| P05-05 | The gate trusts the `github-actions` app broadly; a compromised maintainer could edit a workflow and also apply the override label | release owner | keep the `release-gate-reviewed` label limited to code owners; the tamper warning is visible in every report |
| P05-06 | The Jaipur workflow's `paths:` list is duplicated in `scripts/release-checks.mjs` | QA owner | if that workflow's paths change, update both; `verify-release-gate.mjs` fails when the job no longer exists, and reviewers see `pathFilterMatched` in the report |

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
::error title=Release gate blocker (GATE_FILES_MODIFIED)::pull request modifies merge-evidence definitions (.github/workflows/ci.yml, .github/workflows/render-preview.yml); …

$ node scripts/release-gate.mjs --pr 314 --annotate                                   exit 0
::notice title=Release gate target::Evaluated PR #314 at dd2fb19afd91 in pull-request mode on event pull_request — PASS, 0 blocker(s), 3 warning(s).
```

The confusion that created P05-08 is now impossible: the first line of every gate run in the
checks UI states which pull request and revision were evaluated, in which mode.

### 10.4 Remaining gate follow-ups

| ID | Item | Owner |
| --- | --- | --- |
| P05-08 | *(resolved)* branch mode cannot block; blockers and the evaluated target are annotations | gate owner |
| P05-09 | `release-gate-reviewed` does not exist in the repository, so the tamper override cannot be applied — create it (admin action in the companion report) | repository administrator |
| P05-11 | *(resolved)* a `workflow_run` on `main` evaluates the upstream pull request head (intended: that is the merge gate) and previously nothing evaluated `main` itself. The gate job now also runs on the daily schedule and on manual dispatch, evaluating the default branch in branch mode — visible, never blocking | gate owner |
