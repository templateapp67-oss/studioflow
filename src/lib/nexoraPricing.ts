import { GROWTH_PARTNER_FAQS } from './nexoraGrowthPartnerFaqs';
import { NEXORA_STAFF_SEAT_LIMITS, NEXORA_EXTRA_SEAT_DISCLOSURE } from './nexoraComparisonMatrix';
import { addOnIncludedPlanIds, resolveApprovedEntitlements } from './nexoraPlanEntitlements.js';

export type BillingInterval = 'monthly' | 'annual';
export type PricingPlanId = 'lite' | 'grow' | 'standard' | 'premium';

// The attached landing-page reference flags generic metrics/testimonials as sample.
// This experience contains none of those claims; only user-approved pricing is shown.
export const SAMPLE_CONTENT = false;
export const PRICING_PAGE_COPY = {
  hero: {
    eyebrow: 'NEXORA SALONOS PRICING',
    title: 'The Right Tools to Grow Your',
    emphasis: 'Salon Business.',
    description: 'Whether you run an independent beauty studio or manage a growing salon chain, Nexora SalonOS gives you tools to manage bookings, customers, staff, payments and business operations from one platform.',
    note: 'Compare monthly and yearly GST-inclusive prices. Check payment availability after selecting a plan.',
  },
  benefits: {
    eyebrow: 'MADE FOR EVERYDAY SALON WORK',
    title: 'Why Salons Choose Nexora SalonOS.',
    description: 'Bring supported salon workflows into a connected workspace, with tools designed around the way salons work.',
  },
  demo: {
    eyebrow: 'SEE NEXORA IN ACTION',
    title: 'Explore the workspace with our team.',
    description: 'Request a walkthrough of the salon workflows and plan details you want to review.',
  },
  closing: {
    eyebrow: 'YOUR NEXT STEP',
    title: 'Ready to Take Your Salon Business Forward?',
    description: 'Start managing your salon more professionally with Nexora SalonOS.',
  },
} as const;

export const PRICING_BENEFITS = [
  { title: 'Your salon business in one place', description: 'Keep supported salon workflows together in one owner workspace.', icon: 'workspace' },
  { title: 'Better appointment management', description: 'Review and manage appointments made through your published salon website.', icon: 'calendar' },
  { title: 'Organized customer records', description: 'Find customer and booking details in the tools your workspace supports.', icon: 'customers' },
  { title: 'Easier billing and payments', description: 'Use available owner-side POS tools for salon transactions.', icon: 'payments' },
  { title: 'Better staff coordination', description: 'Manage staff profiles and supported team workflows.', icon: 'staff' },
  { title: 'Customer retention tools', description: 'Explore existing customer engagement and loyalty tools.', icon: 'retention' },
  { title: 'Business analytics', description: 'See operational information provided by your existing workspace.', icon: 'analytics' },
  { title: 'A professional online presence', description: 'Build a salon website from Nexora’s existing templates.', icon: 'online' },
] as const;
export type EntitlementState = 'included' | 'excluded' | 'review';

export interface PricingPlan {
  id: PricingPlanId;
  name: string;
  annualMonthlyEquivalent: number;
  annualTotal: number;
  monthlyPrice: number | null;
  description: string;
  positioning: string;
  cta: string;
  popular?: boolean;
}

export const PRICING_VERSION = '2026-12-01';
export const TRIAL_POLICY = { days: 14, planId: 'standard', planIds: ['standard'] as const, requiresCard: false, autoCharge: false, activationConfigured: true } as const;
export const STANDARD_TRIAL_END_COPY = `After ${TRIAL_POLICY.days} days, your salon continues on Free Forever unless you have an active paid plan. You can choose a paid plan at checkout.${TRIAL_POLICY.autoCharge ? '' : ' You will not be charged automatically.'}`;

export const SUBSCRIPTION_COMMISSION_BPS = 0 as const;
export const ENTRY_PLANS = [{ id: 'free', name: 'Free Forever', fixedPricePaise: 0 }] as const;

/**
 * Public-copy mirror of the approved Free Forever contract in
 * supabase/migrations/20261203111354_studioflow_free_forever_plan_fallback.sql.
 * Keep aligned with scripts/verify-subscription-free-plan.mjs when the plan
 * contract is intentionally changed. It does not drive backend access.
 */
