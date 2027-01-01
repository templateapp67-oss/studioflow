// Offline proof that every backend migration applies cleanly, in dependency
// order, against a stubbed Supabase surface (auth/storage/net/pg_net).
// The harness itself lives in scripts/lib/offline-migrated-db.mjs and is
// shared with scripts/verify-bola-and-rls.mjs.
import {createOfflineMigratedDb} from './lib/offline-migrated-db.mjs';
import {PGlite} from '@electric-sql/pglite';
import {verifyPhase02BookingSlotPass} from './fixtures/booking-slot-pass-phase02.mjs';
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import { assertMigrationRollback } from './lib/verify-migration-rollback.mjs';
import './verify-retired-salon-publication.mjs';
import './verify-production-customer-identity-upgrade.mjs';
import './verify-revoked-session-guard.mjs';

const {db, applied, applyFile, clientRpc, src}=await createOfflineMigratedDb({includeSubscriptions: true});
await verifyPhase02BookingSlotPass(db);

// The compact backend replay omits unrelated legacy operational tables.
// Load the inbox portion of the canonical baseline before the actual upgrade.
const legacyBaseline=readFileSync('supabase/migrations/20260928010949_nexora_legacy_operational_baseline_20260928.sql','utf8');
const inboxBaseline=legacyBaseline.match(/create table if not exists public\.in_app_notifications \([\s\S]*?(?=-- ={10,}\n-- LOYALTY)/);
assert.ok(inboxBaseline,'the legacy baseline must contain the inbox schema and policies');
await db.exec(inboxBaseline[0]);
await db.exec(readFileSync('supabase/migrations/20261204150001_in_app_notifications_owner_access.sql','utf8'));
for(const file of [
  '20261214030000_studioflow_in_app_booking_notifications.sql',
  '20261214040000_studioflow_booking_in_app_events.sql',
  '20261214041000_studioflow_whatsapp_delivery_tracking.sql',
]) {
  const sql=readFileSync('supabase/migrations/'+file,'utf8');
  await db.exec(sql);
  await db.exec(sql);
}

const inboxOwner='e1000000-0000-4000-8000-000000000331';
const otherInboxUser='e1000000-0000-4000-8000-000000000332';
await db.query('insert into auth.users(id) values ($1),($2)',[inboxOwner,otherInboxUser]);
const {rows:[inboxNotice]}=await db.query(
  "insert into public.in_app_notifications(owner_id,type,title,message,booking_id) values ($1,'customer_booking_confirmed','Test','Test',gen_random_uuid()) returning id",
  [inboxOwner]);
await db.exec('set role authenticated');
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[otherInboxUser]);
assert.deepEqual((await db.query('select id from public.in_app_notifications')).rows,[]);
assert.deepEqual((await db.query(
  'update public.in_app_notifications set read_at=now() where id=$1 returning id',[inboxNotice.id])).rows,[]);
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[inboxOwner]);
assert.deepEqual((await db.query('select id from public.in_app_notifications')).rows,[inboxNotice]);
await assert.rejects(db.query("update public.in_app_notifications set title='changed'"),{code:'42501'});
assert.deepEqual((await db.query(
  'update public.in_app_notifications set read_at=now() where id=$1 returning id',[inboxNotice.id])).rows,[inboxNotice]);
await db.exec('reset role');
await db.query("select set_config('request.jwt.claim.sub','',false)");
const {rows:[inboxRealtime]}=await db.query(
  "select exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='in_app_notifications') as enabled");
assert.equal(inboxRealtime.enabled,true,'the migrated inbox is published to Realtime');
console.log('PASS: inbox migrations rerun, Realtime is enabled, and only the recipient can read and mark their notification read.');

// Exercise the exact subscription-email SQL release chain, including the PR
// migration. These migrations were previously source-checked but not executed
// by this PGlite suite.
// The canonical shared-table fixture must already match the live owner-contact
// columns; fail here rather than mutating a verifier-local schema that could hide drift.
const profileContactColumns = (await db.query(`
  select column_name, data_type
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'profiles'
     and column_name in ('id', 'user_id', 'email')
   order by column_name
`)).rows;
assert.deepEqual(profileContactColumns, [
  { column_name: "email", data_type: "text" },
  { column_name: "id", data_type: "uuid" },
  { column_name: "user_id", data_type: "uuid" },
], "offline owner contact lookup fixture mirrors the live public.profiles key/email columns");
const subscriptionEmailMigrationFile = "supabase/migrations/20261204152000_studioflow_subscription_payment_success_email.sql";
await db.exec(readFileSync(subscriptionEmailMigrationFile, "utf8"));
const paymentReceiptMigrationFile = "supabase/migrations/20261212183000_studioflow_subscription_payment_receipt_invoice_separation.sql";
const paymentReceiptMigrationSql = readFileSync(paymentReceiptMigrationFile, "utf8");
await db.exec(paymentReceiptMigrationSql);
await db.exec(paymentReceiptMigrationSql);

