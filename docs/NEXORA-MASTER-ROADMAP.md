# NEXORA — Master Implementation Roadmap
PRD baseline: V1.6 (105 sections) | 24 phases | Status: PHASE 01 COMPLETE / PHASE 02 STARTED / PHASE 03 PRD FREEZE STARTED / PHASE 04 REPOSITORY COMPLETE / PHASE 05 STARTED / PHASE 06 STARTED

## Execution rules
- Batch related work on the active release branch. Keep phase dependencies and approval gates explicit. Mark PASS only with actual evidence.
- Reuse existing GitHub, Supabase, Vercel, authentication and payment integration. Preserve approved Home order and all 16 templates.
- No production migrations, live charges, plan changes or deployment without explicit approval. Never share secrets in chat.
- Use isolated fixtures and test-mode payments for development.
- For each phase record: files changed, migration IDs, tests, evidence, blockers, rollback and status (PASS / FAIL / BLOCKED / NOT VERIFIED).

## Stage 1 — Foundation
- [x] **01 — Repository audit and fixes (COMPLETE):** Verified migration history, schema and RLS checks, payment and checkout paths, Edge Functions, environment configuration, templates and repository CI tests. Live verification is deferred to the deployment track.
- [ ] **02 — Backup & staging (STARTED):** Repository staging branch and isolated backup/restore drill are ready. Hosted staging and its restore gate remain pending.
- [ ] **03 — Freeze PRD (BLOCKED / SIGN-OFF PENDING):** [Decision register](NEXORA-PHASE-03-DECISION-REGISTER.md) is the Phase 03 source of truth. GST-inclusive subscription prices and D01 owner direction are recorded; CA/supplier approval, D02–D08 approvals and real Live Mode payment/invoice acceptance remain outstanding. Do not mark Phase 03 complete from CI or preview deployment alone.
- [x] **04 — Database architecture (REPOSITORY COMPLETE):** [Commercial migration and architecture](NEXORA-PHASE-04-DATABASE-ARCHITECTURE.md) with versioned plans and entitlements, workspace references, immutable booking snapshots, payment and earnings records, consent and audit. Offline SQL/RLS and PostgreSQL 17 concurrency pass. Hosted staging rehearsal remains pending.

## Stage 2 — Legal, security & verification
- [ ] **05 — Legal & privacy (STARTED):** [Policy drafts and consent implementation checklist](NEXORA-PHASE-05-LEGAL-PRIVACY.md) prepared. Gate: verified entity and grievance details, applicable legal/CA and provider approvals, and consent-flow verification before publication.
- [ ] **06 — Registration (STARTED):** Stop sign-in email autofill into the business draft and clarify public contact fields. [Registration rollout](NEXORA-PHASE-06-REGISTRATION.md) records verification, location, photos and solo-artist acceptance criteria.
- [ ] **07 — KYC & bank:** Provider-managed identity/PAN as required, voluntary lawful Aadhaar alternative, bank/IFSC verification, owner UPI/QR, Route linked accounts, bank-change protection. Gate: no raw Aadhaar/PIN/OTP storage; verified merchant before partner payments.
- [ ] **08 — Security & compliance:** RLS, private storage, MFA for admins, audit logs, privacy requests, retention/deletion controls, cookie script gating, incident/grievance handling. Gate: tenant isolation and sensitive-data tests.

## Stage 3 — Pricing & subscriptions

### Supplemental subscription-confirmation workstream (additive; does not replace Phases 09–12 or any of the existing 24 phases)

The complete 12-section **Subscription Confirmation, Billing & Independent E2E Audit PRD** is appended as the final addendum to this master roadmap. It extends existing plans, checkout, subscription, invoice, Owner CRM, notification, and test/release requirements; existing plan and marketplace behavior remains in force. Sections 01–05 repository records are documented below. Section 04 has a repository-level UI implementation and source-contract checks; Section 05 has offline implementation evidence but is not accepted as fully verified. Sections 06 and 07 have partial local implementation records and remain NOT ACCEPTED; Sections 08–12 remain pending. No merge or deployment is authorized by this documentation update.

The legacy Starter/Professional/Business AI pricing and seven-day trial below are superseded proposals, not the current commercial baseline. See the [Phase 03 decision register](NEXORA-PHASE-03-DECISION-REGISTER.md) for authoritative prices, GST treatment, D01–D08 approvals and live acceptance status.
- [ ] **09 — Lock subscription pricing UI:** Lite ₹832.29/month or ₹7,990/year; Grow ₹1,665.56/month or ₹14,990/year; Standard ₹2,975/month or ₹24,990/year (recommended); Premium ₹6,943.06/month or ₹49,990/year. Every displayed plan total includes GST. All four plans have 0% Nexora booking commission. Keep Nexora Free fallback and one-time 14-day Standard trial only. Preserve accepted historical contracts. Any future checkout must charge exactly the selected displayed gross total; invoice tax breakup is carved out within that same total.
- [ ] **10 — Subscription payment and invoicing acceptance:** Keep new Live Mode checkout disabled until supplier/CA details and protected release approvals are verified. For each plan and billing cycle, verify the server-side INR-paise price, Razorpay order amount and captured amount match the displayed GST-inclusive total. Trace a signed webhook to exactly one workspace term and one GST invoice/PDF; prove duplicate event delivery creates no duplicate terms, invoices or credits. Confirm 30-day versus calendar-month renewal semantics and payment-method/provider support before enabling recurring billing.
- [ ] **11 — Trial, Free fallback and lifecycle:** One-time 14-day Standard trial only, then the approved Nexora Free fallback unless a paid plan is verified. Do not activate a Grow trial. Preserve websites, data and existing booking obligations on expiry; use server-side entitlement enforcement and the approved read-only/renewal behavior. Verify trial activation, expiry and restoration with actual acceptance evidence before marking complete.
- [ ] **12 — Plan & QR switching:** Upgrades after verified payment; consent-based auto-conversion to Growth Partner only with active KYC/Route and accepted agreement. Fixed/trial plans use owner QR; partner uses Nexora QR for advance; expired plans block new checkout. Preserve existing booking terms and direct 75% payment. Invalidate obsolete unpaid sessions safely.

## Stage 4 — Verified booking & financial engine
- [ ] **13 — Central booking:** All 16 templates and marketplace use common availability, server pricing, slot locks and booking state machine; support staff-less owner-operated salons.
- [ ] **14 — Advance payment:** Partner booking-specific Razorpay QR or approved checkout; 25% advance, 75% direct balance. Confirm only after provider verification; prevent duplicate payments and late-payment conflicts.
- [ ] **15 — Completion verification:** Separate customer check-in and completion OTP/authenticated confirmation; record balance payment and dispute status. Cash/direct QR is customer-confirmed, not gateway-verified. Test replay, expiry and fraud cases.
- [ ] **16 — Commission & settlement:** 10% commission, 15% owner allocation from advance, 90% total owner share before statutory adjustments. Integer paise, reconciliation, eligible 22:00 IST batch (16:30 UTC), approved Route release. Actual bank credit is provider-dependent.
- [ ] **17 — Withdrawal:** Eligible balance after 10 PM, manual request and automatic settlement where approved; verified beneficiary, reservation locks, retry/reconciliation, UTR and email/PDF statements. No independent stored-value wallet or indefinite hold.
- [ ] **18 — Refund & cancellation:** Same-day cancellation proposed 15% held for next eligible booking on same customer ID and prior 10% next-booking credit; no duplicate owner allocation or commission. Finalize validity, repeated cancellation, same/different salon, unused balance and refund rights. Keep feature disabled until written Razorpay and legal approval; use approved refund flow meanwhile. Salon cancellation/full payment failure refunds as applicable.