export const FREE_FOREVER_FEATURES = [
  { id: 'business-profile', label: 'Basic business profile and marketplace listing' },
  { id: 'mini-website', label: 'Mini-website/storefront' },
  { id: 'services', label: 'Service catalogue' },
  { id: 'service-pricing', label: 'Service pricing' },
  { id: 'gallery', label: 'Photo gallery' },
  { id: 'location', label: 'Business location' },
  { id: 'social', label: 'Social profile details' },
  { id: 'sharing', label: 'Shareable business presence' },
  { id: 'online-booking', label: 'Online booking' },
  { id: 'availability', label: 'Availability' },
  { id: 'booking-management', label: 'Booking management' },
] as const;

export const FREE_FOREVER_LIMITATIONS = [
  'Additional staff seats',
  'Customer CRM or booking-history tools',
  'POS, invoices or paid billing tools',
  'Inventory, stock alerts or inventory reports',
] as const;

export const FREE_FOREVER_SUMMARY =
  'Free Forever includes a basic business profile and marketplace listing, a mini-website/storefront, services and pricing, gallery, location and social sharing, online booking, availability and booking management.';

export const FREE_FOREVER_LIMITATIONS_SUMMARY =
  'Free Forever does not include additional staff seats, customer CRM or booking-history tools, POS, invoices, inventory or paid-plan reporting. The mini-website is not the separate 16-template free salon website offer.';
// Separate commercial model; never include this record in subscription selection or checkout.
export const MARKETPLACE_COMMISSION_MODEL = { id: 'marketplace_partner', name: 'Marketplace Partner', fixedPricePaise: 0, commissionBps: 1000, enrollmentConfigured: false } as const;
export const marketplaceCommissionPercent = MARKETPLACE_COMMISSION_MODEL.commissionBps / 100;
export const marketplaceSalonPercent = 100 - marketplaceCommissionPercent;
export const marketplaceSplitLabel = `${marketplaceCommissionPercent}% / ${marketplaceSalonPercent}%`;
export const PLAN_PRICE_PAISE = { lite: { monthly: 83229, annual: 799000, discount: 20 }, grow: { monthly: 166556, annual: 1499000, discount: 25 }, standard: { monthly: 297500, annual: 2499000, discount: 30 }, premium: { monthly: 694306, annual: 4999000, discount: 40 } } as const;
export const PRICING_PLANS: PricingPlan[] = [
  { id: 'lite', name: 'Lite', annualMonthlyEquivalent: 666, annualTotal: PLAN_PRICE_PAISE.lite.annual / 100, monthlyPrice: PLAN_PRICE_PAISE.lite.monthly / 100, description: 'For independent professionals getting started.', positioning: 'For independent beauty professionals who need an organized way to manage their everyday salon business.', cta: 'Continue with Lite' },
  { id: 'grow', name: 'Grow', annualMonthlyEquivalent: 1249, annualTotal: PLAN_PRICE_PAISE.grow.annual / 100, monthlyPrice: PLAN_PRICE_PAISE.grow.monthly / 100, description: 'For small salons with steady bookings.', positioning: 'For salons that want better customer management, booking control and business visibility.', cta: 'Continue with Grow' },
  { id: 'standard', name: 'Standard', annualMonthlyEquivalent: 2083, annualTotal: PLAN_PRICE_PAISE.standard.annual / 100, monthlyPrice: PLAN_PRICE_PAISE.standard.monthly / 100, description: 'For growing teams and connected operations.', positioning: 'For growing teams looking for more connected day-to-day salon operations.', cta: 'Continue with Standard', popular: true },
  { id: 'premium', name: 'Premium', annualMonthlyEquivalent: 4166, annualTotal: PLAN_PRICE_PAISE.premium.annual / 100, monthlyPrice: PLAN_PRICE_PAISE.premium.monthly / 100, description: 'For established and multi-branch businesses.', positioning: 'For established salons and larger beauty businesses requiring comprehensive management and advanced operational controls.', cta: 'Continue with Premium' },
];

export interface FeatureItem { id: string; label: string; description: string; }
export interface FeatureCategory { id: string; label: string; items: FeatureItem[]; }
const items = (rows: Array<[string, string, string]>): FeatureItem[] => rows.map(([id, label, description]) => ({ id, label, description }));

