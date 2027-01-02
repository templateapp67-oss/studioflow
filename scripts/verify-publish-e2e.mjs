import {build} from 'esbuild';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const result=await build({
  entryPoints:['scripts/verify-publish-e2e.tsx'],
  bundle:true,
  platform:'node',
  format:'esm',
  packages:'external',
  write:false,
  // esbuild does not populate Vite's import.meta.env from process.env. Without
  // an explicit fixture, the browser client falls back to the live project.
  define:{'import.meta.env':JSON.stringify({
    VITE_SUPABASE_URL:'https://studioflow-preview.invalid',
    VITE_SUPABASE_PUBLISHABLE_KEY:'studioflow-offline-preview-fixture-key',
  })},
  loader:{'.css':'empty','.jpg':'dataurl','.png':'dataurl','.webp':'dataurl'},
});
const offlineGuard=fileURLToPath(new URL('./offline-browser.cjs',import.meta.url));
const checked=spawnSync(process.execPath,['--require',offlineGuard,'--input-type=module'],{
  input:result.outputFiles[0].text,
  stdio:['pipe','inherit','inherit'],
});
if(checked.error)throw checked.error;
process.exitCode=checked.status??1;
