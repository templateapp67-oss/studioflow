// Phase 03 quality-coverage plan.
//
// This module is the single source of truth for the `qa:full`, `qa:targeted`
// and `qa:regression` commands. It is imported by two consumers:
//   * scripts/run-qa.mjs              executes a mode, writes JSON evidence.
//   * scripts/verify-qa-plan-coverage.mjs asserts the plan stays complete
//     (every scripts/verify-*.mjs suite is reachable, every referenced file
//     exists, every mode is a subset of `full`).
//
// Steps never carry secrets: `requires` only names environment variables so a
// report can state what was missing without printing a value.
//
// Step shape:
//   id        stable identifier used by --only/--skip and in reports
//   title     human label
//   run       argv array executed without a shell
//   requires  prerequisite tokens: `env:NAME`, `dist`, `node-module:name`,
//             `file:path`, `playwright`
//   optional  missing prerequisites are SKIPPED instead of BLOCKED in strict mode
//   timeoutMs hard kill budget for the child process
//   scripts   scripts/verify-*.mjs files this step executes
//   coversAllVerificationSuites  step runs every verify-*.mjs suite

export const QA_MODES = ['full', 'targeted', 'regression'];

/** Suites intentionally excluded from every automated mode. */
export const EXCLUDED_SUITES = {
  'verify-supabase.mjs':
    'live Supabase integration: needs a separately configured non-production project with email autoconfirm',
};

