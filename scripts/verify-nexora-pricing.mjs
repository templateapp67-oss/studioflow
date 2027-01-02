import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const bundled = await build({
  entryPoints: ['src/lib/nexoraPricing.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const dataUrl = `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`;
const pricing = await import(dataUrl);

assert.deepEqual(
  pricing.PRICING_PLANS.map(({ id, monthlyPrice, annualTotal }) => [id, monthlyPrice, annualTotal]),
  [['lite', 832.29, 7990], ['grow', 1665.56, 14990], ['standard', 2975, 24990], ['premium', 6943.06, 49990]],
  'Approved INR monthly and annual totals remain exact',
);
assert.equal(pricing.TRIAL_POLICY.days, 14);
assert.equal(pricing.TRIAL_POLICY.planId, 'standard');
assert.deepEqual(pricing.TRIAL_POLICY.planIds, ['standard'], 'Only Standard is eligible for the approved 14-day trial');
assert.deepEqual(pricing.ENTRY_PLANS.map(plan => plan.id), ['free']);
assert.equal(pricing.SUBSCRIPTION_COMMISSION_BPS, 0);
assert.equal(pricing.MARKETPLACE_COMMISSION_MODEL.commissionBps, 1000);
assert.ok(!pricing.PRICING_PLANS.some(plan => plan.id === pricing.MARKETPLACE_COMMISSION_MODEL.id));
assert.ok(pricing.ENTRY_PLANS.every(plan => !('commissionBps' in plan)));
for (const plan of pricing.PRICING_PLANS) assert.equal(Math.round(plan.monthlyPrice * 100), pricing.PLAN_PRICE_PAISE[plan.id].monthly);
assert.equal(pricing.PRICING_PLANS.find(plan => plan.popular)?.id, 'standard');
assert.ok(pricing.PRICING_PLANS.every(plan => plan.annualMonthlyEquivalent === Math.round(plan.annualTotal / 12)));
assert.deepEqual(
  pricing.FEATURE_CATEGORIES.map(category => category.id),
  ['presence', 'customers', 'billing', 'staff', 'automation', 'inventory', 'analytics', 'business'],
);
assert.ok(pricing.FEATURE_CATEGORIES.reduce((count, category) => count + category.items.length, 0) >= 64);
for (const featureId of ['whatsapp-api', 'attendance', 'advanced-salon-management']) {
  assert.equal(pricing.FEATURE_PLAN_ENTITLEMENTS[featureId].standard, 'included', `${featureId} stays an approved Standard inclusion`);
}
// Every published cell must be an approved binary state. `review` remains a valid
// internal value in the type, but it may never reach a customer-facing table.
assert.ok(Object.entries(pricing.FEATURE_PLAN_ENTITLEMENTS).every(([, plans]) =>
  ['lite', 'grow', 'standard', 'premium'].every(planId => plans[planId] === 'included' || plans[planId] === 'excluded'),
), 'Every feature-plan assignment is an approved binary entitlement (no unresolved `review` cell)');
assert.deepEqual(
  pricing.PUBLISHED_COMPARISON_FEATURE_IDS.slice().sort(),
  pricing.FEATURE_CATEGORIES.flatMap(category => category.items.map(item => item.id)).sort(),
  'Every catalogued feature is publishable because every row is approved',
);
const whatsAppAddOn = pricing.PRICING_ADD_ONS.find(addOn => addOn.id === 'wa-api');
assert.deepEqual(whatsAppAddOn.includedPlanIds, ['standard', 'premium'], 'Do not charge twice where a plan already includes WhatsApp API');
assert.ok(
  pricing.PRICING_ADD_ONS.filter(addOn => addOn.includedPlanIds.length).every(addOn => addOn.id === 'wa-api'),
  'Only approved add-on bundling is published',
);
assert.ok(pricing.PRICING_ADD_ONS.every(addOn => addOn.price === null && addOn.availability === 'unconfigured'));
assert.equal(pricing.PRICING_FAQS.length, 22);
const staffFaq = pricing.PRICING_FAQS.find(([question]) => question === 'How many staff seats are included?')?.[1];
assert.ok(staffFaq, 'Pricing explains active team seats');
for (const label of ['Free Forever 1', 'Lite 4', 'Grow 8', 'Standard 15', 'Premium Unlimited']) {
  assert.ok(staffFaq.includes(label), `Pricing FAQ states the approved team capacity: ${label}`);
}
assert.match(staffFaq, /include the salon owner/);
assert.match(staffFaq, /Additional-seat add-ons are not currently available/);
assert.doesNotMatch(staffFaq, /single-operator|numeric seat limit/i, 'Do not confuse feature access with seat count');


const storage = new Map();
globalThis.sessionStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key),
};
const selection = { planId: 'grow', billingInterval: 'annual', savedAt: Date.now() };
pricing.savePendingPricingSelection(selection);
assert.deepEqual(pricing.readPendingPricingSelection(), selection);
assert.equal(pricing.pricingAuthPath(selection), '/login?auth=signup&pricing_plan=grow&billing_interval=annual');
assert.equal(pricing.pricingResumePath(selection), '/pricing?resume_plan=grow&billing_interval=annual');
storage.set(pricing.PENDING_PRICING_SELECTION_KEY, JSON.stringify({ ...selection, savedAt: Date.now() - 31 * 60 * 1000 }));
assert.equal(pricing.readPendingPricingSelection(), null, 'Expired pending selections are discarded');
pricing.clearPendingPricingSelection();
assert.equal(storage.has(pricing.PENDING_PRICING_SELECTION_KEY), false);

const page = readFileSync('src/components/PricingPage.tsx', 'utf8');
const hero = readFileSync('src/components/nexora-pricing/sections/Hero.tsx', 'utf8');
const pricingGrid = readFileSync('src/components/nexora-pricing/sections/PricingGrid.tsx', 'utf8');
const selectionDialog = readFileSync('src/components/nexora-pricing/sections/SelectionDialog.tsx', 'utf8');
const authPage = readFileSync('src/components/AuthPage.tsx', 'utf8');
const landingPage = readFileSync('src/components/nexora-landing/NexoraSalonLandingPage.tsx', 'utf8');
const appRouter = readFileSync('src/AppRouter.tsx', 'utf8');
const landingContent = readFileSync('src/lib/nexoraLandingContent.ts', 'utf8');
const sitemap = readFileSync('server/sitemap.ts', 'utf8');
const subscriptionCatalogueMigration = readFileSync('supabase/migrations/20261203093000_studioflow_subscription_manual_backfill.sql', 'utf8');
const ownerBillingSource = readFileSync('src/components/OwnerPlanBilling.tsx', 'utf8');
const styles = readFileSync('src/components/pricingPage.css', 'utf8');
const comparisonStyles = readFileSync('src/components/nexora-pricing/table/comparisonTable.css', 'utf8');
const comparisonTable = readFileSync('src/components/nexora-pricing/table/FeatureComparisonTable.tsx', 'utf8');
const featureStatus = readFileSync('src/components/nexora-pricing/table/FeatureStatus.tsx', 'utf8');
const featureInfoTooltip = readFileSync('src/components/nexora-pricing/table/FeatureInfoTooltip.tsx', 'utf8');
const featureMatrix = readFileSync('src/components/nexora-pricing/sections/FeatureMatrix.tsx', 'utf8');
const entitlementsSource = readFileSync('src/lib/nexoraPlanEntitlements.ts', 'utf8');
const demoProvider = readFileSync('src/components/nexora-pricing/DemoProvider.tsx', 'utf8');
const demoCta = readFileSync('src/components/nexora-pricing/CtaButton.tsx', 'utf8');
const server = readFileSync('server.ts', 'utf8');
const demoLeadHandler = readFileSync('server/nexoraDemoLead.ts', 'utf8');
const content = readFileSync('src/lib/nexoraPricing.ts', 'utf8');
assert.ok(page.includes("supabase.auth.getSession()"), 'Plan selection checks the current authentication session');
assert.ok(hero.includes('aria-pressed={activeView===view}') && hero.includes('onClick={()=>setActiveView(view)}'), 'Dashboard preview section controls are keyboard-operable interactive buttons');
assert.ok(hero.includes('no live salon data') && hero.includes('No live business data'), 'Illustrative preview does not imply real customer or sales metrics');
assert.ok(
  selectionDialog.includes('No subscription payment is taken here.') &&
  selectionDialog.includes('does not collect consent, create a mandate, or activate a paid plan') &&
  selectionDialog.includes('requires approved mandate policies, verified Razorpay Test Mode plan mappings, and a configured server-backed consent flow'),
  'Pricing preview cannot imply payment success, mandate creation, or recorded consent',
);
assert.match(selectionDialog, /<RecurringPlanPreview plan=\{plan\} interval=\{interval\} \/>/,
  'Public pricing preview does not receive a mandate authorization handler');
const annualGstDisclosure = pricing.PRICING_FAQS.some(([question, answer]) =>
  question === 'How does annual billing work?' && answer.includes('include GST'),
);
const monthlyGstDisclosure = pricing.PRICING_FAQS.some(([question, answer]) =>
  question === 'Is there a monthly billing option?' && answer.includes('GST-inclusive'),
);
assert.ok(
  pricingGrid.includes('Prices include GST and are billed once for the full year') && annualGstDisclosure && monthlyGstDisclosure,
  'Approved monthly and annual prices communicate GST inclusion',
);
assert.ok(!page.includes("invoke('studioflow-payments'"), 'Subscription selection must not reuse salon booking-deposit checkout');
assert.ok(authPage.includes('pricingReturnPath') && authPage.includes('location.assign(pricingReturnPath)'), 'Authentication returns to the selected pricing summary');
assert.ok(page.includes('<DemoProvider>') && page.includes('<DemoSection/>') && page.includes('<FAQ/>') && page.includes('<PricingFooter/>'), 'Pricing page composes separate sections through the current Vite/React app');
const sectionSequence = ['<PriceHeader/>', '<Hero ', '<PricingGrid ', '<FeatureMatrix/>', '<AddOns/>', '<Benefits/>', '<DemoSection/>', '<FAQ/>', '<FinalCTA ', '<PricingFooter/>'];
const sectionPositions = sectionSequence.map(section => page.indexOf(section));
assert.ok(sectionPositions.every(position => position >= 0) && sectionPositions.every((position, index) => index === 0 || position > sectionPositions[index - 1]), 'The ten pricing landing-page sections render in the documented order');
assert.ok(appRouter.includes("publicPath === '/salon-os'") && /<HeroSection\b[^>]*\/>/.test(landingPage) && landingPage.includes('<FeatureSections aliasId="platform" />'), 'The SalonOS companion route stays an additive public route');
const landingSequence = ['<SiteHeader', '<HeroSection ', '<BusinessTypesSection aliasId="salon-categories" />', '<ProblemSolutionSection />', '<FeatureSections aliasId="platform" />', '<HowItWorksSection />', '<PricingDecisionProof />', '<PricingSection\n          interval={interval}', '<PricingDetailPointer />', '<OperationsSection />', '<BenefitsSection />', '<TestimonialSection />', '<FaqSection />', '<FinalCtaSection />', '<SiteFooter />'];
const landingPositions = landingSequence.map(section => landingPage.indexOf(section));
assert.ok(landingPositions.every(position => position >= 0) && landingPositions.every((position, index) => index === 0 || position > landingPositions[index - 1]), 'The complete landing page composes the documented sections in order');
assert.ok(landingPage.includes("useState<BillingInterval>('annual')"), 'SalonOS defaults to the same Yearly billing interval as /pricing');
assert.ok(landingPage.includes('onIntervalChange={setBillingInterval}') && landingPage.includes('onSelect={(plan)'), 'SalonOS wires the shared billing toggle and plan CTA selection');
assert.ok(landingPage.includes('<OwnerPlanBilling') && landingPage.includes('interval={interval}'), 'SalonOS sends the selected billing interval into Razorpay billing');
assert.ok(landingPage.includes('savePendingPricingSelection(selection)') && landingPage.includes('pricingAuthPath(selection)'), 'SalonOS preserves the plan and interval through sign-in');
assert.ok(landingPage.includes('readSubscriptionConfirmation()') && landingPage.includes('clearConfirmationFromUrl()'), 'SalonOS restores and clears verified payment confirmation state');
assert.match(ownerBillingSource, /const period = interval === 'annual' \? 'annual' : 'days_30'/, 'Monthly and yearly UI intervals map to the correct backend billing periods');
assert.match(ownerBillingSource, /Number\(order\.amount\) !== selectedTotal/, 'Checkout refuses a server amount that differs from the selected plan price');
for (const [plan, prices] of Object.entries({ lite: [83229, 799000], grow: [166556, 1499000], standard: [297500, 2499000], premium: [694306, 4999000] })) {
  assert.ok(subscriptionCatalogueMigration.includes(`'${plan}',1,'days_30',null,'INR',${prices[0]},`), `${plan} monthly price matches the frontend paise catalogue`);
  assert.ok(subscriptionCatalogueMigration.includes(`'${plan}',1,'annual',null,'INR',${prices[1]},`), `${plan} yearly price matches the frontend paise catalogue`);
}
assert.ok(readFileSync('src/components/nexora-landing/NexoraEcosystemPage.tsx', 'utf8').includes('NEXORA_PUBLIC_TEMPLATES.map'), 'Dedicated template catalogue is derived from the verifiable template registry');
assert.ok(landingContent.includes('No independently verified customer-count, revenue-uplift') && landingContent.includes('no refund guarantee is stated here') && landingContent.includes('14-Day Standard Trial'), 'Sample ROI and guarantee claims are replaced with honest disclosures');
assert.ok(sitemap.includes('origin + "/salon-os"') && sitemap.includes('origin + "/pricing"') && sitemap.includes('origin + "/privacy"'), 'The public marketing routes are included in the sitemap');
assert.ok(demoProvider.includes("postLeadToServerRoute('/api/nexora-demo-lead'") && demoProvider.includes('id={consentId} type="checkbox" required') && demoProvider.includes('checked={lead.consent}'), 'Demo dialog validates consent and posts to the server-side lead route');
assert.ok(demoCta.includes('openDemo()'), 'Shared marketing CTAs open the demo dialog');
assert.ok(server.includes('app.post("/api/nexora-demo-lead"') && demoLeadHandler.includes('NEXORA_CRM_LEAD_ENDPOINT') && demoLeadHandler.includes('assertSafeOutboundUrl') && demoLeadHandler.includes('NEXORA_CRM_LEAD_TOKEN'), 'Demo lead forwarding requires server-side HTTPS CRM configuration');
assert.ok(content.includes('SAMPLE_CONTENT = false') && !content.includes('Sample testimonial') && !content.includes('ROI metric'), 'No unverified testimonial, rating, partner or ROI claims are published');
/* --- Comparison table redesign ------------------------------------------- */
for (const [token, value] of [
  ['--nx-table-included', '#00c853'],
  ['--nx-table-excluded', '#ff3030'],
  ['--nx-table-standard-bg', '#ffe9ea'],
  ['--nx-table-category', '#ff3030'],
  ['--nx-table-primary', '#ff3030'],
  ['--nx-table-divider', '#eaeaea'],
]) {
  assert.ok(comparisonStyles.includes(`${token}: ${value}`), `Centralised comparison token ${token} keeps its approved value`);
}
assert.ok(featureStatus.includes('CircleCheck') && featureStatus.includes('CircleX'), 'Status rendering uses the outlined circular check and cross');
assert.ok(!featureStatus.includes('CircleHelp') && !featureStatus.includes('HelpCircle'), 'No question-mark status icon exists');
assert.ok(featureStatus.includes('Included in') && featureStatus.includes('Not included in'), 'Statuses expose "Included in <plan>" / "Not included in <plan>" labels');
const hoverCardStyles = readFileSync('src/components/nexora-pricing/table/hoverCard.css', 'utf8');
assert.ok(
  featureInfoTooltip.includes('export function HoverCard')
    && featureInfoTooltip.includes('ArrowDown')
    && featureInfoTooltip.includes("event.key !== 'Escape'")
    && featureInfoTooltip.includes("window.addEventListener('scroll', onScroll, true)")
    && featureInfoTooltip.includes("'aria-expanded': open")
    && !featureInfoTooltip.includes('aria-describedby'),
  'Hover cards expose expansion, support keyboard entry, dismiss on Escape/scroll, and do not flatten rich content into aria-describedby',
);
assert.ok(
  hoverCardStyles.includes('@media (prefers-reduced-motion: reduce)')
    && hoverCardStyles.includes("data-appearance='dark'")
    && hoverCardStyles.includes('calc(100vw - 24px)'),
  'Hover cards respect reduced motion, dark appearance and viewport-constrained sizing',
);
assert.ok(
  comparisonTable.includes('PRICING_COMPARISON_ROWS') && comparisonTable.includes('data-feature-count'),
  'The rendered table publishes rows from the plan feature matrix source',
);
assert.ok(
  featureMatrix.includes('FeatureComparisonTable') && !featureMatrix.includes('CircleHelp') && !featureMatrix.includes('Minus'),
  'The legacy matrix shares the redesigned table and keeps no ambiguous icons',
);
assert.ok(entitlementsSource.includes('APPROVED_ENTITLEMENT_POLICY') && entitlementsSource.includes('PENDING_COMMERCIAL_DECISIONS'), 'Entitlement approval provenance and open commercial decisions are recorded');
assert.ok(!styles.includes('.matrix-review'), 'The retired review chip styling is removed');
/* --- Preserved responsive + pricing behaviour ---------------------------- */
assert.ok(styles.includes('@media(max-width:350px)') && styles.includes('@media(max-width:480px)') && styles.includes('@media(max-width:760px)') && styles.includes('@media(max-width:820px)') && styles.includes('@media(max-width:1050px)'), 'Mobile/tablet/desktop responsive breakpoints are present');

console.log('PASS modular Nexora pricing sections, approved GST-inclusive annual totals, approved binary plan-entitlement matrix, green-check/red-cross comparison table, quote-only add-ons, demo lead security posture, auth-resumed selection, FAQ count, no booking-checkout reuse, and responsive breakpoint definitions.');
