# NEXORA Phase 05 legal and privacy review

**Status** · Internal draft for owner, legal and CA review · 29 November 2026
**Release batch** · PR #208
**Scope** · Nexora SalonOS, its customer booking surfaces and its Growth Partner programme.

The entity details, support contacts, commercial schedules and effective date must come from verified records before publication. The [Phase 03 decision register](NEXORA-PHASE-03-DECISION-REGISTER.md) contains the commercial terms awaiting approval.

## Draft policy copy

### Platform and booking terms

Nexora SalonOS provides salon management and booking software. The checkout identifies the salon providing the service, shows the total price, and explains how much is charged online and how much is due to the salon. The booking confirmation records those terms. The salon provides the booked service. Contact the salon for service questions and the Nexora support channel for platform, account or payment issues.

The type of confirmation depends on the selected payment method. A booking with an online advance shows the verified amount received and the remaining balance. A pay-at-venue booking shows the amount due at the salon. Review the cancellation and refund terms shown with the booking before confirming it.

**Review fields** · Operating entity and address, salon versus platform responsibilities, seller identification, booking dispute escalation, governing terms and transitional treatment for pre-existing bookings.

### Privacy notice and provider disclosures

We use the information needed to operate your account, run the salon workspace, fulfill a booking, issue receipts, answer support requests and protect the service. Depending on the feature, that information includes contact details, booking or transaction references, communications, account activity and consent choices. A salon can access customer information needed to manage its own bookings. Salons and authorised staff use this data according to the permissions assigned to their workspaces.

When you use a feature provided by another service, we share the information needed for that feature. The approved notice will identify the relevant provider, purpose and data categories. You can contact the published privacy channel to request access, correction or deletion, or to withdraw an optional permission. Some record categories may be retained for a documented reason such as resolving a dispute or meeting a record-keeping obligation.

**Review fields** · Data fiduciary and processor roles by flow, data categories and purposes, approved providers and transfer arrangements, retention by category, identity verification for requests, escalation and children's-data treatment if applicable. The existing `/privacy` page is a demo-request notice and needs its own version history.

### Cookies, analytics and chat

We use browser storage for functions such as signing in, keeping your preferences and making the service work. You can choose whether to allow optional analytics from Cookie Settings. Your choice applies to the browser where you set it. You can change it there later. If you choose to open third-party support chat, we show the chat provider and explain what information you are about to share.

**Implementation prerequisite** · Confirm the categories and storage inventory, gate optional scripts before they load, and test withdrawal. The source currently bootstraps Clarity from `public/clarity.js` via the main entry, generated public documents and some standalone/offline pages. Tawk.to also has distinct platform and salon-specific loaders. The draft controls must be working before this copy is published.

### Cancellation and refunds

The terms shown when a booking is confirmed govern the request. For an online advance, a refund request is linked to the original booking and its verified payment. You can track a refund after Nexora or the salon confirms that the request was submitted. A provider's processing status and the date the money appears in your account may differ. For a payment made directly to a salon, contact that salon about the payment and use Nexora's support process for help with the booking or a dispute.

**Review fields** · Who initiates and funds refunds, salon versus customer cancellation, service failure, no-shows, partial refunds, notifications and applicable refund deadlines. The proposed same-day hold and next-booking credit stay outside this draft pending owner, legal/CA and written Razorpay review.

### Subscription billing

At purchase, we show the plan version, term, amount due, taxes, renewal method, cancellation terms and when access starts. When the plan changes, we show the effective date and any approved adjustment before collecting payment. Your existing invoices and accepted terms remain available according to the records policy. Renewal and upgrade confirmations depend on verified payments.

**Review fields** · Tax presentation and invoicing, renewal mandates, exact 30-day and annual cutoff, trial conversion, upgrade credits, failed renewal, cancellation, closure and the expiry rules under D01–D03. Only offer renewal methods verified for the selected plan.

### Partner agreement

A salon joins the Growth Partner programme after accepting its current agreement and completing any required merchant verification. The agreement shows eligible bookings, the commission basis, deductions, dispute and refund treatment, and how the salon can leave the programme. Approved changes receive a version and effective date. Booking terms already recorded remain attached to their bookings.

**Review fields** · Contracting parties, tax and fee allocation, provider obligations, consent record, withdrawal from the programme, allocations, chargebacks, refunds and dispute ownership. Confirm the Phase 03 approval references before publishing commercial figures.