export const QA_STEPS = {
  'typecheck-lint': {
    id: 'typecheck-lint',
    title: 'Application TypeScript project (tsc --noEmit)',
    run: ['npm', 'run', 'lint'],
    timeoutMs: 20 * 60_000,
  },
  'typecheck-edge': {
    id: 'typecheck-edge',
    title: 'Edge Function TypeScript project (tsconfig.edge.json)',
    run: ['npm', 'run', 'lint:edge'],
    timeoutMs: 15 * 60_000,
  },
  build: {
    id: 'build',
    title: 'Production build (vite + prerender + server bundle + storefront SSR)',
    run: ['npm', 'run', 'build'],
    timeoutMs: 30 * 60_000,
  },
  'verification-suites': {
    id: 'verification-suites',
    title: 'All offline verification suites (scripts/run-all-verifications.mjs)',
    run: ['node', 'scripts/run-all-verifications.mjs'],
    requires: ['dist'],
    timeoutMs: 45 * 60_000,
    coversAllVerificationSuites: true,
  },
  'unit-booking-receipts': {
    id: 'unit-booking-receipts',
    title: 'Booking receipts and subscription webhook verification',
    run: [
      'node', '--import', 'tsx', '--test',
      'tests/bookingReceipts.test.ts',
      'tests/subscriptionWebhookQueue.test.mjs',
      'tests/subscriptionWebhookEndpoint.test.mjs',
    ],
    timeoutMs: 5 * 60_000,
  },
  'unit-platform': {
    id: 'unit-platform',
    title: 'Security center, DNS watch, PDF, database and subscription unit tests',
    run: [
      'node',
      '--test',
      'tests/securityCenter.test.mjs',
      'tests/dnsWatch.test.mjs',
      'tests/reportPdf.test.mjs',
      'tests/database.test.mjs',
      'tests/subscriptionEnvironment.test.mjs',
    ],
    timeoutMs: 5 * 60_000,
  },
  'unit-voice': {
    id: 'unit-voice',
    title: 'Voice session unit tests',
    run: ['node', '--import', 'tsx', '--test', 'tests/voiceSession.test.ts'],
    timeoutMs: 5 * 60_000,
  },
  'unit-phone-receptionist': {
    id: 'unit-phone-receptionist',
    title: 'Phone receptionist unit tests',
    run: ['node', '--import', 'tsx', '--test', 'tests/phoneReceptionist.test.ts'],
    timeoutMs: 5 * 60_000,
  },
  'unit-aarti': {
    id: 'unit-aarti',
    title: 'Aarti Sarvam unit tests',
    run: ['node', '--import', 'tsx', '--test', 'tests/aartiSarvam.test.ts'],
    timeoutMs: 5 * 60_000,
  },
  'qa-plan-coverage': {
    id: 'qa-plan-coverage',
    title: 'QA plan and documentation coverage guard',
    run: ['node', 'scripts/verify-qa-plan-coverage.mjs'],
    scripts: ['scripts/verify-qa-plan-coverage.mjs'],
    timeoutMs: 2 * 60_000,
  },
  'contract-webhook-security': {
    id: 'contract-webhook-security',
    title: 'Provider webhook replay, idempotency and security-header contract',
    run: ['node', 'scripts/verify-webhook-security.mjs'],
    scripts: ['scripts/verify-webhook-security.mjs'],
    timeoutMs: 10 * 60_000,
  },
  'contract-whatsapp-booking': {
    id: 'contract-whatsapp-booking',
    title: 'WhatsApp booking test-mode contract',
    run: ['node', 'scripts/verify-whatsapp-booking-api.mjs'],
    scripts: ['scripts/verify-whatsapp-booking-api.mjs'],
    timeoutMs: 5 * 60_000,
  },
  'provider-webhook-concurrency': {
    id: 'provider-webhook-concurrency',
    title: 'Provider webhook concurrency, duplicate-delivery and reclaim races',
    run: ['node', 'scripts/verify-provider-webhook-concurrency.mjs'],
    scripts: ['scripts/verify-provider-webhook-concurrency.mjs'],
    timeoutMs: 15 * 60_000,
  },
  'provider-webhook-postgres': {
    id: 'provider-webhook-postgres',
    title: 'Provider webhook claims under real parallel PostgreSQL sessions',
    run: ['node', 'scripts/verify-provider-webhook-concurrency.mjs', '--postgres-only'],
    requires: [
      'env:STUDIOFLOW_TEST_POSTGRES_URL',
      'env:STUDIOFLOW_DISPOSABLE_POSTGRES',
      'node-module:pg',
    ],
    scripts: ['scripts/verify-provider-webhook-concurrency.mjs'],
    timeoutMs: 10 * 60_000,
  },
  'postgres-booking-concurrency': {
    id: 'postgres-booking-concurrency',
    title: 'Booking slot concurrency on disposable PostgreSQL',
    run: ['node', 'scripts/verify-postgres-booking-concurrency.mjs'],
    requires: [
      'env:STUDIOFLOW_TEST_POSTGRES_URL',
      'env:STUDIOFLOW_DISPOSABLE_POSTGRES',
      'node-module:pg',
    ],
    scripts: ['scripts/verify-postgres-booking-concurrency.mjs'],
    timeoutMs: 15 * 60_000,
  },
  'browser-cross-engine': {
    id: 'browser-cross-engine',
    title: 'Playwright cross-browser, mobile, accessibility, SEO and performance audit',
    run: ['node', 'scripts/verify-qa-cross-browser.mjs'],
    requires: ['env:PREVIEW_URL', 'playwright'],
    scripts: ['scripts/verify-qa-cross-browser.mjs'],
    timeoutMs: 30 * 60_000,
  },
  'seo-live-http': {
    id: 'seo-live-http',
    title: 'Live HTTP/TLS SEO contract for the audited origin',
    run: ['node', 'scripts/verify-live-seo-http.mjs'],
    requires: ['env:LIVE_SEO_URL'],
    scripts: ['scripts/verify-live-seo-http.mjs'],
    timeoutMs: 10 * 60_000,
  },
  'cloudflare-worker-smoke': {
    id: 'cloudflare-worker-smoke',
    title: 'Cloudflare Worker local SSR loopback, health marker, GET, HEAD and 404 smoke test',
    run: ['node', 'scripts/cloudflare-worker-smoke.mjs'],
    requires: ['dist'],
    scripts: ['scripts/cloudflare-worker-smoke.mjs'],
    timeoutMs: 5 * 60_000,
  },
  'perf-lighthouse': {
    id: 'perf-lighthouse',
    title: 'Lighthouse mobile performance, SEO and robots budgets',
    run: ['node', 'scripts/audit-lighthouse-preview.mjs'],
    requires: ['env:PREVIEW_URL', 'playwright', 'node-module-from-playwright:lighthouse', 'node-module-from-playwright:chrome-launcher'],
    scripts: ['scripts/audit-lighthouse-preview.mjs'],
    timeoutMs: 25 * 60_000,
  },
};

