import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { calculateNexoraCosts, isCommercialOption, paidOptions } from '../src/lib/nexoraWhy.ts';

const migration = (name) => readFileSync('supabase/migrations/' + name, 'utf8');
const seed = migration('20261203093000_studioflow_subscription_manual_backfill.sql');
const planSeed = seed.match(/INSERT INTO studioflow_commercial\.plan_versions[^;]+;/i)?.[0];
assert.ok(planSeed);
const access = migration('20261204121000_nexora_plan_access.sql').match(/create function studioflow_commercial\.plan_access[\s\S]*?\$\$;/)?.[0];
assert.ok(access);

const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema studioflow_commercial;
    create table studioflow_commercial.plan_versions (
      id uuid primary key default gen_random_uuid(), plan_key text not null, version integer not null,
      billing_period text not null, catalogue_plan_id uuid, currency text, price_paise bigint,
      entitlements jsonb, created_at timestamptz default now(),
      unique (plan_key, version, billing_period)
    );
  `);
  await db.exec(planSeed);
  const freeSeed = migration('20261203111354_studioflow_free_forever_plan_fallback.sql').match(/insert into studioflow_commercial\.plan_versions[^;]+;/i)?.[0];
  const partnerSeed = migration('20261204120000_marketplace_partner_applications.sql').match(/insert into studioflow_commercial\.plan_versions[^;]+;/i)?.[0];
  assert.ok(freeSeed && partnerSeed);
  await db.exec(freeSeed);
  await db.exec(partnerSeed);
  await db.exec(access);
  await db.exec(migration('20261204140000_nexora_public_commercial_catalog.sql'));

  await db.exec('set role anon');
  const { rows: [{ catalog }] } = await db.query('select public.studioflow_public_commercial_catalog() as catalog');
  assert.equal(catalog.length, 10);
  assert.ok(catalog.every(isCommercialOption));
  assert.deepEqual(Object.keys(catalog[0]).sort(), ['commissionBps', 'features', 'period', 'plan', 'pricePaise', 'staffSeats']);
  assert.deepEqual(paidOptions(catalog, 'monthly').map(({ pricePaise, staffSeats, commissionBps }) => [pricePaise, staffSeats, commissionBps]), [
    [83_229, 4, 0], [166_556, 8, 0], [297_500, 15, 0], [694_306, null, 0],
  ]);
  assert.deepEqual(paidOptions(catalog, 'annual').map(({ pricePaise }) => pricePaise), [799_000, 1_499_000, 2_499_000, 4_999_000]);
  assert.equal(catalog.find(({ plan }) => plan === 'free').staffSeats, 1);
  assert.equal(catalog.find(({ plan }) => plan === 'marketplace_partner').commissionBps, 1000);
  assert.equal(catalog.find(({ plan }) => plan === 'standard').features['whatsapp-api'], 'included');
  await assert.rejects(db.query('select * from studioflow_commercial.plan_versions'), /permission denied/);
  await db.exec('reset role');

  await db.exec(`
    insert into studioflow_commercial.plan_versions (plan_key, version, billing_period, currency, price_paise, entitlements)
    values ('standard', 2, 'annual', 'INR', 2500000, '{"commission_bps":0}'),
           ('standard', 3, 'annual', 'INR', 2600000, '{"commission_bps":1000}');
  `);
  await db.exec('set role authenticated');
  const { rows: [{ catalog: updated }] } = await db.query('select public.studioflow_public_commercial_catalog() as catalog');
  assert.equal(paidOptions(updated, 'annual').find(({ plan }) => plan === 'standard').pricePaise, 2_500_000);
} finally {
  await db.close();
}

assert.deepEqual(calculateNexoraCosts(5_000_000, 2_499_000, 'annual', 1000), {
  commission: 500_000, subscriptionMonthly: 208_250, subscriptionAnnual: 2_499_000,
  monthlyDifference: 291_750, annualDifference: 3_501_000, breakEven: 2_082_500,
});
assert.equal(calculateNexoraCosts(0, 297_500, 'monthly', 1000).annualDifference, -3_570_000);
assert.equal(calculateNexoraCosts(2_975_000, 297_500, 'monthly', 1000).monthlyDifference, 0);
console.log('PASS: public commercial catalogue, plan version selection, privacy, entitlements and calculator.');
