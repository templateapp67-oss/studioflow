import { NEXORA_ABOUT_FAQS } from './nexoraAboutFaqs.js';
import { NEXORA_HOME_ANSWERS, NEXORA_HOME_FAQS, NEXORA_HOME_STEPS } from './nexoraHomeContent.js';
import { nexoraOrganizationSchema } from './nexoraOrganization.js';
import {
  NEXORA_SOFTWARE_ALTERNATE_NAME,
  NEXORA_SOFTWARE_DESCRIPTION,
  NEXORA_SOFTWARE_NAME,
  nexoraFaqPageSchema,
  nexoraSoftwareApplicationSchema,
} from './nexoraStructuredData.js';
import { NEXORA_CATEGORIES, NEXORA_TEMPLATE_META, nexoraTemplatePagePath } from './nexoraTemplateCatalogue.js';

/**
 * The homepage JSON-LD graph.
 *
 * One graph per document keeps entity identity consistent: `Organization` and
 * `WebSite` anchor the brand, `SoftwareApplication` describes the product,
 * `ItemList` enumerates the 16 templates, `HowTo` mirrors the visible 3-step
 * process, `FAQPage` mirrors the visible FAQ and `WebPage.speakable` points at
 * the "Straight answers" section.
 *
 * Only verifiable facts are published. No ratings, review counts, prices beyond
 * the approved plan totals, or social profiles are invented.
 */
export function nexoraHomeSchema(origin: string) {
  const url = `${origin}/`;
  const organization = {
    ...nexoraOrganizationSchema(origin),
    logo: {
      '@type': 'ImageObject',
      '@id': `${origin}/#logo`,
      url: `${origin}/customer-icon-512.png`,
      contentUrl: `${origin}/customer-icon-512.png`,
      width: 512,
      height: 512,
      caption: 'NEXORA Salon OS logo',
    },
    image: { '@id': `${origin}/#logo` },
    areaServed: { '@type': 'Country', name: 'India' },
    knowsAbout: [
      'salon website builder',
      'salon management software',
      'salon appointment booking',
      'salon POS billing',
      'salon website templates',
      'beauty business software India',
    ],
    slogan: 'Your salon. Your website. Your brand.',
    foundingLocation: { '@type': 'Place', name: 'Jaipur, Rajasthan, India' },
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: 'NEXORA SalonOS plans',
      url: `${origin}/pricing`,
    },
    subjectOf: { '@id': `${origin}/about#webpage` },
  };

  const website = {
    '@type': 'WebSite',
    '@id': `${url}#website`,
    url,
    name: NEXORA_SOFTWARE_NAME,
    alternateName: NEXORA_SOFTWARE_ALTERNATE_NAME,
    description: NEXORA_SOFTWARE_DESCRIPTION,
    inLanguage: 'en-IN',
    publisher: { '@id': `${origin}/#organization` },
  };

  const webPage = {
    '@type': 'WebPage',
    '@id': `${url}#webpage`,
    url,
    name: 'NEXORA SalonOS | Salon Website Builder & Management Software',
    description:
      'Create a salon website with 16 NEXORA templates, then manage appointments, customers, billing, staff, inventory and WhatsApp reminders in one place.',
    isPartOf: { '@id': `${url}#website` },
    about: [{ '@id': `${origin}/#software` }, { '@id': `${origin}/#organization` }],
    primaryImageOfPage: { '@id': `${origin}/#logo` },
    inLanguage: 'en-IN',
    dateModified: '2026-12-01',
    speakable: {
      '@type': 'SpeakableSpecification',
      cssSelector: ['#straight-answers', '#home-faq'],
    },
  };

  const itemList = {
    '@type': 'ItemList',
    '@id': `${url}#templates`,
    name: 'NEXORA salon website templates',
    numberOfItems: NEXORA_TEMPLATE_META.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: NEXORA_TEMPLATE_META.map((meta, index) => {
      const category = NEXORA_CATEGORIES.find((entry) => entry.categoryId === meta.categoryId);
      return {
        '@type': 'ListItem',
        position: index + 1,
        name: meta.displayName,
        description: meta.shortDescription,
        url: `${origin}${nexoraTemplatePagePath(meta.templateId)}`,
        ...(category ? { additionalType: `https://schema.org/${category.categoryName.replace(/[^A-Za-z]/g, '')}` } : {}),
      };
    }),
  };

  const howTo = {
    '@type': 'HowTo',
    '@id': `${url}#how-to-publish`,
    name: 'How to publish a salon website with NEXORA SalonOS',
    description: 'Choose a template, add your salon details, then publish and manage the website from one workspace.',
    totalTime: 'PT30M',
    inLanguage: 'en-IN',
    step: NEXORA_HOME_STEPS.map((step, index) => ({
      '@type': 'HowToStep',
      position: index + 1,
      name: step.title,
      text: step.description,
      url: `${url}#how-it-works`,
    })),
  };

  const faq = nexoraFaqPageSchema(origin, '/', NEXORA_HOME_FAQS);

  const questionAnswer = {
    '@type': 'QAPage',
    '@id': `${url}#answers`,
    url,
    inLanguage: 'en-IN',
    mainEntity: NEXORA_HOME_ANSWERS.map((entry) => ({
      '@type': 'Question',
      name: entry.question,
      acceptedAnswer: { '@type': 'Answer', text: entry.answer },
    })),
  };

  return {
    '@context': 'https://schema.org',
    '@graph': [
      organization,
      website,
      webPage,
      nexoraSoftwareApplicationSchema(origin, {
        url,
        description: NEXORA_SOFTWARE_DESCRIPTION,
      }),
      itemList,
      howTo,
      faq,
      questionAnswer,
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: url }],
      },
    ],
  };
}

/** ID reused by the prerenderer and the client-side head writer. */
export const NEXORA_HOME_JSONLD_ID = 'nexora-home-jsonld';

/** `/about` keeps its own FAQ set; exported for the shared head writer. */
export const NEXORA_ABOUT_FAQ_COUNT = NEXORA_ABOUT_FAQS.length;