## Stage 5 — Growth & operations
- [ ] **19 — Owner PWA:** Subscription, expiry, KYC, QR settings, verified bookings, earnings, withdrawal, invoices, privacy controls and AI usage. Gate: real data and correct permissions.
- [ ] **20 — Admin:** Plans, merchants, refunds, disputes, settlements, reconciliation, fraud, consent, privacy/grievance and audit dashboards; dual approval for sensitive financial overrides.
- [ ] **21 — Rewards & ranking:** Verified completed transactions only; exclude/reverse fraud, cancelled and refunded transactions. Milestones 50/100/250/500 subject to economics; Jaipur Top 3 most verified bookings; preserve existing approved review-based rankings. Verified reviews, deterministic tie-breaks and fraud review.
- [ ] **22 — AI & marketing:** Plan-wise entitlements and configurable credits, fair usage, cost controls, permitted WhatsApp/email, pause on expiry, prevent sensitive KYC data entering AI prompts. No hidden charges or unimplemented feature claims.

## Stage 6 — Launch
- [ ] **23 — End-to-end QA:** Build/type-check/CI; database and security tests; all 16 templates; trial/renewal/upgrade/expiry; QR routing; payment/OTP/refund/settlement replay and failure tests; mobile/desktop; regression and rollback. Gate: no unresolved critical defects.
- [ ] **24 — Controlled production launch:** Obtain approvals, deploy authorized migrations/configuration, run limited pilot, verify real payment, receipt, settlement and bank reference; monitor reconciliation and rollback readiness. Publish only verified features.

## Parallel approval track (start during Phase 01)
- [ ] Razorpay written approval: marketplace 25/75/15/10 model, Route, KYC, QR compatibility, 10 PM release, manual/partial withdrawal, maximum holds, refunds and future-booking credit.
- [ ] Legal/CA approval: cancellation/credit and refund rights, GST/TDS/TCS, merchant agreement, privacy and retention, applicable regulatory obligations.
- [ ] Business decisions: AI/WhatsApp allowance, staff/branch limits, reward eligibility/cost, upgrade adjustment and expired-data retention period.

## Phase report template
```text
Phase:
Status: PASS / FAIL / BLOCKED / NOT VERIFIED
Files changed / migrations:
Tests and evidence:
Remaining blockers:
Rollback:
Next phase authorized: Yes / No
```

## Phase 01 verification

- Audited the repository from GitHub main commit `327d1e1`. The PostgreSQL parser accepted all 353 tracked SQL sources, including the new migration. The ledger matched 224 versioned migrations. The offline database applied the backend migration chain and verified 108 client RPCs, 40 RLS-protected client tables, payment boundaries and tenant isolation. The historical Supabase chain depends on an existing hosted baseline, so parsing and fixture replay have different coverage.
- Node 22 `npm test` passed TypeScript, Edge TypeScript, production build, 210 verification suites and 12 Node tests. Five Python CI tests passed. The PostgreSQL 17 booking concurrency suite passed separately against a disposable loopback database. All 17 main Edge entrypoints passed Deno checks using isolated pinned packages.
- Migration `20261129071352` separates Razorpay retry age from future timestamp skew and preserves role grants. The handler verifies raw HTTP bytes before parsing, returns retryable responses for database failures and in-flight deliveries, and rejects incompatible QR checkout configuration. The Phase 01 changes are on `fix/nexora-phase-01`.
- Supabase migration deployment, hosted preview checks, real payments, provider event delivery and secret changes are deferred. The next authorized phase uses local backup and rollback fixtures.


## Phase 02 backup and staging

- Branch `chore/nexora-phase-02` starts from the completed Phase 01 tree. Run `node scripts/verify-staging-backup-restore.mjs` from the repository root after installing locked dependencies.
- The drill seeds a synthetic StudioFlow owner in the offline migrated PostgreSQL fixture, snapshots the database, simulates data loss and restores it into a separate database instance. It verifies the exact draft and revision and checks restored RLS under both the owner and an unrelated authenticated user.
- In hosted staging, use a separate Supabase project, preview-only environment values and a Razorpay test key pair. The project backup, hosted restore, actual test payments and callback delivery remain to be verified in that environment.
- Before relying on the scheduled account export, check its retention and uniqueness. The repository's legacy snapshot-table template copies the accounts primary key with `LIKE … INCLUDING ALL`, which can prevent repeated snapshots for one account.

---

# Supplemental PRD Addendum — Subscription Confirmation, Billing & Independent E2E Audit

> Additive requirements. Existing NEXORA master-roadmap requirements, approved pricing, booking/payment systems, workspace identity, current policies and 24 existing phases remain unchanged unless a decision is explicitly approved. The 12 numbered sections below are sequential; Sections 01–05 have repository-level records below, with Section 05 explicitly not accepted as fully verified. Sections 06 and 07 have partial local implementation records and remain NOT ACCEPTED; Sections 08–12 remain pending.

## NEXORA SalonOS — Subscription Confirmation, Billing & Independent E2E Audit PRD

**Version:** 1.0 | **Date:** 14 December 2026 | **Status:** Proposed — implementation and verification pending

**Repository:** https://github.com/templateapp67-oss/studioflow
**Production:** https://nexorasalon.online
**Hosting:** Existing Render service
**Database:** Existing Supabase project `zilwgiuiygqqardzutxi`
**Payment provider:** Razorpay
**Timezone:** Asia/Kolkata (IST); persist canonical timestamps in UTC.

## Section 01 — Product objective, scope and execution contract

The Razorpay success screen must be followed by a native NEXORA welcome and subscription confirmation experience. A customer must be able to understand their purchase, access their existing workspace, manage renewal reminders and retrieve/share/print their receipt without contacting support.

Section 01 execution record: this repository contains an existing subscription checkout/confirmation implementation and live subscription, invoice, webhook and notification infrastructure; those facts are confirmed by the read-only inspection recorded below. The attached Markdown refers to a Razorpay screenshot, but no screenshot image was included among the supplied attachment files, so its stated ₹7,990 payment, date and wallet method are not independently verified here. Neither database object existence nor a provider success screen is evidence of a captured payment, active entitlement, issued invoice or delivered notification. All requirements below remain proposed until each is separately demonstrated.

### Execution rules
- Inspect the current repository, default branch SHA, deployed SHA, existing PRs, routes, schema, provider configuration and test suites before editing. Record the baseline. Reuse the authorized relevant branch/PR; if none is authorized, prepare a local patch and record the blocker. No merge or production deployment without explicit approval.
- Reuse existing components, billing services, migrations, ledger, queues, Edge Functions and workspace identity. No duplicate payment system, new Supabase project, or unrelated changes. Preserve existing Render and DNS configuration.
- Sections 02–10 are implementation phases; Section 11 is testing; Section 12 is independent read-only final audit. Execute in order, with parallel independent tasks where safe. Do not treat a plan as completed implementation.
- Never use real customer charges, destructive production tests, secrets in logs, or real recipients without authorization. Use isolated fixtures and Razorpay test mode. Read production metadata only unless separately approved.
- Do not weaken assertions, suppress legitimate failures, fabricate evidence or turn failures into green skips. Explain all skipped/blocked checks. Finish each phase with changed files, test commands/results, evidence and outstanding blockers.

**Acceptance:** baseline documented; implementation scope and branch established; no unauthorized external mutations.

### Section 01 — completed repository and production-metadata baseline (read-only)

**Inspection timestamp:** 2026-12-14 UTC. **Status:** COMPLETE for Section 01 inspection and scope capture; not an implementation or release approval.

**Repository and branch.** The authorized working branch is `arena/4e2d8bcb-studioflow`, active, based on `0ab1fbf9ba1e3e27dc1c31b9e6e8cbf99ca68dc3`. At inspection, `HEAD`, local `main`, and `origin/main` were all `0ab1fbf9ba1e3e27dc1c31b9e6e8cbf99ca68dc3`; the working tree was clean before this documentation update. No current-branch PR exists. Work remains on this branch; no branch switch, merge, push or deployment was performed.

