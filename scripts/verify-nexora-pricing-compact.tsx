import React from 'react';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import TestRenderer, { act } from 'react-test-renderer';
import { NexoraPricingLandingPage } from '../src/components/nexora-landing/NexoraPricingLandingPage';
import { NexoraSalonLandingPage } from '../src/components/nexora-landing/NexoraSalonLandingPage';
import { LandingContentProvider } from '../src/components/nexora-landing/LandingContentProvider';
import { OwnerPlanBilling } from '../src/components/OwnerPlanBilling';
import { PricingPlansSection } from '../src/components/nexora-landing/sections/PricingPlansSection';
import { FEATURE_PLAN_ENTITLEMENTS, PRICING_PLANS, type BillingInterval } from '../src/lib/nexoraPricing';
import { PRICING_COMPARISON_ROWS } from '../src/lib/nexoraComparisonMatrix';

// Keep React's test renderer separate from the server renderer.
if (process.argv[2] === 'interaction') {
  let selected = '';
  let selectedInterval: BillingInterval = 'annual';
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: TestRenderer.ReactTestRenderer;
  const pricingTree = () => (
    <LandingContentProvider><PricingPlansSection interval={selectedInterval} onIntervalChange={value => { selectedInterval = value; }} onSelect={plan => { selected = plan.id; }} /></LandingContentProvider>
  );
  await act(async () => {
    renderer = TestRenderer.create(pricingTree());
  });
  const chooseInterval = async (interval: BillingInterval) => {
    await act(async () => {
      const button = renderer!.root.findAllByType('button')[interval === 'monthly' ? 0 : 1];
      button.props.onClick();
      renderer!.update(pricingTree());
    });
  };
  await chooseInterval('monthly');
  assert.equal(selectedInterval, 'monthly', 'Monthly can be selected from Yearly');
  await chooseInterval('annual');
  assert.equal(selectedInterval, 'monthly', 'A rapid second selection is ignored during the squash transition');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 275)); });
  await chooseInterval('annual');
  assert.equal(selectedInterval, 'annual', 'Yearly can be selected after the transition settles');
  await chooseInterval('monthly');
  assert.equal(selectedInterval, 'annual', 'A rapid reverse selection is ignored during the squash transition');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 275)); });
  await chooseInterval('monthly');
  assert.equal(selectedInterval, 'monthly', 'Monthly can be selected again after Yearly settles');

  const buttons = renderer!.root.findAllByType('button').slice(2);
  assert.equal(buttons.length, 4, 'Only the four existing plan-selection buttons are rendered');
  for (const [index, plan] of PRICING_PLANS.entries()) {
    await act(async () => { buttons[index].props.onClick(); });
    assert.equal(selected, plan.id);
  }
  await act(async () => { renderer!.unmount(); });
  process.exit(0);
}

