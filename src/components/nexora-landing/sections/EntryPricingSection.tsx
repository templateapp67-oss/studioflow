import { ENTRY_PLANS, MARKETPLACE_COMMISSION_MODEL, TRIAL_POLICY } from '../../../lib/nexoraPricing';

const free = ENTRY_PLANS[0];
const partner = MARKETPLACE_COMMISSION_MODEL;
const commission = partner.commissionBps / 100;

const paymentRules = [
  ['Advance booking payment', '25%'],
  ['Remaining payment', '75%'],
  ['Nexora commission', `${commission}% of the eligible completed booking`],
  ['Salon owner’s advance share', '15% of the booking total'],
  ['Service completion', 'Customer OTP'],
  ['Owner payment QR', 'Available according to plan permissions'],
  ['Refunds', 'Automatically calculated according to the refund policy'],
  ['Settlement', 'Approved Razorpay Route schedule'],
  ['Commission ledger', 'Automatic'],
  ['Withdrawal', 'Eligible settled balance'],
  ['Booking receipt', 'Email and WhatsApp'],
] as const;

export function EntryPricingSection() {
  return (
    <section className="sl-section sl-entry-pricing" aria-labelledby="sl-entry-pricing-title">
      <div className="sl-container">
        <h2 id="sl-entry-pricing-title">Free, trial and marketplace options</h2>
        <div className="sl-entry-pricing__grid">
          <article className="sl-entry-pricing__card">
            <h3>{free.name}</h3>
            <p className="sl-entry-pricing__price">₹{free.fixedPricePaise / 100}</p>
            <p>Basic digital presence for your salon.</p>
            <ul>
              <li>Basic business profile</li>
              <li>Marketplace listing</li>
              <li>Limited service catalogue</li>
              <li>Basic booking enquiries</li>
              <li>Customer reviews</li>
            </ul>
          </article>
          <article className="sl-entry-pricing__card">
            <h3>Nexora {partner.name}</h3>
            <p className="sl-entry-pricing__price">₹{partner.fixedPricePaise / 100} subscription + {commission}% commission</p>
            <p>Commission applies to eligible completed marketplace bookings. Direct bookings on paid subscription plans carry 0% Nexora commission.</p>
            <ul>
              <li>No fixed subscription</li>
              <li>Salon website</li>
              <li>Marketplace bookings</li>
              <li>Online payments</li>
              <li>Essential salon management</li>
            </ul>
            <details>
              <summary>Payment example and plan rules</summary>
              <h4>₹1,000 booking example</h4>
              <p>The ₹250 advance splits into ₹100 Nexora commission and ₹150 for the salon. The remaining service payment is ₹750.</p>
              <p><strong>Salon earnings: ₹900</strong> before applicable processing charges and taxes.</p>
              <dl className="sl-entry-pricing__rules">
                {paymentRules.map(([rule, value]) => (
                  <div key={rule}><dt>{rule}</dt><dd>{value}</dd></div>
                ))}
              </dl>
              <p>Any applicable marketplace acquisition fees are disclosed separately.</p>
            </details>
            {!partner.enrollmentConfigured && <p>Marketplace Partner enrollment is currently unavailable.</p>}
          </article>
          <article className="sl-entry-pricing__card">
            <h3>{TRIAL_POLICY.days}-day Standard trial</h3>
            <p className="sl-entry-pricing__price">₹0</p>
            <ul>
              <li>No credit card required</li>
              <li>No automatic charge</li>
              <li>{TRIAL_POLICY.days} days of Standard access, subject to usage limits</li>
              <li>Continue on Free Forever or choose a paid plan when the trial ends</li>
            </ul>
          </article>
        </div>
      </div>
    </section>
  );
}
