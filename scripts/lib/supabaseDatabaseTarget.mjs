// Validate a Supabase Postgres connection string before opening a socket.
// GitHub-hosted Actions runners are IPv4-only, so the shared session pooler is
// the supported Free-plan endpoint there. The direct endpoint remains accepted
// for IPv6-capable environments or projects with the IPv4 add-on.
export function validateSupabaseDatabaseTarget(rawUrl, expectedProjectRef) {
  if (!/^[a-z0-9]{20}$/.test(String(expectedProjectRef || ''))) {
    return { ok: false, reason: 'expected project reference must be 20 lowercase alphanumeric characters' };
  }

  let target;
  try {
    target = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, reason: 'connection URL is invalid' };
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
  const direct = hostname === `db.${expectedProjectRef}.supabase.co`
    && target.username === 'postgres';
  const sessionPooler = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pooler\.supabase\.com$/.test(hostname)
    && target.username === `postgres.${expectedProjectRef}`;

  if (direct) return { ok: true, mode: 'direct', hostname };
  if (sessionPooler) return { ok: true, mode: 'session-pooler', hostname };

  return {
    ok: false,
    reason: 'host/user pair does not identify the reviewed project; use db.<project-ref>.supabase.co as postgres or the Supabase session pooler as postgres.<project-ref>',
  };
}
