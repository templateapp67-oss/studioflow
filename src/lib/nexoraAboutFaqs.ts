import type { NexoraFaqEntry } from './nexoraStructuredData.js';
import { NEXORA_ANDROID_APP_OFFERS, NEXORA_ANDROID_APP_OFFER_DISCLOSURE } from './nexoraAppOffers.js';
import { CUSTOMER_APP_AVAILABILITY } from './customerApp.js';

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
];
