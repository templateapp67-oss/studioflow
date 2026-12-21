// Read-only staging probes. No service-role key, payment API secret or writes.
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import { stagingTarget } from './staging-target.mjs';
const {url,key,db} = stagingTarget();
const required = name => {
  const value = process.env[name];
  assert.ok(value?.trim(), 'Missing '+name);
  return value;
};
const mode = process.argv[2];
if (mode === 'roles') {
  const first = required('QA_BOOKING_A'), other = required('QA_BOOKING_B');
  assert.notEqual(first, other);
  const ids = new Set();
  for (const role of ['OWNER','CUSTOMER','STAFF','OWNER_B','ADMIN']) {
    const client = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const result = await client.auth.signInWithPassword({
      email:required('QA_'+role+'_EMAIL'), password:required('QA_'+role+'_PASSWORD')
    });
    assert.ok(!result.error && result.data.session, role+' login failed');
    try {
      const uid = result.data.user.id;
      assert.ok(!ids.has(uid),'Each role requires a different account');
      ids.add(uid);
      const admin = await client.rpc('is_my_app_admin');
      assert.ok(!admin.error && admin.data === (role === 'ADMIN'), role+' admin permission mismatch');
      if (role !== 'ADMIN') {
        const {data,error} = await client.from('studioflow_bookings')
          .select('id,owner_id,customer_id').in('id',[first,other]);
        assert.ok(!error,role+' booking query failed');
        assert.deepEqual(data.map(row=>row.id),[role==='OWNER_B'?other:first],role+' read isolation');
        if (role.startsWith('OWNER')) assert.equal(data[0].owner_id, uid);
        if (role==='CUSTOMER') assert.equal(data[0].customer_id, uid);
        if (role==='STAFF') {
          const assigned = await client.rpc('studioflow_current_staff_id',{p_owner:data[0].owner_id});
          assert.ok(!assigned.error && assigned.data,'Staff assignment required');
        }
      }
      console.log('PASS '+role+' authentication and scoped access');
    } finally {
      const logout = await client.auth.signOut({scope:'local'});
      assert.ok(!logout.error,'Session cleanup failed');
    }
  }
} else {
  assert.ok(['preflight','captured','refunded','simulation'].includes(mode),'Expected roles, preflight, captured, simulation or refunded');
  assert.equal(required('BOOKING_RAZORPAY_MODE'),'test');
  assert.equal(required('ENABLE_LIVE_RAZORPAY_ROUTE'),'false');
  assert.match(required('RAZORPAY_KEY_ID'),/^rzp_test_[A-Za-z0-9]+$/);
  const res = await fetch(url+'/functions/v1/studioflow-payments',{headers:{apikey:key},redirect:'error'});
  assert.ok(res.ok,'Payment status request failed');
  const status = await res.json();
  assert.ok(status.mode==='test' && status.webCheckout?.mode==='test' && status.webCheckout.online &&
    status.configured && status.webhookConfigured,'Test checkout is not ready');
  console.log('PASS test checkout configuration');
  if (mode !== 'preflight') {
    const client = new pg.Client({connectionString:db,ssl:{rejectUnauthorized:true}});
    await client.connect();
    try {
      await client.query('BEGIN READ ONLY');
      const booking = required('QA_PAYMENT_BOOKING');
      const event = required('QA_EVENT_ID');
      const order = await client.query('select status, payment_id, amount_paise, refund_status, verified_at from public.studioflow_payment_orders where booking_id=$1',[booking]);
      assert.equal(order.rowCount,1);
      const row = order.rows[0];
      assert.equal(row.payment_id,required('QA_PAYMENT_ID'));
      assert.ok(row.verified_at && Number(row.amount_paise)>0);
      assert.equal(Number(row.amount_paise),Number(required('QA_AMOUNT_PAISE')));
      assert.equal(row.status,mode==='refunded'?'refunded':'captured');
      if (mode==='simulation') {
        const job = await client.query("select status,provider_transfer_id,provider_settlement_id from studioflow_commercial.route_transfer_jobs where booking_id=$1 and payment_id=$2 and environment='test'",[booking,row.payment_id]);
        assert.equal(job.rowCount,1);
        assert.equal(job.rows[0].status,'simulated');
        assert.equal(job.rows[0].provider_transfer_id,null);
        assert.equal(job.rows[0].provider_settlement_id,null);
        console.log('PASS Route simulation only. No provider settlement.');
      }
      const receipt = await client.query("select status,event_type from public.processed_webhook_events where provider='razorpay' and event_id=$1",[event]);
      assert.equal(receipt.rowCount,1);
      assert.equal(receipt.rows[0].status,'processed');
      assert.equal(receipt.rows[0].event_type,mode==='refunded'?'refund.processed':'payment.captured');
      await client.query('ROLLBACK');
      console.log('PASS staging order and webhook ledger: '+mode);
    } finally { await client.end(); }
  }
}
