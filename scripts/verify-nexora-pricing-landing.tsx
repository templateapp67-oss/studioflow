import React from 'react';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderToStaticMarkup } from 'react-dom/server';
import { NexoraPricingLandingPage } from '../src/components/nexora-landing/NexoraPricingLandingPage';
import { PRICING_PLANS, PRICING_FAQS } from '../src/lib/nexoraPricing';
import { NEXORA_PRICING_SEO } from '../src/lib/nexoraPricingSeo';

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
assert.match(html, /href="#qr-commission"[^>]*>See the 10% partner QR commission and 90% salon share/);
const commissionSection = html.match(/<section[^>]*id="qr-commission"[\s\S]*?<\/section>/)?.[0] ?? '';
for (const term of ['10% Nexora commission', '90% salon share', '₹1,000', '15 consecutive days', 'days 16–30', '0% Nexora booking commission', '/nexora-partner-desk-qr.webp']) {
  assert.ok(commissionSection.includes(term), `Pricing prerenders partner QR terms: ${term}`);
}
for (const [volume, status, fee, share] of [
  ['₹1,250', 'Passed', '₹125', '₹1,125'],
  ['₹800', 'Not Passed', '₹80', '₹720'],
]) {
  const example = commissionSection.split('</article>').find((card) => card.includes(`${volume} QR volume`)) ?? '';
  for (const term of [`>${status}<`, `>${fee}<`, `>${share}<`]) {
    assert.ok(example.includes(term), `QR example for ${volume} includes ${term}`);
  }
}
assert.match(NEXORA_PRICING_SEO.title, /10% Partner QR Commission/);
assert.match(NEXORA_PRICING_SEO.description, /10% Nexora commission, 90% salon share/);
await readFile(`public${NEXORA_PRICING_SEO.ogImagePath}`);

const [pricingSource, billingSource, homepageSource, sharedHtml, prerenderSource, landingCss] = await Promise.all([
  readFile('src/components/nexora-landing/NexoraPricingLandingPage.tsx', 'utf8'),
  readFile('src/components/OwnerPlanBilling.tsx', 'utf8'),
  readFile('src/components/PublicHomepage.tsx', 'utf8'),
  readFile('index.html', 'utf8'),
  readFile('scripts/prerender-public.tsx', 'utf8'),
  readFile('src/components/nexora-landing/nexoraLanding.css', 'utf8'),
]);
assert.ok(!pricingSource.includes('warmRazorpayCheckout'), 'pricing page does not fetch the hosted payment SDK before a customer selects a plan');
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
