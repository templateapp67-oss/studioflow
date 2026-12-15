import assert from 'node:assert/strict';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';
import { readFileSync } from 'node:fs';
import { assertMigrationRollback } from './lib/verify-migration-rollback.mjs';

const { db } = await createOfflineMigratedDb({ includeSubscriptions: true });
const migrations = [
  'supabase/migrations/20261204151000_studioflow_subscription_success_email.sql',
  'supabase/migrations/20261204152000_studioflow_subscription_payment_success_email.sql',
  'supabase/migrations/20261211103000_subscription_event_idempotency.sql',
  'supabase/migrations/20261211110000_razorpay_subscription_event_processing.sql',
  'supabase/migrations/20261211120000_razorpay_subscription_customer_consent.sql',
  'supabase/migrations/20261214100000_subscription_order_status_lookup.sql',
  'supabase/migrations/20261214120000_subscription_activation_contract.sql',
  'supabase/migrations/20261214140000_subscription_invoice_context_snapshot.sql',
];
try {
  for (const file of migrations) {
    const sql = readFileSync(file, 'utf8');
    if (file.endsWith('20261214140000_subscription_invoice_context_snapshot.sql')) {
      await assertMigrationRollback(db, sql, '20261214140000_subscription_invoice_context_snapshot.sql');
    }
    await db.exec(sql);
  }
  const invoiceContextMigration = readFileSync(migrations.at(-1), 'utf8');
  await db.exec(invoiceContextMigration);
  const { rows: [privileges] } = await db.query(`
    select has_function_privilege('service_role', 'public.get_subscription_invoice_generation_context(text)', 'EXECUTE') as service,
           has_function_privilege('authenticated', 'public.get_subscription_invoice_generation_context(text)', 'EXECUTE') as authenticated,
           has_function_privilege('anon', 'public.get_subscription_invoice_generation_context(text)', 'EXECUTE') as anonymous
  `);
  assert.deepEqual(privileges, { service: true, authenticated: false, anonymous: false });

  const owner = '407225d2-7ef1-43b4-b243-4f375f5ed651';
  await db.query('insert into auth.users(id) values ($1)', [owner]);
  await db.query('insert into public.studioflow_accounts(user_id) values ($1)', [owner]);
  await db.query(`insert into studioflow_commercial.billing_profiles
    (owner_id,legal_name,gstin,billing_address,state_code,postal_code)
    values ($1,'Salon Invoice Snapshot','08AAAAA0000A1Z5','Original billing address, Jaipur','08','302001')`, [owner]);

  const requestKey = '607225d2-7ef1-43b4-b243-4f375f5ed653';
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
  console.log('PASS: invoice generation context is capture/order/term/plan matched, preserves immutable billing and tax snapshots, and is service-role-only.');
} finally {
  await db.close();
}
