import { NEXORA_OFFICIAL_WHATSAPP_URL, NEXORA_OFFICIAL_WHATSAPP_NUMBER } from './whatsappContact.js';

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
    name: 'NEXORA Salon OS',
    url: `${origin}/`,
    description: 'A salon website builder and business-management platform for salons, spas and beauty businesses.',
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
    name: 'NEXORA Editorial Team',
    url: `${origin}/about`,
    description: 'The NEXORA team responsible for reviewing product information, salon setup guidance and published platform documentation.',
  };
}
