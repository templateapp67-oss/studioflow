import { BOOKING_COMMISSION_DISCLOSURE } from './CommercialFacts';
import { useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, CalendarDays, ChartNoAxesCombined, CirclePercent, Globe2, HeartHandshake, LayoutTemplate, ShieldCheck, Users, LockKeyhole, RefreshCw, Layers3 } from 'lucide-react';
import { SiteHeader } from './sections/SiteHeader';
import { StarBorderWrap } from '../StarBorderWrap';
import AnimatedContent from '../AnimatedContent';
import { usePublicCommercialCatalog } from '../../lib/usePublicCommercialCatalog';
import { NEXORA_PUBLIC_ORIGIN, setCanonicalLink, setRobotsMeta } from '../../lib/publicSeo';
import { MARKETPLACE_COMMISSION_MODEL, PRICING_PLANS, type BillingInterval, type PricingPlanId } from '../../lib/nexoraPricing';
import {
  calculateNexoraCosts, paidOptions, PAID_PLANS, REQUIREMENTS,
  WHY_DESCRIPTION, WHY_PATH, WHY_PLAN_NAMES, WHY_TITLE, type CommercialOption,
} from '../../lib/nexoraWhy';
import './nexoraWhy.css';

const competitors = [
  { name: 'Fresha', url: 'https://www.fresha.com/pricing', fee: 20, scope: 'One-time acquisition fee for a new marketplace client. Published minimum is US$6 per client.' },
  { name: 'Salonist', url: 'https://salonist.io/pricing', fee: 15, scope: 'One-time acquisition fee on a new marketplace client’s first visit.' },
  { name: 'MioSalon', url: 'https://www.miosalon.com/pricing/', fee: 0, scope: 'Publishes zero booking commission for new and existing clients on Standard and Premium.' },
] as const;

const additionalProviders = [
  { name: 'Easy Salon', url: 'https://easysalon.in/', detail: 'Salon management, WhatsApp reminders and a WhatsApp AI receptionist with a handoff to the salon team.' },
  { name: 'Invoay', url: 'https://invoay.com/Pricing/', detail: 'Public salon plans cover billing and operations. Its published Indian prices exclude GST.' },
  { name: 'MioSalon', url: 'https://www.miosalon.com/pricing/', detail: 'Standard and Premium include online booking tools. MioSalon publishes a trial without a credit card.' },
  { name: 'Zenoti', url: 'https://answers.zenoti.com/help/v2/web-store/webstore-overview.html', detail: 'Its Webstore can list services, accept online bookings and sell gift cards and memberships.' },
] as const;

