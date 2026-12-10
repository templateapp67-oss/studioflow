// Phase 08 behavioral gate. Isolated PGlite data only; no live credentials,
// recipients or production mutations. Exercises the actual assembled schema.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createOfflineMigratedDb} from './lib/offline-migrated-db.mjs';

const {db}=await createOfflineMigratedDb();
const owner='a8080000-0000-4000-8000-000000000001';
const otherOwner='a8080000-0000-4000-8000-000000000002';
const customer='a8080000-0000-4000-8000-000000000003';
const bookingId='b8080000-0000-4000-8000-000000000001';
const booking2='b8080000-0000-4000-8000-000000000002';
const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const hours=days.map(day=>({day,enabled:true,fromTime:'09:00',toTime:'20:00'}));
const draft={profile:{businessName:'Lifecycle QA',businessType:'barber',subdomain:'lifecycle-qa'},services:[{id:'cut',name:'Haircut',category:'Hair',description:'QA',price:800,durationMinutes:30}],stylists:[{id:'one',name:'QA Stylist',role:'Stylist',status:'Available',assignedServices:['cut'],schedule:hours,experienceYears:1}]};
const content={...draft,stylists:draft.stylists.map(({schedule,assignedServices,...s})=>s)};
await db.query('insert into auth.users(id,email) values($1,$2),($3,$4),($5,$6),($7,$8)',[owner,'owner@example.invalid',otherOwner,'other@example.invalid',customer,'customer@example.invalid','a8080000-0000-4000-8000-000000000005','unrelated@example.invalid']);
const organization='a8080000-0000-4000-8000-000000000004';
await db.exec('alter table public.salons add column if not exists slug text');
await db.query("insert into public.organization_members(organization_id,user_id,role,status) values($1,$2,'owner','active')",[organization,owner]);
await db.query("insert into public.salons(id,organization_id,slug,name,is_active) values($1,$2,'lifecycle-qa','Lifecycle QA',true)",[organization,organization]);
await db.query('insert into public.studioflow_accounts(user_id,draft) values($1,$2)',[owner,{...draft,extras:{cancellationWindow:0}}]);
await db.query('insert into public.studioflow_websites(owner_id,slug,content) values($1,$2,$3)',[owner,'lifecycle-qa',content]);
const branch=(await db.query("insert into public.branches(site_id,name,operating_hours) values($1,'QA Branch',$2) returning id",[owner,hours])).rows[0].id;
for(const day of days)await db.query("insert into public.studioflow_staff_branch_schedules(site_id,branch_id,staff_id,day_of_week,starts_at,ends_at,is_active) values($1,$2,'one',$3,'09:00','20:00',true)",[owner,branch,day]);
const actor=async(id,role='authenticated')=>{await db.exec('reset role');await db.query('select set_config(\'request.jwt.claim.sub\',$1,false)',[id||'']);if(role)await db.exec(`set role ${role}`);};
const one=async(sql,args=[])=>(await db.query(sql,args)).rows[0];
const insertBooking=async(id,startOffset=5)=>{
  const payload={id,branchId:branch,branchName:'QA Branch',clientName:'QA Customer',clientPhone:'9876543210',clientEmail:'customer@example.invalid',serviceId:'cut',serviceName:'Haircut',servicePrice:800,serviceItems:[{id:'cut',name:'Haircut',price:800,durationMinutes:30}],durationMinutes:30,stylistId:'one',stylistName:'QA Stylist',date:'2030-01-01',time:'10:00',amountPaid:200,paymentStatus:'paid_deposit'};
  return db.query(`insert into public.studioflow_bookings
 (id,owner_id,customer_id,branch_id,stylist_id,status,starts_at,ends_at,hold_expires_at,total_amount,paid_amount,remaining_amount,payload)
 values($1,$2,$3,$6,'one','confirmed',((now() at time zone 'Asia/Kolkata')::date+$4::int+interval '10 hours') at time zone 'Asia/Kolkata',((now() at time zone 'Asia/Kolkata')::date+$4::int+interval '10 hours 30 minutes') at time zone 'Asia/Kolkata',null,800,200,600,$5)`,
 [id,owner,customer,startOffset,JSON.stringify(payload),branch]);
};

await insertBooking(bookingId);
let booking=await one('select * from public.studioflow_bookings where id=$1',[bookingId]);
const originalReference=booking.booking_reference;
const originalPass=booking.slot_pass_code;
assert.match(originalPass,/^NX-.+-R1$/);
assert.equal(booking.slot_revision,1);
assert.equal((await one('select count(*)::int n from public.studioflow_booking_slot_passes where booking_id=$1',[bookingId])).n,1);
assert.equal((await one("select details->>'revision' revision from public.studioflow_booking_receipts where booking_id=$1 and channel='customer_email'",[bookingId])).revision,'1');

