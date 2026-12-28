import {build} from 'esbuild';
import {spawnSync} from 'node:child_process';

for (const mode of ['development','production']) {
  const env = { DEV: mode === 'development', PROD: mode === 'production', MODE: mode, SSR: false,
    VITE_SUPABASE_URL: 'https://zilwgiuiygqqardzutxi.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_offline_fixture' };
  const result = await build({
    entryPoints: ['scripts/verify-screen-recovery.tsx'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    jsx: 'automatic',
    write: false,
    define: { 'import.meta.env': JSON.stringify(env) },
    plugins: [{ name: 'test-image-stubs', setup(build) {
      build.onLoad({ filter: /\.(png|jpe?g|webp)$/ }, () => ({ contents: 'export default "https://example.com/test-image.jpg";', loader: 'js' }));
      build.onLoad({ filter: /\.css$/ }, () => ({ contents: 'export default "";', loader: 'js' }));
    }}],
  });
  const checked = spawnSync(process.execPath, ['--input-type=module'], {
    input: result.outputFiles[0].text,
    env: { ...process.env, STUDIOFLOW_ERROR_BOUNDARY_MODE: mode },
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  if (checked.error) throw checked.error;
  if (checked.status !== 0) {
    process.exitCode = checked.status ?? 1;
    break;
  }
}
