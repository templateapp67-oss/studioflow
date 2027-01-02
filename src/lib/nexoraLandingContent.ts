import { FEATURE_CATEGORIES, PRICING_PLANS, TRIAL_POLICY, type FeatureItem } from './nexoraPricing';
import { NEXORA_STAFF_SEAT_LIMITS, NEXORA_EXTRA_SEAT_DISCLOSURE } from './nexoraComparisonMatrix';
import { nexoraBreadcrumbListSchema, nexoraBreadcrumbsForPath } from './nexoraBreadcrumbs';
import { nexoraOrganizationSchema } from './nexoraOrganization';
import { nexoraFaqPageSchema, nexoraSoftwareApplicationSchema } from './nexoraStructuredData';

/**
 * Business content for the NEXORA SALONOS landing page.
 *
 * Content lives here so the landing components stay presentational. Every
 * feature row points at an entry of the approved product catalogue in
 * `nexoraPricing.ts` — nothing on this page is invented at the component
 * level, and anything that has not been commercially confirmed is labelled as
 * pending rather than presented as an entitlement.
 */

/** Real, configured destinations used by the landing page. */
export const NEXORA_LANDING_ROUTE = '/salon-os';
export const NEXORA_LOGIN_PATH = '/login';
export const NEXORA_SIGNUP_PATH = '/login?auth=signup';
/** The live Marketing campaigns module of the owner workspace (Promo Studio). */
export const NEXORA_PROMO_STUDIO_PATH = '/?app=1&module=22';
/** Public privacy notice for the demo-request form. */
export const NEXORA_PRIVACY_NOTICE_PATH = '/privacy';

export interface LandingNavLink {
  label: string;
  href: string;
  /** Anchors are resolved on the landing page itself. */
  external?: boolean;
}

