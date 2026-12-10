// Executes one QA mode from scripts/qa-plan.mjs and writes machine-readable
// evidence, so CI, reviewers and the Phase 03 evidence document all read the
// same result instead of re-parsing console output.
//
// Guarantees:
//   * any failing step exits non-zero;
//   * a missing prerequisite is never silently ignored — it is reported as
//     SKIPPED with the missing token, and becomes BLOCKED (non-zero exit) in
//     strict mode (CI) so a green run cannot mean "everything was skipped";
//   * the JSON report contains no environment values, only prerequisite names,
//     commands and truncated log tails.
//
// Usage:
//   node scripts/run-qa.mjs --mode=targeted|regression|full [options]
//     --mode=<mode>       required
//     --only=<ids>        comma-separated step ids to run (subset of the mode)
//     --skip=<ids>        comma-separated step ids to omit
//     --json=<path>       aggregate report path (default test-results/qa/<mode>.json)
//     --strict            treat missing prerequisites as failures
//     --fail-fast         stop after the first failing step
//     --list              print the plan and exit
//     --dry-run           resolve prerequisites and print statuses without running
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { availableParallelism } from 'node:os';
import {
  EXCLUDED_SUITES,
  QA_MODES,
  REPORT_PATHS,
  describeStep,
  stepsForMode,
} from './qa-plan.mjs';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);

function argValue(name) {
  const prefix = `--${name}=`;
  const inline = args.find((value) => value.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] && !args[index + 1].startsWith('--') ? args[index + 1] : null;
}
const hasFlag = (name) => args.includes(`--${name}`);

const mode = (argValue('mode') || '').trim();
if (!QA_MODES.includes(mode)) {
  console.error(`qa: --mode is required and must be one of ${QA_MODES.join(', ')}.`);
  process.exit(2);
}
const strict = hasFlag('strict') || process.env.QA_STRICT === '1';
const failFast = hasFlag('fail-fast');
const reportPath = resolve(
  argValue('json') || process.env.QA_AGGREGATE_REPORT_PATH || REPORT_PATHS.aggregate(mode),
);
const only = (argValue('only') || '').split(',').map((value) => value.trim()).filter(Boolean);
const skip = (argValue('skip') || '').split(',').map((value) => value.trim()).filter(Boolean);

const plan = stepsForMode(mode);
const unknownIds = [...only, ...skip].filter((id) => !plan.some((step) => step.id === id));
if (unknownIds.length) {
  console.error(`qa: unknown step id(s) for mode ${mode}: ${unknownIds.join(', ')}`);
  process.exit(2);
}
let steps = plan.filter((step) => (!only.length || only.includes(step.id)) && !skip.includes(step.id));

// `full` builds the app; if the build is part of this invocation, suites that
// need dist can wait for it instead of being skipped up front.
const buildsInThisRun = steps.some((step) => step.id === 'build');

if (hasFlag('list')) {
  console.log(`QA mode: ${mode}`);
  for (const step of steps) {
    const requires = (step.requires || []).length ? ` [requires ${step.requires.join(', ')}]` : '';
    console.log(`  ${describeStep(step)}${requires}`);
    console.log(`    $ ${step.run.join(' ')}`);
  }
  process.exit(0);
}

function moduleResolvable(name) {
  try {
    require.resolve(name);
    return true;
  } catch {
    return false;
  }
}

function playwrightAvailable() {
  const root = (process.env.PLAYWRIGHT_PACKAGE_ROOT || '').trim();
  if (!root) return 'env:PLAYWRIGHT_PACKAGE_ROOT';
  if (!existsSync(resolve(root, 'node_modules/playwright/package.json'))
    && !existsSync(resolve(root, 'node_modules/playwright-core/package.json'))) {
    return 'playwright package at PLAYWRIGHT_PACKAGE_ROOT';
  }
  return null;
}