export const FEATURE_CATEGORIES: FeatureCategory[] = [
  { id: 'presence', label: 'Online Presence', items: items([
    ['mini-website','Mini Website','Published salon website experience.'],['business-profile','Custom Business Profile','Business details and brand profile.'],['services','Salon Services Display','Service catalogue and descriptions.'],['service-pricing','Service Pricing Display','Published prices for salon services.'],['gallery','Photo Gallery','Salon imagery and work gallery.'],['location','Location and Contact Details','Salon location and contact details.'],['social','Social Media Links','Links configured by the salon.'],['sharing','Website Sharing','Shareable public salon website.'],['online-booking','Online Booking','Appointment booking from a salon website.'],['availability','Booking Availability','Availability and slot handling.'],['booking-management','Booking Management','Owner-side appointment management.'],
  ]) },
  { id: 'customers', label: 'Customer Management', items: items([
    ['customer-database','Customer Database','Customer records associated with a salon.'],['profiles','Customer Profiles','Customer account and profile information.'],['booking-history','Booking History','Past and upcoming salon bookings.'],['crm','Customer CRM','Customer management tools.'],['notes','Customer Notes','Salon-side customer notes.'],['segmentation','Customer Segmentation','Audience grouping tools.'],['repeat','Repeat Customer Management','Tools to manage returning customers.'],['retention','Customer Retention Tools','Retention and follow-up workflows.'],['loyalty','Loyalty and Rewards','Rewards and loyalty capabilities.'],
  ]) },
  { id: 'billing', label: 'Billing and POS', items: items([
    ['pos','POS Billing','Salon-side point-of-sale billing.'],['invoices','Invoice Generation','Invoices or receipts generated in salon.'],['service-billing','Service Billing','Bill salon services.'],['payments','Payment Tracking','Record service payment status.'],['expenses','Expense Management','Business expense records.'],['daily-sales','Daily Sales Reports','Day-level salon sales summaries.'],['revenue','Revenue Reports','Revenue reporting.'],['qr','Salon QR Payment Collection','The salon’s own payment QR collection; separate from Nexora subscription payments.'],['transactions','Transaction History','Salon transaction history.'],
  ]) },
  { id: 'staff', label: 'Staff Management', items: items([
    ['staff-profiles','Staff Profiles','Team member profiles.'],['staff-access','Staff Access','Staff access to supported workspace tools.'],['scheduling','Staff Scheduling','Staff schedule management.'],['staff-management','Staff Management','Manage salon team members.'],['attendance','Attendance System','Staff attendance tracking.'],['performance','Staff Performance Reports','Staff performance reporting.'],['permissions','Role-Based Permissions','Role-based access controls.'],
  ]) },
  { id: 'automation', label: 'WhatsApp and Automation', items: items([
    ['notifications','Booking Notifications','Booking-related customer communications.'],['reminders','Appointment Reminders','Appointment reminder tools.'],['follow-up','Customer Follow-Up','Customer follow-up communication.'],['whatsapp','WhatsApp Integration','WhatsApp-related business workflows.'],['whatsapp-api','WhatsApp API','Meta/WhatsApp Business API integrations.'],['campaigns','Automated Campaigns','Automated marketing campaigns.'],['recall','Customer Recall','Customer recall workflows.'],['marketing','Marketing Notifications','Marketing notification capabilities.'],
  ]) },
  { id: 'inventory', label: 'Inventory Management', items: items([
    ['catalogue','Product Catalogue','Salon product cataloguing.'],['inventory','Inventory Tracking','Inventory quantity tracking.'],['stock','Stock Management','Stock management tools.'],['alerts','Stock Alerts','Low-stock alerts.'],['product-sales','Product Sales','Product sale management.'],['inventory-reports','Inventory Reports','Inventory reporting.'],
  ]) },
  { id: 'analytics', label: 'Analytics and Reports', items: items([
    ['analytics','Dashboard Analytics','Owner dashboard summaries.'],['booking-reports','Booking Reports','Booking activity reporting.'],['customer-reports','Customer Reports','Customer reporting.'],['revenue-analytics','Revenue Analytics','Revenue analytics.'],['staff-reports','Staff Reports','Staff reporting.'],['stock-reports','Inventory Reports','Inventory reporting.'],['insights','Business Insights','Business performance insights.'],['advanced-analytics','Advanced Analytics','Advanced analytics capabilities.'],
  ]) },
  { id: 'business', label: 'Business Management', items: items([
    ['advanced-salon-management','Advanced Salon Management','Advanced salon operations, as named in the approved Standard plan inputs.'],['multiple-staff','Multiple Staff Support','Multiple staff member support.'],['branches','Multi-Branch Management','Multiple salon location support.'],['advanced-permissions','Advanced Permissions','Advanced role and access controls.'],['performance-dashboard','Business Performance Dashboard','Business operations overview.'],['priority-support','Priority Support','Priority support service.'],['premium-support','Premium Support','Premium support service.'],
  ]) },
];

