import type { BillingInterval, PricingPlanId } from './nexoraPricing';

export const WHY_PATH = '/why-nexora';
export const WHY_TITLE = 'Why Nexora? Salon Software, Pricing & Growth | Nexora';
export const WHY_DESCRIPTION = 'Compare Nexora SalonOS with Fresha, Salonist and MioSalon. Estimate booking fees, subscription costs and annual savings for your salon.';
export const PAID_PLANS = ['lite', 'grow', 'standard', 'premium'] as const;
export const WHY_PLAN_NAMES = {
  free: 'Free Forever', marketplace_partner: 'Marketplace Partner', lite: 'Lite',
  grow: 'Grow', standard: 'Standard', premium: 'Premium',
} as const;
type Plan = keyof typeof WHY_PLAN_NAMES;
type Period = 'days_30' | 'annual' | 'legacy' | 'partner';
export type CommercialOption = {
  plan: Plan;
  period: Period;
  pricePaise: number;
  commissionBps: number;
  staffSeats: number | null;
  features: Record<string, string | null>;
};
export const REQUIREMENTS = [
  ['white-label-website', 'Branded salon website'],
  ['inventory', 'Inventory'],
  ['whatsapp-api', 'WhatsApp API access'],
  ['ai-business-assistant', 'AI business assistant'],
  ['branches', 'Included branch management'],
] as const;

export function isCommercialOption(value: unknown): value is CommercialOption {
  if (!value || typeof value !== 'object') return false;
  const row = value as CommercialOption;
  return Object.hasOwn(WHY_PLAN_NAMES, row.plan) &&
    ['days_30', 'annual', 'legacy', 'partner'].includes(row.period) &&
    Number.isSafeInteger(row.pricePaise) && row.pricePaise >= 0 &&
    Number.isInteger(row.commissionBps) && row.commissionBps >= 0 && row.commissionBps <= 10_000 &&
    (row.staffSeats === null || (Number.isSafeInteger(row.staffSeats) && row.staffSeats >= 1)) &&
    Boolean(row.features) && typeof row.features === 'object';
}

export function paidOptions(rows: CommercialOption[], interval: BillingInterval) {
  return PAID_PLANS.flatMap((plan) => {
    const row = rows.find((row) => row.plan === plan && row.period === (interval === 'monthly' ? 'days_30' : 'annual'));
    return row ? [{ ...row, plan: plan as PricingPlanId }] : [];
  });
}

export function calculateNexoraCosts(revenuePaise: number, planPricePaise: number, interval: BillingInterval, commissionBps: number) {
  const commission = Math.round(revenuePaise * commissionBps / 10_000);
  const subscriptionAnnual = interval === 'annual' ? planPricePaise : planPricePaise * 12;
  const annualDifference = commission * 12 - subscriptionAnnual;
  return {
    commission,
    subscriptionMonthly: Math.round(subscriptionAnnual / 12),
    subscriptionAnnual,
    monthlyDifference: Math.round(annualDifference / 12),
    annualDifference,
    breakEven: Math.round(subscriptionAnnual * 10_000 / (12 * commissionBps)),
  };
}

export function whySchema(url: string) {
  return { '@context': 'https://schema.org', '@type': 'WebPage', url, name: WHY_TITLE, description: WHY_DESCRIPTION };
}