**Production revision evidence.** GitHub production deployment record `8532527776` is for `main` at `0ab1fbf9ba1e3e27dc1c31b9e6e8cbf99ca68dc3`, has a successful status and environment URL `https://nexorasalon.online`. Production workflow run `49267724912` also reports success and includes a successful Render deploy / live SEO and HTTP redirect step. This is deployment metadata and limited HTTP/SEO evidence, not evidence of live checkout, UI E2E, payment, invoice issuance, notification delivery or deployed Edge Function source parity. In that run, Full QA matrix and Lint/typecheck/test/build were SKIPPED; the hosted Supabase migration step was a dry-run, and production DB apply plus subscription Edge Function deployment were SKIPPED.

**Active PR inventory.** Open PR #328 (`fix/release-gate-protection-probe`) concerns release-gate/branch-protection checks; its current checks include failures, so its green subchecks must not be presented as release readiness. Open PR #321 (`fix/owner-crm-website-entry`) addresses existing-owner CRM routing and includes shared app/owner navigation files; it is an overlap to review before changing those integration points, but it is not an authorized PR for this subscription addendum. Its visible Supabase Preview check is SKIPPED. Neither open PR implements this confirmation workstream. No PR was created or changed.

**Repository implementation (source evidence).** The main user flow is in `src/components/OwnerPlanBilling.tsx`: server-created `create_order`, Razorpay Checkout callback, server `verify_payment`, owner billing snapshot refresh, persisted callback intent/URL state, receipt-context RPC, activation-pending copy, invoice/credit-note download calls, WhatsApp share, print/Save as PDF, and cancellation controls. The confirmation currently renders a success/activation-pending receipt, paid reference/amount/plan/period/term, and plan entitlements. It is not necessary to create another billing or receipt system. Existing Owner CRM routing is in `src/App.tsx` / `src/AppRouter.tsx` / owner workspace navigation.

`supabase/functions/studioflow-subscriptions/index.ts` owns subscription plan checkout, owner authentication, provider verification, subscription webhook ingress/processing, invoice generation/download and lifecycle operations. `supabase/functions/studioflow-payments/index.ts` is the separate booking-payment system and must not be conflated with the subscription order path. The normal plan checkout uses one-time Razorpay Orders. The recurring mandate path is separate and its repository policy explicitly gates it to Razorpay Test Mode; plan duration alone is not evidence of autopay. The normal checkout callback verifies using the subscription function; webhook ingress verifies the signed raw request and durable event processing is already represented in source and migrations.

The active Supabase project metadata identifies the existing project `zilwgiuiygqqardzutxi` in `ap-northeast-1` as `ACTIVE_HEALTHY`; database, REST, Auth, Realtime and Storage services reported healthy. Supabase function metadata lists `studioflow-subscriptions` and `studioflow-payments` as ACTIVE (reported versions 56 and 157 respectively). Metadata does not prove bundle equality with this Git SHA. The existing `render.yaml` preserves the current Render service.

**Live database inspection (catalog/schema only; no customer rows read or changed).** Read-only SQL catalog queries confirmed the existing `studioflow_commercial` tables `subscription_orders`, `subscription_payment_events`, `subscription_invoices`, `subscription_notification_queue`, `subscription_webhook_events`, `subscription_lifecycle_events`, `razorpay_subscription_mappings`, plus refund, credit-note, consent and recurring-charge tables. The orders carry owner, plan/policy version, idempotency request key, amount/currency, provider references, status, immutable billing snapshot and term reference. Payment events record provider reference, kind, amount/currency and verification time. Webhook events include unique provider-event identity fields, hashes, status, retry/lease/dispatch metadata and processing result. Invoice metadata includes immutable issuer/recipient/service snapshots, tax and gross paise, invoice number, private PDF bucket/path/hash and issue time. Refund, credit-note, lifecycle, notification queue and recurring consent/mapping models also exist. These catalog facts do not validate behavior or legal correctness.

Relevant commercial tables have RLS enabled and service-role-only policies in the inspected schema. `public.notification_preferences` exists with owner-scoped select/insert/update policies and only the general booleans `booking_enabled`, `reminder_enabled`, and `payment_enabled`; the inspected schema shows no subscription-specific reminder channel fields there. Public subscription email and WhatsApp payment receipt jobs exist with service-role-only access. The live `subscription_notification_queue` is service-managed. This is a material Section 07 gap to resolve through existing preference/queue patterns, not by creating a duplicate notification system.

**Live Edge Function configuration and safety.** Supabase metadata exposes the expected subscription Razorpay configuration secret *names* (including server-only key and webhook-secret names), but their values were not copied into this report; actual values, gateway mode, checkout toggle, webhook endpoint registration, supplier tax configuration, and test-vs-live account alignment were not verified. The repository and existing QA note state that no separate isolated subscription staging project is available in the connected organization; the production project must not be used for test charges or destructive tests. The currently visible connected projects include the production project and an unrelated inactive project, not a designated subscription test environment. Do not treat Test Mode readiness as certified until a safe isolated environment and the correct authorized provider configuration are verified.

**Notifications, invoice and policy findings.** Existing email success-job, WhatsApp receipt-job, transactional email, private subscription-invoice storage, tax helper, PDF renderer, invoice numbering and credit-note code should be reused. The current confirmation UI has user-initiated WhatsApp sharing and Print/Save as PDF. In the inspected confirmation panel, the visible actions do not yet demonstrate every requested action (notably a dedicated View Invoice action and direct Continue to the existing salon CRM); no confirmed reminder preference/channel editor or subscribed renewal cadence was found in this UI. The visible receipt does not demonstrate the complete requested combination of authorized salon name, payment method, GST breakup/discount, renewal label, persisted reminder state and legal invoice fields. The UI has success and activation-pending states; the full required failure/cancelled/browser-return/reload/multi-tab/responsive/accessibility matrix is not verified. Existing invoice schemas and code are not proof that live supplier GST details or invoice issuance are approved; the roadmap and existing integration notes retain supplier/CA and tax-classification approval gates. Monthly term semantics (fixed 30-day vs calendar-month) remain a business/provider-policy decision already flagged by the master roadmap. Reminder cadence 30/7/3/1 days plus due date in the addendum is proposed only, not an approved policy.

**Test baseline.** `package.json` provides targeted offline checks for subscription webhook ingress/queue/RPC, recurring checkout/catalog, event idempotency, pending migrations, invoice/receipt, and broader CI/QA commands. They were inspected but not run during this Section 01 turn. This turn did not run browser E2E, use test-owner accounts, send provider messages, create a charge, inspect production customer data, apply a migration, deploy an Edge Function, or alter Supabase/Render/Razorpay settings. On the latest production GitHub run noted above, Full QA and the full lint/typecheck/test/build job were skipped; existing historical or local test definitions are not current evidence of those checks passing.

**Section 02 implementation result:** see the repository-only execution record under Section 02 below. The one-time order flow, recurring mandate flow, existing signed-webhook queue and activation/idempotency RPCs were retained; the missing immutable commercial snapshot binding and owner-authorized canonical order recovery were added. The Section 01 metadata inspection remains read-only; the Section 02 code change has not been applied to production.

**Remaining verification gates:** no authorized Razorpay Test Mode payment or full browser-to-provider E2E was run. Supplier tax and live release approvals remain environment-controlled. The new SQL migration is pending owner review and has not been applied; its Edge Function caller must not be deployed ahead of that migration. No production data writes, charges, Edge Function deployments, merges or pushes were made.

**Section 01 acceptance result:** baseline and branch are documented; only GitHub/Supabase metadata and read-only catalog inspection were used in Section 01. Section 02 payment verification and Section 03 activation repository evidence are recorded below; Sections 04–12 remain NOT STARTED.

## Section 02 — Payment verification and durable state machine

Inspect existing checkout callbacks, Razorpay order/subscription creation, signature verification and `studioflow-subscriptions` / `studioflow-payments` ownership. Determine the actual payment path (one-time prepaid annual/monthly order versus recurring mandate). Do not assume recurring billing from the plan duration.

