# NEXORA Phase 03 decision register

**Status** · PRD freeze started · 3 December 2026 · sign-off pending<br>
**Release** · StudioFlow PR #208 (initial register)<br>
**Repository baseline** · `451a61b`<br>
**Scope** · The repository and available approved roadmap excerpts. The full 105-section PRD V1.6 was not located. This register records the evidence available for each decision.

## Product baseline

| Rule | Implementation contract |
| --- | --- |
| Current subscriptions | Lite ₹832.29 monthly / ₹7,990 annually, Grow ₹1,665.56 / ₹14,990, Standard ₹2,975.00 / ₹24,990, and Premium ₹6,943.06 / ₹49,990. Display prices include GST. Standard is recommended. All four plans carry 0% Nexora booking commission. |
| Trial and fallback | The current Phase 02 subscription baseline includes a one-time 14-day Standard trial and the Nexora Free fallback. Confirm live activation and expiry in the release acceptance evidence. |
| Marketplace Partner | The 10% commission model is a separate offer. The commission base, cancellations, tax and settlement rules require the applicable approvals below. |
| Existing contracts | Preserve accepted prices, entitlements, renewal terms and invoices. Starter, Professional and Business AI prices and the seven-day trial from the earlier roadmap remain proposals requiring explicit approval before replacing the current subscription baseline. |
| Access and expiry | Preserve the published website, saved data and existing booking obligations. Expired accounts retain a read-only dashboard. Block new booking creation and AI usage server-side. Renew only after verified payment. Schedule the reminder three days before expiry. |
| Booking and receipts | Price from the server-side booking snapshot in INR paise. Persist the price, deposit, payment method and policy version when creating an order. Fix the staging acceptance case that still expects `paid_full` for a 25% online capture when validating the advance flow. The existing payment ledger is the financial proof. |
| Partner allocation | Preserve the roadmap's 25% advance, 75% direct balance, and 15% owner plus 10% platform split before statutory adjustments. Apply tax and fees only from the approved policy and once per ledger event. Marketplace settlement, withdrawal and QR switching depend on verified merchant, consent, provider capability and settlement eligibility. |
| Rewards and rankings | Partner milestone candidates are 50, 100, 250 and 500 qualifying transactions. Count distinct verified completed bookings and reverse fraud, cancellation and refunded transactions according to the approved policy. Jaipur verified-booking ranks coexist with the current approved review rankings. Customer loyalty balances and vouchers follow the existing salon-specific rules. |

## Release evidence

[Production #192](https://github.com/templateapp67-oss/studioflow/actions/runs/47147546771) verified the migration history (245 local and remote versions, zero pending) and the Vercel production deploy. Authenticated Razorpay checkout, webhook-driven entitlement activation and GST invoice acceptance still require their own evidence.

## D01 — Commercial proposal and acceptance evidence

- **Commission base.** For the separate Marketplace Partner offer, calculate 10% on the completed booking's salon service value after salon-funded discounts and eligible service refunds, before salon GST. Include Nexora-funded promotions in the base only to the extent the salon is reimbursed for that service value. Exclude tips and separately billed non-service amounts. Gateway fees and statutory withholding are separate ledger entries. Calculate once per booking from the immutable INR-paise snapshot, irrespective of how the customer splits deposit and balance.
- **Rounding and refunds.** Round commission to the nearest paise, half up. On a qualifying refund, recompute commission on the remaining eligible service value and reverse the difference. Use distinct payment and refund event IDs to prevent duplicate adjustments. A full eligible refund reverses the full commission. D04 governs cancellation credits.
- **Invoice responsibilities.** The salon's customer-facing service document and Nexora's commission invoice to the salon represent distinct supplies, subject to CA confirmation of supplier-of-record treatment. Apply verified supplier and recipient registration details, place of supply and approved classification to each. Subscription invoices retain the approved GST-inclusive price and zero booking commission. The 10% Marketplace Partner commission is the total fee, inclusive of any applicable GST. Derive the tax component from the fee total for the invoice. Marketplace commission SAC and the applicable rate require CA confirmation before activation.
- **Acceptance example.** For ₹1,000 eligible service value after discounts, the commission is ₹100. A ₹200 eligible refund brings commission to ₹80 and reverses ₹20. The total fee is ₹100. If 18% applies, the invoice shows ₹84.75 taxable value and ₹15.25 GST within that ₹100, before any later credit note.
- **Invoice evidence.** Match supplier legal name, GSTIN and address, B2B recipient details or B2C state, invoice number and issue date, SAC, taxable value, tax rate and split, total and PDF to the same verified payment. Test both same-state and interstate cases. Use the approved credit-note flow for adjustments where applicable.
- **Live acceptance.** Match one Razorpay Live Mode captured payment to its signed webhook event, a single activated workspace term and one issued invoice. Confirm duplicate delivery leaves entitlement and invoice counts unchanged. Local GST calculation and invoice PDF checks passed on 3 December 2026. Production Supabase project access and live Razorpay transaction evidence were unavailable during verification.
- **Approval status.** The owner confirmed in the release conversation on 3 December 2026 that GST is included in the quoted plan price. Apply the inclusive pricing rule to subscriptions and the separate Marketplace Partner fee. The salon service value used to calculate commission remains a separate calculation. CA confirmation and live transaction acceptance remain pending. Record the approved supplier identity, classification, tax rate, place-of-supply treatment and approval reference before issuing production invoices or applying the commission policy.

References: [CGST Act section 15](https://taxinformation.cbic.gov.in/content-page/explore-act/1000284/1000001), [CGST Act section 31](https://taxinformation.cbic.gov.in/content-page/explore-act/1000300/1000001/invoice/ACTS) and [CBIC place-of-supply circular](https://taxinformation.cbic.gov.in/view-pdf/1003256/ENG/Circulars).

## Decisions to sign

| ID | Decision to record | Proposed operating rule | Approval evidence |
| --- | --- | --- | --- |
| D01 | Prices and tax basis | Record the current subscription prices as GST-inclusive with 0% booking commission. Obtain CA evidence for invoicing and the tax basis of the separate Marketplace Partner offer. Specify inclusive/exclusive treatment and invoicing per subscription, salon service and platform commission. Define the commission base after discounts, including treatment of tax, refunds, gateway fees and statutory deductions. Keep separate money fields for each. | Owner + CA · pending |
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
