import type { NexoraFaqEntry } from './nexoraStructuredData.js';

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
      'Yes. All 16 salon website template demos can be previewed for free without signing in. You can explore the layouts from this page and review publishing options on the SalonOS Pricing page.',
  },
  {
    question: 'Can I download the templates for free?',
    answer:
      'These are live demos for the NEXORA website builder. Check the Pricing page for access and publishing terms, or ask App Creator about the separate Android Studio source code offer.',
  },
  {
    question: 'What does the Android salon app include?',
    answer:
      'The ready-made Android app provides service categories, service details, straightforward navigation, and an appointment booking interface. Confirm the exact workflow, integrations, and deliverables in your demo.',
  },
  {
    question: 'Can I change the branding or add features?',
    answer:
      'Yes. Discuss app name, logo, colours, service categories, contact information, screens, and custom workflows with App Creator. Website and admin panel development can also be scoped separately.',
  },
  {
    question: 'How do I choose between SalonOS and the Android app?',
    answer:
      'SalonOS suits businesses that want a website builder and management tools. The Android app is a separate offer for teams that want a branded mobile booking experience. Contact the team for a walkthrough of either option.',
  },
];