- Create/resolve an authenticated server-side order bound to owner, workspace, plan version, price, currency, billing cycle and tax snapshot. Never trust client price or plan metadata.
- Verify callback signatures using the correct Razorpay product flow; verify webhook signature against raw bytes and the configured webhook secret. Reconcile provider IDs, expected amount in paise, INR currency, owner/workspace and captured/paid state using trusted server-side records/provider evidence.
- Return fast webhook acknowledgement only after durable acceptance; process asynchronously using the existing queue/worker, retries and dead-letter/reconciliation path. Store unique provider event/payment IDs and redacted diagnostic evidence. Reject invalid signatures; handle duplicates and out-of-order events.
- Suggested normalized states (map to existing schema): CREATED, PENDING, VERIFIED_PAID, ACTIVATING, ACTIVE, FAILED, CANCELLED, REFUNDED. Keep payment status and entitlement status distinct. Do not overwrite terminal states with stale events.
- On browser return, fetch canonical status via an authorized API. Show “Payment received — verifying” or “Activation pending” as appropriate; do not invite another payment while the first remains unresolved. Use bounded retries, backoff, visible recovery/support reference and resume after reload. Do not display active before activation succeeds.

**Acceptance:** valid captured payment activates once; forged callbacks, amount mismatch and other-tenant access rejected; delayed, duplicate and out-of-order events recover without double activation or charge.

### Section 02 execution record — repository implementation

**Status:** IMPLEMENTED LOCALLY; provider certification and production rollout NOT VERIFIED. Actual prepaid checkout is a Razorpay Order for either `days_30` or `annual`; that term length does not itself create a recurring mandate. The separate recurring subscription path remains consent-gated and uses its own subscription mapping/worker state machine.

**Changes:** `studioflow-subscriptions` now persists and validates an immutable commercial snapshot before creating the provider order: owner/workspace owner, server-selected plan version/key, amount in paise, INR, billing period, and GST-inclusive tax snapshot. Verified live tax snapshots include the server-derived supplier/SAC/supply classification and arithmetic; unverified tax is explicitly marked pending rather than guessed. Test checkout records a `test_only` tax state in its isolated ledger and remains unable to activate live terms or issue invoices. A service-role-only database RPC provides the existing owner's canonical live/Test order, payment-attempt and entitlement-link status. Browser return recovery persists the order reference, queries that API under the authenticated owner, displays separate saved payment/order versus entitlement state, exposes a recovery reference, and retries with bounded exponential backoff. Existing checkout guards reject unresolved order duplicates.

**Files:** `supabase/functions/studioflow-subscriptions/index.ts`; `src/components/OwnerPlanBilling.tsx`; `supabase/migrations/20261218135530_subscription_order_status_lookup.sql`; `scripts/verify-subscription-order-status.mjs`; `tests/subscriptionWebhookEndpoint.test.mjs`; `package.json`; `docs/integrations/release-pending-migrations.json`. The pre-existing Section 01 roadmap changes remain in this file; Section 02 status text was updated to reflect this execution.

**Evidence:** `npm run typecheck`; `npm run build`; `node --import tsx --test tests/subscriptionWebhookEndpoint.test.mjs tests/subscriptionWebhookQueue.test.mjs tests/subscriptionEnvironment.test.mjs` (49/49 passing, including Test Mode provider-order payload/snapshot isolation, forged signature rejection, cross-tenant rejection, amount/order mismatch rejection, valid captured callback replay, live/Test canonical status, signed durable webhook enqueue and duplicate/out-of-order worker handling); `npm run test:subscription-order-status` (PGlite migration reapply, grants, live/Test owner isolation, immutable valid-tax arithmetic, unresolved-order guards for both live and Test retries, captured activation replay yields one term and one capture, amount/payment conflicts fail closed); `npm run test:subscription-pending-migrations`, `npm run test:subscription-webhook-ingress`, `npm run test:subscription-webhook-queue`, `npm run test:subscription-webhook-rpc`, `npm run test:subscription-event-idempotency`, `npm run test:recurring-subscriptions`, and `npm run test:recurring-checkout` all passed. These are local fixtures/contracts, not a live provider acceptance test.

**Migration/release gate:** migration `20261218135530_subscription_order_status_lookup.sql` is recorded as pending owner review. Apply it only through the separately approved release process and before deploying the Edge Function version that calls its RPC. Rollback is to disable/revert the caller first; retain the additive database functions and snapshots until reviewed financial records are reconciled—do not delete ledger snapshots or captured records. No migration apply, provider call, charge, deployment, merge or push occurred. Supplier/tax legality and Razorpay provider acceptance remain externally unverified.

## Section 03 — Subscription lifecycle and entitlement activation

- Use existing `studioflow_commercial` plan versions, workspace terms, subscription orders/payment events, lifecycle events and provider mappings (verify exact columns and contracts before coding).
- Resolve existing workspace. Atomically persist verified payment, purchased plan/version, entitlement period and audit trail, and enqueue downstream work using transaction/outbox semantics. Use unique constraints/idempotency keyed to canonical payment/order and period.
- Calculate start, end, next renewal and remaining days server-side. Define annual/monthly terms using the existing commercial contract; do not hardcode 365/30 days if calendar billing is used. Define month-end/leap-year handling, exclusive expiry boundary, IST display, renewals before expiry, upgrades/downgrades, trial conversion, cancellations, refunds and failed renewal/grace policy. Do not silently change existing commercial policy; flag undecided behavior.
- Display manual renewal due date for prepaid purchases; display next scheduled debit only if a verified recurring mandate exists. Reminder preference is not autopay authorization. Preserve existing subscription if activation fails; reconcile rather than granting unauthorized access.
- Refresh plan limits and feature entitlements throughout Owner CRM and My Plan & Billing. No duplicate workspace creation. Handle refunds/credit notes under existing policy.

**Acceptance:** canonical plan, price, period and entitlements match across DB, API, CRM and receipt; refresh/relogin preserves state; renewal extends correct term exactly once.

### Section 03 execution record — repository implementation

**Status:** IMPLEMENTED LOCALLY; no production database or provider verification. Existing `studioflow_commercial` contracts were reused: `plan_versions` are the immutable source of plan/version/price/currency/entitlements; `workspace_terms` store owner, plan/policy versions, starts/ends and unique `(owner_id, request_key)`; `subscription_orders` bind the canonical provider order/payment to a single term; `subscription_payment_events` enforce unique `(provider, entry_kind, provider_reference)`; the activation routine locks the existing `studioflow_accounts` workspace row and writes the term, capture, order link and audit event in one transaction. Existing term-insert triggers append lifecycle events and create expiry/reminder queue jobs; the verified-capture trigger enqueues transactional receipt work where that migration is installed. No new workspace is created.

**Changes:** the service-role activation API now returns the canonical persisted term, including plan/version, price/currency, billing period, entitlements, server-derived start/end, remaining days and prepaid renewal mode. The owner billing RPC exposes the same canonical current-term and entitlement data plus renewal mode. Owner-only payment receipt context now includes purchased plan version and entitlements, actual capture amount/currency, term dates/remaining days, and the separate statutory invoice state. Receipt and active-term UI distinguish payment state from entitlement state, show the plan version/features, render dates in `Asia/Kolkata`, show a manual renewal date for prepaid orders, and show a scheduled debit only when a live recurring charge is linked to an active verified mapping. Reminder settings are not treated as mandate authorization. Existing DB entitlement checks continue to resolve the active `plan_versions.entitlements` at request time; billing refresh after callback and auth restoration reads the canonical owner billing RPC rather than caching entitlement decisions in the browser.

**Existing policy preserved / decisions not silently changed:** `days_30` is the existing fixed 30-day period, so a calendar-month-end adjustment does not apply to that plan key; annual terms use a calendar year in `Asia/Kolkata` (Postgres interval arithmetic preserves the local calendar date where possible and clamps 29 February to 28 February in a non-leap target year, verified with a leap-year fixture). Terms are half-open `[starts_at, ends_at)`; a renewal paid before expiry starts exactly at the old exclusive end and extends from there, while a new term after expiry starts at verified capture time. A trial-to-paid conversion begins when payment is verified; trial policy remains 14 days with no auto-charge. Existing paid-plan changes are appended after a current paid period (no proration); cancellation remains effective at term end. Prepaid orders require manual renewal and do not authorize debit. Existing policy says expiry falls back to Lite; recurring app-managed retry/grace are disabled, and the recurring checkout surfaced here remains Test Mode only. Refund/credit-note ledgers remain separate from activation and do not silently rewrite historical terms. Whether production 30-day billing should instead be a calendar month, any mid-cycle change/refund/proration rule, post-expiry grace, and provider-specific retry policy still require business/provider approval; no new policy was invented.