const comparison = [
  ['Entry option', 'Free Forever; separate 14-Day Standard Trial (eligible workspaces)', '7-day trial', 'Free marketplace listing, 50 appointments per month', 'Free trial'],
  ['Subscription pricing', 'Four paid plans, monthly or yearly in INR', 'US$19.95/month Independent or US$14.95/bookable team member/month', 'Essential US$590/year on the yearly tab', 'Standard and Premium. Confirm local pricing with MioSalon.'],
  ['Booking fees', '0% on direct bookings under paid subscriptions. Marketplace Partner is Coming Soon; planned 10% commission / 90% salon share applies only to eligible partner QR bookings.', '20% once for new marketplace clients, US$6 minimum', '15% once for new marketplace clients', '0% booking commission on Standard and Premium'],
  ['Appointment and staff tools', 'Appointment booking and plan-based staff seats', 'Calendar and appointment scheduling', 'Calendar and staff shift management', 'Appointment calendar and staff management'],
] as const;
const benefits = [
  [Globe2, 'Build your salon website without code', 'Add your branding, prices, services, gallery and staff profiles in the website builder. The table on Pricing shows which plans include it.'],
  [CalendarDays, 'Take bookings online', 'Customers can view available appointment times and request a booking through your salon site.'],
  [Users, 'Run your team’s calendar', 'Manage staff access and schedules according to the plan you choose.'],
  [HeartHandshake, 'Review WhatsApp updates before sending', 'Click-to-Chat opens a prepared message in WhatsApp for your team to review and send.'],
  [CirclePercent, 'Keep paid-plan commission at 0%', BOOKING_COMMISSION_DISCLOSURE],
  [ChartNoAxesCombined, 'Compare costs before committing', 'Compare a paid subscription with the illustrative planned Marketplace Partner model at your booking volume.'],
  [LayoutTemplate, 'Preview 16 templates before signing up', 'Explore designs for 15 salon and wellness categories, including bridal makeup, barber shops and nail studios.'],
  [ShieldCheck, 'Plan for renewal', 'Free Forever provides an entry tier when a paid or trial term expires.'],
] as const;
const showcase = [
  {
    title: 'Website templates',
    detail: 'Preview real Nexora website layouts for different salon and wellness specialties.',
    href: '/salon-onboarding#templates',
    image: 'templates',
    alt: 'Nexora website template library showing salon categories and website previews',
  },
  {
    title: 'AI tools',
    detail: 'Compare access to AI offer creation, poster design and the business assistant by plan.',
    href: '/pricing#comparison',
    image: 'ai',
    alt: 'Nexora plan feature table showing the AI Offer Creator, AI Poster Creator and AI Business Assistant rows',
  },
  {
    title: 'Smart Salon Resume Builder',
    detail: 'Preview the Nexora resume editor and find it in the product comparison.',
    href: '/pricing#comparison',
    image: 'resume',
    alt: 'Nexora Smart Resume Builder editor with a details form and a live resume preview',
  },
  {
    title: 'Local competition',
    detail: 'Explore the Top Salon Jaipur Awards and the Growth Partner Rewards program.',
    href: '/partner-rewards',
    image: 'jaipur-awards',
    alt: 'Official Nexora Top Salon Jaipur Awards artwork',
  },
  {
    title: 'Online booking',
    detail: 'Review the salon booking workflow for services and appointment times.',
    href: '/salon-os#platform',
    image: 'booking',
    alt: 'Nexora booking form preview showing the service selection step',
  },
  {
    title: 'Staff management',
    detail: 'Compare team capacity and management tools by plan.',
    href: '/pricing#comparison',
    image: 'staff',
    alt: 'Nexora staff profile form preview showing the team member details fields',
  },
] as const;
const faq = [
  ['What does 0% Nexora booking commission mean?', 'Direct bookings under Lite, Grow, Standard and Premium carry zero Nexora booking commission. The separate eligible Partner QR model is planned 10% / 90% salon and Coming Soon. Subscription costs and payment-provider charges still apply.'],
  ['When does the Marketplace Partner fee apply?', 'Marketplace Partner is Coming Soon. Its proposed fee would apply only to eligible partner bookings after verified capture and completed service, subject to approved onboarding and settlement terms.'],
  ['What happens when a subscription expires?', 'When no paid or trial term is active, the workspace uses Free Forever. Expiry changes access to paid tools. Website and customer records are retained. Paid access follows a verified renewal.'],
  ['Does expiry automatically switch my salon to Marketplace Partner?', 'Marketplace Partner requires recorded consent, eligibility, KYC and a valid settlement configuration. Free Forever is the default fallback. Bookings attributed to a paid plan keep their original commission terms.'],
  ['Is a Standard trial available?', 'Eligible workspaces can activate a one-time 14-day Standard trial at ₹0. It requires no card and does not automatically charge at expiry.'],
  ['How are annual savings calculated?', 'We compare the yearly payment with 12 payments at the current monthly price for the same plan.'],
] as const;
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const inr = (paise: number) => money.format(paise / 100);
const publishedPrices = PRICING_PLANS.flatMap((plan) => plan.monthlyPrice === null ? [] : [{
  plan: plan.id,
  monthly: Math.round(plan.monthlyPrice * 100),
  annual: Math.round(plan.annualTotal * 100),
}]);

