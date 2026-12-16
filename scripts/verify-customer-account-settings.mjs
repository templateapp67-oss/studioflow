import {build} from 'esbuild';import {spawnSync} from 'node:child_process';
const result=await build({entryPoints:['scripts/verify-customer-account-settings.tsx'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,
 define:{'import.meta.env':JSON.stringify({
   VITE_SUPABASE_URL:'https://customer-test.invalid',
   VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_offline_fixture',
 })},
 banner:{js:'globalThis.fetch = async () => { throw new Error("Network is disabled in customer profile tests"); };'},
 plugins:[{name:'css-stub',setup(build){build.onLoad({filter:/\.css$/},()=>({contents:'export default \"\";',loader:'js'}));}}],loader:{'.css':'empty','.jpg':'dataurl','.png':'dataurl','.webp':'dataurl'}});const checked=spawnSync(process.execPath,['--input-type=module'],{input:result.outputFiles[0].text,stdio:['pipe','inherit','inherit']});if(checked.error)throw checked.error;process.exitCode=checked.status??1;
