// Exercise the actual billing Edge handler in an isolated VM. No live credentials,
// provider requests, messages, wallet charges or database operations.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac, randomBytes, webcrypto } from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';

const owner='11111111-1111-4111-8111-111111111111';
const request='22222222-2222-4222-8222-222222222222';
const row={id:request,owner_id:owner,amount:500,reference:'plink_fixture',status:'pending',checkout_url:'https://rzp.io/i/fixture'};
// Generate an ephemeral test-only HMAC key; never keep a literal signing key in source.
const secret=randomBytes(32).toString('hex');
const link={id:row.reference,reference_id:row.id,status:'paid',currency:'INR',amount:500,amount_paid:500};
const pay={id:'pay_fixture',status:'captured',currency:'INR',amount:500,captured:true,amount_refunded:0};
const state={credits:0,fetches:[],receipts:[],member:true,refund:0,authorized:true};
const db={
  auth:{getUser:async()=>({data:{user:state.authorized?{id:owner}:null}})},
  from(table){
    let filters={};
    const q={select:()=>q,eq:(k,v)=>{filters[k]=v;return q},in:()=>q,
      upsert:()=>q,update:()=>q,maybeSingle:async()=>({data:table==='wa_topups'&&Object.entries(filters).every(([k,v])=>row[k]===v)?row:null}),
      then:(resolve,reject)=>Promise.resolve({data:null}).then(resolve,reject)};
    return q;
  },
  async rpc(name,args){
    if(name==='wa_credit'){
      assert.deepEqual([args.i,args.ref,args.pay,args.paise],[row.id,row.reference,pay.id,row.amount]);
      if(!state.credits)state.credits++;
      return {data:true};
    }
    if(name==='wa_access')return {data:true};
    if(name==='wa_receipt'){state.receipts.push(args);return {data:true};}
    throw Error('Unexpected RPC '+name);
  }
};
let handler;
const exports={};
const runtime={
  exports, module:{exports}, Request, Response, URL, TextEncoder, Uint8Array, AbortSignal,
  crypto:webcrypto, btoa, console,
  Deno:{serve:fn=>{handler=fn},env:{get:key=>({
    SUPABASE_URL:'https://test.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture',
    WA_BILLING_RAZORPAY_KEY_ID:'rzp_live_fixture_not_real',
    WA_BILLING_RAZORPAY_KEY_SECRET:'fixture-only',
    WA_BILLING_WEBHOOK_SECRET:secret,
    WA_HUB_TENANTS:JSON.stringify({[owner]:{callback:secret}})
  })[key]}},
  require(name){
    if(name.startsWith('npm:@supabase/'))return {createClient:()=>db};
    if(name.endsWith('browserCors.ts'))return {isAllowedBrowserOrigin:()=>true,browserCorsHeaders:()=>({})};
    if(name.endsWith('bookingNotificationPreference.ts'))return {};
    throw Error('Unexpected module '+name);
  },
  fetch:async (url,options)=>{
    state.fetches.push(String(url));
    assert.equal(options.redirect,'error');
    assert.equal(options.headers.Authorization,'Basic '+btoa('rzp_live_fixture_not_real:fixture-only'));
    if(url.endsWith('/payment_links/'+row.reference))
      return Response.json({...link,payments:[{payment_id:state.member?pay.id:'pay_other',status:'captured',amount:500}]});
    if(url.endsWith('/payments/'+pay.id))return Response.json({...pay,amount_refunded:state.refund});
    throw Error('Unexpected network call');
  },
};
vm.runInNewContext(ts.transpileModule(readFileSync('supabase/functions/salon-wa-hub/index.ts','utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
}).outputText,runtime);
assert.equal(typeof handler,'function');
const signed=(path,body,header='x-razorpay-signature',good=true)=>{
  const raw=JSON.stringify(body);
  const sig=createHmac('sha256',secret).update(raw).digest('hex');
  return new Request('https://test.invalid/salon-wa-hub/'+path,{method:'POST',body:raw,
    headers:{[header]:good?sig:'0'.repeat(64),'x-razorpay-event-id':'evt_fixture'}});
};
const event={event:'payment_link.paid',payload:{payment_link:{entity:link},payment:{entity:pay}}};
assert.equal((await handler(signed('billing-webhook',event,'x-razorpay-signature',false))).status,401);
assert.equal(state.fetches.length,0);
assert.equal((await handler(signed('billing-webhook',{...event,payload:{...event.payload,payment:{entity:{...pay,amount:1}}}}))).status,409);
assert.equal(state.fetches.length,0);
state.member=false;
assert.equal((await handler(signed('billing-webhook',event))).status,409);
assert.equal(state.credits,0);
state.member=true;state.refund=500;
assert.equal((await handler(signed('billing-webhook',event))).status,409);
assert.equal(state.credits,0);
state.refund=0;
assert.equal((await handler(signed('billing-webhook',event))).status,200);
assert.equal((await handler(signed('billing-webhook',event))).status,200);
assert.equal(state.credits,1,'SQL credits are idempotent (real constraint tested in PGlite fixture)');
const api=(body)=>new Request('https://test.invalid/salon-wa-hub',{method:'POST',body:JSON.stringify(body),headers:{authorization:'Bearer fixture'}});
assert.equal((await handler(api({action:'billing_topup',owner:'other-owner',request,amount:500}))).status,403);
const replay=await handler(api({action:'billing_topup',owner,request,amount:500}));
assert.equal(replay.status,200);
assert.equal((await replay.json()).url,row.checkout_url);
assert.equal((await handler(api({action:'billing_topup',owner,request,amount:600}))).status,409);
assert.equal((await handler(api({action:'billing_preferences',owner,auto:true,threshold:100,amount:500}))).status,409);
const callback={owner,id:'early-message',status:'read',timestamp:Date.now()};
assert.equal((await handler(signed('aisensy',callback,'x-hub-signature',false))).status,401);
assert.equal((await handler(signed('aisensy',{...callback,timestamp:0},'x-hub-signature'))).status,401);
assert.equal((await handler(signed('aisensy',callback,'x-hub-signature'))).status,200);
assert.equal(state.receipts[0].external,'early-message');
console.log('PASS actual billing handler: invalid signature, wrong amount, unrelated captured payment, refund, idempotent replay, tenant authorization, top-up link reuse, AutoPay disabled, early signed callback. No live operations.');