const receiptOwner = "e1000000-0000-4000-8000-000000000321";
const otherReceiptOwner = "e1000000-0000-4000-8000-000000000322";
const receiptTerm = "e2000000-0000-4000-8000-000000000321";
const receiptPayment = "pay_ReceiptOwner001";
const receiptOrder = "order_ReceiptOwner001";
const receiptEventTime = new Date().toISOString();
await db.query("insert into auth.users(id,email) values ($1,$2)", [receiptOwner, "receipt-owner@example.test"]);
await db.query("insert into public.studioflow_accounts(user_id) values ($1)", [receiptOwner]);
await db.query("insert into auth.users(id,email) values ($1,$2)", [otherReceiptOwner, "other-owner@example.test"]);
await db.query("insert into public.studioflow_accounts(user_id) values ($1)", [otherReceiptOwner]);
await db.query(
  "insert into studioflow_commercial.workspace_terms(id,owner_id,plan_version_id,policy_version_id,starts_at,ends_at,request_key) " +
  "values ($1,$2,'31dc07f7-0c33-4002-862d-38871f66fd7d','06af03e6-953e-4af3-9738-bcbbdf4c4a90',now()-interval '1 day',now()+interval '30 days',$3)",
  [receiptTerm, receiptOwner, "subscription:" + receiptOrder],
);
await db.query(
  "insert into studioflow_commercial.subscription_orders(owner_id,plan_version_id,policy_version_id,request_key,amount_paise,currency,provider,provider_order_id,provider_payment_id,status,billing_snapshot,workspace_term_id,verified_at) " +
  "values ($1,'31dc07f7-0c33-4002-862d-38871f66fd7d','06af03e6-953e-4af3-9738-bcbbdf4c4a90','e3000000-0000-4000-8000-000000000321',799000,'INR','razorpay',$2,$3,'captured','{}'::jsonb,$4,$5::timestamptz)",
  [receiptOwner, receiptOrder, receiptPayment, receiptTerm, receiptEventTime],
);
const { rows: [receiptEvent] } = await db.query(
  "insert into studioflow_commercial.subscription_payment_events(owner_id,workspace_term_id,provider,provider_reference,entry_kind,amount_paise,currency,verified_at) " +
  "values ($1,$2,'razorpay',$3,'capture',799000,'INR',$4::timestamptz) returning id",
  [receiptOwner, receiptTerm, receiptPayment, receiptEventTime],
);
const queuedReceiptJob = await db.query(
  "select payment_id,owner_id,order_id,status from public.studioflow_subscription_payment_success_email_jobs where payment_id=$1",
  [receiptPayment],
);
assert.deepEqual(queuedReceiptJob.rows[0], {
  payment_id: receiptPayment, owner_id: receiptOwner, order_id: receiptOrder, status: "pending",
}, "verified capture must enqueue one durable subscription receipt job");

const sandboxReceiptSql = readFileSync('supabase/migrations/20261218135540_studioflow_subscription_test_receipt_history.sql', 'utf8');
await db.exec(sandboxReceiptSql);
await db.exec(sandboxReceiptSql);
const sandboxPayment = 'pay_TestReceiptOwner01';
await db.query(`
  insert into studioflow_commercial.subscription_test_orders
    (owner_id, plan_version_id, policy_version_id, request_key, amount_paise,
     provider_order_id, provider_payment_id, status, billing_snapshot, verified_at)
  values
    ($1, '31dc07f7-0c33-4002-862d-38871f66fd7d', '06af03e6-953e-4af3-9738-bcbbdf4c4a90',
     gen_random_uuid(), 799000, 'order_TestReceiptOwner01', $2, 'captured', '{"private":"hidden"}', now()),
    ($1, '31dc07f7-0c33-4002-862d-38871f66fd7d', '06af03e6-953e-4af3-9738-bcbbdf4c4a90',
     gen_random_uuid(), 799000, 'order_TestReceiptOwner02', null, 'pending', '{}', null)
`, [receiptOwner, sandboxPayment]);
assert.equal((await db.query("select has_function_privilege('anon','public.studioflow_owner_subscription_test_receipts(text)','EXECUTE') as allowed")).rows[0].allowed, false);
const sandboxReceipts = async (paymentId = null) => (await db.query(
  'select public.studioflow_owner_subscription_test_receipts($1) as receipts', [paymentId],
)).rows[0].receipts;
await db.query("select set_config('request.jwt.claim.sub',$1,false)", [receiptOwner]);
await db.exec('set role authenticated');
const testReceipts = await sandboxReceipts();
assert.equal(testReceipts.length, 1, 'only captured test orders can produce a receipt');
assert.equal(testReceipts[0].payment_id, sandboxPayment);
assert.equal(testReceipts[0].amount_paise, 799000);
assert.equal(testReceipts[0].billing_snapshot, undefined);
assert.deepEqual(await sandboxReceipts(sandboxPayment), testReceipts);
assert.deepEqual(await sandboxReceipts(receiptPayment), [], 'a live receipt cannot appear in sandbox history');
await assert.rejects(() => sandboxReceipts('invalid'), /INVALID_PAYMENT_REFERENCE/);
await db.query("select set_config('request.jwt.claim.sub',$1,false)", [otherReceiptOwner]);
assert.deepEqual(await sandboxReceipts(sandboxPayment), [], 'other owners cannot recover a known test payment ID');
await db.query("select set_config('request.jwt.claim.sub','',false)");
await assert.rejects(() => sandboxReceipts(), /WORKSPACE_ACCESS_DENIED/);
await db.exec('reset role');
console.log('PASS: captured sandbox receipts are recoverable, owner-scoped and separate from live billing.');

const receiptPermissions = (await db.query(
  "select " +
  "has_function_privilege('authenticated','public.get_subscription_payment_receipt_context(text)','EXECUTE') as receipt_authenticated, " +
  "has_function_privilege('anon','public.get_subscription_payment_receipt_context(text)','EXECUTE') as receipt_anon, " +
  "has_function_privilege('service_role','public.studioflow_email_claim(text,text,text,jsonb,uuid,text)','EXECUTE') as claim_service, " +
  "has_function_privilege('authenticated','public.studioflow_email_claim(text,text,text,jsonb,uuid,text)','EXECUTE') as claim_authenticated, " +
  "has_function_privilege('anon','public.studioflow_email_claim(text,text,text,jsonb,uuid,text)','EXECUTE') as claim_anon",
)).rows[0];
assert.deepEqual(receiptPermissions, {
  receipt_authenticated: true, receipt_anon: false,
  claim_service: true, claim_authenticated: false, claim_anon: false,
}, "payment receipt lookup and email claim must retain least-privilege grants");

