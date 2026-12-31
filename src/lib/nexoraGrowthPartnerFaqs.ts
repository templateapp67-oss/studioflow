export const GROWTH_PARTNER_EARNINGS_PATH = '/growth-partner-rewards#partner-earnings';

export const GROWTH_PARTNER_SHARE_RATES = [
  ['Months 1–6', '10%'],
  ['Months 7–12', '5%'],
  ['After month 12', '2%'],
] as const;

/**
 * Published Growth Partner programme figures used by the public explainer.
 * They are not a payout guarantee; the partner's current written offer and
 * approved programme terms control eligibility, adjustments and fulfilment.
 */
export const GROWTH_PARTNER_QUALIFICATION_RULES = {
  minDailySettledQrRupees: 1000,
  minDailyClearedNexoraCommissionRupees: 100,
  consecutiveQualifyingDays: 15,
  activationBonusPercent: 10,
  illustrativeExampleNexoraCommissionBps: 1000,
  claimReviewWindowStartDay: 16,
  claimReviewWindowEndDay: 30,
  describedPayoutCycleDays: 7,
  cashGrowthShareEnabledOnWebsite: false,
} as const;

const growthShareSchedule = GROWTH_PARTNER_SHARE_RATES
  .map(([period, rate]) => `${period}: ${rate}`)
  .join(', ');
const illustrativeCommissionPercent = GROWTH_PARTNER_QUALIFICATION_RULES.illustrativeExampleNexoraCommissionBps / 100;
const illustrativeNexoraCommission = 15000 * illustrativeCommissionPercent / 100;
const illustrativeActivationBonus = illustrativeNexoraCommission * GROWTH_PARTNER_QUALIFICATION_RULES.activationBonusPercent / 100;

export const GROWTH_PARTNER_FAQS = [
  {
    question: 'Does a Nexora Growth Partner earn commission for registering a salon or for completed bookings?',
    answer: 'Registering a salon earns no commission. A completed booking by itself earns no commission if payment is unpaid or unsettled. Under the Growth Partner model, any eligible share is based on the Nexora commission actually earned from genuine, verified and settled collections attributed to the referred salon, after refunds and reversals.',
  },
  {
    question: 'How does the 15-day activation bonus work?',
    answer: `The advertised one-time activation bonus is ${GROWTH_PARTNER_QUALIFICATION_RULES.activationBonusPercent}% of eligible Nexora commission during the salon's qualifying period. The salon must be verified, KYC-approved and QR-active. It must reach at least ₹${GROWTH_PARTNER_QUALIFICATION_RULES.minDailySettledQrRupees} in genuine settled QR collections after refunds and at least ₹${GROWTH_PARTNER_QUALIFICATION_RULES.minDailyClearedNexoraCommissionRupees} in cleared Nexora commission on each of ${GROWTH_PARTNER_QUALIFICATION_RULES.consecutiveQualifyingDays} consecutive qualifying days. Programme material describes claim review on days ${GROWTH_PARTNER_QUALIFICATION_RULES.claimReviewWindowStartDay}–${GROWTH_PARTNER_QUALIFICATION_RULES.claimReviewWindowEndDay}; review, eligibility and fulfilment remain subject to the current written offer.`,
  },
  {
    question: 'What are the recurring Growth Share rates and the payout cycle?',
    answer: `The advertised Growth Share is calculated on eligible Nexora commission (${growthShareSchedule}), not on the salon's total sales. Programme material describes a ${GROWTH_PARTNER_QUALIFICATION_RULES.describedPayoutCycleDays}-day payout cycle. ${GROWTH_PARTNER_QUALIFICATION_RULES.cashGrowthShareEnabledOnWebsite ? 'Cash Growth Share is available only under the current written offer and eligibility rules.' : 'Cash Growth Share is not enabled through this website.'} Tax/TDS handling, rates, start date, eligibility and payout terms must be confirmed in the current written offer before joining.`,
  },
  {
    question: 'Is the Growth Partner share 10% of the salon’s total sales?',
    answer: `No. The advertised Growth Partner percentage applies to eligible commission Nexora receives, not the salon's gross sales. For example, ₹15,000 of qualifying settled QR collections at a ${illustrativeCommissionPercent}% Nexora rate yields ₹${illustrativeNexoraCommission.toLocaleString('en-IN')} Nexora commission. A ${GROWTH_PARTNER_QUALIFICATION_RULES.activationBonusPercent}% activation bonus on that amount is ₹${illustrativeActivationBonus.toLocaleString('en-IN')} under the advertised model, before applicable adjustments and subject to approval.`,
  },
  {
    question: 'How do milestone rewards differ from commission?',
    answer: 'Milestone rewards are separate non-cash benefits based on verified qualifying salons, the published reward levels and claim approval. Check the reward journey on this page for the current levels. Distributor offers, district exclusivity and dashboard earnings previews do not establish payout terms for Growth Partners.',
  },
] as const;