**Evidence:** `npm run test:subscription-activation` passed against PGlite after applying the new migration twice: valid captured order activates once; amount mismatch leaves the pending order unchanged; callback replay and conflicting payment reference fail closed; a paid term that conflicts with an already scheduled future term is marked `refund_required` while existing terms remain unchanged; trial-to-paid conversion starts on payment verification under the existing contract; a 30-day renewal paid early starts at the prior term’s exclusive expiry, retains the exact plan version/price/entitlements, emits one renewal lifecycle event plus reminder, payment-receipt outbox and audit side effects in the activation transaction, and replay creates no extra term/capture; the annual leap-day fixture rolls from 29 February 2400 to 28 February 2401 in IST; owner billing and receipt match the canonical database plan/version/price/period/entitlements; prepaid data never reports a scheduled debit; only a live active mapping plus verified charge exposes a debit date, and a paused mapping does not; access is bounded by the exclusive period boundary. Receipt permissions and owner-scoped recovery/permission checks are also covered. These are local DB/API fixture checks, not evidence of production refresh/relogin or Razorpay behavior.

**Files:** `supabase/migrations/20261218135533_subscription_activation_contract.sql`; `src/components/OwnerPlanBilling.tsx`; `scripts/verify-subscription-order-status.mjs`; `package.json`; `docs/integrations/release-pending-migrations.json`; this roadmap.

**Migration/release gate:** migration `20261218135533_subscription_activation_contract.sql` is pending owner review and must be applied before deploying code that calls its expanded RPC contract. Do not deploy or apply it from this session. No real payment, database mutation, provider certification, merge or deployment occurred.

## Section 04 — Native Welcome & Subscription Confirmation UI

Trigger the native NEXORA confirmation after Razorpay closes/redirects and backend verification completes. Use an accessible responsive modal or dedicated confirmation route; preserve existing UI design system. Provide pending, success, failure, activation-pending and cancelled states. Do not depend solely on callback memory or query-string payment status.

### Required success content
| Field | Requirement |
|---|---|
| Heading | Welcome to NEXORA SalonOS! |
| Payment / subscription status | Separately show verified paid and active status |
| Owner / salon | Authorized workspace display name |
| Amount | Actual paid amount, currency, GST/tax breakdown, discount if applicable |
| Plan | Purchased plan name and version snapshot |
| Billing cycle | Monthly / annual / actual purchased interval |
| Duration | Actual entitlement period and remaining days |
| Start / expiry | Server-derived dates shown in IST |
| Renewal | Manual due date or verified next debit, appropriately labeled |
| Payment details | Payment/order reference, method, date; no sensitive card/wallet details |
| Invoice | Invoice/receipt reference and availability status |
| Reminder preference | ON/OFF and supported channels; real persisted state |
| Actions | Send on WhatsApp, Save PDF, Print Receipt, View Invoice, Continue to My Salon CRM |

Example only: Lite Annual, ₹7,990, paid 14 Dec 2026; a term ending 14 Dec 2027 is illustrative and must be replaced with verified record values. Do not infer activation from screenshot.

- On closing modal, retain a permanent confirmation/receipt link in billing history. Reload, back navigation, multiple tabs and callback replay must show consistent state, never charge again.
- Primary CTA opens existing authorized CRM; returning owners see Edit Website, website link and their existing data. Handle onboarding only for truly new workspaces using existing rules.
- Support 320/375/390/480/768/1024/1440 px; no horizontal overflow or obscured buttons, modal scrolling, safe areas, keyboard focus trap/return, Escape, screen-reader announcements, accessible contrast and meaningful error messages. Hide interfering floating WhatsApp widgets in modal/editor as appropriate.

**Acceptance:** native confirmation appears only when paid/active is verified; pending state clearly distinguishes processing; actions accessible on Android/iOS/desktop; reopening is safe.

### Section 04 repository execution record — NOT VERIFIED for production

**Status:** Repository implementation complete for the Section 04 UI scope; real-provider, browser/device, hosted, and production acceptance remain NOT VERIFIED.

**Files changed for Section 04:** `src/components/OwnerPlanBilling.tsx`; `src/components/subscriptionConfirmation.css`; `src/components/nexora-landing/NexoraPricingLandingPage.tsx`; `src/components/nexora-landing/NexoraSalonLandingPage.tsx`; `scripts/verify-subscription-confirmation-ui.mjs`; `package.json`; this roadmap.

**Implementation:** Existing Razorpay checkout, authenticated order-status Edge action, owner billing snapshot, payment-receipt RPC and invoice download flow are reused. Confirmation is now a scrollable modal with focus entry/trap/return, Escape close, safe-area sizing and live status text. A browser-modal dismissal opens an explicit checkout-closed/recovery state and looks up the authenticated server order; only matching active owner term plus authenticated paid receipt/version can produce the welcome success state. Canonical server failure/cancellation is rendered separately. Dismissal retains the order/payment URL reference; paid captures have a billing-history receipt URL that can reopen using a syntactically validated payment reference, followed by owner-authorized server receipt lookup. It does not start a new order on reopening. The success view shows verified actual total/currency, purchased plan/version/period, server dates/remaining days, renewal mode, invoice state, available entitlements, the saved account reminder flag and queued in-app reminder state. It labels payment method and itemized tax/discount data as unavailable where the existing verified records do not supply them; it does not invent either. WhatsApp sharing, print/PDF, authorized invoice download when available, and the existing owner CRM destination (`/?module=20`) are exposed.

**Evidence:** `npm run test:subscription-confirmation-ui` passed (source-contract assertions only; not a browser test); `npm run test:subscription-activation` and `npm run test:subscription-order-status` passed against isolated PGlite fixtures; `npm run typecheck`, `npm run build`, and `git diff --check` passed. No Razorpay call, customer charge, production data read/write, hosted browser/device test, cross-tab test, PDF download, invoice issuance or message delivery was performed. The repository receipt contract currently does not return payment method or itemized tax/discount values, and the account preference has no channel-specific WhatsApp/email permission fields; these are shown as unavailable rather than inferred. Reminder delivery/channel policy remains subject to Section 07.

**Rollback:** Revert the Section 04-only files listed above and remove the added `test:subscription-confirmation-ui` script. No Section 04 migration was created or applied. The existing pending Section 02/03 migrations are separate and still require owner review; no merge/deployment occurred.

## Section 05 — Receipt, PDF, print and GST invoice

- Reuse subscription invoice infrastructure; distinguish payment acknowledgment from legal tax invoice and booking invoice. Use server-side immutable snapshot and canonical transaction reference, invoice numbering and existing tax rules.
- Show merchant legal details, customer billing name/address/state/GSTIN when applicable, plan/term, invoice date/number, taxable value, GST split, discount, total, payment reference and status. Apply existing configured GST policy (including inclusive pricing where configured); validate applicable rate/SAC/place-of-supply rules with the current commercial configuration before issuing documents. Do not add GST twice or fabricate missing tax details.
- Issue invoice exactly once, retry document-generation independently from activation; invoice-pending state must allow later retrieval. Refunds generate appropriate credit notes using existing rules, not silent edits to issued invoices.
- Provide authenticated PDF download, print-friendly view and accessible receipt. Use private storage, short-lived authorized URLs or authenticated streaming. Never expose another tenant's invoices, service credentials or raw provider payloads.
- Test repeated downloads, long names, currency formatting, page breaks, mobile print and expired links; receipt totals must reconcile with ledger and provider.

**Acceptance:** one correct invoice per eligible transaction; printable/downloadable artifact; same amounts and dates everywhere; unauthorized access denied.

