// Scope the two hosted checks to one explicitly acknowledged disposable project.
export function stagingTarget(env = process.env) {
  const ref = env.STUDIOFLOW_STAGING_REF || '';
  if (!/^[a-z]{20}$/.test(ref) || ['zilwgiuiygqqardzutxi','nuwhwhlbhirzcrwzquzg','ckgrgnokgxgjxzfeoigg','nkcjuspxzuhfohghvoqx'].includes(ref) ||
      env.STUDIOFLOW_DISPOSABLE_SUPABASE !== 'yes') {
    throw new Error('A separate disposable STUDIOFLOW_STAGING_REF and STUDIOFLOW_DISPOSABLE_SUPABASE=yes are required');
  }
  const url = 'https://' + ref + '.supabase.co';
  const key = env.STUDIOFLOW_STAGING_PUBLISHABLE_KEY;
  if (!/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key || '')) throw new Error('Missing staging publishable key');
  let db;
  try { db = new URL(env.STUDIOFLOW_STAGING_DB_URL); } catch { throw new Error('Invalid STUDIOFLOW_STAGING_DB_URL'); }
  if (!['postgresql:', 'postgres:'].includes(db.protocol) ||
      db.hostname !== 'db.' + ref + '.supabase.co' || db.pathname !== '/postgres' ||
      db.search || db.hash || !db.password) throw new Error('Expected direct staging Postgres URI for the same project without query overrides');
  return { url, key, db: db.href };
}
