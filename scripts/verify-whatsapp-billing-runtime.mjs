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
const state={
  credits:0,fetches:[],receipts:[],member:true,refund:0,authorized:true,
  verifiedLinkStatus:'paid',claimedJobs:[],jobUpdates:[],providerStatus:200,
  senderConnected:true,reservations:[],wallet:null,
};
const db={
  auth:{getUser:async()=>({data:{user:state.authorized?{id:owner}:null}})},
  from(table){
    let filters={},op='select',values;
    const q={
      select:()=>q,
      eq:(k,v)=>{filters[k]=v;return q},
      match:(v)=>{Object.assign(filters,v);return q},
      in:()=>q,
      upsert:(v,options)=>{op='upsert';values=v;assert.equal(options.onConflict,'owner_id');assert.equal(options.ignoreDuplicates,true);return q},
      update:(v)=>{op='update';values=v;return q},
      maybeSingle:async()=>run(),
      then:(resolve,reject)=>Promise.resolve(run()).then(resolve,reject),
    };
    function run(){
      if(table==='wa_topups'&&op==='select')
        return {data:Object.entries(filters).every(([k,v])=>row[k]===v)?row:null};
      if(table==='wa_topups'&&op==='update'){
        if(Object.entries(filters).every(([k,v])=>row[k]===v))Object.assign(row,values);
        return {data:null,error:null};
      }
      if(table==='whatsapp_wallets'&&op==='upsert'){
        assert.equal(values.owner_id,owner);
        state.wallet??={owner_id:owner,balance:0};
        return {data:null,error:null};
      }
      if(table==='wa_settings')return {data:{flags:{automation:true},rules:{confirmed:true},provider:'cloud'}};
      if(table==='wa_contacts')return {data:{name:'Fixture customer',consent_at:new Date().toISOString(),consent_source:'fixture',stopped:false}};
      if(table==='wa_templates')return {data:{approved:true,provider:'cloud',purpose:'confirmed',provider_name:'fixture_template',locale:'en_US'}};
      if(table==='salon_whatsapp_connections')
        return {data:state.senderConnected?{webhook_subscribed:true}:null};
      if(table==='salon_whatsapp_conversations')return {data:{flow_state:{}}};
      if(table==='wa_jobs'&&op==='update'){state.jobUpdates.push(values);return {data:null,error:null};}
      throw Error('Unexpected billing table '+table+' '+op);
    }
    return q;
  },
  async rpc(name,args){
    if(name==='wa_credit'){
      assert.deepEqual([args.i,args.ref,args.pay,args.paise],[row.id,row.reference,pay.id,row.amount]);
      assert.ok(state.wallet,'the wallet is initialized before crediting');
      if(row.status==='paid'&&row.payment_id===args.pay)return {data:false};
      assert.equal(row.status,'pending');
      row.status='paid';
      row.payment_id=args.pay;
      state.wallet.balance+=args.paise;
      state.credits++;
      return {data:true};
    }
    if(name==='wa_access')return {data:true};
    if(name==='wa_reserve'){state.reservations.push(args);return {data:{ok:true,included_quota_used:0,wallet_debited:12}};}
    if(name==='wa_claim')return {data:state.claimedJobs.splice(0)};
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
    WA_HUB_WORKER:'fixture-worker-secret-with-more-than-32-characters',
    META_GRAPH_API_VERSION:'v27.0',
    WA_HUB_TENANTS:JSON.stringify({[owner]:{callback:secret,numberId:'123456',token:'fixture-cloud-token'}})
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
    if(String(url).startsWith('https://api.razorpay.com/'))
      assert.equal(options.headers.Authorization,'Basic '+btoa('rzp_live_fixture_not_real:fixture-only'));
    if(url.endsWith('/payment_links/'+row.reference))
      return Response.json({...link,status:state.verifiedLinkStatus,payments:[{payment_id:state.member?pay.id:'pay_other',status:'captured',amount:500}]});
    if(url.endsWith('/payments/'+pay.id))return Response.json({...pay,amount_refunded:state.refund});
    if(url.endsWith('/123456/messages')){
      assert.equal(options.headers.Authorization,'Bearer fixture-cloud-token');
      if(state.providerStatus>=400)
        return Response.json({error:{message:'Fixture rejection'}},{status:state.providerStatus});
      return Response.json({messages:[{id:'wamid.fixture'}]});
    }
    throw Error('Unexpected network call');
  },
};
vm.runInNewContext(ts.transpileModule(readFileSync('supabase/functions/salon-wa-hub/index.ts','utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
}).outputText,runtime);
assert.equal(typeof handler,'function');
const signed=(path,body,header='x-razorpay-signature',good=true,eventId='evt_fixture')=>{
  const raw=JSON.stringify(body);
  const sig=createHmac('sha256',secret).update(raw).digest('hex');
  return new Request('https://test.invalid/salon-wa-hub/'+path,{method:'POST',body:raw,
    headers:{[header]:good?sig:'0'.repeat(64),'x-razorpay-event-id':eventId}});
};
const api=(body)=>new Request('https://test.invalid/salon-wa-hub',{method:'POST',body:JSON.stringify(body),headers:{authorization:'Bearer fixture'}});
// Reuse is permitted only while the top-up is pending. Mirror the wallet
// initialization and paid transition performed by the actual billing RPC.
assert.equal((await handler(api({action:'billing_topup',owner:'other-owner',request,amount:500}))).status,403);
assert.equal(state.wallet,null);
const replay=await handler(api({action:'billing_topup',owner,request,amount:500}));
assert.equal(replay.status,200);
assert.equal((await replay.json()).url,row.checkout_url);
assert.equal(state.wallet.balance,0);
const amountConflict=await handler(api({action:'billing_topup',owner,request,amount:600}));
assert.equal(amountConflict.status,409);
assert.equal((await amountConflict.json()).error,'Existing top-up request. Check payment history.');
const autoPay=await handler(api({action:'billing_preferences',owner,auto:true,threshold:100,amount:500}));
assert.equal(autoPay.status,409);
assert.equal((await autoPay.json()).action,'mandate_required');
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
assert.equal(row.status,'paid');
assert.equal(state.wallet.balance,500);
const paidReplay=await handler(api({action:'billing_topup',owner,request,amount:500}));
assert.equal(paidReplay.status,409);
assert.equal((await paidReplay.json()).error,'Existing top-up request. Check payment history.');
assert.equal(state.wallet.balance,500);
const callback={owner,id:'early-message',status:'read',timestamp:Date.now()};
assert.equal((await handler(signed('aisensy',callback,'x-hub-signature',false))).status,401);
assert.equal((await handler(signed('aisensy',{...callback,timestamp:0},'x-hub-signature'))).status,401);
assert.equal((await handler(signed('aisensy',callback,'x-hub-signature'))).status,200);
assert.equal(state.receipts[0].external,'early-message');