await db.query("select set_config('request.jwt.claim.sub',$1,false)", [receiptOwner]);
await db.exec("set role authenticated");
const noInvoiceContext = (await db.query(
  "select public.get_subscription_payment_receipt_context($1) as context", [receiptPayment],
)).rows[0].context;
assert.equal(noInvoiceContext.payment_id, receiptPayment);
assert.equal(noInvoiceContext.order_id, receiptOrder);
assert.equal(noInvoiceContext.tax_invoice.status, "not_issued",
  "a captured payment without a live invoice must still produce a payment receipt");
await assert.rejects(
  () => db.query("select public.get_subscription_payment_receipt_context('not_a_payment')"),
  /INVALID_PAYMENT_REFERENCE/,
  "malformed payment references must be rejected",
);
await db.exec("reset role");

const receiptPdfPath = "live/123e4567-e89b-12d3-a456-426614174000/NX-RECEIPT-TEST-0001.pdf";
await db.query(
  "insert into studioflow_commercial.subscription_invoices(" +
  "invoice_number,owner_id,workspace_term_id,payment_event_id,invoice_type,environment," +
  "issuer_snapshot,recipient_snapshot,service_snapshot,place_of_supply_state_code,supply_kind," +
  "tax_rate_bps,taxable_paise,cgst_paise,sgst_paise,igst_paise,gross_paise,pdf_storage_path,pdf_sha256" +
  ") values ('NX-RECEIPT-TEST-0001',$1,$2,$3,'b2c','live','{}'::jsonb,'{}'::jsonb,'{}'::jsonb," +
  "'08','intra_state',0,799000,0,0,0,799000,$4,repeat('a',64))",
  [receiptOwner, receiptTerm, receiptEvent.id, receiptPdfPath],
);
await db.query("select set_config('request.jwt.claim.sub',$1,false)", [receiptOwner]);
await db.exec("set role authenticated");
const issuedInvoiceContext = (await db.query(
  "select public.get_subscription_payment_receipt_context($1) as context", [receiptPayment],
)).rows[0].context;
assert.equal(issuedInvoiceContext.tax_invoice.status, "issued");
assert.equal(issuedInvoiceContext.tax_invoice.invoice_number, "NX-RECEIPT-TEST-0001");
assert.equal(issuedInvoiceContext.tax_invoice.pdf_available, true);
await db.query("select set_config('request.jwt.claim.sub',$1,false)", [otherReceiptOwner]);
await assert.rejects(
  () => db.query("select public.get_subscription_payment_receipt_context($1)", [receiptPayment]),
  /PAYMENT_RECEIPT_NOT_FOUND/,
  "a different workspace owner must not read another owner's payment receipt",
);
await db.query("select set_config('request.jwt.claim.sub','',false)");
await assert.rejects(
  () => db.query("select public.get_subscription_payment_receipt_context($1)", [receiptPayment]),
  /WORKSPACE_ACCESS_DENIED/,
  "signed-out callers must not read payment receipts",
);
await db.exec("reset role");
await db.query("select set_config('request.jwt.claim.sub','',false)");
console.log("PASS: receipt migration executes twice; capture queue, owner scope, issued/not-issued invoice states and RPC grants are verified.");

const receiptEmailKey = "subscription-payment-success/" + receiptPayment;
const receiptEmailPayload = {
  subject: "NEXORA subscription payment receipt",
  html: "<p>Payment receipt</p>",
  text: "Payment receipt",
};
await db.exec("set role service_role");
const paymentOnlyClaim = (await db.query(
  "select public.studioflow_email_claim($1,'subscription_payment_success',$2,$3::jsonb,null,$4) as claim",
  [receiptEmailKey, "receipt-owner@example.test", JSON.stringify(receiptEmailPayload), receiptPayment],
)).rows[0].claim;
assert.equal(paymentOnlyClaim.claimed, true,
  "payment receipt must be claimable without a tax invoice PDF");
const duplicatePaymentOnlyClaim = (await db.query(
  "select public.studioflow_email_claim($1,'subscription_payment_success',$2,$3::jsonb,null,$4) as claim",
  [receiptEmailKey, "receipt-owner@example.test", JSON.stringify(receiptEmailPayload), receiptPayment],
)).rows[0].claim;
assert.equal(duplicatePaymentOnlyClaim.duplicate, true,
  "payment-id keyed receipt claims must be idempotent");

const validInvoiceAttachmentPayload = {
  ...receiptEmailPayload,
  attachments: [{
    bucket: "subscription-invoices", path: receiptPdfPath,
    filename: "NX-RECEIPT-TEST-0001.pdf", contentType: "application/pdf",
  }],
};
const optionalInvoiceClaim = (await db.query(
  "select public.studioflow_email_claim($1,'subscription_payment_success',$2,$3::jsonb,null,$4) as claim",
  [receiptEmailKey, "receipt-owner@example.test", JSON.stringify(validInvoiceAttachmentPayload), receiptPayment],
)).rows[0].claim;
assert.equal(optionalInvoiceClaim.duplicate, true,
  "one correctly scoped private invoice PDF remains an optional accepted attachment");

