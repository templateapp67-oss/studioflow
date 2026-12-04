import React from 'react';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import TestRenderer, { act } from 'react-test-renderer';
import { NexoraPricingLandingPage } from '../src/components/nexora-landing/NexoraPricingLandingPage';
import { LandingContentProvider } from '../src/components/nexora-landing/LandingContentProvider';
import { OwnerPlanBilling } from '../src/components/OwnerPlanBilling';
import { PricingPlansSection } from '../src/components/nexora-landing/sections/PricingPlansSection';
import { FEATURE_PLAN_ENTITLEMENTS, getAnnualSavings, PRICING_PLANS } from '../src/lib/nexoraPricing';
import { NEXORA_COMPARISON_MATRIX } from '../src/lib/nexoraComparisonMatrix';

const html = renderToStaticMarkup(<NexoraPricingLandingPage />);
for (const banned of ['Start with the essentials and upgrade as your business grows.', 'Confirmed plan highlights', 'Billing period', 'Annual plans are billed once for the full year', 'Compare every feature', 'sl-plan__includes', 'sl-plan__positioning', 'sl-billing__text']) {
  assert.ok(!html.toLowerCase().includes(banned.toLowerCase()), `Unwanted pricing element: ${banned}`);
}
const pricing = html.slice(html.indexOf('<section class="sl-section sl-compact-pricing"'), html.indexOf('<section class="sl-section sl-section--soft" id="comparison"'));
assert.ok(pricing.includes('Yearly plans are billed in one payment') && pricing.includes('prices include GST'));
assert.match(pricing, /aria-pressed="true"[^>]*>Yearly<\/button>/);
assert.ok(!pricing.includes('sl-compact-pricing__terms'));
assert.ok(!/<ul\b|<li\b|sl-eyebrow|sl-billing/.test(pricing));
const cards = [...pricing.matchAll(/<article class="sl-compact-card[^>]*>[\s\S]*?<\/article>/g)].map(x => x[0]);
assert.equal(cards.length, 4);
for (const [i, card] of cards.entries()) {
  assert.ok(card.includes(`>${PRICING_PLANS[i].name}</h2>`));
  assert.ok(card.includes('with Razorpay'));
  assert.ok(card.includes('Billed annually · one payment per year'));
  assert.ok(card.includes('GST inclusive') && card.includes('/mo equivalent'));
  assert.ok(!/<ul\b|<li\b|nx-compare|highlights/i.test(card));
  assert.equal((card.match(/<button\b/g) || []).length, 1);
  assert.equal((card.match(/<p\b/g) || []).length, 5);
  const saving = getAnnualSavings(PRICING_PLANS[i].id);
  const formattedSaving = new Intl.NumberFormat('en-IN').format(saving.savingsPaise / 100);
  assert.ok(card.includes(`Save ₹${formattedSaving} annually · ${saving.discountPercent}% OFF vs monthly × 12`), `${PRICING_PLANS[i].name} card shows its exact annual saving`);
}
assert.ok(cards[2].includes('Recommended') && cards[2].includes('is-recommended'));
const savingsTableStart = pricing.indexOf('<table>');
const savingsTableEnd = pricing.indexOf('</table>', savingsTableStart) + '</table>'.length;
const savingsTable = pricing.slice(savingsTableStart, savingsTableEnd);
const renderedSavingsRows = [...savingsTable.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].slice(1).map(match =>
  match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
);
const formatSavingsNumber = (value: number) => new Intl.NumberFormat('en-IN').format(value);
const expectedSavingsRows = PRICING_PLANS.map(plan => {
  const saving = getAnnualSavings(plan.id);
  return `${plan.name} ₹${formatSavingsNumber(saving.monthlyTotalPaise / 100)} ₹${formatSavingsNumber(saving.annualPricePaise / 100)} ₹${formatSavingsNumber(saving.savingsPaise / 100)} ${saving.discountPercent}% OFF`;
});
assert.deepEqual(renderedSavingsRows, expectedSavingsRows, 'The live /pricing savings table renders exact rows for Lite, Grow, Standard and Premium');
const tableStart = html.indexOf('<table class="nx-compare"');
const table = html.slice(tableStart, html.indexOf('</table>', tableStart) + 8);
const categories = [...table.matchAll(/data-category="([^"]+)"/g)].map(x => x[1]);
assert.deepEqual(categories, NEXORA_COMPARISON_MATRIX.map(category => category.id));
assert.equal((table.match(/data-feature-id=/g) || []).length, 87);
assert.equal((table.match(/class="nx-compare__cell is-recommended"/g) || []).length, 87);
for (const [featureId, entitlement] of Object.entries(FEATURE_PLAN_ENTITLEMENTS)) {
  // Approved catalogue labels and exact matrix are checked in the shared table suite.
  assert.ok(PRICING_PLANS.every(plan => entitlement[plan.id] === 'included' || entitlement[plan.id] === 'excluded'), featureId);
}
assert.ok(table.includes('lucide-circle-check') && table.includes('lucide-circle-x'));
const css = readFileSync('src/components/nexora-pricing/table/comparisonTable.css', 'utf8');
for (const token of ['#00c853', '#ff3030', '#ffe9ea', '#eaeaea']) assert.ok(css.includes(token));
assert.ok(css.includes('.nx-compare tbody .nx-cat__cell') && css.includes('linear-gradient'));

let selected = '';
let selectedInterval = '';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let renderer: TestRenderer.ReactTestRenderer;
await act(async () => {
  renderer = TestRenderer.create(
    <LandingContentProvider><PricingPlansSection interval="annual" onIntervalChange={value => { selectedInterval = value; }} onSelect={plan => { selected = plan.id; }} /></LandingContentProvider>,
  );
});
const allButtons = renderer!.root.findAllByType('button');
const [monthly, yearly, ...buttons] = allButtons;
await act(async () => { monthly.props.onClick(); });
assert.equal(selectedInterval, 'monthly');
await act(async () => { yearly.props.onClick(); });
assert.equal(selectedInterval, 'annual');
assert.equal(buttons.length, 4, 'Only plan-selection buttons are rendered');
for (const [index, plan] of PRICING_PLANS.entries()) {
  await act(async () => { buttons[index].props.onClick(); });
  assert.equal(selected, plan.id);
}
await act(async () => { renderer!.unmount(); });
const source = readFileSync('src/components/nexora-landing/NexoraPricingLandingPage.tsx', 'utf8');
for (const term of ['supabase.auth.getSession()', 'savePendingPricingSelection(selection)', 'pricingAuthPath(selection)', '<OwnerPlanBilling planId={selected.id} interval={interval}', 'setAutoStartCheckout(true)']) assert.ok(source.includes(term));

const monthlyHtml = renderToStaticMarkup(
  <LandingContentProvider><PricingPlansSection interval="monthly" onIntervalChange={() => {}} onSelect={() => {}} /></LandingContentProvider>,
);
for (const amount of ['832.29', '1,665.56', '2,975', '6,943.06']) {
  assert.ok(monthlyHtml.includes(`₹${amount} <small>/month</small>`));
}

const checkout = renderToStaticMarkup(<OwnerPlanBilling planId="standard" interval="monthly" onBack={() => {}} />);
assert.ok(checkout.includes('Standard plan checkout') && checkout.includes('₹2,975 / month'));
assert.match(checkout, /<button[^>]*disabled=""[^>]*>Pay ₹2,975 with Razorpay<\/button>/);
console.log('PASS: compact pricing, feature comparison, billing intervals, direct checkout and registration hand-off.');
