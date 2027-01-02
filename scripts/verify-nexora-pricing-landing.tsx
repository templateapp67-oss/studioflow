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
assert.match(html, /href="#qr-commission"[^>]*>Marketplace Partner booking model — Coming Soon/);
const commissionSection = html.match(/<section[^>]*id="qr-commission"[\s\S]*?<\/section>/)?.[0] ?? '';
const commissionText = commissionSection.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
for (const term of ['10% NEXORA commission', '90% salon share', 'eligible partner bookings only', '0% NEXORA booking commission', 'Coming Soon', 'B2B Beauty Marketplace', 'No enrollment, commission collection, transfers or withdrawals']) {
  assert.ok(commissionText.includes(term), `Pricing prerenders bounded booking commission terms: ${term}`);
}
assert.ok(commissionSection.includes('/nexora-partner-desk-qr.webp'));
// A worked booking example is not the separate Growth Partner daily qualification benchmark.
assert.match(commissionText, /Example: on a ₹1,000 paid-plan direct booking, Nexora booking commission is ₹0\./);
assert.match(commissionText, /On an eligible Marketplace Partner QR booking of ₹1,000, the planned split would be ₹100 Nexora and ₹900 salon, before other fees, taxes or refunds\. Marketplace Partner enrollment is Coming Soon\./);
assert.doesNotMatch(commissionText, /daily settled QR benchmark|consecutive qualifying days|days 16–30|Growth Partner qualification rules/);
const qualificationNote = html.match(/<aside[^>]*aria-labelledby="growth-partner-qualification-title"[\s\S]*?<\/aside>/)?.[0] ?? '';
const qualificationText = qualificationNote.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
assert.match(qualificationText, /Growth Partner qualification is separate/);
assert.match(qualificationText, /₹1,000 daily settled QR benchmark and ₹100 cleared commission for 15 consecutive qualifying days/);
assert.match(qualificationText, /not a SalonOS subscription fee or minimum direct booking target/);
assert.match(qualificationNote, /href="\/growth-partner-rewards#partner-earnings"/);
assert.match(NEXORA_PRICING_SEO.title, /Plans, Pricing & Booking Commission/);
assert.match(NEXORA_PRICING_SEO.description, /0% commission; Marketplace Partner is Coming Soon/);
await readFile(`public${NEXORA_PRICING_SEO.ogImagePath}`);

const [pricingSource, billingSource, homepageSource, sharedHtml, prerenderSource, commerceCss] = await Promise.all([
  readFile('src/components/nexora-landing/NexoraPricingLandingPage.tsx', 'utf8'),
  readFile('src/components/OwnerPlanBilling.tsx', 'utf8'),
  readFile('src/components/PublicHomepage.tsx', 'utf8'),
  readFile('index.html', 'utf8'),
  readFile('scripts/prerender-public.tsx', 'utf8'),
  readFile('src/components/nexora-landing/nexoraCommercePricing.css', 'utf8'),
]);
assert.ok(!pricingSource.includes('warmRazorpayCheckout'), 'pricing page does not fetch the hosted payment SDK before a customer selects a plan');
assert.ok(billingSource.includes('warmRazorpayCheckout();') && billingSource.includes('loadRazorpayCheckout()'), 'Razorpay SDK still warms and loads inside the mounted billing checkout before payment');
assert.ok(!sharedHtml.includes('/templates/luxury-editorial/hero-960.webp'), 'homepage-only hero image is not preloaded on every route');
assert.ok(homepageSource.includes('public-hero-media'), 'homepage retains its own hero media container without a shared image preload');
assert.match(commerceCss, /#sl-hero-title\s*\{[\s\S]*?font:\s*var\(--nc-weight-heavy\)/, 'the pricing hero uses the local Poppins heavy weight');
assert.match(html, /class="sl-page nx-commerce"/);
assert.match(html, /aria-label="Billing at a glance"/);
const pricingHtmlStart = prerenderSource.indexOf('const pricingHtml = `');
const pricingHtmlEnd = prerenderSource.indexOf("\nawait mkdir(join(dist, 'pricing')", pricingHtmlStart);
const pricingDocumentSource = pricingHtmlStart < 0 || pricingHtmlEnd < 0
  ? ''
  : prerenderSource.slice(pricingHtmlStart, pricingHtmlEnd);
assert.ok(pricingDocumentSource.includes('poppins-latin-800-normal.woff2'), 'the pricing document preloads the weight used by its headline');
assert.ok(!pricingDocumentSource.includes('poppins-latin-500-normal.woff2'), 'the former heading weight is no longer preloaded on pricing');
assert.ok(prerenderSource.includes('const PRICING_STYLE_PRELOADS = uniqueLinks(stylesheet, PRICING_CSS)'), 'pricing entry and route stylesheets have early style preloads');
assert.ok(
  pricingDocumentSource.indexOf('${PRICING_STYLE_PRELOADS}') >= 0
  && pricingDocumentSource.indexOf('${PRICING_STYLE_PRELOADS}') < pricingDocumentSource.indexOf('${stylesheet}')
  && pricingDocumentSource.indexOf('${stylesheet}') < pricingDocumentSource.indexOf('${PRICING_CSS}')
  && pricingDocumentSource.indexOf('${PRICING_CSS}') < pricingDocumentSource.indexOf('${moduleScript}'),
  'pricing document discovers both blocking stylesheets before its module scripts',
);
console.log('PASS: pricing route contains plan cards, billing, comparison, pricing FAQs and no displaced marketing sections.');
