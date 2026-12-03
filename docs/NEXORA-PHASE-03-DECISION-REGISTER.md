# NEXORA Phase 03 decision register

**Status** · PRD freeze in progress · 3 December 2026 · BLOCKED pending external approvals and live acceptance<br>
**Release** · StudioFlow PR #208 (initial register)<br>
**Repository baseline** · `451a61b`<br>
**Scope** · The repository and available approved roadmap excerpts. The full 105-section PRD V1.6 was not located. This register records the evidence available for each decision.

## Product baseline

| Rule | Implementation contract |
| --- | --- |
| Current subscriptions | GST-inclusive total prices: Lite ₹832.29/month or ₹7,990/year; Grow ₹1,665.56/month or ₹14,990/year; Standard ₹2,975/month or ₹24,990/year (recommended); Premium ₹6,943.06/month or ₹49,990/year. Checkout must charge exactly the selected displayed total in INR paise; invoice tax breakup is included within that same total. All four subscription plans carry 0% Nexora booking commission. |
| Trial and fallback | One-time 14-day Standard trial only; Nexora Free is the fallback. Grow is not an eligible trial plan. Live activation/expiry and the stray production Grow trial catalogue row require reconciliation before sign-off. |
| Marketplace Partner | A separate 10% fee on eligible completed salon service value after applicable discounts and eligible refunds, before salon GST. Include Nexora-funded promotions only to the extent reimbursed to the salon; exclude tips and separately billed fees/non-service amounts. Gateway fees and statutory withholding are separate ledger entries. The 10% is the total Marketplace Partner fee inclusive of applicable GST, not 10% plus GST. |
| Existing contracts | Preserve accepted prices, entitlements, renewal terms and invoices. Starter, Professional and Business AI prices and the seven-day trial from the earlier roadmap remain proposals requiring explicit approval before replacing the current subscription baseline. |
| Access and expiry | Preserve the published website, saved data and existing booking obligations. Expired accounts retain a read-only dashboard. Block new booking creation and AI usage server-side. Renew only after verified payment. Schedule the reminder three days before expiry. |
| Booking and receipts | Price from the server-side booking snapshot in INR paise. Persist the price, deposit, payment method and policy version when creating an order. Fix the staging acceptance case that still expects `paid_full` for a 25% online capture when validating the advance flow. The existing payment ledger is the financial proof. |
| Partner allocation | Preserve the roadmap's 25% advance, 75% direct balance, and 15% owner plus 10% platform split before statutory adjustments. Apply tax and fees only from the approved policy and once per ledger event. Marketplace settlement, withdrawal and QR switching depend on verified merchant, consent, provider capability and settlement eligibility. |
| Rewards and rankings | Partner milestone candidates are 50, 100, 250 and 500 qualifying transactions. Count distinct verified completed bookings and reverse fraud, cancellation and refunded transactions according to the approved policy. Jaipur verified-booking ranks coexist with the current approved review rankings. Customer loyalty balances and vouchers follow the existing salon-specific rules. |

## Release evidence

