// Offline behavioral gate for 20261214050000_studioflow_booking_receipt_recovery.sql.
// Isolated PGlite replay on the shared offline migrated database: no live
// credentials, recipients or production mutations.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const MIGRATION_FILE = 'supabase/migrations/20261214050000_studioflow_booking_receipt_recovery.sql';
const migration = readFileSync(MIGRATION_FILE, 'utf8');

// Source-level contracts that do not depend on the replayed schema.
assert.equal((migration.match(/^begin;$/gim) || []).length, 1, 'one explicit transaction begins');
assert.equal((migration.match(/^commit;$/gim) || []).length, 1, 'one explicit transaction commits');
assert.doesNotMatch(migration, /drop\s+(schema|database|table)\b/i, 'migration is forward-only and non-destructive');
assert.match(migration, /create or replace function public\.studioflow_customer_booking_pass\(p_booking uuid\)[\s\S]*?security definer set search_path=''/i);
assert.match(migration, /'emailStatusReason',\(select coalesce\(r\.skip_reason,r\.last_error_code\)[\s\S]*?channel='customer_email'/i);
assert.match(migration, /'whatsappStatusReason',\(select coalesce\(r\.skip_reason,r\.last_error_code\)[\s\S]*?channel='whatsapp'/i);
assert.doesNotMatch(migration, /recipient_email|provider_message_id.*jsonb_build_object|auth\.users/, 'the pass read model never exposes recipient addresses or provider ids');
assert.match(migration, /create or replace function public\.studioflow_requeue_booking_receipt\(p_booking uuid, p_channel text\)[\s\S]*?security invoker set search_path=''/i);
assert.match(migration, /revoke all on function public\.studioflow_requeue_booking_receipt\(uuid, text\) from public, anon, authenticated;/i);
assert.match(migration, /grant execute on function public\.studioflow_requeue_booking_receipt\(uuid, text\) to service_role;/i);
assert.doesNotMatch(migration, /studioflow_retry_unsent_whatsapp_receipt/, 'the new migration must not depend on unobserved functions');
assert.doesNotMatch(migration, /grant\s+[^;]*\bto\s+[^;]*\banon\b/i, 'no grant reaches anon');

// The customer pass component must render the reasons without changing the
// existing status labels.
const bookingPassSource = readFileSync('src/components/customer/BookingPass.tsx', 'utf8');
assert.match(bookingPassSource, /emailStatusReason\?:string\|null/);
assert.match(bookingPassSource, /whatsappStatusReason\?:string\|null/);
assert.match(bookingPassSource, /Not sent \(skipped\)/);
assert.match(bookingPassSource, /Needs review/);
assert.match(bookingPassSource, /Not queued/);
assert.match(bookingPassSource, /Current slot revision/);

// The checkout flow must expose an explicit, opt-in WhatsApp receipt consent
// bound to the persisted preference and the checkbox type.
const bookingFlowSource = readFileSync('src/components/customer/BookingFlow.tsx', 'utf8');
assert.match(bookingFlowSource, /whatsappConsent,setWhatsappConsent/);
assert.match(bookingFlowSource, /<input type="checkbox" checked=\{whatsappConsent\} disabled=\{!!reserved\} onChange=\{event=>setWhatsappConsent\(event\.target\.checked\)\}\/> Send my booking receipt on WhatsApp/);
assert.doesNotMatch(bookingFlowSource, /<input type="checkbox"[^>]*(autoComplete|name=|type="tel"|type="email")/, 'consent checkbox must not collide with name/mobile identity fields');
const css = readFileSync('src/components/customer/booking-first.css', 'utf8');
assert.match(css, /\.cr-quick-booking \.cr-form input\[type="checkbox"\]\s*\{[^}]*min-height:\s*0;[^}]*\}/, 'checkbox is excluded from the 48px text-input rule');
assert.match(css, /\.cr-quick-booking \.cr-form label\.cr-consent-row\s*\{[^}]*display:\s*flex;/);

