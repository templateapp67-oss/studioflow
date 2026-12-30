import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './verify-cloudflare-node-dependencies.mjs';
import './verify-cloudflare-asset-redirects.mjs';

const previewWorkflow = readFileSync('.github/workflows/cloudflare-preview.yml', 'utf8');
const productionAudit = readFileSync('.github/workflows/cloudflare-production-audit.yml', 'utf8');
const production = readFileSync('.github/workflows/production.yml', 'utf8');
const workerConfig = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
const workerEntry = readFileSync('worker/index.ts', 'utf8');
const nodeEntry = readFileSync('server-entry.ts', 'utf8');
const workerAssets = readFileSync('server/workerAssets.ts', 'utf8');
const server = readFileSync('server.ts', 'utf8');
const storefront = readFileSync('api/storefront.ts', 'utf8');
const packageJson = JSON.parse(readFileSync('package.json', 'utf8'));
const phase08 = readFileSync('.github/workflows/phase08-production-verification.yml', 'utf8');
const ciWorkflow = readFileSync('.github/workflows/ci.yml', 'utf8');
const workerSmoke = readFileSync('scripts/cloudflare-worker-smoke.mjs', 'utf8');
const wranglerVersion = workerSmoke.match(/const WRANGLER_VERSION = '([^']+)'/)?.[1];
assert.ok(wranglerVersion, 'local Worker smoke must pin an explicit Wrangler version');
const bookingAudit = readFileSync('scripts/verify-booking-preview-browser.mjs', 'utf8');
const migrationHistory = readFileSync('scripts/verify-supabase-migration-history.mjs', 'utf8');
const productionParity = readFileSync('scripts/verify-production-schema-parity.mjs', 'utf8');
const productionParitySelftest = readFileSync('scripts/verify-production-schema-parity-selftest.mjs', 'utf8');
const databaseTarget = readFileSync('scripts/lib/supabaseDatabaseTarget.mjs', 'utf8');

