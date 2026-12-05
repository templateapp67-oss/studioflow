import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PRICING_COMPARISON_ROWS } from '../src/lib/nexoraComparisonMatrix.ts';
import { FeatureComparisonTable } from '../src/components/nexora-pricing/table/FeatureComparisonTable.tsx';

const labels = PRICING_COMPARISON_ROWS.map(([label]) => label);
assert.equal(labels.length, 27);
assert.equal(new Set(labels).size, labels.length);
assert.ok(PRICING_COMPARISON_ROWS.every((row) => row.length === 6));
const matrix = Object.fromEntries(PRICING_COMPARISON_ROWS.map(([feature, ...plans]) => [feature, plans]));
assert.deepEqual(matrix['Staff Limit'], [1, 4, 8, 15, 'Unlimited']);
assert.deepEqual(matrix['Customer CRM'], ['Basic', 'Basic', 'Included', 'Advanced', 'Advanced']);
assert.deepEqual(matrix['Multi-Branch Management'], [null, null, null, 'Add-on', 'Included']);
assert.deepEqual(matrix['Priority Support'], [null, null, null, 'Included', 'Included']);

const html = renderToStaticMarkup(React.createElement(FeatureComparisonTable, { idPrefix: 'verification' }));
assert.match(html, /<table class="nx-compare" data-feature-count="27"/);
assert.deepEqual(
  [...html.matchAll(/id="verification-([^"]+)"/g)].map((match) => match[1]),
  ['free', 'lite', 'grow', 'standard', 'premium'],
);
assert.equal((html.match(/class="nx-compare__cell is-recommended"/g) || []).length, labels.length);
for (const label of ['Free Forever', 'Basic', 'Limited', 'Advanced', 'Add-on', 'Unlimited']) {
  assert.ok(html.includes(label), `Missing comparison label: ${label}`);
}
assert.doesNotMatch(html, /Additional Staff Seats|Advanced Inventory Management/);
console.log('PASS: 27 plan features, five plan columns, staff limits, access levels and Standard highlighting.');
