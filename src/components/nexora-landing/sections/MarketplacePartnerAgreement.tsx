import { useState, type FormEvent } from 'react';
import { entryPlanAuthPath, MARKETPLACE_COMMISSION_MODEL } from '../../../lib/nexoraPricing';
import { NEXORA_KNOWLEDGE_BASE_URL } from '../../../lib/nexoraSupport';
import { supabase } from '../../../lib/supabase';

// Update the server-side agreement version when these terms change.
const agreementVersion = 'marketplace-partner-v1';

const terms = [
  ['Eligibility and activation', 'The salon owner or an authorised representative may request review. Participation requires Nexora approval, a verified salon, completed KYC and an approved business bank account linked for settlement. Review does not activate the plan, change your subscription or authorise any debit.'],
  ['Bookings covered', 'The 10% commission applies to eligible Nexora Marketplace Partner bookings after verified advance capture and service completion. Eligible service value is calculated after applicable discounts and eligible refunds, before salon GST. Tips, separately billed products and unrelated charges are excluded. Direct bookings on paid SalonOS subscriptions carry 0% Nexora booking commission.'],
  ['25% advance and 75% balance', 'Nexora collects a 25% booking advance. Of the eligible service value, 10 percentage points are reserved for Nexora commission and 15 percentage points belong to the salon. The salon collects the remaining 75% directly from the customer using a lawful payment method agreed with the customer, such as cash, UPI, card or bank transfer. Nexora takes no additional commission from that balance. The salon is responsible for billing and recording the direct payment.'],
  ['Daily settlement after 10:00 PM IST', 'After live payouts are enabled, eligible salon advance shares enter automated settlement processing after 10:00 PM India Standard Time each day. Payments verified after the cutoff move to the next eligible batch. Bank credit to the salon’s verified account depends on the payment provider’s settlement schedule, bank processing, holidays and holds. Reconcile the amount and bank UTR when available before marking a payout received.'],
  ['Completion, cancellations and refunds', 'Confirm service completion through the booking flow. Cancellations, no-shows, partial service and refunds follow the policy shown at booking and applicable law. Refunds and chargebacks may reduce or reverse the commission and salon share on the affected payment. The salon handles refunds of payments it collected directly and keeps the customer informed.'],
  ['Taxes, processing fees and holds', 'Applicable taxes, withholding, disclosed processing fees and documented adjustments are separate from the 10% commercial split. A payout can be held for incomplete verification, disputed or reversed payments, incorrect bank details, or a payment-provider restriction. Keep your bank and tax details current through the approved account settings.'],
  ['Growth Partner qualification', 'The ₹1,000 daily benchmark after refunds and the 15 consecutive qualifying days apply to eligible Growth Partner milestones. The marketplace advance and its settlement follow the booking terms and payment schedule above.'],
  ['Records, privacy and support', 'Keep booking IDs, receipts and settlement references for reconciliation. Nexora and the payment provider use required account and payment records to administer the plan, investigate disputes and meet legal obligations. See the Nexora privacy notice. Use the Help Centre for consent, booking, payment or settlement disputes. Share a booking or settlement reference if available and keep OTPs, passwords, card numbers and full bank details out of support messages.'],
  ['Changes and exit', 'Nexora will disclose revised terms before requiring acceptance of a new version. The salon may ask to stop participating through support. Existing bookings, refunds, outstanding balances, disputes and record-retention obligations continue under the terms that applied to those transactions. Statutory rights continue to apply.'],
] as const;

export function MarketplacePartnerAgreement() {
  const [accepted, setAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');

  async function requestReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!MARKETPLACE_COMMISSION_MODEL.enrollmentConfigured || !accepted || submitting || reference) return;
    setError('');
    setSubmitting(true);
    try {
      const { data: session, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session.session) {
        window.location.assign(entryPlanAuthPath('marketplace_partner'));
        return;
      }

      const { data, error: requestError } = await supabase.rpc('studioflow_request_marketplace_partner_review', {
        p_agreement_version: agreementVersion,
        p_accepted: accepted,
      });
      if (requestError) throw requestError;
      if (data?.status !== 'pending_review' || typeof data.reference !== 'string') {
        throw new Error('Marketplace Partner review could not be confirmed');
      }
      setReference(data.reference);
    } catch (cause) {
      const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : null;
      setError(code === '42501'
        ? 'Sign in with your salon owner account to request a review.'
        : 'We could not confirm your review request. Retry, or use the Help Centre for assistance.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <details id="marketplace-partner-agreement">
      <summary>{MARKETPLACE_COMMISSION_MODEL.enrollmentConfigured ? 'Review agreement and payment terms' : 'Read planned payment terms'}</summary>
      <h4>{MARKETPLACE_COMMISSION_MODEL.enrollmentConfigured ? 'Marketplace Partner agreement' : 'Planned Marketplace Partner agreement'}</h4>
      <p>Version 1 · 10% Nexora commission. 90% salon share.</p>
      <p><strong>₹1,000 booking example.</strong> The ₹250 advance includes ₹100 for Nexora and ₹150 for the salon. The salon collects the remaining ₹750 directly, for a total salon share of ₹900 before fees, taxes and adjustments.</p>
      <dl className="sl-entry-pricing__rules">
        {terms.map(([term, detail]) => <div key={term}><dt>{term}</dt><dd>{detail}</dd></div>)}
      </dl>
      <p><a href="/privacy">Read the Nexora privacy notice</a></p>
      <p><a href={NEXORA_KNOWLEDGE_BASE_URL} target="_blank" rel="noopener noreferrer">Create a support ticket</a> in the Help Centre using “Submit Ticket”.</p>
      {MARKETPLACE_COMMISSION_MODEL.enrollmentConfigured ? <form onSubmit={requestReview}>
        <p>
          <label>
            <input type="checkbox" required checked={accepted} disabled={submitting || !!reference} onChange={(event) => setAccepted(event.currentTarget.checked)} />
            {' '}I am authorised to act for my salon. I have read and accept version 1 of the Marketplace Partner agreement for review.
          </label>
        </p>
        <button type="submit" className="sl-btn sl-btn--secondary" disabled={!accepted || submitting || !!reference}>
          {submitting ? 'Submitting…' : 'Request partner review'}
        </button>
        {reference && <p role="status">Review requested. Reference {reference}. Your plan has not been activated.</p>}
        {error && <p role="alert">{error}</p>}
      </form> : <p role="status">Enrollment is not open. These terms are shown for information only.</p>}
    </details>
  );
}