### Section 05 repository execution record — NOT ACCEPTED / external checks remain

**Implementation in this branch:** The invoice generator now reads a new service-role-only context RPC that joins the captured Razorpay payment, captured order, purchased term and plan version to the order-time billing/tax snapshots. It refuses issuance unless the existing explicit issuance/supplier/classification gates are enabled and the immutable snapshot passes supplier identity/address/state, recipient name/address/state/postal code/GSTIN, SAC, inclusive-pricing, rate, place-of-supply, currency and paise-level ledger reconciliation checks. PDF content distinguishes the captured payment acknowledgement from the tax invoice and includes canonical payment/order references, verified paid/term dates in IST, purchased plan version/term, issuer and recipient snapshots, GST split, discount, and inclusive total. Number reservation and immutable invoice recording continue through existing ledger RPCs. Retry is authenticated and owner-bound, does not reactivate the subscription or create another payment, and returns an already-issued invoice rather than reserving another number. Private owner/environment-prefixed PDF storage and short-lived signed downloads are retained; the current subscription confirmation remains the accessible HTML payment receipt with print support, separate from the tax invoice PDF. Existing credit-note behavior was not replaced.

**Offline evidence:** `node --import tsx --test tests/subscriptionWebhookEndpoint.test.mjs` passed **28/28** after adding a full synthetic invoice retry/generation assertion, one-issued-invoice retry, cross-owner rejection, and fresh signed download URL checks. `npm run test:subscription-invoice-context` passed against the offline PGlite migration chain, including immutable billing/tax snapshot behavior, canonical captured-payment joins, service-role-only grants, and repeat application of the new migration. `node --import tsx scripts/verify-subscription-invoice-pdf.mjs` passed PDF/xref, tax rounding, formatting, wrapping and page-limit checks. `npm run test:subscription-confirmation-ui`, `npm run test:subscription-order-status`, `npm run test:subscription-pending-migrations`, `node scripts/verify-supabase-migration-history.mjs`, `npm run typecheck`, `npm run build`, and `git diff --check` passed. Endpoint and database checks use isolated fixtures; they do not prove hosted behavior or live supplier legality.

**Release/acceptance status:** New migration `20261218135534_subscription_invoice_context_snapshot.sql` is listed in `docs/integrations/release-pending-migrations.json` and is NOT applied. No deploy, merge, live provider call, charge, production data read/write, supplier/GST legal validation, or production reconciliation occurred. The current built-in Helvetica PDF renderer refuses non-ASCII legal names/addresses before reserving a number instead of silently corrupting them; multilingual legal-document support is a release blocker until a suitable embedded font/renderer is adopted. Browser/device and mobile-print tests, real signed-link expiry behavior, tagged/accessibility review of the generated PDF, and production provider/ledger reconciliation remain NOT VERIFIED. The current test proves fixture-level ledger-to-invoice paise reconciliation only. Section 05 is therefore not accepted as fully verified.

**Rollback:** Revert only Section 05 changes when required; do not remove or rewrite already-issued invoice/credit-note ledgers or private documents. Before deploying code that calls the new RPC, apply the pending migration only through the separately approved release process. No merge or deployment occurred.

## Section 06 — WhatsApp, email and in-app confirmation

- Distinguish user-initiated WhatsApp sharing from automated provider delivery. A user may explicitly choose to share a minimal receipt summary or authorized receipt link using a supported WhatsApp share flow. Do not auto-send to arbitrary recipients or expose private invoice links publicly. Provide safe fallback when WhatsApp unavailable.
- Automated WhatsApp uses existing approved templates, verified sender, opt-in/consent and existing payment receipt job/worker. Inspect existing `studioflow-welcome-whatsapp`, `studioflow-payments`, sender connection, template mapping, billing and callback state. Never claim delivered from HTTP acceptance alone.
- Reuse `studioflow_subscription_payment_success_email_jobs`, `studioflow_whatsapp_payment_receipt_jobs`, `subscription_notification_queue` and existing in-app inbox where appropriate; verify actual schema before use.
- Enqueue once per event, recipient and channel; use bounded retries/backoff and dead-letter reporting. Track queued, sent/provider-accepted, delivered, failed and unknown where supported. Do not block activation if messaging fails. Store sanitized provider IDs, timestamps and error class.
- Emit owner-specific in-app payment/activation notification and update inbox via existing authorized Realtime architecture; ensure refresh fallback and tenant isolation. Transactional payment notifications are distinct from optional renewal reminders.

**Acceptance:** confirmed provider delivery evidence for test recipients when available; otherwise explicit NOT VERIFIED; duplicate event does not duplicate message; failure visible and recoverable; private data protected.

### Section 06 execution record (2026-12-14)

**State: PARTIAL IMPLEMENTATION; NOT ACCEPTED. No provider was called and no delivery is verified.**

- Existing systems inspected: verified subscription captures enqueue `studioflow_subscription_payment_success_email_jobs`; the subscription worker claims/finishes the durable job and calls transactional Resend outbox logic. Resend webhook events can update the email outbox to delivered/bounced/failed. Booking-payment WhatsApp receipts use `studioflow_whatsapp_payment_receipt_jobs` and the `studioflow-payments` worker. WhatsApp callback handling updates the owner-scoped salon message log with sent/delivered/read/failed states. `studioflow-welcome-whatsapp` uses its own configured welcome template and consent queue; that does not establish a payment-receipt template or delivery.
- Local automated WhatsApp inspection found the receipt path uses a connected salon sender and suppresses explicit opt-outs; free-form text is limited to an active 24-hour customer service window. Outside that window it records `customer_service_window_closed` and skips. No approved payment-receipt template mapping or positive receipt opt-in was established. Do not infer approval from the separate welcome template, connection metadata, or HTTP acceptance. Template/consent/provider configuration and actual callbacks remain **NOT VERIFIED**.
- Existing payment email and WhatsApp queues are durable/idempotent by payment or booking+payment; the inbox uses owner-filtered reads, authenticated owner RLS and Realtime with focus/visibility refresh plus a 60-second poll fallback. Previously inspected hosted metadata confirms RLS/publication only, not runtime tenant isolation or delivery.
- Added `supabase/migrations/20261218135535_studioflow_subscription_payment_in_app_notification.sql`: verified Razorpay capture events now enqueue a deduplicated owner-specific `subscription_payment_confirmed` inbox event, distinct from renewal/lifecycle notices. Migration is pending and was **not applied**; it is included in `docs/integrations/release-pending-migrations.json` for review.
- Hardened the explicit “Share on WhatsApp” action to share only amount/date/plan-cycle and a prompt to sign in for the private receipt. Payment/order IDs, invoice number and private links are omitted. If opening WhatsApp fails, the UI offers a copyable minimal summary and Print/Save as PDF.
- Verification run locally: `node scripts/verify-section-06-notifications.mjs` and `node scripts/verify-subscription-confirmation-ui.mjs` passed (source-contract checks only); `npm run typecheck` passed (application and Edge TypeScript); `git diff --check` passed. No database migration was executed, no production data was read/written for this work, no provider call or charge was made, and no live/browser end-to-end test was run.
- Remaining acceptance blockers: review/apply the pending migration only through the approved release process; map an approved payment-receipt WhatsApp template and prove sender/consent configuration; verify callback-to-job status correlation, retry/dead-letter visibility and provider IDs/timestamps on the actual receipt channel; exercise duplicate/outage/failure paths and two-owner isolation in an authorized isolated environment; obtain provider delivery evidence when available. Until then MSG-02/03/04/05 and delivery acceptance are **NOT VERIFIED**. Messaging failures must remain non-blocking for subscription activation.

## Section 07 — Renewal reminders and billing consent