[Production #192](https://github.com/templateapp67-oss/studioflow/actions/runs/47147546771) verified the migration history (245 local and remote versions, zero pending) and the Vercel production deploy. Authenticated Razorpay checkout, webhook-driven entitlement activation and GST invoice acceptance still require their own evidence.

## D01 — Commercial proposal and acceptance evidence

- **Commission base.** For the separate Marketplace Partner offer, calculate 10% on eligible completed salon service value after all applicable discounts and eligible service refunds, before salon GST. Include a Nexora-funded promotion only to the extent that the salon is reimbursed for the related service value; an unreimbursed platform-funded subsidy is excluded. Exclude tips and separately billed fees, products or other non-service amounts. Gateway processing fees and statutory withholding remain separate ledger entries and do not reduce the eligible service base. Calculate once per booking from the immutable integer-INR-paise snapshot, irrespective of deposit/balance split.
- **Rounding and refunds.** Compute 10% using integer paise and nearest-paise, half-up rounding. For each eligible service refund, recompute the fee on the remaining eligible service value and reverse the difference. A partial refund reduces the fee by the corresponding recomputed delta; a full eligible refund reverses the full fee. Capture/refund provider event IDs are idempotency keys: a repeated event must not create another commission, invoice or credit entry. D04's cancellation/credit proposal remains separate and unapproved.
- **Invoice responsibilities.** The salon's customer-facing service document and Nexora's Marketplace Partner fee invoice to the salon are distinct supplies; supplier-of-record treatment and invoice responsibility require written CA confirmation. Use verified supplier/recipient legal and registration details, place of supply, SAC/classification and rate. Subscription invoice gross equals the selected displayed GST-inclusive total, with tax carved out inside it. Marketplace Partner fee gross equals exactly 10% of the eligible base and is itself GST-inclusive; derive the tax component within that fee so tax is never added on top. The Marketplace Partner SAC and applicable rate must not be inferred from the illustrative example; obtain CA approval before activation.
- **Acceptance vectors.** ₹1,000 eligible service value (100,000 paise) produces a total fee of ₹100 (10,000 paise). A ₹200 eligible service refund leaves ₹800 and an ₹80 fee; reverse ₹20. A full ₹1,000 eligible refund leaves a zero fee and reverses all ₹100. For an illustrative 18% rate only, a ₹100 gross fee contains ₹84.75 taxable value plus ₹15.25 GST (intra-state split ₹7.62 CGST + ₹7.63 SGST; interstate ₹15.25 IGST). The 18% rate is not CA-approved by this example and must remain configurable pending written classification/rate confirmation.
- **Invoice evidence.** Match supplier legal name, GSTIN and address, B2B recipient details or B2C state, invoice number and issue date, SAC, taxable value, tax rate and split, total and PDF to the same verified payment. Test both same-state and interstate cases. Use the approved credit-note flow for adjustments where applicable.
- **Live acceptance.** Production project zilwgiuiygqqardzutxi was read-only inspected on 3 December 2026 and reported ACTIVE_HEALTHY. Its commercial ledger had 0 subscription orders, 0 payment events, 0 webhook events, 0 workspace terms, 0 invoices, 0 credit notes, 0 refunds and 0 buyer billing profiles. Therefore no existing captured Live Mode payment can be traced; no controlled checkout or new charge was created because no exact amount/payment approval was supplied. CI and code-path evidence do not substitute for a captured payment, verified webhook, one active term, one GST invoice and duplicate replay. No invoice supplier/buyer snapshots or PDF acceptance record exist in production.
- **Approval status.** Owner direction in the 3 December 2026 Phase 03 instruction confirms GST-inclusive displayed subscription prices, exact-total checkout, tax breakup within that total, and a GST-inclusive Marketplace Partner fee. This records the owner's commercial instruction; it is not a CA certificate or provider approval. Supplier legal name/GSTIN/address/state, SAC, GST classification/rate, place-of-supply and invoice responsibility have not been independently verified in the evidence available here. Written CA confirmation and controlled live transaction acceptance remain BLOCKED. Do not issue a production invoice or enable Marketplace Partner commission until those records are attached.

References: [CGST Act section 15](https://taxinformation.cbic.gov.in/content-page/explore-act/1000284/1000001), [CGST Act section 31](https://taxinformation.cbic.gov.in/content-page/explore-act/1000300/1000001/invoice/ACTS) and [CBIC place-of-supply circular](https://taxinformation.cbic.gov.in/view-pdf/1003256/ENG/Circulars).

## Decisions to sign

| ID | Decision to record | Proposed operating rule | Approval evidence |
| --- | --- | --- | --- |
| D01 | Prices and tax basis | GST-inclusive subscription totals and Marketplace Partner fee-inclusive rule, exact-total checkout and the 10% eligible service base are owner-directed in the 3 Dec 2026 Phase 03 instruction. Integer-paise/partial/full refund vectors are added to CI as policy tests, not runtime ledger acceptance. CA confirmation, verified Nexora supplier details, applicable SAC/rate and invoice responsibility remain required. | PARTIAL — owner commercial terms recorded; CA/supplier/live transaction sign-off BLOCKED |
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

## Phase 03 verification snapshot — 3 December 2026

This snapshot is evidence for Phase 03 only. It does not approve Phase 04 implementation or alter its scope.

| Check | Status | Evidence / limitation |
| --- | --- | --- |
| Four subscription prices | PASS — source/catalogue match | src/lib/nexoraPricing.ts stores the eight exact monthly/annual totals in paise. Production studioflow_commercial.plan_versions contains matching INR v1 monthly (days_30) and annual prices for Lite, Grow, Standard and Premium. |
| Public price presentation | PASS — source contract | PricingGrid.tsx displays the selected amount per month/year and labels each as GST-inclusive; annual monthly equivalents are explicitly not instalments. Price selection does not charge or activate a plan. |
| Checkout total / invoice gross matching | BLOCKED — no live transaction | Production checkout is not demonstrated. The captured amount, provider order, signed webhook, active term and invoice gross cannot be compared because no production subscription transaction exists. |
| 0% subscription booking commission | PASS — source contract | SUBSCRIPTION_COMMISSION_BPS = 0 and the pricing comparison UI labels no Nexora/company booking commission on subscription plans. |
| Standard recommendation | PASS — source contract | Standard remains the only plan with popular: true and the pricing card renders “MOST RECOMMENDED”. |
| 14-day Standard trial / Free fallback | PARTIAL — Free fallback exists; production trial allowlist still needs protected correction | Production has one zero-price Grow trial row and one Standard trial row. Both the authenticated public wrapper and the private activation function are currently executable by authenticated users, and the private function accepts both plan keys. No workspace term exists. The effective-entitlements function resolves a workspace with no active term to Nexora Free. PR #243 restricts the client policy to Standard and adds forward migration 20261203120000_phase03_standard_only_trial.sql to reject Grow while preserving the historical catalogue row. The migration is pending owner review and has not been applied to production. |
| Marketplace Partner 10% arithmetic | PENDING CI — policy vectors only | scripts/verify-phase03-d01-contract.mjs adds integer-paise half-up rounding, 10% fee, partial/full refund deltas, the shared GST helper's illustrative GST-inclusive intra/interstate split and in-memory event-ID dedupe. Refund reversal and event dedupe are specification vectors, not proof of a deployed commission/credit ledger. |
| Marketplace Partner runtime/refund ledger | BLOCKED — implementation/evidence not verified | The pricing catalogue exposes a separate 1,000-bps Marketplace Partner model with enrollment disabled. No actual production commission/refund ledger records or completed Marketplace Partner event trace were found. |
| Production subscription ledger | BLOCKED — no live commercial history | Read-only production counts: 0 orders, 0 payment events, 0 webhook events, 0 active terms, 0 invoices, 0 credit notes, 0 refunds and 0 billing profiles. There is no existing Live Mode payment available for acceptance. |
| Live gateway / checkout configuration | BLOCKED — secret-backed runtime values not verified | Production Edge Function v13 contains explicit production-Live key/mode, secret, live-release-approval, supplier-verification and invoice-issuance gates. The connector exposes code but not the current secret values/flag values, so this inspection cannot honestly state whether checkout is currently enabled or disabled. No charge was initiated. |
| Duplicate webhook delivery | BLOCKED — runtime replay not performed | Deployed function code verifies signature before claiming provider event IDs through claim_subscription_webhook_event; duplicate claims take a duplicate response path. Production webhook event table is empty, so no actual replay/count invariant has been demonstrated. |
| Supplier / GST / invoice acceptance | BLOCKED — CA and supplier evidence absent | No production invoice or issuer/recipient snapshot exists. Verified supplier legal name, GSTIN, address/state, SAC, GST rate/classification, invoice-responsibility confirmation and CA approval reference have not been provided/verified. |
| Intra-state / interstate invoice logic | PENDING CI / live invoice BLOCKED | The D01 verifier now unit-tests the shared GST helper for an illustrative ₹100 gross total: intra-state CGST+SGST and interstate IGST both sum back to the same inclusive total. The 18% rate is illustrative only. No issued invoice exists to verify production supplier/buyer snapshots, place-of-supply, SAC, rate, PDF contents or captured-payment reconciliation. |
| D02 billing clock / renewal | BLOCKED | No owner decision record or supported Razorpay mandate/renewal evidence attached. |
| D03 upgrade credit | BLOCKED | No owner/CA approval or invoice-adjustment acceptance evidence attached. |
| D04 cancellation / future credit | BLOCKED | No owner/legal/CA approval or written Razorpay confirmation attached. |
| D05 AI, WhatsApp and workspace allowances | BLOCKED | No signed owner quota/cost/sender/staff/branch matrix attached. |
| D06 retention and restore | BLOCKED | No approved retention/deletion/restore schedule or applicable legal sign-off attached. |
| D07 partner rewards | BLOCKED | No owner-approved economics, eligibility/attribution or fulfillment/reversal policy attached. |
| D08 route, settlement and withdrawal | BLOCKED | No provider confirmation for Route timing/retry/thresholds/fees/withdrawal behavior or CA/legal approval attached. |

### Production and automated evidence links

- PR #243 and its changes: [Phase 03 PRD freeze](https://github.com/templateapp67-oss/studioflow/pull/243).
- Baseline CI on the original documentation commit: [CI run 957](https://github.com/templateapp67-oss/studioflow/actions/runs/47153710559) — Lint/typecheck/test/build, PostgreSQL booking concurrency, Windows release-mode contract and offline Supabase migration validation succeeded. This run predates the Phase 03 follow-up commits; rerun status on the updated head is the acceptance record for these changes.
- Preview audit: [Vercel Preview run 1143](https://github.com/templateapp67-oss/studioflow/actions/runs/47153710425) — preview deployment and read-only browser/SEO/responsive audits succeeded. This is a preview, not a production checkout or payment test.
- Production Supabase project health: zilwgiuiygqqardzutxi returned ACTIVE_HEALTHY; no transaction rows above were present at the read-only snapshot.
- Deployed production Edge Function: studioflow-subscriptions version 13 (bundle SHA-256 1ca71718d187b499366c20d846917f8c5b6a8843ddc6c97b48b97018ad205c4a). All six deployed bundle files exactly match the six corresponding sources on this PR branch. This is deployment/source parity evidence only; it is not evidence of a Live Mode capture or invoice.
- No Live Mode payment, webhook replay, production invoice, owner authenticated acceptance session or supplier/CA approval artifact was available in this verification.

### Exact blockers to close Phase 03

1. Attach the CA's written invoice/classification/SAC/rate/place-of-supply/supplier-of-record confirmation and verified Nexora supplier legal/GST/address details. Do not share secret values.
2. Apply the reviewed forward migration 20261203120000_phase03_standard_only_trial.sql through the protected production workflow after approval; verify the authenticated RPC rejects Grow and still grants exactly one 14-day Standard trial. Preserve the historical Grow catalogue row. The Nexora Free fallback is already present in effective_entitlements when no active term exists.
3. Provide an existing suitable Razorpay Live Mode captured payment and matching provider/webhook evidence, or explicitly approve a controlled new charge for the exact selected plan, cycle and displayed gross amount before any payment.
4. Complete the real payment → signed webhook → single workspace term → single GST invoice/PDF trace, then repeat the webhook using test infrastructure to prove idempotency without duplicating terms/invoices/credits.
5. Obtain and attach owner/provider/CA/legal approval evidence for each applicable D02–D08 row; no inferred approvals.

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
