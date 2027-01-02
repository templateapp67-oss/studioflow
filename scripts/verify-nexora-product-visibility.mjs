import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tsImport } from 'tsx/esm/api';

const read = (path) => readFileSync(path, 'utf8');
const ai = read('src/lib/nexoraAiTools.ts');
const { NEXORA_AI_TOOLS } = await tsImport('../src/lib/nexoraAiTools.ts', import.meta.url);
const about = read('src/components/nexora-landing/NexoraAboutContent.tsx');
const aboutFaq = read('src/lib/nexoraAboutFaqs.ts');
const company = read('src/lib/companyIdentity.ts');
const ecosystem = read('src/components/nexora/NexoraEcosystemSection.tsx');
const home = read('src/components/PublicHomepage.tsx');
const homeFaq = read('src/lib/nexoraHomeContent.ts');
const header = read('src/components/DeployPlatformHeaderLaneway.tsx');
const landingNav = read('src/lib/nexoraLandingContent.ts');
const featureSections = read('src/components/nexora-landing/sections/FeatureSections.tsx');
const productPages = read('src/components/nexora-landing/NexoraEcosystemPage.tsx');
const packageJson = JSON.parse(read('package.json'));
const rewardContent = read('src/components/nexora-landing/growth-rewards/content.ts');
const rewardHero = read('src/components/nexora-landing/growth-rewards/RewardsHero.tsx');
const rewardCta = read('src/components/nexora-landing/growth-rewards/RewardsCallToAction.tsx');
const rewardHeader = read('src/components/nexora-landing/growth-rewards/RewardsHeader.tsx');
const sharedHeader = read('src/components/nexora-landing/sections/SiteHeader.tsx');

const requiredTools = [
  ['ai-offer-creator', 'AI Offer Creator', 'Grow: Limited · Standard: Included · Premium: Included'],
  ['ai-poster-creator', 'AI Poster Creator', 'Grow: Limited · Standard: Included · Premium: Included'],
  ['ai-business-assistant', 'AI Business Assistant', 'Standard: Included · Premium: Advanced'],
  ['ai-voice-booking', 'AI Voice Booking', 'no plan-by-plan entitlement row is published'],
];
for (const [id, title, access] of requiredTools) {
  const tool = NEXORA_AI_TOOLS.find(item => item.id === id);
  assert.ok(tool, id + ' is registered in the AI tool catalogue');
  assert.equal(tool.title, title, title + ' has a public-facing name');
  assert.ok(tool.planAccess.includes(access), title + ' plan access/limitation is accurate');
}
assert.ok(ai.includes('booking system successfully creates it'), 'voice booking confirms only after backend success');
assert.ok(ai.includes('official booking screen'), 'voice booking uses the official booking screen');
assert.match(NEXORA_AI_TOOLS.find(tool => tool.id === 'ai-business-assistant').description, /not independently verified/, 'matrix listing does not claim a verified separate business assistant workflow');
assert.ok(read('src/components/nexora-landing/NexoraAiToolsOverview.tsx').includes('href={NEXORA_PROMO_STUDIO_PATH}'), 'AI promotions link to the existing owner Promo Studio module');

assert.match(about, /B2B Beauty Marketplace[\s\S]{0,450}Live marketplace/i);
assert.match(about, /Salon Job Portal[\s\S]{0,450}Live job portal/i);
assert.match(about, /Growth Partner Network[\s\S]{0,500}Live partner portal/i);
assert.ok(about.includes('growth-partner-programme'), 'About page has a dedicated Growth Partner programme section');
assert.ok(about.includes('id="growth-partner-programme"'), 'Growth Partner section has a direct anchor');
assert.ok(about.includes('<NexoraAiToolsOverview variant="about" />'), 'About page prominently renders the AI tools overview');
for (const term of ['minDailySettledQrRupees', 'minDailyClearedNexoraCommissionRupees', 'REWARD_MILESTONES', 'GROWTH_PARTNER_SHARE_RATES', 'Open Growth Partner Portal']) {
  assert.ok(about.includes(term), 'About page includes Growth Partner detail: ' + term);
}

