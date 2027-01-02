import { CalendarDays, CheckCircle2, MessageCircle, Scissors, Users } from 'lucide-react';
import { PRICING_PLANS, SUBSCRIPTION_COMMISSION_BPS, TRIAL_POLICY } from '../../../lib/nexoraPricing';

const directBookingCommissionPercent = SUBSCRIPTION_COMMISSION_BPS / 100;
const PRODUCT_PROOF_METRICS = [
  { value: String(PRICING_PLANS.length), label: 'paid subscription tiers' },
  { value: `${TRIAL_POLICY.days} days`, label: 'Standard trial' },
  { value: `${directBookingCommissionPercent}%`, label: 'direct booking commission on paid plans' },
] as const;

/** Product facts and workflow explanations shown before a buyer reaches pricing. */
export function ProductProofStrip() {
  return (
    <section className="nx-decision-proof nx-decision-proof--facts" aria-label="NEXORA product facts">
      <div className="sl-container">
        <div className="nx-decision-proof__metrics">
          {PRODUCT_PROOF_METRICS.map(({ value, label }) => <article key={label}><strong>{value}</strong><span>{label}</span></article>)}
        </div>
        <p className="nx-decision-proof__note">Plan and trial facts only. These are not customer counts, reviews or performance guarantees.</p>
      </div>
    </section>
  );
}

/** Explains the real booking journey and differentiates click-to-chat from API automation. */
export function BookingWorkflowProof() {
  return (
    <section className="nx-decision-proof nx-decision-proof--workflow" aria-labelledby="nx-booking-proof-title">
      <div className="sl-container">
        <div className="nx-decision-proof__heading">
          <span className="nx-decision-proof__eyebrow">BOOKING AND CUSTOMER COMMUNICATION</span>
          <h2 id="nx-booking-proof-title">Show customers what happens after they choose a service.</h2>
          <p>The booking flow and the WhatsApp hand-off are different steps. NEXORA labels each one honestly.</p>
        </div>
        <ol className="nx-decision-proof__steps">
          <li>
            <span><Scissors size={19} aria-hidden="true" /></span>
            <b>Choose a service and slot</b>
            <p>Customers select services, an available date and time, and a branch or specialist where the salon uses them.</p>
          </li>
          <li>
            <span><Users size={19} aria-hidden="true" /></span>
            <b>Share booking details</b>
            <p>The booking form collects the information needed for the salon's booking and receipt workflow.</p>
          </li>
          <li>
            <span><CalendarDays size={19} aria-hidden="true" /></span>
            <b>Check the booking status</b>
            <p>The booking is saved and its server/payment state is checked. A request is not labelled confirmed until confirmation is returned.</p>
          </li>
        </ol>
        <div className="nx-decision-proof__whatsapp">
          <span className="nx-decision-proof__whatsapp-icon"><MessageCircle size={20} aria-hidden="true" /></span>
          <div>
            <b>WhatsApp: what is available today</b>
            <p>Click-to-Chat prepares a message for the salon's configured WhatsApp contact. The person reviews it in WhatsApp and chooses whether to send it. Business Platform/API bulk sending is configuration-dependent and requires deployed sender infrastructure, valid provider credentials, approved templates and consent. Do not assume automatic delivery or confirmation from this page.</p>
          </div>
          <CheckCircle2 size={19} aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}


/** Pricing decision disclosure placed directly before the plan cards. */
export function PricingDecisionProof() {
  return (
    <section className="nx-decision-proof nx-decision-proof--pricing" aria-labelledby="nx-pricing-proof-title">
      <div className="sl-container">
        <div className="nx-decision-proof__heading">
          <span className="nx-decision-proof__eyebrow">BEFORE YOU CHOOSE A PLAN</span>
          <h2 id="nx-pricing-proof-title">Know what the plan includes and what happens next.</h2>
          <p>NEXORA product facts, followed by the actual billing and plan-selection conditions.</p>
        </div>
        <div className="nx-decision-proof__metrics">
          {PRODUCT_PROOF_METRICS.map(({ value, label }) => <article key={label}><strong>{value}</strong><span>{label}</span></article>)}
        </div>
        <ul className="nx-decision-proof__pricing-notes">
          <li>Monthly and yearly prices include GST. Monthly plans are billed monthly; yearly plans are billed in one payment. Direct bookings under paid SalonOS subscriptions have 0% Nexora booking commission.</li>
          <li>Choose Monthly or Yearly and select Pay with Razorpay. Signed-in owners continue to secure checkout; visitors who need to sign in keep their selected plan and billing interval.</li>
          <li>Paid-subscription cancellation, renewal, expiry and refund terms are not published here. Obtain written terms before making any separate payment.</li>
          <li>Optional add-on, WhatsApp provider and third-party costs must be confirmed before purchase.</li>
        </ul>
        <p className="nx-decision-proof__note">Plan and subscription facts only. No customer-count, rating, revenue or booking-growth claim is implied.</p>
      </div>
    </section>
  );
}
