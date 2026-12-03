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