const { db } = await createOfflineMigratedDb();
const owner = 'c9140000-0000-4000-8000-000000000001';
const customer = 'c9140000-0000-4000-8000-000000000002';
const stranger = 'c9140000-0000-4000-8000-000000000003';
const bookingId = 'd9140000-0000-4000-8000-000000000001';
const pastBooking = 'd9140000-0000-4000-8000-000000000002';
const cancelledBooking = 'd9140000-0000-4000-8000-000000000003';
const demoBooking = 'd9140000-0000-4000-8000-000000000004';
const whatsappBooking = 'd9140000-0000-4000-8000-000000000005';
const legacyBooking = 'd9140000-0000-4000-8000-000000000006';

const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hours = days.map(day => ({ day, enabled: true, fromTime: '09:00', toTime: '20:00' }));
const draft = {
  profile: { businessName: 'Receipt Recovery QA', businessType: 'barber', subdomain: 'receipt-recovery-qa' },
  services: [{ id: 'cut', name: 'Haircut', category: 'Hair', description: 'QA', price: 800, durationMinutes: 30 }],
  stylists: [{ id: 'pro', name: 'QA Pro', role: 'Stylist', status: 'Available', assignedServices: ['cut'], schedule: hours, experienceYears: 1 }],
  extras: { cancellationWindow: 0 },
};
const content = { ...draft, stylists: draft.stylists.map(({ schedule, assignedServices, ...rest }) => rest) };

const actor = async (id, role = 'authenticated') => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id || '']);
  if (role) await db.exec(`set role ${role}`);
};
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];

