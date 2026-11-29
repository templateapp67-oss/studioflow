# NEXORA Phase 03 decision register

**Status** · Register ready for sign-off · 29 November 2026  
**Release** · StudioFlow PR #208  
**Repository baseline** · `7989cca`  
**Scope** · The repository and available approved roadmap excerpts. The full 105-section PRD V1.6 was not located. This register records the evidence available for each decision.

## Product baseline

| Rule | Implementation contract |
| --- | --- |
| New paid offers | Starter ₹799, Professional ₹1,499 and Business AI ₹2,499 per 30 days. Annual prices ₹7,990, ₹14,990 and ₹24,990. Seven-day trial, Growth Partner ₹0 plus 10% commission, Enterprise custom. Prices are roadmap amounts pending confirmation of tax presentation. |
| Existing contracts | Preserve each customer's accepted price, entitlement version, renewal terms and invoices. Current source still uses `lite`, `grow`, `standard`, and `premium`. Those IDs must stay readable for historical records. New offers require separately versioned plan and entitlement records. |
| Access and expiry | Preserve the published website, saved data and existing booking obligations. Expired accounts retain a read-only dashboard. Block new booking creation and AI usage server-side. Renew only after verified payment. Schedule the reminder three days before expiry. |
| Booking and receipts | Price from the server-side booking snapshot in INR paise. Persist the price, deposit, payment method and policy version when creating an order. Fix the staging acceptance case that still expects `paid_full` for a 25% online capture when validating the advance flow. The existing payment ledger is the financial proof. |
| Partner allocation | Preserve the roadmap's 25% advance, 75% direct balance, and 15% owner plus 10% platform split before statutory adjustments. Apply tax and fees only from the approved policy and once per ledger event. Marketplace settlement, withdrawal and QR switching depend on verified merchant, consent, provider capability and settlement eligibility. |
| Rewards and rankings | Partner milestone candidates are 50, 100, 250 and 500 qualifying transactions. Count distinct verified completed bookings and reverse fraud, cancellation and refunded transactions according to the approved policy. Jaipur verified-booking ranks coexist with the current approved review rankings. Customer loyalty balances and vouchers follow the existing salon-specific rules. |

## Decisions to sign

| ID | Decision to record | Proposed operating rule | Approval evidence |
| --- | --- | --- | --- |
| D01 | Prices and tax basis | Use the roadmap amounts as intended customer-facing totals, subject to CA review. Specify inclusive/exclusive treatment and invoicing per subscription, salon service and platform commission. Define the commission base after discounts, including treatment of tax, refunds, gateway fees and statutory deductions. Keep separate money fields for each. | Owner + CA · pending |
| D02 | Billing clock and renewal | Propose exactly 30 × 24 hours from the effective UTC instant for 30-day offers, with IST display. Keep early renewals additive to the current expiry and late renewals effective at verified activation. Define annual anniversary and leap-day handling explicitly. Razorpay documents a daily period plus interval. Test `daily / 30` for supported mandate/payment methods. Use an on-demand renewal flow wherever that cadence remains unsupported or unverified. | Owner + Razorpay test evidence · pending |
| D03 | Upgrade credit | Propose prorating the unused value of the current paid term by remaining time, capped at the new term's price, with a fresh destination term after verified payment. Exclude trials and refunded or previously credited amounts. Record integer-paise rounding, invoice adjustment, annual-to-30-day behavior and when any downgrade takes effect. | Owner + CA · pending |
| D04 | Same-day cancellation and future credit | Record the owner's requested 15% hold for the next eligible booking and 10% next-booking credit, without an immediate refund in that proposed scenario. Specify whose funds back each component, the original and destination salon, IST cutoff, validity, re-cancellation, partial use, unused balance and refund treatment. Continue the existing refund handling until written approval and implementation. | Owner + legal/CA + written Razorpay confirmation · pending |
| D05 | AI, WhatsApp and workspace allowances | Approve explicit per-plan credits, cycle resets, limits by feature, messaging sender costs, staff/branch counts and cap behavior. Reserve quota atomically and reconcile provider results. Confirm the new tier matrix before changing the old one. | Owner · pending |
| D06 | Retention and restore | Approve separate schedules for expired drafts, published assets, customer data, backups, audit records and invoice/payment records. Include deletion requests, disputes and legal holds. Record whether and how an archived workspace may be restored. The security-case retention migration applies to security records only. | Owner + legal/CA as applicable · pending |
| D07 | Partner rewards cost and eligibility | Approve cost caps, ownership and fulfillment for each milestone. Specify attribution and eligibility for disputed and partially refunded bookings, eligibility windows, milestone duplication and post-fulfillment reversals. Keep reward payouts uncommitted until unit economics are approved. | Owner · pending |
| D08 | Route, settlement and withdrawal | Confirm provider-supported 22:00 IST release and retry behavior, amount thresholds, eligible statuses, provider fees, partial withdrawals and bank reconciliation. Maintain separate records for queued, provider-accepted and credited amounts. | Owner + written Razorpay confirmation + CA/legal as applicable · pending |

### Acceptance examples

- **30-day renewal** · An activation at 10:00 UTC on 31 January 2027 expires at 10:00 UTC on 2 March. A renewal confirmed before expiry starts at the current expiry. An expired account resumes on verified activation.
- **₹1,000 booking** · Before adjustments, the roadmap split is ₹250 advance, ₹750 direct due, ₹100 platform allocation and ₹150 owner allocation from the advance. A repeated capture event leaves one booking payment and one allocation. The same-day cancellation proposal is a separate ledger decision under D04.
- **Upgrade retry** · A verified upgrade applies the approved credit once. A failed, duplicate or stale callback leaves the current entitlement and invoice consistent.
- **Expiry and restoration** · An expired workspace can still serve its website and fulfill existing bookings. An unapproved data purge cannot be inferred from subscription expiry. A successful renewal restores the paid entitlements.
- **Reward reversals** · A booking that later becomes ineligible cannot inflate the verified transaction counter or issue the same milestone award twice.

## Work Phase 04 can prepare

Reuse the existing owner/workspace and booking/payment tables where their keys match the actual tenant boundary. Design versioned plan and policy references, immutable booking snapshots, separate ledger entries, uniqueness/idempotency keys, consent references and deny-by-default cross-tenant access. Validate against synthetic data. Keep unapproved fiscal rules, quotas, deletion intervals, settlement schedules and benefits configurable. Production application remains a separate release decision.

## Sign-off

Record the approver, date, approved wording and the evidence link against each decision ID. Provider or legal review does not substitute for an owner decision. The Phase 03 gate passes when approval evidence for the applicable rows is recorded. This commit introduces documentation only and can be reverted independently.

## Sources

- [Master roadmap](NEXORA-MASTER-ROADMAP.md)
- [Current pricing code](../src/lib/nexoraPricing.ts) and [approved legacy entitlements](nexora-plan-entitlements.md)
- [Booking checkout contract](booking-web-checkout.md), [payment integration](platform-payment-setup.md) and [refund ledger](../supabase/migrations/20261128195000_studioflow_payment_attempts_refund_ledger.sql)
- [Customer rewards](CUSTOMER-REWARDS.md) and [security retention migration](../supabase/migrations/20261127130400_studioflow_platform_retention.sql)
- [Razorpay Create a Plan API](https://razorpay.com/docs/api/payments/subscriptions/create-plan/?preferred-country=IN) and [Razorpay Route overview](https://razorpay.com/route/)
