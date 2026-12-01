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
    answer:
      'NEXORA SalonOS is a salon website builder and salon management platform for salons, spas and beauty businesses in India. You start from one of 16 ready-made website templates, add your services, staff and prices, and publish a mobile-friendly salon website. The same account also manages appointments, customer records, staff schedules and billing. Supported WhatsApp workflows depend on your salon's own configured contact or provider integration.',
  },
  {
    id: 'cost',
    question: 'How much does NEXORA SalonOS cost?',
    answer:
      'NEXORA SalonOS currently publishes four GST-inclusive annual plans, billed once per year: Lite ₹7,990/year (₹666/month equivalent), Grow ₹14,990/year (₹1,249/month equivalent), Standard ₹24,990/year (₹2,083/month equivalent) and Premium ₹49,990/year (₹4,166/month equivalent). Monthly subscription billing and online subscription checkout are not available on this website. Selecting a plan does not charge or activate a subscription.',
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
      'Publish the website on your domain, then manage appointments, customers, billing and reminders from the same workspace.',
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
    description: 'Record salon bills, payments and product stock in the workspace.',
  },
  {
    title: 'WhatsApp updates',
    description: 'Prepare individual WhatsApp messages for human review. Automated or bulk sending depends on your salon's configured provider integration, approved templates and customer consent.',
  },
];

/** Questions rendered in the homepage FAQ and mirrored by `FAQPage`. */
export const NEXORA_HOME_FAQS: readonly NexoraFaqEntry[] = [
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
      'Your owner workspace covers appointments and availability, customer records and booking history, staff profiles and schedules, services and prices, billing and payments, product inventory, gallery and customer reviews, and supported WhatsApp workflows. Website content and business records stay in one account.',
  },
  {
    question: 'How is NEXORA SalonOS priced?',
    answer:
      'There are four yearly plans in Indian rupees: Lite ₹7,990, Grow ₹14,990, Standard ₹24,990 and Premium ₹49,990 per year. Annual prices include GST and are billed once per year. Monthly equivalents are not instalments, monthly subscription billing is not available on this website, and selecting a plan does not charge or activate a subscription. The full feature comparison is on the NEXORA pricing page.',
  },
  {
    question: 'Is there an Android app for salon customers?',
    answer:
      'NEXORA offers a ready-made Android salon app with service categories, service details, straightforward navigation and an appointment booking interface. Branding, screens and workflows are confirmed during your demo, and the app is a separate offer from the website plans.',
  },
  {
    question: 'Can NEXORA SalonOS work for more than one salon branch?',
    answer:
      'NEXORA SalonOS includes branch management for salons that operate several locations, with branch-level staff schedules and bookings. Availability depends on your plan and setup, so confirm the exact branch configuration for your business during onboarding.',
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