const invalidAttachmentPayloads = [
  { ...receiptEmailPayload, attachments: [{ bucket: "public", path: receiptPdfPath, filename: "invoice.pdf", contentType: "application/pdf" }] },
  { ...receiptEmailPayload, attachments: validInvoiceAttachmentPayload.attachments.concat(validInvoiceAttachmentPayload.attachments) },
];
for (const payload of invalidAttachmentPayloads) {
  await assert.rejects(
    () => db.query(
      "select public.studioflow_email_claim($1,'subscription_payment_success',$2,$3::jsonb,null,$4)",
      [receiptEmailKey, "receipt-owner@example.test", JSON.stringify(payload), receiptPayment],
    ),
    /Subscription receipt (allows at most one private tax invoice PDF|attachment must be a scoped private tax invoice PDF)/,
    "unsafe or multiple invoice attachments must be rejected",
  );
}
// The service_role is intentionally allowed to claim through the
// SECURITY DEFINER function, not to read the outbox table directly. Inspect
// the persisted row after resetting to the disposable database owner role.
await db.exec("reset role");
const outboxState = (await db.query(
  "select status,attempts,payment_id from public.studioflow_transactional_email_outbox where event_key=$1",
  [receiptEmailKey],
)).rows[0];
assert.deepEqual(outboxState, { status: "sending", attempts: 1, payment_id: receiptPayment });
console.log("PASS: payment-only receipt claiming, idempotency, optional private PDF acceptance, unsafe attachment rejection and outbox state.");
// Regression coverage for the production apply failure in 20261210120300.
// Use a fresh disposable database so no unrelated fixture function signatures
// can influence the actual production migration's CREATE OR REPLACE semantics.
const socialDb=new PGlite();
try {
  await socialDb.exec(`
    create table public.studioflow_websites (
      owner_id uuid primary key,
      slug text not null unique,
      published_at timestamptz
    );
    create table public.salon_social_videos (
      id uuid primary key,
      salon_id uuid not null,
      platform text not null,
      url text not null,
      title text not null default '',
      sort_order integer not null default 0,
      is_active boolean not null default true,
      created_at timestamptz not null default now()
    );
  `);
  const socialPublicationMigrationFile='supabase/migrations/20261210120300_harden_public_social_video_publication.sql';
  const socialPublicationMigrationSql=readFileSync(socialPublicationMigrationFile,'utf8');
  await socialDb.exec(socialPublicationMigrationSql);
  await socialDb.exec(socialPublicationMigrationSql);
  await socialDb.exec(`
    insert into public.studioflow_websites(owner_id,slug,published_at) values
      ('e1000000-0000-4000-8000-000000000001','nexora-social-published',now()-interval '1 hour'),
      ('e1000000-0000-4000-8000-000000000002','nexora-social-unpublished',null),
      ('e1000000-0000-4000-8000-000000000003','nexora-social-future',now()+interval '1 day');
    insert into public.salon_social_videos(id,salon_id,platform,url,title,sort_order,is_active) values
      ('e2000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000001','youtube','https://youtube.com/watch?v=published','published',1,true),
      ('e2000000-0000-4000-8000-000000000002','e1000000-0000-4000-8000-000000000001','youtube','https://youtube.com/watch?v=inactive','inactive',2,false),
      ('e2000000-0000-4000-8000-000000000003','e1000000-0000-4000-8000-000000000002','youtube','https://youtube.com/watch?v=unpublished','unpublished',1,true),
      ('e2000000-0000-4000-8000-000000000004','e1000000-0000-4000-8000-000000000003','youtube','https://youtube.com/watch?v=future','future',1,true);
  `);
  const {rows:[socialPublicationVisibility]}=await socialDb.query(`
    select
      (select count(*)::int from public.get_salon_social_videos('nexora-social-published')) as published,
      (select count(*)::int from public.get_salon_social_videos('nexora-social-unpublished')) as unpublished,
      (select count(*)::int from public.get_salon_social_videos('nexora-social-future')) as future
  `);
  assert.deepEqual(socialPublicationVisibility,{published:1,unpublished:0,future:0},
    'social video RPC exposes active videos only for currently published salon websites');
  console.log('PASS: social-video publication migration executes twice and hides videos for unpublished/future storefronts.');
} finally {
  await socialDb.close();
}
console.log(`PASS: all ${applied.length} backend migrations apply in dependency order.`);
// Include the plan release in the browser RPC and schema audit.
for (const name of [
  '20261203093300_subscription_staff_quota_enforcement.sql',
  '20261203111354_studioflow_free_forever_plan_fallback.sql',
  '20261203120000_phase03_standard_only_trial.sql',
  '20261204120000_marketplace_partner_applications.sql',
  '20261204121000_nexora_plan_access.sql',
  '20261204122000_nexora_action_guards.sql',
  '20261204123000_marketplace_booking_accounting.sql',
  '20261204124000_nexora_promotion_action_access.sql',
  '20261204125000_nexora_marketplace_checkout_origin.sql',
  '20261204125100_nexora_payroll_action_access.sql',
  '20261204140000_nexora_public_commercial_catalog.sql',
  '20261208180000_marketplace_route_preparation.sql',
]) await db.exec(readFileSync(`supabase/migrations/${name}`, 'utf8'));

