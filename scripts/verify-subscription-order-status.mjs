import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';
import { assertMigrationRollback } from './lib/verify-migration-rollback.mjs';

const migration = readFileSync(
  'supabase/migrations/20261218135530_subscription_order_status_lookup.sql',
  'utf8',
);
const activationMigration = readFileSync(
  'supabase/migrations/20261218135533_subscription_activation_contract.sql',
  'utf8',
);
const { db } = await createOfflineMigratedDb({ includeSubscriptions: true });
try {
  for (const file of [
    'supabase/migrations/20261204151000_studioflow_subscription_success_email.sql',
    'supabase/migrations/20261204152000_studioflow_subscription_payment_success_email.sql',
    'supabase/migrations/20261211103000_subscription_event_idempotency.sql',
    'supabase/migrations/20261211110000_razorpay_subscription_event_processing.sql',
    'supabase/migrations/20261211120000_razorpay_subscription_customer_consent.sql',
  ]) await db.exec(readFileSync(file, 'utf8'));
  await assertMigrationRollback(db, migration, '20261218135530_subscription_order_status_lookup.sql');
  await db.exec(migration);
  await db.exec(migration);
  await assertMigrationRollback(db, activationMigration, '20261218135533_subscription_activation_contract.sql');
  await db.exec(activationMigration);
  await db.exec(activationMigration);
  const { rows: [permissions] } = await db.query(`
    select
      has_function_privilege('service_role', 'public.studioflow_subscription_order_status(text,uuid,boolean)', 'EXECUTE') as service_role,
      has_function_privilege('authenticated', 'public.studioflow_subscription_order_status(text,uuid,boolean)', 'EXECUTE') as authenticated,
      has_function_privilege('anon', 'public.studioflow_subscription_order_status(text,uuid,boolean)', 'EXECUTE') as anonymous,
      has_function_privilege('service_role', 'public.studioflow_snapshot_subscription_order(uuid,uuid,boolean,jsonb)', 'EXECUTE') as snapshot_service_role,
      has_function_privilege('authenticated', 'public.studioflow_snapshot_subscription_order(uuid,uuid,boolean,jsonb)', 'EXECUTE') as snapshot_authenticated,
      has_function_privilege('anon', 'public.studioflow_snapshot_subscription_order(uuid,uuid,boolean,jsonb)', 'EXECUTE') as snapshot_anonymous,
      has_function_privilege('service_role', 'public.studioflow_activate_paid_subscription(text,text,bigint,text)', 'EXECUTE') as activate_service_role,
      has_function_privilege('authenticated', 'public.studioflow_activate_paid_subscription(text,text,bigint,text)', 'EXECUTE') as activate_authenticated,
      has_function_privilege('authenticated', 'public.studioflow_owner_billing()', 'EXECUTE') as owner_billing_authenticated,
      has_function_privilege('anon', 'public.studioflow_owner_billing()', 'EXECUTE') as owner_billing_anonymous
  `);
  assert.deepEqual(permissions, {
    service_role: true, authenticated: false, anonymous: false,
    snapshot_service_role: true, snapshot_authenticated: false, snapshot_anonymous: false,
    activate_service_role: true, activate_authenticated: false,
    owner_billing_authenticated: true, owner_billing_anonymous: false,
  });
  const owner = '407225d2-7ef1-43b4-b243-4f375f5ed651';
  const otherOwner = '507225d2-7ef1-43b4-b243-4f375f5ed652';
  await db.query('insert into auth.users(id) values ($1), ($2)', [owner, otherOwner]);
  await db.query('insert into public.studioflow_accounts(user_id) values ($1), ($2)', [owner, otherOwner]);
  await db.exec(`
    insert into studioflow_commercial.subscription_orders(
      owner_id, plan_version_id, policy_version_id, request_key,
      amount_paise, provider_order_id, billing_snapshot
    )
    select '${owner}', p.id, pol.id, '607225d2-7ef1-43b4-b243-4f375f5ed653',
      p.price_paise, 'order_statusfixture', '{}'::jsonb
    from studioflow_commercial.plan_versions p
    cross join lateral (
      select id from studioflow_commercial.policy_versions
      where policy_key = 'nexora_subscription' order by version desc limit 1
    ) pol
    where p.plan_key = 'lite' and p.billing_period = 'days_30'
      and p.price_paise > 0 and p.entitlements->>'commission_bps' = '0'
    order by p.version desc limit 1;
    insert into studioflow_commercial.subscription_test_orders(
      owner_id, plan_version_id, policy_version_id, request_key,
      amount_paise, provider_order_id, billing_snapshot
    )
    select '${owner}', p.id, pol.id, '707225d2-7ef1-43b4-b243-4f375f5ed654',
      p.price_paise, 'order_teststatusfixture', '{}'::jsonb
    from studioflow_commercial.plan_versions p
    cross join lateral (
      select id from studioflow_commercial.policy_versions
      where policy_key = 'nexora_subscription' order by version desc limit 1
    ) pol
    where p.plan_key = 'lite' and p.billing_period = 'annual'
      and p.price_paise > 0 and p.entitlements->>'commission_bps' = '0'
    order by p.version desc limit 1;
  `);
  const { rows: [liveFixture] } = await db.query(`
    select o.id, p.plan_key, p.billing_period from studioflow_commercial.subscription_orders o
    join studioflow_commercial.plan_versions p on p.id = o.plan_version_id
    where o.provider_order_id = 'order_statusfixture'
  `);
  const { rows: [testFixture] } = await db.query(`
    select o.id, p.plan_key, p.billing_period from studioflow_commercial.subscription_test_orders o
    join studioflow_commercial.plan_versions p on p.id = o.plan_version_id
    where o.provider_order_id = 'order_teststatusfixture'
  `);
  const { rows: [sameLiveOrder] } = await db.query(
    'select studioflow_commercial.create_subscription_order($1, $2, $3, $4) as result',
    [owner, liveFixture.plan_key, liveFixture.billing_period, '607225d2-7ef1-43b4-b243-4f375f5ed653'],
  );
  assert.equal(sameLiveOrder.result.id, liveFixture.id, 'the same live request key resumes the existing order');
  await assert.rejects(
    () => db.query(
      'select studioflow_commercial.create_subscription_order($1, $2, $3, $4)',
      [owner, liveFixture.plan_key, liveFixture.billing_period, '807225d2-7ef1-43b4-b243-4f375f5ed657'],
    ),
    /UNRESOLVED_SUBSCRIPTION_ORDER/,
  );
  const { rows: [sameTestOrder] } = await db.query(
    'select studioflow_commercial.create_subscription_test_order($1, $2, $3, $4) as result',
    [owner, testFixture.plan_key, testFixture.billing_period, '707225d2-7ef1-43b4-b243-4f375f5ed654'],
  );
  assert.equal(sameTestOrder.result.id, testFixture.id, 'the same Test request key resumes its isolated order');
  await assert.rejects(
    () => db.query(
      'select studioflow_commercial.create_subscription_test_order($1, $2, $3, $4)',
      [owner, testFixture.plan_key, testFixture.billing_period, '907225d2-7ef1-43b4-b243-4f375f5ed658'],
    ),
    /UNRESOLVED_SUBSCRIPTION_TEST_ORDER/,
  );

  for (const [orderId, isTest] of [['order_statusfixture', false], ['order_teststatusfixture', true]]) {
    const table = isTest
      ? 'studioflow_commercial.subscription_test_orders'
      : 'studioflow_commercial.subscription_orders';
    const { rows: [fixtureOrder] } = await db.query(
      `select id, amount_paise from ${table} where provider_order_id = $1`,
      [orderId],
    );
    const taxSnapshot = {
      status: isTest ? 'test_only' : 'pending_review',
      prices_include_tax: true,
      gross_paise: Number(fixtureOrder.amount_paise),
      rate_bps: null,
      taxable_paise: null,
      cgst_paise: null,
      sgst_paise: null,
      igst_paise: null,
    };
    const { rows: [snapshotResult] } = await db.query(
      'select public.studioflow_snapshot_subscription_order($1, $2, $3, $4::jsonb) as result',
      [fixtureOrder.id, owner, isTest, taxSnapshot],
    );
    assert.equal(snapshotResult.result.workspace_owner_id, owner);
    assert.equal(snapshotResult.result.workspace_id, owner);
    assert.equal(snapshotResult.result.plan_key.length > 0, true);
    assert.equal(snapshotResult.result.billing_period.length > 0, true);
    assert.equal(snapshotResult.result.amount_paise, Number(fixtureOrder.amount_paise));
    assert.equal(snapshotResult.result.currency, 'INR');
    assert.equal(snapshotResult.result.tax.status, taxSnapshot.status);
    const { rows: [storedSnapshot] } = await db.query(
      `select billing_snapshot->'commercial' as commercial from ${table} where id = $1`,
      [fixtureOrder.id],
    );
    assert.deepEqual(storedSnapshot.commercial, snapshotResult.result, 'the snapshot persists with the ledger order');
    if (!isTest) {
      const grossPaise = Number(fixtureOrder.amount_paise);
      const taxBasis = 10000n + 1800n;
      const taxablePaise = Number((BigInt(grossPaise) * 10000n + taxBasis / 2n) / taxBasis);
      const taxPaise = grossPaise - taxablePaise;
      const cgstPaise = Math.floor(taxPaise / 2);
      const attemptedMutation = {
        status: 'verified', prices_include_tax: true,
        gross_paise: grossPaise, rate_bps: 1800,
        supply_kind: 'intra_state', supplier_gstin: '08AAAAA0000A1Z5',
        supplier_legal_name: 'Nexora Test Supplier', supplier_state_code: '08',
        recipient_state_code: '08', sac_code: '999729',
        taxable_paise: taxablePaise,
        cgst_paise: cgstPaise, sgst_paise: taxPaise - cgstPaise, igst_paise: 0,
      };
      const { rows: [retrySnapshot] } = await db.query(
        'select public.studioflow_snapshot_subscription_order($1, $2, false, $3::jsonb) as result',
        [fixtureOrder.id, owner, attemptedMutation],
      );
      assert.deepEqual(retrySnapshot.result, snapshotResult.result, 'a retry cannot mutate the original financial snapshot');
      await assert.rejects(
        () => db.query(
          'select public.studioflow_snapshot_subscription_order($1, $2, false, $3::jsonb)',
          [fixtureOrder.id, owner, {
            ...attemptedMutation,
            cgst_paise: attemptedMutation.cgst_paise + 1,
            sgst_paise: attemptedMutation.sgst_paise - 1,
          }],
        ),
        /INVALID_VERIFIED_TAX_SNAPSHOT/,
      );
    }
    await assert.rejects(
      () => db.query(
        'select public.studioflow_snapshot_subscription_order($1, $2, $3, $4::jsonb)',
        [fixtureOrder.id, otherOwner, isTest, taxSnapshot],
      ),
      /SUBSCRIPTION_ORDER_NOT_FOUND/,
    );
    const { rows: [ownerResult] } = await db.query(
      'select public.studioflow_subscription_order_status($1, $2, $3) as result',
      [orderId, owner, isTest],
    );
    assert.equal(ownerResult.result.provider_order_id, orderId, 'the correct owner can recover its order');
    const { rows: [otherResult] } = await db.query(
      'select public.studioflow_subscription_order_status($1, $2, $3) as result',
      [orderId, otherOwner, isTest],
    );
    assert.equal(otherResult.result, null, 'cross-tenant order IDs return no status');
  }
  await assert.rejects(
    () => db.query(`select public.studioflow_subscription_order_status('not-an-order', '407225d2-7ef1-43b4-b243-4f375f5ed651', false)`),
    /INVALID_SUBSCRIPTION_ORDER_LOOKUP/,
  );

  const capturedPaymentId = 'pay_statusfixture';
  const { rows: [activationOrder] } = await db.query(`
    update studioflow_commercial.subscription_orders
       set status = 'pending'
     where provider_order_id = 'order_statusfixture'
    returning id, amount_paise
  `);
  const activate = (paymentId, amount = Number(activationOrder.amount_paise)) => db.query(
    'select public.studioflow_activate_paid_subscription($1, $2, $3, $4) as result',
    ['order_statusfixture', paymentId, amount, 'INR'],
  );
  await assert.rejects(
    () => activate(capturedPaymentId, Number(activationOrder.amount_paise) + 1),
    /PAYMENT_AMOUNT_MISMATCH/,
  );
  const { rows: [mismatchOrder] } = await db.query(
    "select status from studioflow_commercial.subscription_orders where provider_order_id='order_statusfixture'",
  );
  assert.equal(mismatchOrder.status, 'pending', 'amount mismatch leaves the pending order and entitlement state unchanged');
  const { rows: [firstCapture] } = await activate(capturedPaymentId);
  assert.equal(firstCapture.result.success, true);
  assert.equal(firstCapture.result.duplicate, false);
  assert.equal(firstCapture.result.canonical_term.plan_key, 'lite');
  assert.equal(firstCapture.result.canonical_term.plan_version > 0, true);
  assert.equal(firstCapture.result.canonical_term.billing_period, 'days_30');
  assert.equal(firstCapture.result.canonical_term.price_paise, Number(activationOrder.amount_paise));
  assert.equal(firstCapture.result.canonical_term.payment_mode, 'prepaid');
  const { rows: [replayedCapture] } = await activate(capturedPaymentId);
  assert.equal(replayedCapture.result.success, true);
  assert.equal(replayedCapture.result.duplicate, true);
  assert.equal(replayedCapture.result.term_id, firstCapture.result.term_id);
  await assert.rejects(() => activate('pay_otherfixture'), /PAYMENT_REFERENCE_CONFLICT/);
  const { rows: [termCount] } = await db.query(
    'select count(*)::int as count from studioflow_commercial.workspace_terms where owner_id = $1',
    [owner],
  );
  const { rows: [captureCount] } = await db.query(`
    select count(*)::int as count from studioflow_commercial.subscription_payment_events
     where provider_reference = $1 and entry_kind = 'capture'
  `, [capturedPaymentId]);
  assert.equal(termCount.count, 1, 'duplicate verification cannot create a second entitlement term');
  assert.equal(captureCount.count, 1, 'duplicate verification cannot create a second payment capture');
  const { rows: [stillPendingOrder] } = await db.query(
    "select status from studioflow_commercial.subscription_orders where provider_order_id='order_statusfixture'",
  );
  assert.equal(stillPendingOrder.status, 'captured', 'a later mismatched replay does not disturb the verified capture');
  const { rows: [firstTerm] } = await db.query(`
    select t.id, t.starts_at, t.ends_at, p.plan_key, p.version, p.billing_period,
           p.price_paise, p.entitlements
      from studioflow_commercial.workspace_terms t
      join studioflow_commercial.plan_versions p on p.id = t.plan_version_id
     where t.owner_id = $1
  `, [owner]);
  assert.equal(firstTerm.plan_key, 'lite');
  assert.equal(firstTerm.billing_period, 'days_30');
  assert.deepEqual(firstCapture.result.canonical_term.entitlements, firstTerm.entitlements,
    'activation API returns the same plan entitlement JSON as the immutable plan version');
  assert.equal(new Date(firstTerm.ends_at).getTime() - new Date(firstTerm.starts_at).getTime(), 30 * 24 * 60 * 60 * 1000,
    'the existing days_30 contract is a fixed 30-day term, not a calendar month');

  const { rows: [renewalOrder] } = await db.query(`
    insert into studioflow_commercial.subscription_orders(
      owner_id,plan_version_id,policy_version_id,request_key,amount_paise,
      provider_order_id,status,billing_snapshot
    ) select $1,o.plan_version_id,o.policy_version_id,$2,o.amount_paise,
             'order_renewalfixture','pending','{}'::jsonb
        from studioflow_commercial.subscription_orders o
       where o.provider_order_id='order_statusfixture'
    returning id,amount_paise
  `, [owner, '817225d2-7ef1-43b4-b243-4f375f5ed656']);
  const { rows: [secondCapture] } = await db.query(
    'select public.studioflow_activate_paid_subscription($1,$2,$3,$4) as result',
    ['order_renewalfixture','pay_renewalfixture',Number(renewalOrder.amount_paise),'INR'],
  );
  assert.equal(secondCapture.result.success, true);
  assert.equal(secondCapture.result.status, 'scheduled', 'a prepaid renewal paid before expiry starts after the current term');
  const { rows: [renewedTerm] } = await db.query(`
    select t.id,t.starts_at,t.ends_at,p.plan_key,p.version,p.billing_period,p.price_paise,p.entitlements
      from studioflow_commercial.workspace_terms t
      join studioflow_commercial.plan_versions p on p.id=t.plan_version_id
     where t.id=$1
  `, [secondCapture.result.term_id]);
  assert.equal(new Date(renewedTerm.starts_at).getTime(), new Date(firstTerm.ends_at).getTime());
  assert.equal(new Date(renewedTerm.ends_at).getTime() - new Date(renewedTerm.starts_at).getTime(), 30 * 24 * 60 * 60 * 1000);
  const { rows: [beforeExpiry] } = await db.query(
    'select id from studioflow_commercial.active_workspace_term($1,$2::timestamptz)',
    [owner, new Date(new Date(firstTerm.ends_at).getTime() - 1).toISOString()],
  );
  const { rows: [atExpiry] } = await db.query(
    'select id from studioflow_commercial.active_workspace_term($1,$2::timestamptz)',
    [owner, firstTerm.ends_at],
  );
  assert.equal(beforeExpiry.id, firstTerm.id, 'the old term remains active immediately before its exclusive expiry');
  assert.equal(atExpiry.id, renewedTerm.id, 'the renewed term starts exactly at the old exclusive expiry boundary');
  assert.equal(renewedTerm.plan_key, firstTerm.plan_key);
  assert.equal(renewedTerm.version, firstTerm.version);
  assert.equal(Number(renewedTerm.price_paise), Number(renewalOrder.amount_paise));
  assert.deepEqual(renewedTerm.entitlements, firstTerm.entitlements);
  const { rows: [renewalEvent] } = await db.query(
    `select event_type from studioflow_commercial.subscription_lifecycle_events where workspace_term_id=$1`,
    [renewedTerm.id],
  );
  assert.equal(renewalEvent.event_type, 'renewal_scheduled');
  const { rows: [renewalSideEffects] } = await db.query(`
    select
      (select count(*)::int from studioflow_commercial.subscription_lifecycle_events where owner_id=$1) as lifecycle_events,
      (select count(*)::int from studioflow_commercial.subscription_notification_queue where owner_id=$1) as notices,
      (select count(*)::int from public.studioflow_subscription_payment_success_email_jobs where owner_id=$1) as receipt_jobs,
      (select count(*)::int from studioflow_commercial.audit_events where owner_id=$1 and event_type='subscription.payment_captured') as audits
  `, [owner]);
  assert.deepEqual(renewalSideEffects, { lifecycle_events: 2, notices: 4, receipt_jobs: 2, audits: 2 },
    'term lifecycle, reminder/email outboxes and audit rows commit with each verified capture');
  const { rows: [renewedReplay] } = await db.query(
    'select public.studioflow_activate_paid_subscription($1,$2,$3,$4) as result',
    ['order_renewalfixture','pay_renewalfixture',Number(renewalOrder.amount_paise),'INR'],
  );
  assert.equal(renewedReplay.result.duplicate, true);
  assert.equal(renewedReplay.result.term_id, renewedTerm.id);
  const { rows: [afterRenewalCounts] } = await db.query(`
    select
      (select count(*)::int from studioflow_commercial.workspace_terms where owner_id=$1) as terms,
      (select count(*)::int from studioflow_commercial.subscription_payment_events where owner_id=$1 and entry_kind='capture') as captures
  `, [owner]);
  assert.deepEqual(afterRenewalCounts, { terms: 2, captures: 2 }, 'renewal replay must not add another term or capture');
  const { rows: [reconciliationOrder] } = await db.query(`
    insert into studioflow_commercial.subscription_orders(
      owner_id,plan_version_id,policy_version_id,request_key,amount_paise,
      provider_order_id,status,billing_snapshot
    ) select $1,o.plan_version_id,o.policy_version_id,$2,o.amount_paise,
             'order_futureconflict','pending','{}'::jsonb
        from studioflow_commercial.subscription_orders o
       where o.provider_order_id='order_statusfixture'
    returning id,amount_paise
  `, [owner, 'a17225d2-7ef1-43b4-b243-4f375f5ed671']);
  const { rows: [failedActivation] } = await db.query(
    'select public.studioflow_activate_paid_subscription($1,$2,$3,$4) as result',
    ['order_futureconflict','pay_futureconflict',Number(reconciliationOrder.amount_paise),'INR'],
  );
  assert.equal(failedActivation.result.success, false);
  assert.equal(failedActivation.result.status, 'refund_required');
  const { rows: [reconciliationState] } = await db.query(`
    select o.status,o.provider_payment_id,o.verified_at,
      (select count(*)::int from studioflow_commercial.workspace_terms t where t.owner_id=o.owner_id) as term_count,
      (select count(*)::int from studioflow_commercial.subscription_payment_events e
        where e.provider_reference=o.provider_payment_id and e.entry_kind='capture') as capture_count
      from studioflow_commercial.subscription_orders o where o.id=$1
  `, [reconciliationOrder.id]);
  assert.equal(reconciliationState.status, 'refund_required');
  assert.equal(reconciliationState.provider_payment_id, 'pay_futureconflict');
  assert.ok(reconciliationState.verified_at);
  assert.equal(reconciliationState.term_count, 2, 'failed conflicting activation must preserve, not replace, existing terms');
  assert.equal(reconciliationState.capture_count, 0, 'the conflicting payment is held for reconciliation, not misapplied to entitlement');
  const { rows: [workspaceCount] } = await db.query(
    'select count(*)::int as count from public.studioflow_accounts where user_id=$1', [owner],
  );
  assert.equal(workspaceCount.count, 1, 'payment activation never creates a duplicate workspace');

  const trialOwner = '517225d2-7ef1-43b4-b243-4f375f5ed662';
  await db.query('insert into auth.users(id) values ($1)', [trialOwner]);
  await db.query('insert into public.studioflow_accounts(user_id) values ($1)', [trialOwner]);
  const { rows: [trialPlan] } = await db.query(`
    select p.id as plan_version_id,policy.id as policy_version_id
      from studioflow_commercial.plan_versions p
      cross join lateral (select id from studioflow_commercial.policy_versions
        where policy_key='nexora_subscription' order by version desc limit 1) policy
     where p.plan_key='standard' and p.billing_period='trial' order by p.version desc limit 1
  `);
  const { rows: [paidTrialPlan] } = await db.query(`
    select p.id as plan_version_id,p.price_paise
      from studioflow_commercial.plan_versions p
     where p.plan_key='standard' and p.billing_period='days_30' order by p.version desc limit 1
  `);
  const { rows: [existingTrial] } = await db.query(`
    insert into studioflow_commercial.workspace_terms(
      owner_id,plan_version_id,policy_version_id,starts_at,ends_at,request_key
    ) values ($1,$2,$3,now()-interval '1 day',now()+interval '13 days','one-time-trial')
    returning id,ends_at
  `, [trialOwner,trialPlan.plan_version_id,trialPlan.policy_version_id]);
  await db.query(`
    insert into studioflow_commercial.subscription_orders(
      owner_id,plan_version_id,policy_version_id,request_key,amount_paise,
      provider_order_id,status,billing_snapshot
    ) values ($1,$2,$3,$4,$5,'order_trialconversion','pending','{}'::jsonb)
  `, [trialOwner,paidTrialPlan.plan_version_id,trialPlan.policy_version_id,
      'b17225d2-7ef1-43b4-b243-4f375f5ed672',Number(paidTrialPlan.price_paise)]);
  const { rows: [trialConversion] } = await db.query(
    'select public.studioflow_activate_paid_subscription($1,$2,$3,$4) as result',
    ['order_trialconversion','pay_trialconversion',Number(paidTrialPlan.price_paise),'INR'],
  );
  assert.equal(trialConversion.result.success,true);
  assert.equal(trialConversion.result.plan,'standard');
  assert.ok(new Date(trialConversion.result.starts_at).getTime() < new Date(existingTrial.ends_at).getTime(),
    'verified payment converts trial to paid immediately under the existing activation contract');
  const { rows: [paidTermAfterTrial] } = await db.query(
    'select plan_key,billing_period from studioflow_commercial.active_workspace_term($1,now()) t join studioflow_commercial.plan_versions p on p.id=t.plan_version_id',
    [trialOwner],
  );
  assert.deepEqual(paidTermAfterTrial,{plan_key:'standard',billing_period:'days_30'});

  const leapOwner = '607225d2-7ef1-43b4-b243-4f375f5ed659';
  await db.query('insert into auth.users(id) values ($1)', [leapOwner]);
  await db.query('insert into public.studioflow_accounts(user_id) values ($1)', [leapOwner]);
  const { rows: [annualFixture] } = await db.query(`
    select p.id as plan_version_id,p.price_paise,policy.id as policy_version_id
      from studioflow_commercial.plan_versions p
      cross join lateral (select id from studioflow_commercial.policy_versions
        where policy_key='nexora_subscription' order by version desc limit 1) policy
     where p.plan_key='lite' and p.billing_period='annual' order by p.version desc limit 1
  `);
  await db.query(`
    insert into studioflow_commercial.workspace_terms(
      owner_id,plan_version_id,policy_version_id,starts_at,ends_at,request_key
    ) values ($1,$2,$3,now()-interval '1 day','2400-02-29 00:00:00 Asia/Kolkata','fixture:before-leap-boundary')
  `, [leapOwner, annualFixture.plan_version_id, annualFixture.policy_version_id]);
  await db.query(`
    insert into studioflow_commercial.subscription_orders(
      owner_id,plan_version_id,policy_version_id,request_key,amount_paise,
      provider_order_id,status,billing_snapshot
    ) values ($1,$2,$3,$4,$5,'order_leapyearfixture','pending','{}'::jsonb)
  `, [leapOwner, annualFixture.plan_version_id, annualFixture.policy_version_id,
      '917225d2-7ef1-43b4-b243-4f375f5ed660', Number(annualFixture.price_paise)]);
  const { rows: [leapActivation] } = await db.query(
    'select public.studioflow_activate_paid_subscription($1,$2,$3,$4) as result',
    ['order_leapyearfixture','pay_leapyearfixture',Number(annualFixture.price_paise),'INR'],
  );
  assert.equal(new Date(leapActivation.result.starts_at).toISOString(), new Date('2400-02-29T00:00:00+05:30').toISOString());
  assert.equal(new Date(leapActivation.result.ends_at).toISOString(), new Date('2401-02-28T00:00:00+05:30').toISOString(),
    'annual term follows the existing Asia/Kolkata calendar-year rule and clamps leap-day to month end');

  const recurringOwner = '707225d2-7ef1-43b4-b243-4f375f5ed661';
  await db.query('insert into auth.users(id) values ($1)', [recurringOwner]);
  await db.query('insert into public.studioflow_accounts(user_id) values ($1)', [recurringOwner]);
  const { rows: [recurringPlan] } = await db.query(`
    select p.id as plan_version_id,p.price_paise,policy.id as policy_version_id
      from studioflow_commercial.plan_versions p
      cross join lateral (select id from studioflow_commercial.policy_versions
        where policy_key='nexora_subscription' order by version desc limit 1) policy
     where p.plan_key='lite' and p.billing_period='days_30' order by p.version desc limit 1
  `);
  const { rows: [recurringTerm] } = await db.query(`
    insert into studioflow_commercial.workspace_terms(
      owner_id,plan_version_id,policy_version_id,starts_at,ends_at,request_key
    ) values ($1,$2,$3,now()-interval '1 day',now()+interval '29 days','razorpay-subscription:live:inv_recurringfixture')
    returning id,starts_at,ends_at
  `, [recurringOwner, recurringPlan.plan_version_id, recurringPlan.policy_version_id]);
  const { rows: [recurringMapping] } = await db.query(`
    insert into studioflow_commercial.razorpay_subscription_mappings(
      environment,provider_subscription_id,provider_plan_id,owner_id,plan_version_id,policy_version_id,status
    ) values ('live','sub_verifiedmandate','plan_verifiedmandate',$1,$2,$3,'active') returning id
  `, [recurringOwner, recurringPlan.plan_version_id, recurringPlan.policy_version_id]);
  const { rows: [recurringCapture] } = await db.query(`
    insert into studioflow_commercial.subscription_payment_events(
      owner_id,workspace_term_id,provider,provider_reference,entry_kind,amount_paise,currency,verified_at
    ) values ($1,$2,'razorpay','pay_recurringfixture','capture',$3,'INR',now()) returning id
  `, [recurringOwner, recurringTerm.id, Number(recurringPlan.price_paise)]);
  await db.query(`
    insert into studioflow_commercial.razorpay_subscription_charges(
      mapping_id,environment,provider_invoice_id,provider_payment_id,payment_event_id,
      workspace_term_id,provider_period_start,provider_period_end,amount_paise,currency
    ) values ($1,'live','inv_recurringfixture','pay_recurringfixture',$2,$3,$4,$5,$6,'INR')
  `, [recurringMapping.id, recurringCapture.id, recurringTerm.id, recurringTerm.starts_at,
      recurringTerm.ends_at, Number(recurringPlan.price_paise)]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [recurringOwner]);
  const { rows: [recurringBilling] } = await db.query('select public.studioflow_owner_billing() as result');
  assert.equal(recurringBilling.result.current_term.payment_mode, 'recurring_mandate');
  assert.equal(recurringBilling.result.current_term.recurring_mandate_verified, true);
  assert.equal(recurringBilling.result.current_term.manual_renewal_due_at, null);
  assert.equal(new Date(recurringBilling.result.current_term.next_scheduled_debit_at).getTime(), new Date(recurringTerm.ends_at).getTime());
  const { rows: [recurringReceipt] } = await db.query(
    'select public.get_subscription_payment_receipt_context($1) as result', ['pay_recurringfixture'],
  );
  assert.equal(recurringReceipt.result.payment_source, 'recurring_mandate');
  assert.equal(recurringReceipt.result.order_id, null);
  assert.equal(recurringReceipt.result.provider_invoice_id, 'inv_recurringfixture');
  assert.equal(recurringReceipt.result.recurring_mandate_verified, true);
  assert.equal(new Date(recurringReceipt.result.next_scheduled_debit_at).getTime(), new Date(recurringTerm.ends_at).getTime());
  await db.query("update studioflow_commercial.razorpay_subscription_mappings set status='paused' where id=$1", [recurringMapping.id]);
  const { rows: [pausedMandate] } = await db.query('select public.studioflow_owner_billing() as result');
  assert.equal(pausedMandate.result.current_term.payment_mode, 'recurring_unverified');
  assert.equal(pausedMandate.result.current_term.recurring_mandate_verified, false);
  assert.equal(pausedMandate.result.current_term.next_scheduled_debit_at, null,
    'a paused/unverified mapping must never be displayed as a scheduled debit');
  await db.query("select set_config('request.jwt.claim.sub','',false)");

  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
  const { rows: [billingSnapshot] } = await db.query('select public.studioflow_owner_billing() as result');
  assert.equal(billingSnapshot.result.current_term.plan_key, 'lite');
  assert.equal(billingSnapshot.result.current_term.billing_period, 'days_30');
  assert.equal(billingSnapshot.result.current_term.payment_mode, 'prepaid');
  assert.equal(new Date(billingSnapshot.result.current_term.manual_renewal_due_at).getTime(), new Date(firstTerm.ends_at).getTime());
  assert.equal(billingSnapshot.result.current_term.recurring_mandate_verified, false);
  assert.equal(billingSnapshot.result.current_term.next_scheduled_debit_at, null);
  assert.deepEqual(billingSnapshot.result.entitlements, firstTerm.entitlements,
    'Owner billing exposes the same canonical entitlement JSON as the selected plan version');
  const { rows: [receiptContext] } = await db.query(
    'select public.get_subscription_payment_receipt_context($1) as result', [capturedPaymentId],
  );
  assert.equal(receiptContext.result.plan_key, firstTerm.plan_key);
  assert.equal(receiptContext.result.plan_version, firstTerm.version);
  assert.equal(Number(receiptContext.result.price_paise), Number(firstTerm.price_paise));
  assert.equal(receiptContext.result.amount_paise, Number(firstTerm.price_paise));
  assert.equal(receiptContext.result.billing_period, firstTerm.billing_period);
  assert.deepEqual(receiptContext.result.entitlements, firstTerm.entitlements,
    'the owner receipt carries the exact purchased plan/version entitlements');
  assert.equal(receiptContext.result.payment_source, 'prepaid_order');
  assert.equal(new Date(receiptContext.result.manual_renewal_due_at).getTime(), new Date(firstTerm.ends_at).getTime());
  assert.equal(receiptContext.result.next_scheduled_debit_at, null,
    'prepaid receipts never claim an automatic debit');
  await db.query("select set_config('request.jwt.claim.sub','',false)");

  const edge = readFileSync('supabase/functions/studioflow-subscriptions/index.ts', 'utf8');
  assert.match(edge, /body\.action === "order_status"[\s\S]{0,1200}p_owner_id: user\.id/);
  assert.match(edge, /order_id: order\.provider_order_id[\s\S]*payment_id: order\.provider_payment_id/);
  assert.match(edge, /SUBSCRIPTION_ORDER_NOT_FOUND/);
  const client = readFileSync('src/components/OwnerPlanBilling.tsx', 'utf8');
  assert.match(client, /subscription_order_id/);
  assert.match(client, /action: 'order_status', razorpay_order_id: recoveryOrderId/);
  assert.match(client, /before another checkout/i);
  console.log('PASS: Section 02/03 PGlite checks cover live/Test snapshot isolation, authorized recovery, one-time activation, 30-day and IST calendar-year terms, exclusive expiry/renewal boundaries, atomic lifecycle/audit/reminder side effects, canonical owner/receipt entitlements, trial conversion, mandate-gated debit dates, and duplicate/failure safety.');
} finally {
  await db.close();
}
