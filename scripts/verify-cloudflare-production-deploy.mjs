import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync('.github/workflows/production.yml', 'utf8').replace(/\r\n?/g, '\n');
const deploy = workflow.split('\n  deploy:\n')[1];
assert(deploy, 'Production workflow must define the deploy job');
assert.match(deploy, /^    name: Deploy to Cloudflare Workers$/m);
assert.match(deploy, /^    runs-on: ubuntu-latest$/m);
assert.match(deploy, /github\.ref == 'refs\/heads\/main'/);
assert.match(deploy, /needs\.ci\.result == 'success'/);
assert.match(deploy, /needs\.changes\.result == 'success'/);
assert.match(deploy, /needs\.migrate\.outputs\.supabase_configured == 'true'/);
assert.match(deploy, /needs\.migrate\.outputs\.pending_migrations == '0'/);
assert.match(deploy, /name: production\n      url: https:\/\/nexorasalon\.online/);
assert.match(deploy, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/);
assert.match(deploy, /npm run build:cloudflare/);
assert.match(deploy, /name: Deploy reviewed commit to Cloudflare Workers/);
assert.match(deploy, /npx --yes wrangler@4\.153\.0 deploy --config wrangler\.jsonc --var "STUDIOFLOW_GIT_COMMIT:\$\{GITHUB_SHA\}"/);
assert.match(deploy, /name: Verify exact production Worker commit and health/);
assert.match(deploy, /PREVIEW_URL: https:\/\/nexorasalon\.online/);
assert.match(deploy, /EXPECTED_CLOUDFLARE_SHA: \$\{\{ github\.sha \}\}/);
assert.match(deploy, /node scripts\/cloudflare-worker-health\.mjs/);
assert.match(deploy, /node scripts\/verify-live-seo-http\.mjs/);
assert.match(deploy, /name: Publish Production Live SEO Check Run summary/);
assert.doesNotMatch(deploy, /VERCEL_|\bvercel(?:\.com|\s+(?:build|deploy|pull))|deploy-production\.ps1/i,
  'the active production deploy job must never invoke Vercel or the retired PowerShell deployment');

const auditWorkflow = readFileSync('.github/workflows/cloudflare-production-audit.yml', 'utf8');
assert(auditWorkflow.includes("job.name === 'Deploy to Cloudflare Workers'"),
  'the post-deploy audit must inspect the Cloudflare Production job');
assert(auditWorkflow.includes("step.name === 'Deploy reviewed commit to Cloudflare Workers'"),
  'the post-deploy audit must be bound to the exact Cloudflare deploy step');

const worker = readFileSync('worker/index.ts', 'utf8');
assert.match(worker, /STUDIOFLOW_GIT_COMMIT/);
assert.match(worker, /status: result\.ok \? 'ok' : 'error'/);
assert.match(worker, /commit: workerCommit \|\| null/);
assert.match(worker, /X-NEXORA-Worker-Audit/);

const nodeServer = readFileSync('server.ts', 'utf8');
assert.match(nodeServer, /status:\s*["']ok["']/);
assert.match(nodeServer, /process\.env\.STUDIOFLOW_GIT_COMMIT/);

const health = readFileSync('scripts/cloudflare-worker-health.mjs', 'utf8');
assert.match(health, /health\.status !== 'ok'/);
assert.match(health, /health\.commit !== expectedCommit/);

const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
assert.equal(config.name, 'nexora-studioflow-production');
assert.equal(config.vars.STUDIOFLOW_RUNTIME_TARGET, 'cloudflare');
assert.deepEqual(config.routes.map(route => route.pattern), [
  'nexorasalon.online',
  'www.nexorasalon.online',
]);

console.log('PASS: guarded Cloudflare production deploy, secret scope, exact-commit health, SEO and post-deploy audit contract.');
