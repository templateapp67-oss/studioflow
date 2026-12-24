import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './verify-cloudflare-node-dependencies.mjs';
import './verify-cloudflare-asset-redirects.mjs';

const ciWorkflow = readFileSync('.github/workflows/ci.yml', 'utf8');
const previewWorkflow = readFileSync('.github/workflows/render-preview.yml', 'utf8');
const productionAudit = readFileSync('.github/workflows/render-production-audit.yml', 'utf8');
const production = readFileSync('.github/workflows/production.yml', 'utf8');
const workerConfig = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
const workerEntry = readFileSync('worker/index.ts', 'utf8');
const nodeEntry = readFileSync('server-entry.ts', 'utf8');
const workerAssets = readFileSync('server/workerAssets.ts', 'utf8');
const server = readFileSync('server.ts', 'utf8');
const storefront = readFileSync('api/storefront.ts', 'utf8');
const packageJson = JSON.parse(readFileSync('package.json', 'utf8'));
const phase08 = readFileSync('.github/workflows/phase08-production-verification.yml', 'utf8');
const bookingAudit = readFileSync('scripts/verify-booking-preview-browser.mjs', 'utf8');
const migrationHistory = readFileSync('scripts/verify-supabase-migration-history.mjs', 'utf8');

assert.match(previewWorkflow, /^name: Render Preview CI/m);
assert.match(previewWorkflow, /pull_request:\s*\n\s*branches: \[main, fix\/render-auth-verification\]/);
assert.match(previewWorkflow, /^  local_browser:\s*\n\s*name: Render exact-commit local browser and health\s*\n\s*#/m);
assert.match(previewWorkflow, /PREVIEW_URL: http:\/\/127\.0\.0\.1:4179/);
assert.match(previewWorkflow, /stabilization\/\*\*/);
assert.doesNotMatch(ciWorkflow, /\$\{\{\s*vars\.VITE_SUPABASE_(?:URL|ANON_KEY|PUBLISHABLE_KEY)\s*\}\}/);
assert.doesNotMatch(previewWorkflow, /\$\{\{\s*vars\.VITE_SUPABASE_(?:URL|ANON_KEY|PUBLISHABLE_KEY)\s*\}\}/);
assert.match(ciWorkflow, /studioflow-preview\.invalid/);
assert.match(previewWorkflow, /studioflow-preview\.invalid/);
assert.match(previewWorkflow, /SUPABASE_URL:https:\/\/studioflow-preview\.invalid/);
assert.match(previewWorkflow, /test "\$\(git rev-parse HEAD\)" = "\$GITHUB_SHA"/);
assert.match(previewWorkflow, /STUDIOFLOW_BOOKING_BROWSER_LOCAL: '1'/);
assert.match(previewWorkflow, /scripts\/verify-booking-preview-browser\.mjs/);
assert.doesNotMatch(previewWorkflow, /https:\/\/nexorasalon\.online/);
assert.match(previewWorkflow, /name: Build and validate Cloudflare Worker bundle without deployment/);
assert.match(previewWorkflow, /npm run build:cloudflare/);
assert.match(previewWorkflow, /wrangler@4\.44\.0 deploy --dry-run --config wrangler\.jsonc/);
assert.match(previewWorkflow, /Node-only development dependencies leaked into the Worker bundle/);
assert.match(previewWorkflow, /name: Start the Cloudflare Worker locally and verify health/);
assert.match(previewWorkflow, /wrangler@4\.44\.0 dev --local/);
assert.match(previewWorkflow, /--config wrangler\\.local-audit\\.jsonc/);
const localAuditWorkerConfig = JSON.parse(readFileSync('wrangler.local-audit.jsonc', 'utf8'));
assert.equal(localAuditWorkerConfig.name, 'nexora-studioflow-local-audit');
assert.equal(localAuditWorkerConfig.workers_dev, true);
assert.equal(localAuditWorkerConfig.routes, undefined, 'local Worker smoke must not infer a production route origin');
assert.equal(localAuditWorkerConfig.vars.SUPABASE_URL, 'https://studioflow-preview.invalid');
assert.equal(localAuditWorkerConfig.vars.VITE_SUPABASE_URL, 'https://studioflow-preview.invalid');
assert.equal(workerConfig.vars.SUPABASE_URL, 'https://zilwgiuiygqqardzutxi.supabase.co',
  'production Worker config must remain unchanged by the local audit fixture');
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
assert.ok(productionAudit.includes("CLOUDFLARE_AUDIT_SHA: ${{ needs.classify-release.outputs.head_sha }}"));
assert.match(productionAudit, /listWorkflowRuns/);
assert.match(productionAudit, /latest successful Production deployment/);
assert.match(productionAudit, /if: \$\{\{ always\(\) \}\}/);
assert.match(productionAudit, /needs\.live\.result/);
assert.match(productionAudit, /verified_worker_sha/);
assert.match(productionAudit, /evaluateCloudflareAuditCompletion/);
const auditActions = [...productionAudit.matchAll(/^\s*-?\s*uses: ([^\n]+)$/gm)].map(([, uses]) => uses);
assert.ok(auditActions.length > 0);
for (const uses of auditActions) {
  assert.match(uses, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/,
    'privileged audit actions must be pinned to immutable SHAs');
}

assert.match(production, /^  deploy:\s*\n\s+name: Deploy to Cloudflare Workers/m);
assert.match(production, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/);
assert.match(production, /npm run build:cloudflare/);
assert.match(production, /wrangler@4\.44\.0 deploy/);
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
assert.ok(!Object.hasOwn(workerConfig, 'limits'), 'Free plan must not request a paid CPU override');
assert.equal(workerConfig.vars.STUDIOFLOW_RUNTIME_TARGET, 'cloudflare');
assert.equal(workerConfig.vars.SUPABASE_URL, 'https://zilwgiuiygqqardzutxi.supabase.co');

assert.match(workerEntry, /httpServerHandler/);
assert.match(workerEntry, /configureStorefrontRenderer/);
assert.match(workerEntry, /startServer\(\{ port, assets: env\.ASSETS \}\)/);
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
assert.match(server, /STUDIOFLOW_GIT_COMMIT \|\| process\.env\.RENDER_GIT_COMMIT/);
assert.doesNotMatch(server, /^startServer\(\);$/m, 'Node startup must be explicit so the Worker can create its own server');
assert.match(storefront, /export function configureStorefrontRenderer/);
assert.match(packageJson.scripts.build, /server-entry\.ts/);
assert.match(packageJson.scripts['build:cloudflare'], /prepare-cloudflare-assets\.mjs/);

assert.match(migrationHistory, /pending_owner_review_count=/);
assert.match(phase08, /verify_only\) ;;/);
assert.doesNotMatch(phase08, /supabase db push --remote=/);
assert.doesNotMatch(phase08, /supabase functions deploy/);
assert.match(production, /Block production apply while owner-review migrations remain/);
assert.match(production, /PENDING_OWNER_REVIEW_VERSIONS/);
console.log('PASS: StudioFlow production deploy targets Cloudflare Workers, uses exact-SHA health/browser audits, keeps Supabase migration gates intact, and no longer deploys to Render.');
