import assert from 'node:assert/strict';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';
import { readFileSync } from 'node:fs';
import { assertMigrationRollback } from './lib/verify-migration-rollback.mjs';

const { db } = await createOfflineMigratedDb({ includeSubscriptions: true });
const fixtureRequestKey = (suffix) => ['607225d2', '7ef1', '43b4', 'b243', `4f375f5ed65${suffix}`].join('-');
const migrations = [
  'supabase/migrations/20261204151000_studioflow_subscription_success_email.sql',
  'supabase/migrations/20261204152000_studioflow_subscription_payment_success_email.sql',
  'supabase/migrations/20261211103000_subscription_event_idempotency.sql',
  'supabase/migrations/20261211110000_razorpay_subscription_event_processing.sql',
  'supabase/migrations/20261211120000_razorpay_subscription_customer_consent.sql',
  'supabase/migrations/20261218131718_subscription_order_status_lookup.sql',
  'supabase/migrations/20261218131721_subscription_activation_contract.sql',
  'supabase/migrations/20261218131722_subscription_invoice_context_snapshot.sql',
];
try {
  for (const file of migrations) {
    const sql = readFileSync(file, 'utf8');
    if (file.endsWith('20261218131722_subscription_invoice_context_snapshot.sql')) {
      await assertMigrationRollback(db, sql, '20261218131722_subscription_invoice_context_snapshot.sql');
    }
    await db.exec(sql);
  }
  const invoiceContextMigration = readFileSync(migrations.at(-1), 'utf8');
  await db.exec(invoiceContextMigration);
  const { rows: [privileges] } = await db.query(`
    select has_function_privilege('service_role', 'public.get_subscription_invoice_generation_context(text)', 'EXECUTE') as service,
           has_function_privilege('authenticated', 'public.get_subscription_invoice_generation_context(text)', 'EXECUTE') as authenticated,
           has_function_privilege('anon', 'public.get_subscription_invoice_generation_context(text)', 'EXECUTE') as anonymous,
           has_function_privilege('service_role', 'public.get_subscription_billing_profile_for_checkout(uuid)', 'EXECUTE') as checkout_profile_service,
           has_function_privilege('authenticated', 'public.get_subscription_billing_profile_for_checkout(uuid)', 'EXECUTE') as checkout_profile_authenticated,
           has_function_privilege('anon', 'public.get_subscription_billing_profile_for_checkout(uuid)', 'EXECUTE') as checkout_profile_anonymous
  `);
  assert.deepEqual(privileges, {
    service: true, authenticated: false, anonymous: false,
    checkout_profile_service: true, checkout_profile_authenticated: false,
    checkout_profile_anonymous: false,
  });

  const owner = '407225d2-7ef1-43b4-b243-4f375f5ed651';
  await db.query('insert into auth.users(id) values ($1)', [owner]);
  await db.query('insert into public.studioflow_accounts(user_id) values ($1)', [owner]);
  await db.query(`insert into studioflow_commercial.billing_profiles
    (owner_id,legal_name,gstin,billing_address,state_code,postal_code)
    values ($1,'Salon Invoice Snapshot','08AAAAA0000A1Z5','Original billing address, Jaipur','08','302001')`, [owner]);
  const { rows: [checkoutProfile] } = await db.query(
    'select public.get_subscription_billing_profile_for_checkout($1) as result', [owner],
  );
  assert.equal(checkoutProfile.result.legal_name, 'Salon Invoice Snapshot');
  assert.equal(Object.hasOwn(checkoutProfile.result, 'owner_id'), false);

  const requestKey = fixtureRequestKey('3');
  const { rows: [created] } = await db.query(
    'select studioflow_commercial.create_subscription_order($1,$2,$3,$4) as order_row',
    [owner, 'lite', 'days_30', requestKey],
  );
  const order = created.order_row;
  const gross = Number(order.amount_paise);
  const rateBps = 1800;
  const taxBasis = 10000n + BigInt(rateBps);
  const taxable = Number((BigInt(gross) * 10000n + taxBasis / 2n) / taxBasis);
  const tax = gross - taxable;
  const cgst = Math.floor(tax / 2);
  const taxSnapshot = {
    status: 'verified', prices_include_tax: true, gross_paise: gross, rate_bps: rateBps,
    supply_kind: 'intra_state', supplier_gstin: '08AAAAA0000A1Z5',
    supplier_legal_name: 'NEXORA Test Supplier', supplier_address: 'Verified issuer address, Jaipur',
    supplier_state_code: '08', recipient_state_code: '08', sac_code: '999729',
    taxable_paise: taxable, cgst_paise: cgst, sgst_paise: tax - cgst, igst_paise: 0,
  };
  await db.query(`update studioflow_commercial.subscription_orders
    set provider_order_id='order_invoicecontextfixture', status='pending' where id=$1`, [order.id]);
  const { rows: [savedSnapshot] } = await db.query(
    'select public.studioflow_snapshot_subscription_order($1,$2,false,$3::jsonb) as result',
    [order.id, owner, taxSnapshot],
  );
  assert.deepEqual(savedSnapshot.result.tax, taxSnapshot);
  const { rows: [activated] } = await db.query(
    'select public.studioflow_activate_paid_subscription($1,$2,$3,$4) as result',
    ['order_invoicecontextfixture', 'pay_invoicecontextfixture', gross, 'INR'],
  );
  assert.equal(activated.result.success, true);

  const { rows: [context] } = await db.query(
    'select public.get_subscription_invoice_generation_context($1) as result',
    ['pay_invoicecontextfixture'],
  );
  assert.equal(context.result.owner_id, owner);
  assert.equal(context.result.provider_payment_id, 'pay_invoicecontextfixture');
  assert.equal(context.result.provider_order_id, 'order_invoicecontextfixture');
  assert.equal(context.result.payment_amount_paise, gross);
  assert.equal(context.result.plan_price_paise, gross);
  assert.equal(context.result.billing_profile_snapshot.legal_name, 'Salon Invoice Snapshot');
  assert.deepEqual(context.result.tax_snapshot, taxSnapshot);
  assert.ok(context.result.term_starts_at && context.result.term_ends_at);

  // Editing today's profile must not rewrite the billing/tax evidence captured
  // when the order was made.
  await db.query(`update studioflow_commercial.billing_profiles
    set legal_name='Later Changed Name', billing_address='New address, Jaipur' where owner_id=$1`, [owner]);
  const { rows: [unchanged] } = await db.query(
    'select public.get_subscription_invoice_generation_context($1) as result',
    ['pay_invoicecontextfixture'],
  );
  assert.equal(unchanged.result.billing_profile_snapshot.legal_name, 'Salon Invoice Snapshot');
  assert.equal(unchanged.result.billing_profile_snapshot.billing_address, 'Original billing address, Jaipur');
  assert.deepEqual(unchanged.result.tax_snapshot, taxSnapshot);
  const { rows: [missing] } = await db.query(
    'select public.get_subscription_invoice_generation_context($1) as result', ['pay_notfoundfixture'],
  );
  assert.equal(missing.result, null, 'unknown or non-captured payments cannot create invoice context');
  await assert.rejects(
    () => db.query("select public.get_subscription_invoice_generation_context('not-a-payment')"),
    /INVALID_PAYMENT_REFERENCE/,
  );

  // Recurring captures have no checkout-order row. Their invoice context must
  // be bound to the live charge and freeze both recipient and tax data before
  // the invoice generator can proceed.
  const recurringOwner = '407225d2-7ef1-43b4-b243-4f375f5ed655';
  await db.query('insert into auth.users(id) values ($1)', [recurringOwner]);
  await db.query('insert into public.studioflow_accounts(user_id) values ($1)', [recurringOwner]);
  await db.query(`insert into studioflow_commercial.billing_profiles
    (owner_id,legal_name,gstin,billing_address,state_code,postal_code)
    values ($1,'Recurring Invoice Snapshot','08AAAAA0000A1Z5','Original recurring address, Jaipur','08','302001')`, [recurringOwner]);
  const { rows: [recurringOrderRow] } = await db.query(
    'select studioflow_commercial.create_subscription_order($1,$2,$3,$4) as order_row',
    [recurringOwner, 'lite', 'days_30', fixtureRequestKey('5')],
  );
  const recurringOrder = recurringOrderRow.order_row;
  await db.query(`insert into studioflow_commercial.razorpay_subscription_mappings
    (environment,provider_subscription_id,provider_plan_id,owner_id,plan_version_id,policy_version_id,status)
    values ('live','sub_invoicecontextfixture','plan_invoicecontextfixture',$1,$2,$3,'active')`,
    [recurringOwner, recurringOrder.plan_version_id, recurringOrder.policy_version_id]);
  const recurringGross = Number(recurringOrder.amount_paise);
  const recurringNow = new Date();
  const { rows: [recurringActivation] } = await db.query(
    `select studioflow_commercial.activate_razorpay_subscription_charge(
      'live','sub_invoicecontextfixture','plan_invoicecontextfixture',
      'inv_invoicecontextfixture','pay_recurringcontextfixture',$1,$2,$3,'INR') as result`,
    [recurringNow.toISOString(), new Date(recurringNow.getTime() + 30 * 86400000).toISOString(), recurringGross],
  );
  assert.equal(recurringActivation.result.success, true);
  const { rows: [unrecordedRecurringContext] } = await db.query(
    'select public.get_subscription_invoice_generation_context($1) as result',
    ['pay_recurringcontextfixture'],
  );
  assert.equal(unrecordedRecurringContext.result.invoice_source, 'recurring_charge');
  assert.equal(unrecordedRecurringContext.result.provider_invoice_id, 'inv_invoicecontextfixture');
  assert.equal(unrecordedRecurringContext.result.billing_profile_snapshot.legal_name, 'Recurring Invoice Snapshot');
  assert.equal(unrecordedRecurringContext.result.tax_snapshot, null);
  const recurringTaxSnapshot = { ...taxSnapshot, gross_paise: recurringGross };
  const { rows: [recordedRecurringContext] } = await db.query(
    'select public.record_subscription_recurring_invoice_context($1,$2::jsonb) as result',
    ['pay_recurringcontextfixture', recurringTaxSnapshot],
  );
  assert.equal(recordedRecurringContext.result.already_recorded, false);
  assert.equal(recordedRecurringContext.result.tax_snapshot.gross_paise, recurringGross);
  const { rows: [immutableRecurringContext] } = await db.query(
    'select public.get_subscription_invoice_generation_context($1) as result',
    ['pay_recurringcontextfixture'],
  );
  assert.equal(immutableRecurringContext.result.tax_snapshot.gross_paise, recurringGross);
  assert.equal(immutableRecurringContext.result.billing_profile_snapshot.legal_name, 'Recurring Invoice Snapshot');
  await db.query(`update studioflow_commercial.billing_profiles
    set legal_name='Changed recurring name', billing_address='Changed recurring address' where owner_id=$1`, [recurringOwner]);
  const { rows: [retryRecurringContext] } = await db.query(
    'select public.get_subscription_invoice_generation_context($1) as result',
    ['pay_recurringcontextfixture'],
  );
  assert.equal(retryRecurringContext.result.billing_profile_snapshot.legal_name, 'Recurring Invoice Snapshot');
  assert.equal(retryRecurringContext.result.billing_profile_snapshot.billing_address, 'Original recurring address, Jaipur');
  assert.deepEqual(retryRecurringContext.result.tax_snapshot, recurringTaxSnapshot);
  console.log('PASS: prepaid and recurring invoice contexts are capture/term/plan/charge matched, retain immutable billing/tax snapshots, and are service-role-only.');
} finally {
  await db.close();
}
