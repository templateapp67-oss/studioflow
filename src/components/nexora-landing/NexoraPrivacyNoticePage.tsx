import { useEffect } from 'react';
import {
  clearRouteJsonLd,
  NEXORA_PUBLIC_ORIGIN,
  setCanonicalLink,
  setRobotsMeta,
} from '../../lib/publicSeo';
import { NEXORA_PRIVACY_NOTICE_VERSION } from '../../lib/nexoraPrivacyNotice';
import { SiteHeader } from './sections/SiteHeader';
import { NexoraBreadcrumbs } from './sections/NexoraBreadcrumbs';
import { NEXORA_KNOWLEDGE_BASE_URL } from '../../lib/nexoraSupport';
import { NEXORA_OFFICIAL_WHATSAPP_URL } from '../../lib/whatsappContact';
import './nexoraLanding.css';

// Kept identical to the prerendered document so hydration cannot replace a
// different headline in the tab and in the OG tags.
const PAGE_TITLE = 'Privacy notice | NEXORA SalonOS';
const PAGE_DESCRIPTION =
  'How NEXORA SalonOS collects, stores and deletes demo request details and Partner Rewards competition entries.';

/**
 * Public privacy notice for the demo-request form.
 *
 * The page states exactly what the lead service stores, where it is stored,
 * how long it is kept and how a visitor can have it removed. It deliberately
 * contains no contact address that is not configured, no tracking claim and
 * no promise the business has not approved.
 */
