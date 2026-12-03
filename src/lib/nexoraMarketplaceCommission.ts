import { MARKETPLACE_COMMISSION_MODEL } from './nexoraPricing';

export const MARKETPLACE_PARTNER_COMMISSION_BPS = MARKETPLACE_COMMISSION_MODEL.commissionBps;

const BASIS_POINTS = 10000n;

/**
 * Calculate the total Marketplace Partner fee in integer INR paise.
 *
 * The caller must pass the eligible completed salon service base after
 * applicable discounts and eligible service refunds, before salon GST.
 * Reimbursed platform promotions are included only to the reimbursed extent.
 * Tips, separately billed fees/products and non-service value are excluded.
 */
export function calculateMarketplacePartnerFeePaise(
  eligibleServiceValuePaise: number,
): number {
  if (!Number.isSafeInteger(eligibleServiceValuePaise) || eligibleServiceValuePaise < 0) {
    throw new RangeError('eligibleServiceValuePaise must be a non-negative safe integer');
  }

  const numerator = BigInt(eligibleServiceValuePaise) *
    BigInt(MARKETPLACE_PARTNER_COMMISSION_BPS);

  // Nearest paise, half up. No floating-point currency arithmetic.
  return Number((numerator + BASIS_POINTS / 2n) / BASIS_POINTS);
}

/**
 * Recompute the fee after an eligible service refund and return the fee delta
 * that must be reversed. The caller remains responsible for provider-event
 * idempotency and writing immutable commission/invoice/credit ledger entries.
 */
export function calculateMarketplacePartnerRefundAdjustmentPaise(
  originalEligibleServiceValuePaise: number,
  eligibleRefundPaise: number,
) {
  if (!Number.isSafeInteger(originalEligibleServiceValuePaise) ||
      originalEligibleServiceValuePaise < 0) {
    throw new RangeError('originalEligibleServiceValuePaise must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(eligibleRefundPaise) ||
      eligibleRefundPaise < 0 ||
      eligibleRefundPaise > originalEligibleServiceValuePaise) {
    throw new RangeError('eligibleRefundPaise must be within the original eligible service value');
  }

  const originalFeePaise =
    calculateMarketplacePartnerFeePaise(originalEligibleServiceValuePaise);
  const remainingEligibleServiceValuePaise =
    originalEligibleServiceValuePaise - eligibleRefundPaise;
  const revisedFeePaise =
    calculateMarketplacePartnerFeePaise(remainingEligibleServiceValuePaise);

  return {
    originalFeePaise,
    remainingEligibleServiceValuePaise,
    revisedFeePaise,
    reversalPaise: originalFeePaise - revisedFeePaise,
  };
}
