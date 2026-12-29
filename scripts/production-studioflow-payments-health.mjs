import assert from 'node:assert/strict';

const projectRef=process.env.SUPABASE_PROJECT_REF;
assert.equal(projectRef,'zilwgiuiygqqardzutxi','Refusing to probe an unreviewed Supabase project.');

const endpoint=`https://${projectRef}.supabase.co/functions/v1/studioflow-payments`;
const response=await fetch(endpoint,{method:'GET',headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
assert.equal(response.status,200,'studioflow-payments health endpoint must return HTTP 200');
const body=await response.json();
assert.equal(body?.configured,true,'Razorpay key and secret must be configured on the production payment function');
assert.equal(body?.webhookConfigured,true,'Razorpay webhook secret must be configured on the production payment function');
assert.equal(body?.webCheckout?.online,true,'Online booking checkout must be ready and match BOOKING_RAZORPAY_MODE');
assert.equal(body?.webCheckout?.onlineReason,'available','Payment checkout readiness must be fully available');

console.log('PASS: production studioflow-payments is healthy, configured, webhook-ready and checkout-ready; no payment transaction was created.');
console.log(JSON.stringify({
  projectRef,
  httpStatus:response.status,
  configured:body.configured,
  webhookConfigured:body.webhookConfigured,
  mode:body.mode,
  checkoutOnline:body.webCheckout.online,
  checkoutMode:body.webCheckout.mode,
  onlineReason:body.webCheckout.onlineReason
}));