assert.match(previewWorkflow, /^name: Cloudflare Preview CI/m);
assert.match(previewWorkflow, /pull_request:\s*\n\s*branches: \[main\]/);
assert.match(previewWorkflow, /^  local_browser:\s*\n\s*name: Cloudflare exact-commit local browser and health\s*\n\s*#/m);
assert.match(previewWorkflow, /PREVIEW_URL: http:\/\/127\.0\.0\.1:4179/);
assert.match(previewWorkflow, /test "\$\(git rev-parse HEAD\)" = "\$GITHUB_SHA"/);
assert.match(previewWorkflow, /STUDIOFLOW_BOOKING_BROWSER_LOCAL: '1'/);
assert.match(previewWorkflow, /scripts\/verify-booking-preview-browser\.mjs/);
const customerSmokeStep = previewWorkflow.match(/- name: Verify built customer entry on desktop and mobile\n([\s\S]*?)(?=\n      - name:)/)?.[1];
assert.ok(customerSmokeStep, 'Cloudflare CI must have a dedicated customer built-entry step');
assert.match(customerSmokeStep, /steps\.local_health\.outcome == 'success'/);
assert.match(customerSmokeStep, /steps\.browsers\.outcome == 'success'/);
assert.match(customerSmokeStep, /run: node scripts\/customer-built-entry-smoke\.mjs/);
assert.ok(previewWorkflow.indexOf('id: local_health') < previewWorkflow.indexOf('- name: Verify built customer entry on desktop and mobile'));
assert.ok(previewWorkflow.indexOf('id: browsers') < previewWorkflow.indexOf('- name: Verify built customer entry on desktop and mobile'));
const customerSmoke = readFileSync('scripts/customer-built-entry-smoke.mjs', 'utf8');
assert.match(customerSmoke, /name: 'desktop'/);
assert.match(customerSmoke, /name: 'mobile'/);
assert.match(customerSmoke, /tab=bookings&booking=/);
assert.match(customerSmoke, /customer-app\?site=example-salon/);

assert.doesNotMatch(previewWorkflow, /https:\/\/nexorasalon\.online/);
assert.match(previewWorkflow, /name: Build and validate Cloudflare Worker bundle without deployment/);
assert.match(previewWorkflow, /npm run build:cloudflare/);
assert.ok(previewWorkflow.includes('wrangler@' + wranglerVersion + ' deploy --dry-run --config wrangler.jsonc'),
  'Cloudflare preview dry-run must use the exact Wrangler release validated by the local Worker smoke');
assert.match(previewWorkflow, /Node-only development dependencies leaked into the Worker bundle/);
assert.match(previewWorkflow, /name: Start the Cloudflare Worker locally and verify health/);
assert.ok(previewWorkflow.includes('wrangler@' + wranglerVersion + ' dev --local'),
  'Cloudflare preview Worker runtime must use the exact Wrangler release validated by the local Worker smoke');
assert.ok(previewWorkflow.includes('name: Verify subscription receipt, checkout and cancellation browser journey'));
assert.ok(previewWorkflow.includes('node scripts/verify-nexora-subscription-browser-e2e.mjs'));
assert.ok(previewWorkflow.includes('NEXORA_BROWSER_EVIDENCE_PATH: test-results/qa/nexora-subscription-browser-e2e.json'));
assert.match(previewWorkflow, /--local-protocol https/);
assert.match(previewWorkflow, /NODE_EXTRA_CA_CERTS/);
assert.match(previewWorkflow, /https:\/\/127\.0\.0\.1:4180/);
assert.doesNotMatch(previewWorkflow, /NODE_TLS_REJECT_UNAUTHORIZED|--insecure/);
assert.match(previewWorkflow, /Worker health must identify the exact PR commit/);
assert.match(previewWorkflow, /Worker ASSETS binding/);
assert.match(previewWorkflow, /\/staff\/accept\?token=worker-smoke-fixture/);
assert.match(previewWorkflow, /\/staff\/login/);
assert.match(previewWorkflow, /\/notifications/);
assert.match(previewWorkflow, /redirect: 'manual'/);

assert.match(productionAudit, /^name: Cloudflare Worker Production Audit/m);
assert.match(productionAudit, /^on:\s*\n\s{2}workflow_run:\s*\n\s{4}workflows: \[Production\]/m);
assert.match(productionAudit, /Deploy to Cloudflare Workers/);
assert.match(productionAudit, /Deploy reviewed commit to Cloudflare Workers/);
assert.match(productionAudit, /scripts\/cloudflare-worker-health\.mjs/);
assert.match(productionAudit, /scripts\/audit-cloudflare-live\.mjs/);
assert.match(productionAudit, /STUDIOFLOW_CLOUDFLARE_AUDIT: '1'/);
assert.match(bookingAudit, /STUDIOFLOW_CLOUDFLARE_AUDIT === '1'/, 'production booking audit must explicitly opt in for the Cloudflare domain');
assert.match(productionAudit, /EXPECTED_CLOUDFLARE_SHA/);
const auditActions = [...productionAudit.matchAll(/^\s*-?\s*uses: ([^\n]+)$/gm)].map(([, uses]) => uses);
assert.ok(auditActions.length > 0);
for (const uses of auditActions) {
  assert.match(uses, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/,
    'privileged audit actions must be pinned to immutable SHAs');
}

assert.match(production, /^  deploy:\s*\n\s+name: Deploy to Cloudflare Workers/m);
assert.match(production, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/);
assert.match(production, /npm run build:cloudflare/);
assert.ok(production.includes('wrangler@' + wranglerVersion + ' deploy --config wrangler.jsonc'),
  'production deployment must use the exact Wrangler release validated by the local Worker smoke');
assert.ok(ciWorkflow.includes('wrangler@' + wranglerVersion + ' --version'),
  'CI must precache the same Wrangler release before its offline Worker smoke');
assert.match(production, /STUDIOFLOW_GIT_COMMIT:\$\{GITHUB_SHA\}/);
assert.match(production, /scripts\/cloudflare-worker-health\.mjs/);
assert.doesNotMatch(production, /RENDER_API_KEY|RENDER_SERVICE_ID|Deploy to Render|deploy-render-production\.mjs/,
  'production must no longer invoke or require the retired Render deploy target');

assert.equal(workerConfig.name, 'nexora-studioflow-production');
assert.equal(workerConfig.main, 'worker/index.ts');
assert.equal(workerConfig.account_id, '2ec215d6b5fb4e8286982971f4390afb');
assert.equal(workerConfig.assets.binding, 'ASSETS');
assert.equal(workerConfig.assets.run_worker_first, true);
assert.equal(workerConfig.assets.not_found_handling, 'none');
assert.equal(workerConfig.assets.html_handling, 'none');
assert.deepEqual(workerConfig.routes.map(route => [route.pattern, route.custom_domain]), [
  ['nexorasalon.online', true],
  ['www.nexorasalon.online', true],
]);
assert.equal(workerConfig.workers_dev, false);
assert.match(workerConfig.compatibility_date || '', /^\d{4}-\d{2}-\d{2}$/,
  'Cloudflare compatibility date must be an explicit ISO date');
assert.ok(workerConfig.compatibility_date >= '2025-09-01',
  'Cloudflare Node HTTP server compatibility must be available');
assert.ok(workerConfig.compatibility_flags?.includes('nodejs_compat'),
  'Cloudflare Worker uses the Node compatibility APIs required by httpServerHandler');
assert.match(workerEntry, /import \{ httpServerHandler \} from 'cloudflare:node'/,
  'Worker entry uses the supported Cloudflare Node HTTP server adapter');
assert.ok(!Object.hasOwn(workerConfig, 'limits'), 'Free plan must not request a paid CPU override');
assert.equal(workerConfig.vars.STUDIOFLOW_RUNTIME_TARGET, 'cloudflare');
assert.equal(workerConfig.vars.KHUSHI_DOGRAH_LIVE_ENABLED, '1', 'reviewed production release must explicitly enable the live Builder bridge');
assert.equal(workerConfig.vars.SUPABASE_URL, 'https://zilwgiuiygqqardzutxi.supabase.co');

assert.match(workerEntry, /httpServerHandler/);
assert.match(workerEntry, /configureStorefrontRenderer/);
assert.match(workerEntry, /startServer\(\{ port, assets: env\.ASSETS, khushiLiveStore: khushiNamespace \? durableLiveStore\(khushiNamespace\) : undefined \}\)/);
assert.match(workerEntry, /KHUSHI_LIVE_SESSIONS/);
assert.ok(workerConfig.durable_objects?.bindings?.some(binding => binding.name === 'KHUSHI_LIVE_SESSIONS' && binding.class_name === 'KhushiLiveSession'), 'live Builder store must be bound to the isolated Durable Object');
assert.ok(workerConfig.migrations?.some(migration => migration.new_sqlite_classes?.includes('KhushiLiveSession')), 'live Builder store requires the SQLite Durable Object migration');
assert.match(workerAssets, /binding\.fetch\.bind\(binding\)/);
assert.match(workerAssets, /workerSendFileMiddleware/);
assert.match(workerAssets, /req\.path === '\/' \? '\/index\.html'/, 'root route must map to the actual static index asset when HTML canonicalization is disabled');
assert.match(server, /export async function startServer\(options: ServerStartOptions = \{\}\)/);
assert.match(server, /options\.port === undefined \? process\.argv\.indexOf\('--port'\) : -1/, 'Worker-supplied port must avoid Node CLI argv parsing');
assert.doesNotMatch(server, /^import (?!type\b).*from ['"]vite['"];$/m, 'Vite must not be a runtime production Worker dependency');
assert.doesNotMatch(server, /\bimport\(['"]vite['"]\)/, 'Worker-shared server must not dynamically import Vite');
assert.doesNotMatch(workerEntry, /server-entry|createDevServer|from ['"]vite['"]/);
assert.match(nodeEntry, /await import\('vite'\)/, 'Only the Node entry point loads Vite');
assert.match(server, /const isProduction = Boolean\(options\.assets\) \|\| process\.env\.NODE_ENV === "production"/, 'a Worker always uses the production path even when Wrangler dev sets NODE_ENV');
assert.match(server, /if \(!isProduction\) \{[\s\S]*?await options\.createDevServer\(/);
assert.match(server, /workerAssetsMiddleware\(options\.assets\)/);
assert.match(server, /httpServer\.listen\(PORT, \(\) => \{/);
assert.match(server, /if \(!options\.assets\) installProcessGuards\(\)/, 'Worker isolates must not use Node process exit guards');
assert.match(server, /process\.env\.STUDIOFLOW_GIT_COMMIT/);
assert.doesNotMatch(server, /STUDIOFLOW_RENDER_PREVIEW|RENDER_GIT_COMMIT/);
assert.doesNotMatch(server, /^startServer\(\);$/m, 'Node startup must be explicit so the Worker can create its own server');
assert.match(storefront, /export function configureStorefrontRenderer/);
assert.match(packageJson.scripts.build, /server-entry\.ts/);
assert.match(packageJson.scripts['build:cloudflare'], /prepare-cloudflare-assets\.mjs/);

assert.match(migrationHistory, /pending_owner_review_count=/);
assert.ok(production.includes('SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}'));
assert.ok(production.includes('SUPABASE_DB_PASSWORD: ${{ secrets.SUPABASE_DB_PASSWORD }}'));
assert.ok(!production.includes('secrets.SUPABASE_DB_URL'));
assert.ok(production.includes('name: Verify production schema, RLS, RPC and relation parity (read-only)'));
assert.ok(production.includes('node scripts/verify-production-schema-parity.mjs --discover-pooler'));
assert.match(productionParity, /SUPABASE_EXPECTED_PROJECT_REF/);
assert.match(productionParity, /validateSupabaseDatabaseTarget/);
assert.ok(databaseTarget.includes('.pooler'));
assert.ok(databaseTarget.includes('supabase'), 'shared target validator explicitly scopes the pooler to Supabase');
assert.ok(databaseTarget.includes('target.username === `postgres.${expectedProjectRef}`'));
const stagingTarget = readFileSync('scripts/staging-target.mjs', 'utf8');
assert.match(stagingTarget, /validateSupabaseDatabaseTarget/);
assert.match(databaseTarget, /5432/);
assert.ok(databaseTarget.includes("target.port && target.port !== '5432'"));
assert.match(productionParity, /rejectUnauthorized: true/);
assert.match(databaseTarget, /\^\[a-z0-9\]\{20\}\$/, 'shared validator enforces a 20-character alphanumeric project reference');
assert.doesNotMatch(productionParity, /sslmode=\(disable\|no-verify\)|ssl=false/);
assert.match(productionParity, /default_transaction_read_only=on/);
assert.match(productionParity, /connectionTimeoutMillis: 15_000/);
assert.match(productionParity, /statement_timeout: 30_000/);
assert.ok(productionParitySelftest.includes('attacker.example'));
assert.match(productionParitySelftest, /sessionPooler/);
assert.match(productionParitySelftest, /6543/);
assert.match(productionParitySelftest, /must-never-appear-in-logs/);

assert.match(phase08, /verify_only\) ;;/);
assert.doesNotMatch(phase08, /supabase db push --remote=/);
assert.doesNotMatch(phase08, /supabase functions deploy/);
assert.match(production, /Block production apply while owner-review migrations remain/);
assert.match(production, /PENDING_OWNER_REVIEW_VERSIONS/);
console.log('PASS: StudioFlow production deploy targets Cloudflare Workers, uses exact-SHA health/browser audits, keeps Supabase migration gates intact, and no longer deploys to Render.');
