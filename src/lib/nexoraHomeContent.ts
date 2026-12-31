import { NEXORA_PRODUCT_DESCRIPTION } from './nexoraProductPositioning.js';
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
      'NEXORA Free Forever includes a basic business profile and marketplace listing, a mini-website/storefront, core service information and online booking with availability and booking management. It does not include additional staff seats, CRM, POS or inventory. The separate 16-template free salon website offer and 14-Day Standard Trial have different conditions. Compare paid plans before paying.',
  },
  {
    id: 'start',
    question: 'How long does it take to publish a salon website?',
    answer:
      'Choose a template, add your own services, prices, staff and contact details, preview the result on a phone and desktop, then publish when your details are ready. There is no coding step; website sections are configured through forms in your owner workspace.',
  },
  {
    id: 'choose',
    question: 'Which salon website template should I choose?',
    answer:
      'Choose the template whose category matches your main business: haircut studio, barber shop, beauty parlour, nail studio, unisex salon, hair spa, skin clinic, makeup or bridal studio, massage and wellness, or tattoo studio. Open two or three previews, check that the sections match the services you actually sell, and start there. Every template can be customised afterwards.',
  },
];

/** Visible three-step process. `nexoraHowToSchema()` mirrors these sentences. */
export const NEXORA_HOME_STEPS: readonly { number: string; title: string; description: string }[] = [
  {
    number: '01',
    title: 'Choose a template',
    description:
      'Compare all 16 salon website templates and preview the one that matches your business type before you sign up.',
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
    title: '16 salon website templates',
    description: 'Hair, barber, beauty, nails, bridal, skin, spa, tattoo and wellness designs, each built for one salon type.',
  },
  {
    title: 'No-code customisation',
    description: 'Change branding, copy, images and business details from forms instead of code.',
  },
  {
    title: 'Services and INR pricing',
    description: 'Keep your service menu, categories, durations and prices together.',
  },
  {
    title: 'Staff profiles',
    description: 'Introduce your team with roles, experience and specialities.',
  },
  {
    title: 'Online appointment booking',
    description: 'Let customers request appointments from your website and the customer app.',
  },
  {
    title: 'Customers and recall',
    description: 'Keep booking history and contact records with customer consent.',
  },
  {
    title: 'Billing and inventory',
    description: 'Paid plans provide billing and payments; product stock and inventory tools depend on your selected plan.',
  },
  {
    title: 'WhatsApp updates',
    description: "Prepare individual WhatsApp messages for human review. Automated or bulk sending depends on your salon's configured provider integration, approved templates and customer consent.",
  },
];

/** Questions rendered in the homepage FAQ and mirrored by `FAQPage`. */
export const NEXORA_HOME_FAQS: readonly NexoraFaqEntry[] = [
  {
    question: 'What can I use for free?',
    answer: 'Preview all 16 website templates across 15 business categories without signing in. Free Forever includes a basic business profile and marketplace listing, a mini-website/storefront, service details and online booking with availability and booking management. It does not include additional staff seats, CRM, POS or inventory. The separate free salon website offer and 14-Day Standard Trial have different conditions. Check Pricing for the 16-template website and paid management features.',
  },
  {
    question: 'How many salon website templates does NEXORA include?',
    answer:
      'NEXORA includes 16 salon website templates covering 15 business categories: haircut studio, barber shop, beauty parlour, nail studio, unisex salon, men’s hair studio, hair spa, skin and aesthetic clinic, makeup studio, bridal makeup, hair colour studio, massage and wellness, tattoo and body art, lash and brow, and ayurvedic wellness. Every template can be previewed for free before you sign up.',
  },
  {
    question: 'Can I preview a template before signing up?',
    answer:
      'Yes. All 16 templates open in a full preview without an account. The preview shows the real layout, sections, sample services and pricing so you can judge the design on a phone, tablet and desktop before you create a salon account.',
  },
  {
    question: 'Do I need coding or design skills to build the website?',
    answer:
      'No. You choose a template and fill in plain forms with your salon name, services, prices, staff, timings and images. The template handles the layout, typography and mobile behaviour. Publishing, updating content and changing images never require code.',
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
