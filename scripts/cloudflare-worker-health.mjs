import { pathToFileURL } from 'node:url';

const SHA_PATTERN = /^[a-f0-9]{40}$/i;

function diagnosticText(observation) {
  switch (observation.kind) {
    case 'http':
      return `HTTP ${observation.status} from the Worker health endpoint`;
    case 'invalid-json':
      return `HTTP ${observation.status} returned non-JSON Worker health data`;
    case 'health-status':
      return `health.status was ${JSON.stringify(observation.status)}`;
    case 'commit-mismatch':
      return `Worker health reports commit ${observation.commit ?? '(missing)'}, expected ${observation.expected}`;
    case 'transport':
      return `health request failed (${observation.errorName}${observation.code ? `, ${observation.code}` : ''})`;
    default:
      return 'no Worker health response was observed';
  }
}

export async function waitForCloudflareWorkerHealth({
  url,
  expectedCommit,
  fetchImpl = fetch,
  attempts = 60,
  intervalMs = 5_000,
  timeoutMs = 15_000,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onAttempt = () => {},
}) {
  if (!url) throw new Error('PREVIEW_URL is required for the Cloudflare Worker health check.');
  if (!SHA_PATTERN.test(expectedCommit ?? '')) {
    throw new Error('EXPECTED_CLOUDFLARE_SHA must be a 40-character commit SHA.');
  }
  if (!Number.isInteger(attempts) || attempts < 1) throw new Error('Health-check attempts must be a positive integer.');

  const endpoint = new URL('/api/health', url);
  let lastObservation = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(endpoint, {
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: 'application/json', 'cache-control': 'no-cache' },
      });
      if (response.status !== 200) {
        lastObservation = { kind: 'http', status: response.status };
      } else {
        let health;
        try { health = await response.json(); }
        catch { lastObservation = { kind: 'invalid-json', status: response.status }; }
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
      ? `Cloudflare Worker deployment mismatch after ${attempts} health checks: ${diagnostic}. The deploy command completed, but the public origin is not serving that SHA.`
      : `Cloudflare Worker health failed after ${attempts} health checks: ${diagnostic}. Inspect the Worker deployment and runtime logs.`,
  );
}

async function main() {
  const expectedCommit = process.env.EXPECTED_CLOUDFLARE_SHA || '';
  const result = await waitForCloudflareWorkerHealth({
    url: process.env.PREVIEW_URL || '',
    expectedCommit,
    attempts: Number.parseInt(process.env.CLOUDFLARE_HEALTH_ATTEMPTS || '60', 10),
    intervalMs: Number.parseInt(process.env.CLOUDFLARE_HEALTH_INTERVAL_MS || '5000', 10),
    timeoutMs: Number.parseInt(process.env.CLOUDFLARE_HEALTH_TIMEOUT_MS || '15000', 10),
    onAttempt: ({ attempt, outcome, diagnostic, commit }) => {
      if (outcome === 'healthy') {
        console.log(`Verified Cloudflare Worker health for exact commit ${commit} after ${attempt} check(s).`);
      } else if (attempt === 1 || attempt % 12 === 0 || attempt === Number.parseInt(process.env.CLOUDFLARE_HEALTH_ATTEMPTS || '60', 10)) {
        console.log(`Cloudflare Worker health check ${attempt}: ${diagnostic}`);
      }
    },
  });
  console.log('Cloudflare Worker health endpoint verified: ' + result.endpoint);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Cloudflare Worker health check failed.');
    process.exitCode = 1;
  });
}
