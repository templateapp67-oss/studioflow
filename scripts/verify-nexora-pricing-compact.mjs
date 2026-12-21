import {build} from 'esbuild';
import {spawnSync} from 'node:child_process';
const result=await build({entryPoints:['scripts/verify-nexora-pricing-compact.tsx'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,plugins:[{name:'test-image-stubs',setup(build){
  // The interaction test exercises bundled prices without querying a hosted project.
  build.onResolve({filter:/nexoraLandingData$/}, args => args.kind === "dynamic-import" ? {path: args.path, namespace: "pricing-fixture"} : undefined);
  build.onLoad({filter:/.*/, namespace:"pricing-fixture"},()=>({
    contents:'export async function loadLandingDbContent() { return null; }',loader:'js'
  }));
  build.onLoad({filter:/\.(png|jpe?g|webp)$/},()=>({contents:'export default "https://example.com/test-image.jpg";',loader:'js'}));build.onLoad({filter:/\.css$/},()=>({contents:'export default "";',loader:'js'}));}}]});
for (const mode of ['interaction', 'server']) {
  const checked = spawnSync(process.execPath, ['--input-type=module', '-', mode], {
    input: result.outputFiles[0].text, stdio: ['pipe', 'inherit', 'inherit']
  });
  if (checked.error) throw checked.error;
  if (checked.status !== 0) process.exit(checked.status ?? 1);
}
