import { validateSupabaseDatabaseTarget } from './supabaseDatabaseTarget.mjs';

// Discover the reviewed project's shared Supavisor host from the official
// management endpoint, rather than requiring a second copy of the password
// inside a hand-edited URI. Session mode always uses port 5432, independent
// of the returned pool configuration's default mode.
// https://supabase.com/docs/reference/api/v1-get-pooler-config
export async function discoverSupabaseSessionPoolerUri({ projectRef, accessToken, password }, request = fetch) {
  if (!/^[a-z0-9]{20}$/.test(projectRef || '') || !accessToken || !password) {
    throw new Error('reviewed project, access token and database password are required');
  }
  let response;
  try {
    response = await request(`https://api.supabase.com/v1/projects/${projectRef}/config/database/pooler`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error('Supabase pooler discovery request failed');
  }
  if (!response.ok) throw new Error('Supabase pooler discovery returned an unsuccessful response');
  let data;
  try { data = await response.json(); } catch { throw new Error('Supabase pooler discovery returned invalid JSON'); }
  if (!Array.isArray(data)) throw new Error('Supabase pooler discovery returned an unexpected response');
  const primary = data.filter(row => row?.database_type === 'PRIMARY' && row.db_name === 'postgres');
  if (!primary.length || primary.some(row => typeof row.db_host !== 'string'
    || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pooler\.supabase\.com$/.test(row.db_host))) {
    throw new Error('Supabase did not return a valid primary shared pooler host');
  }
  const hosts = [...new Set(primary.map(row => row.db_host))];
  if (hosts.length !== 1) throw new Error('Supabase returned ambiguous primary pooler hosts');
  const uri = `postgresql://postgres.${projectRef}:${encodeURIComponent(password)}@${hosts[0]}:5432/postgres`;
  const target = validateSupabaseDatabaseTarget(uri, projectRef);
  if (!target.ok || target.mode !== 'session-pooler') throw new Error('discovered pooler target did not pass project validation');
  return uri;
}