- Persist master renewal-reminder ON/OFF and channel preferences per authorized user/workspace using existing preferences model. Load saved settings on open; require explicit opt-in where necessary; show save success only after backend confirms; revert or offer retry on error.
- Proposed cadence (product default, subject to existing policy/approval): 30, 7, 3 and 1 days before renewal and on due date. Suppress past reminders for newly purchased short plans; deduplicate by term, channel and offset; use IST scheduling and test with fake clock.
- Re-evaluate subscription status and preferences at dispatch time. OFF cancels/suppresses unsent optional reminders; already sent messages cannot be recalled. Renewal/cancellation/refund changes invalidate obsolete jobs. Required transactional receipts remain separate.
- Provide settings in My Plan & Billing, clear manual renewal action and separate mandate/autopay status and cancellation controls when applicable. Turning reminders ON never creates a mandate or charge. No automatic recurring debit unless explicit verified consent exists.

**Acceptance:** ON/OFF and channels survive reload/relogin; scheduler honors consent, expiry and timezone; no duplicates; no unauthorized debit.

### Section 07 execution record (2026-12-14)

**State: PARTIAL IMPLEMENTATION; NOT ACCEPTED.**

- Reused `public.notification_preferences` and `studioflow_commercial.subscription_notification_queue`. Added explicit default-OFF subscription reminder consent plus an in-app channel flag; generic booking reminder preferences are not repurposed as subscription consent. The preference table retains authenticated owner-scoped RLS and only owner preference columns are granted for browser writes. No preference setting creates a payment order or mandate.
- Added `supabase/migrations/20261218135536_studioflow_subscription_renewal_reminders.sql`. The existing queue now supports 30/7/3/1-day offsets and due date for paid terms, schedules only future offsets (no catch-up for elapsed reminders), uses the current term end instant and IST-local dates, and deduplicates by term and notice type (the only implemented channel is in-app). Newly purchased short plans omit offsets already passed. Queue dispatch rechecks consent, latest term, cancellation/refund and date at send time; opt-out suppresses unsent queue rows. Existing trial expiry notices remain in the same opt-in inbox queue; paid due-today replaces the old paid `subscription_expired` job to avoid duplicate due notices.
- Added signed-in account controls in My Plan & Billing. Settings load from the persisted owner row, master reminder and in-app channel choices are saved together, confirmation appears only after the backend returns the saved row, and failed/invalid saves restore the last saved settings with an error. Auth session changes reload preference state. The UI explicitly states that email/WhatsApp renewal reminders are not configured and keeps recurring mandate/autopay state separate; it includes a manual-renewal link for prepaid terms.
- Verification: `npm run test:subscription-renewal-reminders` passed against isolated PGlite with synthetic owners and fake timestamps. It verified default-off behavior, owner preference access isolation, five unique offsets, repeat scheduling/deduplication, no past offsets on a short term, 30-day and IST due-date dispatch, opt-out suppression, cancellation suppression, one inbox event, and no order/payment rows created. `node scripts/verify-subscription-lifecycle-migration.mjs`, `node scripts/verify-subscription-confirmation-ui.mjs`, `npm run typecheck`, and `git diff --check` passed. These are offline/source-level checks, not hosted deployment, browser reload/relogin, real cron, or production scheduler evidence.
- The migration is pending and was not applied; no deployment or provider call occurred. Email and WhatsApp reminder dispatchers/consent are not configured by this work, so only the in-app channel is exposed. The suggested cadence remains subject to existing product-policy approval. Hosted save/read, cross-tenant update denial, cancellation/refund races, actual cron timing, and authenticated reload/relogin remain **NOT VERIFIED**. Accordingly the full Section 07 acceptance gate remains open.

## Section 08 — CRM, billing history and cross-page consistency

- Add permanent access to subscription summary, current plan, period, remaining days, renewal controls, payment history, invoice/receipt actions and notification settings using existing Owner CRM routes.
- Canonical API/database state is the source of truth; invalidate stale caches after activation; support session restoration and multiple tabs. Return to correct existing workspace and website editor, not new website creation.
- Handle empty history, pending transaction, failed activation, expired subscription, renewed, cancelled, refunded and provider outages without losing prior data. Provide support reference without exposing secrets.

**Acceptance:** all entry points show same canonical plan/amount/status; correct tenant after reload; history remains available under existing authorization and retention policy.

## Section 09 — Database, API, security and privacy

Existing tables observed in read-only inspection (existence only, not verified behavior):
- `studioflow_commercial.subscription_orders`, `subscription_payment_events`, `subscription_invoices`, `subscription_notification_queue`, `subscription_webhook_events`, `subscription_lifecycle_events`, `razorpay_subscription_mappings`.
- `public.notification_preferences`, `studioflow_subscription_payment_success_email_jobs`, `studioflow_whatsapp_payment_receipt_jobs`.

Inspect actual columns, constraints, indexes, RLS, grants, RPCs, triggers, queue workers, publication membership and migrations. Reuse existing contracts; add minimal migrations only if necessary, with rollback/recovery design and isolated validation.

Logical API operations (map to existing routes, not mandatory new endpoints): get authorized order status; get subscription confirmation; list authorized invoices; download authorized receipt; update reminder preferences; request authorized resend; reconcile provider event through internal worker. Validate inputs and ownership server-side; rate-limit sensitive actions; use safe errors and log redaction.

Test with two distinct authenticated test owners, anonymous and trusted backend roles. Verify row-level isolation, invoice storage, payment/order IDs, RPC grants, Realtime subscriptions, tenant switching, privilege escalation and stale/revoked sessions. No client service-role key. Use authenticated test tokens without logging them.

**Acceptance:** all private operations enforce workspace ownership; valid test users exist; cross-tenant access denied; migrations validated without touching unrelated production systems.

## Section 10 — Reliability, observability and deployment readiness

- Record correlation identifiers, webhook acknowledgement latency, queue age, retry counts, activation duration, invoice generation and delivery outcome; redact PII/secrets. Alert on paid-but-not-active transactions, stuck queues and invalid signatures using existing monitoring.
- Reconciliation must be idempotent, recover after restart and never issue new charges. Test provider timeout, duplicate callback, failed PDF, notification outage, intermittent network and worker restart.
- Reuse CI workflows and verification scripts. Validate migration compatibility, build, lint, types, unit/integration/browser tests and release gate. Pin dependencies as appropriate. No bypassed required checks or historical CI evidence presented as current.
- Document rollout, rollback, feature flag if justified, database compatibility, and owner support process. Production deployment requires approval; record exact commit and deployed revision after authorized rollout.

**Acceptance:** reproducible tests and monitoring evidence; failures isolated; no release if unresolved P0/P1 or mandatory checks unverified.

## Section 11 — Test matrix and implementation acceptance

All rows start NOT RUN. Execute against the exact candidate SHA in isolated test mode. Record actual expected/observed, evidence link, environment, timestamp and result. Do not count a screenshot as a full E2E test.

| ID | Test scenario | Expected result |
|---|---|---|
| PAY-01 | Valid monthly payment | Verified paid; correct entitlement |
| PAY-02 | Valid annual payment | Verified paid; correct term and total |
| PAY-03 | Cancelled/failed checkout | No new entitlement; clear recovery |
| PAY-04 | Forged signature / altered amount | Reject; no activation |
| PAY-05 | Wrong currency/order/tenant | Reject; no disclosure |
| PAY-06 | Duplicate callback/webhook/concurrent workers | One activation, invoice and event |
| PAY-07 | Delayed/out-of-order webhook | Pending then correct canonical state |
| PAY-08 | Paid but activation initially fails | Retry/reconcile without new charge |
| SUB-01 | Early renewal and expiry boundary | Correct next term under policy |
| SUB-02 | Month-end, leap year, IST boundary | Correct dates and days |
| SUB-03 | Trial conversion, upgrade/downgrade | Existing policy enforced |
| SUB-04 | Cancel/refund/failed recurring charge | Correct state and entitlement |
| UI-01 | Verified payment redirect | NEXORA welcome with all fields |
| UI-02 | Refresh/back/relogin/multiple tabs | Persistent confirmation; no duplicate |
| UI-03 | Mobile/tablet/desktop/keyboard | No clipped UI; accessible actions |
| UI-04 | Existing owner CRM CTA | Correct workspace and saved website |
| INV-01 | Tax-inclusive invoice and discount | Correct total and tax snapshot |
| INV-02 | PDF/save/print/view | Correct artifact and authorization |
| INV-03 | Invoice worker failure/retry | Pending then one invoice |
| INV-04 | Refund/credit note | Ledger reconciles under policy |
| MSG-01 | Manual WhatsApp sharing | Explicit action; no private leakage |
| MSG-02 | Automated WhatsApp | Correct approved template; evidence |
| MSG-03 | Email receipt | Correct recipient; delivery evidence |
| MSG-04 | Realtime inbox | Authorized user receives update |
| MSG-05 | Provider outage/retry | No duplicate; failure visible |
| REN-01 | Reminder ON/OFF/channel changes | Persist and honor preference |
| REN-02 | Fake-clock scheduled reminders | Correct cadence, timezone, dedupe |
| REN-03 | Reminder OFF while queued | Suppress unsent optional reminders |
| REN-04 | Manual vs recurring purchase | No mandate or debit without consent |
| SEC-01 | Owner A accesses Owner B order/PDF | Deny |
| SEC-02 | Anonymous/revoked user/RPC access | Deny unauthorized operations |
| SEC-03 | Realtime and storage isolation | No cross-tenant leakage |
| OPS-01 | Restart/reconciliation | Recover durable state safely |
| OPS-02 | Build, lint, typecheck, CI release gate | Required checks executed successfully |

