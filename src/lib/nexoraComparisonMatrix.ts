import { paidOptions, type CommercialOption } from './nexoraWhy';
import type { BillingInterval } from './nexoraPricing';

type Access = 'Included' | 'Basic' | 'Limited' | 'Advanced' | 'Add-on' | 'Unlimited' | number | null;
type ComparisonRow = readonly [feature: string, free: Access, lite: Access, grow: Access, standard: Access, premium: Access];

const included = 'Included';
const basic = 'Basic';
const limited = 'Limited';
const advanced = 'Advanced';

const FEATURE_ROWS: readonly [key: string, ...row: ComparisonRow][] = [
  ['marketplace-listing', 'Marketplace Listing', included, included, included, included, included],
  ['business-profile', 'Business Profile', included, included, included, included, included],
  ['white-label-website', 'White-Label Website', null, included, included, included, included],
  ['template-choices', '16 Template Choices', null, included, included, included, included],
  ['appointment-booking', 'Appointment Booking', limited, included, included, included, included],
  ['staff', 'Staff Limit', 1, 4, 8, 15, 'Unlimited'],
  ['crm', 'Customer CRM', basic, basic, included, advanced, advanced],
  ['customer-reviews', 'Customer Reviews', included, included, included, included, included],
  ['pos', 'POS & GST Billing', null, basic, included, included, included],
  ['inventory', 'Inventory', null, null, included, included, included],
  ['attendance', 'Staff Attendance', null, null, included, included, included],
  ['payroll', 'Payroll & Commission', null, null, basic, included, included],
  ['memberships', 'Memberships & Packages', null, null, included, included, included],
  ['coupons', 'Coupons & Offers', null, basic, included, included, included],
  ['whatsapp-reminders', 'WhatsApp Reminders', null, null, basic, included, included],
  ['whatsapp-api', 'WhatsApp API', null, null, null, included, included],
  ['ai-offer', 'AI Offer Creator', null, null, limited, included, included],
  ['ai-poster', 'AI Poster Creator', null, null, limited, included, included],
  ['ai-business-assistant', 'AI Business Assistant', null, null, null, included, advanced],
  ['retention', 'Customer Retention', null, null, basic, included, advanced],
  ['analytics', 'Business Analytics', null, basic, included, advanced, advanced],
  ['custom-domain', 'Custom Domain Connection', null, null, included, included, included],
  ['multi-staff-services', 'Multi-Staff Services', null, null, null, included, included],
  ['branches', 'Multi-Branch Management', null, null, null, 'Add-on', included],
  ['security', 'Security & Data Protection', included, included, included, included, included],
  ['advanced-security-reports', 'Advanced Security Reports', null, null, null, included, included],
  ['priority-support', 'Priority Support', null, null, null, included, included],
];

export const PRICING_COMPARISON_ROWS: readonly ComparisonRow[] = FEATURE_ROWS.map(([, ...row]) => row);

const ACCESS_LABELS = {
  included,
  basic,
  limited,
  advanced,
  'add-on': 'Add-on',
} as const;

export function commercialComparisonRows(catalog: CommercialOption[], interval: BillingInterval): readonly (readonly [string, ...Access[]])[] {
  const free = catalog.find((row) => row.plan === 'free' && row.period === 'legacy');
  const paid = paidOptions(catalog, interval);
  const partner = catalog.find((row) => row.plan === 'marketplace_partner' && row.period === 'partner');
  const options = [free, partner, ...(paid.length === 4 ? paid : [null, null, null, null])];

  return FEATURE_ROWS.map(([key, label, ...fallback]) => [
    label,
    ...options.map((option, index) => {
      // The versioned Partner entry uses the Free Forever access matrix.
      const published = fallback[Math.max(0, index - 1)];
      if (!option) return published;
      if (key === 'staff') return option.staffSeats ?? 'Unlimited';
      if (!Object.hasOwn(option.features, key)) return published;
      const value = option.features[key];
      return value && Object.hasOwn(ACCESS_LABELS, value)
        ? ACCESS_LABELS[value as keyof typeof ACCESS_LABELS]
        : null;
    }),
  ] as const);
}