### Settlement and withdrawals

The dashboard identifies amounts awaiting reconciliation, amounts eligible for settlement and transfers reported by the payment provider. A settlement request is complete when the relevant provider and bank records support that status. Contact support with the settlement reference if the amount or status is disputed. Do not share account passwords, UPI PINs or one-time codes with support.

**Review fields** · Approved Route terms, settlement calendar, eligible balances, payout thresholds, partial withdrawals, chargeback handling, fees, reserves, bank credit evidence and disclosures. Publish timelines only after legal, CA and provider verification.

### Merchant verification and bank details

Use the verification steps shown in your merchant setup. Where a provider handles verification, submit requested documents directly to that provider through its verified flow. Nexora records the provider's reference and verification status as needed to manage merchant eligibility. Staff will not ask you to send passwords, UPI PINs, one-time codes or unmasked identity documents through general support.

**Review fields** · Provider flow and roles, approved document list, alternatives, restricted access, bank-detail change protection and retention schedule. Gate payment enablement on verified status.

### AI features

AI tools process the information you provide for the selected feature and may use an external AI provider. Review generated content before publishing it or sending it to customers. Use only information you are authorised to share and keep identity documents, payment credentials and private customer details out of prompts. We show applicable limits or charges before you use a metered feature.

**Review fields** · Provider terms and data use, enabled features, logging and retention, allowed inputs, human review and limits under D05.

### Grievance and privacy requests

Send your request to the published support or privacy channel. Include your booking, payment or case reference if you have one and describe the issue. We will confirm receipt, explain any verification needed and provide a case reference and an update. If the issue involves a salon or an external payment provider, we will explain the relevant contact and escalation path.

**Review fields** · Named officer, verified email and address, case intake and acknowledgement test, time limits and escalation. Counsel must confirm which obligations apply to the platform and participating salons. The current demo-request route is not evidence of a general grievance system.

## Provider and consent implementation checklist

| Flow | Repository evidence | Before publication |
| --- | --- | --- |
| Auth, hosted database and site | Supabase, Vercel | Verify operating entity, region/transfer arrangements, contacts and access roles. |
| Payment and partner onboarding | Razorpay checkout and refund ledger | Verify actual payment and merchant onboarding scopes. Include Route only when verified and approved. |
| Receipts and messages | Resend, Meta WhatsApp, Tawk.to | Separate booking communications, optional marketing and user-initiated chat. Confirm selected providers, trigger and recipient fields for each. |
| Demo intake | Supabase, Cloudflare Turnstile, conditional CRM | Keep the notice scoped to demo intake and verify any connected CRM before listing it. |
| Analytics and optional UI | Microsoft Clarity and Tawk.to loaders | Use a versioned browser decision. Provide equally accessible Accept and Reject controls and a permanent settings entry. Verify observable network requests for fresh, declined, accepted and withdrawn states. |
| AI tools | Google Gemini endpoints | Review each feature's inputs, redaction rules, quotas and provider terms. |

- Reuse per-salon customer marketing preferences for operational delivery checks. Use the Phase 04 append-only consent history for versioned, authenticated commercial choices when the corresponding writer is approved. An anonymous browser analytics preference does not require a workspace or user ID.
- Record purpose, version, action, server time and stable request key for authenticated consent. Authenticate the workspace before writing. Prevent duplicate events on retry and respect withdrawal at the moment of delivery.
- Test footer, signup, checkout, account settings, owner onboarding and support entry points. Preserve the accepted policy version with each booking or commercial acceptance. Keep Phase 05 copy in review until identity, contacts, applicable requirements and implementation evidence are approved.

## Review sources

- [Existing demo-request notice](../src/components/nexora-landing/NexoraPrivacyNoticePage.tsx) and [booking checkout contract](booking-web-checkout.md)
- [Phase 04 architecture](NEXORA-PHASE-04-DATABASE-ARCHITECTURE.md)
- [MeitY DPDP Rules](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf) and [phased commencement notice](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf)
- [Consumer Protection (E-Commerce) Rules](https://consumeraffairs.nic.in/sites/default/files/E%20commerce%20rules.pdf)
- [Microsoft Clarity consent documentation](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-consent-api-v2) and [Razorpay transfer and settlement records](https://razorpay.com/docs/api/payments/route/fetch-transfers-for-a-settlement/)
