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
      'Yes. All 16 salon website template demos can be previewed for free on the dedicated Salon Website Templates page. Review website publishing conditions there and on the SalonOS Pricing page.',
  },
  {
    question: 'Can I download the templates for free?',
    answer:
      'These are live website demos, not downloadable template packs. Visit the dedicated Salon Website Templates page to open each demo and review website publishing conditions. The Android Studio source code is a separate offer.',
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
