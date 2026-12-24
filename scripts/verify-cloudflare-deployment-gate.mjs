import assert from 'node:assert/strict';
import { classifyCloudflareAuditGate, evaluateCloudflareAuditCompletion } from './lib/cloudflare-deployment-gate.mjs';

const sha = '1588ce825f9cd55ba9651310c8a745a10dc1eeed';
const base = {
  triggerRepository: 'templateapp67-oss/studioflow',
  triggerBranch: 'main',
  triggerEvent: 'workflow_run',
  sourceEvent: 'push',
  latestDeploymentRun: {
    id: 51498178191,
    runNumber: 381,
    headSha: sha,
    branch: 'main',
    event: 'push',
    conclusion: 'success',
    repository: 'templateapp67-oss/studioflow',
    headRepository: 'templateapp67-oss/studioflow',
    deployJobConclusion: 'success',
    deployStepConclusion: 'success',
  },
};

const selection = classifyCloudflareAuditGate(base);
assert.equal(selection.decision, 'audit');
assert.equal(selection.productionRunId, 51498178191);
assert.equal(selection.productionRunNumber, 381);
assert.equal(selection.headSha, sha);

assert.equal(classifyCloudflareAuditGate({
  ...base,
  latestDeploymentRun: { ...base.latestDeploymentRun, deployStepConclusion: 'skipped' },
}).decision, 'failure');
assert.equal(classifyCloudflareAuditGate({ ...base, triggerRepository: 'fork/untrusted' }).decision, 'failure');
assert.equal(classifyCloudflareAuditGate({ ...base, triggerBranch: 'feature/untrusted' }).decision, 'failure');
assert.equal(classifyCloudflareAuditGate({
  ...base,
  triggerEvent: 'push',
  triggerBranch: 'stabilization/preview-isolation-cloudflare-audit-20261224',
}).decision, 'audit');

const skipped = evaluateCloudflareAuditCompletion({
  classifyResult: 'success', liveJobResult: 'skipped', expectedWorkerSha: sha, verifiedWorkerSha: sha,
});
assert.equal(skipped.success, false);
assert.match(skipped.reason, /live browser\/health job result was skipped/);

const stale = evaluateCloudflareAuditCompletion({
  classifyResult: 'success', liveJobResult: 'success', expectedWorkerSha: sha, verifiedWorkerSha: 'a'.repeat(40),
});
assert.equal(stale.success, false);
assert.match(stale.reason, /does not match selected Production SHA/);

const passed = evaluateCloudflareAuditCompletion({
  classifyResult: 'success', liveJobResult: 'success', expectedWorkerSha: sha, verifiedWorkerSha: sha,
});
assert.deepEqual(passed, {
  success: true,
  reason: `live browser and health checks verified Worker SHA ${sha}`,
});
console.log('PASS: latest deployed Production SHA wins over stale events; skipped/stale live checks fail closed.');
