// Validate a Supabase Postgres connection string before opening a socket.
// GitHub-hosted Actions runners are IPv4-only, so the shared session pooler is
// the supported Free-plan endpoint there. The direct endpoint remains accepted
// for IPv6-capable environments or projects with the IPv4 add-on.
export function validateSupabaseDatabaseTarget(rawUrl, expectedProjectRef) {
  if (!/^[a-z0-9]{20}$/.test(String(expectedProjectRef || ''))) {
    return { ok: false, reason: 'expected project reference must be 20 lowercase alphanumeric characters' };
  }

  const connectionString = String(rawUrl ?? '').trim();
  if (!connectionString) {
    return { ok: false, reason: 'connection URL is empty; set the raw Supabase Postgres URI in the production-db environment' };
  }
  if ((connectionString.startsWith('"') && connectionString.endsWith('"'))
    || (connectionString.startsWith("'") && connectionString.endsWith("'"))) {
    return { ok: false, reason: 'connection URL must be stored as the raw URI without surrounding quotes' };
  }
  if (!/^postgres(?:ql)?:\/\//i.test(connectionString)) {
    return { ok: false, reason: 'connection URL must start with postgres:// or postgresql://; do not include a psql command or placeholder' };
  }
  if (/[\u0000-\u0020\u007f]/.test(connectionString)) {
    return { ok: false, reason: 'connection URL contains whitespace or control characters; store it as a single-line URI' };
  }

  let target;
  try {
    target = new URL(connectionString);
  } catch {
    return {
      ok: false,
      reason: 'connection URL syntax is invalid; copy the raw URI from Supabase Connect and percent-encode reserved characters in the username or password',
    };
  }

  if (!['postgres:', 'postgresql:'].includes(target.protocol)
    || target.pathname !== '/postgres'
    || target.search
    || target.hash
    || !target.password
    || (target.port && target.port !== '5432')) {
    return {
      ok: false,
      reason: 'connection URL must use Postgres, database postgres, port 5432, a password, and no query or fragment overrides',
    };
  }

  const hostname = target.hostname.toLowerCase();
  const direct = hostname === \`db.\${expectedProjectRef}.supabase.co\`
    && target.username === 'postgres';
  const sessionPooler = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pooler\.supabase\.com$/.test(hostname)
    && target.username === \`postgres.\${expectedProjectRef}\`;

  if (direct) return { ok: true, mode: 'direct', hostname };
  if (sessionPooler) return { ok: true, mode: 'session-pooler', hostname };

  return {
    ok: false,
    reason: 'host/user pair does not identify the reviewed project; use db.<project-ref>.supabase.co as postgres or the Supabase session pooler as postgres.<project-ref>',
  };
}