function planPrices() {
  return publishedPrices.map(({ plan, monthly, annual }) => ({ plan, monthly, annual }));
}

function Section({ id, title, children, soft = false }: { id: string; title: string; children: ReactNode; soft?: boolean }) {
  return <section id={id} className={`why-section${soft ? ' why-soft' : ''}`} aria-labelledby={`${id}-title`}>
    <div className="why-wrap"><h2 id={`${id}-title`}>{title}</h2>{children}</div>
  </section>;
}

function Bar({ label, value, maximum, display, emphasis = false }: { label: string; value: number; maximum: number; display: string; emphasis?: boolean }) {
  return <div className={`why-bar${emphasis ? ' why-bar-accent' : ''}`}>
    <span>{label}</span><strong>{display}</strong>
    <span className="why-bar-track" aria-hidden="true"><span style={{ width: `${value / maximum * 100}%` }} /></span>
  </div>;
}

function Calculator({ rows, live, partnerRate }: { rows: CommercialOption[]; live: boolean; partnerRate: number }) {
  const [revenue, setRevenue] = useState('50000');
  const [interval, setInterval] = useState<BillingInterval>('monthly');
  const [plan, setPlan] = useState<PricingPlanId>('standard');
  const [staffSeats, setStaffSeats] = useState('1');
  const [required, setRequired] = useState<string[]>([]);
  const prices = planPrices();
  const current = prices.find((option) => option.plan === plan);
  const validRevenue = /^\d{1,9}(\.\d{0,2})?$/.test(revenue);
  const validStaff = /^\d{1,4}$/.test(staffSeats) && Number(staffSeats) >= 1;
  const result = current && partnerRate > 0 && validRevenue
    ? calculateNexoraCosts(Math.round(Number(revenue) * 100), current[interval], interval, Math.round(partnerRate * 100))
    : null;
  const recommended = live && validStaff ? paidOptions(rows, interval).filter((option) =>
    (option.staffSeats === null || option.staffSeats >= Number(staffSeats)) &&
    required.every((feature) => ['included', 'advanced'].includes(option.features[feature] ?? '')),
  ).sort((first, second) => first.pricePaise - second.pricePaise)[0] : undefined;
  const sliderMax = Math.max(300_000, Math.ceil(Number(revenue) || 0));

  return <div className="why-calculator">
    <div className="why-controls why-card">
      <h3>Your booking volume</h3>
      <label>Eligible booking revenue per month (₹)<input type="number" inputMode="decimal" min="0" max="999999999.99" step="0.01" value={revenue} onChange={(event) => setRevenue(event.target.value)} aria-invalid={!validRevenue} /></label>
      {!validRevenue && <small>Enter an amount from ₹0 to ₹99,99,99,999.99 with up to two decimal places.</small>}
      <input aria-label="Adjust monthly eligible booking revenue" aria-valuetext={validRevenue ? inr(Math.round(Number(revenue) * 100)) : undefined} type="range" min={0} max={validRevenue ? sliderMax : 300_000} step={500} value={validRevenue ? Number(revenue) : 0} onChange={(event) => setRevenue(event.target.value)} />
      <fieldset className="why-options why-cycle"><legend>Billing cycle</legend>
        <label><input type="radio" name="why-cycle" checked={interval === 'monthly'} onChange={() => setInterval('monthly')} /><span>Monthly</span></label>
        <label><input type="radio" name="why-cycle" checked={interval === 'annual'} onChange={() => setInterval('annual')} /><span>Yearly</span></label>
      </fieldset>
      <fieldset className="why-options why-plan-choice"><legend>Subscription to compare</legend>
        {prices.map((option) => {
          const savings = Math.round((1 - option.annual / (option.monthly * 12)) * 100);
          return <label key={option.plan}>
            <input type="radio" name="why-plan" checked={plan === option.plan} onChange={() => setPlan(option.plan)} />
            <span>{WHY_PLAN_NAMES[option.plan]}{savings > 0 && <small>~{savings}% yearly savings</small>}</span>
          </label>;
        })}
      </fieldset>
      {live && <details className="why-requirements">
        <summary>Match a plan to your team and features</summary>
        <label>Team seats needed, including owner<input type="number" min="1" max="9999" step="1" value={staffSeats} onChange={(event) => setStaffSeats(event.target.value)} aria-invalid={!validStaff} /></label>
        {!validStaff && <small>Enter a whole number from 1 to 9,999.</small>}
        <fieldset className="why-choice"><legend>Features you need included</legend>
          {REQUIREMENTS.map(([key, label]) => <label key={key}><input type="checkbox" checked={required.includes(key)} onChange={(event) => setRequired(event.target.checked ? [...required, key] : required.filter((feature) => feature !== key))} /> {label}</label>)}
        </fieldset>
      </details>}
    </div>
    <div className="why-results why-card" aria-live="polite" aria-atomic="true">
      <h3>Illustrative cost comparison</h3>
      {result && current ? <>
        <dl className="why-cost-tiles">
          <div><dt>{partnerRate}% planned Marketplace Partner fee</dt><dd>{inr(result.commission)}<small>/mo</small></dd></div>
          <div><dt>{WHY_PLAN_NAMES[current.plan]} · {interval === 'annual' ? 'monthly equivalent' : 'monthly price'}</dt><dd>{inr(result.subscriptionMonthly)}<small>/mo</small></dd></div>
        </dl>
        <div className="why-cost-summary">
          <strong>{inr(Math.abs(result.monthlyDifference))}</strong>
          <span>{result.annualDifference === 0 ? 'Monthly cost difference' : result.annualDifference > 0 ? 'Estimated monthly subscription savings' : 'Estimated extra subscription cost per month'}</span>
        </div>
        <dl className="why-cost-details">
          <div><dt>Planned Marketplace commission / year</dt><dd>{inr(result.commission * 12)}</dd></div>
          <div><dt>Subscription cost / year</dt><dd>{inr(result.subscriptionAnnual)}</dd></div>
          <div><dt>{result.annualDifference >= 0 ? 'Annual savings' : 'Extra annual cost'}</dt><dd>{inr(Math.abs(result.annualDifference))}</dd></div>
          <div><dt>Break-even eligible revenue / month</dt><dd>{inr(result.breakEven)}</dd></div>
        </dl>
      </> : <p>Enter valid monthly revenue to see the comparison.</p>}
      {live && validStaff && <p className="why-recommendation">{recommended
        ? <>Lowest-cost paid plan matching your requirements is <strong>{WHY_PLAN_NAMES[recommended.plan]}</strong> ({inr(recommended.pricePaise)} per {interval === 'annual' ? 'year' : 'month'}).</>
        : 'No paid plan includes every selected feature and team seat requirement.'}</p>}
      <details className="why-assumptions">
        <summary>Tax, gateway fees and billing assumptions</summary>
        <p>Subscription prices include GST. Estimates exclude any tax on Marketplace commission, payment-processing charges, refunds and add-ons. Yearly comparisons assume steady revenue across 12 months. Yearly plans are billed upfront.</p>
      </details>
    </div>
  </div>;
}

