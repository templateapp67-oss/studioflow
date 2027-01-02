import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { commercialComparisonRows, PRICING_COMPARISON_ROWS } from '../src/lib/nexoraComparisonMatrix.ts';
import { PRICING_PLANS } from '../src/lib/nexoraPricing.ts';
import { FeatureComparisonTable } from '../src/components/nexora-pricing/table/FeatureComparisonTable.tsx';

const labels = PRICING_COMPARISON_ROWS.map(([label]) => label);
assert.equal(labels.length, 28);
assert.equal(new Set(labels).size, labels.length);
assert.ok(PRICING_COMPARISON_ROWS.every((row) => row.length === 6));
const matrix = Object.fromEntries(PRICING_COMPARISON_ROWS.map(([feature, ...plans]) => [feature, plans]));
assert.deepEqual(matrix['Staff Limit'], [1, 4, 8, 15, 'Unlimited']);
assert.deepEqual(matrix['Customer CRM'], ['Not confirmed', 'Not confirmed', 'Included', 'Advanced', 'Advanced']);
assert.deepEqual(matrix['Staff Attendance'], [null, null, 'Not confirmed', 'Included', 'Included']);
assert.deepEqual(matrix['Customer Retention'], [null, null, 'Not confirmed', 'Included', 'Advanced']);
assert.deepEqual(matrix['Multi-Branch Management'], [null, null, null, null, 'Included']);
assert.deepEqual(matrix['Priority Support'], [null, null, null, null, null]);
assert.deepEqual(matrix['Premium Support'], [null, null, null, null, null]);

const html = renderToStaticMarkup(React.createElement(FeatureComparisonTable, { idPrefix: 'verification' }));
assert.match(html, /<table class="nx-compare" data-feature-count="28"/);
assert.deepEqual(
  [...html.matchAll(/id="verification-([^"]+)"/g)].map((match) => match[1]),
  ['free', 'lite', 'grow', 'standard', 'premium'],
);
assert.equal((html.match(/class="nx-compare__cell is-recommended"/g) || []).length, labels.length);
// Let the columnheader's accessible name come from its visible plan, annual
// amount, monthly equivalent and recommended status, without an overriding
// aria-label that suppresses some of those details for screen readers.
for (const plan of PRICING_PLANS) {
  const heading = html.match(new RegExp(`<th[^>]*id="verification-${plan.id}"[^>]*>[\\s\\S]*?<\\/th>`))?.[0];
  assert.ok(heading, `Missing column header for ${plan.name}`);
  assert.doesNotMatch(heading, /aria-label=/, `${plan.name}: native header names all visible billing details`);
  assert.ok(heading.includes(`₹${new Intl.NumberFormat('en-IN').format(plan.annualMonthlyEquivalent)} / month equivalent · GST incl.`), `${plan.name}: equivalent is present in the native header`);
  if (plan.popular) assert.match(heading, /Recommended/);
}
for (const label of ['Free Forever', 'Basic', 'Limited', 'Advanced', 'Not confirmed', 'Unlimited']) {
  assert.ok(html.includes(label), `Missing comparison label: ${label}`);
}
assert.doesNotMatch(html, /Additional Staff Seats|Advanced Inventory Management/);
console.log('PASS: 28 plan features, five plan columns, staff limits, access levels and Standard highlighting.');

const publishedOptions = {
  idPrefix: 'public-verification',
  commercial: { catalog: [], interval: 'annual' },
};
const publicHtml = renderToStaticMarkup(React.createElement(FeatureComparisonTable, publishedOptions));
assert.deepEqual(
  [...publicHtml.matchAll(/id="public-verification-([^"]+)"/g)].map((match) => match[1]),
  ['free', 'marketplace_partner', 'lite', 'grow', 'standard', 'premium'],
);
assert.match(publicHtml, /Coming Soon · planned 10% on eligible bookings/);
assert.match(publicHtml, /Recommended/);
assert.doesNotMatch(publicHtml, /month equivalent/);
const option = { pricePaise: 0, commissionBps: 0, staffSeats: 1, features: {} };
const catalog = [
  { ...option, plan: 'free', period: 'legacy', features: { crm: 'basic' } },
  { ...option, plan: 'marketplace_partner', period: 'partner', commissionBps: 1000, staffSeats: 2, features: { crm: 'basic' } },
  ...['lite', 'grow', 'standard', 'premium'].map((plan, index) => ({
    ...option, plan, period: 'annual', staffSeats: [5, 8, 15, null][index],
    features: { 'white-label-website': index === 0 ? 'limited' : 'included', ...(index === 0 ? { crm: 'basic' } : index === 1 ? { attendance: 'included', retention: 'basic' } : index === 2 ? { branches: 'add-on', 'priority-support': 'included' } : {}) },
  })),
];
const liveMatrix = Object.fromEntries(commercialComparisonRows(catalog, 'annual').map(([feature, ...plans]) => [feature, plans]));
assert.deepEqual(liveMatrix['Customer CRM'], ['Not confirmed', 'Not confirmed', 'Not confirmed', 'Included', 'Advanced', 'Advanced']);
assert.deepEqual(liveMatrix['Staff Attendance'], [null, null, null, 'Not confirmed', 'Included', 'Included']);
assert.deepEqual(liveMatrix['Customer Retention'], [null, null, null, 'Not confirmed', 'Included', 'Advanced']);
assert.deepEqual(liveMatrix['Multi-Branch Management'], [null, null, null, null, null, 'Included']);
assert.deepEqual(liveMatrix['Priority Support'], [null, null, null, null, null, null]);
assert.deepEqual(liveMatrix['Staff Limit'], [1, 2, 5, 8, 15, 'Unlimited']);
assert.deepEqual(liveMatrix['White-Label Website'], [null, null, 'Limited', 'Included', 'Included', 'Included']);
console.log('PASS: six public pricing options and catalogue-driven feature access.');
