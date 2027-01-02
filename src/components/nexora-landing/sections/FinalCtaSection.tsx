import { ArrowRight, MessageCircle } from 'lucide-react';
import { Eyebrow } from '../ui';
import { useDemoDialog } from '../../nexora-pricing/DemoProvider';
import { useLandingModel } from '../LandingContentProvider';
import { trackNexoraFunnel } from '../../../lib/nexoraFunnelTracking';
import { StarBorderWrap } from '../../StarBorderWrap';
import { NexoraMagneticWrap } from '../NexoraMagneticWrap';

export function FinalCtaSection({
  id = 'get-started',
  primaryLabel,
  demoLabel = 'Request a Product Walkthrough',
}: {
  id?: string;
  primaryLabel?: string;
  demoLabel?: string;
}) {
  const { openDemo } = useDemoDialog();
  const { copy, cta, disclosures } = useLandingModel();
  return (
    <section className="sl-section sl-final" id={id} aria-labelledby="sl-final-title">
      <div className="sl-container">
        <div className="sl-final__panel">
          <Eyebrow tone="dark">YOUR NEXT STEP</Eyebrow>
          <h2 id="sl-final-title">{copy.finalTitle}</h2>
          <p>{copy.finalDescription}</p>
          <div className="sl-final__actions">
            <NexoraMagneticWrap target="salonos-final-create-website">
              <StarBorderWrap radius={14}>
                <a className="sl-btn sl-btn--accent" href={cta.signup}
                onClick={() => trackNexoraFunnel('cta_click', {
                  cta_id: 'create_salon_website',
                  placement: 'final_cta',
                  destination: cta.signup,
                })}>
                  {primaryLabel ?? 'Get Started With Nexora SalonOS'} <ArrowRight size={16} aria-hidden="true" />
                </a>
              </StarBorderWrap>
            </NexoraMagneticWrap>
            <StarBorderWrap radius={14}>
              <button type="button" className="sl-btn sl-btn--on-dark" onClick={() => {
                trackNexoraFunnel('cta_click', { cta_id: 'request_product_walkthrough', placement: 'final_cta', destination: 'walkthrough_enquiry' });
                openDemo();
              }}>
                {demoLabel} <MessageCircle size={16} aria-hidden="true" />
              </button>
            </StarBorderWrap>
          </div>
          <p className="sl-final__note">
            Annual plan prices include GST and are billed once per year; the monthly figure is only an equivalent.
            This page does not take a subscription payment or activate a paid plan.
          </p>
          <ul className="sl-final__disclosures">
            {disclosures.map((disclosure) => (
              <li key={disclosure}>{disclosure}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
