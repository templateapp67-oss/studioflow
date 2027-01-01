import type { NexoraFaqEntry } from './nexoraStructuredData.js';
import { NEXORA_ANDROID_APP_OFFERS, NEXORA_ANDROID_APP_OFFER_DISCLOSURE } from './nexoraAppOffers.js';
import { CUSTOMER_APP_AVAILABILITY } from './customerApp.js';
import { NEXORA_B2B_MARKETPLACE_URL, NEXORA_GROWTH_PARTNER_NETWORK_URL, NEXORA_SALON_JOB_PORTAL_URL } from './nexoraPublicModules.js';
import { NEXORA_AI_TOOLS } from './nexoraAiTools.js';
import { GROWTH_PARTNER_FAQS } from './nexoraGrowthPartnerFaqs.js';

/**
 * Questions rendered in the `/about` FAQ section ("Common questions").
 *
 * They live in `lib` rather than inside the component so the visible copy and
 * the `FAQPage` structured data read the exact same array — Google requires the
 * marked-up Q&A to be present on the page, and a copy in two places would drift.
 */
export const NEXORA_ABOUT_FAQS: readonly NexoraFaqEntry[] = [
  {
    question: 'Can I browse free salon website templates?',
    answer:
      'Yes. Salon website demos can be previewed for free on the dedicated Salon Website Templates page. Review website publishing conditions there and on the SalonOS Pricing page.',
  },
  {
    question: 'Can I download the templates for free?',
    answer:
      'These are live website demos, not downloadable template packs. Visit the dedicated Salon Website Templates page to open each demo and review website publishing conditions. The Android Studio source code is a separate offer.',
  },
  {
    question: 'What does the Android salon app include?',
    answer:
      'The ready-made branded Android app is a separate product enquiry offer, listed at ' + new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(NEXORA_ANDROID_APP_OFFERS[0].pricePaise / 100) + '. Its published description covers service categories, service information and an appointment-booking interface. Confirm the exact workflow, integrations, branding, deployment and support deliverables in the written offer.',
  },
  {
    question: 'Can I change the branding or add features?',
    answer:
      'Branding and customisation can be scoped separately. Discuss the app name, logo, colours, service categories, contact information, screens and custom workflows with the team. ' + NEXORA_ANDROID_APP_OFFER_DISCLOSURE,
  },
  {
    question: 'How do I choose between SalonOS and the Android app?',
    answer:
      'SalonOS is the salon owner\'s website and management workspace. The NEXORA Customer Web App is the shared customer-facing web/PWA experience; ' + CUSTOMER_APP_AVAILABILITY + '. A salon-branded Android app is a separate offer, and Android Studio source code is a separate developer offer listed at ' + new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(NEXORA_ANDROID_APP_OFFERS[1].pricePaise / 100) + '. ' + NEXORA_ANDROID_APP_OFFER_DISCLOSURE,
  },
  {
    question: 'Is the NEXORA B2B Beauty Marketplace live?',
    answer:
      'Yes. The B2B Beauty Marketplace is a live, separate destination for beauty products and salon business supplies. Buyers review each listing and use the enquiry or ordering options provided there; product pricing, payment, delivery, returns and seller terms are listing-specific. Open the marketplace at ' + NEXORA_B2B_MARKETPLACE_URL + '. The B2B product marketplace is separate from the Marketplace Partner appointment-booking commission programme, which remains Coming Soon.',
  },
  {
    question: 'Is the NEXORA Salon Job Portal available?',
    answer:
      'Yes. The Salon Job Portal is a live, separate destination for salon employers and beauty professionals. Employers follow the portal listing process; candidates browse roles and apply through its official application flow. An application does not guarantee interview, selection or placement. Open the portal at ' + NEXORA_SALON_JOB_PORTAL_URL + '.',
  },
  {
    question: 'Is the Growth Partner Network available and how are rewards qualified?',
    answer:
      'The NEXORA Growth Partner Network has a live partner portal at ' + NEXORA_GROWTH_PARTNER_NETWORK_URL + '. Registration alone does not earn a reward. The published qualifying model requires a verified, KYC-approved, QR-active salon, at least ₹1,000 in settled QR collections after refunds and ₹100 cleared NEXORA commission per day for 15 consecutive qualifying days. Programme material advertises a 10% one-time bonus on eligible NEXORA commission and a 10% / 5% / 2% recurring Growth Share schedule on eligible NEXORA commission, subject to written terms, attribution, audit and approval. Current tax, claim and payout conditions must be confirmed in writing. ' + GROWTH_PARTNER_FAQS[0].answer,
  },
  {
    question: 'Which AI tools are available in NEXORA?',
    answer:
      NEXORA_AI_TOOLS.map((tool) => tool.title + ': ' + tool.description + ' Plan access: ' + tool.planAccess).join(' ') +
      ' AI-generated offers and posters should be reviewed before use. AI Voice Booking provides booking guidance; the customer completes the official booking flow and the appointment is confirmed only after the booking system successfully creates it.',
  },
  
];