/**
 * The plan-entitlement matrix now lives in `nexoraPlanEntitlements.ts` as one
 * explicit, approved line per catalogue feature. Every cell is `included` or
 * `excluded`; `review` is kept in the type so an unapproved row can fail closed,
 * but it must never appear in that matrix (the pricing verification suite fails
 * the build if it does).
 *
 * The UI must still not infer access from code presence — it reads this map only.
 */
export const FEATURE_PLAN_ENTITLEMENTS: Record<string, Record<PricingPlanId, EntitlementState>> =
  resolveApprovedEntitlements();

/** True only when every cell of a feature is an approved binary entitlement. */
export function isEntitlementApproved(featureId: string): boolean {
  const plans = FEATURE_PLAN_ENTITLEMENTS[featureId];
  return Boolean(plans) && PRICING_PLANS.every(plan => plans[plan.id] === 'included' || plans[plan.id] === 'excluded');
}

/**
 * Catalogue entries the comparison table may render. Unapproved (`review`) cells
 * are never published, so a row missing from the approved matrix cannot leak a
 * half-answered comparison into the customer-facing table.
 */
export const PUBLISHED_COMPARISON_FEATURE_IDS: string[] = FEATURE_CATEGORIES
  .flatMap(category => category.items.map(item => item.id))
  .filter(isEntitlementApproved);

export const PENDING_PRICING_SELECTION_KEY = 'nexora_pending_pricing_selection';
export interface PendingPricingSelection { planId: PricingPlanId; billingInterval: BillingInterval; savedAt: number; }
export function isPricingPlanId(value: string | null | undefined): value is PricingPlanId {
  return PRICING_PLANS.some(plan => plan.id === value);
}
export function isBillingInterval(value: string | null | undefined): value is BillingInterval {
  return value === 'monthly' || value === 'annual';
}
export function savePendingPricingSelection(selection: PendingPricingSelection): void {
  try { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(PENDING_PRICING_SELECTION_KEY, JSON.stringify(selection)); } catch { /* URL redirect also carries the non-sensitive plan identifiers. */ }
}
export function readPendingPricingSelection(): PendingPricingSelection | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const value = JSON.parse(sessionStorage.getItem(PENDING_PRICING_SELECTION_KEY) || 'null') as Partial<PendingPricingSelection> | null;
    if (!value || !isPricingPlanId(value.planId) || !isBillingInterval(value.billingInterval) || !Number.isFinite(value.savedAt)) return null;
    if (Date.now() - Number(value.savedAt) > 30 * 60 * 1000) return null;
    return { planId: value.planId, billingInterval: value.billingInterval, savedAt: Number(value.savedAt) };
  } catch { return null; }
}
export function clearPendingPricingSelection(): void {
  try { if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(PENDING_PRICING_SELECTION_KEY); } catch { /* Storage can be unavailable in privacy-restricted contexts. */ }
}
export const SUBSCRIPTION_CONFIRMATION_KEY = 'nexora_subscription_confirmation';
export interface SubscriptionConfirmationSelection {
  planId: PricingPlanId;
  billingInterval: BillingInterval;
  savedAt: number;
}

/** A return marker for the confirmation UI only; it never grants plan access. */
export function saveSubscriptionConfirmation(selection: SubscriptionConfirmationSelection): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SUBSCRIPTION_CONFIRMATION_KEY, JSON.stringify(selection));
    }
  } catch { /* The active plan remains available in the authenticated billing view. */ }
}