export function NexoraWhyPage() {
  const { catalog, status, retry } = usePublicCommercialCatalog();
  useEffect(() => {
    document.title = WHY_TITLE;
    document.querySelector('meta[name="description"]')?.setAttribute('content', WHY_DESCRIPTION);
    setCanonicalLink(`${NEXORA_PUBLIC_ORIGIN}${WHY_PATH}`);
    setRobotsMeta('index,follow');
  }, []);


  const monthly = paidOptions(catalog, 'monthly');
  const prices = planPrices();
  const partner = catalog.find((row) => row.plan === 'marketplace_partner' && row.period === 'partner');
  const free = catalog.find((row) => row.plan === 'free' && row.period === 'legacy');
  const partnerRate = MARKETPLACE_COMMISSION_MODEL.commissionBps / 100;
  const livePricing = status === 'ready' && Boolean(partner) && partner?.commissionBps === MARKETPLACE_COMMISSION_MODEL.commissionBps && catalog.filter(row => row.plan !== 'free' && row.plan !== 'marketplace_partner').every(row => prices.some(price => price.plan === row.plan && row.pricePaise === (row.period === 'annual' ? price.annual : price.monthly)));

  return <div className="why-page">
    <a className="why-skip" href="#why-main">Skip to main content</a>
    <SiteHeader currentPath={WHY_PATH} links={[{ label: 'Home', href: '/' }, { label: 'SalonOS', href: '/salon-os' }, { label: 'Pricing', href: '/pricing' }]} primaryAction={{ label: 'View Plans', href: '/pricing' }} />
    <main id="why-main" tabIndex={-1}>
      <AnimatedContent trigger="mount" distance={32} duration={0.65} style={{ visibility: 'visible' }}>
      <section className="why-hero" aria-labelledby="why-title"><div className="why-wrap why-hero-grid">
        <div className="why-hero-copy">
          <p className="why-kicker">Nexora SalonOS</p>
          <h1 id="why-title">Your salon.<br />Your brand.<br /><em>Your growth.</em></h1>
          <p>Build your own salon website without code, accept bookings and manage customers, staff and billing from the same workspace.</p>
          <div className="why-actions">
            <StarBorderWrap radius={12}><a className="why-button" href="#calculator">Calculate savings <ArrowRight size={17} aria-hidden="true" /></a></StarBorderWrap>
            <a className="why-button why-button-outline" href="#plans">Explore pricing options</a>
          </div>
          <dl className="why-hero-facts">
            <div><dt>Free Forever</dt><dd>₹0</dd></div>
            <div><dt>Paid-plan direct bookings</dt><dd>0%</dd><small>Eligible Partner QR: planned 10% / 90% salon; Coming soon.</small></div>
            <div><dt>Salon website templates</dt><dd>16</dd></div>
          </dl>
        </div>
        <figure className="why-product-image">
          <img src="/templates/bodhi-tree/preview.webp" width="1200" height="800" fetchPriority="high" alt="Warm treatment room featured in the Nexora Bodhi Tree website template" />
          <figcaption>
            <img className="why-template-thumb" src="/nexora-bodhi-template-screenshot.webp" width="1100" height="705" alt="" />
            <div><span>Salon website preview</span>
              <a href="/template-pages/massage-wellness.html">Explore Bodhi Tree <ArrowRight size={15} aria-hidden="true" /></a>
            </div>
          </figcaption>
        </figure>
      </div></section>
      </AnimatedContent>

      <Section id="honest-differentiators" title="What makes Nexora relevant to your salon">
        <ul className="why-grid">
          <li className="why-card"><h3>Website under your salon name</h3><p>Paid plans include the branded website builder; custom domain connection is listed from Grow.</p></li>
          <li className="why-card"><h3>One core salon workspace</h3><p>Manage supported booking, customer, staff and billing tools in your SalonOS account, subject to plan.</p></li>
          <li className="why-card"><h3>Hiring and supplies</h3><p>Explore the live <a href="/salon-job-portal">Salon Job Portal</a> and <a href="/b2b-beauty-marketplace">B2B Beauty Marketplace</a>. Separate portal terms apply; free posting, purchase or access duration is not promised without approved terms.</p></li>
        </ul>
        <p>{BOOKING_COMMISSION_DISCLOSURE}</p>
        <div className="why-table-scroll" role="region" aria-label="Website and ecosystem comparison" tabIndex={0}><table>
          <caption>Published alternatives — not an exhaustive comparison</caption><thead><tr><th scope="col">Provider</th><th scope="col">Published offering</th></tr></thead>
          <tbody><tr><th scope="row">Nexora</th><td>Branded salon website on paid plans, core salon workspace, separate jobs and B2B portals.</td></tr>
          <tr><th scope="row"><a href="https://zylu.co/pricing/">Zylu</a></th><td>Online booking website.</td></tr>
          <tr><th scope="row"><a href="https://blyssbook.com/">Blyssbook</a></th><td>Custom domain on eligible paid plans.</td></tr>
          <tr><th scope="row"><a href="https://lokaci.com/about">Lokaci</a></th><td>Stylelink for hiring and Zubito for supplies.</td></tr></tbody>
        </table></div>
      </Section>
      <Section id="benefits" title="What Nexora does for your salon">
        <ul className="why-grid why-grid-four">{benefits.map(([Icon, title, detail]) => <li className="why-card" key={title}><Icon size={24} aria-hidden="true" /><h3>{title}</h3><p>{detail}</p></li>)}</ul>
      </Section>

      <Section id="comparison" title="Nexora vs Fresha, Salonist and MioSalon" soft>
        <p className="why-intro">Compare public pricing and booking terms. Reviewed <time dateTime="2026-12-04">4 December 2026</time>.</p>
        <p className="why-table-hint">Swipe or scroll to see all four platforms.</p>
        <div className="why-table-scroll" role="region" aria-label="Scrollable platform comparison" tabIndex={0}>
          <table><caption className="why-visually-hidden">Salon software pricing and booking comparison</caption>
            <thead><tr><th scope="col">What to compare</th><th scope="col" className="why-nexora-col">Nexora</th>{competitors.map(({ name, url }) => <th key={name} scope="col"><a href={url}>{name}</a></th>)}</tr></thead>
            <tbody>{comparison.map(([label, ...values]) => <tr key={label}><th scope="row">{label}</th>{values.map((value, index) => <td className={index === 0 ? 'why-nexora-col' : undefined} key={value}>{value}</td>)}</tr>)}</tbody>
          </table>
        </div>
        <p className="why-note">Competitor prices use the currency shown on the linked official pages. Local prices, taxes, trials and payment processing terms may vary by market.</p>
        <div className="why-faq">
          <details>
            <summary>Also comparing Easy Salon, Invoay, MioSalon or Zenoti?</summary>
            <p>Check the features your salon needs in each provider’s official documentation. Reviewed <time dateTime="2026-12-05">5 December 2026</time>.</p>
            <ul>
              {additionalProviders.map(({ name, url, detail }) => <li key={name}>{detail} <a href={url}>{name} official site</a></li>)}
            </ul>
          </details>
        </div>
      </Section>

      <Section id="fees" title="When each booking fee applies">
        <p className="why-intro">Some fees are charged once to acquire a marketplace client. Others apply to each eligible booking.</p>
        <div className="why-fee-layout">
          <figure className="why-card why-fees">
            <figcaption>Published headline rates</figcaption>
            <Bar label="Nexora paid subscriptions" value={0} maximum={20} display="0%" emphasis />
            <Bar label="Nexora Marketplace Partner (planned)" value={partnerRate} maximum={20} display={`${partnerRate}%`} emphasis />
            {competitors.map(({ name, fee }) => <Bar key={name} label={name} value={fee} maximum={20} display={`${fee}%`} />)}
          </figure>
          <div className="why-card why-fee-scope">
            <h3>What the percentages cover</h3>
            <dl>
              <div><dt>Nexora paid plans</dt><dd>0% Nexora booking commission applies to direct bookings under paid subscriptions; eligible Partner QR is planned 10% / 90% salon, Coming Soon.</dd></div>
              <div><dt>Nexora Marketplace Partner</dt><dd>Coming Soon. The planned fee would apply only to eligible partner service value after verified payment and service completion, once onboarding and settlement are approved.</dd></div>
              {competitors.map(({ name, scope }) => <div key={name}><dt>{name}</dt><dd>{scope}</dd></div>)}
            </dl>
          </div>
        </div>
      </Section>

      <Section id="calculator" title="See what your bookings could cost" soft>
        <p className="why-intro">Marketplace Partner is Coming Soon. Compare its planned fees with a paid subscription at your monthly booking volume. This illustration is not an available enrollment or a guaranteed saving.</p>
        {!livePricing && <div className="why-price-status" role="status">
          <span>{status === 'loading' ? 'Showing estimates from published prices while live terms load.' : 'Showing estimates from published prices. Live terms and feature matching are currently unavailable.'}</span>
          {status !== 'loading' && <button className="why-button why-button-outline" type="button" onClick={retry}>Retry live terms</button>}
        </div>}
        <Calculator rows={catalog} live={livePricing} partnerRate={partnerRate} />
      </Section>

      <Section id="continuity" title="What happens when your plan changes">
        <p className="why-intro">Your website and customer records are retained when feature access changes. Past bookings keep their original commission terms.</p>
        <ol className="why-grid why-grid-three why-timeline">
          <li className="why-card"><LockKeyhole aria-hidden="true" size={23} /><h3>While your plan is active</h3><p>Paid features follow the verified subscription term. Direct bookings attributed to that term carry 0% Nexora commission; the separate eligible Partner QR model is planned at 10% / 90%, Coming Soon.</p></li>
          <li className="why-card"><Layers3 aria-hidden="true" size={23} /><h3>When your term ends</h3><p>Free Forever applies when there is no active paid or trial term. Marketplace Partner onboarding requires consent, eligibility, KYC and a valid settlement setup.</p></li>
          <li className="why-card"><RefreshCw aria-hidden="true" size={23} /><h3>After a verified renewal</h3><p>Eligible paid tools become available when the renewed term is active.</p></li>
        </ol>
      </Section>

      <Section id="annual-savings" title="See what yearly billing saves" soft>
        <p className="why-intro">Compare one yearly payment with 12 monthly payments for the same plan.</p>
        <ul className="why-grid why-grid-four">
          {prices.map(({ plan, monthly, annual }) => {
            const saved = monthly * 12 - annual;
            const percent = Math.round(saved / (monthly * 12) * 100);
            return <li className={`why-card why-savings-card${plan === 'standard' ? ' why-standard' : ''}`} key={plan}>
              <h3>{WHY_PLAN_NAMES[plan]}</h3>
              <Bar label={saved >= 0 ? 'Yearly savings' : 'Extra cost'} value={Math.min(100, Math.abs(percent))} maximum={100} display={`~${Math.abs(percent)}%`} emphasis />
              <p className="why-price">{inr(annual)} <small>/ year</small></p>
              <p>{inr(Math.round(annual / 12))}/mo equivalent</p>
              <p className="why-note">{saved >= 0 ? 'Save' : 'Costs'} <strong>{inr(Math.abs(saved))}</strong>{saved < 0 ? ' more' : ''} over 12 months.</p>
            </li>;
          })}
        </ul>
      </Section>

      <Section id="showcase" title="Tools for running and growing your salon">
        <ul className="why-grid why-grid-three">
          {showcase.map(({ title, detail, href, image, alt }) => (
            <li className="why-card why-showcase-card" key={title}>
              <div className="why-showcase-media">
                <img src={`/nexora-why/${image}.webp`} alt={alt} loading="lazy" decoding="async" />
              </div>
              <div className="why-showcase-copy">
                <h3>{title}</h3>
                <p>{detail}</p>
                <a href={href}>Explore {title.toLowerCase()} <ArrowRight size={15} aria-hidden="true" /></a>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="marketplace-payment" title="Marketplace Partner payment distribution" soft>
        <p>Illustration of the planned, Coming Soon Marketplace Partner model for ₹1,000 of eligible service value, before processor fees, taxes or refunds. This is not a live settlement or payout.</p>
        <ol className="why-grid why-grid-three why-flow">
          <li className="why-card"><h3>Verify payment capture</h3><p>Confirm payment and the eligible service value attributed to the Marketplace Partner booking.</p></li>
          <li className="why-card"><h3>Confirm service completion</h3><p>{inr(1000 * partnerRate)} is the Nexora commission at {partnerRate}%.</p></li>
          <li className="why-card"><h3>Determine salon share</h3><p>{inr(100_000 - 1000 * partnerRate)} remains before applicable deductions. Settlement follows the approved setup.</p></li>
        </ol>
        <p className="why-note">Illustrative payment flow only. Marketplace Partner enrollment is not currently offered and is separate from subscriptions.</p>
      </Section>

      <Section id="plans" title="Nexora pricing options">
        <ul className="why-grid why-grid-three">
          <li className="why-card"><h3>Free Forever</h3><p className="why-price">{inr(free?.pricePaise ?? 0)}</p><p>Entry-level salon profile and booking tools.</p><a href="/pricing#entry-free">Explore Free Forever</a></li>
          <li className="why-card"><h3>Marketplace Partner</h3><p className="why-price">{inr(partner?.pricePaise ?? 0)} fixed</p><p>Coming Soon · planned {partnerRate}% on eligible Marketplace Partner bookings only. Enrollment is not currently offered.</p><a href="/pricing#entry-marketplace_partner">View planned Partner terms</a></li>
          {PAID_PLANS.map((plan) => {
            const month = monthly.find((row) => row.plan === plan);
            const pricing = prices.find((row) => row.plan === plan);
            return <li className={`why-card${plan === 'standard' ? ' why-standard' : ''}`} key={plan}>
              <h3>{WHY_PLAN_NAMES[plan]} {plan === 'standard' && <span>Recommended</span>}</h3>
              {pricing && <><p className="why-price">{inr(pricing.monthly)} <small>/ month</small></p><p>{inr(pricing.annual)} billed yearly · GST included</p></>}
              {month && <p>{month.staffSeats === null ? 'Unlimited team seats' : `${month.staffSeats} team ${month.staffSeats === 1 ? 'seat' : 'seats'}, including owner`}</p>}
              <p>0% Nexora booking commission on direct bookings. Eligible Marketplace Partner QR bookings: planned 10%, salon share 90%; enrollment Coming Soon.</p><a href="/pricing#pricing">View {WHY_PLAN_NAMES[plan]} on Pricing</a>
            </li>;
          })}
        </ul>
      </Section>

      <Section id="faq" title="Frequently asked questions" soft>
        <div className="why-faq">{faq.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
      </Section>

      <Section id="technology" title="Technology Ecosystem">
        <ul className="why-grid why-grid-three">
          <li className="why-card"><h3>Supabase</h3><p>StudioFlow database and account authentication.</p></li>
          <li className="why-card"><h3>Vercel</h3><p>Hosting for the public Nexora site.</p></li>
          <li className="why-card"><h3>GitHub</h3><p>Source control and automated repository checks.</p></li>
          <li className="why-card"><h3>Resend</h3><p>Delivery of Nexora account verification emails.</p></li>
          <li className="why-card"><h3>WhatsApp</h3><p>Direct contact through the published Nexora WhatsApp link.</p></li>
        </ul>
      </Section>

      <section className="why-final" aria-labelledby="why-final-title"><div className="why-wrap">
        <h2 id="why-final-title">Choose the plan that fits your salon.</h2>
        <p>Explore the plan comparison or check eligibility for a 14-day Standard trial without a card.</p>
        <div className="why-actions"><StarBorderWrap radius={12}><a className="why-button" href="/pricing#comparison">Compare plan features <ArrowRight size={17} aria-hidden="true" /></a></StarBorderWrap><a className="why-button why-button-outline" href="/salon-onboarding#templates">Browse Website Templates</a><a className="why-button why-button-outline" href="/pricing#entry-trial">See Standard trial</a></div>
      </div></section>
    </main>
    <footer className="why-footer"><div className="why-wrap"><a href="/">Nexora SalonOS</a><a href="#comparison">Compare Nexora</a><a href="/privacy">Privacy notice</a></div></footer>
  </div>;
}
