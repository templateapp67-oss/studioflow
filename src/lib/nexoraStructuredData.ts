import { PRICING_PLANS } from './nexoraPricing.js';
import { NEXORA_PRODUCT_DESCRIPTION, NEXORA_PRODUCT_FEATURES } from './nexoraProductPositioning.js';

/**
 * Shared JSON-LD builders for the public NEXORA SalonOS marketing routes.
 *
 * The product is one thing — a web application sold in INR — so the
 * `SoftwareApplication` node is built once here instead of being re-typed per
 * route. Every caller supplies the canonical URL of the page that renders the
 * node, which keeps `url`, `@id` and the document canonical in agreement (the
 * emitted-content verification suite asserts that agreement).
 *
 * Only verifiable facts are published: the approved annual totals already used
 * by the pricing page, the application category, the browser platform and the
 * India service area. No rating, review count, download count or trial claim is
 * invented.
 */

export const NEXORA_SOFTWARE_NAME = 'NEXORA SalonOS';
export const NEXORA_SOFTWARE_ALTERNATE_NAME = 'NEXORA Salon OS';
export const NEXORA_SOFTWARE_DESCRIPTION = NEXORA_PRODUCT_DESCRIPTION;

export interface NexoraSoftwareApplicationOptions {
  /** Canonical URL of the page that embeds this node. Defaults to the homepage. */
  url?: string;
  description?: string;
  /** Approved plans; defaults to the commercial configuration in `nexoraPricing.ts`. */
  plans?: readonly { annualTotal: number }[];
  /** Set false only for a page that must not publish offers. */
  includeOffers?: boolean;
}

/**
 * `SoftwareApplication` node with the approved INR price range.
 *
 * Prices are the GST-inclusive annual totals from `PRICING_PLANS` — the same
 * numbers the pricing page renders. They are published as an `AggregateOffer`
 * because the product is sold in tiers, not at a single price.
 */
export function nexoraSoftwareApplicationSchema(
  origin: string,
  options: NexoraSoftwareApplicationOptions = {},
) {
  const url = options.url ?? `${origin}/`;
  const plans = options.plans?.length ? options.plans : PRICING_PLANS;
  const totals = plans
    .map((plan) => plan.annualTotal)
    .filter((total) => Number.isFinite(total) && total > 0);

  const node: Record<string, unknown> = {
    '@type': 'SoftwareApplication',
    '@id': `${url}#software`,
    name: NEXORA_SOFTWARE_NAME,
    alternateName: NEXORA_SOFTWARE_ALTERNATE_NAME,
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Salon Management Software',
    featureList: NEXORA_PRODUCT_FEATURES,
    operatingSystem: 'Web',
    url,
    description: options.description ?? NEXORA_SOFTWARE_DESCRIPTION,
    inLanguage: 'en-IN',
    areaServed: { '@type': 'Country', name: 'India' },
    publisher: { '@id': `${origin}/#organization` },
    // `downloadUrl` / `installUrl` are intentionally absent until a verified
    // Play Store (or other store) listing exists. Do not point them at the
    // Android app offer on /about: that is a bespoke build, not a store listing.
  };

  if (options.includeOffers !== false && totals.length) {
    node.offers = {
      '@type': 'AggregateOffer',
      priceCurrency: 'INR',
      lowPrice: String(Math.min(...totals)),
      highPrice: String(Math.max(...totals)),
      offerCount: totals.length,
      url: `${origin}/pricing`,
    };
  }

  return node;
}

export interface NexoraFaqEntry {
  question: string;
  answer: string;
}

/**
 * `FAQPage` node for questions that are visibly rendered on the same page.
 * Google's structured-data policy requires the Q&A to be present in the page
 * body, so this helper is only called by routes that render an FAQ section.
 */
export function nexoraFaqPageSchema(
  origin: string,
  path: string,
  faqs: readonly NexoraFaqEntry[],
) {
  const url = `${origin}${path}`;
  return {
    '@type': 'FAQPage',
    '@id': `${url}#faq`,
    url,
    mainEntity: faqs.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}
