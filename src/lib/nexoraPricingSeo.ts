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
  title: 'SalonOS Pricing & 10% Partner QR Commission | Nexora',
  description:
    'Compare Nexora SalonOS subscription prices and the partner QR model: 10% Nexora commission, 90% salon share and a ₹1,000 daily qualification benchmark.',
  canonicalPath: '/pricing',
  ogImagePath: '/nexora-pricing-qr-commission-og.jpg',
  ogImageAlt: 'Nexora SalonOS partner QR payments: 10% Nexora, 90% salon and a ₹1,000 daily QR benchmark.',
  ogImageWidth: 1200,
  ogImageHeight: 630,
  themeColor: '#0B0A1F',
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
