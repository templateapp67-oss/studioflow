import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import dotenv from 'dotenv';
import {
  EXPECTED_PRODUCTION_SUPABASE_URL,
  inspectEnvFileVar,
  parseDotenvEntries,
  prepareVercelProductionEnv,
  upsertDotenvVar,
} from './prepare-vercel-production-env.mjs';

const TOKEN_SENTINEL = 'vercel_token_sentinel_do_not_leak_918273';
const SERVICE_KEY_SENTINEL = 'sb_secret_service_role_sentinel_do_not_leak_554433';
const RESEND_SENTINEL = 're_secret_resend_sentinel_do_not_leak_776655';
const MALFORMED_47_CHAR_URL = 'https://zilwgiuiygqqardzutxi.supabase.co broken';
assert.equal(MALFORMED_47_CHAR_URL.length, 47, 'test fixture reproduces exact 47-char production diagnostic');

// 1. Render is the active production target; retain offline Vercel recovery-tool tests.
const workflow = readFileSync('.github/workflows/production.yml', 'utf8').replace(/\r\n?/g, '\n');
const deploySection = workflow.split('\n  deploy:\n')[1];
assert(deploySection, 'Missing production deploy job');
assert(deploySection.includes('name: Deploy to Render'));
assert(deploySection.includes('runs-on: ubuntu-latest'));
assert(deploySection.includes('node scripts/deploy-render-production.mjs'));
assert(deploySection.includes('RENDER_API_KEY: ${{ secrets.RENDER_API_KEY }}'));
assert(deploySection.includes("needs.migrate.outputs.supabase_configured == 'true'"));
assert(!/VERCEL_TOKEN|vercel@|deploy-production\.ps1/.test(deploySection),
  'Active production workflow must not call Vercel');
assert(deploySection.includes('node scripts/verify-live-seo-http.mjs'));
const renderDeploy = readFileSync('scripts/deploy-render-production.mjs', 'utf8');
assert(renderDeploy.includes("assert.equal(service.branch, 'main'"));
assert(renderDeploy.includes("assert.equal(service.autoDeployTrigger, 'off'"));
assert(renderDeploy.includes('assert.equal(body.commit, sha'));

// Archived PowerShell tooling remains independently tested for recovery.
const powershellDeploy = readFileSync('scripts/deploy-production.ps1', 'utf8').replace(/\r\n?/g, '\n');
assert(powershellDeploy.includes(`$expectedSupabaseUrl = '${EXPECTED_PRODUCTION_SUPABASE_URL}'`),
  'PowerShell deployment must pin the canonical NEXORA Production Supabase URL.');
assert(powershellDeploy.includes("Join-Path $root 'scripts/prepare-vercel-production-env.mjs'"),
  'PowerShell deployment must run the strict local Production env normalizer.');
assert(powershellDeploy.includes("Join-Path $root 'scripts/verify-live-seo-http.mjs'"),
  'PowerShell deployment must run live Production SEO verification.');
assert(powershellDeploy.includes("'--archive=tgz'") &&
  powershellDeploy.includes("'--prebuilt'") &&
  powershellDeploy.includes("'--prod'"),
  'PowerShell production deploy must use prebuilt tgz archive upload to Production.');
assert(powershellDeploy.includes("'icacls.exe'") &&
  powershellDeploy.includes("'/inheritance:r'"),
  'PowerShell deployment must restrict Windows ACLs on the pulled production env file.');
assert(powershellDeploy.includes("$env:VITE_SUPABASE_URL = $expectedSupabaseUrl"),
  'PowerShell build must explicitly pin VITE_SUPABASE_URL.');
assert(!powershellDeploy.includes('api.vercel.com/v10/projects/'),
  'PowerShell deployment must not call the separately permissioned Vercel Project Environment API.');
