// Exercise the new UI using actual React components and a mock Supabase
// function; production credentials, WhatsApp, CAPTCHA and Auth are not used.
import {build} from 'esbuild';
import {spawnSync} from 'node:child_process';
const built=await build({entryPoints:['scripts/verify-openwa-registration-ui.tsx'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,jsx:'automatic',
  loader:{'.css':'empty','.jpg':'dataurl','.png':'dataurl','.webp':'dataurl','.svg':'dataurl'},
  define:{'import.meta.env':'{"VITE_NEXORA_REGISTRATION_OTP_ENABLED":"true"}'},
  plugins:[{name:'fixture',setup(b){
    b.onResolve({filter:/^(\.\/supabase|\.\.\/lib\/supabase)$/},()=>({path:'supabase',namespace:'fixture'}));
    b.onResolve({filter:/^\.\/TurnstileWidget$/},()=>({path:'turnstile',namespace:'fixture'}));
    b.onLoad({filter:/^supabase$/,namespace:'fixture'},()=>({contents:'export const supabase=globalThis.__registrationSupabase; export const captureReferral=()=>"";',loader:'js',resolveDir:process.cwd()}));
    b.onLoad({filter:/^turnstile$/,namespace:'fixture'},()=>({contents:'import React from "react"; export const turnstileConfigured=true; export const registrationTurnstileConfigured=true; export function TurnstileWidget(props){return React.createElement("button",{type:"button","data-testid":"human-fixture",onClick:()=>props.onToken("fixture-human-token")},"Human check");}',loader:'js',resolveDir:process.cwd()}));
  }}]});
const result=spawnSync(process.execPath,['--input-type=module'],{input:built.outputFiles[0].text,stdio:['pipe','inherit','inherit']});
if(result.error)throw result.error;process.exitCode=result.status??1;
