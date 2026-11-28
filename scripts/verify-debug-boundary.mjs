import {build} from 'esbuild';
import {spawnSync} from 'node:child_process';

for (const mode of ['production','development']) {
  const result=await build({
    entryPoints:['scripts/verify-debug-boundary.tsx'],
    bundle:true,
    platform:'node',
    format:'esm',
    packages:'external',
    jsx:'automatic',
    write:false,
    define:{'import.meta.env':JSON.stringify({DEV:mode==='development',PROD:mode==='production',MODE:mode,SSR:false})},
    plugins:[{name:'test-image-stubs',setup(build){
      build.onLoad({filter:/\.(png|jpe?g|webp)$/},()=>({contents:'export default "https://example.com/test-image.jpg";',loader:'js'}));
      build.onLoad({filter:/\.css$/},()=>({contents:'export default "";',loader:'js'}));
    }}],
  });
  const checked=spawnSync(process.execPath,['--input-type=module'],{
    input:result.outputFiles[0].text,
    env:{...process.env,STUDIOFLOW_DEBUG_TEST_MODE:mode},
    stdio:['pipe','inherit','inherit'],
  });
  if(checked.error)throw checked.error;
  if(checked.status!==0){
    process.exitCode=checked.status??1;
    break;
  }
}