// Exercise the owner expense feature migration in the disposable database only.
// It must be repeatable, owner-scoped, and backed by the approved plan gate.
const expenseMigrationSql = readFileSync('supabase/migrations/20261218135538_studioflow_owner_expense_records.sql', 'utf8');
await assertMigrationRollback(db, expenseMigrationSql, '20261218135538_studioflow_owner_expense_records.sql');
await db.exec(expenseMigrationSql);
await db.exec(expenseMigrationSql);
const expenseSecurity = (await db.query(`
  select c.relrowsecurity as rls_enabled,
         has_table_privilege('anon','public.studioflow_owner_expenses','select') as anon_select,
         has_table_privilege('authenticated','public.studioflow_owner_expenses','select') as auth_select,
         has_function_privilege('anon','public.studioflow_owner_has_expense_access()','execute') as anon_access_rpc,
         has_function_privilege('authenticated','public.studioflow_owner_has_expense_access()','execute') as auth_access_rpc
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relname='studioflow_owner_expenses'
`)).rows[0];
assert.deepEqual(expenseSecurity, {
  rls_enabled: true, anon_select: false, auth_select: true,
  anon_access_rpc: false, auth_access_rpc: true,
}, 'expense records and the plan access RPC must be owner-authenticated only');
const expenseOwner = 'e1000000-0000-4000-8000-000000000391';
const otherExpenseOwner = 'e1000000-0000-4000-8000-000000000392';
await db.query('insert into auth.users(id) values ($1),($2)', [expenseOwner, otherExpenseOwner]);
await db.query('insert into public.studioflow_accounts(user_id) values ($1),($2)', [expenseOwner, otherExpenseOwner]);
await db.query(`
  insert into studioflow_commercial.workspace_terms(owner_id,plan_version_id,policy_version_id,starts_at,request_key)
  select $1,p.id,q.id,now(),'expense-test-grow'
  from studioflow_commercial.plan_versions p cross join studioflow_commercial.policy_versions q
  where p.plan_key='grow' and p.billing_period='annual' and q.policy_key='nexora_subscription'
  order by q.version desc limit 1
`, [expenseOwner]);
await db.query("select set_config('request.jwt.claim.sub',$1,false)", [expenseOwner]);
const { rows: [seededExpense] } = await db.query(`
  insert into public.studioflow_owner_expenses(owner_id,expense_date,category,amount_paise)
  values ($1,'2026-12-14','Other',2500) returning id, owner_id
`, [expenseOwner]);
await db.exec('set role authenticated');
await db.query("select set_config('request.jwt.claim.sub',$1,false)", [otherExpenseOwner]);
assert.deepEqual((await db.query('select id from public.studioflow_owner_expenses')).rows, [],
  'a second owner cannot read the first owner\'s expenses');
assert.deepEqual((await db.query('update public.studioflow_owner_expenses set amount_paise=1 where id=$1 returning id', [seededExpense.id])).rows, [],
  'a second owner cannot update another owner\'s expense');
assert.equal((await db.query('select public.studioflow_owner_has_expense_access() as allowed')).rows[0].allowed, false,
  'the Free fallback preserves read access but has no expense-entry entitlement');
await assert.rejects(db.query(`
  insert into public.studioflow_owner_expenses(owner_id,expense_date,category,amount_paise)
  values ($1,'2026-12-14','Other',100)
`, [otherExpenseOwner]), /PLAN_FEATURE_UNAVAILABLE.*expenses/);
await db.query("select set_config('request.jwt.claim.sub',$1,false)", [expenseOwner]);
assert.deepEqual((await db.query('select id,owner_id from public.studioflow_owner_expenses')).rows, [seededExpense]);
assert.equal((await db.query('select public.studioflow_owner_has_expense_access() as allowed')).rows[0].allowed, true,
  'a Grow owner receives the approved expense write entitlement');
await db.exec('reset role');
await db.query("select set_config('request.jwt.claim.sub','',false)");
const expenseEntitlements = (await db.query(`
  select studioflow_commercial.plan_access('lite')->'features'->>'expenses' as lite,
         studioflow_commercial.plan_access('grow')->'features'->>'expenses' as grow,
         studioflow_commercial.plan_access('standard')->'features'->>'expenses' as standard,
         studioflow_commercial.plan_access('premium')->'features'->>'expenses' as premium
`)).rows[0];
assert.deepEqual(expenseEntitlements, { lite: null, grow: 'included', standard: 'included', premium: 'included' },
  'server-side expense access must match the approved Lite-excluded / Grow-and-higher entitlement');
console.log('PASS: expense migration reruns, RLS/grants fail closed, and Grow+ entitlement is enforced in the server plan matrix.');

const attendanceMigrationFile='supabase/migrations/20261210120400_staff_attendance.sql';
const attendanceMigrationSql=readFileSync(attendanceMigrationFile,'utf8');
// This feature migration is newer than the currently recorded production head.
// It is replayed only in disposable PGlite CI, twice, to prove idempotency.
await db.exec(attendanceMigrationSql);
await db.exec(attendanceMigrationSql);
const attendanceTableNames=[
  'salon_staff_attendance_settings','salon_staff_attendance_profiles',
  'salon_staff_attendance_shifts','salon_staff_attendance_records',
  'salon_staff_attendance_events','salon_staff_leave_requests',
];
const {rows:attendanceTableState}=await db.query(
  `select c.relname,c.relrowsecurity from pg_class c
   join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relname=any($1::text[]) order by c.relname`,
  [attendanceTableNames]
);
assert.deepEqual(attendanceTableState.map(row=>row.relname),[...attendanceTableNames].sort(),
  'all staff attendance and leave tables are created');
assert.ok(attendanceTableState.every(row=>row.relrowsecurity===true),
  'every attendance table has RLS enabled');
const {rows:[attendanceAcl]}=await db.query(`
  select
    has_function_privilege('anon','public.salon_staff_attendance_sync_roster(jsonb)','EXECUTE') as anon_roster,
    has_function_privilege('authenticated','public.salon_staff_attendance_sync_roster(jsonb)','EXECUTE') as auth_roster,
    has_function_privilege('anon','public.salon_staff_attendance_service_punch(uuid,text,text,text,text,numeric,numeric,numeric,timestamptz)','EXECUTE') as anon_punch,
    has_function_privilege('authenticated','public.salon_staff_attendance_service_punch(uuid,text,text,text,text,numeric,numeric,numeric,timestamptz)','EXECUTE') as auth_punch,
    has_function_privilege('service_role','public.salon_staff_attendance_service_punch(uuid,text,text,text,text,numeric,numeric,numeric,timestamptz)','EXECUTE') as service_punch,
    has_function_privilege('authenticated','public.salon_staff_attendance_service_resolve_open_shift(uuid,text,date,timestamptz,text)','EXECUTE') as auth_historical_checkout,
    has_function_privilege('service_role','public.salon_staff_attendance_service_resolve_open_shift(uuid,text,date,timestamptz,text)','EXECUTE') as service_historical_checkout
`);
assert.deepEqual(attendanceAcl,{
  anon_roster:false,auth_roster:true,anon_punch:false,auth_punch:false,service_punch:true,
  auth_historical_checkout:false,service_historical_checkout:true,
},'attendance owner/client and privileged manual attendance RPC grants remain least-privilege');
console.log('PASS: attendance migration is repeatable; all 6 tables retain RLS and privileged manual writes remain service-role-only.');

