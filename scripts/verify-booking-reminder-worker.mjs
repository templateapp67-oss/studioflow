// Phase 08 scheduled reminder worker gate. Runs the real Edge handler in Node
// with a stubbed Supabase client and provider; no network or real recipients.
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bookingId='b8080000-0000-4000-8000-000000000003';
const eventKey=`booking-reminder:${bookingId}:r2`;
const settings={
  SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture-service',
  EMAIL_RETRY_WORKER_TOKEN:'fixture-worker',RESEND_API_KEY:'fixture-resend',
  RESEND_FROM_EMAIL:'Nexora <booking@example.invalid>',
};
let jobs=[];
let current={id:bookingId,status:'confirmed',slot_revision:2,starts_at:new Date(Date.now()+12*3600_000).toISOString(),ends_at:new Date(Date.now()+12.5*3600_000).toISOString()};
let currentError=null;
const marks=[];
const terminal=async()=>({data:null,error:null});
const db={
  rpc:async(name,args)=>{
    if(name==='studioflow_email_claim_due'){const claimed=jobs;jobs=[];return {data:claimed,error:null};}
    if(name==='studioflow_email_mark_sent'){marks.push({name,args});return {data:true,error:null};}
    if(name==='studioflow_email_mark_failed'){marks.push({name,args});return {data:true,error:null};}
    if(name==='claim_subscription_payment_success_email_jobs')return {data:[],error:null};
    throw new Error(`Unexpected RPC ${name}`);
  },
  from(table){
    if(table==='studioflow_email_suppressions')return {select(){return {eq(){return {maybeSingle:async()=>({data:null,error:null})}}}}};
    assert.equal(table,'studioflow_bookings');
    return {select(){return {eq(){return {maybeSingle:async()=>({data:current,error:currentError})}}}}};
  },
};
globalThis.__bookingReminderDb=db;
globalThis.Deno={env:{get:name=>settings[name]||''},serve:handler=>{globalThis.__bookingReminderHandler=handler;}};
const bundled=await build({
  entryPoints:['supabase/functions/studioflow-email-retry/index.ts'],bundle:true,format:'esm',platform:'node',write:false,
  plugins:[{name:'supabase-test-client',setup(builder){
    builder.onResolve({filter:/^npm:@supabase\/supabase-js@/},()=>({path:'supabase-client',namespace:'fixture'}));
    builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export function createClient(){return globalThis.__bookingReminderDb}',loader:'js'}));
  }}],
});
await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const handler=globalThis.__bookingReminderHandler;
assert.equal(typeof handler,'function');
const request=()=>new Request('https://example.invalid/functions/v1/studioflow-email-retry',{
  method:'POST',headers:{'x-email-worker-token':settings.EMAIL_RETRY_WORKER_TOKEN,'content-type':'application/json'},body:'{}',
});
const reminderJob=(revision=2)=>({
  event_key:`booking-reminder:${bookingId}:r${revision}`,kind:'booking_reminder',booking_id:bookingId,
  recipient_email:'customer@example.invalid',email_payload:{bookingData:{
    bookingId,bookingReference:'REF-STABLE',recipientEmail:'customer@example.invalid',slotRevision:revision,
    payload:{clientName:'QA Customer',salonName:'QA Salon',serviceName:'Haircut',stylistName:'QA Stylist',
      date:'2030-01-08',time:'11:00',servicePrice:800,amountPaid:200},
  }},
});
let providerCalls=[];
globalThis.fetch=async(url,init)=>{providerCalls.push({url,headers:new Headers(init.headers),body:JSON.parse(init.body)});return Response.json({id:'email_qa'});};

jobs=[reminderJob()];
let response=await handler(request());
assert.equal(response.status,200);
assert.equal(providerCalls.length,1,'current due reminder is sent once');
assert.equal(providerCalls[0].url,'https://api.resend.com/emails');
assert.equal(providerCalls[0].headers.get('Idempotency-Key'),`nexora/${eventKey}`);
assert.match(providerCalls[0].body.subject,/Appointment reminder — REF-STABLE/);
assert.match(providerCalls[0].body.text,/2030-01-08/);
assert.match(providerCalls[0].body.text,/11:00/);
assert.ok(marks.some(mark=>mark.name==='studioflow_email_mark_sent'&&mark.args.p_event_key===eventKey));

for(const state of [
  {...current,slot_revision:3},
  {...current,status:'cancelled'},
  {...current,starts_at:new Date(Date.now()+30*3600_000).toISOString()},
]){
  jobs=[reminderJob()];providerCalls=[];marks.length=0;current=state;
  response=await handler(request());
  assert.equal(response.status,200);
  assert.equal(providerCalls.length,0,'stale/cancelled/early reminder never calls the provider');
  assert.ok(marks.some(mark=>mark.name==='studioflow_email_mark_failed'&&mark.args.p_error_code==='stale_booking_reminder'&&mark.args.p_retryable===false));
}

jobs=[reminderJob()];providerCalls=[];marks.length=0;currentError={message:'qa temporary'};
response=await handler(request());
assert.equal(response.status,200);
assert.equal(providerCalls.length,0);
assert.ok(marks.some(mark=>mark.name==='studioflow_email_mark_failed'&&mark.args.p_error_code==='reminder_verification_unavailable'&&mark.args.p_retryable===true),'verification outage remains retryable');

console.log('PASS: Phase 08 scheduled reminder worker renders the current revision with the shared template, deduplicates by revision, and suppresses stale/cancelled/early sends. No real email was sent.');
