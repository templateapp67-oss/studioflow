// Hosted preview migration evidence only. No migration is applied.
// The shared session pooler supports IPv4-only GitHub runners; project-ref
// direct connections can fail when the runner has no IPv6 route.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { discoverSupabaseSessionPoolerUri } from './lib/supabaseProductionConnection.mjs';
import { validateSupabaseDatabaseTarget } from './lib/supabaseDatabaseTarget.mjs';

const protectedRefs = new Set([
  'zilwgiuiygqqardzutxi', 'nuwhwhlbhirzcrwzquzg',
  'ckgrgnokgxgjxzfeoigg', 'nkcjuspxzuhfohghvoqx',
]);

// Owner-confirmed Connect > Session pooler host for the already-approved
// dedicated StudioFlow Preview (2027-01-02). Public routing metadata only;
// never use this host as a fallback for any other project reference.
const reviewedPreviewPooler = {
  projectRef: 'jocmdjrqdhesvbmrlnko',
  host: 'aws-0-ap-south-1.pooler.supabase.com',
};

export async function previewDryRun(env, {
  discover = discoverSupabaseSessionPoolerUri,
  run = spawnSync,
  request = fetch,
  log = console.log,
} = {}) {
  const projectRef = env.SUPABASE_PREVIEW_PROJECT_REF;
  const accessToken = env.SUPABASE_ACCESS_TOKEN;
  const password = env.SUPABASE_DB_PASSWORD;
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_REPOSITORY !== 'templateapp67-oss/studioflow' ||
      !['pull_request', 'push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME) ||
      !/^[a-z0-9]{20}$/.test(projectRef || '') || protectedRefs.has(projectRef) ||
      (!accessToken && projectRef !== reviewedPreviewPooler.projectRef) || !password) {
    throw new Error('Hosted dry-run requires a configured, non-production preview in GitHub Actions');
  }

  let uri;
  let httpStatus;
  let mode = 'IPv4 session pooler';
  if (projectRef === reviewedPreviewPooler.projectRef) {
    uri = 'postgresql://postgres.' + projectRef + ':' + encodeURIComponent(password)
      + '@' + reviewedPreviewPooler.host + ':5432/postgres';
    mode = 'owner-confirmed IPv4 session pooler';
    log('Using the owner-confirmed session pooler for the dedicated preview project.');
  } else {
    try {
      uri = await discover({ projectRef, accessToken, password }, async (...args) => {
        const response = await request(...args);
        httpStatus = response.status;
        return response;
      });
    } catch (error) {
      // The Management API can be unavailable to a restricted token. Never
      // expose its response body or arbitrary exception text. Only retry the
      // original project-ref dry-run for an unavailable discovery endpoint;
      // malformed/ambiguous pooler data is an unsafe target and fails closed.
      const unavailable = error?.message === 'Supabase pooler discovery request failed' ||
        error?.message === 'Supabase pooler discovery returned an unsuccessful response';
      if (!unavailable) {
        log('Pooler discovery rejected the response or configuration (no connection attempted).');
        throw new Error('Hosted preview pooler discovery could not validate the response');
      }
      const status = Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599
        ? 'HTTP ' + httpStatus : 'network unavailable';
      log('Pooler discovery unavailable (' + status + '); trying the original project-ref dry-run.');
      mode = 'direct project-ref connection';
    }
  }
  if (uri) {
    const target = validateSupabaseDatabaseTarget(uri, projectRef);
    if (!target.ok || target.mode !== 'session-pooler') {
      throw new Error('Hosted dry-run requires the reviewed preview session pooler');
    }
  } else if (mode !== 'direct project-ref connection') {
    throw new Error('Hosted dry-run requires the reviewed preview session pooler');
  }
  // The CLI may print the remote URL on failure. Never forward unredacted
  // child output or error objects, even if Actions already masks the secrets.
  // Add TLS only after validating the bare URL against the shared target guard.
  const remoteUri = uri ? uri + '?sslmode=require' : undefined;
  const secrets = [remoteUri, uri, password, encodeURIComponent(password), accessToken]
    .filter(Boolean).sort((a, b) => b.length - a.length);
  const redact = value => secrets.reduce((out, secret) => out.split(secret).join('[redacted]'),
    String(value || '').replace(/postgres(?:ql)?:\/\/[^\s'\"<>]+/gi, '[redacted database URL]'));
  const args = uri
    ? ['db', 'push', '--dry-run', '--remote=' + remoteUri]
    : ['db', 'push', '--dry-run', '--remote=' + projectRef, '--password', password];
  const childEnv = { ...env };
  if (uri) {
    delete childEnv.SUPABASE_ACCESS_TOKEN;
    delete childEnv.SUPABASE_DB_PASSWORD;
  }
  const result = run('supabase', args, {
    encoding: 'utf8', timeout: 120_000, maxBuffer: 4 * 1024 * 1024,
    env: childEnv,
  });
  for (const output of [result.stdout, result.stderr]) {
    if (output) log(redact(output).trim());
  }
  if (result.error || result.signal || result.status !== 0) {
    throw new Error('Hosted preview migration dry-run failed; migration evidence is not passed');
  }
  log('Hosted preview migration dry-run passed through the project-validated ' + mode + '.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await previewDryRun(process.env);
  } catch (error) {
    // Discovery and CLI errors must not surface credentials, raw URLs or stack arguments.
    const safe = [
      'Hosted dry-run requires a configured, non-production preview in GitHub Actions',
      'Hosted dry-run requires the reviewed preview session pooler',
      'Hosted preview pooler discovery could not validate the response',
      'Hosted preview migration dry-run failed; migration evidence is not passed',
    ];
    console.error(safe.includes(error?.message) ? error.message : 'Hosted preview migration dry-run did not pass.');
    process.exitCode = 1;
  }
}
