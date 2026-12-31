// Discover the typed auth/redirect/storefront regressions from the offline
// verification runner. The TSX session fixture needs the repository's asset
// loader; the other three are plain TypeScript entrypoints.
import { spawnSync } from 'node:child_process';

const suites = [
  ['scripts/verify-auth-navigation-security.ts', []],
  ['scripts/verify-auth-url-hardening.ts', []],
  ['scripts/verify-storefront-path-validation.ts', []],
  ['scripts/verify-auth-session-recovery.tsx', ['--loader', './scripts/tsx-asset-loader.mjs']],
];

for (const [file, extraArgs] of suites) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', ...extraArgs, file], {
    stdio: 'inherit',
    env: { ...process.env, SUPPRESS_DEPRECATION: '1' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

console.log('PASS: typed auth navigation, callback URL, session recovery and storefront path regressions.');