export function readSubscriptionConfirmation(): SubscriptionConfirmationSelection | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const value = JSON.parse(sessionStorage.getItem(SUBSCRIPTION_CONFIRMATION_KEY) || 'null') as
      Partial<SubscriptionConfirmationSelection> | null;
    if (!value || !isPricingPlanId(value.planId) || !isBillingInterval(value.billingInterval) ||
        !Number.isFinite(value.savedAt)) return null;
    if (Date.now() - Number(value.savedAt) > 7 * 24 * 60 * 60 * 1000) return null;
    return { planId: value.planId, billingInterval: value.billingInterval, savedAt: Number(value.savedAt) };
  } catch { return null; }
}

export function clearSubscriptionConfirmation(): void {
  try { if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(SUBSCRIPTION_CONFIRMATION_KEY); } catch { /* Storage can be unavailable. */ }
}

export function pricingAuthPath(selection: Pick<PendingPricingSelection, 'planId' | 'billingInterval'>): string {
  const params = new URLSearchParams({ auth: 'signup', pricing_plan: selection.planId, billing_interval: selection.billingInterval });
  return `/login?${params.toString()}`;
}
export function pricingResumePath(selection: Pick<PendingPricingSelection, 'planId' | 'billingInterval'>): string {
  const params = new URLSearchParams({ resume_plan: selection.planId, billing_interval: selection.billingInterval });
  return `/pricing?${params.toString()}`;
}

export type EntryPlanId = 'free' | 'marketplace_partner' | 'trial';

export function isEntryPlanId(value: string | null): value is EntryPlanId {
  return value === 'free' || value === 'marketplace_partner' || value === 'trial';
}

export function entryPlanResumePath(plan: EntryPlanId): string {
  return `/pricing?entry_plan=${plan}`;
}

export function entryPlanAuthPath(plan: EntryPlanId): string {
  return `/login?auth=signup&pricing_entry=${plan}`;
}

export type AddOn = { id: string; name: string; description: string; price: number | null; availability: 'unconfigured' | 'available'; includedPlanIds: PricingPlanId[]; };
export const PRICING_ADD_ONS: AddOn[] = [
  // Bundling is derived from the approved entitlement matrix so an add-on can
  // never be billed on top of a plan that already includes the capability.
  { id: 'wa-api', name: 'WhatsApp Business API', description: 'Connect business messaging workflows with WhatsApp Business API.', price: null, availability: 'unconfigured', includedPlanIds: addOnIncludedPlanIds('wa-api') },
  { id: 'marketing', name: 'Advanced Marketing Automation', description: 'Build more connected campaign and customer recall workflows.', price: null, availability: 'unconfigured', includedPlanIds: [] },
  { id: 'staff-seats', name: 'Additional Staff Seats', description: NEXORA_EXTRA_SEAT_DISCLOSURE, price: null, availability: 'unconfigured', includedPlanIds: [] },
  { id: 'branches', name: 'Additional Branches', description: 'Extra branch add-ons are not currently available.', price: null, availability: 'unconfigured', includedPlanIds: [] },
  { id: 'inventory', name: 'Advanced Inventory Management', description: 'Add deeper product and stock management workflows.', price: null, availability: 'unconfigured', includedPlanIds: [] },
  { id: 'analytics', name: 'Advanced Analytics', description: 'Explore deeper operational and business reporting.', price: null, availability: 'unconfigured', includedPlanIds: [] },
  { id: 'website', name: 'Premium Website Customization', description: 'Explore additional customization for your salon website.', price: null, availability: 'unconfigured', includedPlanIds: [] },
  { id: 'support', name: 'Priority Support', description: 'Priority Support is not currently offered.', price: null, availability: 'unconfigured', includedPlanIds: [] },
];