/** Returns the missing prerequisite token, or null when the step can run. */
function missingPrerequisite(step, assumeBuilt) {
  for (const token of step.requires || []) {
    if (token.startsWith('env:')) {
      if (!process.env[token.slice(4)]) return token;
      continue;
    }
    if (token === 'dist') {
      if (!assumeBuilt && !existsSync('dist/server.cjs')) return 'dist/server.cjs (run npm run build)';
      continue;
    }
    if (token === 'playwright') {
      const missing = playwrightAvailable();
      if (missing) return missing;
      continue;
    }
    if (token.startsWith('node-module:')) {
      const name = token.slice('node-module:'.length);
      if (!moduleResolvable(name)) return `node module ${name} (npm ci)`;
      continue;
    }
    if (token.startsWith('node-module-from-playwright:')) {
      const name = token.slice('node-module-from-playwright:'.length);
      const root = (process.env.PLAYWRIGHT_PACKAGE_ROOT || '').trim();
      if (!root) return 'env:PLAYWRIGHT_PACKAGE_ROOT';
      try {
        createRequire(resolve(root, 'package.json')).resolve(name);
      } catch {
        return `node module ${name} in PLAYWRIGHT_PACKAGE_ROOT`;
      }
      continue;
    }
    if (token.startsWith('file:')) {
      const path = token.slice('file:'.length);
      if (!existsSync(path)) return path;
      continue;
    }
    return token;
  }
  return null;
}

const startedAt = new Date();
const results = [];
let failed = 0;
let blocked = 0;