assert(
  !deploySection.includes('Persist reviewed Production Supabase URL in Vercel project settings') &&
    !deploySection.includes('api.vercel.com/v10/projects/') &&
    !deploySection.includes('Warn when saved Vercel URL could not be verified'),
  'Production workflow must not make an unnecessary Vercel Environment API write or warn after a known 403.',
);
assert(
  !powershellDeploy.includes('ATTEMPT_VERCEL_REMOTE_ENV_REPAIR=1') &&
    !deploySection.includes('decrypt=true'),
  'Production PowerShell deployment must not require Vercel environment decrypt permissions.',
);
const helperCodeLines = readFileSync('scripts/prepare-vercel-production-env.mjs', 'utf8')
  .split(/\r?\n/)
  .filter((line) => !line.trimStart().startsWith('//'))
  .join('\n');
assert(
  !helperCodeLines.includes('decrypt=true'),
  'prepare-vercel-production-env.mjs must not request decrypt=true from Vercel API',
);

// 2. Lossless parser & rewriter unit invariants.
{
  const multilineCrLf = [
    '# Created by Vercel CLI',
    `SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"`,
    'VITE_SUPABASE_URL="https://zilwgiuiygqqardzutxi.supabase.co',
    'extra-line-inside-quotes"',
    `RESEND_API_KEY="${RESEND_SENTINEL}"`,
    '',
  ].join('\r\n');

  const entries = parseDotenvEntries(multilineCrLf);
  assert.equal(entries.map((e) => e.raw).join(''), multilineCrLf, 'parser must preserve raw input byte-for-byte');
  const rewritten = upsertDotenvVar(multilineCrLf, 'VITE_SUPABASE_URL', EXPECTED_PRODUCTION_SUPABASE_URL);
  assert(rewritten.includes('\r\n'), 'rewriter must preserve CRLF line endings');
  assert(!rewritten.includes('extra-line-inside-quotes'), 'multiline value continuation line must be completely removed');
  assert(rewritten.includes(`SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"`), 'unrelated secrets stay intact');
  assert(rewritten.includes(`RESEND_API_KEY="${RESEND_SENTINEL}"`), 'trailing secrets stay intact');
  const parsed = inspectEnvFileVar(rewritten);
  assert.equal(parsed.matches.length, 1);
  assert.equal(parsed.matches[0].value, EXPECTED_PRODUCTION_SUPABASE_URL);

  // Verify real dotenv@17 parses the rewritten file cleanly and preserves all unrelated secrets.
  const dotenvParsed = dotenv.parse(rewritten);
  assert.equal(dotenvParsed.VITE_SUPABASE_URL, EXPECTED_PRODUCTION_SUPABASE_URL);
  assert.equal(dotenvParsed.SUPABASE_SERVICE_ROLE_KEY, SERVICE_KEY_SENTINEL);
  assert.equal(dotenvParsed.RESEND_API_KEY, RESEND_SENTINEL);

  // UTF-8 BOM on line 1 and backtick-quoted multiline values must also normalize cleanly.
  const bomAndBacktick = `\uFEFFVITE_SUPABASE_URL=\`https://zilwgiuiygqqardzutxi.supabase.co\nline2\`\nRESEND_API_KEY="${RESEND_SENTINEL}"\n`;
  const rewrittenBom = upsertDotenvVar(bomAndBacktick, 'VITE_SUPABASE_URL', EXPECTED_PRODUCTION_SUPABASE_URL);
  assert(!rewrittenBom.includes('line2'), 'backtick multiline continuation must be removed');
  assert.equal(inspectEnvFileVar(rewrittenBom).matches.length, 1);
  const dotenvBom = dotenv.parse(rewrittenBom);
  assert.equal(dotenvBom.VITE_SUPABASE_URL, EXPECTED_PRODUCTION_SUPABASE_URL);
  assert.equal(dotenvBom.RESEND_API_KEY, RESEND_SENTINEL);
}

const tempRoot = mkdtempSync(join(tmpdir(), 'studioflow-vercel-env-'));