// Owner/customer pass read models agree, but only expose an active future pass.
await actor(owner);
let verified=await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,originalPass,bookingId,1]);
assert.equal(verified.result.verified,true);
assert.equal(verified.result.reference,originalReference);
assert.equal((await one('select status,slot_pass_code,slot_revision from public.studioflow_bookings where id=$1',[bookingId])).status,'confirmed','verification never changes status');
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,originalPass,bookingId,2])).result.verified,false);
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,'NX-UNKNOWN',bookingId,1])).result.reason,'invalid_or_inactive_pass');
await actor(customer);
let pass=await one('select public.studioflow_customer_booking_pass($1) result',[bookingId]);
assert.equal(pass.result.slotPass,originalPass);
assert.equal(pass.result.reference,originalReference);
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,originalPass,bookingId,1])).result.reason,'not_authorized','customer cannot use owner verification');
await actor(otherOwner);
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,originalPass,bookingId,1])).result.reason,'not_authorized');
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[otherOwner,originalPass,bookingId,1])).result.verified,false,'cross-tenant code does not verify');
await actor('a8080000-0000-4000-8000-000000000005');
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,originalPass,bookingId,1])).result.reason,'not_authorized','unrelated user cannot claim the owner identity');
await actor('','anon');
await assert.rejects(()=>one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,originalPass,bookingId,1]),/permission/i);
await actor(owner);
for(let i=0;i<10;i++)await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,'NX-UNKNOWN',bookingId,1]);
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,originalPass,bookingId,1])).result.reason,'rate_limited');
await db.exec('reset role');
await db.query('delete from public.studioflow_slot_pass_verification_limits where actor_id=$1',[owner]);
await actor(owner);
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,originalPass,bookingId,1])).result.verified,true);

// A captured payment enters the existing idempotent refund queue on cancel.
await db.exec('reset role');
await db.query(`insert into public.studioflow_payment_orders(booking_id,order_id,amount_paise,status,payment_id)
 values($1,'order_lifecycle_qa',20000,'captured','pay_lifecycle_qa')`,[bookingId]);
await db.query("update public.studioflow_booking_receipts set status='accepted',accepted_at=now() where booking_id=$1 and channel='customer_email'",[bookingId]);
await actor(owner);
await db.query("select public.studioflow_update_booking($1,'cancelled')",[bookingId]);
await db.exec('reset role');
booking=await one('select * from public.studioflow_bookings where id=$1',[bookingId]);
assert.equal(booking.booking_reference,originalReference,'reference survives cancellation');
assert.equal(booking.slot_pass_code,null);
assert.equal((await one("select status from public.studioflow_payment_orders where booking_id=$1",[bookingId])).status,'refund_required');
await actor(owner);
await db.query("select public.studioflow_update_booking($1,'cancelled')",[bookingId]).catch(()=>{});
await db.exec('reset role');
assert.equal((await one("select status from public.studioflow_payment_orders where booking_id=$1",[bookingId])).status,'refund_required','refund job is not duplicated/reset');
assert.equal((await one("select status from public.studioflow_booking_receipts where booking_id=$1 and channel='customer_email'",[bookingId])).status,'accepted','accepted provider message is not recalled');
assert.equal((await one("select status,skip_reason from public.studioflow_booking_receipts where booking_id=$1 and channel='admin_email'",[bookingId])).skip_reason,'booking_cancelled');
assert.equal((await one("select status from public.studioflow_booking_lifecycle_deliveries where booking_id=$1 and channel='customer_cancellation'",[bookingId])).status,'pending');
assert.equal((await one("select status from public.studioflow_transactional_email_outbox where event_key=$1",['booking-reminder:'+bookingId])).status,'suppressed','cancellation suppresses the current revision reminder immediately');
assert.equal((await one('select invalidated_reason from public.studioflow_booking_slot_passes where booking_id=$1',[bookingId])).invalidated_reason,'cancelled');
assert.equal((await one('select kind from public.studioflow_booking_lifecycle_events where booking_id=$1',[bookingId])).kind,'cancelled');
await actor(customer);
pass=await one('select public.studioflow_customer_booking_pass($1) result',[bookingId]);
assert.equal(pass.result.slotPass,null,'cancelled customer pass is inactive');
assert.equal(pass.result.reference,originalReference);
await actor(owner);
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,originalPass,bookingId,1])).result.verified,false,'old pass cannot authorize arrival');

