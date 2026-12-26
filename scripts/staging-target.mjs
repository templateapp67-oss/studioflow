// Scope the two hosted checks to one explicitly acknowledged disposable project.
import { validateSupabaseDatabaseTarget } from './lib/supabaseDatabaseTarget.mjs';

export function stagingTarget(env = process.env) {
  const ref = env.STUDIOFLOW_STAGING_REF || '';
  if (!/^[a-z0-9]{20}$/.test(ref) || ['zilwgiuiygqqardzutxi','nuwhwhlbhirzcrwzquzg','ckgrgnokgxgjxzfeoigg','nkcjuspxzuhfohghvoqx'].includes(ref) ||
      env.STUDIOFLOW_DISPOSABLE_SUPABASE !== 'yes') {
    throw new Error('A separate disposable STUDIOFLOW_STAGING_REF and STUDIOFLOW_DISPOSABLE_SUPABASE=yes are required');
  }
  const url = 'https://' + ref + '.supabase.co';
  const key = env.STUDIOFLOW_STAGING_PUBLISHABLE_KEY;
  if (!/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key || '')) throw new Error('Missing staging publishable key');
  const databaseTarget = validateSupabaseDatabaseTarget(env.STUDIOFLOW_STAGING_DB_URL, ref);
  if (!databaseTarget.ok) {
    throw new Error('Expected staging Postgres URI for the same project: ' + databaseTarget.reason);
  }
  const db = new URL(env.STUDIOFLOW_STAGING_DB_URL);

  return { url, key, db: db.href };
}
