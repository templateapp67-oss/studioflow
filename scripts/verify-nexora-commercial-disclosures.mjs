import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const pricing = read('src/lib/nexoraPricing.ts');
const landingModel = read('src/lib/nexoraLandingModel.ts');
const landingContent = read('src/lib/nexoraLandingContent.ts');
const decisionProof = read('src/components/nexora-landing/sections/NexoraDecisionProof.tsx');
const surfaces = [
  ['SalonOS pricing', read('src/components/nexora-landing/sections/PricingSection.tsx')],
  ['compact SalonOS plans', read('src/components/nexora-landing/sections/PricingPlansSection.tsx')],
  ['NEXORA pricing grid', read('src/components/nexora-pricing/sections/PricingGrid.tsx')],
  ['plan summary dialog', read('src/components/nexora-landing/sections/PlanSummaryDialog.tsx')],
  ['selection dialog', read('src/components/nexora-pricing/sections/SelectionDialog.tsx')],
];

const expected = [
  { id: 'lite', total: '7990', equivalent: '666' },
  { id: 'grow', total: '14990', equivalent: '1249' },
  { id: 'standard', total: '24990', equivalent: '2083' },
  { id: 'premium', total: '49990', equivalent: '4166' },
];
for (const item of expected) {
  const pattern = new RegExp("id: '" + item.id + "'[^\\n]*annualMonthlyEquivalent: " + item.equivalent + ", annualTotal: " + item.total + ", monthlyPrice: null");
  assert.match(pricing, pattern, `canonical annual amount and equivalent for ${item.id}`);
}
assert.match(pricing, /export type BillingInterval = 'annual'/, 'monthly is not a supported billing interval');
assert.match(pricing, /return value === 'annual'/, 'stale monthly values cannot validate');

assert.match(pricingPage, /PRICING_PLANS/, 'the standalone pricing page imports the canonical annual plan catalog');
assert.match(pricingPage, /billingInterval\s*:\s*'annual'/, 'the standalone pricing page always resumes annual billing');
assert.match(salonLandingPage, /PRICING_PLANS/, 'the SalonOS landing page uses the canonical annual plan catalog');
assert.match(salonLandingPage, /billingInterval: 'annual' as const/, 'the SalonOS landing page hard-locks selected plans to annual');
assert.doesNotMatch(salonLandingPage, /setInterval|interval=\{interval\}/, 'the SalonOS landing page has no stale monthly interval state or toggle');
assert.match(columnHeader, /plan\.annualTotal/, 'comparison columns use the canonical annual total');
assert.match(columnHeader, /plan\.annualMonthlyEquivalent/, 'comparison columns use the canonical monthly comparison equivalent');
assert.match(columnHeader, /per year, GST inclusive/, 'comparison columns disclose the GST-inclusive annual total');

assert.match(landingModel, /canonical annual-only commercial configuration[\s\S]{0,700}PRICING_PLANS/, 'published CMS data cannot replace canonical plan prices');
for (const [label, source] of surfaces) {
  assert.match(source, /annualTotal/, `${label} displays canonical annual totals`);
  assert.match(source, /annualMonthlyEquivalent/, `${label} displays canonical comparison equivalents`);
  assert.match(source, /Razorpay[\s\S]{0,180}salon customer booking deposits|Razorpay[\s\S]{0,180}salon booking deposits/i, `${label} separates booking deposits from NEXORA subscription checkout`);
  assert.match(source, /trial[\s\S]{0,120}setup[- ]fee|setup[- ]fee[\s\S]{0,120}trial/i, `${label} discloses unconfirmed trial and setup-fee terms`);
}
assert.match(landingContent, /79\+.*demo service options.*81 examples/i, 'overview service-count label clearly identifies demo scope');
assert.match(decisionProof, /not live merchant counts, customer counts, active salons, actual bookings or guaranteed results/i, 'demo metrics are not presented as merchant activity or guaranteed bookings');
assert.match(decisionProof, /website templates in the product\/demo catalogue/, 'repeated metrics in the pricing section retain their demo-scope labels');
assert.match(decisionProof, /Product\/demo catalogue scope only\. These figures do not represent live merchants, active salons, customers, actual bookings or guaranteed results/i, 'the repeated pricing metrics carry their own product/demo disclaimer');
assert.match(decisionProof, /each salon.s own sender setup[\s\S]{0,180}approved templates and customer consent/i, 'WhatsApp API setup is per-salon and consent-based');
console.log('PASS: canonical annual pricing, annual-only cadence, subscription-vs-deposit boundaries, unresolved commercial terms, demo-scope proof labels and WhatsApp setup requirements.');