// Cancellation before the worker claims a queued confirmation stops it.
await db.exec('reset role');
await insertBooking(booking2);
await actor(owner);
const secondPass=(await one('select slot_pass_code from public.studioflow_bookings where id=$1',[booking2])).slot_pass_code;
await db.query("select public.studioflow_update_booking($1,'cancelled')",[booking2]);
await db.exec('reset role');
assert.equal((await one("select status,skip_reason from public.studioflow_booking_receipts where booking_id=$1 and channel='customer_email'",[booking2])).skip_reason,'booking_cancelled');
assert.equal((await one("select status from public.studioflow_transactional_email_outbox where event_key=$1",['booking-reminder:'+booking2])).status,'suppressed','cancellation before send suppresses the current reminder');
await actor(owner);
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,secondPass,booking2,1])).result.verified,false);

// Invalid reschedule leaves the original appointment and queues untouched.
const moveId='b8080000-0000-4000-8000-000000000003';
await db.exec('reset role');
await insertBooking(moveId);
const beforeMove=await one('select * from public.studioflow_bookings where id=$1',[moveId]);
await actor(customer);
await assert.rejects(()=>db.query('select public.studioflow_android_reschedule($1,$2,$3,$4)',[moveId,'2031-01-01','03:00','one']),/unavailable|retained/i);
let afterFailure=await one('select * from public.studioflow_bookings where id=$1',[moveId]);
assert.equal(afterFailure.status,'confirmed');
assert.equal(afterFailure.starts_at.toISOString(),beforeMove.starts_at.toISOString());
assert.equal(afterFailure.slot_revision,1);
await db.exec('reset role');
assert.equal((await one("select count(*)::int n from public.studioflow_booking_lifecycle_deliveries where booking_id=$1 and channel in ('customer_reschedule','customer_cancellation')",[moveId])).n,0);

