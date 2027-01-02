import { NEXORA_PUBLIC_ORIGIN } from './publicSeo.js';
import { NEXORA_BREADCRUMB_TRAILS, nexoraBreadcrumbListSchema } from './nexoraBreadcrumbs.js';
import { nexoraOrganizationSchema, nexoraEditorialTeamSchema } from './nexoraOrganization.js';
import { nexoraFaqPageSchema, nexoraSoftwareApplicationSchema } from './nexoraStructuredData.js';
import { NEXORA_ABOUT_FAQS } from './nexoraAboutFaqs.js';
import { GROWTH_PARTNER_FAQS } from './nexoraGrowthPartnerFaqs.js';
import { ROGENTARA_COMPANY_NAME } from './companyIdentity.js';

/**
 * Public metadata for NEXORA SALONOS marketing routes. This is the single
 * source of truth for build-time prerendering and client-side metadata.
 */
export type NexoraEcosystemPath =
  | '/about'
  | '/salon-onboarding'
  | '/salon-growth'
  | '/growth-partner-rewards'
  | '/partner-rewards'
  | '/b2b-beauty-marketplace'
  | '/salon-job-portal'
  | '/growth-partner-network'
  | '/reviews';

export interface NexoraEcosystemSeo {
  path: NexoraEcosystemPath;
  label: string;
  title: string;
  description: string;
  ogImagePath: string;
  ogImageAlt: string;
  themeColor: string;
  /**
   * Sentence that must be present in the rendered copy of this route and absent
   * from its siblings. The prerenderer fails the build when a document is
   * produced from the wrong route, and the verification suite asserts the same
   * thing against the emitted files.
   *
   * The hero headline is rendered word by word (each word sits in its own mask
   * span for the title-demote motion), so it is no longer a contiguous string
   * in the document. Each of these markers is taken from the lead sentence,
   * which is plain text in the same hero and still unique to its route.
   */
  contentMarker: string;
}

export const NEXORA_ECOSYSTEM_SEO: Readonly<Record<NexoraEcosystemPath, NexoraEcosystemSeo>> = {
  '/reviews': {
    path: '/reviews', label: 'Reviews', title: 'Customer Reviews | NEXORA SalonOS',
    description: 'NEXORA SalonOS customer feedback will be published after verification and permission.',
    ogImagePath: '/nexora-homepage-og.jpg', ogImageAlt: 'NEXORA SalonOS',
    themeColor: '#312347', contentMarker: 'Verified salon feedback will appear here only with permission.',
  },
  '/about': {
    path: '/about',
    label: 'About Rogentara',
    title: `${ROGENTARA_COMPANY_NAME} | NEXORA SalonOS`,
    description: 'Discover Rogentara Technologies Private Limited, an India-based technology company building software, AI-powered tools and automation for businesses.',
    ogImagePath: '/nexora-homepage-og.jpg',
    ogImageAlt: 'Rogentara Technologies and the NEXORA SalonOS product brand',
    themeColor: '#312347',
    contentMarker: 'NEXORA SalonOS is our product brand for the salon and wellness industry.',
  },
  '/salon-onboarding': {
    path: '/salon-onboarding',
    label: 'Salon Website Templates',
    title: '16 Salon Website Templates in India | NEXORA SalonOS',
    description:
      'Explore 16 salon website previews across 15 categories. Review customisation, publishing eligibility, domain connection from Grow and domain costs.',
    ogImagePath: '/nexora-homepage-og.jpg',
    ogImageAlt: 'NEXORA SalonOS salon website builder, salon templates and brand setup',
    themeColor: '#312347',
    contentMarker: 'Your Salon Deserves a',
  },
  '/salon-growth': {
    path: '/salon-growth',
    label: 'Salon Growth',
    title: 'Salon Customer Retention & Growth Tools | NEXORA SalonOS',
    description:
      'Organise salon customer records, booking history and recall with NEXORA SalonOS. Retention features depend on setup, plan and customer consent.',
    ogImagePath: '/nexora-homepage-og.jpg',
    ogImageAlt: 'NEXORA SalonOS salon customer and booking tools',
    themeColor: '#312347',
    contentMarker: 'Nexora helps salons organise customer relationships',
  },
  '/growth-partner-rewards': {
    path: '/growth-partner-rewards',
    label: 'Growth Partner Rewards',
    title: 'Growth Partner Commission & Rewards | NEXORA SalonOS',
    description:
      'Learn how Nexora Growth Partner commission uses verified salon collections. See the 15-day activation model, recurring share and milestone reward rules.',
    ogImagePath: '/nexora-homepage-og.jpg',
    ogImageAlt: 'NEXORA Growth Partner reward programme',
    themeColor: '#312347',
    contentMarker: 'Salon Onboarding Se',
  },
  '/partner-rewards': {
    path: '/partner-rewards',
    label: 'Partner Rewards & Recognition',
    title: 'NEXORA Partner Rewards | Top Salon Jaipur',
    description: 'Explore NEXORA salon partner rewards, a fixed 90-day Top Salon Jaipur competition, approved participant report cards and owner-controlled public salon profiles.',
    // Use the raster social card: many social crawlers do not support SVG images.
    ogImagePath: '/nexora-homepage-og.jpg',
    ogImageAlt: 'NEXORA SALONOS salon management software',
    themeColor: '#24172d',
    contentMarker: 'Your Growth Deserves',
  },
  '/b2b-beauty-marketplace': {
    path: '/b2b-beauty-marketplace',
    label: 'B2B Beauty Marketplace',
    title: 'B2B Beauty Products & Salon Supplies Marketplace | NEXORA',
    description: 'Explore NEXORA’s B2B Beauty Marketplace for salon supplies. Learn buyer and supplier journeys and review listing-specific enquiries, orders and terms.',
    ogImagePath: '/nexora-homepage-og.jpg',
    ogImageAlt: 'NEXORA beauty-business ecosystem and salon marketplace',
    themeColor: '#312347',
    contentMarker: 'Discover beauty products and salon business supplies through the NEXORA B2B Beauty Marketplace.',
  },
  '/salon-job-portal': {
    path: '/salon-job-portal',
    label: 'Salon Job Portal',
    title: 'Salon Jobs & Beauty Professional Opportunities | NEXORA',
    description: 'Explore employer and beauty-professional journeys in the NEXORA Salon Job Portal. Listing, application and privacy terms depend on the portal workflow.',
    ogImagePath: '/nexora-homepage-og.jpg',
    ogImageAlt: 'NEXORA SalonOS connecting salon businesses and beauty professionals',
    themeColor: '#312347',
    contentMarker: 'Explore salon hiring and beauty professional opportunities through the NEXORA Salon Job Portal.',
  },
  '/growth-partner-network': {
    path: '/growth-partner-network',
    label: 'Growth Partner Network',
    title: 'NEXORA Growth Partner Network | Referral Programme & Terms',
    description: 'Explore the NEXORA Growth Partner referral programme, 15-day qualification, claim review and commission-based rewards. Earnings and payouts are not guaranteed.',
    ogImagePath: '/nexora-homepage-og.jpg',
    ogImageAlt: 'NEXORA Growth Partner Network programme information',
    themeColor: '#312347',
    contentMarker: 'Explore the NEXORA Growth Partner Network and understand the conditions that apply before joining.',
  },
};