const ecosystemCardBlock = ecosystem.slice(ecosystem.indexOf('const modules'), ecosystem.indexOf('export function NexoraEcosystemSection'));
for (const [label, path, portal] of [
  ['B2B Beauty Marketplace', '/b2b-beauty-marketplace', 'NEXORA_B2B_MARKETPLACE_URL'],
  ['Salon Job Portal', '/salon-job-portal', 'NEXORA_SALON_JOB_PORTAL_URL'],
  ['Growth Partner Network', '/growth-partner-network', 'NEXORA_GROWTH_PARTNER_NETWORK_URL'],
]) {
  assert.ok(ecosystemCardBlock.includes(label), label + ' is represented in the homepage ecosystem');
  assert.ok(ecosystemCardBlock.includes(path), label + ' has an internal detail route');
  assert.ok(ecosystemCardBlock.includes(portal), label + ' has the live portal destination');
}
assert.ok(ecosystem.includes('LIVE MARKETPLACE'), 'B2B status is clearly live');
assert.ok(ecosystem.includes('LIVE JOB PORTAL'), 'job portal status is clearly live');
assert.ok(ecosystem.includes('LIVE PARTNER PORTAL'), 'Growth Partner portal status is clearly live');
assert.ok(ecosystem.includes('Marketplace Partner appointment-booking commission enrollment') && ecosystem.includes('remains Coming Soon'), 'only the separate Marketplace Partner commission programme remains Coming Soon');

const rogProducts = company.slice(company.indexOf('export const ROGENTARA_PRODUCTS'), company.indexOf('export const ROGENTARA_FOUNDER_NAME'));
for (const duplicate of ["name: 'Customer App'", "name: 'Growth Partner App'", "name: 'Salon Job App'", "name: 'B2B Marketplace"]) {
  assert.ok(!rogProducts.includes(duplicate), duplicate + ' is no longer mislabeled as a generic Rogentara project preview');
}

const aiPlacement = home.indexOf('<NexoraAiToolsOverview variant="homepage" />');
const ecosystemPlacement = home.indexOf('<NexoraEcosystemSection />');
const straightAnswers = home.indexOf('id="straight-answers"');
assert.ok(aiPlacement > 0 && ecosystemPlacement > aiPlacement && straightAnswers > ecosystemPlacement, 'AI tools and ecosystem appear near the top, before homepage straight answers');
assert.equal((home.match(/<NexoraEcosystemSection \/>/g) || []).length, 1, 'homepage renders one ecosystem section');
assert.ok(homeFaq.includes('Which AI tools are available in NEXORA'), 'homepage FAQ explains AI tools');
assert.equal((header.match(/href="\/salon-os#ai-tools">AI Tools<\/a>/g) || []).length, 3, 'AI Tools is in desktop, mobile and no-script navigation');
assert.equal((header.match(/href="\/growth-partner-rewards">Partner Rewards<\/a>/g) || []).length, 3, 'Growth Partner Rewards is in desktop, mobile and no-script navigation');
assert.ok(landingNav.includes("{ label: 'AI Tools'"), 'shared landing navigation exposes AI Tools');
assert.ok(landingNav.includes("{ label: 'Growth Partner Rewards'"), 'shared landing navigation exposes Growth Partner Rewards');
assert.ok(featureSections.includes('id="ai-tools"'), 'SalonOS feature card has the AI Tools anchor');

for (const question of [
  'Is the NEXORA B2B Beauty Marketplace live?',
  'Is the NEXORA Salon Job Portal available?',
  'Is the Growth Partner Network available and how are rewards qualified?',
  'Which AI tools are available in NEXORA?',
]) {
  assert.ok(aboutFaq.includes(question), 'About FAQ contains: ' + question);
}
assert.ok(productPages.includes('portal is a live destination for partner registration'), 'Growth Partner page describes the portal as live');
assert.ok(!productPages.includes('does not confirm that enrolment is currently open'), 'Growth Partner page no longer implies a coming-soon portal');
assert.ok(rewardContent.includes('REWARDS_PARTNER_HREF = NEXORA_GROWTH_PARTNER_NETWORK_URL'), 'Rewards page CTA destination is the live Growth Partner portal, not salon login');
for (const [label, source] of [['Rewards hero', rewardHero], ['Rewards bottom CTA', rewardCta]]) {
  assert.ok(source.includes('target="_blank" rel="noopener noreferrer"'), label + ' opens the live portal safely in a new tab');
}
assert.ok(rewardHeader.includes("primaryAction={{ label: 'Become a Partner', href: REWARDS_PARTNER_HREF, target: '_blank', rel: 'noopener noreferrer' }}"), 'Rewards header CTA points to the portal');
assert.ok(sharedHeader.includes('type HeaderAction = { label: string; href: string; icon?: ReactNode; target?: string; rel?: string }'), 'shared header primary action supports external target and rel');
assert.ok(sharedHeader.includes('target={action.target} rel={action.rel}'), 'shared header forwards safe external primary-action attributes');
assert.equal(packageJson.scripts['test:nexora-product-visibility'], 'node scripts/verify-nexora-product-visibility.mjs', 'standalone npm test is registered');

console.log('PASS: NEXORA live ecosystem visibility, Growth Partner details, rewards navigation, AI tools, plan access and homepage placements.');
