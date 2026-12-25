import { spawnSync } from 'node:child_process';
const checked = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/verify-fold-send.tsx'], { stdio: 'inherit' });
if (checked.error) throw checked.error;
process.exitCode = checked.status ?? 1;
