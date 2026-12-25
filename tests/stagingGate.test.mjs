import test from 'node:test';
import assert from 'node:assert/strict';
import { stagingTarget } from '../scripts/staging-target.mjs';
const ref = 'a'.repeat(20);
const env = {
  STUDIOFLOW_DISPOSABLE_SUPABASE:'yes', STUDIOFLOW_STAGING_REF:ref,
  STUDIOFLOW_STAGING_PUBLISHABLE_KEY:'sb_publishable_fixture',
  STUDIOFLOW_STAGING_DB_URL:'postgresql://postgres:fixture@db.'+ref+'.supabase.co:5432/postgres',
};
test('staging is explicitly scoped to a matching project', () => {
  assert.equal(stagingTarget(env).url, 'https://'+ref+'.supabase.co');
});
for (const [label, changes] of [
  ['missing acknowledgement', {STUDIOFLOW_DISPOSABLE_SUPABASE:''}],
  ['bundled project', {STUDIOFLOW_STAGING_REF:'zilwgiuiygqqardzutxi', STUDIOFLOW_STAGING_DB_URL:env.STUDIOFLOW_STAGING_DB_URL.replace(ref,'zilwgiuiygqqardzutxi')}],
  ['privileged key', {STUDIOFLOW_STAGING_PUBLISHABLE_KEY:'sb_secret_fixture'}],
  ['different host', {STUDIOFLOW_STAGING_DB_URL:env.STUDIOFLOW_STAGING_DB_URL.replace(ref,'b'.repeat(20))}],
  ['query overrides', {STUDIOFLOW_STAGING_DB_URL:env.STUDIOFLOW_STAGING_DB_URL+'?sslmode=disable'}],
]) test('refuses '+label, () => assert.throws(()=>stagingTarget({...env,...changes})));
