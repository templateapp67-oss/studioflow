import { GROWTH_PARTNER_QUALIFICATION_RULES as qualification } from '../../../lib/nexoraGrowthPartnerFaqs';
import { marketplaceSplitLabel, marketplaceCommissionPercent as commissionPercent, marketplaceSalonPercent as salonPercent, MARKETPLACE_COMMISSION_MODEL, SUBSCRIPTION_COMMISSION_BPS } from '../../../lib/nexoraPricing';
import './qrCommissionSection.css';

const directBookingCommissionPercent = SUBSCRIPTION_COMMISSION_BPS / 100;
const marketplaceEnrollmentOpen = MARKETPLACE_COMMISSION_MODEL.enrollmentConfigured;

export function QrCommissionSection() {
  return (
    <>
    <section className="sl-section sl-qr-commission" id="qr-commission" aria-labelledby="sl-qr-commission-title">
      <div className="sl-container">
        <div className="sl-qr-commission__hero">
          <div className="sl-qr-commission__intro">
            <p className="sl-eyebrow">BOOKING COMMISSION MODELS</p>
            <h2 id="sl-qr-commission-title">Know which bookings carry commission.</h2>
            <p>
              Paid SalonOS subscription plans carry {directBookingCommissionPercent}% NEXORA booking commission on direct bookings through the salon's own channels.
            </p>
            <p>
              The separate Marketplace Partner booking programme has a planned {commissionPercent}% NEXORA commission and {salonPercent}% salon share on eligible partner bookings only, before applicable fees, taxes and settlement adjustments.
            </p>
            <div className="sl-qr-commission__split" aria-hidden="true">
              <span style={{ flexGrow: salonPercent }} />
              <span style={{ flexGrow: commissionPercent }} />
            </div>
            <div className="sl-qr-commission__legend" aria-hidden="true">
              <span>{salonPercent}% Salon</span>
              <span>{commissionPercent}% NEXORA</span>
            </div>
            <p className="sl-qr-commission__note">
              {marketplaceEnrollmentOpen
                ? 'Marketplace Partner enrollment follows its published eligibility and agreement terms.'
                : 'Marketplace Partner enrollment is Coming Soon. No enrollment, commission collection, transfers or withdrawals are currently available.'}
            </p>
          </div>
          <img
            src="/nexora-partner-desk-qr.webp"
            alt="" aria-hidden="true"
            width={1000}
            height={563}
            loading="lazy"
            decoding="async"
          />
        </div>

        <h3>Two different booking routes</h3>
        <p>Example: on a ₹1,000 paid-plan direct booking, Nexora booking commission is ₹{1000 * directBookingCommissionPercent / 100}. On an eligible Marketplace Partner QR booking of ₹1,000, the planned split would be ₹{1000 * commissionPercent / 100} Nexora and ₹{1000 * salonPercent / 100} salon, before other fees, taxes or refunds. Marketplace Partner enrollment is Coming Soon.</p>
        <div className="sl-qr-commission__examples">
          <article className="sl-qr-commission__card">
            <div className="sl-qr-commission__example-heading">
              <h4>Paid SalonOS direct bookings</h4>
              <p className="is-passed">{directBookingCommissionPercent}% NEXORA commission</p>
            </div>
            <p>
              Appointments received through the salon's own website or direct booking channels under a paid SalonOS subscription do not attract NEXORA booking commission under the current subscription model.
            </p>
          </article>
          <article className="sl-qr-commission__card">
            <div className="sl-qr-commission__example-heading">
              <h4>Eligible Marketplace Partner bookings</h4>
              <p className="is-below">{commissionPercent}% / {salonPercent}% planned split</p>
            </div>
            <p>
              The planned split applies only to eligible appointments created through the Marketplace Partner booking programme, if and when enrollment opens. It does not apply to every salon booking.
            </p>
          </article>
        </div>

        <div className="sl-qr-commission__note">
          <h3>B2B product purchases are separate</h3>
          <p>
            The NEXORA B2B Beauty Marketplace is a product and supplies marketplace. Its product enquiries or orders are not Marketplace Partner salon appointments and do not use the planned {marketplaceSplitLabel} booking split.
          </p>
        </div>
        <p><a className="sl-qr-commission-link" href="#entry-marketplace_partner">Marketplace Partner — {marketplaceEnrollmentOpen ? 'View eligibility' : 'Coming Soon'}</a></p>
        <p><a className="sl-qr-commission-link" href="/faq#direct-commission">Read commission FAQs</a></p>
      </div>
    </section>
    <aside className="sl-section sl-qr-commission" aria-labelledby="growth-partner-qualification-title">
      <div className="sl-container">
        <div className="sl-qr-commission__note">
          <h3 id="growth-partner-qualification-title">Growth Partner qualification is separate</h3>
          <p>The ₹{qualification.minDailySettledQrRupees.toLocaleString('en-IN')} daily settled QR benchmark and ₹{qualification.minDailyClearedNexoraCommissionRupees} cleared commission for {qualification.consecutiveQualifyingDays} consecutive qualifying days refer to the conditional Growth Partner qualification rules, not a SalonOS subscription fee or minimum direct booking target. <a href="/growth-partner-rewards#partner-earnings">Read qualification terms</a>.</p>
        </div>
      </div>
    </aside>
    </>
  );
}
