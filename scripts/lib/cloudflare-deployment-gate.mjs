const SHA_PATTERN = /^[a-f0-9]{40}$/i;
const STABILIZATION_BRANCH_PATTERN = /^stabilization\/[a-z0-9._/-]+$/i;

function failure(reason) {
  return { decision: 'failure', reason };
}

export function classifyCloudflareAuditGate({
  triggerRepository,
  expectedRepository = 'templateapp67-oss/studioflow',
  triggerBranch,
  triggerEvent,
  sourceEvent,
  latestDeploymentRun,
}) {
  if (triggerRepository !== expectedRepository) {
    return failure('Audit trigger did not originate from the reviewed repository.');
  }

  const trustedWorkflowRun = triggerEvent === 'workflow_run'
    && triggerBranch === 'main'
    && ['push', 'workflow_dispatch'].includes(sourceEvent);
  const trustedStabilizationPush = triggerEvent === 'push'
    && STABILIZATION_BRANCH_PATTERN.test(triggerBranch || '');
  if (!trustedWorkflowRun && !trustedStabilizationPush) {
    return failure('Audit trigger is not a main Production completion or an approved stabilization-branch push.');
  }

  if (!latestDeploymentRun
    || !Number.isSafeInteger(latestDeploymentRun.id)
    || latestDeploymentRun.id <= 0
    || !SHA_PATTERN.test(latestDeploymentRun.headSha || '')
    || latestDeploymentRun.branch !== 'main'
    || !['push', 'workflow_dispatch'].includes(latestDeploymentRun.event)
    || latestDeploymentRun.conclusion !== 'success'
    || latestDeploymentRun.repository !== expectedRepository
    || latestDeploymentRun.headRepository !== expectedRepository
    || latestDeploymentRun.deployJobConclusion !== 'success'
    || latestDeploymentRun.deployStepConclusion !== 'success') {
    return failure('No latest successful Production run with a successful exact-commit Cloudflare deployment step could be selected.');
  }

  return {
    decision: 'audit',
    reason: 'Selected the latest successful Production run with a successful exact-commit Cloudflare deploy job and step; live health must report this same SHA.',
    productionRunId: latestDeploymentRun.id,
    productionRunNumber: latestDeploymentRun.runNumber,
    headSha: latestDeploymentRun.headSha,
  };
}

export function evaluateCloudflareAuditCompletion({
  classifyResult,
  liveJobResult,
  expectedWorkerSha,
  verifiedWorkerSha,
}) {
  const failures = [];
  if (classifyResult !== 'success') failures.push(`classifier job result was ${classifyResult || 'missing'}`);
  if (liveJobResult !== 'success') failures.push(`live browser/health job result was ${liveJobResult || 'missing'}`);
  if (!SHA_PATTERN.test(expectedWorkerSha || '')) failures.push('selected Production deployment SHA is missing or malformed');
  if (!SHA_PATTERN.test(verifiedWorkerSha || '')) failures.push('live browser/health job did not publish a verified Worker SHA');
  if (expectedWorkerSha && verifiedWorkerSha && expectedWorkerSha !== verifiedWorkerSha) {
    failures.push(`live Worker SHA ${verifiedWorkerSha} does not match selected Production SHA ${expectedWorkerSha}`);
  }
  return failures.length
    ? { success: false, reason: failures.join('; ') }
    : { success: true, reason: `live browser and health checks verified Worker SHA ${verifiedWorkerSha}` };
}
