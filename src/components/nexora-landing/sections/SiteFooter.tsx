import { ArrowRight } from 'lucide-react';
import { RogentaraSocialLinks } from './RogentaraSocialLinks';
import { NexoraMark } from '../ui';
import { useDemoDialog } from '../../nexora-pricing/DemoProvider';
import { useLandingModel } from '../LandingContentProvider';
import { NEXORA_KNOWLEDGE_BASE_URL } from '../../../lib/nexoraSupport';
import { NEXORA_OFFICIAL_WHATSAPP_URL } from '../../../lib/whatsappContact';
import { NEXORA_BRAND_RELATIONSHIP, ROGENTARA_COMPANY_NAME, ROGENTARA_SHORT_DESCRIPTION } from '../../../lib/companyIdentity';

/**
 * Legal documents NEXORA has not published yet. The published privacy notice
 * is linked from the "Legal" footer navigation group above, so this column must
 * never repeat it as unavailable.
 */
const UNPUBLISHED_LEGAL_DOCUMENTS = ['Terms and Conditions', 'Refund Policy'];

export function SiteFooter() {
  const { openDemo } = useDemoDialog();
  const { footerNav, footerDescription, cta } = useLandingModel();
  const year = new Date().getFullYear();
  const copyright = '© ' + year + ' ' + ROGENTARA_COMPANY_NAME + '. All rights reserved.';

  return (
    <footer className="sl-footer">
      <div className="sl-container">
        <div className="sl-footer__main">
          <div className="sl-footer__brand">
            <a href="/">
              <NexoraMark tone="dark" />
            </a>
            <p>{footerDescription}</p>
            <p className="mt-3 text-sm font-bold">{ROGENTARA_COMPANY_NAME}</p>
            <p className="mt-1 text-sm">{ROGENTARA_SHORT_DESCRIPTION}</p>
            <p className="mt-2 text-xs">{NEXORA_BRAND_RELATIONSHIP}</p>
            <a className="mt-3 inline-block" href="/about">About Rogentara</a>
            <a href="/why-nexora">Compare Nexora</a>
            <div className="sl-footer__actions">
              <a className="sl-btn sl-btn--accent" href={cta.signup}>
                Get Started <ArrowRight size={15} aria-hidden="true" />
              </a>
              <button type="button" className="sl-btn sl-btn--on-dark" onClick={() => openDemo()}>
                Book a Demo
              </button>
            </div>
          </div>

          {footerNav.map((group) => (
            <nav key={group.title} className="sl-footer__nav" aria-label={`${group.title} links`}>
              <h2>{group.title}</h2>
              <ul>
                {group.links.map((link) => (
                  <li key={`${group.title}-${link.label}`}>
                    <a href={link.href}>{link.label}</a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="sl-footer__legal">
          <div>
            <h2>Legal</h2>
            <ul>
              {UNPUBLISHED_LEGAL_DOCUMENTS.map((label) => (
                <li key={label} className="sl-footer__unavailable">
                  <span>{label}</span>
                  <small>Not published yet</small>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2>Social</h2>
            <p>Follow Rogentara and NEXORA for product updates and announcements.</p>
            <RogentaraSocialLinks className="mt-3" />
          </div>
          <div>
            <h2>Support</h2>
            <p>
              Browse product guides in the <a href={NEXORA_KNOWLEDGE_BASE_URL} target="_blank" rel="noopener noreferrer">NEXORA Help Centre</a>,
              or open the Contact NEXORA support panel for WhatsApp and optional Tawk.to Live Chat. For a walkthrough,
              use the demo request form on this page.
            </p>
            <p><a href={NEXORA_OFFICIAL_WHATSAPP_URL} target="_blank" rel="noopener noreferrer">WhatsApp support · +91 7852877721</a></p>
          </div>
        </div>

        <div className="sl-footer__bottom">
          <p>{copyright}</p>
          <p>Made for salon, spa and beauty businesses in India.</p>
        </div>
      </div>
    </footer>
  );
}