const html = renderToStaticMarkup(<NexoraPricingLandingPage />);
const salonHtml = renderToStaticMarkup(<NexoraSalonLandingPage />);
for (const banned of ['Start with the essentials and upgrade as your business grows.', 'Confirmed plan highlights', 'Billing period', 'Annual plans are billed once for the full year', 'Compare every feature', 'sl-plan__includes', 'sl-plan__positioning', 'sl-billing__text']) {
  assert.ok(!html.toLowerCase().includes(banned.toLowerCase()), `Unwanted pricing element: ${banned}`);
}
const pricing = html.slice(html.indexOf('<section class="sl-section sl-compact-pricing"'), html.indexOf('<section class="sl-section sl-section--soft" id="comparison"'));
assert.ok(pricing.includes('Yearly plans are billed in one payment') && pricing.includes('prices include GST'));
assert.ok(pricing.includes('0% Nexora booking commission'), 'paid subscription plans retain 0% Nexora booking commission');
assert.match(pricing, /aria-pressed="true"[^>]*>Yearly<\/button>/);
assert.ok(!pricing.includes('sl-compact-pricing__terms'));
assert.ok(!/<ul\b|<li\b|sl-eyebrow|sl-billing/.test(pricing));
const cards = [...pricing.matchAll(/<article class="sl-compact-card[^>]*>[\s\S]*?<\/article>/g)].map(x => x[0]);
assert.equal(cards.length, 4);
assert.doesNotMatch(pricing, /<table\b|Annual plan savings/);
const yearlyDetails = [
  ['9,987.48', '7,990', '1,997.48', 20, '666'],
  ['19,986.72', '14,990', '4,996.72', 25, '1,249'],
  ['35,700', '24,990', '10,710', 30, '2,083'],
  ['83,316.72', '49,990', '33,326.72', 40, '4,166'],
];
for (const [i, card] of cards.entries()) {
  assert.ok(card.includes(`>${PRICING_PLANS[i].name}</h2>`));
  assert.ok(card.includes('Checking subscription…'), 'SSR must withhold purchase CTAs until the owner billing snapshot is verified');
  assert.match(card, /<button[^>]*disabled=""/, 'Initial SSR purchase CTA must remain disabled while subscription status is loading');
  assert.ok(!card.includes('with Razorpay'), 'Razorpay purchase CTA is not exposed before subscription verification');
  assert.ok(card.includes('Billed annually · one payment per year'));
  assert.ok(card.includes('GST inclusive') && card.includes('/mo equivalent'));
  assert.ok(!/<ul\b|<li\b|nx-compare|highlights/i.test(card));
  assert.equal((card.match(/<button\b/g) || []).length, 1);
  const [original, annual, saving, discount, equivalent] = yearlyDetails[i];
  assert.ok(card.includes(`<s>₹${original}</s>`));
  assert.ok(card.includes(`₹${annual} <small>/year</small>`));
  assert.ok(card.includes(`SAVE ${discount}%`));
  assert.ok(card.includes(`Save ₹${saving} · ${discount}% OFF`));
  assert.ok(card.includes(`₹${equivalent}/mo equivalent`));
  assert.ok(!card.includes(`Pay ₹${annual} with Razorpay`), 'Initial SSR markup must not expose an active purchase CTA before subscription verification');
}
assert.ok(cards[2].includes('Recommended') && cards[2].includes('is-recommended'));
const annualReadyHtml = renderToStaticMarkup(
  <LandingContentProvider><PricingPlansSection interval="annual" onIntervalChange={() => {}} onSelect={() => {}} subscriptionStatusLoading={false} /></LandingContentProvider>,
);
for (const amount of ['7,990', '14,990', '24,990', '49,990']) {
  assert.ok(annualReadyHtml.includes(`Pay ₹${amount} with Razorpay`), `Verified annual CTA carries the ₹${amount} total`);
}
const salonPricingStart = salonHtml.indexOf('<section class="sl-section sl-compact-pricing"');
assert.ok(salonPricingStart >= 0, 'SalonOS renders the same compact pricing component');
const salonPricingEnd = salonHtml.indexOf('</section>', salonPricingStart) + '</section>'.length;
const salonPricing = salonHtml.slice(salonPricingStart, salonPricingEnd);
const salonCards = [...salonPricing.matchAll(/<article class="sl-compact-card[^>]*>[\s\S]*?<\/article>/g)].map(x => x[0]);
const normalizePricingCtaState = (items: string[]) => items.map(card =>
  card.replace(/<button\b[^>]*>[\s\S]*?<\/button>/, '<button data-pricing-cta-state />'),
);
assert.deepEqual(
  normalizePricingCtaState(salonCards),
  normalizePricingCtaState(cards),
  'SalonOS and /pricing retain identical plan card content while allowing route-specific checkout safety states',
);
assert.match(salonPricing, /aria-pressed="true"[^>]*>Yearly<\/button>/, 'SalonOS defaults to Yearly');
assert.ok(salonPricing.includes('>Monthly</button>'), 'SalonOS exposes the Monthly toggle');
assert.ok(!/monthly subscription billing and online .*not available/i.test(salonHtml), 'No obsolete monthly-unavailable disclosure remains');

const tableStart = html.indexOf('<table class="nx-compare"');
const table = html.slice(tableStart, html.indexOf('</table>', tableStart) + 8);
assert.equal((table.match(/class="nx-compare__row"/g) || []).length, PRICING_COMPARISON_ROWS.length);
assert.equal((table.match(/class="nx-compare__cell is-recommended"/g) || []).length, PRICING_COMPARISON_ROWS.length);
for (const label of ['Free Forever', '14-day Standard trial', 'Nexora Marketplace Partner', '₹900', 'Continue with Free Forever', 'Start 14-day Standard trial', 'Coming Soon']) {
  assert.ok(html.includes(label), `Missing entry-plan copy: ${label}`);
}
const partnerCard = html.match(/<article[^>]*id="entry-marketplace_partner"[^>]*>[\s\S]*?<\/article>/)?.[0];
assert.ok(partnerCard, 'Marketplace Partner card is rendered');
assert.match(partnerCard, /<button[^>]*disabled=""[^>]*>Coming Soon<\/button>/);
assert.doesNotMatch(partnerCard, /Apply for Marketplace Partner/);
assert.match(partnerCard, /<input[^>]*type="checkbox"[^>]*required|<input[^>]*required[^>]*type="checkbox"/);
assert.match(partnerCard, /<button[^>]*disabled=""[^>]*>Request partner review<\/button>/);
assert.match(partnerCard, /10:00 PM India Standard Time/);
assert.match(partnerCard, /collects the remaining ₹750 directly/);
assert.match(partnerCard, /href="https:\/\/nexorasalonos\.tawk\.help\/"[^>]*>Create a support ticket/);

for (const [featureId, entitlement] of Object.entries(FEATURE_PLAN_ENTITLEMENTS)) {
  // Approved catalogue labels and exact matrix are checked in the shared table suite.
  assert.ok(PRICING_PLANS.every(plan => entitlement[plan.id] === 'included' || entitlement[plan.id] === 'excluded'), featureId);
}
assert.ok(table.includes('lucide-circle-check') && table.includes('lucide-circle-x'));
const css = readFileSync('src/components/nexora-pricing/table/comparisonTable.css', 'utf8');
for (const token of ['#00c853', '#ff3030', '#ffe9ea', '#eaeaea']) assert.ok(css.includes(token));
assert.ok(css.includes('.nx-compare tbody .nx-cat__cell') && css.includes('linear-gradient'));

const source = readFileSync('src/components/nexora-landing/NexoraPricingLandingPage.tsx', 'utf8');
const pricingPlansSource = readFileSync('src/components/nexora-landing/sections/PricingPlansSection.tsx', 'utf8');
const rubberSegmentSource = readFileSync('src/components/RubberSegment.tsx', 'utf8');
const pricingStyles = readFileSync('src/components/nexora-landing/nexoraCommercePricing.css', 'utf8');
assert.ok(pricingPlansSource.includes('selectionLockMs={260}'), 'the pricing selector uses a 260ms selection lock during its indicator spring');
assert.ok(rubberSegmentSource.includes('selectionLockMs?: number') && rubberSegmentSource.includes('selectionLock.current'), 'the shared segmented control supports an opt-in repeat-selection lock');
assert.ok(pricingStyles.includes('transition: transform 260ms cubic-bezier'));
assert.ok(pricingStyles.includes('@keyframes nx-pricing-toggle-squash'));
assert.ok(pricingStyles.includes('@media (prefers-reduced-motion: reduce)') && pricingStyles.includes('nx-pricing-segment .nx-rubber-thumb span') && pricingStyles.includes('animation: none'));
assert.ok(pricingStyles.includes('@media (max-width: 520px)') && pricingStyles.includes('max-width: min(280px, 100%)'));
assert.ok(pricingStyles.includes('--nx-rs-thumb: var(--nc-primary)'), 'the active pill uses the NEXORA royal-purple token');
for (const term of ['supabase.auth.getSession()', 'savePendingPricingSelection(selection)', 'pricingAuthPath(selection)', 'setAutoStartCheckout(true)']) assert.ok(source.includes(term));
assert.match(source, /<OwnerPlanBilling\s+planId=\{selected\.id\}\s+interval=\{interval\}/, 'the direct checkout passes the selected plan and billing interval');
assert.match(source, /setAutoStartCheckout=\{setAutoStartCheckout\}/, 'the checkout child receives the auto-start state setter');
assert.match(source, /setShowPostPaymentConfirmation=\{setShowPostPaymentConfirmation\}/, 'the checkout child receives the confirmation state setter');

const monthlyHtml = renderToStaticMarkup(
  <LandingContentProvider><PricingPlansSection interval="monthly" onIntervalChange={() => {}} onSelect={() => {}} /></LandingContentProvider>,
);
assert.doesNotMatch(monthlyHtml, /<s>|Monthly × 12|SAVE \d+%|\/mo equivalent/);
for (const amount of ['832.29', '1,665.56', '2,975', '6,943.06']) {
  assert.ok(monthlyHtml.includes(`₹${amount} <small>/month</small>`));
  assert.ok(monthlyHtml.includes(`Pay ₹${amount} with Razorpay`), `Monthly CTA matches ₹${amount}`);
}
assert.ok(monthlyHtml.includes('Billed monthly'), 'Monthly billing is explicitly labelled');

const checkout = renderToStaticMarkup(<OwnerPlanBilling planId="standard" interval="monthly" onBack={() => {}} />);
assert.ok(checkout.includes('Standard plan checkout') && checkout.includes('₹2,975 / month'));
assert.match(checkout, /aria-label="Order summary"[\s\S]*?Standard · Monthly[\s\S]*?₹2,975[\s\S]*?GST inclusive/);
assert.match(checkout, /<button[^>]*disabled=""[^>]*>Pay ₹2,975 with Razorpay<\/button>/);
const annualCheckout = renderToStaticMarkup(<OwnerPlanBilling planId="standard" interval="annual" onBack={() => {}} />);
assert.ok(annualCheckout.includes('Standard plan checkout') && annualCheckout.includes('₹24,990 / year'));
assert.ok(annualCheckout.includes('Standard · Yearly') && annualCheckout.includes('₹24,990') && annualCheckout.includes('GST inclusive'), 'yearly interval and total reach the Razorpay order summary');
console.log('PASS: compact pricing, feature comparison, billing intervals, direct checkout and registration hand-off.');
