import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { classifyPreviewDeployError } from './classify-preview-deploy-error.mjs';
import { countRuntimeLogRecords } from './summarize-preview-runtime-logs.mjs';

const workflows = Object.fromEntries(['production', 'preview', 'ci', 'cloudflare-production-audit'].map((name) => [
  name, readFileSync(`.github/workflows/${name}.yml`, 'utf8').replace(/\r\n?/g, '\n'),
]));
const allWorkflowFiles = readdirSync('.github/workflows')
  .filter((file) => /\.ya?ml$/i.test(file));

const retiredRenderWorkflowPaths = [
  '.github/workflows/render-preview.yml',
  '.github/workflows/render-bun.yml',
  '.github/workflows/render-production-audit.yml',
];
const verificationScripts = readdirSync('scripts')
  .filter((file) => file.endsWith('.mjs') && file !== 'verify-workflow-release-safety.mjs');
const staleWorkflowReferences = verificationScripts.flatMap((file) => {
  const source = readFileSync(`scripts/${file}`, 'utf8');
  return retiredRenderWorkflowPaths
    .filter((retiredPath) => source.includes(retiredPath))
    .map((retiredPath) => `${file}: ${retiredPath}`);
});
assert.deepEqual(staleWorkflowReferences, [],
  'verification scripts must not reference retired Render workflow paths');
/**
 * Duplicate mapping keys inside one YAML mapping. YAML silently keeps the last
 * one, which is how `.github/workflows/preview.yml` carried two
 * `continue-on-error` keys on the same job and turned a condition into dead
 * config. This is a line-oriented detector, deliberately dependency-free: it
 * only needs to be right about workflow files, and the suite fails closed on any
 * duplicate it finds.
 */
export function duplicateMappingKeys(source) {
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n');
  const stack = [];
  const duplicates = [];
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    const indent = raw.match(/^\s*/)[0].length;
    const body = raw.slice(indent);
    const listItem = body.match(/^-\s+(.*)$/);
    const content = listItem ? listItem[1] : body;
    const keyMatch = content.match(/^("?[A-Za-z0-9_.$/{}-]+"?)\s*:(\s|$)/);
    if (!keyMatch) continue;
    const key = keyMatch[1];
    const mappingIndent = listItem ? indent + 2 : indent;
    // A list item opens a fresh mapping: drop everything at or below it so keys
    // never leak from one step/job into the next.
    while (stack.length && (listItem ? stack[stack.length - 1].indent >= mappingIndent : stack[stack.length - 1].indent > mappingIndent)) {
      stack.pop();
    }
    let frame = stack[stack.length - 1];
    if (!frame || frame.indent < mappingIndent) {
      frame = { indent: mappingIndent, keys: new Set() };
      stack.push(frame);
    }
    if (frame.keys.has(key)) {
      duplicates.push({ line: index + 1, key, text: raw.trim().slice(0, 80) });
    } else {
      frame.keys.add(key);
    }
  }
  return duplicates;
}

