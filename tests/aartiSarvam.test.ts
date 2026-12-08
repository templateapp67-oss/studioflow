import test from 'node:test';
import assert from 'node:assert/strict';
import { issueAartiScopeToken, isAartiIsolatedSupabaseUrl, verifyAartiScopeToken } from '../server/aartiSarvam.js';

const baseEnv = {
  NEXORA_AARTI_SCOPE_SIGNING_SECRET: 'test-only-aarti-scope-signing-secret-32-bytes-minimum',
  NEXORA_AARTI_ALLOWED_SALON_SLUGS: 'jaipur-test-salon,second-test-salon',
};

test('issues a short-lived scope only for an allowlisted salon', () => {
  const issued = issueAartiScopeToken('Jaipur-Test-Salon', baseEnv, 1_800_000_000_000);
  assert.ok(issued);
  assert.equal(issued.scope.salonSlug, 'jaipur-test-salon');
  assert.equal(issued.scope.surface, 'website');
  assert.equal(issued.scope.expiresAt - issued.scope.issuedAt, 600);

  const verified = verifyAartiScopeToken(
    issued.token,
    baseEnv,
    1_800_000_001_000,
  );
  assert.equal(verified?.salonSlug, 'jaipur-test-salon');
});

test('does not issue a scope when the salon is not allowlisted', () => {
  assert.equal(issueAartiScopeToken('unapproved-salon', baseEnv, 1_800_000_000_000), null);
});

test('does not issue a scope without a sufficiently long signing secret', () => {
  assert.equal(issueAartiScopeToken('jaipur-test-salon', {
    ...baseEnv,
    NEXORA_AARTI_SCOPE_SIGNING_SECRET: 'short',
  }, 1_800_000_000_000), null);
});

test('rejects altered, malformed and wrongly signed scopes', () => {
  const issued = issueAartiScopeToken('jaipur-test-salon', baseEnv, 1_800_000_000_000);
  assert.ok(issued);
  const [payload, signature] = issued.token.split('.');
  assert.equal(verifyAartiScopeToken(payload + '.' + signature.slice(1), baseEnv, 1_800_000_001_000), null);
  assert.equal(verifyAartiScopeToken(issued.token + '.extra', baseEnv, 1_800_000_001_000), null);
  assert.equal(verifyAartiScopeToken('not-a-token', baseEnv, 1_800_000_001_000), null);
});

test('rejects expired scopes and scopes issued too far in the future', () => {
  const issued = issueAartiScopeToken('jaipur-test-salon', baseEnv, 1_800_000_000_000);
  assert.ok(issued);
  assert.equal(verifyAartiScopeToken(issued.token, baseEnv, 1_800_000_700_000), null);
  assert.equal(verifyAartiScopeToken(issued.token, baseEnv, 1_799_999_900_000), null);
});

test('re-checks the salon allowlist when a tool scope is consumed', () => {
  const issued = issueAartiScopeToken('jaipur-test-salon', baseEnv, 1_800_000_000_000);
  assert.ok(issued);
  const revokedEnv = {
    ...baseEnv,
    NEXORA_AARTI_ALLOWED_SALON_SLUGS: 'second-test-salon',
  };
  assert.equal(verifyAartiScopeToken(issued.token, revokedEnv, 1_800_000_001_000), null);
});

test('Aarti tools accept only an explicitly named isolated Supabase project', () => {
  const testRef = 'abcdefghijklmnopqrst';
  assert.equal(
    isAartiIsolatedSupabaseUrl('https://' + testRef + '.supabase.co', testRef),
    true,
  );
  assert.equal(
    isAartiIsolatedSupabaseUrl('https://zilwgiuiygqqardzutxi.supabase.co', 'zilwgiuiygqqardzutxi'),
    false,
  );
  assert.equal(
    isAartiIsolatedSupabaseUrl('https://otherproject.supabase.co', testRef),
    false,
  );
  assert.equal(
    isAartiIsolatedSupabaseUrl('http://' + testRef + '.supabase.co', testRef),
    false,
  );
  assert.equal(
    isAartiIsolatedSupabaseUrl('https://user:pass@' + testRef + '.supabase.co', testRef),
    false,
  );
});
