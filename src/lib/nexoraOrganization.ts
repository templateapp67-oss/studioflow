import { NEXORA_OFFICIAL_WHATSAPP_URL, NEXORA_OFFICIAL_WHATSAPP_NUMBER } from './whatsappContact.js';
import { NEXORA_BRAND_RELATIONSHIP, ROGENTARA_COMPANY_NAME, ROGENTARA_SHORT_DESCRIPTION } from './companyIdentity.js';

/** Verified public identity details only; no unverified address or social profiles.
 *
 * `sameAs` is intentionally absent: no Google Business Profile, Instagram or
 * other social URL has been verified for this entity. Add it only after each
 * profile is confirmed, and keep the list limited to profiles the organisation
 * actually controls.
 */
export function nexoraOrganizationSchema(origin: string) {
  return {
    '@type': 'Organization',
    '@id': `${origin}/#organization`,
    name: ROGENTARA_COMPANY_NAME,
    legalName: ROGENTARA_COMPANY_NAME,
    url: `${origin}/`,
    description: ROGENTARA_SHORT_DESCRIPTION,
    brand: {
      '@type': 'Brand',
      name: 'NEXORA SalonOS',
      description: NEXORA_BRAND_RELATIONSHIP,
      url: `${origin}/`,
    },
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      telephone: NEXORA_OFFICIAL_WHATSAPP_NUMBER,
      url: NEXORA_OFFICIAL_WHATSAPP_URL,
    },
  };
}

/** Editorial identity is a team, not an invented individual author or credential. */
export function nexoraEditorialTeamSchema(origin: string) {
  return {
    '@type': 'Organization',
    '@id': `${origin}/about#editorial-team`,
    name: 'Rogentara Editorial Team',
    url: `${origin}/about`,
    description: 'The Rogentara team responsible for reviewing company information, product capabilities and published platform documentation.',
  };
}
