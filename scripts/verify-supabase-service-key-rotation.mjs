import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const resolverPath = 'supabase/functions/_shared/supabaseServiceKey.ts';
const resolver = readFileSync(resolverPath, 'utf8');
const preferredIndex = resolver.indexOf('readEnv("SUPABASE_SECRET_KEY")');
const fallbackIndex = resolver.indexOf('readEnv("SUPABASE_SERVICE_ROLE_KEY")');
assert.ok(preferredIndex >= 0 && fallbackIndex > preferredIndex,
  'Edge resolver must prefer SUPABASE_SECRET_KEY and fall back to SUPABASE_SERVICE_ROLE_KEY');

const edgeRoot = 'supabase/functions';
const directLegacyRead = /(?:Deno\.env\.get|\benv|\bgetEnv)\(\s*['"]SUPABASE_SERVICE_ROLE_KEY['"]\s*\)/;
const consumers = [];
for (const entry of readdirSync(edgeRoot, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name === '_shared') continue;
  const path = join(edgeRoot, entry.name, 'index.ts');
  const source = readFileSync(path, 'utf8');
  if (!source.includes('resolveSupabaseServiceKey(') && !source.includes('SUPABASE_SERVICE_ROLE_KEY') && !source.includes('SUPABASE_SECRET_KEY')) continue;
  consumers.push(path);
  assert.match(source, /resolveSupabaseServiceKey\(/, `${path} must use the shared rotating-key resolver`);
  assert.match(source, /_shared\/supabaseServiceKey\.ts/, `${path} must import the shared rotating-key resolver`);
  assert.doesNotMatch(source, directLegacyRead, `${path} must not read the legacy key directly`);
}
assert.ok(consumers.length >= 15, `expected broad Edge coverage, found ${consumers.length}`);

for (const path of [
  'server/nexoraEnv.ts',
  'server/nexoraDemoLead.ts',
  'server/nexoraDemoLeads.ts',
  'server/distributedRateLimit.ts',
  'server/staffInviteEmail.ts',
]) {
  const source = readFileSync(path, 'utf8');
  const newKeyIndex = source.indexOf('SUPABASE_SECRET_KEY');
  const oldKeyIndex = source.indexOf('SUPABASE_SERVICE_ROLE_KEY');
  assert.ok(newKeyIndex >= 0 && oldKeyIndex > newKeyIndex, `${path} must prefer the replacement key`);
}

const client = readFileSync('src/lib/supabase.ts', 'utf8');
assert.doesNotMatch(client, /SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY/,
  'replacement and legacy privileged keys must never be consumed by browser code');
console.log(`PASS: replacement key precedence, legacy fallback, ${consumers.length} Edge Function consumers, Node consumers, and browser separation.`);
