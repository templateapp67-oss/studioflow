import { CalendarDays, ClipboardList, Landmark } from 'lucide-react';
import { GROWTH_PARTNER_EARNINGS_PATH } from '../../../lib/nexoraGrowthPartnerFaqs';
import { MARKETPLACE_COMMISSION_MODEL } from '../../../lib/nexoraPricing';
import './qrCommissionSection.css';

const commissionPercent = MARKETPLACE_COMMISSION_MODEL.commissionBps / 100;
const salonPercent = 100 - commissionPercent;
const dailyMinimum = 1000;
const dailyTotals = [1250, 800];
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
            <p className="sl-eyebrow">PARTNER DESK / QR PAYMENTS</p>
            <h2 id="sl-qr-commission-title">{commissionPercent}% Nexora commission. {salonPercent}% salon share.</h2>
            <p>For eligible partner desk or QR payments, Nexora’s fixed share is {commissionPercent}% and the salon’s share is {salonPercent}% before fees, applicable taxes and settlement adjustments.</p>
            <p>Direct bookings on paid SalonOS subscription plans carry 0% Nexora booking commission.</p>
            <div className="sl-qr-commission__split" aria-hidden="true">
              <span style={{ flexGrow: salonPercent }} />
              <span style={{ flexGrow: commissionPercent }} />
            </div>
            <div className="sl-qr-commission__legend" aria-hidden="true">
              <span>{salonPercent}% Salon</span>
              <span>{commissionPercent}% Nexora</span>
            </div>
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

        <h3>What counts as a qualifying day?</h3>
        <p className="sl-qr-commission__description">
          For Growth Partner milestones, a verified outlet passes the day when eligible settled QR payments total at least {rupees.format(dailyMinimum)} after refunds. The {commissionPercent}% commission applies to eligible settled volume on both qualifying and non-qualifying days.
        </p>
        <div className="sl-qr-commission__examples">
          {dailyTotals.map((total) => {
            const commission = total * commissionPercent / 100;
            const passed = total >= dailyMinimum;
            return (
              <article className="sl-qr-commission__card" key={total}>
                <div className="sl-qr-commission__example-heading">
                  <h4>{rupees.format(total)} QR volume</h4>
                  <p className={passed ? 'is-passed' : 'is-below'}>{passed ? 'Passed' : 'Not Passed'}</p>
                </div>
                <dl>
                  <div><dt>Nexora commission ({commissionPercent}%)</dt><dd>{rupees.format(commission)}</dd></div>
                  <div><dt>Salon share ({salonPercent}%)</dt><dd>{rupees.format(total - commission)}</dd></div>
                </dl>
              </article>
            );
          })}
        </div>
        <p className="sl-qr-commission__note">Examples assume settled payments with no refunds. Salon shares are shown before fees, applicable taxes and other adjustments.</p>

        <h3>Qualification, settlement and TDS</h3>
        <ul className="sl-qr-commission__details">
          <li className="sl-qr-commission__card">
            <CalendarDays size={22} aria-hidden="true" />
            <h4>15 consecutive days</h4>
            <p>An outlet qualifies toward Growth Partner milestones after 15 qualifying days in a row. An approved reward claim has a separate processing window on days 16–30.</p>
          </li>
          <li className="sl-qr-commission__card">
            <Landmark size={22} aria-hidden="true" />
            <h4>Settlement and reconciliation</h4>
            <p>See the Marketplace Partner agreement for the planned 10:00 PM IST payout cutoff, settlement rules and bank credit timing.</p>
          </li>
          <li className="sl-qr-commission__card">
            <ClipboardList size={22} aria-hidden="true" />
            <h4>Tax deductions</h4>
            <p>Any applicable tax deducted at source (TDS) is separate from the {commissionPercent}% Nexora commission. E-commerce and contractor payments follow the tax rules that apply to each payment.</p>
          </li>
        </ul>
        <p><a className="sl-qr-commission-link" href="#entry-marketplace_partner">Read the Marketplace Partner agreement</a></p>
        <p><a className="sl-qr-commission-link" href={GROWTH_PARTNER_EARNINGS_PATH}>How Growth Partner earnings are calculated</a></p>
      </div>
    </section>
  );
}
