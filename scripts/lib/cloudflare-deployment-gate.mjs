export function classifyCloudflareAuditGate({
  repository,
  expectedRepository = 'templateapp67-oss/studioflow',
  branch,
  productionRunConclusion,
  deployJobConclusion,
  deployStepConclusion,
}) {
  if (repository !== expectedRepository || branch !== 'main') {
    return { decision: 'pending', reason: 'Source is not a Production run for main in the reviewed repository.' };
  }

  if (deployStepConclusion === 'success') {
    return {
      decision: 'audit',
      reason: 'Production confirmed the exact-commit Cloudflare Worker deployment step completed; run live health and browser audits.',
    };
  }

  if (deployStepConclusion === 'failure' || deployJobConclusion === 'failure') {
    return {
      decision: 'failure',
      reason: 'Production attempted the Cloudflare Worker deployment and it failed before exact-commit verification completed.',
    };
  }

  if (deployJobConclusion === 'success') {
    return {
      decision: 'failure',
      reason: 'The Production Cloudflare Worker job succeeded without a successful exact-commit deployment step; refusing an unverifiable audit.',
    };
  }

  if (['skipped', 'cancelled', 'neutral', null, undefined].includes(deployJobConclusion)) {
    return {
      decision: 'pending',
      reason: `Production did not deploy a new Cloudflare Worker SHA (deployment job: ${deployJobConclusion ?? 'not reported'}; workflow: ${productionRunConclusion ?? 'unknown'}). This is a gated/not-deployed release, not a live-health failure.`,
    };
  }

  return {
    decision: 'pending',
    reason: `Production deployment state is not terminal (${deployJobConclusion}); exact-SHA audit is deferred.`,
  };
}