export const PRICING_FAQS = [
  [GROWTH_PARTNER_FAQS[0].question, GROWTH_PARTNER_FAQS[0].answer],
  ['What is Nexora SalonOS?', 'NEXORA is a beauty-business ecosystem. NEXORA SalonOS is its core salon-management product for supported salon workflows such as services, staff, appointments, customer records and billing. Customer-facing and partner modules are separate experiences.'],
  ['What is included in Free Forever?', FREE_FOREVER_SUMMARY + ' ' + FREE_FOREVER_LIMITATIONS_SUMMARY],
  ['What is the difference between Free Forever and the 14-Day Standard Trial?', 'Free Forever is an ongoing ₹0 entry option. The Standard Trial provides 14 days of Standard access, subject to usage limits. The free salon website is a separate offer.'],
  ['Do I need a credit card for the 14-Day Standard Trial?', 'No. You can start the 14-day Standard Trial without a credit or debit card. You will not be charged automatically.'],
  ['What happens when the Standard Trial ends?', STANDARD_TRIAL_END_COPY],
  ['Which plan is right for my salon?', 'Lite is positioned for independent professionals, Grow for small salons with steady bookings, Standard for growing businesses and Premium for established or larger operations. The comparison table lists approved feature entitlements for each plan.'],
  ['Is there a monthly billing option?', 'Yes. Monthly subscription billing is available alongside yearly billing. Select Monthly or Yearly to see the GST-inclusive amount and continue to Razorpay Checkout; payment availability is checked when checkout starts. Yearly monthly-equivalent figures are not monthly instalment rates.'],
  ['How does annual billing work?', 'Yearly plans are billed in one payment and include GST. The plan cards show the current yearly totals, Monthly × 12 comparison, savings and monthly equivalent. A yearly monthly-equivalent figure is not the separate monthly billing rate. Subscription plans have 0% NEXORA booking commission on direct bookings, subject to the current subscription terms.'],
  ['Can I cancel or request a refund?', 'Choosing a plan opens Razorpay Checkout, but you are not charged until you authorise and complete payment. Final paid-subscription cancellation, renewal and refund terms are not published here; obtain the applicable written terms before paying.'],
  ['Is WhatsApp Business API included?', 'The approved plan entitlements include WhatsApp Business API in Standard and Premium. Provider credentials, delivery setup and applicable provider or message charges are separate from this website’s plan comparison.'],
  ['Which plans include a salon website?', 'Lite, Grow, Standard and Premium include the no-code website builder and 16 template choices. Template preview, website publishing and custom-domain setup are different steps. Confirm custom-domain eligibility and charges with NEXORA before purchase.'],
  ['Can customers book appointments online?', 'Yes. Online booking, booking availability and owner-side booking management are included in all four paid plans, Lite through Premium. Availability still depends on the salon’s service, staff and schedule configuration.'],
  ['How many staff seats are included?', `Total active team seats include the salon owner: Free Forever ${NEXORA_STAFF_SEAT_LIMITS.free}, Lite ${NEXORA_STAFF_SEAT_LIMITS.lite}, Grow ${NEXORA_STAFF_SEAT_LIMITS.grow}, Standard ${NEXORA_STAFF_SEAT_LIMITS.standard} and Premium ${NEXORA_STAFF_SEAT_LIMITS.premium}. Staff-management tools are included from Grow; seat capacity does not mean every staff feature is included. ${NEXORA_EXTRA_SEAT_DISCLOSURE}`],
  ['Does NEXORA support salon billing and POS?', 'Yes. POS billing, service billing, invoices, payment tracking and day-level sales reports are included in the four paid plans. Expense management and revenue reporting start from Grow.'],
  ['Is inventory management available?', 'Inventory tracking, stock management, low-stock alerts and product sales are included from Grow onward. Inventory reports start from Standard. Lite does not include inventory management.'],
  ['Can I collect payments through my own salon QR code?', 'Salon QR payment collection is included in all four paid plans and remains separate from NEXORA subscription payments. QR collection is not a subscription payment method.'],
  ['Does NEXORA charge commission on direct bookings?', 'No. Direct bookings under paid SalonOS subscription plans carry 0% NEXORA booking commission, subject to the current subscription terms.'],
  ['Is the Marketplace Partner booking programme open?', `No. Marketplace Partner enrollment is currently marked Coming Soon. Its planned ${marketplaceCommissionPercent}% NEXORA commission and ${marketplaceSalonPercent}% salon share apply only to eligible Marketplace Partner bookings if the programme opens; they do not apply to all salon bookings. The B2B Beauty Marketplace is a separate module.`],
  ['What happens after I select a plan?', 'If you are not signed in, your selected plan and billing interval are saved through sign-in. Signed-in salon owners continue to Razorpay Checkout, where the selected monthly or yearly total is shown before payment.'],
  ['Can I contact support?', 'Use the support channel already provided to your NEXORA account or the official WhatsApp/Help Centre links on the public website. No plan currently promises Priority or Premium Support because no support service level has been configured.'],
  ['Are there additional charges?', 'Published monthly and yearly subscription prices include GST. Provider usage, optional setup, custom-domain and other third-party charges are not included unless the written offer says so. Ask NEXORA for the complete written total before purchasing a separate service.'],
] as const;
