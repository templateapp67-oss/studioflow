import { voiceBookingFaq, whatsappOtpFaq, voiceSafetyFaq } from './nexoraVoiceFaqs.js';
import { NEXORA_AI_TOOLS, NEXORA_AI_TOOL_ACCURACY_NOTE } from './nexoraAiTools.js';
import { NEXORA_PRODUCT_DESCRIPTION } from './nexoraProductPositioning.js';
import { FREE_FOREVER_SUMMARY, FREE_FOREVER_LIMITATIONS_SUMMARY } from './nexoraPricing.js';
import { NEXORA_STAFF_SEAT_LIMITS, NEXORA_EXTRA_SEAT_DISCLOSURE } from './nexoraComparisonMatrix.js';
import type { NexoraFaqEntry } from './nexoraStructuredData.js';

/**
 * Homepage answer-engine content.
 *
 * The visible copy and the JSON-LD graph read the same arrays. Google's
 * structured-data policy requires every marked-up question to be on the page,
 * and answer engines reward a direct answer at the top of the section instead of
 * a marketing paragraph — so both live here, once.
 */

/** Short, direct answers rendered as the "Straight answers" section. */
export const NEXORA_HOME_ANSWERS: readonly { id: string; question: string; answer: string }[] = [
  {
    id: 'what',
    question: 'What is NEXORA SalonOS?',
    answer: NEXORA_PRODUCT_DESCRIPTION,
  },
  {
    id: 'cost',
    question: 'How much does NEXORA SalonOS cost?',
    answer:
      FREE_FOREVER_SUMMARY + ' ' + FREE_FOREVER_LIMITATIONS_SUMMARY + ' The separate 14-Day Standard Trial has different conditions. Compare paid plans before paying.',
  },
  {
    id: 'start',
    question: 'How long does it take to publish a salon website?',
    answer:
      'Add your salon information, services, prices, staff and contact details in the owner workspace. Review website designs and publishing conditions on the dedicated Salon Website Templates page. Launch time depends on how quickly you complete your content and setup.',
  },
];

/** Visible three-step process. `nexoraHowToSchema()` mirrors these sentences. */
export const NEXORA_HOME_STEPS: readonly { number: string; title: string; description: string }[] = [
  {
    number: '01',
    title: 'Review website options',
    description:
      'Open the dedicated Salon Website Templates page to compare design previews and publishing conditions before you register.',
  },
  {
    number: '02',
    title: 'Add your salon details',
    description:
      'Enter your services, prices, staff, timings, gallery images and contact details. No coding or design software is needed.',
  },
  {
    number: '03',
    title: 'Publish and manage',
    description:
      'Publish your website under the options included in your plan, then manage appointments and booking details. Customer CRM, billing and reminders depend on the selected plan and configured integrations.',
  },
];

/** Capabilities that already exist in the product. No roadmap claims. */
export const NEXORA_HOME_FEATURES: readonly { title: string; description: string }[] = [
  {
    title: 'Salon website builder',
    description: 'Create a branded salon website using supported business details and content fields. Design previews and publishing conditions live on the dedicated templates page.',
  },
  {
    title: 'Simple website updates',
    description: 'Update supported branding, copy, images and business details in the owner workspace without editing code.',
  },
  {
    title: 'Services and INR pricing',
    description: 'Keep your service menu, categories, durations and prices together.',
  },
  {
    title: 'Staff profiles',
    description: `Total team seats include the salon owner: Free Forever ${NEXORA_STAFF_SEAT_LIMITS.free}, Lite ${NEXORA_STAFF_SEAT_LIMITS.lite}, Grow ${NEXORA_STAFF_SEAT_LIMITS.grow}, Standard ${NEXORA_STAFF_SEAT_LIMITS.standard} and Premium ${NEXORA_STAFF_SEAT_LIMITS.premium}. ${NEXORA_EXTRA_SEAT_DISCLOSURE}`,
  },
  {
    title: 'Online appointment booking',
    description: 'Let customers request appointments from your website and the customer app. Normal online booking remains available without using voice.',
  },
  {
    title: 'AI Voice Booking',
    description: 'Where enabled, customers can speak to the NEXORA AI Voice Assistant for booking guidance and follow the official booking link. The public assistant cannot reserve an appointment; confirmation comes from the booking system.',
  },
  {
    title: 'Customer records and recall',
    description: 'Customer profiles and booking history are included in paid plans. Broader CRM tools start from Grow; recall, advanced retention and loyalty tools depend on the plan.',
  },
  {
    title: 'Billing and inventory',
    description: 'POS billing and payments are included in paid plans. Inventory tracking starts from Grow; inventory reports start from Standard.',
  },
  {
    title: 'WhatsApp updates',
    description: "Plan-based WhatsApp reminders and integration tools start from Grow. Official WhatsApp Business API is included in Standard and Premium, subject to provider setup, approved templates, applicable message charges and customer consent.",
  },
];

