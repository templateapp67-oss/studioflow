import { CalendarDays, Info } from 'lucide-react';
import { GROWTH_PARTNER_EARNINGS_PATH } from '../../../lib/nexoraGrowthPartnerFaqs';
import { MARKETPLACE_COMMISSION_MODEL, SUBSCRIPTION_COMMISSION_BPS } from '../../../lib/nexoraPricing';
import './qrCommissionSection.css';

const commissionPercent = MARKETPLACE_COMMISSION_MODEL.commissionBps / 100;
const salonPercent = 100 - commissionPercent;
const directBookingCommissionPercent = SUBSCRIPTION_COMMISSION_BPS / 100;
const dailyMinimum = 1000;

const rupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export function QrCommissionSection() {
  return (
    <section className="sl-section sl-qr-commission" id="qr-commission" aria-labelledby="sl-qr-commission-title">
      <div className="sl-container">
        <div className="sl-qr-commission__hero">
          <div className="sl-qr-commission__intro">
            <p className="sl-eyebrow">MARKETPLACE PARTNER BOOKINGS · COMING SOON</p>
            <h2 id="sl-qr-commission-title">{commissionPercent}% NEXORA commission. {salonPercent}% salon share.</h2>
            <p>
              This planned split applies only to eligible bookings made through the separate Marketplace Partner booking programme.
              The salon share is calculated before applicable fees, taxes and settlement adjustments.
            </p>
            <p>
              Direct bookings under paid SalonOS subscription plans carry {directBookingCommissionPercent}% NEXORA booking commission,
              subject to the current subscription terms.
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
              Enrollment is currently unavailable and marked Coming Soon. The B2B Beauty Marketplace is a separate operational module;
              its operation does not mean Marketplace Partner booking enrollment is open.
            </p>
          </div>
          <img
            src="/nexora-partner-desk-qr.webp"
            alt="A customer paying at a salon reception desk using a phone and QR stand"
            width={1000}
            height={563}
            loading="lazy"
            decoding="async"
          />
        </div>

        <h3>Keep the two booking models separate</h3>
        <div className="sl-qr-commission__examples">
          <article className="sl-qr-commission__card">
            <div className="sl-qr-commission__example-heading">
              <h4>Paid SalonOS direct bookings</h4>
              <p className="is-passed">{directBookingCommissionPercent}% commission</p>
            </div>
            <p>Bookings received directly through the salon’s own booking channels under a paid subscription do not attract NEXORA booking commission under the current subscription model.</p>
          </article>
          <article className="sl-qr-commission__card">
            <div className="sl-qr-commission__example-heading">
              <h4>Eligible Marketplace Partner bookings</h4>
              <p className="is-below">{commissionPercent}% / {salonPercent}% planned split</p>
            </div>
            <p>This model applies only to the Marketplace Partner booking flow, if and when enrollment opens. It does not apply to every appointment or to B2B product purchases.</p>
          </article>
        </div>

        <h3>Growth Partner qualification is a different programme</h3>
        <p className="sl-qr-commission__description">
          The published programme material describes a qualifying day as at least {rupees.format(dailyMinimum)} in eligible settled QR collections after refunds.
          The condition is assessed across 15 consecutive qualifying days. That QR activity rule is separate from the Marketplace Partner 10% / 90% booking split.
        </p>
        <ul className="sl-qr-commission__details">
          <li className="sl-qr-commission__card">
            <CalendarDays size={22} aria-hidden="true" />
            <h4>Daily qualifying activity</h4>
            <p>Use genuine eligible settled collections after refunds. Additional verification, attribution and reward conditions apply under the current Growth Partner programme terms.</p>
          </li>
          <li className="sl-qr-commission__card">
            <Info size={22} aria-hidden="true" />
            <h4>Confirm current written terms</h4>
            <p>Reward eligibility, reversals, claim processing and any tax treatment must follow the current programme rules. Do not assume that registration or QR volume alone guarantees a reward.</p>
          </li>
        </ul>
        <p><a className="sl-qr-commission-link" href="#entry-marketplace_partner">Marketplace Partner — Coming Soon</a></p>
        <p><a className="sl-qr-commission-link" href={GROWTH_PARTNER_EARNINGS_PATH}>How Growth Partner earnings are calculated</a></p>
      </div>
    </section>
  );
}