try {
  const assertNoSecrets = (messages) => {
    const combined = messages.join('\n');
    for (const secret of [TOKEN_SENTINEL, SERVICE_KEY_SENTINEL, RESEND_SENTINEL, MALFORMED_47_CHAR_URL]) {
      assert(!combined.includes(secret), `logs must never contain secret/raw env value (${secret.slice(0, 12)}...)`);
    }
  };

  // 3. Fast path: already-valid pulled env file makes zero Vercel API calls.
  {
    const envFile = join(tempRoot, 'already-valid.env');
    const original = [
      '# Created by Vercel CLI',
      `SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"`,
      `VITE_SUPABASE_URL="${EXPECTED_PRODUCTION_SUPABASE_URL}"`,
      '',
    ].join('\n');
    writeFileSync(envFile, original, 'utf8');

    let fetchCalls = 0;
    const logs = [];
    const warnings = [];
    const result = await prepareVercelProductionEnv({
      envFile,
      token: TOKEN_SENTINEL,
      projectId: 'prj_test',
      teamId: 'team_test',
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error('should not call Vercel API when file is already valid');
      },
      log: (m) => logs.push(m),
      warn: (m) => warnings.push(m),
    });
    assert.equal(result.status, 'already-valid');
    assert.equal(fetchCalls, 0, 'must not call Vercel API when VITE_SUPABASE_URL is already canonical');
    assert.equal(warnings.length, 0);
    assert.equal(readFileSync(envFile, 'utf8'), original);
    assertNoSecrets([...logs, ...warnings]);
  }

  // 4. Default CI mode: malformed 47-char URL normalizes locally with ZERO Vercel API calls and 0o600 permissions.
  {
    const envFile = join(tempRoot, 'default-local-only.env');
    writeFileSync(
      envFile,
      [
        '# Created by Vercel CLI',
        `SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"`,
        `VITE_SUPABASE_URL="${MALFORMED_47_CHAR_URL}"`,
        `RESEND_API_KEY="${RESEND_SENTINEL}"`,
        '',
      ].join('\n'),
      { encoding: 'utf8', mode: 0o644 },
    );

    let fetchCalls = 0;
    const logs = [];
    const warnings = [];
    const result = await prepareVercelProductionEnv({
      envFile,
      token: TOKEN_SENTINEL,
      projectId: 'prj_studioflow',
      teamId: 'team_studioflow',
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error('default CI mode must not call forbidden Vercel project-env REST endpoints');
      },
      log: (m) => logs.push(m),
      warn: (m) => warnings.push(m),
    });

    assert.equal(result.status, 'local-normalized');
    assert.equal(result.remoteUpdated, false);
    assert.equal(result.remoteReason, 'skipped-by-default');
    assert.equal(fetchCalls, 0, 'default mode makes zero Vercel env API calls');
    assert.equal(warnings.length, 0, 'default mode emits no noisy warning on every deploy');
    if (process.platform !== 'win32') {
      assert.equal(statSync(envFile).mode & 0o777, 0o600, 'rewritten production env file must enforce 0o600 permissions');
    }

    const updated = readFileSync(envFile, 'utf8');
    const parsed = inspectEnvFileVar(updated);
    assert.equal(parsed.matches.length, 1);
    assert.equal(parsed.matches[0].value, EXPECTED_PRODUCTION_SUPABASE_URL);
    const dotenvUpdated = dotenv.parse(updated);
    assert.equal(dotenvUpdated.VITE_SUPABASE_URL, EXPECTED_PRODUCTION_SUPABASE_URL);
    assert.equal(dotenvUpdated.SUPABASE_SERVICE_ROLE_KEY, SERVICE_KEY_SENTINEL);
    assert.equal(dotenvUpdated.RESEND_API_KEY, RESEND_SENTINEL);
    assertNoSecrets([...logs, ...warnings]);
  }

  // 4a. Opt-in remote repair with Vercel API 403 forbidden gracefully falls back to local normalization.
  {
    const envFile = join(tempRoot, 'forbidden-403.env');
    writeFileSync(
      envFile,
      [
        '# Created by Vercel CLI',
        `SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"`,
        `VITE_SUPABASE_URL="${MALFORMED_47_CHAR_URL}"`,
        `RESEND_API_KEY="${RESEND_SENTINEL}"`,
        '',
      ].join('\n'),
      'utf8',
    );

    const requestedUrls = [];
    const logs = [];
    const warnings = [];
    const result = await prepareVercelProductionEnv({
      envFile,
      token: TOKEN_SENTINEL,
      projectId: 'prj_studioflow',
      teamId: 'team_studioflow',
      attemptRemoteRepair: true,
      fetchImpl: async (url) => {
        requestedUrls.push(String(url));
        return new Response(
          JSON.stringify({ error: { code: 'forbidden', message: 'Not authorized' } }),
          { status: 403, headers: { 'content-type': 'application/json' } },
        );
      },
      log: (m) => logs.push(m),
      warn: (m) => warnings.push(m),
    });

    assert.equal(result.status, 'local-normalized');
    assert.equal(result.remoteUpdated, false);
    assert.equal(result.remoteReason, 'unauthorized');
    assert.equal(requestedUrls.length, 1);
    assert(!requestedUrls[0].includes('decrypt=true'), 'must not request decrypt=true');
    assert.equal(warnings.length, 1);
    assert(warnings[0].includes('HTTP 403'), 'warning must surface non-secret API status');
    assert(warnings[0].includes('Vercel Dashboard'), 'warning must explain permanent Dashboard remediation');

    const updated = readFileSync(envFile, 'utf8');
    const parsed = inspectEnvFileVar(updated);
    assert.equal(parsed.matches.length, 1);
    assert.equal(parsed.matches[0].value, EXPECTED_PRODUCTION_SUPABASE_URL);
    assert(updated.includes(`SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"`));
    assert(updated.includes(`RESEND_API_KEY="${RESEND_SENTINEL}"`));
    const dotenvUpdated = dotenv.parse(updated);
    assert.equal(dotenvUpdated.VITE_SUPABASE_URL, EXPECTED_PRODUCTION_SUPABASE_URL);
    assert.equal(dotenvUpdated.SUPABASE_SERVICE_ROLE_KEY, SERVICE_KEY_SENTINEL);
    assert.equal(dotenvUpdated.RESEND_API_KEY, RESEND_SENTINEL);
    assertNoSecrets([...logs, ...warnings]);
  }

  // 4b. Reflected credentials in Vercel error payload are scrubbed before warning output.
  {
    const envFile = join(tempRoot, 'scrubbed-error.env');
    writeFileSync(envFile, `VITE_SUPABASE_URL="${MALFORMED_47_CHAR_URL}"\n`, 'utf8');
    const warnings = [];
    await prepareVercelProductionEnv({
      envFile,
      token: TOKEN_SENTINEL,
      projectId: 'prj_secret_proj_999',
      teamId: 'team_secret_org_888',
      attemptRemoteRepair: true,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 'forbidden',
              message: `Denied for prj_secret_proj_999 in team_secret_org_888 with ${TOKEN_SENTINEL}`,
            },
          }),
          { status: 403 },
        ),
      log: () => {},
      warn: (m) => warnings.push(m),
    });
    assert.equal(warnings.length, 1);
    assert(!warnings[0].includes(TOKEN_SENTINEL), 'reflected token must be redacted');
    assert(!warnings[0].includes('prj_secret_proj_999'), 'reflected projectId must be redacted');
    assert(!warnings[0].includes('team_secret_org_888'), 'reflected teamId must be redacted');
    assert(warnings[0].includes('HTTP 403'), 'report status without printing the remote payload');
  }

  // 5. Missing, [SENSITIVE], and duplicate VITE_SUPABASE_URL entries all normalize cleanly on 403.
  for (const [label, content] of [
    ['missing', `SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"\n`],
    ['missing-no-newline', `SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"`],
    ['sensitive', `SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"\nVITE_SUPABASE_URL="[SENSITIVE]"\n`],
    [
      'duplicate',
      `VITE_SUPABASE_URL="${MALFORMED_47_CHAR_URL}"\nSUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"\nVITE_SUPABASE_URL="https://wrong.supabase.co"\n`,
    ],
  ]) {
    const envFile = join(tempRoot, `case-${label}.env`);
    writeFileSync(envFile, content, 'utf8');
    const result = await prepareVercelProductionEnv({
      envFile,
      token: TOKEN_SENTINEL,
      projectId: 'prj_studioflow',
      teamId: 'team_studioflow',
      fetchImpl: async () => new Response('{"error":{"code":"forbidden","message":"Not authorized"}}', { status: 403 }),
      log: () => {},
      warn: () => {},
    });
    assert.equal(result.status, 'local-normalized', `${label} should normalize locally`);
    const finalText = readFileSync(envFile, 'utf8');
    const parsed = inspectEnvFileVar(finalText);
    assert.equal(parsed.matches.length, 1, `${label} must result in exactly one VITE_SUPABASE_URL`);
    assert.equal(parsed.matches[0].value, EXPECTED_PRODUCTION_SUPABASE_URL);
    assert(finalText.includes(`SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"`), `${label} must preserve unrelated keys`);
  }

  // Opt-in remote repair must never write when a listing is malformed,
  // cyclic, or exceeds its page bound; local normalization remains available.
  for (const kind of ['malformed', 'cycle', 'truncated']) {
    const envFile = join(tempRoot, `incomplete-${kind}.env`);
    writeFileSync(envFile, 'VITE_SUPABASE_URL="[SENSITIVE]"\n');
    let calls = 0;
    const warnings = [];
    const result = await prepareVercelProductionEnv({
      envFile, token: TOKEN_SENTINEL, projectId: 'prj_test', teamId: 'team_test', attemptRemoteRepair: true,
      fetchImpl: async (_url, init = {}) => {
        assert.equal(init.method || 'GET', 'GET', 'incomplete list must never be followed by a remote write');
        calls++;
        const body = kind === 'malformed' ? {} : { envs: [], pagination: { next: kind === 'cycle' ? (calls % 2 ? 1 : 2) : calls } };
        return new Response(JSON.stringify(body), { status: 200 });
      },
      pullImpl: () => { throw new Error('must not pull after incomplete list'); },
      log: () => {}, warn: message => warnings.push(message),
    });
    assert.equal(result.remoteReason, 'incomplete-remote-list');
    assert.equal(result.remoteUpdated, false);
    assert.equal(result.status, 'local-normalized');
    assert.equal(calls, kind === 'malformed' ? 1 : kind === 'cycle' ? 3 : 10);
    assert.equal(inspectEnvFileVar(readFileSync(envFile, 'utf8')).matches[0].value, EXPECTED_PRODUCTION_SUPABASE_URL);
    assert.equal(warnings.length, 1);
    assertNoSecrets(warnings);
  }

  // 6. Opt-in remote API success (PATCH existing record + vercel pull refresh).
  {
    const envFile = join(tempRoot, 'remote-patch.env');
    writeFileSync(
      envFile,
      `SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"\nVITE_SUPABASE_URL="${MALFORMED_47_CHAR_URL}"\n`,
      'utf8',
    );
    const calls = [];
    let pullCount = 0;
    const result = await prepareVercelProductionEnv({
      envFile,
      token: TOKEN_SENTINEL,
      projectId: 'prj_studioflow',
      teamId: 'team_studioflow',
      attemptRemoteRepair: true,
      fetchImpl: async (url, init = {}) => {
        calls.push({ url: String(url), method: init.method || 'GET', body: init.body || null });
        if ((init.method || 'GET') === 'GET') {
          return new Response(
            JSON.stringify({
              envs: [
                { id: 'env_preview', key: 'VITE_SUPABASE_URL', target: ['preview'] },
                { id: 'env_prod_123', key: 'VITE_SUPABASE_URL', target: ['production'] },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ id: 'env_prod_123', value: EXPECTED_PRODUCTION_SUPABASE_URL }), { status: 200 });
      },
      pullImpl: () => {
        pullCount += 1;
        writeFileSync(
          envFile,
          `SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"\nVITE_SUPABASE_URL="${EXPECTED_PRODUCTION_SUPABASE_URL}"\n`,
          'utf8',
        );
      },
      log: () => {},
      warn: () => {
        throw new Error('successful remote repair should not warn');
      },
    });
    assert.equal(result.status, 'remote-repaired');
    assert.equal(result.remoteUpdated, true);
    assert.equal(pullCount, 1);
    assert.equal(calls.length, 2);
    assert(calls[0].url.includes('/v10/projects/prj_studioflow/env?limit=100&teamId=team_studioflow'));
    assert(!calls[0].url.includes('decrypt=true'));
    assert.equal(calls[1].method, 'PATCH');
    assert(calls[1].url.includes('/v9/projects/prj_studioflow/env/env_prod_123?teamId=team_studioflow'));
    assert.deepEqual(JSON.parse(calls[1].body), { value: EXPECTED_PRODUCTION_SUPABASE_URL });
  }

  // 7. Opt-in remote API succeeds, but Vercel still marks variable Sensitive so vercel pull writes [SENSITIVE].
  {
    const envFile = join(tempRoot, 'remote-still-sensitive.env');
    writeFileSync(envFile, `VITE_SUPABASE_URL="[SENSITIVE]"\n`, 'utf8');
    const warnings = [];
    const result = await prepareVercelProductionEnv({
      envFile,
      token: TOKEN_SENTINEL,
      projectId: 'prj_studioflow',
      teamId: 'team_studioflow',
      attemptRemoteRepair: true,
      fetchImpl: async (_url, init = {}) => {
        if ((init.method || 'GET') === 'GET') {
          return new Response(JSON.stringify({ envs: [] }), { status: 200 });
        }
        assert.equal(init.method, 'POST');
        assert.deepEqual(JSON.parse(init.body), {
          key: 'VITE_SUPABASE_URL',
          value: EXPECTED_PRODUCTION_SUPABASE_URL,
          type: 'plain',
          target: ['production'],
        });
        return new Response(JSON.stringify({ created: { id: 'env_new' } }), { status: 200 });
      },
      pullImpl: () => {
        writeFileSync(envFile, `VITE_SUPABASE_URL="[SENSITIVE]"\n`, 'utf8');
      },
      log: () => {},
      warn: (m) => warnings.push(m),
    });
    assert.equal(result.status, 'local-normalized');
    assert.equal(result.remoteUpdated, true);
    assert.equal(warnings.length, 1);
    assert.equal(inspectEnvFileVar(readFileSync(envFile, 'utf8')).matches[0].value, EXPECTED_PRODUCTION_SUPABASE_URL);
  }

  // 8. Fail closed when .vercel/.env.production.local does not exist.
  await assert.rejects(
    () => prepareVercelProductionEnv({ envFile: join(tempRoot, 'nonexistent.env') }),
    /was not found/,
  );

  // A corrupt quote must never absorb or silently remove another env entry.
  for (const [label, content] of [
    ['unclosed-double', `VITE_SUPABASE_URL="broken\nSUPABASE_SERVICE_ROLE_KEY=${SERVICE_KEY_SENTINEL}\n`],
    ['unclosed-single', `VITE_SUPABASE_URL='broken\nSUPABASE_SERVICE_ROLE_KEY=${SERVICE_KEY_SENTINEL}\n`],
    ['unclosed-backtick', `VITE_SUPABASE_URL=\`broken\nSUPABASE_SERVICE_ROLE_KEY=${SERVICE_KEY_SENTINEL}\n`],
    ['ambiguous-multiline', `VITE_SUPABASE_URL="broken\nSUPABASE_SERVICE_ROLE_KEY=${SERVICE_KEY_SENTINEL}\n"\n`],
    ['accidental-close', `VITE_SUPABASE_URL="broken\nSUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"\n`],
  ]) {
    const envFile = join(tempRoot, `${label}.env`);
    writeFileSync(envFile, content, 'utf8');
    await assert.rejects(() => prepareVercelProductionEnv({ envFile, log: () => {} }), (error) => {
      assert.match(error.message, /refusing to modify/);
      assert(!error.message.includes(SERVICE_KEY_SENTINEL));
      return true;
    });
    assert.equal(readFileSync(envFile, 'utf8'), content, `${label} must leave the file unchanged`);
  }

  // A failed refresh may partially overwrite the file; never normalize or build it.
  {
    const envFile = join(tempRoot, 'failed-refresh.env');
    writeFileSync(envFile, 'VITE_SUPABASE_URL="[SENSITIVE]"\n', 'utf8');
    const partial = `VITE_SUPABASE_URL="[SENSITIVE]"\nSUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"\n`;
    await assert.rejects(() => prepareVercelProductionEnv({
      envFile,
      token: TOKEN_SENTINEL,
      projectId: 'prj_test',
      teamId: 'team_test',
      attemptRemoteRepair: true,
      fetchImpl: async (_url, init = {}) => new Response(
        JSON.stringify((init.method || 'GET') === 'GET' ? { envs: [] } : { created: {} }),
        { status: 200 },
      ),
      pullImpl: () => {
        writeFileSync(envFile, partial, 'utf8');
        throw new Error(`failure containing ${TOKEN_SENTINEL} and ${SERVICE_KEY_SENTINEL}`);
      },
      log: () => {},
      warn: () => {},
    }), (error) => {
      assert.match(error.message, /refresh failed.*refusing to build/);
      assert(!error.message.includes(TOKEN_SENTINEL));
      assert(!error.message.includes(SERVICE_KEY_SENTINEL));
      return true;
    });
    assert.equal(readFileSync(envFile, 'utf8'), partial, 'failed refresh must not normalize partial output');
  }

  // 9. End-to-end CLI execution against a local mock HTTP server returning 403 (opt-in remote repair mode).
  const server = http.createServer((_req, res) => {
    res.writeHead(403, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'forbidden', message: 'Not authorized' } }));
  });
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  try {
    const address = server.address();
    assert(address && typeof address === 'object');
    const cliEnvFile = join(tempRoot, 'cli-403.env');
    writeFileSync(
      cliEnvFile,
      `SUPABASE_SERVICE_ROLE_KEY="${SERVICE_KEY_SENTINEL}"\nVITE_SUPABASE_URL="${MALFORMED_47_CHAR_URL}"\n`,
      'utf8',
    );
    const cliResult = await new Promise((resolveRun, rejectRun) => {
      const child = spawn(process.execPath, ['scripts/prepare-vercel-production-env.mjs'], {
        env: {
          ...process.env,
          VERCEL_PRODUCTION_ENV_FILE: cliEnvFile,
          VERCEL_API_BASE_URL: `http://127.0.0.1:${address.port}`,
          ATTEMPT_VERCEL_REMOTE_ENV_REPAIR: '1',
          VERCEL_TOKEN: TOKEN_SENTINEL,
          VERCEL_PROJECT_ID: 'prj_cli_test',
          VERCEL_ORG_ID: 'team_cli_test',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.once('error', rejectRun);
      child.once('close', (status) => resolveRun({ status, stdout, stderr }));
    });
    assert.equal(cliResult.status, 0, `CLI exited ${cliResult.status}: ${cliResult.stdout}\n${cliResult.stderr}`);
    assert(cliResult.stdout.includes('::warning::'), 'CLI must emit GitHub Actions warning on 403 fallback');
    assertNoSecrets([cliResult.stdout, cliResult.stderr]);
    const finalParsed = inspectEnvFileVar(readFileSync(cliEnvFile, 'utf8'));
    assert.equal(finalParsed.matches.length, 1);
    assert.equal(finalParsed.matches[0].value, EXPECTED_PRODUCTION_SUPABASE_URL);
  } finally {
    await new Promise((resolveClose) => server.close(resolveClose));
  }
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}

console.log(
  'PASS: production Vercel env preparation verified across already-valid fast path, 403 unauthorized fallback, multiline/duplicate/missing/[SENSITIVE] normalization, remote PATCH/POST refresh, secret redaction, and CLI execution.',
);
