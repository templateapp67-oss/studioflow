import { MARKETPLACE_COMMISSION_MODEL, SUBSCRIPTION_COMMISSION_BPS } from '../../../lib/nexoraPricing';
import './qrCommissionSection.css';

const commissionPercent = MARKETPLACE_COMMISSION_MODEL.commissionBps / 100;
const salonPercent = 100 - commissionPercent;
const directBookingCommissionPercent = SUBSCRIPTION_COMMISSION_BPS / 100;
const marketplaceEnrollmentOpen = MARKETPLACE_COMMISSION_MODEL.enrollmentConfigured;

export function QrCommissionSection() {
  return (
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
            alt="A salon customer reviewing a QR payment at the reception desk"
            width={1000}
            height={563}
            loading="lazy"
            decoding="async"
          />
        </div>

        <h3>Two different booking routes</h3>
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
            The NEXORA B2B Beauty Marketplace is a product and supplies marketplace. Its product enquiries or orders are not Marketplace Partner salon appointments and do not use the planned 10% / 90% booking split.
          </p>
        </div>
        <p><a className="sl-qr-commission-link" href="#entry-marketplace_partner">Marketplace Partner — {marketplaceEnrollmentOpen ? 'View eligibility' : 'Coming Soon'}</a></p>
        <p><a className="sl-qr-commission-link" href="/faq#direct-commission">Read commission FAQs</a></p>
      </div>
    </section>
  );
}