// Replay the separate, consent-gated review RPC in the disposable public catalog.
await db.exec(readFileSync('supabase/migrations/20261219193000_marketplace_partner_review_consent.sql', 'utf8'));

// Verify both unauthorized and legitimate owner enrollment calls are closed.
await db.exec('set role authenticated');
await assert.rejects(db.query('select public.studioflow_request_marketplace_partner()'), /WORKSPACE_ACCESS_DENIED/);
await db.exec('reset role');
const routeOwner='e08a0000-0000-4000-8000-000000000001';
await db.query('insert into auth.users(id) values ($1)', [routeOwner]);
await db.query('insert into public.studioflow_accounts(user_id) values ($1) on conflict do nothing', [routeOwner]);
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[routeOwner]);
await db.exec('set role authenticated');
await assert.rejects(db.query('select public.studioflow_request_marketplace_partner()'), /MARKETPLACE_PARTNER_COMING_SOON/);
await assert.rejects(db.query(
  'select public.studioflow_request_marketplace_partner_review($1, $2)', ['marketplace-partner-v1', false],
), /MARKETPLACE_PARTNER_AGREEMENT_REQUIRED/);
const partnerReview = (await db.query(
  'select public.studioflow_request_marketplace_partner_review($1, $2) as review', ['marketplace-partner-v1', true],
)).rows[0].review;
assert.equal(partnerReview.status, 'pending_review');
assert.ok(partnerReview.reference);

assert.deepEqual((await db.query('select public.studioflow_owner_route_history() as history')).rows[0].history,[]);
await assert.rejects(db.query('select public.studioflow_prepare_route_simulation(10)'), {code:'42501'});
await db.exec('reset role');
await db.query("select set_config('request.jwt.claim.sub','',false)");
console.log('PASS: Route enrollment closed for actual owner; owner history scoped; worker denied to browser role.');
// The current owner notification-preference UI references this table. Replay
// the actual additive migration in the disposable catalog before checking that
// browser-facing tables exist and enforce RLS.
const notificationPreferencesMigration = readFileSync(
  'supabase/migrations/20261204150100_notification_preferences_table.sql',
  'utf8',
);
await db.exec(notificationPreferencesMigration);
await db.exec(notificationPreferencesMigration);

// Replay the new private issuer profile and GSTIN-only customer projection in
// the same disposable database before verifying the browser RPC inventory.
for (const file of [
  '20261218135531_customer_receipt_billing_profile.sql',
  '20261218135532_customer_receipt_gstin_projection.sql',
]) {
  const sql=readFileSync('supabase/migrations/'+file,'utf8');
  await db.exec(sql);
  await db.exec(sql);
}
const gstinRpcName='studioflow_customer_catalog_gstins';
const gstinRpcSecurity=(await db.query(`
  select
    has_function_privilege('anon','public.studioflow_customer_catalog_gstins(text[])','EXECUTE') as anon_execute,
    has_function_privilege('authenticated','public.studioflow_customer_catalog_gstins(text[])','EXECUTE') as auth_execute,
    has_function_privilege('service_role','public.studioflow_customer_catalog_gstins(text[])','EXECUTE') as service_execute,
    public.studioflow_customer_catalog_gstins(array[]::text[]) as empty_projection
`)).rows[0];
assert.deepEqual(gstinRpcSecurity,{
  anon_execute:true,
  auth_execute:true,
  service_execute:true,
  empty_projection:{},
},'the public GSTIN projection exposes only an empty JSON object for an empty catalogue request');
console.log('PASS: customer receipt billing profile migration reruns; GSTIN projection is public-read-only and returns no private billing fields.');

// The compact Supabase Auth stub has no creation timestamp/phone identity
// columns or provider identities; mirror the real Auth catalog for the inert
// registration migration replay. Enabled transaction and cross-user tests
// run independently in verify-openwa-registration-activation.mjs.
await db.exec(`alter table auth.users add column if not exists created_at timestamptz default now(),
  add column if not exists phone text, add column if not exists email_confirmed_at timestamptz;
  create table if not exists auth.identities(user_id uuid,provider text);`);
for (const file of ['20261230154800_nexora_registration_challenge_store.sql','20261230163855_nexora_registration_atomic_activation.sql','20261231062100_nexora_registration_google_preverified.sql','20261231062454_nexora_registration_google_phone.sql']) {
  const sql=readFileSync('supabase/migrations/'+file,'utf8');
  await db.exec(sql);
  await db.exec(sql);
}
const registrationPrivileges=(await db.query(`
  select public.nexora_registration_required() as enabled,
    public.nexora_registration_pending() as pending,
    has_function_privilege('anon','public.nexora_registration_pending()','execute') as anon_pending,
    has_function_privilege('authenticated','public.nexora_registration_pending()','execute') as authenticated_pending,
    has_function_privilege('authenticated','public.nexora_registration_complete_account(uuid,text,text,uuid,text,text,date)','execute') as browser_complete,
    has_function_privilege('service_role','public.nexora_registration_complete_account(uuid,text,text,uuid,text,text,date)','execute') as worker_complete,
    has_function_privilege('authenticated','public.nexora_registration_complete_google_preverified(uuid,text,uuid,text,text,date)','execute') as browser_google,
    has_function_privilege('service_role','public.nexora_registration_complete_google_preverified(uuid,text,uuid,text,text,date)','execute') as worker_google,
    has_function_privilege('authenticated','public.nexora_registration_complete_google_phone(uuid,text,uuid,text,text,date)','execute') as browser_google_phone,
    has_function_privilege('service_role','public.nexora_registration_complete_google_phone(uuid,text,uuid,text,text,date)','execute') as worker_google_phone
`)).rows[0];
assert.deepEqual(registrationPrivileges,{enabled:false,pending:false,anon_pending:false,authenticated_pending:true,browser_complete:false,worker_complete:true,browser_google:false,worker_google:true,browser_google_phone:false,worker_google_phone:true});
console.log('PASS: registration migrations replay twice, remain disabled, and expose only their intended RPC privileges.');