export const NEXORA_ECOSYSTEM_ROUTES: readonly NexoraEcosystemPath[] = [
  '/about',
  '/salon-onboarding',
  '/salon-growth',
  '/growth-partner-rewards',
  '/partner-rewards',
  '/b2b-beauty-marketplace',
  '/salon-job-portal',
  '/growth-partner-network',
  '/reviews',
];

export function nexoraEcosystemCanonicalUrl(path: NexoraEcosystemPath): string {
  return `${NEXORA_PUBLIC_ORIGIN}${NEXORA_ECOSYSTEM_SEO[path].path}`;
}

/** Structured data for the public page and its breadcrumb. */
export function nexoraEcosystemSchema(path: NexoraEcosystemPath) {
  const seo = NEXORA_ECOSYSTEM_SEO[path];
  const url = nexoraEcosystemCanonicalUrl(path);
  const about = path === '/about';
  const onboardingFaqs = [
    {
      question: 'Can I create a website for my beauty parlour or salon?',
      answer: 'Yes. Choose a salon category and a suitable NEXORA website template, then add your salon details, services, images and contact information.',
    },
    {
      question: 'Can I use this for a barber shop or nail studio?',
      answer: 'Yes. NEXORA includes different salon business categories and website templates, including hair salons, barber shops, beauty parlours, nail studios and other supported salon types.',
    },
    {
      question: 'Can I add my own salon photos and logo?',
      answer: 'Yes. Add your own brand details and suitable photos while setting up your salon website. Use images you own or have permission to publish.',
    },
    {
      question: 'Will customers be able to book appointments online?',
      answer: 'Booking options depend on your account setup, staff schedules, services and enabled features. Review the booking flow before publishing your website.',
    },
    {
      question: 'Can I preview my website before it goes live?',
      answer: 'Yes. Review your website design and content, check the desktop and mobile layouts, and make changes before you publish and share it.',
    },
  ];

  return {
    '@context': 'https://schema.org',
    '@graph': [
      nexoraOrganizationSchema(NEXORA_PUBLIC_ORIGIN),
      ...(about ? [nexoraEditorialTeamSchema(NEXORA_PUBLIC_ORIGIN)] : []),
      nexoraSoftwareApplicationSchema(NEXORA_PUBLIC_ORIGIN, { url, description: seo.description }),
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: seo.title,
        description: seo.description,
        isPartOf: {
          '@type': 'WebSite',
          name: 'NEXORA SalonOS',
          url: `${NEXORA_PUBLIC_ORIGIN}/`,
        },
        about: about ? { '@id': `${NEXORA_PUBLIC_ORIGIN}/#organization` } : { '@id': `${url}#software` },
        primaryImageOfPage: {
          '@type': 'ImageObject',
          contentUrl: `${NEXORA_PUBLIC_ORIGIN}${seo.ogImagePath}`,
        },
        publisher: { '@id': `${NEXORA_PUBLIC_ORIGIN}/#organization` },
        ...(about ? { author: { '@id': `${NEXORA_PUBLIC_ORIGIN}/about#editorial-team` } } : {}),
      },
      ...(about ? [nexoraFaqPageSchema(NEXORA_PUBLIC_ORIGIN, path, NEXORA_ABOUT_FAQS)] : []),
      ...(path === '/growth-partner-rewards'
        ? [nexoraFaqPageSchema(NEXORA_PUBLIC_ORIGIN, path, GROWTH_PARTNER_FAQS)]
        : []),
      ...(path === '/salon-onboarding'
        ? [{
            '@type': 'FAQPage',
            '@id': `${url}#faq`,
            mainEntity: onboardingFaqs.map(({ question, answer }) => ({
              '@type': 'Question',
              name: question,
              acceptedAnswer: { '@type': 'Answer', text: answer },
            })),
          }]
        : []),
      nexoraBreadcrumbListSchema(NEXORA_PUBLIC_ORIGIN, path, NEXORA_BREADCRUMB_TRAILS[path]),
    ],
  };
}
