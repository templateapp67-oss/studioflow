import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSupabaseServiceKey } from '../supabase/functions/_shared/supabaseServiceKey.ts';
import { resolveServiceRoleConfiguration } from '../server/distributedRateLimit.ts';

test('replacement secret key takes precedence over the legacy service-role key', () => {
  const key = resolveSupabaseServiceKey(name => ({
    SUPABASE_SECRET_KEY: '  replacement-key  ',
    SUPABASE_SERVICE_ROLE_KEY: 'legacy-key',
  })[name]);
  assert.equal(key, 'replacement-key');
});

test('legacy service-role key remains the fallback when replacement is absent or blank', () => {
  assert.equal(resolveSupabaseServiceKey(name => ({
    SUPABASE_SECRET_KEY: '   ',
    SUPABASE_SERVICE_ROLE_KEY: ' legacy-key ',
  })[name]), 'legacy-key');
  assert.equal(resolveSupabaseServiceKey(name => ({ SUPABASE_SERVICE_ROLE_KEY: 'legacy-key' })[name]), 'legacy-key');
});

test('legacy key-map fallback remains available only when both explicit variables are absent', () => {
  assert.equal(resolveSupabaseServiceKey(name => ({
    SUPABASE_SECRET_KEYS: '{"default":" mapped-key "}',
  })[name]), 'mapped-key');
  assert.equal(resolveSupabaseServiceKey(name => ({
    SUPABASE_SERVICE_ROLE_KEY: 'legacy-key',
    SUPABASE_SECRET_KEYS: '{"default":"mapped-key"}',
  })[name]), 'legacy-key');
});

test('Node distributed rate limiting prefers the replacement key and falls back to legacy', () => {
  assert.deepEqual(resolveServiceRoleConfiguration({
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SECRET_KEY: 'replacement-key',
    SUPABASE_SERVICE_ROLE_KEY: 'legacy-key',
  }), {
    url: 'https://project.supabase.co', serviceKey: 'replacement-key', configured: true,
  });
  assert.deepEqual(resolveServiceRoleConfiguration({
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'legacy-key',
  }), {
    url: 'https://project.supabase.co', serviceKey: 'legacy-key', configured: true,
  });
});

test('missing or malformed key configuration fails closed without exposing values', () => {
  assert.equal(resolveSupabaseServiceKey(() => undefined), '');
  assert.equal(resolveSupabaseServiceKey(name => name === 'SUPABASE_SECRET_KEYS' ? '{' : undefined), '');
});
