import { PRICING_FAQS } from './nexoraPricing';
import { NEXORA_BREADCRUMB_TRAILS, nexoraBreadcrumbListSchema } from './nexoraBreadcrumbs';
import { nexoraOrganizationSchema } from './nexoraOrganization';
import { nexoraFaqPageSchema, nexoraSoftwareApplicationSchema } from './nexoraStructuredData';

/**
 * Public metadata for the complete NEXORA SALONOS landing page published at
 * `/pricing`. It is shared by the client renderer and the prerenderer so the
 * two never drift apart. Only verifiable facts are described.
 */
export const NEXORA_PRICING_SEO = {
  title: 'Salon Software Pricing in INR: Lite, Grow, Standard, Premium',
  description:
    'Compare NEXORA SalonOS plans in INR for salon appointments, billing, staff, inventory and WhatsApp tools, with monthly and GST-inclusive annual pricing.',
  canonicalPath: '/pricing',
  ogImagePath: '/nexora-homepage-og.jpg',
  themeColor: '#FF2323',
} as const;

/**
 * Structured data for the landing page. The price range comes from the
 * approved annual totals, and the FAQ entries mirror the visible questions.
 * No rating, review count or address is published.
 */
export function nexoraPricingSchema(origin: string) {
  const canonicalUrl = `${origin}${NEXORA_PRICING_SEO.canonicalPath}`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      nexoraOrganizationSchema(origin),
      nexoraSoftwareApplicationSchema(origin, {
        url: canonicalUrl,
        description: NEXORA_PRICING_SEO.description,
      }),
      nexoraFaqPageSchema(
        origin,
        NEXORA_PRICING_SEO.canonicalPath,
        PRICING_FAQS.map(([question, answer]) => ({ question, answer })),
      ),
      nexoraBreadcrumbListSchema(
        origin,
        NEXORA_PRICING_SEO.canonicalPath,
        NEXORA_BREADCRUMB_TRAILS[NEXORA_PRICING_SEO.canonicalPath],
      ),
    ],
  };
}
