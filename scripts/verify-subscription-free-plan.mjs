import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const migrationPath = 'supabase/migrations/20261203111354_studioflow_free_forever_plan_fallback.sql';
const migration = readFileSync(migrationPath, 'utf8');
assert.match(migration, /'free'\s*,\s*1\s*,\s*'legacy'\s*,\s*'INR'\s*,\s*0/s);
assert.match(migration, /'active_staff',\s*jsonb_build_object\('maximum',\s*0\)/);
assert.match(migration, /create or replace function studioflow_commercial\.effective_entitlements/i);
assert.match(migration, /where plan_key = 'free'\s+and billing_period = 'legacy'/i);

const coreFeatures = [
  'mini-website',
  'business-profile',
  'services',
  'service-pricing',
  'gallery',
  'location',
  'social',
  'sharing',
  'online-booking',
  'availability',
  'booking-management',
];

const { db } = await createOfflineMigratedDb({ includeSubscriptions: true });
try {
  // Replay the reviewed Free Forever migration on the subscription baseline.
  // Reapply it to verify idempotency and preserve the paid/trial versions.
  await db.exec(migration);
  await db.exec(migration);
  const { rows: [free] } = await db.query(`
    select plan_key, version, billing_period, price_paise, currency, entitlements
    from studioflow_commercial.plan_versions
    where plan_key = 'free' and billing_period = 'legacy'
    order by version desc
    limit 1
  `);
  assert.ok(free, 'Free Forever plan version must be seeded');
  assert.equal(free.version, 1);
  assert.equal(free.price_paise, 0);
  assert.equal(free.currency, 'INR');
  assert.equal(free.entitlements.limits.active_staff.maximum, 0);
  assert.equal(free.entitlements.commission_bps, 0);

  const { rows: [{ count: paidAndTrialCount }] } = await db.query(`
    select count(*)::integer as count
    from studioflow_commercial.plan_versions
    where plan_key <> 'free'
  `);
  assert.equal(paidAndTrialCount, 10, 'existing paid and trial versions must remain unchanged');

  const features = free.entitlements.features;
  assert.deepEqual(Object.keys(features).sort(), [
    'advanced-analytics','advanced-permissions','advanced-salon-management','alerts','analytics',
    'attendance','availability','booking-history','booking-management','booking-reports','branches',
    'business-profile','campaigns','catalogue','crm','customer-database','customer-reports','daily-sales',
    'expenses','follow-up','gallery','insights','invoices','inventory','inventory-reports','loyalty',
    'location','marketing','mini-website','multiple-staff','notes','notifications','online-booking',
    'payments','performance','performance-dashboard','permissions','pos','premium-support','priority-support',
    'product-sales','profiles','qr','recall','reminders','repeat','retention','revenue','revenue-analytics',
    'scheduling','segmentation','service-billing','service-pricing','services','sharing','social','staff-access',
    'staff-management','staff-profiles','staff-reports','stock','stock-reports','transactions','whatsapp',
    'whatsapp-api'
  ].sort(), 'Free entitlements must be explicit for every approved comparison feature');
  for (const feature of Object.keys(features)) {
    assert.equal(features[feature], coreFeatures.includes(feature), 'Unexpected Free entitlement for ' + feature);
  }

  const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const { rows: [{ entitlements }] } = await db.query(
    'select studioflow_commercial.effective_entitlements($1::uuid) as entitlements',
    [ownerId],
  );
  assert.ok(entitlements, 'An owner without subscription history must receive non-null Free entitlements');
  assert.equal(entitlements.limits.active_staff.maximum, 0);
  assert.deepEqual(
    Object.keys(entitlements.features).filter(key => entitlements.features[key]).sort(),
    [...coreFeatures].sort(),
  );

  const orderFunction = (await db.query(`
    select pg_get_functiondef('studioflow_commercial.create_subscription_order(uuid,text,text,uuid)'::regprocedure) as definition
  `)).rows[0].definition;
  assert.match(orderFunction, /'lite','grow','standard','premium'/);
  assert.doesNotMatch(orderFunction, /'free'/, 'Free Forever must not become a Razorpay checkout SKU');
} finally {
  await db.close();
}

console.log('PASS: Free Forever is explicitly seeded at INR 0 with zero additional staff seats and storefront/booking-only features; owners without active terms receive non-null Free entitlements; existing 10 paid/trial versions and paid-only checkout remain intact.');
