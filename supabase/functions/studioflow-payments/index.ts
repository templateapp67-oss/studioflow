// Secrets stay in Supabase Edge Function settings, never in the browser bundle.
import { protectSession, protectedResponse } from '../_shared/sessionProtection.ts';
import {createClient} from 'npm:@supabase/supabase-js@2.117.3';
import {signatureMatches,depositPaise,sameSecret} from './payment-security.ts';
import {paymentLinkOrderKey,verifiedLinkPaymentId,verifyLinkPayment} from './payment-link-security.ts';
import { browserCorsHeaders, isAllowedBrowserOrigin } from '../_shared/browserCors.ts';
import { claimWebhookEvent, finishWebhookEvent, resolveWebhookEventId, safeWebhookEventType, webhookReplayToleranceSeconds } from '../_shared/webhookSecurity.ts';
import { safeLogger } from '../_shared/safeLogger.ts';
import { sendBookingReceipts } from './booking-receipts.ts';
import { paymentReceiptTemplate, sendTransactionalEmail } from '../_shared/resendEmail.ts';
const PAYMENT_CORS_HEADERS = 'authorization,apikey,content-type,x-client-info,x-razorpay-signature,x-razorpay-event-id,x-worker-token';

function env(name:string){
  const value=Deno.env.get(name);
  return value?value.trim().replace(/^['"]|['"]$/g,''):'';
}
function razorpayCredentials(){
  const key=env('RAZORPAY_KEY_ID')||env('RZP_KEY_ID')||env('RAZORPAY_KEY');
  const secret=env('RAZORPAY_KEY_SECRET')||env('RZP_KEY_SECRET')||env('RAZORPAY_SECRET');
  const webhookSecret=env('RAZORPAY_WEBHOOK_SECRET')||env('RZP_WEBHOOK_SECRET');
  return {key,secret,webhookSecret,configured:!!key&&!!secret,mode:key.startsWith('rzp_live_')?'live':'test'};
}

Deno.serve(async(req:Request)=>{
  const origin=req.headers.get('origin');
  if(origin&&!isAllowedBrowserOrigin(origin))return new Response(JSON.stringify({error:'Origin not allowed'}),{status:403,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  const cors=browserCorsHeaders(origin,PAYMENT_CORS_HEADERS,'GET,POST,OPTIONS');
  const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json','Cache-Control':'no-store'}});
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  const creds=razorpayCredentials();
  const expectedWebMode=(env('BOOKING_RAZORPAY_MODE')||creds.mode).toLowerCase();
  const validWebMode=expectedWebMode==='test'||expectedWebMode==='live';
  const keyMatchesWebMode=validWebMode&&creds.key.startsWith(`rzp_${expectedWebMode}_`);
  const webOnline=creds.configured&&keyMatchesWebMode;
  const webVenue=env('BOOKING_PAY_AT_VENUE_ENABLED')==='true';
  const onlineReason=webOnline?'available':!validWebMode?'invalid_mode':!creds.configured?'credentials_missing':'mode_mismatch';
  const onlineMessage=webOnline?'Razorpay checkout is ready.':
    onlineReason==='credentials_missing'?'Razorpay is not configured on the payment server. The platform administrator must configure the gateway.':
    onlineReason==='mode_mismatch'?'Razorpay key mode does not match BOOKING_RAZORPAY_MODE.':
    'BOOKING_RAZORPAY_MODE must be either test or live.';
  if(req.method==='GET')return respond({configured:creds.configured,webhookConfigured:!!creds.webhookSecret,mode:creds.mode,
    webCheckout:{online:webOnline,venue:webVenue,mode:expectedWebMode,onlineReason,onlineMessage}});
  if(req.method!=='POST')return respond({error:'POST required'},405);
  try {
    const url=env('SUPABASE_URL')||Deno.env.get('SUPABASE_URL')||'';
    const serviceKey=env('SUPABASE_SERVICE_ROLE_KEY')||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
    if(!url||!serviceKey)return respond({error:'Payment service is missing server credentials.'},500);
    const service=createClient(url,serviceKey,{auth:{persistSession:false}});
    const raw=new Uint8Array(await req.arrayBuffer());
    if(raw.byteLength>20000)return respond({error:'Request too large'},413);
    const webhookSignature=req.headers.get('x-razorpay-signature');
    if(webhookSignature!==null){
      if(!creds.configured||!creds.webhookSecret)return respond({error:'Webhook configuration missing'},503);
      if(!await signatureMatches(creds.webhookSecret,raw,webhookSignature))return respond({error:'Invalid webhook signature'},401);
    }
    const body=raw.byteLength?JSON.parse(new TextDecoder().decode(raw)):{};
    if(!body||typeof body!=='object'||Array.isArray(body))return respond({error:'Invalid JSON request body.'},400);
    const provider=async(path:string,options:RequestInit={})=>{
      if(!creds.configured)throw new Error('Platform payment gateway is not configured. The platform owner must add Razorpay credentials.');
      const response=await fetch(`https://api.razorpay.com/v1/${path}`,{
        ...options,
        headers:{Authorization:`Basic ${btoa(`${creds.key}:${creds.secret}`)}`,'Content-Type':'application/json',...(options.headers||{})},
        signal:AbortSignal.timeout(15000)
      });
      const data=await response.json().catch(()=>({}));
      if(!response.ok){
        const detail=typeof data?.error?.description==='string'?data.error.description:typeof data?.error==='string'?data.error:'';
        throw new Error(detail||'Razorpay request failed. Please try again or contact platform support.');
      }
      return data;
    };
    const recordRefundEvent=async(orderId:string,paymentId:string,refund:any,statusOverride?:string)=>{
      const status=['pending','processed','failed'].includes(statusOverride||refund?.status)
        ? (statusOverride||refund.status) : 'pending';
      const amount=Number(refund?.amount);
      if(typeof refund?.id!=='string'||!Number.isSafeInteger(amount)||amount<1){
        throw new Error('Razorpay returned an incomplete refund record.');
      }
      if(refund?.payment_id&&refund.payment_id!==paymentId){
        throw new Error('Razorpay refund belongs to a different payment.');
      }
      const {data,error}=await service.rpc('studioflow_record_refund_event',{
        p_order:orderId,p_payment:paymentId,p_refund:refund.id,p_amount:amount,
        p_status:status,p_error:status==='failed'?'Razorpay marked the refund as failed.':null
      });
      if(error)throw new Error('Refund status could not be saved to the ledger.');
      return data;
    };
    const refundPayment=async(orderId:string,paymentId:string,amount:number)=>{
      // Reconcile provider-side partial or previously accepted refunds before
      // calculating the remaining balance. A missed webhook cannot create a
      // second refund because the amount ledger and provider idempotency key
      // are both checked before the next POST.
      const existing=await provider('payments/'+encodeURIComponent(paymentId)+'/refunds?count=100');
      const items=Array.isArray(existing?.items)?existing.items:[];
      for(const item of items){
        if(item?.payment_id&&item.payment_id!==paymentId)continue;
        if(typeof item?.id==='string'&&Number.isSafeInteger(Number(item.amount))&&Number(item.amount)>0){
          await recordRefundEvent(orderId,paymentId,item);
        }
      }

      const prepared=await service.rpc('studioflow_prepare_refund_request',{
        p_order:orderId,p_payment:paymentId,p_target_amount:amount
      });
      if(prepared.error)throw new Error('Refund request could not be prepared safely.');
      const request=prepared.data??{};
      if(request.complete===true){
        return {refunded:true,refundPending:false,refundedAmountPaise:Number(request.refunded_amount_paise||amount)};
      }
      if(request.pending===true){
        return {
          refunded:false,refundPending:true,
          pendingRefundAmountPaise:Number(request.pending_amount_paise||0),
          refundedAmountPaise:Number(request.refunded_amount_paise||0),
          remainingAmountPaise:Math.max(0,amount-Number(request.refunded_amount_paise||0)-Number(request.pending_amount_paise||0))
        };
      }
      const refundAmount=Number(request.amount_paise);
      const idempotencyKey=String(request.idempotency_key||'');
      if(!Number.isSafeInteger(refundAmount)||refundAmount<100||! /^[A-Za-z0-9_-]{10,80}$/.test(idempotencyKey)){
        throw new Error('Refund request ledger returned invalid amount or idempotency key.');
      }

      // Razorpay creates refunds on the singular /refund endpoint. Reuse the
      // same persisted key and exact body after timeouts or worker crashes.
      const refund=await provider('payments/'+encodeURIComponent(paymentId)+'/refund',{
        method:'POST',
        headers:{'X-Refund-Idempotency':idempotencyKey},
        body:JSON.stringify({
          amount:refundAmount,speed:'optimum',
          notes:{studioflow_order:orderId}
        })
      });
      const recorded=await recordRefundEvent(orderId,paymentId,refund);
      return {
        refunded:recorded?.status==='refunded',
        refundPending:recorded?.refundStatus==='pending',
        refundId:refund.id,
        refundedAmountPaise:Number(recorded?.refundedAmountPaise||0),
        remainingAmountPaise:Number(recorded?.remainingAmountPaise||0)
      };
    };
const expireUnpaidHolds=async()=>{
    try{await service.rpc('studioflow_expire_unpaid_holds');}catch{/* hold expiry is best-effort */}
  };
  const providerCaptureTime=(payment:any,liveLink?:any)=>{
    // The payment entity documents created_at; some responses also include
    // captured_at. Payment Links expose paid_at, the most authoritative
    // moment the customer completed the link payment.
    const timestamp=(value:unknown)=>{
      const seconds=Number(value);
      if(!Number.isSafeInteger(seconds)||seconds<=0)return null;
      const date=new Date(seconds*1000);
      return Number.isNaN(date.getTime())?null:date.toISOString();
    };
    // Never substitute created_at: a payment can be created well before it is
    // captured, which would misclassify a late capture as inside the hold.
    // A malformed preferred field falls through to the other provider field;
    // when neither is usable the RPC keeps the legacy hold-expiry decision.
    return timestamp(liveLink?.paid_at)??timestamp(payment?.captured_at);
  };
  const processRefundQueue=async()=>{
    const {data,error}=await service.rpc('studioflow_claim_refunds',{p_limit:10});
    if(error)throw new Error('Refund queue unavailable');
    const jobs=Array.isArray(data)?data:[];
    const results=[];
    let failed=0;
    for(const job of jobs){
      try{
        results.push(await refundPayment(job.order_id,job.payment_id,Number(job.amount_paise)));
      }catch{
        failed++;
        safeLogger.error('studioflow_refund_job_failed',{orderId:job.order_id});
        // Do not let a poison job sit in the 10-minute refunding lease while
        // later jobs starve. Mark a retryable failure: the next claim includes
        // refund_failed rows, and the provider refund list + persisted
        // idempotency key make the retry safe even after an ambiguous timeout.
        try{
          // Record the failed attempt and increment the retry budget so a
          // permanently failing provider request stops being re-claimed once
          // studioflow_claim_refunds' cap (refund_attempts >= 5) is reached.
          await service.rpc('studioflow_note_refund_worker_failure',{
            p_order:job.order_id,
            p_error:'Refund worker could not complete the provider request; retry scheduled.'
          });
        }catch{/* the 10-minute stale lease remains the final fallback */}
        results.push({orderId:job.order_id,refundError:true});
      }
    }
    return {processed:jobs.length,failed,results};
  };
  const processWhatsAppPaymentReceipts=async()=>{
    const {data,error}=await service.rpc('studioflow_claim_whatsapp_payment_receipts');
    if(error)throw new Error('Could not claim WhatsApp payment receipts.');
    const jobs=(data||[]) as {booking_id:string;payment_id:string;attempts:number}[];
    await Promise.all(jobs.map(async job=>{
      let status='review', cause:string|null='ambiguous_send_state';
      try{
        const response=await fetch(url+'/functions/v1/nexora-whatsapp-webhook',{
          method:'POST',
          headers:{Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},
          body:JSON.stringify({action:'paymentReceipt',bookingId:job.booking_id,paymentId:job.payment_id}),
          signal:AbortSignal.timeout(25000)
        });
        if(response.ok){
          const result=await response.json();
          if(result?.sent===true){
            status='accepted';
            cause=null;
          }else if(result?.sent===false){
            switch(result.reason){
              case 'salon_sender_not_connected':
              case 'salon_sender_token_expired':
                cause=result.reason;
                status=job.attempts<8?'pending':'review';
                break;
              case 'customer_opted_out':
              case 'customer_phone_missing':
              case 'customer_service_window_closed':
              case 'booking_not_found':
              case 'payment_not_verified':
                status='skipped';
                cause=result.reason;
                break;
            }
          }
        }
      }catch{
        // A lost response may follow provider acceptance. Leave it for review.
      }
      const {error:saveError}=await service.from('studioflow_whatsapp_payment_receipt_jobs')
        .update({status,last_error_code:cause,next_attempt_at:new Date(Date.now()+15*60_000).toISOString()})
        .eq('booking_id',job.booking_id).eq('payment_id',job.payment_id)
        .eq('status','sending').eq('attempts',job.attempts);
      if(saveError)throw new Error('Could not save WhatsApp payment receipt status.');
    }));
    return jobs.length;
  };
  const settlePaymentLink=async(order:any,payment:any,liveLink:any,paymentId:string)=>{
    verifiedLinkPaymentId(liveLink,order,paymentId);
    verifyLinkPayment(payment,liveLink,order,paymentId);
    const result=await service.rpc('studioflow_settle_payment_link_capture',{
      p_booking:order.booking_id,p_payment_link:order.payment_link_id,p_payment:paymentId,
      p_amount:Number(payment.amount),p_captured_at:providerCaptureTime(payment,liveLink)
    });
    if(result.error)throw new Error('Could not finalize payment. Recheck payment status; do not pay again.');
    if(result.data?.refund_required){
      const refund=await refundPayment(order.order_id,paymentId,Number(order.amount_paise));
      return {...result.data,...refund};
    }
    // The captured payment transaction also queues the WhatsApp receipt.
    if(result.data?.status==='confirmed'&&order.order_id.startsWith('order_')){
      await dispatchReceipts(order.booking_id);
    }
    await queuePaymentReceipt(order,payment,result.data);
    return result.data;
  };
  // Scheduled reconciliation for captures whose webhook never arrived and
  // orders abandoned mid-checkout. Safe to run concurrently/every minute:
  // settlement re-verifies the provider payment and row-locks the order, so a
  // webhook racing this worker cannot double-settle. This runs BEFORE hold
  // expiry: a capture the provider timestamps inside the reservation hold is
  // still honored, while a capture after the hold remains refundable.
  const reconcileStaleOrders=async()=>{
    const cutoff=new Date(Date.now()-15*60_000).toISOString();
    // A booking hold starts before its payment order. Waiting until the order
    // itself is 15 minutes old means the hold has already expired (and the
    // expiry worker may have cancelled the booking), so a lost webhook could
    // never be reconciled before expiry. Also scan pending bookings whose hold
    // is about to expire; this gives the worker several one-minute attempts to
    // discover an on-time capture while the booking is still confirmable.
    const expiryHorizon=new Date(Date.now()+5*60_000).toISOString();
    const batchSize=10;
    const baseQuery=()=>service.from('studioflow_payment_orders')
      .select('order_id',{count:'exact',head:true}).eq('status','created')
      .is('payment_link_id',null).lt('created_at',cutoff);
    const {count:staleCount,error:countError}=await baseQuery();
    if(countError)throw new Error('Stale order count unavailable');
    // Rotate the page every minute so a permanently old first page cannot
    // starve later records when unpaid orders remain in the created state.
    const offset=staleCount
      ? (Math.floor(Date.now()/60_000)*batchSize)%staleCount : 0;
    const {data:stale,error}=await service.from('studioflow_payment_orders')
      .select('order_id,booking_id,created_at,amount_paise').eq('status','created')
      .is('payment_link_id',null).lt('created_at',cutoff)
      .order('created_at').order('order_id').range(offset,offset+batchSize-1);
    if(error)throw new Error('Stale order scan unavailable');
    const expiryBatchSize=50;
    const expiringBase=()=>service.from('studioflow_payment_orders')
      .select('order_id,studioflow_bookings!inner(hold_expires_at)',{count:'exact',head:true})
      .eq('status','created').is('payment_link_id',null)
      .eq('studioflow_bookings.status','pending')
      .lte('studioflow_bookings.hold_expires_at',expiryHorizon);
    const {count:expiringCount,error:expiringCountError}=await expiringBase();
    if(expiringCountError)throw new Error('Expiring order count unavailable');
    const expiringOffset=expiringCount
      ? (Math.floor(Date.now()/60_000)*expiryBatchSize)%expiringCount : 0;
    const {data:expiring,error:expiringError}=await service.from('studioflow_payment_orders')
      .select('order_id,booking_id,created_at,amount_paise,studioflow_bookings!inner(hold_expires_at,status)')
      .eq('status','created').is('payment_link_id',null)
      .eq('studioflow_bookings.status','pending')
      .lte('studioflow_bookings.hold_expires_at',expiryHorizon)
      .order('created_at').order('order_id')
      .range(expiringOffset,expiringOffset+expiryBatchSize-1);
    if(expiringError)throw new Error('Expiring order scan unavailable');
    const seen=new Set<string>();
    const candidates=((expiring||[]) as any[]).concat((stale||[]) as any[]).filter((order:any)=>{
      if(seen.has(order.order_id))return false;
      seen.add(order.order_id);return true;
    });
    let settled=0,unpaid=0,lookupFailed=0;
    for(const order of candidates){
      try{
        if(order.order_id.startsWith('qr_')){
          // UPI QR ids are Razorpay QR-code ids, not Orders API order ids.
          // The customer-facing QR flow uses this exact endpoint and the
          // same row-locked settlement RPC; never call orders/{qr_id}/payments.
          const qrPayments=await provider(
            'payments/qr_codes/'+encodeURIComponent(order.order_id)+'/payments?count=100'
          );
          const captured=(qrPayments.items||[]).find((payment:any)=>
            payment.status==='captured'&&payment.currency==='INR'&&
            Number(payment.amount)===Number(order.amount_paise)
          );
          if(!captured){unpaid++;continue;}
          const result=await service.rpc('studioflow_settle_payment_capture',{
            p_order:order.order_id,p_payment:captured.id,p_amount:Number(captured.amount),
            p_captured_at:providerCaptureTime(captured)
          });
          if(result.error)throw new Error('QR payment settlement failed');
          if(result.data?.refund_required){
            // The booking is no longer eligible for confirmation. Use the
            // existing amount-aware, idempotent refund ledger for its capture.
            await refundPayment(order.order_id,captured.id,Number(order.amount_paise));
          }
          settled++;
          continue;
        }
        const payments=await provider('orders/'+encodeURIComponent(order.order_id)+'/payments');
        const captured=(payments.items||[]).find((p:any)=>
          p.status==='captured'&&p.currency==='INR'&&Number(p.amount)===Number(order.amount_paise)
        );
        if(captured){
          await settle(order.order_id,captured.id);
          settled++;
        }else unpaid++;
      }catch{
        // One bad provider lookup must not block the rest; the rotating page retries it.
        lookupFailed++;
      }
    }

    // Payment Links cannot use orders/{id}/payments: their order_id may be a
    // synthetic local key. Poll the authoritative Payment Link instead so a
    // lost payment_link.paid webhook still reaches the same settlement path.
    const {count:linkCount,error:linkCountError}=await service.from('studioflow_payment_orders')
      .select('order_id',{count:'exact',head:true}).eq('status','created')
      .not('payment_link_id','is',null).lt('created_at',cutoff);
    if(linkCountError)throw new Error('Stale Payment Link count unavailable');
    const linkOffset=linkCount
      ? (Math.floor(Date.now()/60_000)*batchSize)%linkCount : 0;
    const {data:staleLinks,error:linkError}=await service.from('studioflow_payment_orders')
      .select('order_id,booking_id,payment_link_id,payment_link_status,amount_paise,created_at')
      .eq('status','created').not('payment_link_id','is',null).lt('created_at',cutoff)
      .order('created_at').order('order_id').range(linkOffset,linkOffset+batchSize-1);
    if(linkError)throw new Error('Stale Payment Link scan unavailable');
    const expiringLinkBase=()=>service.from('studioflow_payment_orders')
      .select('order_id,studioflow_bookings!inner(hold_expires_at)',{count:'exact',head:true})
      .eq('status','created').not('payment_link_id','is',null)
      .eq('studioflow_bookings.status','pending')
      .lte('studioflow_bookings.hold_expires_at',expiryHorizon);
    const {count:expiringLinkCount,error:expiringLinkCountError}=await expiringLinkBase();
    if(expiringLinkCountError)throw new Error('Expiring Payment Link count unavailable');
    const expiringLinkOffset=expiringLinkCount
      ? (Math.floor(Date.now()/60_000)*expiryBatchSize)%expiringLinkCount : 0;
    const {data:expiringLinks,error:expiringLinkError}=await service.from('studioflow_payment_orders')
      .select('order_id,booking_id,payment_link_id,payment_link_status,amount_paise,created_at,studioflow_bookings!inner(hold_expires_at,status)')
      .eq('status','created').not('payment_link_id','is',null)
      .eq('studioflow_bookings.status','pending')
      .lte('studioflow_bookings.hold_expires_at',expiryHorizon)
      .order('created_at').order('order_id')
      .range(expiringLinkOffset,expiringLinkOffset+expiryBatchSize-1);
    if(expiringLinkError)throw new Error('Expiring Payment Link scan unavailable');
    const seenLinks=new Set<string>();
    const linkCandidates=((expiringLinks||[]) as any[]).concat((staleLinks||[]) as any[]).filter((order:any)=>{
      if(seenLinks.has(order.order_id))return false;
      seenLinks.add(order.order_id);return true;
    });
    let paymentLinks=0,linksSettled=0,linksUnpaid=0;
    for(const order of linkCandidates){
      paymentLinks++;
      try{
        if(order.payment_link_status==='cancelled'||order.payment_link_status==='expired'){
          linksUnpaid++;
          continue;
        }
        const liveLink=await provider('payment_links/'+encodeURIComponent(order.payment_link_id));
        if(liveLink?.status==='paid'){
          const paymentId=verifiedLinkPaymentId(liveLink,order);
          const payment=await provider('payments/'+encodeURIComponent(paymentId));
          await settlePaymentLink(order,payment,liveLink,paymentId);
          linksSettled++;
        }else{
          if(liveLink?.status==='expired'||liveLink?.status==='cancelled'){
            await service.from('studioflow_payment_orders')
              .update({payment_link_status:liveLink.status})
              .eq('booking_id',order.booking_id).eq('status','created');
          }
          linksUnpaid++;
        }
      }catch{
        lookupFailed++;
      }
    }
    return {
      scanned:candidates.length,settled,unpaid,lookupFailed,totalStale:staleCount||0,
      paymentLinks,linksSettled,linksUnpaid
    };
  };
    const paymentHealth=async()=>{
      const aged=(status:string,minutes:number)=>service.from('studioflow_payment_orders')
        .select('order_id',{count:'exact',head:true}).eq('status',status)
        .lt('created_at',new Date(Date.now()-minutes*60_000).toISOString());
      // Cap-exhausted refunds (refund_attempts >= 5) are no longer auto-claimed;
      // surface them separately so operators can distinguish "still retrying"
      // from "gave up, needs manual intervention".
      const exhausted=service.from('studioflow_payment_orders')
        .select('order_id',{count:'exact',head:true}).eq('status','refund_failed').gte('refund_attempts',5);
      const [created,refundRequired,refunding,refundFailed,refundExhausted]=await Promise.all([
        aged('created',60),aged('refund_required',15),aged('refunding',15),aged('refund_failed',15),exhausted]);
      const health={agedCreatedOrders:created.count||0,agedRefundRequired:refundRequired.count||0,agedRefunding:refunding.count||0,agedRefundFailed:refundFailed.count||0,agedRefundExhausted:refundExhausted.count||0};
      // Structured alert hook: log drains/alert rules key on this event name.
      // refund_failed rows are retried by every worker claim; without this
      // count a permanently rejected refund would loop silently forever.
      if(health.agedRefundRequired>0||health.agedRefunding>0||health.agedRefundFailed>0||health.agedRefundExhausted>0||health.agedCreatedOrders>=5){
        safeLogger.error('studioflow_payment_health_alert',health);
      }
      return health;
    };
    const dispatchReceipts=async(bookingId:string)=>{
      try{await sendBookingReceipts(service,env,bookingId);}
      catch{safeLogger.error('Booking receipt dispatch failed; queued receipts remain available to the worker.');}
    };
    const dispatchBookingInvoiceJobs=async(workerToken:string)=>{
      try{
        const {data,error}=await service.functions.invoke('studioflow-booking-invoices',{
          body:{action:'worker_process_queue'},
          headers:{'x-worker-token':workerToken}
        });
        if(error){
          safeLogger.error('Booking invoice worker dispatch failed; queued jobs remain available for retry.');
          return {error:'Invoice worker dispatch unavailable'};
        }
        return data||{processed:0};
      }catch{
        safeLogger.error('Booking invoice worker dispatch failed; queued jobs remain available for retry.');
        return {error:'Invoice worker dispatch unavailable'};
      }
    };
    const queuePaymentReceipt=async(order:any,payment:any,settledBookingPayload:any)=>{
      const paymentId=String(payment?.id||order?.payment_id||'');
      if(!paymentId)return;
      try{
        const {data:booking,error:bookingError}=await service.from('studioflow_bookings')
          .select('id,owner_id,customer_id,payload,status')
          .eq('id',order.booking_id).single();
        if(bookingError||!booking)return;

        const payload=booking.payload&&typeof booking.payload==='object'?booking.payload:{};
        let recipient=String(payload.clientEmail||'').trim().toLowerCase();
        if((!recipient||recipient.endsWith('@guest.in'))&&booking.customer_id){
          const {data:userData}=await service.auth.admin.getUserById(booking.customer_id);
          recipient=String(userData?.user?.email||'').trim().toLowerCase();
        }
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)||recipient.endsWith('@guest.in')){
          safeLogger.info('payment_receipt_skipped_no_customer_email',{bookingId:booking.id});
          return;
        }

        let salonName=String(payload.salonName||payload.businessName||'').trim();
        let depositPercent=Number(payload.depositPercentage||payload.deposit_percentage||0);
        if(!salonName||!depositPercent){
          let profile:any=null;
          const byId=await service.from('profiles')
            .select('salon_name,deposit_percentage')
            .eq('id',booking.owner_id).maybeSingle();
          profile=byId.data;
          if(!profile){
            const byUser=await service.from('profiles')
              .select('salon_name,deposit_percentage')
              .eq('user_id',booking.owner_id).maybeSingle();
            profile=byUser.data;
          }
          if(!salonName)salonName=String(profile?.salon_name||'NEXORA Salon');
          if(!depositPercent)depositPercent=Number(profile?.deposit_percentage||0);
        }

        const totalAmount=Number(payload.servicePrice||0);
        const amountPaidToDate=Number(settledBookingPayload?.amountPaid??payload.amountPaid??(Number(order.amount_paise)/100));
        const safeTotal=Number.isFinite(totalAmount)&&totalAmount>0?totalAmount:Number(order.amount_paise)/100;
        const safePaid=Number.isFinite(amountPaidToDate)&&amountPaidToDate>=0?amountPaidToDate:Number(order.amount_paise)/100;
        if(!depositPercent&&safePaid>0&&safePaid<safeTotal)depositPercent=25;
        const createdAt=Number(payment.created_at||0);
        const paymentDate=createdAt>0
          ? new Date(createdAt*1000).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})
          : new Date().toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
        const receipt=paymentReceiptTemplate({
          bookingId:booking.id,
          paymentId,
          recipientEmail:recipient,
          customerName:String(payload.clientName||'Customer'),
          salonName:salonName||'NEXORA Salon',
          bookingReference:String(payload.bookingReference||payload.bookingRef||booking.id),
          paymentDate,
          paymentMethod:String(payment.method||'Online'),
          transactionAmount:Number(order.amount_paise)/100,
          totalAmount:safeTotal,
          amountPaidToDate:safePaid,
          balanceDue:Math.max(0,safeTotal-safePaid),
          depositPercent:depositPercent>0?depositPercent:undefined,
        });
        const result=await sendTransactionalEmail(service,{
          eventKey:`payment-receipt:${paymentId}`,
          kind:'payment_receipt',
          recipientEmail:recipient,
          bookingId:booking.id,
          paymentId,
          content:receipt,
        });
        if(!result.success){
          safeLogger.error('payment_receipt_enqueue_failed',{
            bookingId:booking.id,
            paymentId,
            code:result.suppressed?'recipient_suppressed':'email_send_failed',
          });
        }
      }catch{
        // Payment settlement is authoritative; an email error must never undo it.
        safeLogger.error('payment_receipt_enqueue_failed',{bookingId:order.booking_id,paymentId});
      }
    };

    const settle=async(orderId:string,paymentId:string)=>{
      const {data:order,error}=await service.from('studioflow_payment_orders').select('*').eq('order_id',orderId).single();
      if(error)throw new Error('Payment order not found');
      const {data:targetBooking}=await service.from('studioflow_bookings').select('id,payload').eq('id',order.booking_id).maybeSingle();
      const expectedAdvance=depositPaise(targetBooking?.payload?.servicePrice);
      if(!Number.isSafeInteger(expectedAdvance)||expectedAdvance<100||Number(order.amount_paise)!==expectedAdvance){
        throw new Error('Payment order amount does not match the 25% advance deposit.');
      }
      const payment=await provider(`payments/${encodeURIComponent(paymentId)}`);
      // Payment Links must pass membership checks on every settlement path,
      // including generic payment.captured events and authenticated polling.
      if(order.payment_link_id){
        const liveLink=await provider('payment_links/'+encodeURIComponent(order.payment_link_id));
        return settlePaymentLink(order,payment,liveLink,paymentId);
      }
      if((!order.payment_link_id&&payment.order_id!==orderId)||payment.currency!=='INR'||payment.amount!==order.amount_paise||payment.amount!==expectedAdvance||payment.status!=='captured'){
        throw new Error('Payment capture is pending or does not match the booking. Recheck payment status shortly.');
      }
      // Regular web checkout also benefits from the capture-time decision:
      // a payment captured inside the hold but rechecked after expiry must not
      // become a refund. The RPC falls back to legacy expiry behavior when the
      // provider does not supply a trustworthy capture timestamp.
      const result=await service.rpc('studioflow_settle_payment_capture',{
        p_order:orderId,p_payment:paymentId,p_amount:Number(payment.amount),
        p_captured_at:providerCaptureTime(payment)
      });
      if(result.error)throw new Error('Could not finalize payment. Recheck payment status; do not pay again.');
      if(result.data?.refund_required){
        const refund=await refundPayment(orderId,paymentId,order.amount_paise);
        return {...result.data,...refund};
      }
      if(result.data?.status==='confirmed'&&order.order_id.startsWith('order_'))await dispatchReceipts(order.booking_id);
      // Receipt is queued only after the database confirms the captured payment
      // and booking. The stable payment ID is the idempotency key for split/replayed flows.
      await queuePaymentReceipt(order,payment,result.data);
      return result.data;
    };

    if(webhookSignature!==null){
      // Razorpay retries over 24 hours. The ledger still rejects future
      // timestamps with a short clock-skew allowance and deduplicates deliveries.
      const tolerance = webhookReplayToleranceSeconds(env('RAZORPAY_WEBHOOK_MAX_AGE_SECONDS'), 86400);
      const createdAtSeconds = Number(body?.created_at);
      if(!Number.isSafeInteger(createdAtSeconds) || createdAtSeconds <= 0){
        return respond({error:'Missing or invalid webhook timestamp (created_at).'},400);
      }
      const eventId = await resolveWebhookEventId(req.headers.get('x-razorpay-event-id'), raw);
      let claim;
      try {
        claim = await claimWebhookEvent(service, { provider:'razorpay', eventId, eventType: safeWebhookEventType(body?.event), eventCreatedAtSeconds: createdAtSeconds, toleranceSeconds: tolerance });
      } catch {
        return respond({error:'Webhook idempotency ledger unavailable'},503);
      }
      if(!claim.claimed){
        if(claim.reason==='duplicate')return respond({received:true,duplicate:true});
        if(claim.reason==='in_progress')return respond({error:'Webhook is still processing.'},503);
        return respond({error:'Stale webhook event.',reason:claim.reason??'stale'},400);
      }
      try {
      if(body.event==='payment_link.paid'){
        const eventLink=body.payload?.payment_link?.entity;
        if(eventLink?.id&&eventLink.status==='paid'){
          const {data:known,error:lookupError}=await service.from('studioflow_payment_orders')
            .select('booking_id,order_id,payment_link_id,amount_paise')
            .eq('payment_link_id',eventLink.id).maybeSingle();
          if(lookupError)throw new Error('Payment link lookup failed.');
          if(known&&Number(known.amount_paise)>0){
            // Fetch the authoritative Payment Link, then prove the event payment
            // is a captured member of that exact link and matches the INR advance.
            const liveLink=await provider('payment_links/'+encodeURIComponent(eventLink.id));
            const eventPaymentId=typeof body.payload?.payment?.entity?.id==='string'
              ? body.payload.payment.entity.id : undefined;
            const paymentId=verifiedLinkPaymentId(liveLink,known,eventPaymentId);
            const payment=await provider('payments/'+encodeURIComponent(paymentId));
            await settlePaymentLink(known,payment,liveLink,paymentId);
          }
        }
      }
      if(body.event==='payment_link.expired'||body.event==='payment_link.cancelled'){
        const link=body.payload?.payment_link?.entity;
        if(link?.id){
          const {error:updateError}=await service.from('studioflow_payment_orders')
            .update({payment_link_status:body.event==='payment_link.expired'?'expired':'cancelled'})
            .eq('payment_link_id',link.id).eq('status','created');
          if(updateError)throw new Error('Closed payment link status could not be saved.');
        }
      }

      if(body.event==='payment.captured'){
        const p=body.payload?.payment?.entity;
        if(p?.id&&p?.order_id){
          const {data:known,error:lookupError}=await service.from('studioflow_payment_orders')
            .select('booking_id').eq('order_id',p.order_id).maybeSingle();
          if(lookupError)throw new Error('Captured payment order lookup failed.');
          if(known){
            const {data:linkOrder,error:linkLookupError}=await service.from('studioflow_payment_orders')
              .select('booking_id,order_id,payment_link_id,amount_paise')
              .eq('order_id',p.order_id).maybeSingle();
            if(linkLookupError)throw new Error('Captured payment order lookup failed.');
            if(linkOrder?.payment_link_id){
              // A Payment Link capture must use the link-specific settlement
              // path too; the generic order RPC cannot honor the provider
              // capture time and would refund an in-hold payment discovered late.
              const liveLink=await provider('payment_links/'+encodeURIComponent(linkOrder.payment_link_id));
              const payment=await provider('payments/'+encodeURIComponent(p.id));
              await settlePaymentLink(linkOrder,payment,liveLink,p.id);
            }else{
              // Preserve the normal webhook settlement path: exact advance
              // validation, row-locked settlement and receipt dispatch.
              await settle(p.order_id,p.id);
            }
          }
        }
      }

      if(body.event==='payment.failed'){
        const p=body.payload?.payment?.entity;
        if(p?.id&&p?.order_id){
          const {data:known,error:lookupError}=await service.from('studioflow_payment_orders')
            .select('order_id,amount_paise,currency,status,payment_id')
            .eq('order_id',p.order_id).maybeSingle();
          if(lookupError)throw new Error('Failed payment order lookup failed.');
          if(known){
            const createdAt=Number(p.created_at||body.created_at||0);
            const failure=await service.rpc('studioflow_record_payment_failure',{
              p_order:known.order_id,
              p_payment:String(p.id),
              p_amount:Number(p.amount),
              p_currency:String(p.currency||''),
              p_error_code:String(p.error_code||''),
              p_error_description:String(p.error_description||''),
              p_created_at:Number.isSafeInteger(createdAt)&&createdAt>0?new Date(createdAt*1000).toISOString():null
            });
            if(failure.error)throw new Error('Failed payment attempt could not be recorded.');
          }
        }
      }
      if(body.event==='refund.processed'||body.event==='refund.failed'||body.event==='refund.created'){
        const refund=body.payload?.refund?.entity;
        const paymentId=refund?.payment_id;
        if(typeof paymentId==='string'&&paymentId&&typeof refund?.id==='string'&&refund.id){
          const {data:order,error:lookupError}=await service.from('studioflow_payment_orders')
            .select('order_id,payment_id').eq('payment_id',paymentId).maybeSingle();
          if(lookupError)throw new Error('Refund order lookup failed.');
          let tracked=order;
          if(!tracked){
            // Razorpay does not guarantee event ordering: a refund webhook can
            // arrive before payment.captured/link settlement recorded
            // payment_id on the order. Resolve the provider order id so a
            // refund for a known booking is retried, never silently dropped.
            const payment=await provider('payments/'+encodeURIComponent(paymentId));
            const providerOrderId=typeof payment?.order_id==='string'?payment.order_id:'';
            if(providerOrderId){
              const {data:byOrder,error:byOrderError}=await service.from('studioflow_payment_orders')
                .select('order_id,payment_id').eq('order_id',providerOrderId).maybeSingle();
              if(byOrderError)throw new Error('Refund order lookup failed.');
              tracked=byOrder;
            }
            if(!tracked){
              // UPI QR collects have no Orders-API order_id, and a Payment Link
              // order may use a synthetic local key, so the provider order id
              // cannot always be matched back to a row. While any online order
              // is still awaiting settlement (payment_id not yet recorded),
              // fail closed so Razorpay redelivers after reconciliation records
              // the capture — a refund that beats settlement is never ACK-lost.
              const {count:unsettled,error:unsettledError}=await service.from('studioflow_payment_orders')
                .select('order_id',{count:'exact',head:true}).is('payment_id',null).eq('status','created');
              if(unsettledError)throw new Error('Refund order lookup failed.');
              if(unsettled&&unsettled>0){
                throw new Error('Refund payment is not settled on the order yet.');
              }
              // No unsettled online order exists: this signature-verified refund
              // belongs to a payment the platform never registered (e.g. another
              // product on the same gateway account). ACK so it does not retry
              // forever, but leave an audit trail.
              safeLogger.error('studioflow_refund_event_untracked',{event:safeWebhookEventType(body?.event)});
            }
          }
          if(tracked){
            if(tracked.payment_id!==paymentId){
              // The order exists but settlement has not recorded this capture
              // yet (or recorded a different payment). Fail closed with 5xx:
              // Razorpay redelivers while reconciliation settles the capture,
              // so the refund event is never lost to a silent ACK.
              throw new Error('Refund payment is not settled on the order yet.');
            }
            await recordRefundEvent(
              tracked.order_id,paymentId,refund,
              body.event==='refund.processed'?'processed':body.event==='refund.failed'?'failed':undefined
            );
          }
        }
      }
      await finishWebhookEvent(service,'razorpay',eventId,'processed');
      return respond({received:true});
      } catch (processingError) {
        await finishWebhookEvent(service,'razorpay',eventId,'failed').catch(()=>{});
        // 5xx, never 4xx: a transient settle/receipt/provider failure must be
        // retried by Razorpay. The ledger row stays 'failed' so the redelivery
        // reclaims it. Internal/provider error text is never echoed.
        return respond({error:'Webhook processing failed. The provider will retry.'},500);
      }
    }

    const worker=req.headers.get('x-worker-token');
    const token=req.headers.get('authorization')?.replace(/^Bearer\s+/i,'')||'';
    if(body.action==='whatsappCancelPaymentLink'){
      if(!sameSecret(token,serviceKey))return respond({error:'Unauthorized'},401);
      if(typeof body.bookingId!=='string')return respond({error:'Booking reference required'},400);
      const {data:booking,error:bookingError}=await service.from('studioflow_bookings')
        .select('id,booking_source,status').eq('id',body.bookingId).eq('booking_source','whatsapp').maybeSingle();
      if(bookingError||!booking)return respond({error:'WhatsApp booking not found'},404);
      if(booking.status!=='cancelled')return respond({error:'Cancel the unpaid booking hold before cancelling its payment link.'},409);
      const {data:order,error:orderError}=await service.from('studioflow_payment_orders')
        .select('*').eq('booking_id',booking.id).maybeSingle();
      if(orderError)return respond({error:'Payment record could not be loaded.'},503);
      if(!order?.payment_link_id)return respond({cancelled:true,linkCancelled:false});
      if(order.status==='captured'||order.payment_id)return respond({error:'This payment is already captured. It cannot be cancelled as an unpaid link.'},409);
      if(order.payment_link_status==='cancelled'||order.payment_link_status==='expired'){
        return respond({cancelled:true,linkCancelled:true,reused:true});
      }
      try{
        await provider('payment_links/'+encodeURIComponent(order.payment_link_id)+'/cancel',{method:'POST',body:'{}'});
      }catch(error){
        const {data:latest}=await service.from('studioflow_payment_orders')
          .select('status,payment_link_status').eq('booking_id',booking.id).maybeSingle();
        if(latest?.status==='captured')return respond({error:'Payment was captured before cancellation completed. Contact the salon for a refund.'},409);
        if(latest?.payment_link_status!=='cancelled'&&latest?.payment_link_status!=='expired'){
          safeLogger.error('[payments] request failed', { error: error instanceof Error ? error.message : String(error) });
          return respond({error:'Request could not be completed.'},502);
        }
      }
      const {error:updateError}=await service.from('studioflow_payment_orders')
        .update({payment_link_status:'cancelled'})
        .eq('booking_id',booking.id).eq('status','created');
      if(updateError)return respond({error:'Payment link cancellation could not be saved. Contact support.'},503);
      return respond({cancelled:true,linkCancelled:true});
    }

    if(body.action==='whatsappPaymentLink'){
      if(!sameSecret(token,serviceKey))return respond({error:'Unauthorized'},401);
      if(!creds.configured)return respond({error:'Razorpay is not configured for payment links.'},503);
      if(typeof body.bookingId!=='string')return respond({error:'Booking reference required'},400);
      const {data:booking,error:bookingError}=await service.from('studioflow_bookings')
        .select('*').eq('id',body.bookingId).eq('booking_source','whatsapp').maybeSingle();
      if(bookingError||!booking)return respond({error:'WhatsApp booking not found'},404);
      if(booking.status!=='pending'||!booking.hold_expires_at||new Date(booking.hold_expires_at).getTime()<=Date.now()){
        return respond({error:'The appointment hold expired. Please choose another slot.'},409);
      }
      const amount=depositPaise(Number(booking.payload?.servicePrice||0));
      if(!Number.isSafeInteger(amount)||amount<100)return respond({error:'Service price is too low for an online advance'},400);
      const {data:existingOrder,error:existingError}=await service.from('studioflow_payment_orders')
        .select('*').eq('booking_id',booking.id).maybeSingle();
      if(existingError)return respond({error:'Payment record could not be loaded.'},503);
      if(existingOrder?.status==='captured')return respond({
        paid:true,amountPaise:existingOrder.amount_paise,paymentId:existingOrder.payment_id
      });
      if(existingOrder?.payment_link_id&&existingOrder?.payment_link_url&&existingOrder.payment_link_status==='created'){
        return respond({
          paymentLinkId:existingOrder.payment_link_id,
          paymentLinkUrl:existingOrder.payment_link_url,
          amountPaise:existingOrder.amount_paise,
          orderId:existingOrder.order_id,
          reused:true
        });
      }
      if(existingOrder&&Number(existingOrder.amount_paise)!==amount){
        return respond({error:'The registered payment amount does not match this booking.'},409);
      }
      const contact=String(booking.payload?.clientPhone||'').replace(/[^0-9]/g,'');
      const created=await provider('payment_links',{method:'POST',body:JSON.stringify({
        amount,currency:'INR',accept_partial:false,
        reference_id:(crypto.randomUUID().replace(/-/g,'')+'-'+String(booking.id).slice(0,7)).slice(0,40),
        expire_by:Math.floor(Date.now()/1000)+16*60,
        description:'25% booking advance - '+String(booking.payload?.serviceName||'Salon appointment').slice(0,150),
        customer:{
          name:String(booking.payload?.clientName||'Salon customer').slice(0,100),
          contact:contact ? '+'+contact.slice(-15) : undefined
        },
        notify:{sms:false,email:false},reminder_enable:false,
        notes:{studioflow_booking:String(booking.id),studioflow_owner:String(booking.owner_id),booking_source:'whatsapp'}
      })});
      if(!created?.id||!created?.short_url||!/^https:\/\/rzp\.io\//.test(created.short_url)||
         Number(created.amount)!==amount||created.currency!=='INR'){
        return respond({error:'Razorpay did not return a valid payment link for this booking.'},502);
      }
      const {data:freshBooking}=await service.from('studioflow_bookings')
        .select('status,hold_expires_at').eq('id',booking.id).maybeSingle();
      if(!freshBooking||freshBooking.status!=='pending'||!freshBooking.hold_expires_at||
        new Date(freshBooking.hold_expires_at).getTime()<=Date.now()){
        try{await provider('payment_links/'+encodeURIComponent(created.id)+'/cancel',{method:'POST',body:'{}'});}catch{/* best effort */}
        return respond({error:'The appointment hold expired before the payment link could be saved.'},409);
      }
      const registered=await service.rpc('studioflow_whatsapp_register_payment_link',{
        p_owner:booking.owner_id,p_booking:booking.id,
        p_order:typeof created.order_id==='string'&&created.order_id?created.order_id:paymentLinkOrderKey(created.id),
        p_amount:amount,p_payment_link_id:created.id,p_payment_link_url:created.short_url,
        p_expire_by:Number(created.expire_by||0)
      });
      if(registered.error){
        try{await provider('payment_links/'+encodeURIComponent(created.id)+'/cancel',{method:'POST',body:'{}'});}catch{/* best effort */}
        throw new Error('Could not securely register the Razorpay payment link against this salon booking.');
      }
      if(registered.data?.already_paid){
        try{await provider('payment_links/'+encodeURIComponent(created.id)+'/cancel',{method:'POST',body:'{}'});}catch{/* best effort */}
        return respond({paid:true,amountPaise:registered.data.amount_paise||amount,paymentId:registered.data.payment_id||null});
      }
      if(registered.data?.payment_link_id!==created.id){
        try{await provider('payment_links/'+encodeURIComponent(created.id)+'/cancel',{method:'POST',body:'{}'});}catch{/* best effort */}
        if(!registered.data?.payment_link_id||!registered.data?.payment_link_url){
          throw new Error('Registered payment link could not be loaded.');
        }
        return respond({paymentLinkId:registered.data.payment_link_id,paymentLinkUrl:registered.data.payment_link_url,
          amountPaise:registered.data.amount_paise,orderId:registered.data.order_id,reused:true});
      }
      return respond({paymentLinkId:created.id,paymentLinkUrl:created.short_url,
        amountPaise:amount,orderId:registered.data?.order_id,reused:false},201);
    }

    if(body.action==='refunds'||body.action==='bookingReceipts'||body.action==='workerTick'||body.action==='paymentHealth'){
      if(worker){
        const verified=await service.rpc('studioflow_payments_verify_worker',{p_token:worker});
        if(verified.error||!verified.data)return respond({error:'Unauthorized'},401);
      }else if(!sameSecret(token,serviceKey)){
        return respond({error:'Unauthorized'},401);
      }
      if(body.action==='paymentHealth')return respond(await paymentHealth());
      if(body.action==='bookingReceipts')return respond({processed:await sendBookingReceipts(service,env)});
      let receiptProcessingFailed=false;
      const receipts=await sendBookingReceipts(service,env).catch(()=>{
        receiptProcessingFailed=true;
        safeLogger.error('Booking receipt worker could not complete; inspect queue and retry state.');
        return 0;
      });
      const tick=body.action==='workerTick';
      if(tick)await processWhatsAppPaymentReceipts().catch(()=>{
        safeLogger.error('WhatsApp payment receipt worker could not complete; inspect the receipt queue.');
      });
      const bookingInvoices=tick&&worker
        ? await dispatchBookingInvoiceJobs(worker)
        : undefined;
      // Health/alerting and invoice jobs continue even when Razorpay is
      // unconfigured. Invoice issuance itself remains test-flag gated.
      if(!creds.configured)return respond({refundsConfigured:false,receipts,receiptProcessingFailed,
        ...(bookingInvoices?{bookingInvoices}:{}),health:await paymentHealth()});
      // Health/alerting must run even when Razorpay is unconfigured — that is
      // exactly when aged created/refund rows most need operator visibility.
      // workerTick = the scheduled 1-minute entry point. Discovery must run
      // before hold expiry: a lost/late webhook may correspond to a provider
      // capture that is already final, and expiring the hold first turns that
      // capture into a refund. Isolated phases keep a queue or provider failure
      // from suppressing later reconciliation and health checks.
      const stale=tick
        ? await reconcileStaleOrders().catch(()=>({error:'Reconciliation could not complete'}))
        : undefined;
      await expireUnpaidHolds();
      let marketplaceAccrued: number | undefined;
      if(tick){
        try{
          const accrued=await service.rpc('studioflow_accrue_marketplace_commissions',{p_limit:10});
          if(accrued.error)throw new Error('Could not accrue Marketplace Partner commissions');
          marketplaceAccrued=Number(accrued.data);
        }catch{
          safeLogger.error('Marketplace Partner commission accrual failed; the next worker tick can retry.');
        }
      }
      const refunds=await processRefundQueue()
        .catch(()=>({processed:0,failed:0,results:[],error:'Refund queue unavailable'}));
      let marketplaceReversals: number | undefined;
      if(tick){
        try{
          const reversed=await service.rpc('studioflow_reconcile_marketplace_service_refunds',{p_limit:10});
          if(reversed.error)throw new Error('Could not reconcile Marketplace Partner refunds');
          marketplaceReversals=Number(reversed.data);
        }catch{
          safeLogger.error('Marketplace Partner refund reconciliation failed; the next worker tick can retry.');
        }
      }
      let routeSimulated: number | undefined;
      // Simulation is opt-in, TEST credentials only. No provider transfer is sent.
      if(tick && creds.mode==='test' && env('ENABLE_LIVE_RAZORPAY_ROUTE')!=='true' && env('ENABLE_RAZORPAY_ROUTE_SIMULATION')==='true'){
        const simulation=await service.rpc('studioflow_prepare_route_simulation',{p_limit:10});
        if(simulation.error)safeLogger.error('Route simulation unavailable.');
        else routeSimulated=Number(simulation.data);
      }
      const health=await paymentHealth()
        .catch(()=>({error:'Payment health unavailable'}));
      return respond({...refunds,receipts,receiptProcessingFailed,...(bookingInvoices?{bookingInvoices}:{}),...(stale?{stale}:{}),marketplaceAccrued,marketplaceReversals,routeSimulated,health});
    }

    if(!token)return respond({error:'Sign in before checkout'},401);
    const auth=await service.auth.getUser(token);if(auth.error||!auth.data.user)return respond({error:'Your session expired. Sign in again.'},401);
    const protection = await protectSession(service, token, auth.data.user, 'studioflow-payments', 100);
    if (protection) return protectedResponse(respond({ error: protection.error }, protection.status), protection);
    if(body.action==='prepareWebCheckout'){
      if(typeof body.bookingId!=='string'||!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(body.bookingId)||
        (body.email!==undefined&&body.email!==null&&typeof body.email!=='string')||(typeof body.email==='string'&&body.email.trim().length>254)||(typeof body.email==='string'&&body.email.trim()!==''&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()))||
        !['online','venue'].includes(body.method))return respond({error:'Choose a valid payment method and check any receipt email you provide.'},400);
      let isZeroCouponFree=false;
      if(body.method==='online'&&!webOnline){
        const {data:held}=await service.from('studioflow_bookings')
          .select('payload').eq('id',body.bookingId).eq('customer_id',auth.data.user.id).maybeSingle();
        const heldTotal=Number(held?.payload?.servicePrice);
        isZeroCouponFree=Number.isFinite(heldTotal)&&heldTotal===0&&(Number(held?.payload?.discountAmount)>0||Boolean(held?.payload?.coupon));
        if(!isZeroCouponFree)return respond({error:'Online checkout is unavailable in the configured payment mode.'},503);
      }
      if(body.method==='venue'&&!webVenue)return respond({error:'Pay at Venue is unavailable.'},409);
      const {data,error}=await service.rpc('studioflow_prepare_web_checkout',{
        p_booking:body.bookingId,p_customer:auth.data.user.id,p_email:typeof body.email==='string'&&body.email.trim()?body.email.trim().toLowerCase():null,p_method:body.method,
        p_whatsapp:body.whatsapp===true
      });
      if(error)return respond({error:'Could not prepare checkout. Check your contact details and slot, or reopen the reservation.'},409);
      if(data?.status==='confirmed')await dispatchReceipts(data.id);
      return respond({booking:data});
    }
    if(body.action==='status')return respond({configured:creds.configured,webhookConfigured:!!creds.webhookSecret,mode:creds.mode});
    if(!creds.configured&&!['create','reconcile'].includes(body.action))return respond({error:'Platform payment gateway is not configured. The platform owner must add Razorpay credentials.'},503);

    if(body.action==='refundBooking'){
      if(typeof body.bookingId!=='string')return respond({error:'Booking reference required'},400);
      const {data:booking,error}=await service.from('studioflow_bookings').select('*').eq('id',body.bookingId).or(`customer_id.eq.${auth.data.user.id},owner_id.eq.${auth.data.user.id}`).maybeSingle();
      if(error||!booking)return respond({error:'Booking not found for this account'},404);
      const {data:order}=await service.from('studioflow_payment_orders').select('*').eq('booking_id',booking.id).maybeSingle();
      if(!order||!order.payment_id)return respond({error:'No captured online payment to refund'},404);
      if(order.status==='refunded')return respond({booking:booking.payload,refunded:true});
      if(booking.status!=='cancelled'&&order.status!=='refund_required'&&order.status!=='refunding'){
        return respond({error:'Refunds are issued for expired or cancelled online advances.'},409);
      }
      // An explicit operator/customer refund action resets the automatic retry
      // budget so a cap-exhausted refund can be retried manually; the provider
      // idempotency key and refund-list reconciliation keep it duplicate-safe.
      await service.from('studioflow_payment_orders')
        .update({status:'refund_required',refund_status:'required',refund_error:null,refund_attempts:0})
        .eq('booking_id',booking.id).in('status',['captured','refund_failed']);
      const refund=await refundPayment(order.order_id,order.payment_id,order.amount_paise);
      // Return the post-refund booking payload so the caller never displays a
      // stale pre-refund paymentStatus/amountPaid after the ledger updated it.
      const {data:freshBooking}=await service.from('studioflow_bookings')
        .select('payload').eq('id',booking.id).maybeSingle();
      return respond({booking:freshBooking?.payload??booking.payload,...refund});
    }

    if(typeof body.bookingId!=='string')return respond({error:'Booking reference required'},400);
    const {data:booking,error}=await service.from('studioflow_bookings').select('*').eq('id',body.bookingId).eq('customer_id',auth.data.user.id).single();
    if(error||!booking)return respond({error:'Booking not found for this account'},404);
    if(body.action==='create'){
      if(booking.status==='confirmed'&&Number(booking.payload?.servicePrice)===0){
        return respond({error:'This ₹0 discounted booking is already confirmed without Razorpay payment.'},409);
      }
      const webOnlineCheckout=booking.web_checkout_method==='online';
      const totalAmountPaise=Math.max(0,Math.round((Number(booking.payload?.servicePrice)||0)*100));
      const amount=depositPaise(booking.payload?.servicePrice);
      if(!Number.isSafeInteger(amount)||amount<100)return respond({error:'Service price is too low for online payment'},400);

      const {data:existingOrder,error:lookupError}=await service.from('studioflow_payment_orders')
        .select('*').eq('booking_id',booking.id).maybeSingle();
      if(lookupError)return respond({error:'Payment status is temporarily unavailable. Recheck before retrying.'},503);
      let order=existingOrder;

      const attributeMarketplaceBooking=async()=>{
        if(!webOnlineCheckout)return true;
        const {error:attributionError}=await service.rpc('studioflow_attribute_marketplace_checkout',{p_booking:booking.id});
        if(attributionError){
          safeLogger.error('studioflow_marketplace_booking_attribution_failed',{bookingId:booking.id});
          return false;
        }
        return true;
      };

      if(order&&['refund_required','refunding','refunded','refund_failed'].includes(order.status)){
        return respond({error:'This reservation can no longer accept a new payment. Check the refund status before retrying.'},409);
      }
      if(order){
        if(!/^order_[a-zA-Z0-9]+$/.test(order.order_id)||order.amount_paise!==amount||order.currency!=='INR'){
          return respond({error:'A different payment already exists for this booking. Recheck its payment status.'},409);
        }
        if(order.status==='captured'){
          if(booking.status==='cancelled'){
            return respond({error:'This reservation is cancelled. Check the original payment and refund status; do not pay again.'},409);
          }
          if(!order.payment_id||!order.verified_at){
            return respond({error:'Payment is recorded but its verification is incomplete. Check payment status before retrying.'},503);
          }
          if(!await attributeMarketplaceBooking()){
            return respond({error:'Marketplace booking attribution could not be verified. Do not pay again; retry status recovery.'},503);
          }
          return respond({alreadyPaid:true});
        }
        if(order.status!=='created'){
          return respond({error:'This payment is in a state that cannot accept another checkout. Recheck its status before retrying.'},409);
        }

        // A successful capture may have reached Razorpay before the browser or
        // webhook updated our ledger. Reconcile the existing order before ever
        // returning it to Checkout again.
        if(!creds.configured)return respond({error:'Payment status cannot be verified while the gateway is unavailable. Do not pay again; retry status recovery.'},503);
        const payments=await provider('orders/'+encodeURIComponent(order.order_id)+'/payments');
        if(!Array.isArray(payments?.items))return respond({error:'Payment status could not be verified. Do not pay again; retry status recovery.'},503);
        const capturedPayments=payments.items.filter((payment:any)=>payment.status==='captured');
        if(capturedPayments.length>1){
          safeLogger.error('studioflow_booking_multiple_captured_attempts',{bookingId:booking.id,orderId:order.order_id,count:capturedPayments.length});
          return respond({error:'Multiple captured payment attempts were found for this booking. Do not pay again; contact salon support.'},409);
        }
        const captured=capturedPayments[0];
        if(captured){
          if(typeof captured.id!=='string'||!/^pay_[A-Za-z0-9]+$/.test(captured.id)){
            safeLogger.error('studioflow_booking_capture_missing_provider_id',{bookingId:booking.id,orderId:order.order_id});
            return respond({error:'A captured payment is missing its provider reference. Do not pay again; contact salon support.'},409);
          }
          if(captured.currency!=='INR'||Number(captured.amount)!==Number(order.amount_paise)){
            safeLogger.error('studioflow_booking_capture_mismatch',{bookingId:booking.id,orderId:order.order_id});
            return respond({error:'A captured payment does not match this booking. Do not pay again; contact salon support.'},409);
          }
          const settled=await settle(order.order_id,captured.id);
          if(settled?.refund_required){
            return respond({refund_required:true,refunded:settled.refunded===true});
          }
          if(!await attributeMarketplaceBooking()){
            return respond({error:'Marketplace booking attribution could not be verified. Do not pay again; retry status recovery.'},503);
          }
          return respond({alreadyPaid:true});
        }
      }

      if(!creds.configured)return respond({error:'Platform payment gateway is not configured. The platform owner must add Razorpay credentials.'},503);
      if(booking.status!=='pending'||!booking.hold_expires_at||new Date(booking.hold_expires_at).getTime()<=Date.now()){
        return respond({error:'Reservation expired. Choose another slot.'},409);
      }
      if(webOnlineCheckout&&!webOnline)return respond({error:'Online checkout is unavailable in the configured payment mode.'},503);
      const remainingAmountPaise=Math.max(0,totalAmountPaise-amount);
      if(!order){
        const created=await provider('orders',{method:'POST',body:JSON.stringify({
          amount,currency:'INR',receipt:String(booking.id).replace(/-/g,'').slice(0,40),payment_capture:1,
          notes:{
            studioflow_booking:String(booking.id),
            deposit_percent:'25',
            total_amount_paise:String(totalAmountPaise),
            advance_amount_paise:String(amount),
            remaining_amount_paise:String(remainingAmountPaise),
          }
        })});
        const result=await service.rpc(webOnlineCheckout?'studioflow_register_web_advance_payment':'studioflow_register_payment',{p_booking:booking.id,p_order:created.id,p_amount:amount});
        if(result.error)throw new Error('Reservation changed. Choose another slot before paying.');
        order=result.data;
      }
      if(!order||!/^order_[a-zA-Z0-9]+$/.test(order.order_id)||order.amount_paise!==amount||order.currency!=='INR')
        return respond({error:'A different payment already exists for this booking. Recheck its payment status.'},409);

      // Attribution is internal ledger provenance, not a Razorpay transfer.
      // It must be recorded for every eligible marketplace checkout in both
      // Test and Live modes; the RPC safely returns false for ordinary salons.
      if(!await attributeMarketplaceBooking()){
        return respond({error:'Booking attribution could not be verified. Retry checkout before opening Razorpay.'},503);
      }
      return respond({
        keyId:creds.key,
        orderId:order.order_id,
        amount:order.amount_paise,
        totalAmountPaise,
        remainingAmountPaise,
        depositPercent:25,
        currency:'INR',
        bookingId:booking.id,
        mode:creds.mode,
      });
    }
    const {data:order}=await service.from('studioflow_payment_orders').select('*').eq('booking_id',booking.id).single();if(!order)return respond({error:'Payment order not found'},404);
    if(body.action==='verify'){
      if(body.orderId!==order.order_id||typeof body.paymentId!=='string'||typeof body.signature!=='string'||!await signatureMatches(creds.secret,`${order.order_id}|${body.paymentId}`,body.signature))return respond({error:'Invalid payment signature'},400);
      return respond({booking:await settle(order.order_id,body.paymentId)});
    }
    if(body.action==='reconcile'){
      if(['refund_required','refunding','refunded','refund_failed'].includes(order.status)||booking.payload?.refund_required)return respond({booking:{...booking.payload,refund_required:true},refunded:order.status==='refunded'});
      if(order.status==='captured'){
        if(!/^pay_[A-Za-z0-9]+$/.test(order.payment_id||'')||!order.verified_at)return respond({error:'Payment verification is incomplete. Do not pay again; contact support.'},503);
        if(booking.web_checkout_method==='online')await dispatchReceipts(booking.id);
        return respond({booking:booking.payload});
      }
      if(order.status!=='created')return respond({error:'Payment status cannot be safely reconciled. Do not pay again; contact support.'},409);
      if(!creds.configured)return respond({error:'Payment status cannot be verified while the gateway is unavailable. Do not pay again; retry shortly.'},503);
      const payments=await provider(`orders/${encodeURIComponent(order.order_id)}/payments`);
      if(!Array.isArray(payments?.items))return respond({error:'Payment status could not be verified. Do not pay again; retry shortly.'},503);
      const captures=payments.items.filter((p:any)=>p.status==='captured');
      if(captures.length>1)return respond({error:'Multiple captured attempts found. Do not pay again; contact support.'},409);
      const payment=captures[0];
      if(!payment)return respond({error:'Payment has not been captured yet. Please retry shortly.'},409);
      if(typeof payment.id!=='string'||!/^pay_[A-Za-z0-9]+$/.test(payment.id)||payment.currency!=='INR'||Number(payment.amount)!==Number(order.amount_paise))return respond({error:'Captured payment details do not match. Do not pay again; contact support.'},409);
      return respond({booking:await settle(order.order_id,payment.id)});
    }
    return respond({error:'Unknown payment action'},400);
  }catch(error){
    if(error instanceof SyntaxError)return respond({error:'Invalid JSON request body.'},400);
    safeLogger.error('studioflow_payment_request_failed',{reason:'processing_error'});
    return respond({error:'Payment service could not complete the request. Check payment status before retrying.'},503);
  }
});
