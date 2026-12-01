import { CalendarDays, CheckCircle2, MessageCircle, Scissors, Users } from 'lucide-react';

/** Product facts and workflow explanations shown before a buyer reaches pricing. */
export function ProductProofStrip() {
  return (
    <section className="nx-decision-proof nx-decision-proof--facts" aria-label="NEXORA product facts">
      <div className="sl-container">
        <div className="nx-decision-proof__metrics">
          <article><strong>16</strong><span>website templates in the product/demo catalogue</span></article>
          <article><strong>15</strong><span>demo salon and beauty categories</span></article>
          <article><strong>79+</strong><span>demo service options (~81 examples)</span></article>
        </div>
        <p className="nx-decision-proof__note">Product/demo catalogue scope only: 16 website templates, 15 categories and 79+ service options (~81 examples). These are not live merchant counts, customer counts, active salons, actual bookings or guaranteed results.</p>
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
            <p>Click-to-Chat prepares a message for the salon's configured WhatsApp contact. The person reviews it in WhatsApp and chooses whether to send it. Automated Business Platform/API delivery is configuration-dependent and requires each salon's own sender setup, deployed sender infrastructure, valid provider credentials, approved templates and customer consent. Do not assume automatic delivery or confirmation from this page.</p>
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
          <article><strong>16</strong><span>website templates in the product/demo catalogue</span></article>
          <article><strong>15</strong><span>categories represented in the demo catalogue</span></article>
          <article><strong>79+</strong><span>demo service options (~81 examples)</span></article>
        </div>
        <ul className="nx-decision-proof__pricing-notes">
          <li>Annual prices include GST and are billed once for the full year. Monthly figures are equivalents, not instalments.</li>
          <li>Monthly subscription billing and online NEXORA subscription checkout are not available on this page. Selecting a plan does not charge or activate it.</li>
          <li>Razorpay is currently for salon customer booking deposits only, not NEXORA subscriptions. Cancellation, renewal, expiry, refund, trial and setup-fee terms remain to be confirmed in writing.</li>
          <li>Optional add-on, WhatsApp provider and third-party costs must be confirmed before purchase.</li>
        </ul>
        <p className="nx-decision-proof__note">Product/demo catalogue scope only. These figures do not represent live merchants, active salons, customers, actual bookings or guaranteed results.</p>
      </div>
    </section>
  );
}