// Real availability validation + atomic revision/pass replacement.
await db.query("update public.studioflow_booking_receipts set status='accepted' where booking_id=$1 and channel='customer_email'",[moveId]);
await actor(customer);
const targetDate=(await one("select ((now() at time zone 'Asia/Kolkata')::date+7)::text as day")).day;
const moved=await one('select public.studioflow_android_reschedule_revisioned($1,$2,$3,$4,$5) result',[moveId,targetDate,'11:00','one',1]);
await db.exec('reset role');
assert.equal(moved.result.slot_revision,2);
assert.equal(moved.result.booking_reference,beforeMove.booking_reference);
assert.notEqual(moved.result.slot_pass_code,beforeMove.slot_pass_code);
assert.equal(moved.result.payload.date,targetDate);
assert.equal(moved.result.payload.time,'11:00');
afterFailure=await one('select * from public.studioflow_bookings where id=$1',[moveId]);
assert.equal(afterFailure.status,'confirmed','reschedule never temporarily cancels');
assert.equal((await one("select status from public.studioflow_booking_receipts where booking_id=$1 and channel='customer_email'",[moveId])).status,'accepted','old accepted confirmation retained');
assert.equal((await one("select status from public.studioflow_booking_lifecycle_deliveries where booking_id=$1 and channel='customer_reschedule' and revision=2",[moveId])).status,'pending');
assert.equal((await one("select details->>'revision' revision from public.studioflow_booking_lifecycle_deliveries where booking_id=$1 and channel='customer_reschedule'",[moveId])).revision,'2');
assert.equal((await one("select count(*)::int n from public.studioflow_booking_lifecycle_events where booking_id=$1 and kind='rescheduled'",[moveId])).n,1);
assert.equal((await one('select count(*)::int n from public.studioflow_booking_slot_passes where booking_id=$1',[moveId])).n,2);
assert.equal((await one('select invalidated_reason from public.studioflow_booking_slot_passes where booking_id=$1 and revision=1',[moveId])).invalidated_reason,'rescheduled');
await actor(customer);
await assert.rejects(()=>db.query('select public.studioflow_android_reschedule_revisioned($1,$2,$3,$4,$5)',[moveId,targetDate,'11:00','one',1]),/Appointment changed/i);
assert.equal((await one('select slot_revision from public.studioflow_bookings where id=$1',[moveId])).slot_revision,2,'stale client revision cannot move the booking again');
await db.exec('reset role');
await actor(owner);
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,beforeMove.slot_pass_code,moveId,1])).result.verified,false,'old code + old revision rejected');
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,beforeMove.slot_pass_code,moveId,2])).result.verified,false,'old code + new revision rejected');
assert.equal((await one('select public.studioflow_owner_verify_slot_pass($1,$2,$3,$4) result',[owner,moved.result.slot_pass_code,moveId,2])).result.verified,true);
await db.exec('reset role');
const staleWrite=await db.query("update public.studioflow_bookings set starts_at=starts_at+interval '1 hour' where id=$1 and slot_revision=1",[moveId]);
assert.equal(staleWrite.affectedRows,0,'a stale revision cannot overwrite the replacement slot');
const reopened=await db.query("update public.studioflow_bookings set status='confirmed' where id=$1 returning slot_revision,slot_pass_code",[bookingId]);
assert.equal(reopened.rows[0].slot_revision,2,'legacy owner restore gets a fresh revision');
assert.notEqual(reopened.rows[0].slot_pass_code,originalPass,'legacy owner restore cannot resurrect the old pass');
const oldPush=await one("select nexora_push_private.event_current(e) current from nexora_push_private.outbox e where event_key=$1",['booking_confirmed:'+moveId]);
const newPush=await one("select nexora_push_private.event_current(e) current from nexora_push_private.outbox e where event_key=$1",['booking_confirmed:'+moveId+':r2']);
assert.equal(oldPush.current,false,'stale queued confirmation push is suppressed');
assert.equal(newPush.current,true,'replacement push uses the existing channel');
await db.query("update public.studioflow_booking_lifecycle_deliveries set status='accepted',accepted_at=now() where booking_id=$1 and channel='customer_reschedule' and revision=2",[moveId]);
// A second move uses the same channel but a distinct revision/provider key;
// both the database and dispatch remain revision-deduplicated.
const secondDay=(await one("select ((now() at time zone 'Asia/Kolkata')::date+8)::text as day")).day;
await actor(customer);
const secondMove=await one('select public.studioflow_android_reschedule($1,$2,$3,$4) result',[moveId,secondDay,'11:00','one']);
await db.exec('reset role');
assert.equal(secondMove.result.slot_revision,3);
assert.equal((await one("select count(*)::int n from public.studioflow_booking_lifecycle_deliveries where booking_id=$1 and channel='customer_reschedule'",[moveId])).n,2);
const priorLifecycle=await one("select status from public.studioflow_booking_lifecycle_deliveries where booking_id=$1 and channel='customer_reschedule' and revision=2",[moveId]);
assert.equal(priorLifecycle.status,'accepted','previous reschedule delivery history is preserved');
const claimed=await db.query('select * from public.studioflow_claim_booking_lifecycle_deliveries($1)',[moveId]);
assert.deepEqual(claimed.rows.map(r=>[r.channel,r.revision]).sort(),[['admin_lifecycle',3],['customer_reschedule',3]],'only current unaccepted lifecycle deliveries are claimed');
const lifecycleJob=await one("select details from public.studioflow_booking_lifecycle_deliveries where booking_id=$1 and channel='customer_reschedule' and revision=3",[moveId]);
assert.equal(lifecycleJob.details.revision,3);
assert.equal(lifecycleJob.details.emailEventKey,moveId+':rescheduled:3');
const staleOutbox={event_key:moveId+':rescheduled:2',kind:'booking_confirmation',recipient_email:'qa@example.invalid',email_payload:'{}',booking_id:moveId,status:'pending'};
await db.query("insert into public.studioflow_transactional_email_outbox(event_key,kind,recipient_email,email_payload,booking_id,status) values($1,$2,$3,$4,$5,$6)",Object.values(staleOutbox));
assert.equal((await one('select public.studioflow_email_cancel_booking_queue($1) n',[moveId])).n,1,'obsolete queued lifecycle revision is suppressed');
assert.equal((await one("select status from public.studioflow_transactional_email_outbox where event_key=$1",[staleOutbox.event_key])).status,'suppressed');
const reminder=await one("select * from public.studioflow_transactional_email_outbox where event_key=$1",['booking-reminder:'+moveId+':r3']);
assert.equal(reminder.status,'pending','current replacement reminder stays queued');
assert.equal(reminder.email_payload.bookingData.slotRevision,3);
assert.equal(reminder.email_payload.bookingData.payload.time,'11:00');
assert.equal(reminder.email_payload.bookingData.bookingReference,beforeMove.booking_reference);
assert.equal(reminder.email_payload.bookingData.payload.date,secondDay);
const oldReminder=await one("select status from public.studioflow_transactional_email_outbox where event_key=$1",['booking-reminder:'+moveId+':r2']);
assert.equal(oldReminder.status,'suppressed','reschedule updates the reminder schedule');
const reminderCount=await one("select count(*)::int n from public.studioflow_transactional_email_outbox where booking_id=$1 and kind='booking_reminder'",[moveId]);
assert.equal(reminderCount.n,3,'one immutable row per revision, never duplicate sends for a revision');
assert.equal(new Set((await db.query("select event_key from public.studioflow_transactional_email_outbox where booking_id=$1 and kind='booking_reminder'",[moveId])).rows.map(r=>r.event_key)).size,3);
assert.equal((await one("select has_function_privilege('anon','public.studioflow_email_cancel_booking_queue(uuid)','execute') allowed")).allowed,false);
assert.equal((await one("select has_function_privilege('service_role','public.studioflow_email_cancel_booking_queue(uuid)','execute') allowed")).allowed,true);
const earlyClaim=await db.query('select * from public.studioflow_email_claim_due(20)');
assert.equal(earlyClaim.rows.some(r=>r.event_key==='booking-reminder:'+moveId+':r3'),false,'future reminder is not sent early');
await db.query("update public.studioflow_transactional_email_outbox set next_attempt_at=now() where event_key=$1",['booking-reminder:'+moveId+':r3']);
const dueClaim=await db.query('select * from public.studioflow_email_claim_due(20)');
assert.equal(dueClaim.rows.find(r=>r.event_key==='booking-reminder:'+moveId+':r3')?.status,'sending','due pending reminder is claimed by the existing retry worker');
await db.query("update public.studioflow_transactional_email_outbox set created_at=now()-interval '30 days' where event_key=$1",['booking-reminder:'+moveId+':r3']);
assert.equal((await one('select public.studioflow_email_mark_failed($1,$2,$3) ok',['booking-reminder:'+moveId+':r3','qa_transient',true])).ok,true);
const retryableReminder=await one("select status,retryable,next_attempt_at>now() as deferred from public.studioflow_transactional_email_outbox where event_key=$1",['booking-reminder:'+moveId+':r3']);
assert.equal(retryableReminder.status,'failed');
assert.equal(retryableReminder.retryable,true,'reminder retry window starts at send, not booking creation');
assert.equal(retryableReminder.deferred,true);

