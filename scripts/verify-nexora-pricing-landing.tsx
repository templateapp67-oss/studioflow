import React from 'react';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderToStaticMarkup } from 'react-dom/server';
import { NexoraPricingLandingPage } from '../src/components/nexora-landing/NexoraPricingLandingPage';
import { PRICING_PLANS, PRICING_FAQS } from '../src/lib/nexoraPricing';

const html = renderToStaticMarkup(<NexoraPricingLandingPage />);
const text = html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
assert.equal((html.match(/<h1\b/g) || []).length, 1, 'Pricing has one page heading');
assert.ok(html.includes('id="pricing"'), 'Subscription plan cards are rendered');
assert.ok(html.includes('id="comparison"'), 'Feature comparison remains rendered');
assert.ok(html.includes('id="faq"'), 'Pricing FAQs remain rendered');
assert.ok(/monthly/i.test(text), 'Billing controls remain available');
for (const plan of PRICING_PLANS) assert.ok(text.includes(plan.name), `${plan.name} remains on pricing`);
for (const faq of PRICING_FAQS) assert.ok(text.includes(faq[0]), `Pricing FAQ remains: ${faq[0]}`);
for (const excluded of ['BusinessTypesSection', 'PlatformOverviewSection', 'CustomerAppExperienceSection', 'BirthdaySpecialGiftsSection', 'salon-categories', 'customer-app-experience', 'birthday-special-gifts', 'Growth Partner Rewards']) {
  assert.ok(!html.includes(excluded), `Non-pricing content is removed: ${excluded}`);
}
assert.ok(html.includes('href="#pricing"'), 'Pricing navigation targets plans');
assert.ok(html.includes('href="#comparison"'), 'Pricing navigation targets the comparison');
assert.ok(html.includes('href="#faq"'), 'Pricing navigation targets FAQs');
// Home return path: the header exposes a labelled Home link with the home
// icon, and the hero carries the quick "Back to Home" action above the
// pricing banner in the default (free / no active plan) state.
assert.ok(text.includes('Back to Home'), 'Pricing exposes a quick Back to Home action above the banner');
assert.ok(html.includes('lucide-house'), 'The pricing header renders the home icon beside the Home link');
assert.ok((html.match(/href="\/\?public=1"/g) || []).length >= 2, 'Pricing links to the platform root (with the public-home flag) from the header nav, breadcrumbs and the hero action');
const [pricingSource, billingSource, homepageSource, sharedHtml, prerenderSource, landingCss] = await Promise.all([
  readFile('src/components/nexora-landing/NexoraPricingLandingPage.tsx', 'utf8'),
  readFile('src/components/OwnerPlanBilling.tsx', 'utf8'),
  readFile('src/components/PublicHomepage.tsx', 'utf8'),
  readFile('index.html', 'utf8'),
  readFile('scripts/prerender-public.tsx', 'utf8'),
  readFile('src/components/nexora-landing/nexoraLanding.css', 'utf8'),
]);
assert.ok(!pricingSource.includes('warmRazorpayCheckout'), 'pricing page does not fetch the hosted payment SDK before a customer selects a plan');
// Every rendered Home return on pricing is a plain anchor: no onClick means
// navigation can never be intercepted into a checkout or subscription modal.
assert.ok(/{ label: 'Home', href: '\/'/.test(pricingSource), 'the pricing header nav exposes a Home entry for the platform root');
const pricingHomeAnchors = pricingSource.match(/<a\b[^>]*href="\/\?public=1"[^>]*>/g) || [];
assert.ok(pricingHomeAnchors.length >= 2, 'pricing renders explicit Back to Home anchors in the hero and confirmation states');
for (const tag of pricingHomeAnchors) {
  assert.ok(!tag.includes('onClick'), `Home anchor stays plain (no checkout/session handler): ${tag}`);
}
assert.ok(billingSource.includes('warmRazorpayCheckout();') && billingSource.includes('loadRazorpayCheckout()'), 'Razorpay SDK still warms and loads inside the mounted billing checkout before payment');
assert.ok(!sharedHtml.includes('/templates/luxury-editorial/hero-960.webp'), 'homepage-only hero image is not preloaded on every route');
assert.ok(homepageSource.includes('fetchPriority="high"'), 'homepage hero retains high fetch priority when the browser discovers its actual image');
assert.ok(prerenderSource.includes('poppins-latin-500-normal.woff2'), 'the dedicated pricing document preloads Poppins 500 for its medium-weight LCP heading');
const pricingHeadingCssStart = landingCss.indexOf('#sl-hero-title {');
const pricingHeadingCss = pricingHeadingCssStart < 0 ? '' : landingCss.slice(pricingHeadingCssStart, landingCss.indexOf('}', pricingHeadingCssStart));
assert.ok(pricingHeadingCss.includes('font-weight: var(--nx-weight-medium)'), 'the pricing LCP heading explicitly uses the preloaded Poppins 500 face instead of the browser default bold weight');
assert.ok(!/NEXORA_PRICING_SEO\.title[\s\S]*?poppins-latin-700-normal\.woff2/.test(prerenderSource), 'the dedicated pricing document does not preload the unused bold heading weight ahead of its critical 500-weight font');
const pricingHtmlStart = prerenderSource.indexOf('const pricingHtml = `');
const pricingHtmlEnd = prerenderSource.indexOf("\nawait mkdir(join(dist, 'pricing')", pricingHtmlStart);
const pricingDocumentSource = pricingHtmlStart < 0 || pricingHtmlEnd < 0
  ? ''
  : prerenderSource.slice(pricingHtmlStart, pricingHtmlEnd);
assert.ok(prerenderSource.includes('const PRICING_STYLE_PRELOADS = uniqueLinks(stylesheet, PRICING_CSS)'), 'pricing entry and route stylesheets have early style preloads');
assert.ok(
  pricingDocumentSource.indexOf('${PRICING_STYLE_PRELOADS}') >= 0
  && pricingDocumentSource.indexOf('${PRICING_STYLE_PRELOADS}') < pricingDocumentSource.indexOf('${stylesheet}')
  && pricingDocumentSource.indexOf('${stylesheet}') < pricingDocumentSource.indexOf('${PRICING_CSS}')
  && pricingDocumentSource.indexOf('${PRICING_CSS}') < pricingDocumentSource.indexOf('${moduleScript}'),
  'pricing document discovers both blocking stylesheets before its module scripts',
);
console.log('PASS: pricing route contains plan cards, billing, comparison, pricing FAQs and no displaced marketing sections.');
