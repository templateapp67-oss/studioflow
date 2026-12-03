import { NEXORA_PUBLIC_ORIGIN } from './publicSeo.js';
import { NEXORA_BREADCRUMB_TRAILS, nexoraBreadcrumbListSchema } from './nexoraBreadcrumbs.js';
import { nexoraOrganizationSchema, nexoraEditorialTeamSchema } from './nexoraOrganization.js';
import { nexoraFaqPageSchema, nexoraSoftwareApplicationSchema } from './nexoraStructuredData.js';
import { NEXORA_ABOUT_FAQS } from './nexoraAboutFaqs.js';

/**
 * Public metadata for NEXORA SALONOS marketing routes. This is the single
 * source of truth for build-time prerendering and client-side metadata.
 */
export type NexoraEcosystemPath =
  | '/about'
  | '/salon-onboarding'
  | '/salon-growth'
  | '/growth-partner-rewards'
  | '/partner-rewards';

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
  '/about': {
    path: '/about', label: 'About NEXORA', title: 'About NEXORA SalonOS | Salon Software & Website Builder',
    description: 'Learn about NEXORA SalonOS, the team behind the salon website builder and management software, plus 16 templates and the Android booking app.',
    ogImagePath: '/nexora-homepage-og.jpg', ogImageAlt: 'NEXORA Salon OS platform and salon website templates',
    themeColor: '#312347', contentMarker: 'NEXORA Editorial Team',
  },
  '/salon-onboarding': {
    path: '/salon-onboarding',
    label: 'Salon Onboarding',
    title: 'Salon Website Builder & Onboarding for India | NEXORA SalonOS',
    description:
      'Create a salon website with NEXORA SalonOS. Explore salon website templates for hair salons, barber shops, beauty parlours and nail studios. Add your brand, services, team and booking details, then preview and publish.',
    title: 'Salon Website Onboarding: Build & Publish | NEXORA SalonOS',
    description:
      'Choose a salon template, add your logo, services, staff and contact details, then preview and publish your salon website with NEXORA SalonOS.',
    ogImagePath: '/nexora-homepage-og.jpg',
    ogImageAlt: 'NEXORA SalonOS salon website builder, salon templates and brand setup',
    themeColor: '#312347',
    contentMarker: 'Your Salon Deserves a',
    contentMarker: 'Choose a website design, add your own salon branding',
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
    title: 'Growth Partner Rewards Programme for Salons | NEXORA SalonOS',
    description:
      'Explore NEXORA Growth Partner milestones, with qualifying-shop verification, approval and reward fulfilment subject to programme terms.',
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
};

export const NEXORA_ECOSYSTEM_ROUTES: readonly NexoraEcosystemPath[] = [
  '/about',
  '/salon-onboarding',
  '/salon-growth',
  '/growth-partner-rewards',
  '/partner-rewards',
];

export function nexoraEcosystemCanonicalUrl(path: NexoraEcosystemPath): string {
  return `${NEXORA_PUBLIC_ORIGIN}${NEXORA_ECOSYSTEM_SEO[path].path}`;
}

/** Structured data for the public page and its breadcrumb. */
export function nexoraEcosystemSchema(path: NexoraEcosystemPath) {
  const seo = NEXORA_ECOSYSTEM_SEO[path];
  const url = nexoraEcosystemCanonicalUrl(path);
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'WebPage',
      '@id': `${url}#webpage`,
      url,
      name: seo.title,
      description: seo.description,
      isPartOf: { '@type': 'WebSite', name: 'NEXORA SalonOS', url: `${NEXORA_PUBLIC_ORIGIN}/` },
      about: { '@type': 'SoftwareApplication', name: 'NEXORA SalonOS', applicationCategory: 'BusinessApplication', operatingSystem: 'Web' },
      primaryImageOfPage: { '@type': 'ImageObject', contentUrl: `${NEXORA_PUBLIC_ORIGIN}${seo.ogImagePath}` },
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${url}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'NEXORA SalonOS', item: `${NEXORA_PUBLIC_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: seo.label, item: url },
      ],
    },
  ];
  if (path === '/salon-onboarding') {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${url}#faq`,
      mainEntity: [
        { '@type': 'Question', name: 'Can I create a website for my beauty parlour or salon?', acceptedAnswer: { '@type': 'Answer', text: 'Yes. Choose a salon category and a suitable NEXORA website template, then add your salon details, services, images and contact information.' } },
        { '@type': 'Question', name: 'Can I use this for a barber shop or nail studio?', acceptedAnswer: { '@type': 'Answer', text: 'Yes. NEXORA includes different salon business categories and website templates, including hair salons, barber shops, beauty parlours, nail studios and other supported salon types.' } },
        { '@type': 'Question', name: 'Can I preview my website before it goes live?', acceptedAnswer: { '@type': 'Answer', text: 'Yes. Review your website design and content, check the desktop and mobile layouts, and make changes before you publish and share it.' } },
      ],
    });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
  const about = path === '/about';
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
        about: { '@id': `${url}#software` },
        primaryImageOfPage: {
          '@type': 'ImageObject',
          contentUrl: `${NEXORA_PUBLIC_ORIGIN}${seo.ogImagePath}`,
        },
        publisher: { '@id': `${NEXORA_PUBLIC_ORIGIN}/#organization` },
        ...(about ? { author: { '@id': `${NEXORA_PUBLIC_ORIGIN}/about#editorial-team` } } : {}),
      },
      ...(about ? [nexoraFaqPageSchema(NEXORA_PUBLIC_ORIGIN, path, NEXORA_ABOUT_FAQS)] : []),
      nexoraBreadcrumbListSchema(NEXORA_PUBLIC_ORIGIN, path, NEXORA_BREADCRUMB_TRAILS[path]),
    ],
  };
}
