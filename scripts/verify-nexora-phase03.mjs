import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const index = read('index.html');
const router = read('src/AppRouter.tsx');
const privacy = read('src/components/nexora-landing/NexoraPrivacyNoticePage.tsx');
const consent = read('src/lib/nexoraPrivacyConsent.ts');
const controls = read('src/components/NexoraPrivacyControls.tsx');
const tawk = read('src/components/NexoraTawkWidget.tsx');
const footer = read('src/components/nexora-landing/sections/SiteFooter.tsx');
const demo = read('src/components/nexora-pricing/DemoProvider.tsx');
const tracking = read('src/lib/nexoraFunnelTracking.ts');
const ecosystemSeo = read('src/lib/nexoraEcosystemSeo.ts');
const sitemap = read('server/sitemap.ts');
const robots = read('public/robots.txt');
const publicSeo = read('src/lib/publicSeo.ts');
const faqPage = read('src/components/nexora-landing/NexoraWebsiteFaqPage.tsx');
const templatesPage = read('src/components/nexora-landing/NexoraEcosystemPage.tsx');

assert.doesNotMatch(index, /<script[^>]+src=["']\/clarity\.js["']/i,
  'Clarity must not be loaded unconditionally by the document shell');
for (const path of ['login.html', 'public/offline.html', 'public/customer-offline.html', 'public/templates/10/preview.html']) {
  assert.doesNotMatch(read(path), /<script[^>]+src=["']\/clarity\.js["']/i,
    path + ' must not load the optional analytics loader before consent');
}
assert.doesNotMatch(read('scripts/prerender-public.tsx'), /clarityScript/,
  'the prerenderer must not require or propagate an unconditional Clarity loader');
assert.match(router, /<NexoraPrivacyControls\s*\/>/,
  'all supported public marketing routes mount the privacy controls');
assert.match(consent, /analytics_Storage:\s*'granted'/,
  'Clarity receives the explicit granted Consent V2 signal');
assert.match(consent, /analytics_Storage:\s*'denied'/,
  'Clarity receives the explicit denied Consent V2 signal');
assert.match(consent, /script\.src\s*=\s*'\/clarity\.js'/,
  'the first-party Clarity loader is injected only after acceptance');
assert.match(consent, /nexorasalon\.online/,
  'Clarity is limited to the official NEXORA marketing host');
assert.match(controls, /Accept optional analytics/);
assert.match(controls, /Reject analytics cookies/);
assert.match(controls, /Cookie settings/);
assert.match(privacy, /Cloudflare Turnstile/);
assert.match(privacy, /Microsoft Clarity/);
assert.ok(privacy.includes('dedicated') && privacy.includes('privacy-request intake are still pending review'));
assert.match(privacy, /A dedicated privacy-request form or privacy email is not currently published/);
assert.match(tawk, /Live Chat is provided by Tawk\.to/);
assert.match(tawk, /tawk\.to\/privacy-policy/);
assert.match(tawk, /Do not share passwords, OTPs, UPI PINs or payment credentials/);
assert.match(footer, /Contact NEXORA support panel/);

assert.match(demo, /trackNexoraMarketingEvent\('contact_form_submit'/);
assert.match(demo, /if \(!isLeadSubmissionSuccess\(outcome\)\)/);
assert.match(demo, /trackNexoraFunnel\('form_completion'/);
assert.match(demo, /Submitting this form does not select a paid plan or start a subscription/);

for (const route of [
  '/about', '/salon-onboarding', '/salon-growth', '/growth-partner-rewards',
  '/partner-rewards', '/b2b-beauty-marketplace', '/salon-job-portal', '/growth-partner-network',
]) {
  assert.ok(ecosystemSeo.includes("'" + route + "'"), route + ' has route-owned metadata');
}
assert.match(sitemap, /origin \+ NEXORA_WEBSITE_FAQ_ROUTE/);
assert.match(sitemap, /NEXORA_ECOSYSTEM_ROUTES\.map/);
assert.match(robots, /Sitemap:\s*https:\/\/nexorasalon\.online\/sitemap\.xml/);
assert.match(robots, /User-agent:\s*OAI-SearchBot[\s\S]*?Allow:\s*\//);
assert.match(publicSeo, /NOINDEX_PATH_PREFIXES/);
assert.doesNotMatch(publicSeo, /NOINDEX_PATH_PREFIXES\s*=\s*\[[^\]]*['"]\/privacy['"]/,
  'public Privacy Notice must not be accidentally noindexed');

const requiredEvents = [
  'homepage_cta_click', 'free_forever_click', 'trial_start_click', 'pricing_plan_view',
  'pricing_plan_select', 'template_preview_open', 'customer_app_open', 'voice_booking_page_view',
  'marketplace_open', 'job_portal_open', 'growth_partner_open', 'faq_search',
  'faq_question_expand', 'contact_form_submit',
];
for (const event of requiredEvents) {
  assert.ok(tracking.includes("'" + event + "'") || tracking.includes('"' + event + '"'),
    'the analytics event contract includes ' + event);
}
assert.ok((tracking.match(/safeAnalyticsDetails\(details\)/g) ?? []).length >= 2,
  'both funnel and marketing event types sanitize event properties');
assert.ok((tracking.match(/if \(maySendAnalytics\(\)\)/g) ?? []).length >= 2,
  'both funnel and marketing events are gated by explicit consent');
assert.match(tracking, /PRIVATE_ANALYTICS_KEY/);
assert.match(faqPage, /faq_search/);
assert.match(faqPage, /faq_question_expand/);
assert.match(templatesPage, /template_preview_open/);

console.log('PASS: Phase 3 source contracts — privacy consent, contact/support disclosures, SEO routes, robots/sitemap and analytics event safety.');
