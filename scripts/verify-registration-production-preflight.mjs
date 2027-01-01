import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registrationProductionPreflight} from './registration-production-preflight.mjs';
const env={VITE_NEXORA_REGISTRATION_OTP_ENABLED:'true',VITE_SUPABASE_URL:'https://zilwgiuiygqqardzutxi.supabase.co',VITE_SUPABASE_ANON_KEY:'sb_publishable_mock',VITE_NEXORA_REGISTRATION_TURNSTILE_SITE_KEY:'fixture-site-key',NEXORA_REGISTRATION_PRODUCTION_GATEWAY_ORIGIN:'https://otp.nexorasalon.online'};
let calls=[];
const mock=(failure='')=>async(url,options)=>{
 calls.push({url,options});
 if(url.endsWith('/health'))return Response.json({ok:true,service:'openwa-otp',provider:'baileys',whatsappReady:failure!=='sender',activeSenders:1,recipientMode:failure==='recipient'?'fixed':'any-valid-indian-number'});
 if(url.includes('/rest/v1/'))return failure==='db'?new Response(null,{status:404}):Response.json(failure!=='disabled-rollout');
 assert.equal(JSON.parse(options.body).action,'production-readiness-check');
 return new Response(null,{status:failure==='edge'?503:400});
};
assert.match(await registrationProductionPreflight({},mock()),/disabled/);assert.equal(calls.length,0);
for(const overrides of [{VITE_NEXORA_REGISTRATION_OTP_ENABLED:'typo'},{VITE_NEXORA_REGISTRATION_TURNSTILE_SITE_KEY:''},{VITE_SUPABASE_URL:'https://jocmdjrqdhesvbmrlnko.supabase.co'},{NEXORA_REGISTRATION_PRODUCTION_GATEWAY_ORIGIN:'https://otp-preview.nexorasalon.online'},{VITE_SUPABASE_ANON_KEY:'sb_secret_mock'},{VITE_SUPABASE_ANON_KEY:'header.'+Buffer.from(JSON.stringify({role:'service_role'})).toString('base64url')+'.signature'}]){
 await assert.rejects(registrationProductionPreflight({...env,...overrides},mock()));
}
assert.equal(calls.length,0);
for(const failure of ['sender','recipient','db','disabled-rollout','edge'])await assert.rejects(registrationProductionPreflight(env,mock(failure)));
calls=[];
assert.match(await registrationProductionPreflight(env,mock()),/no OTP sent/);
assert.equal(calls.length,3);
for(const {options} of calls)assert.equal(options.redirect,'error');
const workflow=readFileSync('.github/workflows/production.yml','utf8');
assert.match(workflow,/VITE_NEXORA_REGISTRATION_OTP_ENABLED:.*vars\.VITE_NEXORA_REGISTRATION_OTP_ENABLED/);
assert.match(workflow,/VITE_NEXORA_REGISTRATION_TURNSTILE_SITE_KEY:.*vars\.VITE_NEXORA_REGISTRATION_TURNSTILE_SITE_KEY/);
assert.match(workflow,/node scripts\/registration-production-preflight\.mjs\s+npm run build:cloudflare/);
console.log('PASS disabled-by-default production rollout, dedicated configuration, healthy gateway, migrations and non-sending Edge preflight');