**Phase gate:** fix failures within authorized scope, rerun impacted and regression tests; if blocked, report exact reason and continue independent tests. Mandatory provider checks cannot be substituted by mocks for release certification.

## Section 12 — Independent full-application E2E audit (READ ONLY)

Start only after implementation handoff. Use independent reviewer/context where available; if not independent, disclose that limitation. Freeze exact candidate SHA and environment. Do not modify source, PR, migrations, production data, provider settings or deployment in this phase. Run non-mutating inspections and tests against disposable fixtures/test provider mode only; if no safe environment exists, mark BLOCKED. Audit discovers issues; fixes require a separate authorized implementation cycle followed by a new audit.

### Full regression scope (minimum 20 modules; enumerate actual routes/features from repository)
1. Authentication, OTP/OAuth, persistent session and logout.
2. Owner dashboard, role permissions and CRM.
3. Website creation/edit/draft/preview/publish and public website.
4. Customer app and marketplace discovery.
5. Booking, reschedule, cancellation, staff availability, slot history and pass.
6. Staff management and manual attendance (no biometric additions).
7. Expense management and reports.
8. Pricing, plans, trials, entitlement and subscription lifecycle.
9. Razorpay payment, webhooks, refunds and reconciliation.
10. Booking/subscription invoices, receipts and credit notes.
11. WhatsApp template, sender, consent and actual delivery.
12. Email delivery and retries.
13. In-app notifications, booking triggers and Realtime privacy.
14. Database schema, RLS, migrations, permissions and consistency.
15. APIs, Edge Functions, jobs, cron and failure recovery.
16. Mobile/tablet/desktop responsiveness and accessibility.
17. SEO, performance, broken routes and console/network errors.
18. Render health, deployed revision and existing domain configuration.
19. GitHub workflows, required checks, release gate and skipped/cancelled jobs.
20. Cross-tenant privacy, sensitive data handling and security regression.

For each module discover all actual pages, UI controls, API/RPC/Edge Function paths, tables, permissions and provider dependencies. Map them to executable tests; test normal, negative, boundary, concurrency, retry, role and responsive conditions as relevant. Record uncovered routes explicitly. Do not claim exhaustive coverage unless the inventory and evidence support it.

### Evidence and final report contract
Use unique issue IDs; distinguish confirmed bugs, suspected risks, blocked checks and enhancement requests. Severity P0 = critical financial/security/data loss or essential flow unavailable; P1 = major workflow failure; P2 = moderate defect; P3 = minor issue. Record repro steps, expected/actual, affected component, evidence, environment, SHA, status and owner recommendation. Compare prior issues against current evidence; mark FIXED only with implementation evidence and VERIFIED FIX only after independent passing reproduction/regression. Newly introduced issues are separate IDs.

| Metric | Required actual value |
|---|---|
| Baseline unique confirmed issues | Count or UNKNOWN |
| New unique confirmed issues | Count or UNKNOWN |
| Total unique confirmed issues | Baseline + newly discovered, deduplicated |
| Fixed issues | Count with implementation evidence |
| Independently verified fixes | Count, subset of fixed |
| Remaining / reopened issues | Count with IDs; include failed fix verification |
| Fixes awaiting verification | Fixed minus independently verified (excluding reopened if separately classified) |
| Test inventory total | Actual planned executable checks |
| PASS / FAIL / BLOCKED / SKIPPED / NOT RUN | Mutually exclusive counts summing to total |
| Failed tests | Exact IDs and sanitized evidence |
| Critical risks | Confirmed P0/P1 separately from suspected risks |
| Coverage | Executed checks / inventory; not product completion |
| Overall completion status | VERIFIED COMPLETE / NOT VERIFIED / BLOCKED / FAILED |

Keep issue lifecycle categories disjoint when calculating remaining counts; publish a reconciliation of counts and do not equate issue counts with failed tests. Use UNKNOWN where evidence is absent. Include exact blockers (permission, missing test environment, provider consent, secrets/config names only), one simple owner action per blocker if needed, and no false PASS. A green CI badge, existing database table, payment screenshot or accepted provider response alone is not end-to-end proof.

**Release verdict:** VERIFIED COMPLETE only if mandatory coverage is demonstrated, all required tests pass, no unresolved P0/P1, all required fixes independently verified, provider delivery and production parity evidence are available where required, and release policy satisfied. Otherwise explicitly state NOT VERIFIED/BLOCKED/FAILED and remaining scope. No automatic merge or deployment.

---

## Execution handoff

Give this PRD to the coding agent as one reference file. Execute one numbered section at a time. For Sections 02–11, implement and verify the section in the authorized branch; use Section 01 guardrails throughout. For Section 12, switch to independent read-only audit and generate the actual final report. Do not create new systems merely to satisfy this PRD.

**Current status (2026-12-26 UTC): NO-GO.** Repository-local implementation and offline validation extend through the recorded Sections 01–11, with the current Section 12 read-only evidence summary in `docs/testing/section-01-12-final-status.md` and the full report in `docs/audits/2026-12-26-release-readiness-final-audit.md`. PR #389 (open, unmerged) runs the hosted exact-SHA gates on head `924db29`: **all 17 reported checks pass** (one duplicate dashboard `Supabase Preview` line reports `skipping`), including Lint/typecheck/test/build, Full QA matrix, hosted PostgreSQL booking concurrency, a Supabase preview-database migration dry-run, the Release gate, and a three-engine (Chromium/Firefox/WebKit) browser job covering confirmation, responsive, interaction, SEO, 16-template booking and cross-browser routes. That closes the browser-engine, hosted-gate and PostgreSQL blockers, and the subscription parent migrations plus the owner Expense Management schema/entitlement are confirmed **applied and present** in production through read-only probes. Still NOT VERIFIED or BLOCKED: Razorpay Test Mode delivery, Resend delivery, WhatsApp approved-template delivery, two-owner Realtime/Storage runtime isolation with a revoked session, live Cloudflare hostname/revision proof, and the independent full-application audit. Provider credentials are configured (read-only digest inventory), so those runs need an authorized payer/recipient and a recorded runbook execution, not new keys. `20261221130000 salon_wa_hub` is now recorded in the observed ledger; the four migrations marked `pending_owner_review` remain applied-but-unattested and require explicit owner sign-off (fields and hash recipe in the runbooks). Fixture/mock checks are not provider or production certification. There is no authoritative deduplicated issue baseline or independent reviewer, so issue totals and P0–P3 status are UNKNOWN. Exact 30-day-versus-calendar-month treatment, plan-change/refund rules, post-expiry grace and reminder/channel policy remain subject to existing policy and approval. No merge, migration application, provider delivery or deployment has occurred.