// Revision-bound reminder key: old schedule cannot duplicate the new one.
const edge=readFileSync('supabase/functions/studioflow-booking-emails/index.ts','utf8');
assert.match(edge,/revision === 1 \? `booking-\$\{type\}:\$\{bookingRef\}` : `booking-\$\{type\}:\$\{bookingRef\}:r\$\{revision\}`/);
assert.match(edge,/Cancelled appointments cannot receive confirmations or reminders/);
assert.match(edge,/Number\(body\.slotRevision\) !== revision/);
const worker=readFileSync('supabase/functions/studioflow-payments/booking-receipts.ts','utf8');
assert.match(worker,/stale_receipt_revision/);
assert.match(worker,/stale_lifecycle_event/);
const ownerDetails=readFileSync('src/components/OwnerBookingDetails.tsx','utf8');
assert.match(ownerDetails,/studioflow_owner_verify_slot_pass/);
assert.match(ownerDetails,/Customer:[\s\S]*Reference:[\s\S]*Slot pass:[\s\S]*Services:[\s\S]*Professional:[\s\S]*Branch:[\s\S]*Time:[\s\S]*Paid:[\s\S]*Due:/);
assert.doesNotMatch(ownerDetails,/studioflow_update_booking|payBookingDeposit|settle/,'owner pass verification cannot complete or charge');
const customerBookings=readFileSync('src/components/CustomerBookings.tsx','utf8');
assert.match(customerBookings,/booking\.status !== 'confirmed'/);
assert.match(customerBookings,/bookingRef: bookingId/,'Edge lookup keeps the UUID while stored data supplies the display reference');
assert.match(customerBookings,/slotRevision: booking\.slot_revision/);
const appointments=readFileSync('src/components/customer/Appointments.tsx','utf8');
assert.match(appointments,/studioflow_android_reschedule_revisioned/);
assert.match(appointments,/p_expected_revision:booking\.slot_revision/);
assert.match(readFileSync('src/components/customer/BookingPass.tsx','utf8'),/Current slot revision/);

// History/audit tables remain server-only even for the booking owner.
await db.exec('set role authenticated');
await assert.rejects(()=>db.query('select * from public.studioflow_booking_slot_passes'),/permission|policy/i);
await assert.rejects(()=>db.query('select * from public.studioflow_booking_lifecycle_deliveries'),/permission|policy/i);
await assert.rejects(()=>db.query('select * from public.studioflow_booking_lifecycle_events'),/permission|policy/i);
await db.exec('reset role');
console.log('PASS: Phase 08 owner authorization/cross-tenant/rate limit, active revision passes, cancellation before/after send, refund retention, reschedule validation/races, stale push/receipt suppression and revision-bound reminders.');
await db.close();