/** Questions rendered in the homepage FAQ and mirrored by `FAQPage`. */
export const NEXORA_HOME_FAQS: readonly NexoraFaqEntry[] = [
  {
    question: 'What can I use for free?',
    answer: FREE_FOREVER_SUMMARY + ' ' + FREE_FOREVER_LIMITATIONS_SUMMARY + ' The separate free salon website offer and 14-Day Standard Trial have different conditions. Visit the dedicated Salon Website Templates page for design previews and publishing details.',
  },
  voiceBookingFaq,
  whatsappOtpFaq,
  voiceSafetyFaq,
  {
    question: 'Do I need coding or design skills to build the website?',
    answer:
      'No coding is required for supported website customisation. Add the business information, services, prices, staff, timings and images through the fields available in your owner workspace. Visit the dedicated templates page to compare designs and publishing options.',
  },
  {
    question: 'Which businesses is NEXORA SalonOS built for?',
    answer:
      'NEXORA SalonOS is built for Indian salons, spas and beauty businesses: hair and barber studios, beauty parlours, nail studios, unisex salons, bridal and makeup studios, skin and aesthetic clinics, hair spas, massage and wellness centres, tattoo studios and lash and brow bars.',
  },
  {
    question: 'What can I manage after my salon website is live?',
    answer:
      'Your workspace brings together appointments, availability, service details and booking management. Customer CRM/history, staff-management tools, billing/POS, inventory, reports and WhatsApp Business API depend on your selected plan and any required provider setup. Free Forever includes core storefront and booking tools, not the paid operations suite.',
  },
  {
    question: 'How is NEXORA SalonOS priced?',
    answer:
      'Compare GST-inclusive monthly and yearly prices on the Pricing page. Yearly plans are billed in one payment. Lite is ₹7,990, Grow ₹14,990, Standard ₹24,990 and Premium ₹49,990 per year. A monthly equivalent shown on a yearly plan is separate from the actual monthly price.',
  },
  {
    question: 'Is there an Android app for salon customers?',
    answer:
      'Customers can open the NEXORA Customer App in a browser to find a salon, view services and book available slots. A branded Android app is a separate offer. Confirm custom branding and app scope during a walkthrough.',
  },
  {
    question: 'How does Nexora help my salon get found online?',
    answer: 'A published salon website gives customers a shareable page with your services, location, hours, reviews and booking options. Keep that information consistent with your Google Business Profile. For local SEO audits, profile updates or marketing consulting, ask Nexora about the service and scope before purchasing.',
  },
  {
    question: 'Can NEXORA SalonOS work for more than one salon branch?',
    answer:
      'The current entitlement matrix marks Multi-Branch Management for Premium, but its exact branch limits and any add-on requirement remain a pending commercial decision. Confirm the branch count and setup conditions with NEXORA in writing before relying on it.',
  },
  {
    question: 'Which AI tools are available in NEXORA and which plans include them?',
    answer:
      NEXORA_AI_TOOLS.map((tool) => tool.title + ': ' + tool.description + ' Plan access: ' + tool.planAccess).join(' ') +
      ' ' + NEXORA_AI_TOOL_ACCURACY_NOTE,
  },
];

/** Compact "who it is for" list used by the category section and the footer. */
export const NEXORA_HOME_AUDIENCE = [
  'Hair and haircut studios',
  'Barber shops',
  'Beauty parlours',
  'Nail studios',
  'Unisex salons',
  'Bridal and makeup studios',
  'Skin and aesthetic clinics',
  'Hair spas',
  'Massage and wellness centres',
  'Tattoo and body-art studios',
] as const;