const rpcs=clientRpc(src);
const froms=[...src.matchAll(/\.from\(\s*['"`]([A-Za-z0-9_-]+)['"`]/g)].map(m=>m[1]);
// The hub uses a fixed table map for its read queries. Include every table in the RLS audit.
await db.exec(readFileSync('supabase/migrations/20261221130000_salon_wa_hub.sql','utf8'));
const hubTables=['wa_settings','wa_agents','wa_contacts','wa_templates','wa_jobs','wa_campaigns','wa_threads','wa_messages','wa_payments','wa_orders','wa_ads'];
const tables=[...froms.filter(n=>!n.includes('-')), ...hubTables];
const hubPrivileges=(await db.query(`
 select has_function_privilege('authenticated','public.wa_claim()','execute') as browser,
 has_function_privilege('anon','public.wa_claim()','execute') as guest,
 has_function_privilege('service_role','public.wa_claim()','execute') as worker,
 has_table_privilege('authenticated','public.wa_payments','update') as forge_payment,
 has_table_privilege('authenticated','public.wa_templates','update') as approve_template
`)).rows[0];
assert.deepEqual(hubPrivileges,{browser:false,guest:false,worker:true,forge_payment:false,approve_template:false});
for (const table of hubTables) {
 const rights=await db.query("select has_table_privilege('anon',$1,'select') as guest",[table]);
 assert.equal(rights.rows[0].guest,false,table+' blocks guests');
}
const bucketsUsed=[...new Set(froms.filter(n=>n.includes('-')))];
const missingRpc=[];
const independentlyVerifiedCustomerProfileRpcs=new Set([
  // These two newer profile RPCs are replayed and privilege-tested by
  // scripts/verify-customer-contact-recovery-db.mjs. The compact generic
  // migration fixture intentionally does not replay the customer identity chain.
  'studioflow_customer_update_non_contact_details',
  'studioflow_customer_update_contact_details',
]);
for(const r of rpcs){
  if(independentlyVerifiedCustomerProfileRpcs.has(r)) continue;
  const hit=await db.query(`select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1`,[r]);
  if(!hit.rows.length)missingRpc.push(r);
}
assert.deepEqual(missingRpc,[],'Client RPCs missing from live catalog');

// Branch assignment read models are deliberately authenticated-only. They
// expose owner/staff-scoped options; anonymous browser clients must not execute.
for (const name of ['studioflow_owner_crm_branch_options','studioflow_owner_service_branch_map']) {
  assert.ok(rpcs.includes(name),'browser source must call '+name);
  const privileges=await db.query(
    `select has_function_privilege('anon','public.${name}()','EXECUTE') as anon_execute,
            has_function_privilege('authenticated','public.${name}()','EXECUTE') as authenticated_execute`);
  assert.deepEqual(privileges.rows[0],{anon_execute:false,authenticated_execute:true},
    name+' must be callable only by authenticated clients');
}
const receiptRpcSecurity=(await db.query(`
  select
    has_function_privilege('authenticated','public.studioflow_save_booking_receipt_preferences(uuid,text,boolean)','execute') as customer_execute,
    has_function_privilege('anon','public.studioflow_save_booking_receipt_preferences(uuid,text,boolean)','execute') as anon_execute,
    has_function_privilege('service_role','public.studioflow_claim_booking_receipts(uuid)','execute') as worker_execute,
    has_function_privilege('anon','public.studioflow_claim_booking_receipts(uuid)','execute') as anon_worker_execute,
    exists(select 1 from pg_trigger where tgrelid='public.studioflow_bookings'::regclass
      and tgname='studioflow_enqueue_non_web_booking_receipts' and not tgisinternal) as confirmation_trigger
`)).rows[0];
assert.deepEqual(receiptRpcSecurity,{
  customer_execute:true,
  anon_execute:false,
  worker_execute:true,
  anon_worker_execute:false,
  confirmation_trigger:true,
},'booking receipt preference and worker RPCs must remain scoped to the right roles');
// Every client-referenced relation must exist and be closed by default.
// A VIEW cannot carry RLS at all, so for views the equivalent guarantee is
// asserted instead: it is a view, it is explicitly granted to the intended
// role(s), and it is not a `select *` passthrough of a table that holds
// private columns. Anything that is not a table or a view fails outright.
const missingTables=[];
const clientViews=[];
for(const t of new Set(tables)){
  const hit=await db.query(`select c.relrowsecurity, c.relkind from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=$1`,[t]);
  if(!hit.rows.length){missingTables.push(t+' (absent)');continue;}
  const {relrowsecurity,relkind}=hit.rows[0];
  if(relkind==='v'){clientViews.push(t);continue;}
  if(!relrowsecurity)missingTables.push(t+' (RLS off)');
}
assert.deepEqual(missingTables,[],'Client tables missing or without RLS');
for(const v of clientViews){
  const {rows:[view]}=await db.query(
    `select has_table_privilege('anon',$1,'SELECT') as anon_read,
            has_table_privilege('authenticated',$1,'SELECT') as auth_read,
            (select count(*)::int from information_schema.columns
               where table_schema='public' and table_name=$1 and column_name in ('owner_id','organization_id')) as private_columns
     from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where n.nspname='public' and c.relname=$1`,[v]);
  assert.ok(view,'client-referenced view exists: '+v);
  assert.ok(view.anon_read||view.auth_read,'client view is granted to a browser role: '+v);
  assert.equal(view.private_columns,0,'client view projects no owner-identifying columns: '+v);
}
assert.deepEqual(clientViews,['public_salon_websites'],
  'the only RLS-exempt client relation is the audited storefront projection view');
const buckets=await db.query(`select id from storage.buckets where id in ('studioflow-media','nexora-customer-private','ink-logos','ink-gallery','ink-artists','ink-references','ink-blog','nexora-public-assets')`);
assert.equal(buckets.rows.length,8,'StudioFlow, Template 12 and the NEXORA landing asset bucket exist');
for(const b of bucketsUsed){assert.ok(['studioflow-media','nexora-customer-private','ink-logos','ink-gallery','ink-artists','ink-references','ink-blog','nexora-public-assets'].includes(b),'Unknown bucket reference: '+b);}
const pub=await db.query(`select count(*)::int c from pg_publication_tables where pubname='supabase_realtime' and tablename in ('studioflow_websites','studioflow_templates','studioflow_bookings','studioflow_accounts','studioflow_demo_bookings','studioflow_customer_reward_claims')`);
assert.equal(pub.rows[0].c,6,'Realtime publication complete');
console.log(`PASS: offline migrated catalog serves all ${rpcs.length} client RPCs, ${new Set(tables).size} RLS tables, 8 buckets, 6 baseline realtime tables.`);

// Exercise the targeted, repeatable live catalog repair against a deliberately
// stale Template 04 row. The service catalogue and every other template must
// remain byte-for-byte equivalent at the JSON value level.
const {rows: [beforeRepair]} = await db.query(`select id,title,config,active from public.studioflow_templates where id='beauty_parlour'`);
assert.ok(beforeRepair, 'Beauty parlour template seed row exists');
const serviceCatalogue = beforeRepair.config.services;
const otherTemplateRows = await db.query(`select id,title,config,active from public.studioflow_templates where id<>'beauty_parlour' order by id`);
await db.exec(`update public.studioflow_templates
  set title='Roop Mahal Beauty Parlour & Makeover Space', config=config || jsonb_build_object(
    'paletteLabel','Rose Gold & Ivory Theme',
    'coverImageUrl','https://images.unsplash.com/photo-1516975080664-ed2fc6a32937?auto=format&fit=crop&w=1200&q=80',
    'ownerPhotoUrl','https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?auto=format&fit=crop&w=500&q=80',
    'themeStyle','{"heroBackground":"bg-[#fffaf6]"}'::jsonb,
    'stylists','[{"id":"bp-st-1","avatarUrl":"https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e"}]'::jsonb
  ) where id='beauty_parlour'`);
await applyFile('roop-mahal-template-sync.sql');
const {rows: [repaired]} = await db.query(`select id,title,config,active from public.studioflow_templates where id='beauty_parlour'`);
assert.equal(repaired.title,'Roop Mahal Beauty Parlour & Makeover Space');
assert.equal(repaired.config.paletteLabel,'Warm Cream, Soft Rose, Deep Maroon & Champagne Gold');
assert.equal(repaired.config.coverImageUrl,'/templates/roop-mahal/hero-bridal.webp');
assert.equal(repaired.config.ownerPhotoUrl,'/templates/roop-mahal/staff-sunita.jpg');
assert.equal(repaired.config.themeStyle.heroBackground,'bg-[#FFF8F1]');
assert.equal(repaired.config.themeStyle.badgeBg,'bg-[#D9A6A1]/25');
assert.equal(repaired.config.themeStyle.accentBg,'bg-[#6D2638]');
assert.equal(repaired.config.themeStyle.cardBorder,'border-[#C5A16B]/40');
assert.equal(repaired.config.themeStyle.heroTextColor,'text-[#352622]');
assert.deepEqual(repaired.config.services,serviceCatalogue,'Catalog sync must preserve every existing service record');
assert.deepEqual(repaired.config.stylists.map(s=>s.avatarUrl),[
  '/templates/roop-mahal/staff-sunita.jpg',
  '/templates/roop-mahal/staff-meenakshi.jpg',
  '/templates/roop-mahal/staff-pooja.jpg',
]);
assert.deepEqual(await db.query(`select id,title,config,active from public.studioflow_templates where id<>'beauty_parlour' order by id`),otherTemplateRows,'Catalog sync may not modify other templates');
const stableConfig=JSON.stringify(repaired.config);
await applyFile('roop-mahal-template-sync.sql');
const {rows: [repairedAgain]} = await db.query(`select config from public.studioflow_templates where id='beauty_parlour'`);
assert.equal(JSON.stringify(repairedAgain.config),stableConfig,'Template 04 catalog sync must be idempotent');
console.log('PASS: Template 04 SQL sync repairs legacy stock/catalog design only; services and Templates 01–03 & 05–14 remain unchanged.');
const {verifyBookingBundles}=await import('./fixtures/booking-bundles.mjs');
await verifyBookingBundles(db);
const {verifyAdminTenantIsolation}=await import('./fixtures/admin-tenant-isolation.mjs');
await verifyAdminTenantIsolation(db);
// Referral + reschedule RPC contract: exact signature, pinned search_path and
// role-scoped EXECUTE (never PUBLIC). Names asked for in review (`apply_referral`,
// `reschedule_booking`) do not exist in this schema — the fixtures file records
// which functions actually implement those flows.
const {verifyRpcContract}=await import('./fixtures/rpc-contract.mjs');
await verifyRpcContract(db);
await db.close();
// Verify all forward dependency repairs together after the existing catalog suite.
await import('./verify-production-dependency-chain.mjs');