function writeReport(finalStatus) {
  const counts = { PASS: 0, FAIL: 0, SKIPPED: 0, BLOCKED: 0, TIMEOUT: 0 };
  for (const result of results) counts[result.status] = (counts[result.status] || 0) + 1;
  const report = {
    schemaVersion: 1,
    kind: 'studioflow-qa-mode-report',
    mode,
    status: finalStatus,
    strict,
    commit: process.env.GITHUB_SHA || null,
    ref: process.env.GITHUB_REF_NAME || null,
    runId: process.env.GITHUB_RUN_ID || null,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    host: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cpus: availableParallelism(),
    },
    plan: {
      plannedSteps: plan.map((step) => step.id),
      executedSteps: steps.map((step) => step.id),
      excludedSuites: EXCLUDED_SUITES,
    },
    counts,
    steps: results,
  };
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nQA report written to ${reportPath}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = results.map((result) => {
      const reason = result.reason ? ` — ${result.reason}` : '';
      return `| ${result.id} | ${result.status} | ${(result.durationMs / 1000).toFixed(1)}s |${reason.replace(/\|/g, '/')} |`;
    });
    const summary = [
      `## QA ${mode} (${finalStatus})`,
      '',
      `Commit: \`${report.commit || 'local'}\` · strict: ${strict} · ${counts.PASS} passed, ${counts.FAIL} failed, ${counts.SKIPPED} skipped, ${counts.BLOCKED} blocked`,
      '',
      '| Step | Status | Duration | Note |',
      '| --- | --- | --- | --- |',
      ...rows,
      '',
      `Machine-readable report: \`${reportPath}\``,
    ].join('\n');
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`, { flag: 'a' });
  }
  return report;
}

function tail(text, limit = 4000) {
  if (!text) return '';
  return text.length > limit ? `…${text.slice(-limit)}` : text;
}

// `npm` is a shell script on POSIX and a `.cmd` shim on Windows. Running the
// `.cmd` through a shell is exactly the injection surface a scan should reject,
// so npm is never executed through a shell here: when the runner is itself
// started by npm (the documented `npm run qa:*` entry point) the npm CLI is a
// plain JavaScript file and is spawned with this Node binary, which behaves the
// same on every platform. Without that entry point a raw `npm` on Windows is
// refused with an actionable error instead of silently needing `shell: true`.
function resolveInvocation(run) {
  const [command, ...args] = run;
  if (command !== 'npm') return { file: command, args };
  const cli = process.env.npm_execpath;
  if (cli && /\.(c|m)?js$/.test(cli)) {
    return { file: process.execPath, args: [cli, ...args] };
  }
  if (process.platform === 'win32') {
    throw new Error(
      'Refusing to spawn "npm" through a Windows shell. Run the QA plan through npm (`npm run qa:targeted`), which exposes the npm CLI JavaScript path.',
    );
  }
  return { file: command, args };
}

function runStep(step) {
  return new Promise((resolvePromise) => {
    const started = Date.now();
    console.log(`\n=== qa:${mode} → ${describeStep(step)} ===`);
    console.log(`$ ${step.run.join(' ')}`);
    let invocation;
    try {
      invocation = resolveInvocation(step.run);
    } catch (error) {
      resolvePromise({
        id: step.id,
        label: describeStep(step),
        status: 'FAIL',
        durationMs: 0,
        code: null,
        command: step.run.join(' '),
        detail: error.message,
        output: '',
      });
      return;
    }
    const child = spawn(invocation.file, invocation.args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        NODE_ENV: process.env.NODE_ENV || 'test',
        QA_STEP_ID: step.id,
        ...(step.env || {}),
      },
      // No shell, ever: the invocation is a literal executable plus an argv
      // array, so no step can inject shell syntax.
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      stderr += `\nqa: step exceeded its ${Math.round(step.timeoutMs / 60000)} minute budget and was killed.`;
    }, step.timeoutMs || 30 * 60_000);
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      stdout += text;
      process.stdout.write(text);
    });
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderr += text;
      process.stderr.write(text);
    });
    const finish = (exitCode, signal, error) => {
      clearTimeout(timer);
      const killed = signal === 'SIGKILL';
      const status = error ? 'FAIL' : killed ? 'TIMEOUT' : exitCode === 0 ? 'PASS' : 'FAIL';
      resolvePromise({
        id: step.id,
        title: step.title,
        command: step.run.join(' '),
        status,
        exitCode: exitCode ?? null,
        signal: signal ?? null,
        durationMs: Date.now() - started,
        reason: error ? error.message : killed ? 'step exceeded its time budget' : undefined,
        stdoutTail: status === 'PASS' ? undefined : tail(stdout),
        stderrTail: status === 'PASS' ? undefined : tail(stderr),
      });
    };
    child.once('error', (error) => finish(null, null, error));
    child.once('close', (code, signal) => finish(code, signal));
  });
}

const plannedStatuses = [];
for (const step of steps) {
  const missing = missingPrerequisite(step, buildsInThisRun && step.id !== 'build');
  plannedStatuses.push({ step, missing });
}

if (hasFlag('dry-run')) {
  let blockedInPreview = 0;
  for (const { step, missing } of plannedStatuses) {
    const state = !missing
      ? 'RUN'
      : step.id === 'build'
        ? 'RUN'
        : strict
          ? 'BLOCKED'
          : 'SKIPPED';
    if (state === 'BLOCKED') blockedInPreview += 1;
    console.log(`${state.padEnd(8)} ${describeStep(step)}${missing ? ` — missing ${missing}` : ''}`);
  }
  // A strict preview doubles as a configuration check: blocked prerequisites
  // must fail it, exactly as the real strict run would.
  process.exit(blockedInPreview ? 1 : 0);
}

for (const { step, missing } of plannedStatuses) {
  if (missing && step.id !== 'build') {
    const blockedStep = strict && step.id !== 'build';
    const result = {
      id: step.id,
      title: step.title,
      command: step.run.join(' '),
      status: blockedStep ? 'BLOCKED' : 'SKIPPED',
      durationMs: 0,
      reason: `missing prerequisite: ${missing}`,
    };
    results.push(result);
    if (blockedStep) blocked += 1;
    console.warn(`${blockedStep ? 'BLOCKED' : 'SKIPPED'} ${describeStep(step)} — missing ${missing}`);
    if (blockedStep && failFast) break;
    continue;
  }
  const result = await runStep(step);
  results.push(result);
  if (result.status !== 'PASS') failed += 1;
  console.log(`${result.status === 'PASS' ? 'ok' : 'FAIL'} ${result.id} (${(result.durationMs / 1000).toFixed(1)}s)`);
  if (result.status !== 'PASS' && failFast) break;
}

const notRun = steps
  .map((step) => step.id)
  .filter((id) => !results.some((result) => result.id === id));
for (const id of notRun) {
  results.push({ id, status: 'SKIPPED', durationMs: 0, reason: 'not run (fail-fast)' });
}

const finalStatus = failed || blocked ? 'FAIL' : 'PASS';
const report = writeReport(finalStatus);

const passed = report.counts.PASS || 0;
const skipped = report.counts.SKIPPED || 0;
console.log(
  `\nQA ${mode}: ${finalStatus} — ${passed} passed, ${failed} failed, ${skipped} skipped, ${blocked} blocked (${(report.durationMs / 1000).toFixed(1)}s)`,
);
if (report.counts.SKIPPED) {
  for (const result of report.steps.filter((entry) => entry.status === 'SKIPPED')) {
    console.log(`  SKIP ${result.id} — ${result.reason}`);
  }
}
if (finalStatus !== 'PASS') process.exitCode = 1;