const deprecatedNode20Refs = [
  /^actions\/upload-artifact@v[1-6]$/,
  /^actions\/checkout@v[1-4]$/,
  /^actions\/setup-node@v[1-4]$/,
  /^actions\/setup-java@v[1-4]$/,
  /^android-actions\/setup-android@v[1-3]$/,
  /^actions\/cache(?:\/(?:restore|save))?@v[1-4]$/,
  /^gitleaks\/gitleaks-action@v[1-2]$/,
  /^actions\/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02$/,
  /^gitleaks\/gitleaks-action@ff98106e4c7b2bc287b24eaf42907196329070c7$/,
];
for (const file of allWorkflowFiles) {
  const source = readFileSync('.github/workflows/' + file, 'utf8').replace(/\r\n?/g, '\n');
  const refs = [...source.matchAll(/^\s*(?:-\s*)?uses:\s*['"]?([^'"\s#]+)/gmi)].map((match) => match[1]);
  const outdated = refs.filter((ref) => deprecatedNode20Refs.some((pattern) => pattern.test(ref)));
  assert.deepEqual(outdated, [], file + ': Node 20-only action references are not allowed: ' + outdated.join(', '));
  const duplicates = duplicateMappingKeys(source);
  assert.deepEqual(
    duplicates,
    [],
    file + ': duplicate mapping keys (the last value silently wins): '
      + duplicates.map((entry) => `line ${entry.line} "${entry.key}"`).join(', '),
  );
}

// The detector has to be able to fail, otherwise the check above proves nothing.
assert.equal(
  duplicateMappingKeys('jobs:\n  preview:\n    continue-on-error: true\n    continue-on-error: false\n').length,
  1,
  'duplicate mapping keys are detected',
);
assert.deepEqual(
  duplicateMappingKeys('jobs:\n  a:\n    - name: one\n      run: x\n    - name: two\n      run: y\n'),
  [],
  'the same key in two list items is not a duplicate',
);
const storefrontSource = readFileSync('api/storefront.ts', 'utf8').replace(/\r\n?/g, '\n');
const workerEntrySource = readFileSync('worker/index.ts', 'utf8').replace(/\r\n?/g, '\n');

// Node SSR retains its process-env + loopback fallback. Cloudflare Worker SSR
// uses its explicit Worker binding instead, because process.env and the bridged
// Host header are not trusted inputs for selecting synthetic storefront data.
assert.match(
  storefrontSource,
  /const localAuditRequest = workerLocalAudit \|\| \(!workerPublicLookup\s*&& process\.env\.STUDIOFLOW_LOCAL_AUDIT === '1'\s*&& \(hostname === 'localhost' \|\| hostname === '127\.0\.0\.1'\)\);/,
  'local SSR fixtures require the explicit Worker binding or a Node-only local-audit flag with a loopback host',
);
assert.match(
  storefrontSource,
  /if \(workerLocalAudit\) throw new Error\('Live database requests are disabled during Worker local audit\.'\);/,
  'Worker local-audit mode must refuse live public-storefront database requests',
);
assert.match(
  workerEntrySource,
  /const localAudit = String\(\(env as typeof env & \{ STUDIOFLOW_LOCAL_AUDIT\?: string \| number \}\)\.STUDIOFLOW_LOCAL_AUDIT \?\? ''\) === '1';/,
  'Worker local-audit mode must come from its explicit binding, not process.env',
);
assert.match(
  workerEntrySource,
  /configureWorkerPublicStorefrontLookup\(fetch, localAudit\);/,
  'Worker startup must pass its explicit local-audit binding to the storefront lookup guard',
);
assert.match(
  workerEntrySource,
  /if \(localAudit && url\.hostname !== '127\.0\.0\.1' && url\.hostname !== 'localhost'\)/,
  'Worker synthetic SSR is restricted to loopback request URLs',
);
assert.match(
  workerEntrySource,
  /if \(url\.pathname !== '\/api\/health' \|\| !\['GET', 'HEAD'\]\.includes\(request\.method\)\) return response;/,
  'Worker audit confirmation is limited to the health endpoint',
);
assert.match(
  workerEntrySource,
  /if \(localAudit\) responseHeaders\.set\('X-NEXORA-Worker-Audit', 'local'\);/,
  'Worker health must positively identify isolated local-audit mode before storefront probes',
);
const workerSmokeSource = readFileSync('scripts/cloudflare-worker-smoke.mjs', 'utf8');
assert(
  workerSmokeSource.includes("WRANGLER_VERSION = '4.153.0'"),
  'the QA-owned local Worker smoke uses a Wrangler version supporting route-origin opt-out',
);
assert.match(
  workerSmokeSource,
  /--infer-origin-from-routes=false/,
  'local Worker smoke disables production-route origin inference',
);
assert.match(
  workerSmokeSource,
  /--ip', HOST/,
  'local Worker smoke binds only to loopback',
);
const previewHostGuard = storefrontSource.match(/const scopedPreviewHost = ([^;]+);/)?.[1] || '';
assert(
  previewHostGuard.startsWith('/^studioflow-')
    && previewHostGuard.includes('[a-z0-9-]+')
    && previewHostGuard.includes('templateapp67-oss-projects')
    && previewHostGuard.includes('vercel')
    && previewHostGuard.endsWith('test(hostname)'),
  'hosted SSR fixtures are restricted to the scoped StudioFlow Vercel Preview domain',
);
assert.match(
  storefrontSource,
  /const previewAuditRequest = process\.env\.VERCEL === '1'\s*&& process\.env\.VERCEL_ENV === 'preview'\s*&& scopedPreviewHost\s*&& pageUrl\.searchParams\.get\('__studioflow_ssr_fixture'\) === '1';/,
  'hosted SSR fixtures require Vercel Preview runtime plus an explicit non-production test flag',
);
const syntheticStorefrontLookup = storefrontSource.split('if (syntheticAuditRequest) {')[1]?.split('\n  } else {')[0] || '';
assert(syntheticStorefrontLookup.includes("'local-fixture'") && syntheticStorefrontLookup.includes("'preview-fixture'"),
  'local and hosted Preview fixtures identify their source');
assert(syntheticStorefrontLookup.includes('nexora-ssr-preview-published-fixture'),
  'local and hosted Preview audits share one deterministic published salon fixture');
assert(!syntheticStorefrontLookup.includes('getSupabaseClient'),
  'synthetic SSR fixture paths must not initialize or query hosted Supabase');
const remoteStorefrontLookup = storefrontSource.split('if (syntheticAuditRequest) {')[1]?.split('\n  } else {')[1] || '';
assert(remoteStorefrontLookup.includes('getSupabaseClient()') && remoteStorefrontLookup.includes(".from('public_salon_websites')"),
  'ordinary non-audit SSR continues to use the existing public-only storefront view');
const sitemapSource = readFileSync('server/sitemap.ts', 'utf8').replace(/\r\n?/g, '\n');
assert.match(
  sitemapSource,
  /const localAuditRequest = process\.env\.STUDIOFLOW_LOCAL_AUDIT === '1'\s*&& \(hostname === 'localhost' \|\| hostname === '127\.0\.0\.1'\);/,
  'local sitemap fixtures require both the explicit local-audit flag and a loopback request host',
);
const sitemapHandlerSource = sitemapSource.split('export async function sitemapHandler')[1] || '';
assert(sitemapHandlerSource.includes('sitemapXml(canonicalOrigin(NEXORA_PUBLIC_ORIGIN), [])'),
  'local SEO audits produce the canonical marketing/template sitemap fixture');
assert(sitemapHandlerSource.includes(': await generateSitemap()'),
  'non-local sitemap requests retain the production published-site catalogue behavior');
const cloudflarePreviewWorkflow = readFileSync('.github/workflows/cloudflare-preview.yml', 'utf8').replace(/\r\n?/g, '\n');
const cloudflareLocalServerStart = cloudflarePreviewWorkflow
  .split('- name: Start exact-commit local app and verify health\n')[1]
  ?.split('\n      - name:')[0] || '';
assert(cloudflareLocalServerStart.includes("STUDIOFLOW_LOCAL_AUDIT: '1'"),
  'Cloudflare local loopback server must use synthetic SSR fixtures rather than the production published-site catalogue');
const interactionAuditSource = readFileSync('scripts/verify-nexora-interaction-responsiveness.mjs', 'utf8');
assert(interactionAuditSource.includes("const syntheticSupabaseReads = [];")
  && interactionAuditSource.includes("const unexpectedSupabaseRequests = [];"),
  'interaction audit must report fixture-backed Supabase reads and unexpected reads separately');
assert(interactionAuditSource.includes("if (method === 'GET' && requestUrl.pathname.startsWith('/rest/v1/'))"),
  'interaction audit public REST GETs must be fixture-backed');
assert(interactionAuditSource.includes("'/rest/v1/rpc/studioflow_owner_signup_name_availability'"),
  'owner signup name availability must use its synthetic RPC fixture');
assert(interactionAuditSource.includes("assert.deepEqual(unexpectedSupabaseRequests, []"),
  'interaction audit must fail when any unrecognized Supabase request is attempted');
const sitemapPreviewGuard = readFileSync('server/sitemap.ts', 'utf8').replace(/\r\n?/g, '\n');
assert.match(
  sitemapPreviewGuard,
  /const previewAuditRequest = process\.env\.VERCEL === '1'\s*&& process\.env\.VERCEL_ENV === 'preview'\s*&& scopedPreviewHost\s*&& requestUrl\.searchParams\.get\('__studioflow_sitemap_fixture'\) === '1';/,
  'hosted Preview sitemap fixture requires Vercel preview runtime, scoped hostname and an explicit test flag',
);
assert(sitemapPreviewGuard.includes("res.setHeader('X-NEXORA-Sitemap-Source', localAuditRequest ? 'local-fixture' : previewAuditRequest ? 'preview-fixture' : 'published-catalogue')"),
  'sitemap responses identify local, Preview and published-catalogue data sources');
const liveSeoSource = readFileSync('scripts/verify-live-seo-http.mjs', 'utf8');
assert(liveSeoSource.includes("const previewAudit = !localAudit && isScopedStudioflowPreviewHost"),
  'SEO HTTP verification distinguishes scoped Vercel Preview from production');
assert(liveSeoSource.includes("'/sitemap.xml?__studioflow_sitemap_fixture=1'"),
  'Vercel Preview SEO calls only the synthetic sitemap route');
assert(liveSeoSource.includes("assert.equal(sitemapSource, 'preview-fixture'"),
  'Preview SEO fails unless the sitemap confirms its fixture source');
assert(liveSeoSource.includes("assert.equal(siteUrls.length, 0, 'isolated local/Preview sitemap fixtures must not include live published-site slugs')"),
  'local and Preview sitemap audits cannot silently include production salon slugs');
const previewBrowserSource = readFileSync('scripts/verify-preview-browser-e2e.mjs', 'utf8');
assert(previewBrowserSource.includes("assert.ok(localAudit, 'offline-origin-only browser audits require the local SSR fixture guard')"),
  'offline browser mode must require the explicit local SSR fixture guard');
assert(previewBrowserSource.includes("const expectedSsrLookup = offlineOriginOnly ? 'local-fixture' : 'preview-fixture'"),
  'offline and hosted Preview E2E must assert the appropriate fixture source');
assert(previewBrowserSource.includes("assert.deepEqual(report.unexpectedSupabaseRequests, []"),
  'the browser audit must fail on any unmocked Supabase request');
assert(previewBrowserSource.includes("report.existingApiProbe = { skipped: true"),
  'the browser audit must not call the production-backed legacy sitemap endpoint');
assert(!previewBrowserSource.includes('context.request.get(sitemapUrl'),
  'the browser audit has no production sitemap catalogue request');
for (const [name, workflow] of Object.entries(workflows)) {
  const refs = [...workflow.matchAll(/^\s*(?:-\s*)?uses:\s*['"]?actions\/github-script@([^'"\s#]+)/gmi)].map((m) => m[1]);
  assert(refs.every((ref) => ['v8', 'ed597411d8f924073f98dfc5c65a23a2325f34cd'].includes(ref)),
    `${name}: github-script must use the approved v8 reference or immutable v8.0.0 commit`);
  if (name !== 'ci') assert(refs.length > 0, `${name} must retain its github-script reporting steps`);
}
assert.match(workflows['cloudflare-production-audit'], /actions\/github-script@ed597411d8f924073f98dfc5c65a23a2325f34cd # v8\.0\.0/,
  'Cloudflare production audit must pin github-script to an immutable SHA');

assert.equal(classifyPreviewDeployError('Error 429: private token'), 'quota-or-rate-limit');
assert.equal(classifyPreviewDeployError('The maximum number of functions exceeded'), 'function-limit-or-size');
assert.equal(classifyPreviewDeployError('Error 403: forbidden'), 'authorization');
assert.equal(classifyPreviewDeployError('opaque private token'), 'other-or-unknown');
assert.ok(workflows.preview.includes('node scripts/classify-preview-deploy-error.mjs "$deploy_log"'), 'failed Preview deploys publish only a static diagnostic category');

const previewDeploy = workflows.preview.split('- name: Deploy preview\n        id: deploy')[1]?.split('\n      - name:')[0];
assert(previewDeploy && !previewDeploy.includes('continue-on-error: true'), 'a failed Preview deployment must fail its job');
assert(workflows.preview.includes("if: always() && steps.vercel-config.outputs.available == 'true' && steps.project-access.outcome == 'success' && steps.deploy.outcome == 'failure'"), 'deployment failure diagnostics still run');
const projectAccess = workflows.preview.split('- name: Verify existing StudioFlow project access\n')[1]?.split('\n      - ')[0];
assert(projectAccess?.includes('EXPECTED_VERCEL_ORG_ID: team_lw92VsEMuTUQuluXe7q4cVlj'), 'Preview must verify the original Vercel team ID');
assert(projectAccess?.includes('EXPECTED_VERCEL_PROJECT_ID: prj_E328BCYxEy51dc05lW4iJMO2nWTR'), 'Preview must verify the original StudioFlow project ID');
assert(projectAccess?.includes('https://api.vercel.com/v9/projects/$VERCEL_PROJECT_ID?teamId=$VERCEL_ORG_ID'), 'Preview must check API access to the existing Vercel project before pulling settings');
assert(projectAccess?.includes('continue-on-error: true'), 'blocked Vercel account access must not fail the preview workflow');
const previewJob = workflows.preview.split('\n  preview:\n')[1]?.split('\n  browser-e2e:\n')[0] || '';
const vercelGate = "steps.vercel-config.outputs.available == 'true' && steps.project-access.outcome == 'success'";
const vercelSetupNode = previewJob.split('- uses: actions/setup-node@v5  # nosemgrep\n')[1]?.split('\n      - ')[0];
assert(vercelSetupNode?.includes(vercelGate), 'Vercel CLI setup must be skipped when project access is blocked');
for (const name of ['Install locked dependencies', 'Install stable Vercel CLI', 'Pull Vercel environment (preview)', 'Verify linked Vercel project', 'Build preview', 'Deploy preview', 'Comment preview URL on PR', 'Report preview URL in workflow summary']) {
  const block = previewJob.split('- name: ' + name + '\n')[1]?.split('\n      - ')[0];
  assert(block?.includes(vercelGate), name + ' must be gated on successful Vercel project access');
}
const blockedSummary = previewJob.split('- name: Report unavailable Vercel preview access\n')[1]?.split('\n      - ')[0];
assert(blockedSummary?.includes("steps.project-access.outcome == 'failure'"), 'blocked Vercel access must be reported without failing offline checks');
const browserJobHeader = workflows.preview.match(/\n  browser-e2e:\n([\s\S]*?)\n    runs-on:/)?.[1] || '';
assert(browserJobHeader.includes("needs.preview.outputs.preview_url != ''") && browserJobHeader.includes("inputs.preview_url != ''"),
  'Preview browser audits must only run when a fresh or explicitly supplied Preview URL exists');
assert(workflows.preview.indexOf('- name: Capture Vercel runtime logs after failed Preview audits') > workflows.preview.indexOf('- name: Run NEXORA responsive marketing and owner-route browser audit'), 'capture runtime logs after responsive failures too');

for (const name of ['Pull Vercel environment (preview)', 'Build preview', 'Deploy preview']) {
  const block = workflows.preview.split(`- name: ${name}\n`)[1]?.split('\n      - name:')[0];
  for (const variable of ['VERCEL_TOKEN', 'VERCEL_ORG_ID', 'VERCEL_PROJECT_ID']) {
    if (variable === 'VERCEL_ORG_ID') {
      assert(block?.includes('VERCEL_ORG_ID: team_lw92VsEMuTUQuluXe7q4cVlj'),
        `${name} must use the verified StudioFlow team ID`);
    } else {
      assert(block?.includes(variable + ': ${{ secrets.' + variable + ' }}'),
        `${name} must receive ${variable} in its own environment`);
    }
  }
}

assert(!previewDeploy.includes('cat "$deploy_log"'), 'raw deployment output must not reach workflow logs');
const runtimeCapture = workflows.preview.split('- name: Capture Vercel runtime logs after failed Preview audits')[1]?.split('\n      - name:')[0];
assert(runtimeCapture?.includes('>"$runtime_log" 2>"$runtime_error"') && runtimeCapture.includes('node scripts/summarize-preview-runtime-logs.mjs "$runtime_log"'), 'runtime diagnostics must suppress raw stdout and stderr');
assert.equal(countRuntimeLogRecords('[{"message":"private token","url":"https://private.test"}]'), 1);
assert.equal(countRuntimeLogRecords('{"logs":[{"message":"secret"},{}]}'), 2);
assert.equal(countRuntimeLogRecords('{"message":"secret"}\n{"message":"private"}'), 2);
assert.equal(countRuntimeLogRecords('arbitrary private error text'), null);
assert.equal(countRuntimeLogRecords(''), 0);

const production = workflows.production;
const deploy = production.split('\n  deploy:\n')[1];
assert(deploy, 'production deploy job exists');
const migrationStart = production.indexOf('\n  migrate:\n');
const migrationEnd = production.indexOf('\n  deploy_subscription_function:\n', migrationStart + 1);
const migration = migrationStart >= 0 && migrationEnd > migrationStart
  ? production.slice(migrationStart, migrationEnd)
  : '';
assert(migration, 'protected production database validation job exists');
assert(migration.includes('npm ci --omit=dev --ignore-scripts'),
  'production schema parity dependencies are installed without running package scripts');
assert(migration.includes('for name in SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD; do'),
  'production release requires the existing protected token and database password');
assert(!migration.includes('secrets.SUPABASE_DB_URL'), 'production must not require a duplicate hand-encoded password');

const parityStepStart = migration.indexOf('- name: Verify production schema, RLS, RPC and relation parity (read-only)');
const parityStepEnd = migration.indexOf('\n      - name:', parityStepStart + 1);
const parityStep = parityStepStart >= 0
  ? migration.slice(parityStepStart, parityStepEnd > parityStepStart ? parityStepEnd : undefined)
  : '';

assert(parityStep?.includes('SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}'));
assert(parityStep?.includes('SUPABASE_DB_PASSWORD: ${{ secrets.SUPABASE_DB_PASSWORD }}'));
assert(parityStep?.includes('SUPABASE_EXPECTED_PROJECT_REF: ${{ env.REVIEWED_SUPABASE_PROJECT_REF }}'));
assert(parityStep?.includes('node scripts/verify-production-schema-parity.mjs --discover-pooler'));
assert(migration.indexOf('Verify production schema, RLS, RPC and relation parity (read-only)')
  < migration.indexOf('Migration dry-run (remote production database)'),
  'live read-only schema parity must pass before the migration dry-run');
// Cloudflare production deploy must fail closed, verify the exact SHA and retain live SEO checks.
assert(deploy.includes('name: Deploy to Cloudflare Workers'));
assert(!/RENDER_API_KEY|RENDER_SERVICE_ID|deploy-render-production\.mjs|VERCEL_TOKEN|vercel@|deploy-production\.ps1/.test(deploy),
  'Production must not invoke retired Render or Vercel deployment targets');
const tokenGate = deploy.split('- name: Validate Cloudflare deployment credential')[1]?.split('\n      - ')[0];
assert(tokenGate?.includes('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}'));
assert(tokenGate.includes('The Worker was not deployed.'));
assert(!tokenGate.includes('continue-on-error: true'));
const cloudflareBuild = deploy.split('- name: Build Cloudflare Worker and static assets')[1]?.split('\n      - ')[0];
assert(cloudflareBuild?.includes('npm run build:cloudflare'));
const cloudflareDeploy = deploy.split('- name: Deploy reviewed commit to Cloudflare Workers')[1]?.split('\n      - ')[0];
const pinnedWrangler = workerSmokeSource.match(/const WRANGLER_VERSION = '([^']+)'/)?.[1];
assert(pinnedWrangler, 'Cloudflare Worker smoke must pin Wrangler');
assert(cloudflareDeploy?.includes(`wrangler@${pinnedWrangler} deploy --config wrangler.jsonc`),
  'production deploy must use the Wrangler release exercised by the local Worker smoke');
assert(cloudflareDeploy.includes('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}'));
assert(cloudflareDeploy.includes('STUDIOFLOW_GIT_COMMIT'));
assert(!cloudflareDeploy.includes('continue-on-error: true'));
assert(deploy.includes('node scripts/cloudflare-worker-health.mjs'));
assert(deploy.includes('EXPECTED_CLOUDFLARE_SHA: ${{ github.sha }}'));
const seo = deploy.split('- name: Verify production live SEO and HTTP redirects')[1]?.split('\n      - ')[0];
assert(seo?.includes('node scripts/verify-live-seo-http.mjs'));
assert(!seo.includes('continue-on-error: true'));
for (const setting of [
  'LIVE_SEO_URL: https://nexorasalon.online',
  'CHECK_WWW_REDIRECT_URL: https://www.nexorasalon.online',
  "CHECK_HTTP_REDIRECT: '1'",
  "REQUIRE_PUBLISHED_SITES: '1'",
  'SEO_REPORT_PATH: test-results/production-live-seo-report.json',
]) assert(seo.includes(setting), 'Missing production SEO setting: ' + setting);
assert(deploy.includes('- name: Publish Production Live SEO Check Run summary'));
const install = deploy.split('- name: Install locked dependencies')[1]?.split('\n      - ')[0];
assert(install?.includes('npm ci') && !install.includes('continue-on-error: true'));

// The production apply deploys only the currently reviewed general Edge
// allowlist. Phase 08 functions already deployed in production are excluded
// from this generic release path to avoid unnecessary version changes. The
// one-hour reminder is also held back until token configuration and approved
// Meta-template status have been independently verified.
const edgeDeploy = production.split('- name: Deploy reviewed Edge Functions (manual apply_and_deploy only)\n')[1]?.split('\n      - ')[0];
assert(edgeDeploy, 'production Edge Function deploy step exists');
assert(/if:\s*github\.event_name == 'workflow_dispatch' && inputs\.release_mode == 'apply_and_deploy'/.test(edgeDeploy), 'Edge Function deploy runs only in manual apply_and_deploy mode');
for (const fn of ['submit-landing-lead', 'nexora-whatsapp-connect', 'nexora-whatsapp-webhook']) {
  assert(edgeDeploy.includes(fn), `production Edge Function deploy must include ${fn}`);
}
for (const fn of ['studioflow-booking-emails', 'studioflow-email-retry', 'studioflow-payments']) {
  assert(!edgeDeploy.includes(fn), `already-deployed Phase 08 function must be excluded from generic deploy: ${fn}`);
}
assert(!edgeDeploy.includes('studioflow-booking-whatsapp-reminder'),
  'the reminder function must stay excluded until worker-token configuration and approved Meta template status are verified');
assert(!edgeDeploy.includes('continue-on-error: true'), 'production Edge Function deploy must fail the job on error');

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
const redirects = (vercel.redirects || []).filter((r) => r.source === '/(.*)' &&
  r.has?.some((h) => h.type === 'host' && h.value === 'www.nexorasalon.online'));
assert.equal(redirects.length, 1, 'Vercel has one www canonical redirect');
assert.equal(redirects[0].destination, 'https://nexorasalon.online/$1');
assert.equal(redirects[0].permanent, true, 'www redirect is permanent');
// TLS-level HTTP redirects are provided by the deployment platform, not by
// vercel.json; the blocking live check above is the release gate for them.
console.log('PASS: Node 24 action-runtime guard across all workflows; github-script v8 consistency; fatal production steps; Edge Function deploy gate; live SEO/HTTP redirect gate; and Vercel www canonical redirect.');