try {
  await db.query('insert into auth.users(id,email) values($1,$2),($3,$4),($5,$6)', [
    owner, 'owner@example.invalid', customer, 'customer@example.invalid', stranger, 'stranger@example.invalid',
  ]);
  const organization = 'c9140000-0000-4000-8000-000000000010';
  await db.exec('alter table public.salons add column if not exists slug text');
  await db.query("insert into public.organization_members(organization_id,user_id,role,status) values($1,$2,'owner','active')", [organization, owner]);
  await db.query("insert into public.salons(id,organization_id,slug,name,is_active) values($1,$2,'receipt-recovery-qa','Receipt Recovery QA',true)", [organization, organization]);
  await db.query('insert into public.studioflow_accounts(user_id,draft) values($1,$2)', [owner, draft]);
  await db.query('insert into public.studioflow_websites(owner_id,slug,content) values($1,$2,$3)', [owner, 'receipt-recovery-qa', content]);
  const branch = (await db.query("insert into public.branches(site_id,name,operating_hours) values($1,'QA Branch',$2) returning id", [owner, hours])).rows[0].id;
  for (const day of days) {
    await db.query("insert into public.studioflow_staff_branch_schedules(site_id,branch_id,staff_id,day_of_week,starts_at,ends_at,is_active) values($1,$2,'pro',$3,'09:00','20:00',true)", [owner, branch, day]);
  }

  const insertBooking = async (id, { status = 'confirmed', startInterval = '5 days 10 hours', payload = {}, whatsappConsent = false } = {}) => {
    const body = {
      id, clientName: 'QA Customer', clientPhone: '9876543210', clientEmail: 'customer@example.invalid',
      serviceId: 'cut', serviceName: 'Haircut', servicePrice: 800, branchId: branch, branchName: 'QA Branch',
      stylistId: 'pro', stylistName: 'QA Pro', date: '2030-01-01', time: '10:00', durationMinutes: 30, ...payload,
    };
    await db.query(
      `with appointment_window as (
         select
           case
             when $6::text = 'past-business-hours' then
               (date_trunc('day', timezone('Asia/Kolkata', now())) - interval '1 day' + interval '10 hours') at time zone 'Asia/Kolkata'
             else now() + ($6::text)::interval
           end as starts_at,
           case
             when $6::text = 'past-business-hours' then
               to_char(date_trunc('day', timezone('Asia/Kolkata', now())) - interval '1 day' + interval '10 hours', 'YYYY-MM-DD')
             else null
           end as local_date
       )
       insert into public.studioflow_bookings
         (id,owner_id,customer_id,branch_id,stylist_id,status,starts_at,ends_at,total_amount,paid_amount,remaining_amount,payload,web_receipt_whatsapp)
       select $1,$2,$3,$4,'pro',$5,aw.starts_at,aw.starts_at+interval '30 minutes',800,0,800,
         case when aw.local_date is not null
           then $7::jsonb || jsonb_build_object('date',aw.local_date,'time','10:00')
           else $7::jsonb
         end,
         $8
       from appointment_window as aw`,
      `with booking_time as (
         select (date_trunc('day', now() at time zone 'Asia/Kolkata') + $6::interval)
           at time zone 'Asia/Kolkata' as starts_at
       )
       insert into public.studioflow_bookings
         (id,owner_id,customer_id,branch_id,stylist_id,status,starts_at,ends_at,total_amount,paid_amount,remaining_amount,payload,web_receipt_whatsapp)
       select $1,$2,$3,$4,'pro',$5,booking_time.starts_at,
         booking_time.starts_at+interval '30 minutes',800,0,800,$7,$8
       from booking_time`,
      [id, owner, customer, branch, status, startInterval, JSON.stringify(body), whatsappConsent],
    );
  };

  // Apply the migration twice to prove idempotency on the assembled schema.
  await db.exec(migration);
  await db.exec(migration);
  console.log('PASS: 20261214050000 applies and re-applies cleanly on the offline migrated schema.');

  // --- grants -----------------------------------------------------------
  const privileges = await one(`select
      has_function_privilege('authenticated','public.studioflow_customer_booking_pass(uuid)','execute') as pass_authenticated,
      has_function_privilege('anon','public.studioflow_customer_booking_pass(uuid)','execute') as pass_anon,
      has_function_privilege('service_role','public.studioflow_customer_booking_pass(uuid)','execute') as pass_service,
      has_function_privilege('service_role','public.studioflow_requeue_booking_receipt(uuid,text)','execute') as requeue_service,
      has_function_privilege('anon','public.studioflow_requeue_booking_receipt(uuid,text)','execute') as requeue_anon,
      has_function_privilege('authenticated','public.studioflow_requeue_booking_receipt(uuid,text)','execute') as requeue_authenticated`);
  assert.deepEqual(privileges, {
    pass_authenticated: true, pass_anon: false, pass_service: false,
    requeue_service: true, requeue_anon: false, requeue_authenticated: false,
  }, 'pass stays authenticated-only; requeue stays service-role-only');
  const requeueDefinition = (await db.query("select pg_get_functiondef('public.studioflow_requeue_booking_receipt(uuid,text)'::regprocedure) as def")).rows[0].def;
  assert.match(requeueDefinition, /RETURNS boolean/);
  assert.doesNotMatch(requeueDefinition, /SECURITY DEFINER/i, 'requeue stays security invoker (the pg_get_functiondef default omits the INVOKER keyword)');
  await actor('', 'authenticated');
  await assert.rejects(() => one('select public.studioflow_requeue_booking_receipt($1,$2)', [bookingId, 'customer_email']), /permission/i,
    'authenticated clients cannot execute the requeue RPC');

  // --- pass reason fields -----------------------------------------------
  await db.exec('reset role');
  await insertBooking(pastBooking, { startInterval: 'past-business-hours' });
  await insertBooking(cancelledBooking, { status: 'confirmed', startInterval: '6 days' });
  await insertBooking(demoBooking, { startInterval: '7 days', payload: { demo: true } });
  await insertBooking(whatsappBooking, { startInterval: '8 days', whatsappConsent: true });
  await insertBooking(legacyBooking, { startInterval: '9 days' });
  await insertBooking(bookingId, { startInterval: '5 days' });
  await insertBooking(pastBooking, { startInterval: '-2 days 10 hours' });
  await insertBooking(cancelledBooking, { status: 'confirmed', startInterval: '6 days 10 hours' });
  await insertBooking(demoBooking, { startInterval: '7 days 10 hours', payload: { demo: true } });
  await insertBooking(whatsappBooking, { startInterval: '8 days 10 hours', whatsappConsent: true });
  await insertBooking(legacyBooking, { startInterval: '9 days 10 hours' });
  await insertBooking(bookingId, { startInterval: '5 days 10 hours' });

  // WhatsApp consent triggers a whatsapp receipt row only when opted in.
  const whatsappRows = (await db.query("select channel from public.studioflow_booking_receipts where booking_id=$1 order by channel", [whatsappBooking])).rows.map(r => r.channel);
  assert.deepEqual(whatsappRows, ['admin_email', 'customer_email', 'whatsapp'], 'explicit consent enqueues a WhatsApp receipt');
  const legacyRows = (await db.query("select channel from public.studioflow_booking_receipts where booking_id=$1 order by channel", [legacyBooking])).rows.map(r => r.channel);
  assert.deepEqual(legacyRows, ['admin_email', 'customer_email'], 'missing consent never enqueues WhatsApp');

  // No receipt row for the demo booking; cancelled-before-confirm has none.
  assert.equal((await one('select count(*)::int n from public.studioflow_booking_receipts where booking_id=$1', [demoBooking])).n, 0);

  // Pending rows expose null reasons (nothing has failed or been skipped yet).
  await actor(customer);
  let pass = (await one('select public.studioflow_customer_booking_pass($1) r', [bookingId])).r;
  assert.equal(pass.emailStatus, 'pending');
  assert.equal(pass.emailStatusReason, null, 'a queued receipt has no failure reason');
  assert.equal(pass.whatsappStatus, 'not_queued');
  assert.equal(pass.whatsappStatusReason, null, 'an unqueued channel has no reason');

  // Stranger and anonymous callers still cannot read another customer's pass.
  await actor(stranger);
  assert.equal((await one('select public.studioflow_customer_booking_pass($1) r', [bookingId])).r, null);
  await actor('', 'authenticated');
  assert.equal((await one('select public.studioflow_customer_booking_pass($1) r', [bookingId])).r, null);

  // Review row: last_error_code surfaces as the reason.
  await db.exec('reset role');
  await db.query("update public.studioflow_booking_receipts set status='review', last_error_code='transactional_email_failed', last_attempt_at=now() where booking_id=$1 and channel='customer_email'", [bookingId]);
  await actor(customer);
  pass = (await one('select public.studioflow_customer_booking_pass($1) r', [bookingId])).r;
  assert.equal(pass.emailStatus, 'review');
  assert.equal(pass.emailStatusReason, 'transactional_email_failed');

  // Skipped row: skip_reason wins over last_error_code.
  await db.exec('reset role');
  await db.query("update public.studioflow_booking_receipts set status='skipped', skip_reason='test_recipient_not_allowlisted', last_error_code='previous_code' where booking_id=$1 and channel='customer_email'", [bookingId]);
  await actor(customer);
  pass = (await one('select public.studioflow_customer_booking_pass($1) r', [bookingId])).r;
  assert.equal(pass.emailStatus, 'skipped');
  assert.equal(pass.emailStatusReason, 'test_recipient_not_allowlisted', 'skip_reason takes precedence over a stale error code');

  // Cancellation trigger parks pending receipts as skipped booking_cancelled
  // and the pass carries that reason.
  await actor(owner);
  await db.query("select public.studioflow_update_booking($1,'cancelled')", [cancelledBooking]).catch(() => {});
  await db.exec('reset role');
  const cancelledState = await one("select status, skip_reason from public.studioflow_booking_receipts where booking_id=$1 and channel='customer_email'", [cancelledBooking]);
  assert.equal(cancelledState.status, 'skipped');
  assert.equal(cancelledState.skip_reason, 'booking_cancelled');
  await actor(customer);
  pass = (await one('select public.studioflow_customer_booking_pass($1) r', [cancelledBooking])).r;
  assert.equal(pass.status, 'cancelled');
  assert.equal(pass.emailStatus, 'skipped');
  assert.equal(pass.emailStatusReason, 'booking_cancelled');
  assert.equal(pass.slotPass, null);

  // WhatsApp review reason surfaces separately from the email channel.
  await db.exec('reset role');
  await db.query("update public.studioflow_booking_receipts set status='review', last_error_code='test_recipient_not_allowlisted', last_attempt_at=now() where booking_id=$1 and channel='whatsapp'", [whatsappBooking]);
  await actor(customer);
  pass = (await one('select public.studioflow_customer_booking_pass($1) r', [whatsappBooking])).r;
  assert.equal(pass.whatsappStatus, 'review');
  assert.equal(pass.whatsappStatusReason, 'test_recipient_not_allowlisted');
  assert.equal(pass.emailStatusReason, null);
  console.log('PASS: the customer booking pass exposes per-channel receipt reasons while keeping customer-only scope.');

  // --- requeue RPC ------------------------------------------------------ */
  const requeue = async (booking, channel) => {
    await db.exec('reset role');
    return (await db.query('select public.studioflow_requeue_booking_receipt($1,$2) ok', [booking, channel])).rows[0].ok;
  };
  const receipt = async (booking, channel) => one(
    'select status, attempts, last_error_code, skip_reason, provider_message_id, next_attempt_at<=now() as due from public.studioflow_booking_receipts where booking_id=$1 and channel=$2',
    [booking, channel],
  );

  // WhatsApp pre-send failure (provider not configured) is requeued.
  assert.equal(await requeue(bookingId, 'whatsapp'), false, 'a channel with no receipt row is not requeued');
  assert.equal(await requeue(bookingId, 'customer_email'), true);
  let row = await receipt(bookingId, 'customer_email');
  assert.deepEqual(row, { status: 'pending', attempts: 0, last_error_code: null, skip_reason: null, provider_message_id: null, due: true },
    'requeue resets status, attempts, error and skip reason and makes the row due now');
  assert.equal(await requeue(bookingId, 'customer_email'), false, 'an already pending receipt is not requeued twice');

  // Admin channel still works independently.
  await db.exec('reset role');
  await db.query("update public.studioflow_booking_receipts set status='review', last_error_code='test_recipient_not_allowlisted', last_attempt_at=now() where booking_id=$1 and channel='admin_email'", [bookingId]);
  assert.equal(await requeue(bookingId, 'admin_email'), true);
  assert.equal((await receipt(bookingId, 'admin_email')).status, 'pending');

  // Legacy skipped row is requeued and its skip_reason cleared.
  await db.exec('reset role');
  await db.query("update public.studioflow_booking_receipts set status='skipped', skip_reason='test_recipient_not_allowlisted', attempts=3 where booking_id=$1 and channel='customer_email'", [legacyBooking]);
  assert.equal(await requeue(legacyBooking, 'customer_email'), true);
  row = await receipt(legacyBooking, 'customer_email');
  assert.equal(row.status, 'pending');
  assert.equal(row.attempts, 0);
  assert.equal(row.skip_reason, null);

  // WhatsApp provider-not-configured and allowlist failures are requeued.
  for (const code of ['whatsapp_provider_not_configured', 'test_recipient_not_allowlisted', 'whatsapp_http_400', 'whatsapp_http_403', 'whatsapp_http_429', 'invalid_or_missing_recipient']) {
    await db.exec('reset role');
    await db.query("update public.studioflow_booking_receipts set status='review', attempts=2, provider_message_id=null, last_attempt_at=now(), last_error_code=$2 where booking_id=$1 and channel='whatsapp'", [whatsappBooking, code]);
    assert.equal(await requeue(whatsappBooking, 'whatsapp'), true, 'pre-send WhatsApp failure is requeued: ' + code);
    assert.equal((await receipt(whatsappBooking, 'whatsapp')).status, 'pending');
  }

  // Ambiguous or post-send WhatsApp states are never auto-requeued.
  for (const code of ['ambiguous_whatsapp_send', 'ambiguous_whatsapp_http_500', 'whatsapp_http_500', 'whatsapp_http_503']) {
    await db.exec('reset role');
    await db.query("update public.studioflow_booking_receipts set status='review', provider_message_id=null, last_attempt_at=now(), last_error_code=$2 where booking_id=$1 and channel='whatsapp'", [whatsappBooking, code]);
    assert.equal(await requeue(whatsappBooking, 'whatsapp'), false, 'WhatsApp failure stays in review for a human: ' + code);
    assert.equal((await receipt(whatsappBooking, 'whatsapp')).status, 'review');
  }
  await db.exec('reset role');
  await db.query("update public.studioflow_booking_receipts set status='review', provider_message_id='wamid.ACCEPTED', last_attempt_at=now(), last_error_code='whatsapp_provider_not_configured' where booking_id=$1 and channel='whatsapp'", [whatsappBooking]);
  assert.equal(await requeue(whatsappBooking, 'whatsapp'), false, 'a receipt with a provider message id is never requeued');
  await db.exec('reset role');
  await db.query("update public.studioflow_booking_receipts set status='skipped', skip_reason='booking_cancelled', provider_message_id=null, last_attempt_at=now(), last_error_code=null where booking_id=$1 and channel='whatsapp'", [whatsappBooking]);
  assert.equal(await requeue(whatsappBooking, 'whatsapp'), false, 'WhatsApp receipt must be in review; skipped rows are not requeued');

  // Unknown/unsupported channel names are rejected by the channel filter.
  assert.equal(await requeue(bookingId, 'sms'), false);

  // Lifecycle guards: cancelled, past and demo bookings are not requeued.
  assert.equal(await requeue(cancelledBooking, 'customer_email'), false, 'cancelled booking receipts are not requeued');
  assert.equal(await requeue(pastBooking, 'customer_email'), false, 'past booking receipts are not requeued');
  await db.exec('reset role');
  await db.query("insert into public.studioflow_booking_receipts(booking_id,channel,details,status,last_error_code,last_attempt_at) values($1,'customer_email','{}'::jsonb,'review','transactional_email_failed',now()) on conflict do nothing", [demoBooking]);
  assert.equal(await requeue(demoBooking, 'customer_email'), false, 'demo bookings are not requeued');

  // The 23-hour receipt age limit still applies.
  await db.exec('reset role');
  await db.query("update public.studioflow_booking_receipts set status='review', attempts=1, last_error_code='transactional_email_failed', last_attempt_at=now(), created_at=now()-interval '24 hours' where booking_id=$1 and channel='customer_email'", [legacyBooking]);
  assert.equal(await requeue(legacyBooking, 'customer_email'), false, 'receipts older than 23 hours are left for manual handling');

  // Claim contract compatibility: a requeued row is picked up by the worker claim.
  await db.exec('reset role');
  await db.query("update public.studioflow_booking_receipts set status='accepted', provider_message_id='resend_fixture' where booking_id=$1 and channel='admin_email'", [legacyBooking]);
  await db.query("update public.studioflow_booking_receipts set status='review', attempts=2, created_at=now(), last_error_code='test_recipient_not_allowlisted', last_attempt_at=now() where booking_id=$1 and channel='customer_email'", [legacyBooking]);
  assert.equal(await requeue(legacyBooking, 'customer_email'), true);
  const claimed = (await db.query('select booking_id, channel, status, attempts from public.studioflow_claim_booking_receipts($1)', [legacyBooking])).rows;
  assert.deepEqual(claimed, [{ booking_id: legacyBooking, channel: 'customer_email', status: 'sending', attempts: 1 }],
    'a requeued receipt is claimable by the existing worker claim with a fresh attempt budget');

  // Service-role execution path: the grant is usable and the RLS-bypassing
  // worker role can requeue (production service_role carries BYPASSRLS).
  await db.exec('alter role service_role bypassrls');
  await db.exec('reset role');
  await db.query("update public.studioflow_booking_receipts set status='review', attempts=4, last_error_code='transactional_email_failed', last_attempt_at=now(), created_at=now() where booking_id=$1 and channel='admin_email'", [bookingId]);
  await db.exec('set role service_role');
  const serviceRequeue = (await db.query('select public.studioflow_requeue_booking_receipt($1,$2) ok', [bookingId, 'admin_email'])).rows[0].ok;
  await db.exec('reset role');
  assert.equal(serviceRequeue, true, 'service_role may execute the requeue RPC');
  assert.equal((await receipt(bookingId, 'admin_email')).status, 'pending');

  console.log('PASS: requeue resets only eligible unsent receipts, is service-role-only, idempotent and compatible with the worker claim.');
} finally {
  await db.close();
}