export const NEXORA_LANDING_NAV: LandingNavLink[] = [
  { label: 'Home', href: '/', external: true },
  { label: 'Features', href: '#features' },
  { label: 'AI Tools', href: '/salon-os#ai-tools', external: true },
  { label: 'Solutions', href: '#solutions' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQs', href: '/faq', external: true },
  { label: 'B2B Marketplace', href: '/b2b-beauty-marketplace', external: true },
  { label: 'Salon Job Portal', href: '/salon-job-portal', external: true },
  { label: 'Growth Partner Network', href: '/growth-partner-network', external: true },
  { label: 'Growth Partner Rewards', href: '/growth-partner-rewards', external: true },
];

export const NEXORA_FOOTER_NAV: { title: string; links: LandingNavLink[] }[] = [
  {
    title: 'Product',
    links: [
      { label: 'Features', href: '#features' },
      { label: 'How it works', href: '#how-it-works' },
      { label: 'Salon solutions', href: '#solutions' },
      { label: 'Pricing', href: '#pricing' },
      { label: 'Compare plans', href: '#comparison' },
    ],
  },
  {
    title: 'Salon marketing',
    links: [
      { label: 'Marketing campaigns', href: NEXORA_PROMO_STUDIO_PATH, external: true },
    ],
  },
  {
    title: 'Resources',
    links: [
      { label: 'Business benefits', href: '#benefits' },
      { label: 'FAQs', href: '/faq', external: true },
      { label: 'Salon templates', href: '/salon-onboarding#templates', external: true },
      { label: 'B2B Beauty Marketplace', href: '/b2b-beauty-marketplace', external: true },
      { label: 'Salon Job Portal', href: '/salon-job-portal', external: true },
      { label: 'Growth Partner Network', href: '/growth-partner-network', external: true },
      { label: 'Growth Partner Rewards', href: '/growth-partner-rewards', external: true },
      { label: 'AI Tools', href: '/salon-os#ai-tools', external: true },
    ],
  },
  {
    title: 'Account',
    links: [
      { label: 'Login', href: NEXORA_LOGIN_PATH, external: true },
      { label: 'Get started', href: NEXORA_SIGNUP_PATH, external: true },
      { label: 'Pricing detail', href: '/pricing', external: true },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Privacy notice', href: NEXORA_PRIVACY_NOTICE_PATH, external: true },
    ],
  },
];

/** Factual, repository-backed overview numbers; deliberately no ROI or testimonial claims. */
export const NEXORA_OVERVIEW_FACTS = [
  { value: '79+', label: 'service options for salon catalogues' },
  { value: String(PRICING_PLANS.length), label: 'paid subscription tiers' },
  { value: String(TRIAL_POLICY.days), label: 'days in the Standard trial' },
] as const;

export const NEXORA_LANDING_COPY = {
  heroEyebrow: 'SALON MANAGEMENT SOFTWARE',
  heroTitle: 'Manage your salon with NEXORA SalonOS',
  heroDescription:
    'Manage bookings, customer details, staff and billing with the tools included in your plan. Create your salon website and let customers book through the separate online booking experience.',
  heroPrimary: 'Create My Salon Website',
  heroSecondary: 'Explore Features',
  heroNote: 'Illustrative interface preview — no live salon data is shown.',
  businessTypesTitle: 'Built for the Beauty and Wellness Industry',
  businessTypesDescription:
    'Whether you run a single chair or several locations, Nexora SalonOS is shaped around how beauty businesses actually work.',
  problemTitle: 'Stop Managing Your Salon With Disconnected Tools.',
  problemDescription:
    'Most salons run on notebooks, spreadsheets and personal apps. Nexora SalonOS brings the everyday parts of the job into one connected workspace.',
  featuresTitle: 'Everything Your Salon Needs to Operate Better.',
  featuresDescription:
    'Grouped by everyday salon tasks. Feature availability depends on the selected plan, approved entitlements and any required third-party setup.',
  howTitle: 'Get Started in Three Simple Steps.',
  howDescription: 'No parallel system to maintain. Start with the essentials and grow from there.',
  pricingTitle: 'Choose the Right Plan for Your Salon.',
  pricingDescription: 'Compare GST-inclusive monthly and yearly billing, plan features and the savings available with a one-payment yearly subscription.',
  promotionTitle: 'Create Your Salon Promotions. Share Them Everywhere.',
  promotionDescription:
    'Make professional promotional creatives for your salon without depending on a designer for every small offer.',
  operationsTitle: 'Your Salon Deserves More Than Manual Management.',
  operationsSubtitle: 'One Connected Place for Your Salon Operations.',
  benefitsTitle: 'More Control Over Your Daily Salon Operations.',
  testimonialsTitle: 'Built Around Real Salon Business Needs.',
  faqTitle: 'Frequently Asked Questions',
  finalTitle: 'Ready to Manage Your Salon More Simply?',
  finalDescription:
    'Bring your appointments, customers, team and business operations into one connected platform.',
} as const;

export const NEXORA_PRICING_INTRO = 'A tailored software solution for every salon, spa, tattoo studio, nail studio, pet grooming center, and skin clinic, regardless of business size.';

export interface BusinessType {
  id: string;
  title: string;
  description: string;
  icon: string;
}

/** The beauty and wellness business categories Nexora SalonOS is designed for. */
export const NEXORA_BUSINESS_TYPES: BusinessType[] = [
  { id: 'salon', title: 'Salons & beauty parlours', description: 'Appointments, services, billing and customer records in one workspace.', icon: 'scissors' },
  { id: 'barber', title: 'Barbershops', description: 'Chair-level scheduling, service menus and everyday POS billing.', icon: 'razor' },
  { id: 'spa', title: 'Spas & wellness centres', description: 'Package services, staff schedules and customer history.', icon: 'flower' },
  { id: 'nail', title: 'Nail studios', description: 'Frequent bookings, service add-ons and product stock.', icon: 'hand' },
  { id: 'tattoo', title: 'Tattoo studios', description: 'Consultation-to-session appointments and deposit billing.', icon: 'pen' },
  { id: 'clinic', title: 'Skin & beauty clinics', description: 'Service menus, practitioner allocation and reporting.', icon: 'heart' },
  { id: 'multi', title: 'Multi-location businesses', description: 'Branches, staff access and consolidated reporting.', icon: 'store' },
];

export interface ComparisonPoint {
  id: string;
  title: string;
  description: string;
}

/** "Before" column — the manual reality the product replaces. */
export const NEXORA_BEFORE_POINTS: ComparisonPoint[] = [
  { id: 'bookings', title: 'Appointments tracked manually', description: 'Bookings kept in notebooks, personal calendars or scattered chats.' },
  { id: 'customers', title: 'Customer information scattered', description: 'Contact details, preferences and visit history spread across files and phones.' },
  { id: 'staff', title: 'Staff schedules are hard to coordinate', description: 'Ch availability, working hours and leave are worked out by hand.' },
  { id: 'billing', title: 'Billing and expenses tracked separately', description: 'Daily sales, product costs and expenses never meet in one view.' },
  { id: 'marketing', title: 'Marketing handled manually', description: 'Every offer, reminder and promotion is prepared from scratch.' },
  { id: 'visibility', title: 'No clear business performance overview', description: 'Owners cannot see how the salon is actually performing.' },
];

/** "With Nexora" column — only capabilities that exist in the product today. */
export const NEXORA_WITH_POINTS: ComparisonPoint[] = [
  { id: 'bookings', title: 'Centralised appointment management', description: 'Owner-side booking tools alongside a published salon website.' },
  { id: 'customers', title: 'Connected customer records', description: 'Profiles, booking history and customer notes in one place.' },
  { id: 'staff', title: 'Better staff coordination', description: 'Staff profiles, scheduling and access controls for your team.' },
  { id: 'billing', title: 'Billing and business management tools', description: 'Owner-side POS, service and product billing with payment records.' },
  { id: 'marketing', title: 'Organised marketing workflows', description: 'Campaign creatives, customer communication and recall tools.' },
  { id: 'visibility', title: 'Useful business reports and insights', description: 'Appointment, revenue, staff and inventory reporting where supported.' },
];

export interface LandingFeatureCategory {
  id: string;
  title: string;
  benefit: string;
  icon: string;
  /** Ids of entries in the approved catalogue (nexoraPricing.FEATURE_CATEGORIES). */
  featureIds: string[];
}

/**
 * Landing feature groups. Each row points at the approved product catalogue so
 * the marketing page can never advertise a capability the product does not
 * have.
 */
export const NEXORA_LANDING_FEATURE_CATEGORIES: LandingFeatureCategory[] = [
  {
    id: 'appointments',
    title: 'Appointment management',
    benefit: 'See the day ahead and keep every slot accounted for.',
    icon: 'calendar',
    featureIds: ['online-booking', 'availability', 'booking-management', 'reminders'],
  },
  {
    id: 'customers',
    title: 'Customer management',
    benefit: 'Know who visited, what they booked and what they prefer.',
    icon: 'users',
    featureIds: ['customer-database', 'profiles', 'booking-history', 'crm', 'notes', 'segmentation'],
  },
  {
    id: 'billing',
    title: 'Billing and payments',
    benefit: 'Bill services and products at the counter, with the record kept.',
    icon: 'rupee',
    featureIds: ['pos', 'service-billing', 'payments', 'invoices', 'expenses', 'transactions'],
  },
  {
    id: 'staff',
    title: 'Staff management',
    benefit: 'Give the right people the right access, and track their day.',
    icon: 'staff',
    featureIds: ['staff-profiles', 'staff-access', 'scheduling', 'staff-management', 'attendance', 'performance'],
  },
  {
    id: 'inventory',
    title: 'Inventory and products',
    benefit: 'Know what is on the shelf before the customer asks for it.',
    icon: 'inventory',
    featureIds: ['catalogue', 'inventory', 'stock', 'alerts', 'product-sales'],
  },
  {
    id: 'marketing',
    title: 'Marketing and customer growth',
    benefit: 'Prepare campaigns and stay in touch with existing customers.',
    icon: 'megaphone',
    featureIds: ['campaigns', 'marketing', 'notifications', 'follow-up', 'recall', 'whatsapp'],
  },
  {
    id: 'analytics',
    title: 'Business analytics',
    benefit: 'Read bookings, revenue and team performance from actual records.',
    icon: 'chart',
    featureIds: ['analytics', 'booking-reports', 'revenue-analytics', 'staff-reports', 'stock-reports', 'insights'],
  },
  {
    id: 'presence',
    title: 'Digital salon presence',
    benefit: 'Give customers a real salon website to explore and book from.',
    icon: 'globe',
    featureIds: ['mini-website', 'business-profile', 'services', 'service-pricing', 'gallery', 'sharing'],
  },
];

/** Resolves approved catalogue entries for a landing feature group. */
export function landingFeatureItems(category: LandingFeatureCategory): FeatureItem[] {
  const catalogue = FEATURE_CATEGORIES.flatMap((entry) => entry.items);
  return category.featureIds
    .map((id) => catalogue.find((item) => item.id === id))
    .filter((item): item is FeatureItem => Boolean(item));
}

export interface LandingComparisonGroup {
  id: string;
  label: string;
  note?: string;
  featureIds: string[];
}

/**
 * Comparison groups for the pricing table. Every approved catalogue entry is
 * listed exactly once so the table is a complete, non-duplicated view of the
 * confirmed feature catalogue.
 */
export const NEXORA_LANDING_COMPARISON_GROUPS: LandingComparisonGroup[] = [
  {
    id: 'essentials',
    label: 'Essentials',
    featureIds: [
      'mini-website', 'business-profile', 'services', 'service-pricing', 'gallery',
      'location', 'social', 'sharing', 'availability', 'booking-management',
      'pos', 'service-billing', 'payments', 'invoices',
    ],
  },
  {
    id: 'acquisition',
    label: 'Customer Acquisition',
    featureIds: ['online-booking', 'customer-database', 'profiles', 'booking-history', 'segmentation', 'repeat'],
  },
  {
    id: 'retention',
    label: 'Customer Retention and Growth',
    featureIds: ['crm', 'notes', 'retention', 'loyalty', 'follow-up', 'recall'],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    featureIds: ['notifications', 'reminders', 'whatsapp', 'whatsapp-api', 'campaigns', 'marketing'],
  },
  {
    id: 'management',
    label: 'Business Management',
    featureIds: [
      'staff-profiles', 'staff-access', 'scheduling', 'staff-management', 'permissions',
      'multiple-staff', 'branches', 'advanced-permissions', 'advanced-salon-management',
      'performance-dashboard', 'expenses', 'qr', 'transactions',
    ],
  },
  {
    id: 'advanced',
    label: 'Advanced Features',
    featureIds: ['attendance', 'performance', 'catalogue', 'inventory', 'stock', 'alerts', 'product-sales'],
  },
  {
    id: 'analytics',
    label: 'Analytics and Reports',
    featureIds: [
      'analytics', 'booking-reports', 'customer-reports', 'revenue-analytics', 'staff-reports',
      'stock-reports', 'insights', 'advanced-analytics', 'daily-sales', 'revenue', 'inventory-reports',
    ],
  },
  {
    id: 'support',
    label: 'Support',
    note: 'Support channel and service-level commitments are not configured yet.',
    featureIds: ['priority-support', 'premium-support'],
  },
];

export interface LandingStep {
  id: string;
  title: string;
  description: string;
  icon: string;
}

/** The onboarding path a new salon owner actually follows. */
export const NEXORA_HOW_IT_WORKS: LandingStep[] = [
  {
    id: 'account',
    title: 'Create your salon account',
    description: 'Add your salon details and configure your business profile from the start.',
    icon: 'store',
  },
  {
    id: 'setup',
    title: 'Set up your services and team',
    description: 'Add services, staff, schedules and the business settings your salon works with.',
    icon: 'layers',
  },
  {
    id: 'manage',
    title: 'Manage and grow your business',
    description: 'Use the workspace tools for appointments, customers, operations and marketing.',
    icon: 'chart',
  },
];

export interface PromotionCreative {
  id: string;
  category: string;
  offer: string;
  headline: string;
  detail: string;
  /** Visual recipe for the original in-page creative. */
  palette: 'ink' | 'blush' | 'sun' | 'sage' | 'rose' | 'night' | 'sand' | 'neon';
  format: '1:1' | '9:16' | '16:9';
}

/**
 * Original Nexora sample creatives. These are hand-built in the page (no
 * third-party artwork, no source-brand assets) and mirror the themes the
 * in-app Marketing campaigns module can render.
 */
export const NEXORA_PROMOTION_CREATIVES: PromotionCreative[] = [
  { id: 'haircut', category: 'Hair & styling', offer: 'SPECIAL PRICE', headline: 'Signature Haircut Week', detail: 'Cut, wash & finish · Mon to Sat', palette: 'ink', format: '1:1' },
  { id: 'bridal', category: 'Bridal & occasion', offer: 'BRIDAL PACKAGE', headline: 'Bridal Glow Package', detail: 'Trial session included', palette: 'blush', format: '9:16' },
  { id: 'festival', category: 'Festival offers', offer: 'FESTIVE SPECIAL', headline: 'Festive Glow Offer', detail: 'Limited slots this week', palette: 'sun', format: '1:1' },
  { id: 'spa', category: 'Spa & wellness', offer: 'RELAX & REFRESH', headline: 'Spa Reset Session', detail: '60 min full body ritual', palette: 'sage', format: '16:9' },
  { id: 'nail', category: 'Nail studio', offer: 'NAIL ART SESSION', headline: 'Gel Nail Art Session', detail: 'Includes maintenance', palette: 'rose', format: '1:1' },
  { id: 'tattoo', category: 'Tattoo studio', offer: 'CUSTOM INK SESSION', headline: 'Custom Ink Session', detail: 'Design consultation included', palette: 'night', format: '9:16' },
  { id: 'barber', category: 'Barber shop', offer: 'BEARD & SHAVE', headline: 'Grooming Combo', detail: 'Haircut + beard trim', palette: 'sand', format: '16:9' },
  { id: 'membership', category: 'Membership & packages', offer: 'MONTHLY PACKAGE', headline: 'Salon Membership', detail: 'Priority booking slots', palette: 'neon', format: '1:1' },
];

export const NEXORA_PROMOTION_WORKFLOW: LandingStep[] = [
  { id: 'register', title: 'Register your salon', description: 'Your business details are already in the Nexora workspace.', icon: 'store' },
  { id: 'choose', title: 'Choose a creative', description: 'Pick an approved design that fits the offer you are running.', icon: 'palette' },
  { id: 'details', title: 'Add your offer details', description: 'Salon name, offer, code and booking link are added by you.', icon: 'type' },
  { id: 'generate', title: 'Generate the creative', description: 'The campaign module renders the creative in the format you need.', icon: 'wand' },
  { id: 'share', title: 'Download and share', description: 'Export the creative and publish it on the channels you use.', icon: 'share' },
];

export interface PromotionChannel {
  id: string;
  label: string;
  status: 'available' | 'planned';
  note: string;
}

/** Sharing destinations, split by what the product supports today. */
export const NEXORA_PROMOTION_CHANNELS: PromotionChannel[] = [
  { id: 'whatsapp-status', label: 'WhatsApp Status', status: 'available', note: 'Download the creative and post it to your status.' },
  { id: 'whatsapp-groups', label: 'WhatsApp groups', status: 'available', note: 'Share with customer groups you already manage.' },
  { id: 'instagram-post', label: 'Instagram posts', status: 'available', note: 'Square and portrait formats are supported.' },
  { id: 'instagram-story', label: 'Instagram stories', status: 'available', note: '9:16 and 16:9 formats are supported.' },
  { id: 'facebook-page', label: 'Facebook page', status: 'planned', note: 'Direct publishing is not connected yet.' },
  { id: 'google-business', label: 'Google Business Profile', status: 'planned', note: 'Posting integration is not connected yet.' },
  { id: 'telegram', label: 'Telegram', status: 'planned', note: 'Direct publishing is not connected yet.' },
  { id: 'qr', label: 'Printable QR poster', status: 'planned', note: 'QR creative generation is not connected yet.' },
];

export interface LandingBenefit {
  id: string;
  title: string;
  description: string;
  icon: string;
}

/** Six practical benefits of running a salon in one connected workspace. */
export const NEXORA_BUSINESS_BENEFITS: LandingBenefit[] = [
  { id: 'appointments', title: 'Manage appointments', description: 'Bookings, availability and appointment status stay in one owner-side view.', icon: 'calendar' },
  { id: 'customers', title: 'Understand your customers', description: 'Customer profiles, visit history and notes are available when you need them.', icon: 'users' },
  { id: 'team', title: 'Coordinate your team', description: 'Give staff the access they need and keep schedules and roles clear.', icon: 'staff' },
  { id: 'tracking', title: 'Track business activity', description: 'Read appointment, revenue, staff and inventory reports from real records.', icon: 'chart' },
  { id: 'products', title: 'Organise your products', description: 'Catalogue products, watch stock levels and record what was consumed.', icon: 'inventory' },
  { id: 'promote', title: 'Promote your salon', description: 'Prepare campaign creatives for the offers you want to run next.', icon: 'megaphone' },
];

export interface LandingFaq {
  question: string;
  answer: string;
}

/**
 * Landing-page FAQ. Every answer reflects the product, infrastructure and
 * commercial settings that are actually configured in this repository.
 */
export const NEXORA_LANDING_FAQS: LandingFaq[] = [
  {
    question: 'What is Nexora SalonOS?',
    answer:
      'Nexora SalonOS is a connected platform for beauty and wellness businesses. It brings a published salon website together with owner-side tools for services, staff, customers, appointments, billing, campaigns and business reporting, so a salon can run from one workspace instead of several disconnected tools.',
  },
  {
    question: 'Which types of businesses can use it?',
    answer:
      'Nexora SalonOS is designed for salons and beauty parlours, barbershops, spas and wellness centres, nail studios, tattoo studios, skin and beauty clinics, and multi-location salon businesses. Choose your business type and add your salon information in the owner workspace. Visit the dedicated Salon Website Templates page to review design options.',
  },
  {
    question: 'How can I get started?',
    answer:
      'Create a Nexora account from the Get Started button on this page, add your salon details, then configure your services, staff and business settings. Publishing your salon website and sharing its booking link is part of the same workspace.',
  },
  {
    question: 'What features are included in each plan?',
    answer:
      'The comparison table uses the approved feature-by-plan matrix. Grow adds staff-management tools and inventory; Standard adds WhatsApp Business API, attendance, advanced salon management and inventory reports; Premium includes the broader approved feature set. Check each row for the exact inclusion. Displayed monthly and yearly prices include GST.',
  },
  {
    question: 'How are NEXORA plans billed?',
    answer:
      'NEXORA offers monthly and yearly subscription billing. The plan cards above show the GST-inclusive monthly rates, one-payment yearly prices, yearly savings and monthly equivalents. The monthly-equivalent amount on a yearly plan is a comparison only, not its separate monthly billing rate. Direct bookings under paid SalonOS subscriptions have 0% Nexora booking commission. Plan selection preserves your plan and billing interval; payment continues through Razorpay Checkout after you proceed.',
  },
  {
    question: 'Can I pay monthly, cancel or request a refund?',
    answer:
      'Monthly and yearly plan choices both continue through the secure Razorpay Checkout flow, where payment availability is checked when checkout starts. Yearly subscriptions are billed in one payment. NEXORA has not published final cancellation, renewal, expiry or refund terms for a paid subscription here; obtain written terms before paying.',
  },
  {
    question: 'Can I change my subscription plan?',
    answer:
      'Subscription plan changes are not handled by a configured billing workflow at the moment. Please confirm plan-change terms with Nexora before you purchase, and choose the plan that matches how you run your salon today.',
  },
  {
    question: 'Can I manage multiple staff members?',
    answer:
      'Staff profiles, access, scheduling and staff-management tools start with Grow under the approved matrix. Total team seats include the salon owner: Free Forever ' + NEXORA_STAFF_SEAT_LIMITS.free + ', Lite ' + NEXORA_STAFF_SEAT_LIMITS.lite + ', Grow ' + NEXORA_STAFF_SEAT_LIMITS.grow + ', Standard ' + NEXORA_STAFF_SEAT_LIMITS.standard + ' and Premium ' + NEXORA_STAFF_SEAT_LIMITS.premium + '. ' + NEXORA_EXTRA_SEAT_DISCLOSURE,
  },
  {
    question: 'Does Nexora support online bookings?',
    answer:
      'Customers can choose services and an available time, provide booking details and submit an appointment through a published salon website. The owner workspace manages the booking, and the status is confirmed only after the server-side booking/payment flow returns a confirmed result. Website previews do not create real bookings or payments.',
  },
  {
    question: 'Can I manage products and billing?',
    answer:
      'POS billing, service billing, payment tracking and invoices are included in the paid plans. Expense records and revenue reporting start from Grow. Inventory tracking and stock alerts start from Grow, while inventory reports start from Standard.',
  },
  {
    question: 'Does Nexora support salon marketing?',
    answer:
      'Yes. The Marketing campaigns module prepares promotion creatives from your services, offer, promo code and booking link. Customer communication, recall and loyalty tools are plan-dependent. WhatsApp Business API is included in Standard and Premium, subject to provider configuration and any applicable message or provider charges.',
  },
  {
    question: 'Can I use Nexora on mobile and desktop?',
    answer:
      'Yes. Nexora runs in the browser and works on phones, tablets and desktops, and the salon websites you publish are responsive. For the day-to-day counter work, a larger screen is easier to use, but nothing is locked to a desktop.',
  },
  {
    question: 'Where is my business data stored?',
    answer:
      'Your workspace data is stored in the Supabase project configured for Nexora, and salon media is stored in Supabase storage. Nexora has not published a specific storage region, so please ask if a data-residency requirement applies to your business.',
  },
  {
    question: 'How is my data protected?',
    answer:
      'Workspace access is tied to your Nexora account, the application supports role-based access for staff, and database policies restrict what each signed-in user can read or change. Nexora does not publish security certifications on this page, so please request the current documentation if a formal assurance is needed.',
  },
  {
    question: 'How does WhatsApp work with Nexora?',
    answer:
      'Click-to-Chat prepares a message for the salon WhatsApp contact and opens WhatsApp so a person can review and send it. Campaign preparation includes marketing opt-in and Do Not Contact checks with opt-out instructions. Business Platform/API bulk sending depends on deployed sender infrastructure, live provider credentials, approved templates and consent; this page does not promise automatic message delivery.',
  },
  {
    question: 'Are third-party integrations included?',
    answer:
      'WhatsApp Business API is an approved entitlement in Standard and Premium, subject to provider configuration and applicable provider or message charges. Other external integrations, setup services and optional add-ons may have separate costs. No Priority or Premium Support service level is currently configured.',
  },
  {
    question: 'How can I contact support?',
    answer:
      'Use the official WhatsApp Support or Help Centre links published in the website footer. For product details or a walkthrough, use the Request a Product Walkthrough form. Never share your password, OTP or payment credentials through public chat.',
  },
];

export interface LandingTestimonial {
  id: string;
  quote: string;
  name: string;
  role: string;
  business: string;
}

/**
 * Approved customer testimonials. Nexora has not published customer quotes for
 * this page yet, so the array stays empty and the section renders an honest
 * product-positioning panel instead of invented social proof. Add approved
 * entries here and the carousel renders them automatically.
 */
export const NEXORA_LANDING_TESTIMONIALS: LandingTestimonial[] = [];

export const NEXORA_LANDING_DISCLOSURES = [
  'No independently verified customer-count, revenue-uplift, ranking or review-rating claim is made on this page.',
  'The 14-Day Standard Trial is a one-time ₹0 Standard-plan offer for eligible workspaces, with no card requirement or automatic paid charge. Standard-plan entitlements and limits apply, including up to ' + NEXORA_STAFF_SEAT_LIMITS.standard + ' active team seats with the salon owner counted. Final paid-subscription cancellation and refund terms must be confirmed in writing; no refund guarantee is stated here.',
  'Plan entitlements are shown only where they have been confirmed; everything else is marked as pending.',
  'Monthly and yearly prices include GST. Yearly plans are billed in one payment. Direct bookings under paid SalonOS subscriptions have 0% Nexora booking commission. Monthly equivalents shown for yearly plans are not standalone monthly rates.',
  'Selecting a plan opens Razorpay Checkout; no charge or subscription activation occurs until you authorize and complete payment. Cancellation, renewal, expiry and refund terms for a paid subscription are not published here; obtain written terms before paying.',
] as const;

/** Route-owned public metadata. Shared by the client renderer and the prerenderer. */
export const NEXORA_LANDING_SEO = {
  title: 'Salon Management Software & POS for Salons | NEXORA',
  description:
    'Explore SalonOS management, POS, online booking and plan-dependent features for salons and beauty businesses in India, with separate NEXORA modules.',
  canonicalPath: '/salon-os',
  ogImagePath: '/nexora-homepage-og.jpg',
  themeColor: '#FF2323',
} as const;

/**
 * Structured data for the landing page. Only verifiable facts are described:
 * the approved annual price range and the FAQ answers that are published on
 * the page itself.
 *
 * The published database rows can be passed in so the structured data matches
 * what the visitor actually sees; without them the reviewed bundled values
 * are used.
 */
export function nexoraSalonLandingSchema(
  origin: string,
  options?: {
    faqs?: LandingFaq[];
    plans?: { annualTotal: number }[];
    description?: string;
    canonicalPath?: string;
  },
) {
  const totals = (options?.plans?.length ? options.plans : PRICING_PLANS).map((plan) => plan.annualTotal);
  const faqs = options?.faqs?.length ? options.faqs : NEXORA_LANDING_FAQS;
  const canonicalPath = options?.canonicalPath ?? NEXORA_LANDING_SEO.canonicalPath;
  const description = options?.description ?? NEXORA_LANDING_SEO.description;
  const breadcrumbs = nexoraBreadcrumbsForPath(canonicalPath);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      nexoraOrganizationSchema(origin),
      nexoraSoftwareApplicationSchema(origin, {
        url: `${origin}${canonicalPath}`,
        description,
        plans: totals.map((annualTotal) => ({ annualTotal })),
      }),
      nexoraFaqPageSchema(origin, canonicalPath, faqs),
      ...(breadcrumbs ? [nexoraBreadcrumbListSchema(origin, canonicalPath, breadcrumbs)] : []),
    ],
  };
}
