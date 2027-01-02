import { MARKETPLACE_COMMISSION_MODEL, marketplaceCommissionPercent, marketplaceSalonPercent, PLAN_PRICE_PAISE, PRICING_PLANS, SUBSCRIPTION_COMMISSION_BPS } from '../../lib/nexoraPricing';

export const BOOKING_COMMISSION_DISCLOSURE = `Paid plan direct bookings par ${SUBSCRIPTION_COMMISSION_BPS / 100}% Nexora commission. Eligible Marketplace Partner QR bookings par ${marketplaceCommissionPercent}% (planned), salon ko ${marketplaceSalonPercent}% before applicable fees and taxes. ${MARKETPLACE_COMMISSION_MODEL.enrollmentConfigured ? 'Programme terms apply.' : 'Marketplace Partner enrollment is Coming soon; this is not a live payout.'}`;
const money = (amount: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(amount);

export function WebsiteIncluded() {
  return <section id="website-included" aria-labelledby="website-included-title" className="nx-section nx-surface">
    <div className="mx-auto max-w-7xl px-5">
      <div className="grid items-center gap-8 lg:grid-cols-2">
        <div className="min-w-0">
          <p className="nx-t-caption font-bold nx-accent-strong">Website included · 14-day free website offer</p>
          <h2 id="website-included-title" className="mt-2 nx-t-heading font-extrabold nx-ink">Software ke saath, apni salon ki website bhi</h2>
          <p className="mt-3 nx-t-lead nx-body-ink">Aapki salon website, aapke naam se — paid plan ke saath. Alag developer ki zaroorat nahi.</p>
          <p className="mt-3 nx-t-small font-semibold nx-ink">Branded website builder: Lite, Grow, Standard aur Premium.</p>
          <ul className="mt-4 grid gap-3 nx-body-ink">
            <li className="flex items-start gap-2"><span className="nx-success" aria-hidden="true">✓</span><span>Aapke salon ke naam aur branding ke saath website; custom domain connection Grow se.</span></li>
            <li className="flex items-start gap-2"><span className="nx-success" aria-hidden="true">✓</span><span>16 ready-made designs, 15 salon categories.</span></li>
            <li className="flex items-start gap-2"><span className="nx-success" aria-hidden="true">✓</span><span>Booking, billing aur CRM ek hi account mein — CRM Grow, Standard aur Premium par.</span></li>
          </ul>
          <div className="mt-6 flex flex-wrap gap-3">
            <a className="nx-home-btn nx-home-btn--primary" href="/salon-onboarding#templates">Free preview dekhein — bina signup <span aria-hidden="true">→</span></a>
            <a className="nx-home-btn nx-home-btn--secondary" href="/pricing#comparison">Compare plan access</a>
          </div>
        </div>
        <figure className="min-w-0 overflow-hidden rounded-3xl border nx-border nx-surface-alt">
          <img src="/nexora-bodhi-template-screenshot.webp" alt="Example of the NEXORA Bodhi Tree Massage and Wellness website template" width={1100} height={705} loading="lazy" decoding="async" className="block h-auto w-full" />
          <figcaption className="border-t nx-border px-4 py-3 nx-t-small bg-[var(--nx-surface-alt)] text-[var(--nx-ink-body)]">Actual NEXORA template preview — customise the design with your own salon name and content.</figcaption>
        </figure>
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-2" aria-label="Website offer eligibility and costs">
        <article className="min-w-0 rounded-2xl border nx-border nx-surface-alt p-5">
          <h3 className="nx-t-lead font-bold nx-ink">Kaun se plans mein website milegi?</h3>
          <p className="mt-2 nx-body-ink">Lite, Grow, Standard aur Premium include the branded website builder. Grow, Standard aur Premium include custom domain connection and CRM. Free Forever includes the entry business profile, not the paid branded website builder.</p>
        </article>
        <article className="min-w-0 rounded-2xl border nx-border nx-surface-alt p-5">
          <h3 className="nx-t-lead font-bold nx-ink">Website value aur domain ka kharcha</h3>
          <p className="mt-2 nx-body-ink">Domain registration, renewal aur provider charges separate hain. ₹30,000 tak ki website value abhi confirmed nahi hai; ise guaranteed saving ya discount na samjhein.</p>
        </article>
      </div>
      <p className="mt-4 nx-t-small nx-muted">Free website offer 14 days ke liye bina advance payment ke available hai. Preview publishing nahi hai; publishing plan terms aur account setup par depend karti hai. Free Forever aur 14-day Standard Trial alag hain. Terms apply.</p>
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
