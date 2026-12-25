export const GROWTH_PARTNER_EARNINGS_PATH = '/growth-partner-rewards#partner-earnings';

export const GROWTH_PARTNER_SHARE_RATES = [
  ['Months 1–6', '10%'],
  ['Months 7–12', '5%'],
  ['After month 12', '2%'],
] as const;

const growthShareSchedule = GROWTH_PARTNER_SHARE_RATES
  .map(([period, rate]) => `${period}: ${rate}`)
  .join(', ');

export const GROWTH_PARTNER_FAQS = [
  {
    question: 'Does a Nexora Growth Partner earn commission for registering a salon or for completed bookings?',
    answer: 'Registering a salon earns no commission. A completed booking by itself earns no commission if payment is unpaid or unsettled. Under the Growth Partner model, any eligible share is based on the Nexora commission actually earned from genuine, verified and settled collections attributed to the referred salon, after refunds and reversals.',
  },
  {
    question: 'How does the 15-day activation bonus work?',
    answer: 'The advertised one-time bonus is 10% of Nexora’s eligible commission during the salon’s qualifying 15-day period. A Growth Partner milestone requires 15 consecutive qualifying days, with at least ₹1,000 in genuine settled QR collections after refunds and at least ₹100 cleared Nexora commission per day. The salon must be verified, KYC-approved and QR-active. Bonus eligibility and payment depend on the approved written offer.',
  },
  {
    question: 'What are the recurring Growth Share rates and the payout cycle?',
    answer: `The advertised Growth Share is calculated on eligible Nexora commission (${growthShareSchedule}). The material describes a 7-day payout cycle. Cash Growth Share is not enabled through this website. Confirm your rates, start date, eligibility and payout terms in writing before joining.`,
  },
  {
    question: 'Is the Growth Partner share 10% of the salon’s total sales?',
    answer: 'No. The advertised Growth Partner percentage applies to the eligible commission Nexora receives. For example, ₹15,000 of qualifying settled QR collections at a 10% Nexora rate yields ₹1,500 Nexora commission. A 10% activation bonus on that amount is ₹150 under the advertised model.',
  },
  {
    question: 'How do milestone rewards differ from commission?',
    answer: 'Milestone rewards are separate non-cash benefits based on verified qualifying salons, the published reward levels and claim approval. Check the reward journey on this page for the current levels. Distributor offers, district exclusivity and dashboard earnings previews do not establish payout terms for Growth Partners.',
  },
] as const;
