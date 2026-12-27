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

test('staging accepts the reviewed IPv4 session pooler endpoint', () => {
  const poolerEnv = {
    ...env,
    STUDIOFLOW_STAGING_DB_URL:
      'postgresql://postgres.' + ref + ':fixture@aws-0-us-east-1.pooler.supabase.com:5432/postgres',
  };
  assert.equal(stagingTarget(poolerEnv).db, poolerEnv.STUDIOFLOW_STAGING_DB_URL);
});

test('staging accepts alphanumeric project references', () => {
  const alphanumericRef = 'a1'.repeat(10);
  const alphanumericEnv = {
    ...env,
    STUDIOFLOW_STAGING_REF: alphanumericRef,
    STUDIOFLOW_STAGING_DB_URL:
      'postgresql://postgres:fixture@db.' + alphanumericRef + '.supabase.co:5432/postgres',
  };
  assert.equal(stagingTarget(alphanumericEnv).url, 'https://' + alphanumericRef + '.supabase.co');
});

test('staging rejects transaction pooler mode', () => {
  const transactionEnv = {
    ...env,
    STUDIOFLOW_STAGING_DB_URL:
      'postgresql://postgres.' + ref + ':fixture@aws-0-us-east-1.pooler.supabase.com:6543/postgres',
  };
  assert.throws(() => stagingTarget(transactionEnv));
});
for (const [label, changes] of [
  ['missing acknowledgement', {STUDIOFLOW_DISPOSABLE_SUPABASE:''}],
  ['bundled project', {STUDIOFLOW_STAGING_REF:'zilwgiuiygqqardzutxi', STUDIOFLOW_STAGING_DB_URL:env.STUDIOFLOW_STAGING_DB_URL.replace(ref,'zilwgiuiygqqardzutxi')}],
  ['privileged key', {STUDIOFLOW_STAGING_PUBLISHABLE_KEY:'sb_secret_fixture'}],
  ['different host', {STUDIOFLOW_STAGING_DB_URL:env.STUDIOFLOW_STAGING_DB_URL.replace(ref,'b'.repeat(20))}],
  ['query overrides', {STUDIOFLOW_STAGING_DB_URL:env.STUDIOFLOW_STAGING_DB_URL+'?sslmode=disable'}],
]) test('refuses '+label, () => assert.throws(()=>stagingTarget({...env,...changes})));
