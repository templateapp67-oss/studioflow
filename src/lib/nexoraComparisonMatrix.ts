import { paidOptions, type CommercialOption } from './nexoraWhy';
import type { BillingInterval } from './nexoraPricing';

type Access = 'Included' | 'Basic' | 'Limited' | 'Advanced' | 'Add-on' | 'Unlimited' | 'Not confirmed' | number | null;
type ComparisonRow = readonly [feature: string, free: Access, lite: Access, grow: Access, standard: Access, premium: Access];

const included = 'Included';
const basic = 'Basic';
const limited = 'Limited';
const advanced = 'Advanced';

/**
 * Approved total active team seats, including the salon owner.
 * Mirrors the public commercial catalogue's active_staff.maximum + 1 rule
 * (migration 20261204121000_nexora_plan_access.sql); Premium is unlimited.
 */
export const NEXORA_STAFF_SEAT_LIMITS = { free: 1, lite: 4, grow: 8, standard: 15, premium: 'Unlimited' } as const;
// Owner confirmed 2027-01-02: no extra-seat or Standard branch offer today.
export const NEXORA_EXTRA_SEAT_DISCLOSURE = 'Additional-seat add-ons are not currently available.';
export const NEXORA_BRANCH_DISCLOSURE = 'Premium includes multi-branch management. A Standard branch add-on is not currently available. Exact Premium branch limits are not published.';

const FEATURE_ROWS: readonly [key: string, ...row: ComparisonRow][] = [
  ['marketplace-listing', 'Marketplace Listing', included, included, included, included, included],
  ['business-profile', 'Business Profile', included, included, included, included, included],
  ['white-label-website', 'White-Label Website', null, included, included, included, included],
  ['template-choices', '16 Template Choices', null, included, included, included, included],
  ['appointment-booking', 'Appointment Booking', limited, included, included, included, included],
  ['staff', 'Staff Limit', NEXORA_STAFF_SEAT_LIMITS.free, NEXORA_STAFF_SEAT_LIMITS.lite, NEXORA_STAFF_SEAT_LIMITS.grow, NEXORA_STAFF_SEAT_LIMITS.standard, NEXORA_STAFF_SEAT_LIMITS.premium],
  ['crm', 'Customer CRM', 'Not confirmed', 'Not confirmed', included, advanced, advanced],
  ['customer-reviews', 'Customer Reviews', included, included, included, included, included],
  ['pos', 'POS & GST Billing', null, basic, included, included, included],
  ['inventory', 'Inventory', null, null, included, included, included],
  ['attendance', 'Staff Attendance', null, null, 'Not confirmed', included, included],
  ['payroll', 'Payroll & Commission', null, null, basic, included, included],
  ['memberships', 'Memberships & Packages', null, null, included, included, included],
  ['coupons', 'Coupons & Offers', null, basic, included, included, included],
  ['whatsapp-reminders', 'WhatsApp Reminders', null, null, basic, included, included],
  ['whatsapp-api', 'WhatsApp API', null, null, null, included, included],
  ['ai-offer', 'AI Offer Creator', null, null, limited, included, included],
  ['ai-poster', 'AI Poster Creator', null, null, limited, included, included],
  ['ai-business-assistant', 'AI Business Assistant', null, null, null, included, advanced],
  ['retention', 'Customer Retention', null, null, 'Not confirmed', included, advanced],
  ['analytics', 'Business Analytics', null, basic, included, advanced, advanced],
  ['custom-domain', 'Custom Domain Connection', null, null, included, included, included],
  ['multi-staff-services', 'Multi-Staff Services', null, null, null, included, included],
  ['branches', 'Multi-Branch Management', null, null, null, null, included],
  ['security', 'Security & Data Protection', included, included, included, included, included],
  ['advanced-security-reports', 'Advanced Security Reports', null, null, null, included, included],
  ['priority-support', 'Priority Support', null, null, null, null, null],
  ['premium-support', 'Premium Support', null, null, null, null, null],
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
      // The approved offer/matrix and plan_access disagree on the named
      // CRM (Free/Partner/Lite), attendance (Grow) and retention (Grow)
      // levels. Preserve the unresolved public status even with a live
      // catalogue response; no backend entitlement is changed here.
      if ((key === 'crm' && index <= 2) ||
          ((key === 'attendance' || key === 'retention') && index === 3)) return 'Not confirmed';
      if (!option) return published;
      // Prefer a live seat count when present; otherwise retain the approved
      // published matrix value. A null seat count must not silently mean Unlimited.
      if (key === 'staff') return option.staffSeats ?? published;
      // Owner-approved public offer: Premium only. The legacy catalogue may
      // list a Standard add-on, but no purchasable offer is available.
      if (key === 'branches') {
        if (option.plan === 'premium') return included;
        return null;
      }
      // Support response-time/service levels are not configured for any plan.
      if (key === 'priority-support' || key === 'premium-support') return null;
      if (!Object.hasOwn(option.features, key)) return published;
      const value = option.features[key];
      return value && Object.hasOwn(ACCESS_LABELS, value)
        ? ACCESS_LABELS[value as keyof typeof ACCESS_LABELS]
        : null;
    }),
  ] as const);
}