// Separate lifecycle scenarios use a pending fixture, not the credited one.
row.status='pending';
const expiredLink={...link,status:'expired'};
state.verifiedLinkStatus='expired';
assert.equal((await handler(signed('billing-webhook',{event:'payment_link.expired',payload:{payment_link:{entity:expiredLink}}},'x-razorpay-signature',true,'evt_expired'))).status,200);
assert.equal(row.status,'expired','signed and independently verified expiry moves the request out of pending');
row.status='pending';
const cancelledLink={...link,status:'cancelled'};
state.verifiedLinkStatus='cancelled';
assert.equal((await handler(signed('billing-webhook',{event:'payment_link.cancelled',payload:{payment_link:{entity:cancelledLink}}},'x-razorpay-signature',true,'evt_cancelled'))).status,200);
assert.equal(row.status,'cancelled');
row.status='paid';
assert.equal((await handler(signed('billing-webhook',{event:'payment_link.cancelled',payload:{payment_link:{entity:cancelledLink}}},'x-razorpay-signature',true,'evt_late_cancel'))).status,200);
assert.equal(row.status,'paid','late cancel/expiry cannot downgrade a credited top-up');

const job={id:'33333333-3333-4333-8333-333333333333',owner_id:owner,phone:'919000000000',
  module:'automation',event:'confirmed',template:'confirmed_en',args:[],run_at:new Date().toISOString(),state:'sending'};
const worker=()=>new Request('https://test.invalid/salon-wa-hub/worker',{
  method:'POST',body:'{}',headers:{authorization:'Bearer fixture-worker-secret-with-more-than-32-characters'},
});
state.verifiedLinkStatus='paid';
state.claimedJobs=[job];state.providerStatus=400;
assert.equal((await handler(worker())).status,200);
assert.equal(state.jobUpdates.at(-1).state,'failed',
  'a confirmed provider 4xx must drive the SQL trigger to release its overage reservation');
state.claimedJobs=[{...job,id:'44444444-4444-4444-8444-444444444444'}];state.providerStatus=503;
assert.equal((await handler(worker())).status,200);
assert.equal(state.jobUpdates.at(-1).state,'check',
  'a provider 5xx must remain in reconciliation instead of refunding a possibly accepted message');
state.claimedJobs=[{...job,id:'55555555-5555-4555-8555-555555555555'}];
state.senderConnected=false;state.providerStatus=200;
const reservationsBeforeMissingSender=state.reservations.length;
assert.equal((await handler(worker())).status,200);
assert.equal(state.jobUpdates.at(-1).state,'blocked',
  'a disconnected sender is blocked before an overage reservation');
assert.equal(state.reservations.length,reservationsBeforeMissingSender);

console.log('PASS billing handler: signature/amount/member/refund checks, idempotent credit, top-up reuse and terminal lifecycle, AutoPay disabled, signed callbacks, and definite-vs-ambiguous dispatch failures. No live operations.');
