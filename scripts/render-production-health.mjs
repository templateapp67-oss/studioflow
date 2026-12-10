import { pathToFileURL } from 'node:url';

const SHA_PATTERN = /^[a-f0-9]{40}$/i;

function diagnosticText(observation) {
  switch (observation.kind) {
    case 'http':
      return `HTTP ${observation.status} from the health endpoint`;
    case 'invalid-json':
      return `HTTP ${observation.status} returned non-JSON health data`;
    case 'health-status':
      return `health.status was ${JSON.stringify(observation.status)}`;
    case 'commit-mismatch':
      return `health endpoint reports commit ${observation.commit ?? '(missing)'}, expected ${observation.expected}`;
    case 'transport':
      return `health request failed (${observation.errorName}${observation.code ? `, ${observation.code}` : ''})`;
    default:
      return 'no health response was observed';
  }
}

export async function waitForExactCommitHealth({
  url,
  expectedCommit,
  fetchImpl = fetch,
  attempts = 150,
  intervalMs = 10_000,
  timeoutMs = 15_000,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onAttempt = () => {},
}) {
  if (!url) throw new Error('PREVIEW_URL is required for the Render health check.');
  if (!SHA_PATTERN.test(expectedCommit ?? '')) {
    throw new Error('EXPECTED_RENDER_SHA must be a 40-character commit SHA.');
  }
  if (!Number.isInteger(attempts) || attempts < 1) throw new Error('Health-check attempts must be a positive integer.');
  const endpoint = new URL('/api/health', url);
  let lastObservation = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(endpoint, {
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: 'application/json' },
      });
      if (response.status !== 200) {
        lastObservation = { kind: 'http', status: response.status };
      } else {
        let health;
        try {
          health = await response.json();
        } catch {
          lastObservation = { kind: 'invalid-json', status: response.status };
        }
        if (health && health.status !== 'ok') {
          lastObservation = { kind: 'health-status', status: health.status ?? null };
        } else if (health?.status === 'ok' && health.commit !== expectedCommit) {
          lastObservation = {
            kind: 'commit-mismatch',
            commit: typeof health.commit === 'string' ? health.commit : null,
            expected: expectedCommit,
          };
        } else if (health?.status === 'ok' && health.commit === expectedCommit) {
          onAttempt({ attempt, outcome: 'healthy', commit: health.commit });
          return { attempt, commit: health.commit, endpoint: endpoint.origin + endpoint.pathname };
        }
      }
    } catch (error) {
      lastObservation = {
        kind: 'transport',
        errorName: error?.name || 'Error',
        code: typeof error?.cause?.code === 'string' ? error.cause.code : null,
      };
    }

    onAttempt({ attempt, outcome: 'retry', diagnostic: diagnosticText(lastObservation) });
    if (attempt < attempts) await sleep(intervalMs);
  }

  const diagnostic = diagnosticText(lastObservation);
  const staleSha = lastObservation?.kind === 'commit-mismatch';
  throw new Error(
    staleSha
      ? `Render deployment mismatch after ${attempts} health checks: ${diagnostic}. The Production workflow reported a successful deployment, but the live origin is not serving that SHA.`
      : `Render health failed after ${attempts} health checks: ${diagnostic}. The Production workflow reported a successful deployment; inspect Render health/deployment logs.`,
  );
}

async function main() {
  const expectedCommit = process.env.EXPECTED_RENDER_SHA || '';
  const result = await waitForExactCommitHealth({
    url: process.env.PREVIEW_URL || '',
    expectedCommit,
    attempts: Number.parseInt(process.env.RENDER_HEALTH_ATTEMPTS || '150', 10),
    intervalMs: Number.parseInt(process.env.RENDER_HEALTH_INTERVAL_MS || '10000', 10),
    timeoutMs: Number.parseInt(process.env.RENDER_HEALTH_TIMEOUT_MS || '15000', 10),
    onAttempt: ({ attempt, outcome, diagnostic, commit }) => {
      if (outcome === 'healthy') {
        console.log(`Verified Render production health for exact commit ${commit} after ${attempt} check(s).`);
      } else if (attempt === 1 || attempt % 15 === 0 || attempt === Number.parseInt(process.env.RENDER_HEALTH_ATTEMPTS || '150', 10)) {
        console.log(`Render health check ${attempt}: ${diagnostic}`);
      }
    },
  });
  console.log(`Render health endpoint verified: ${result.endpoint}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Render health check failed.');
    process.exitCode = 1;
  });
}
