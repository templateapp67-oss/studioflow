import { ArrowRight, Check, Info } from 'lucide-react';
import { NEXORA_LANDING_COPY } from '../../../lib/nexoraLandingContent';
import { Eyebrow } from '../ui';
import { useLandingModel } from '../LandingContentProvider';
import { WorkspaceIllustration } from './WorkspaceIllustration';
import { useDemoDialog } from '../../nexora-pricing/DemoProvider';
import { NexoraBreadcrumbs } from './NexoraBreadcrumbs';
import { trackNexoraFunnel } from '../../../lib/nexoraFunnelTracking';
import { StarBorderWrap } from '../../StarBorderWrap';
import { NexoraMagneticWrap } from '../NexoraMagneticWrap';

const HERO_POINTS = [
  'Appointments from your own salon website',
  'POS billing, invoices and payment records',
  'Customer profiles, staff schedules and stock',
  'Appointment, revenue and inventory reporting',
];

export function HeroSection({
  primaryLabel,
  primaryHref,
  secondaryLabel,
  secondaryHref,
  secondaryAction = 'link',
}: {
  primaryLabel?: string;
  primaryHref?: string;
  secondaryLabel?: string;
  secondaryHref?: string;
  /** `demo` opens the request-a-demo dialog instead of following a link. */
  secondaryAction?: 'link' | 'demo';
}) {
  const { copy, cta } = useLandingModel();
  const { openDemo } = useDemoDialog();
  const heroPrimary = primaryLabel ?? 'Create My Salon Website';
  const heroSecondary = secondaryLabel ?? copy.heroSecondary;

  return (
    <section id="product-demo" className="sl-hero" aria-labelledby="sl-hero-title">
      <div className="sl-container sl-hero__inner">
        <div className="sl-hero__copy">
          <NexoraBreadcrumbs path="/salon-os" />
          <Eyebrow>{copy.heroEyebrow}</Eyebrow>
          <h1 id="sl-hero-title">{NEXORA_LANDING_COPY.heroTitle}</h1>
          <p className="sl-hero__lead">{NEXORA_LANDING_COPY.heroDescription}</p>
          <div className="sl-hero__actions">
            <NexoraMagneticWrap target="salonos-hero-create-website">
              <StarBorderWrap radius={14}>
                <a className="sl-btn sl-btn--primary" href={primaryHref ?? cta.signup}
                onClick={() => trackNexoraFunnel('cta_click', {
                  cta_id: 'create_salon_website',
                  placement: 'salonos_hero',
                  destination: primaryHref ?? cta.signup,
                })}>
                  {heroPrimary} <ArrowRight size={16} aria-hidden="true" />
                </a>
              </StarBorderWrap>
            </NexoraMagneticWrap>
            {secondaryAction === 'demo' ? (
              <button type="button" className="sl-btn sl-btn--secondary" onClick={() => {
                trackNexoraFunnel('cta_click', { cta_id: 'request_product_walkthrough', placement: 'salonos_hero', destination: 'walkthrough_enquiry' });
                openDemo();
              }}>
                {heroSecondary} <ArrowRight size={16} aria-hidden="true" />
              </button>
            ) : (
              <a className="sl-btn sl-btn--secondary" href={secondaryHref ?? '#features'}
                onClick={() => trackNexoraFunnel('cta_click', {
                  cta_id: 'explore_features',
                  placement: 'salonos_hero',
                  destination: secondaryHref ?? '#features',
                })}>
                {heroSecondary} <ArrowRight size={16} aria-hidden="true" />
              </a>
            )}
          </div>
          <p className="sl-hero__cta-note">Preview the product first. Creating an account does not charge a NEXORA subscription.</p>
          <ul className="sl-hero__points">
            {HERO_POINTS.map((point) => (
              <li key={point}>
                <span aria-hidden="true">
                  <Check size={12} strokeWidth={3} />
                </span>
                {point}
              </li>
            ))}
          </ul>
        </div>

        <div className="sl-hero__visual">
          <WorkspaceIllustration />
          <p className="sl-hero__note">
            <Info size={14} aria-hidden="true" />
            {copy.heroNote}
          </p>
        </div>
      </div>
    </section>
  );
}