export function NexoraPrivacyNoticePage() {
  useEffect(() => {
    document.title = PAGE_TITLE;
    const upsertMeta = (attribute: 'name' | 'property', key: string, content: string) => {
      let node = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
      if (!node) {
        node = document.createElement('meta');
        node.setAttribute(attribute, key);
        document.head.appendChild(node);
      }
      node.setAttribute('content', content);
    };
    upsertMeta('name', 'description', PAGE_DESCRIPTION);
    setRobotsMeta('index,follow');
    upsertMeta('property', 'og:type', 'website');
    upsertMeta('property', 'og:site_name', 'NEXORA SALONOS');
    upsertMeta('property', 'og:title', PAGE_TITLE);
    upsertMeta('property', 'og:description', PAGE_DESCRIPTION);
    upsertMeta('property', 'og:url', `${NEXORA_PUBLIC_ORIGIN}/privacy`);
    upsertMeta('property', 'og:image', `${NEXORA_PUBLIC_ORIGIN}/nexora-homepage-og.jpg`);
    upsertMeta('property', 'og:image:width', '1200');
    upsertMeta('property', 'og:image:height', '630');
    upsertMeta('property', 'og:image:alt', 'NEXORA SALONOS salon management software');
    upsertMeta('name', 'twitter:image', `${NEXORA_PUBLIC_ORIGIN}/nexora-homepage-og.jpg`);
    upsertMeta('name', 'twitter:image:alt', 'NEXORA SALONOS salon management software');
    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', PAGE_TITLE);
    upsertMeta('name', 'twitter:description', PAGE_DESCRIPTION);

    setCanonicalLink(`${NEXORA_PUBLIC_ORIGIN}/privacy`);
    clearRouteJsonLd();
  }, []);

  return (
    <div className="sl-page">
      <a className="sl-skip" href="#sl-main">
        Skip to main content
      </a>
      <SiteHeader
        currentPath="/privacy"
        links={[
          { label: 'Pricing', href: '/pricing', external: true },
          { label: 'Product', href: '/salon-os', external: true },
          { label: 'Sign in', href: '/login', external: true },
        ]}
        showLogin={false}
        showPrimaryAction={false}
        showHelpCentre={false}
        brand={(
          <span className="sl-brand">
            <span className="sl-brand__mark" aria-hidden="true">N</span>
            <span className="sl-brand__text">
              <strong>NEXORA</strong>
              <span>SALONOS</span>
            </span>
          </span>
        )}
        brandLabel="NEXORA Salon OS home"
      />

      <main id="sl-main" tabIndex={-1} className="sl-main">
        <section className="sl-section">
          <div className="sl-container">
            <NexoraBreadcrumbs path="/privacy" />
            <span className="sl-section-kicker">LEGAL</span>
            <h1 className="sl-section__title">Privacy notice</h1>
            <p className="sl-section__lead">
              This notice describes what happens to the details you send with a demo request on this website.
              Version {NEXORA_PRIVACY_NOTICE_VERSION}.
            </p>

            <div className="sl-prose">
              <h2>What is collected</h2>
              <p>
                When you submit the demo request form we store your name, your email address, your salon or
                business name, and — only if you fill them in — your phone number and city. We also store the
                page you submitted the form from, the time of the request and the version of this notice that
                was in force. A marketing campaign is only recorded when the URL of the page you came from
                contains one.
              </p>

              <h2>Website chat and WhatsApp support</h2>
              <p>
                The website also offers a chat widget provided by Tawk.to. If you use the chat, the messages and
                contact details you choose to share are handled through Tawk.to's service under its own privacy
                policy. WhatsApp conversations are handled by WhatsApp and, when connected, the NEXORA support
                inbox provider. Do not send passwords, one-time codes, card details or other sensitive information
                through public chat.
              </p>
              <p>
                Read the <a href="https://www.tawk.to/privacy-policy/" target="_blank" rel="noopener noreferrer">Tawk.to Privacy Policy</a>
                and <a href="https://www.whatsapp.com/legal/" target="_blank" rel="noopener noreferrer">WhatsApp Legal Resources</a>
                for information about those services.
              </p>
              <h2>Optional website analytics</h2>
              <p>
                Microsoft Clarity is not loaded until you choose “Accept optional analytics” in the
                Cookie settings control. If you reject before accepting, NEXORA does not add the Clarity loader.
                If you withdraw after Clarity has loaded, NEXORA sends the current Consent V2 denied signal.
                Microsoft documents that Clarity can then use limited cookieless measurement without writing
                its persistent first-party or third-party cookies. NEXORA also stops sending its gtag/dataLayer
                funnel and marketing events after rejection. You can reopen Cookie settings at any time from
                the floating control. Your preference is stored in this browser and is not linked by this
                control to a customer, salon, booking or owner account.
              </p>
              <p>
                The demo request form may also display Cloudflare Turnstile human verification when it is
                configured. In that case, the verification script is loaded from Cloudflare for the form
                challenge. See the <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer">Cloudflare Privacy Policy</a>.
              </p>
              <p>
                Learn more about Clarity's consent handling in the
                <a href="https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-consent-api-v2" target="_blank" rel="noopener noreferrer"> Microsoft Clarity consent documentation</a>
                and review the <a href="https://privacy.microsoft.com/en-us/privacystatement" target="_blank" rel="noopener noreferrer">Microsoft Privacy Statement</a>.
              </p>

              <h2>Partner Rewards competition entries</h2>
              <p>
                Entering the NEXORA Partner Rewards competition is separate from a demo request. The official
                registration form stores the salon name, Jaipur area, complete address and salon category you
                type, the short introduction you write, and the profile-visibility choices you make. The entry
                is linked to the NEXORA owner account you are signed in to, so an authorised competitor report
                card can be matched to the right salon.
              </p>
              <p>
                Approved competitors always see each other&rsquo;s salon name, Competition ID, position, score and
                verified performance metrics; that is the condition of entering. The public NEXORA Jaipur salon
                directory is different: your salon appears there only while you keep the public profile switch on,
                and switching it off again removes the public listing. An entry is kept with the competition cycle
                it belongs to so past results stay verifiable, and the consent timestamps for report-card sharing
                and public visibility are stored with it.
              </p>

              <h2>Why it is collected</h2>
              <p>
                The details are used for one purpose: to answer your demo request and to plan the conversation
                that follows it. No marketing newsletter is sent from this form and your details are never sold
                or handed to a third-party advertising network.
              </p>

              <h2>Where it is stored</h2>
              <p>
                The request is written to a private lead register in the Nexora Supabase project that powers
                this website. The register is not readable by visitors: the browser submits the request through
                a validated submission service, and only an authorised manager of the register can open it.
              </p>
              <p>
                If a customer relationship system is connected for follow-up, the stored request is forwarded
                to it with a server-side credential. The forwarding step never replaces the stored register
                entry, so a failure there cannot lose your request.
              </p>

              <h2>How long it is kept</h2>
              <p>
                A demo request is kept for 180 days from the day it was received and is then deleted. If you
                ask us to delete it earlier, the request is removed as soon as an authorised manager processes
                the request, and the deletion is recorded in the register&rsquo;s audit trail.
              </p>

              <h2>Spam protection</h2>
              <p>
                When Cloudflare Turnstile is configured, the demo form loads its human-verification challenge
                from Cloudflare. The submission service also limits how many requests one connection may send
                in a short period. For that purpose it stores a salted hash of the connection address for ten
                minutes. The address itself is not written to the lead register by that rate-limit record.
              </p>

              <h2>Your choices</h2>
              <p>
                You can change your optional analytics decision at any time through Cookie settings. For a copy,
                correction or deletion request relating to a demo enquiry or Partner Rewards entry, contact
                NEXORA through the published support options below and ask for the privacy-request instructions.
                A dedicated privacy-request form or privacy email is not currently published, so do not use the
                demo-enquiry form as a substitute for a privacy request. Share only the minimum reference needed
                to identify the record; never send passwords, OTPs, UPI PINs or payment credentials.
              </p>

              <h2>Scope of this notice</h2>
              <p>
                This published notice describes demo requests, user-initiated website chat and WhatsApp support,
                the optional analytics choice on this website, and NEXORA Partner Rewards competition entries. It is
                not a complete explanation of every data flow in salon booking, customer accounts, owner workspaces,
                staff tools, AI features or third-party marketplace and job-portal services. Do not assume the
                collection, storage or deletion periods described for demo requests apply to those separate product
                workflows. A consolidated platform privacy notice, complete provider/data-flow schedule and dedicated
                privacy-request intake are still pending review and publication. Review the applicable in-product
                notices and ask NEXORA support for current product-specific information before submitting additional
                personal or sensitive data.
              </p>

              <h2>Changes to this notice</h2>
              <p>
                When this notice changes, its version number changes with it, and the version that applied to
                your request is stored together with it.
              </p>
            </div>

            <p>
              <a className="sl-btn sl-btn--primary" href="/pricing">
                Back to pricing
              </a>
            </p>
          </div>
        </section>
      </main>

      <footer className="sl-footer">
        <div className="sl-container">
          <p className="sl-footer__copy">© {new Date().getFullYear()} Nexora SalonOS.</p>
          <nav className="sl-footer__nav" aria-label="Footer">
            <a href="/pricing">Pricing</a>
            <a href="/salon-os">Product</a>
            <a href={NEXORA_KNOWLEDGE_BASE_URL} target="_blank" rel="noopener noreferrer">Help Centre</a>
            <a href={NEXORA_OFFICIAL_WHATSAPP_URL} target="_blank" rel="noopener noreferrer">WhatsApp Support</a>
            <a href="/login">Sign in</a>
            <a href="/">Home</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
