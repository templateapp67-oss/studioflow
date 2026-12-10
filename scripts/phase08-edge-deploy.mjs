// Verify only the three reviewed Phase 08 Edge deployments and exercise safe,
// unauthenticated health/auth gates. No email, payment, push or worker job is
// submitted, and no credential or customer data is written to the report.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {normalizePhase08FunctionList} from './lib/phase08-edge-list.mjs';

const projectRef = process.env.SUPABASE_PROJECT_REF;
assert.equal(projectRef, 'zilwgiuiygqqardzutxi', 'Refusing to verify an unreviewed Supabase project.');
assert(process.env.SUPABASE_ACCESS_TOKEN, 'SUPABASE_ACCESS_TOKEN is required.');
const baseline = {
  'studioflow-booking-emails': {version: 43, hash: 'd6666a2f6a50ce1a46dd3de4d770e190ab70715a56667103776601781cd76d61'},
  'studioflow-email-retry': {version: 34, hash: '044ef856677cc65c161bdf92b8caa5c434b7580fdca0c862fcf447afce3c35b8'},
  'studioflow-payments': {version: 141, hash: 'a531185227c9d9e0faa2e60c9b7e75f5daef74ced380b2239f0cf6cb827acc3b'},
};
// Exact metadata captured after deployment run 48490852532. verify_only
// checks this already-deployed release without advancing Edge versions.
const deployedRelease = {
  'studioflow-booking-emails': {version: 44, hash: 'afcce644d00ceb32dc855c5243a52d78345d141c5fd8768989fc8d8b4151abcb'},
  'studioflow-email-retry': {version: 35, hash: 'cb20b94d7ad6e977cc4a2914c8798494e5b83e0b8f1acbdf7d996584c3131071'},
  'studioflow-payments': {version: 142, hash: '3a6c0ab6e5d345836d0c54cc20fc506eeda20b03958a85bbda45b72cb3acf1c1'},
};
const verifyOnly = process.argv.includes('--verify-only');

const listed = spawnSync('supabase', ['functions', 'list', `--remote=${projectRef}`, '--output-format=json'], {
  encoding: 'utf8', env: process.env, maxBuffer: 10 * 1024 * 1024,
});
assert.equal(listed.status, 0, `${listed.stdout || ''}\n${listed.stderr || ''}`);
const parsed = JSON.parse(listed.stdout);
const items = normalizePhase08FunctionList(parsed);
const report = {projectRef, checkedAt: new Date().toISOString(), verificationMode: verifyOnly ? 'verify_only' : 'post_deploy', functions: {}, smoke: {}};
for (const [name, before] of Object.entries(baseline)) {
  const item = items.find(entry => entry.slug === name || entry.name === name);
  assert(item, `Missing deployed Edge Function: ${name}`);
  assert.equal(item.status, 'ACTIVE', `${name} is not ACTIVE.`);
  assert.equal(item.verify_jwt, false, `${name} must retain its reviewed in-handler authentication setting.`);
  assert.equal(item.import_map, true, `${name} must retain its reviewed import map.`);
  assert(Number(item.version) > before.version, `${name} did not advance beyond its captured backup version.`);
  assert(typeof item.ezbr_sha256 === 'string' && item.ezbr_sha256.length > 0, `${name} is missing its deployed ESZIP hash.`);
  assert.notEqual(item.ezbr_sha256, before.hash, `${name} still has the captured backup ESZIP hash.`);
  if (verifyOnly) {
    assert.equal(item.version, deployedRelease[name].version, `${name} version differs from the previously deployed release.`);
    assert.equal(item.ezbr_sha256, deployedRelease[name].hash, `${name} hash differs from the previously deployed release.`);
  }
  report.functions[name] = {version: item.version, hash: item.ezbr_sha256, status: item.status, verifyJwt: item.verify_jwt, importMap: item.import_map};
  console.log(`PASS: ${name} deployed as ACTIVE v${item.version} with reviewed JWT/import-map settings${verifyOnly ? ' and exact release hash' : ''}.`);
}

const base = `https://${projectRef}.supabase.co/functions/v1`;
async function request(name, path, options = {}) {
  const response = await fetch(`${base}/${name}${path}`, {...options, signal: AbortSignal.timeout(15000)});
  const text = await response.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* OPTIONS has no body. */ }
  return {response, body};
}

const health = await request('studioflow-booking-emails', '');
assert.equal(health.response.status, 200);
assert.equal(health.body?.status, 'ok');
assert.equal(health.body?.service, 'studioflow-booking-emails');
assert.equal(health.body?.configured, true, 'Booking email provider configuration is missing.');
report.smoke.bookingEmailHealth = {status: health.response.status, configured: health.body.configured, provider: health.body.provider, mode: health.body.mode};

const options = await request('studioflow-booking-emails', '', {
  method: 'OPTIONS', headers: {Origin: 'https://nexorasalon.online', 'Access-Control-Request-Method': 'POST'},
});
assert.equal(options.response.status, 204);
report.smoke.bookingEmailCors = {status: options.response.status};

const unauthorizedEmail = await request('studioflow-booking-emails', '', {
  method: 'POST', headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({bookingRef: '00000000-0000-4000-8000-000000000000', type: 'confirmation'}),
});
assert.equal(unauthorizedEmail.response.status, 401);
report.smoke.bookingEmailUnauthorized = {status: unauthorizedEmail.response.status};

const paymentHealth = await request('studioflow-payments', '');
assert.equal(paymentHealth.response.status, 200);
assert.equal(typeof paymentHealth.body?.configured, 'boolean');
assert.equal(paymentHealth.body.configured, true, 'Payment provider configuration is missing.');
report.smoke.paymentHealth = {status: paymentHealth.response.status, configured: paymentHealth.body.configured, mode: paymentHealth.body.mode};

for (const token of [null, 'intentionally-invalid-smoke-token']) {
  const retry = await request('studioflow-email-retry', '', {
    method: 'POST', headers: token ? {'x-email-worker-token': token} : {},
  });
  assert.equal(retry.response.status, 401, 'Retry worker must reject missing/invalid tokens before claiming work.');
}
report.smoke.retryWorkerAuth = {missingTokenStatus: 401, invalidTokenStatus: 401};
report.smoke.providerRequests = 0;

mkdirSync('test-results', {recursive: true});
writeFileSync('test-results/phase08-edge-verification.json', `${JSON.stringify(report, null, 2)}\n`);
console.log('PASS: safe live Edge smoke confirmed configured booking-email/payment health, CORS, unauthorized-email rejection and retry-worker token gates; zero provider requests.');
