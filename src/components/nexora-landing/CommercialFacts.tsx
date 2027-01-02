import { MARKETPLACE_COMMISSION_MODEL, marketplaceCommissionPercent, marketplaceSalonPercent, PLAN_PRICE_PAISE, PRICING_PLANS, SUBSCRIPTION_COMMISSION_BPS } from '../../lib/nexoraPricing';

export const BOOKING_COMMISSION_DISCLOSURE = `Paid plan direct bookings par ${SUBSCRIPTION_COMMISSION_BPS / 100}% Nexora commission. Eligible Marketplace Partner QR bookings par ${marketplaceCommissionPercent}% (planned), salon ko ${marketplaceSalonPercent}% before applicable fees and taxes. ${MARKETPLACE_COMMISSION_MODEL.enrollmentConfigured ? 'Programme terms apply.' : 'Marketplace Partner enrollment is Coming soon; this is not a live payout.'}`;
const money = (amount: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(amount);

export function WebsiteIncluded() {
  return <section aria-labelledby="website-included-title" className="nx-section nx-surface">
    <div className="mx-auto max-w-7xl px-5">
      <h2 id="website-included-title" className="nx-t-heading font-bold">Website included</h2>
      <p className="mt-3">Lite, Grow, Standard and Premium include the branded website builder and 16 template choices. Free Forever includes the entry business profile, not the paid branded website builder.</p>
      <ul className="mt-3 list-disc pl-5">
        <li>Branded website: salon name, logo, colours, service information and gallery.</li>
        <li>16 template choices across 15 categories, with preview before publishing.</li>
        <li>Booking tools depend on plan and salon configuration. Custom domain connection is listed from Grow; domain purchase and renewal are separate.</li>
      </ul>
      <p className="mt-3">The free website offer is available for 14 days without advance payment. Paid plans are available now. This is separate from the Free Forever software plan and the one-time Standard Trial. No monetary value is claimed without an approved breakdown.</p>
      <p className="mt-3"><a className="underline font-semibold" href="/salon-onboarding#templates">Explore website templates</a> · <a className="underline font-semibold" href="/pricing#comparison">Compare plan access</a></p>
    </div>
  </section>;
}
export function PlanPriceTable() {
  return <div className="mt-6">
    <h2 className="text-xl font-bold">Monthly and yearly pricing</h2>
    <div className="overflow-x-auto" role="region" aria-label="Plan prices and website access" tabIndex={0}>
      <table className="w-full text-left text-sm border-collapse">
        <caption className="text-left py-2">Paid SalonOS plans · GST included</caption>
        <thead><tr>{['Plan', 'Monthly price', 'Yearly price', 'Yearly monthly-equivalent', 'Savings', 'GST', 'Website included'].map(label => <th className="p-3 border-b" scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{PRICING_PLANS.map(plan => { const prices = PLAN_PRICE_PAISE[plan.id]; return <tr key={plan.id}>
          <th scope="row" className="p-3 border-b">{plan.name}</th><td className="p-3 border-b">₹{money(prices.monthly / 100)}</td><td className="p-3 border-b">₹{money(prices.annual / 100)}</td><td className="p-3 border-b">≈₹{money(plan.annualMonthlyEquivalent)}</td><td className="p-3 border-b">{prices.discount}%</td><td className="p-3 border-b">Included</td><td className="p-3 border-b">Yes</td>
        </tr>; })}</tbody>
      </table>
    </div>
    <p className="mt-2 text-sm">Monthly price and yearly monthly-equivalent are different. Yearly plans are billed in one payment.</p>
    <p className="mt-2 text-sm">Website included means branded website builder access; Free Forever: No (entry business profile only). The separate free website offer lasts 14 days without advance payment; publishing conditions apply.</p>
  </div>;
}
export function VerifiedCustomerStories() {
  return <section className="nx-section nx-surface" aria-labelledby="customer-stories-title"><div className="mx-auto max-w-7xl px-5">
    <h2 id="customer-stories-title" className="nx-t-heading font-bold">Customer stories — coming soon</h2>
    <p className="mt-2">We will publish real salon feedback only with verification and permission.</p>
    <a href="/reviews" className="mt-3 inline-block font-semibold underline">Reviews</a>
  </div></section>;
}
