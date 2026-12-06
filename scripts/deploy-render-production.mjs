import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

const serviceId = 'srv-dca65kmk1f9s738tlij0';
const repository = 'templateapp67-oss/studioflow';
const origin = 'https://nexorasalon.online';
const api = 'https://api.render.com/v1/services/' + serviceId;
const sha = process.env.GITHUB_SHA || '';
const key = process.env.RENDER_API_KEY || '';
assert.equal(process.env.GITHUB_REPOSITORY, repository, 'Production repository mismatch');
assert.equal(process.env.GITHUB_REF, 'refs/heads/main', 'Production deploy requires main');
assert.match(sha, /^[a-f0-9]{40}$/);
assert.equal(process.env.RENDER_SERVICE_ID, serviceId, 'Production service mismatch');
assert.ok(key.trim(), 'Configure RENDER_API_KEY in the protected production environment');

async function request(path = '', options = {}) {
  const response = await fetch(api + path, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', 'Content-Type': 'application/json' },
  });
  if (!response.ok) throw new Error('Render API HTTP ' + response.status + ' (response body suppressed)');
  return response.json();
}
const service = await request();
assert.equal(service.id, serviceId);
assert.equal(service.repo?.replace(/\.git$/, '').replace(/\/$/, ''), 'https://github.com/' + repository);
assert.equal(service.branch, 'main', 'Set Render production branch to main before release');
assert.equal(service.autoDeployTrigger, 'off', 'Disable Render auto-deploy to prevent bypassing CI and migration gates');
assert.equal(service.serviceDetails?.healthCheckPath, '/api/health', 'Configure Render health check path /api/health');
const deployment = await request('/deploys', {
  method: 'POST',
  body: JSON.stringify({ commitId: sha, clearCache: 'do_not_clear' }),
});
assert.match(deployment.id || '', /^dep-[a-z0-9]+$/);
assert.equal(deployment.commit?.id, sha, 'Render accepted a different commit');
console.log('Render deployment requested: ' + deployment.id);
const deadline = Date.now() + 25 * 60 * 1000;
let live = false;
while (Date.now() < deadline) {
  const current = await request('/deploys/' + deployment.id);
  assert.equal(current.commit?.id, sha, 'Render deploy commit mismatch');
  if (current.status === 'live') { live = true; break; }
  if (['build_failed','update_failed','pre_deploy_failed','canceled','deactivated'].includes(current.status)) {
    throw new Error('Render deployment ended: ' + current.status);
  }
  await sleep(10000);
}
assert.ok(live, 'Render deployment did not become live before deadline');
for (let i = 0; i < 12; i++) {
  try {
    const response = await fetch(origin + '/api/health', { redirect: 'error', signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.commit, sha);
    console.log('Production HTTPS and exact reviewed commit verified: ' + sha);
    process.exit(0);
  } catch {
    await sleep(5000);
  }
}
throw new Error('Production HTTPS health check did not confirm the reviewed commit');