/**
 * Mode definitions. Each entry lists step ids in execution order.
 * `full` must contain every step used by `regression` and `targeted`;
 * scripts/verify-qa-plan-coverage.mjs enforces that.
 */
export const QA_PLANS = {
  // Fast PR feedback: type contracts, unit tests and provider/plan guards.
  targeted: [
    'typecheck-lint',
    'typecheck-edge',
    'unit-booking-receipts',
    'unit-platform',
    'unit-voice',
    'unit-phone-receptionist',
    'unit-aarti',
    'qa-plan-coverage',
    'contract-whatsapp-booking',
    'contract-webhook-security',
    'provider-webhook-concurrency',
    'seo-live-http',
  ],
  // Required pre-merge behaviour: every offline suite plus provider and
  // database concurrency. Browser and live SEO run when configured.
  regression: [
    'typecheck-lint',
    'typecheck-edge',
    'verification-suites',
    'unit-booking-receipts',
    'unit-platform',
    'unit-voice',
    'unit-phone-receptionist',
    'unit-aarti',
    'qa-plan-coverage',
    'contract-whatsapp-booking',
    'provider-webhook-concurrency',
    'provider-webhook-postgres',
    'postgres-booking-concurrency',
    'browser-cross-engine',
    'seo-live-http',
    'cloudflare-worker-smoke',
  ],
  // Everything: build from source, every suite, every browser engine and the
  // Lighthouse budget audit. Used by the scheduled full QA job.
  full: [
    'typecheck-lint',
    'typecheck-edge',
    'build',
    'verification-suites',
    'unit-booking-receipts',
    'unit-platform',
    'unit-voice',
    'unit-phone-receptionist',
    'unit-aarti',
    'qa-plan-coverage',
    'contract-whatsapp-booking',
    'contract-webhook-security',
    'provider-webhook-concurrency',
    'provider-webhook-postgres',
    'postgres-booking-concurrency',
    'browser-cross-engine',
    'seo-live-http',
    'perf-lighthouse',
    'cloudflare-worker-smoke',
  ],
};

/** Verification suites this plan must keep reachable outside `run-all-verifications.mjs`. */
export const STANDALONE_AUDIT_SUITES = [
  'scripts/verify-qa-plan-coverage.mjs',
  'scripts/verify-qa-cross-browser.mjs',
  'scripts/verify-provider-webhook-concurrency.mjs',
  'scripts/verify-webhook-security.mjs',
  'scripts/verify-live-seo-http.mjs',
];

/** Machine-readable report paths used by the runner and by CI uploads. */
export const REPORT_PATHS = {
  aggregate: (mode) => `test-results/qa/${mode}.json`,
  artifactsDir: 'test-results/qa',
};

export function stepsForMode(mode) {
  const ids = QA_PLANS[mode];
  if (!ids) throw new Error(`Unknown QA mode "${mode}"; expected one of ${QA_MODES.join(', ')}.`);
  return ids.map((id) => {
    const step = QA_STEPS[id];
    if (!step) throw new Error(`QA plan references unknown step "${id}".`);
    return step;
  });
}

export function describeStep(step) {
  return `${step.id}: ${step.title}`;
}

/** Documented reason the live Supabase integration is not part of any mode. */
export const EXCLUDED_SUITE_POLICY =
  'No automated mode covers live Supabase integration; it stays an explicit manual release gate.';
