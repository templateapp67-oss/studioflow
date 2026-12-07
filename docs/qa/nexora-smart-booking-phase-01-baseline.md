# Smart booking confirmation — Phase 01 baseline

Status: IMPLEMENTATION IN PROGRESS / gate not passed. Baseline commit 506d007f1c480e1a3a820ec18c29cd83a9d489b0. Receipt-coverage tranche committed to this draft PR; production migration remains owner-review pending. No production changes.

## CI evidence
- Production run 47777029977: required Linux lint/typecheck/test/build, Windows build, offline SQL migration validation, disposable PostgreSQL concurrency, remote dry-run and 16-template browser tests succeeded; production migration apply skipped.
- Render Preview CI 47777029978: Bun frozen lockfile, npm test, offline publish and exact-commit browser/16-template checks succeeded.
- Security scans 47777029837: Semgrep and Gitleaks succeeded.
- Dependency audit 47777029873: succeeded.
- These are historical baseline results, not new feature tests. Both bun.lock and package-lock.json exist; Render uses Bun 1.4.5 and npm test; required CI uses npm locked dependencies.

## Source map
- src/components/customer/BookingFlow.tsx: public branches, dated slots, specialists, demo RPCs, marketplace/branch/android/coupon booking RPCs; prepareWebCheckout carries email and WhatsApp consent. Legacy QR create/reconcile now persists the signed-in customer's optional receipt email and WhatsApp opt-in through a customer-owned RPC; WhatsApp consent now defaults OFF.
- src/components/customer/model.ts: booking UUID/status/branch/starts_at/ends_at/financial columns and payload.
- src/components/customer/Appointments.tsx and src/components/CustomerApp.tsx: existing authenticated booking list, cancellation/reschedule, realtime refresh. src/types.ts Appointment; BookingReceiptActions.tsx and src/lib/platformPayments.ts provide receipt and Razorpay checkout/reconciliation.
- supabase/functions/studioflow-payments/index.ts: create, verify, reconcile, webhook and workerTick; studioflow_settle_payment_capture and studioflow_settle_payment_link_capture; refund worker and marketplace accounting. nexora-mobile-qr/index.ts also settles through studioflow_settle_payment_capture.
- 20261127143000_studioflow_web_checkout_receipts.sql and 20261128120000_studioflow_web_checkout_advance_deposit.sql: studioflow_booking_receipts primary key (booking_id,channel), RLS enabled and browser roles revoked; service role only; existing BEFORE UPDATE pending -> confirmed trigger is conditioned on web_checkout_method and queues web receipt jobs. New 20261207120000_studioflow_booking_confirmation_coverage.sql adds a customer-owned receipt-preference RPC, AFTER-trigger coverage for confirmed non-web bookings, retry diagnostics, and stale ambiguous WhatsApp-send review. The new migration is explicitly recorded in release-pending-migrations.json as pending owner approval; it has NOT been applied to production.
- 20261122065342_branch_scope_private_booking_guards.sql: authenticated booking and customer ownership on reschedule; pending 15-minute hold, actual starts_at/ends_at, advisory locks; 20261121120000_domain_tables_fail_closed_rls.sql: booking staff insert/update branch-scope policies.
- 20261128195000_studioflow_payment_attempts_refund_ledger.sql: service-only attempts/refund events and claim RPCs; 20261129120000_studioflow_payment_worker_schedule.sql: service-only private worker, cron every minute.

## Confirmation path matrix (source trace, not new E2E)
| Path | Existing entry | Remaining verification |
|---|---|---|
| Online | prepareWebCheckout / create / verify / reconcile / capture RPC | latest settlement definition and all trigger ordering |
| QR | nexora-mobile-qr / settle capture RPC | receipt preference is now saved before create/reconcile; confirmation outbox is covered by the new non-web AFTER trigger after migration approval/apply |
| Payment link | settle_payment_link_capture | non-web confirmation outbox will cover the confirmed booking; existing payment-success WhatsApp remains separate |
| Venue | prepare_web_checkout | latest definition and guard |
| Free/coupon | branch/aura/general coupon RPCs | web-checkout zero-coupon confirmation is covered by legacy web trigger; other non-web confirmed bookings by new trigger |
| Demo | separate demo RPCs/table | exclusion from new pass/notifications |
| Owner/reschedule | existing booking staff policies and customer reschedule RPC | confirmed non-web state changes are covered; full owner/staff action and reschedule audit remains open |

## Provider readiness
- studioflow-payments/booking-receipts.ts: Resend and Meta Graph transports, recipient allowlists, provider acceptance IDs and idempotency. Current tranche validates malformed/missing fields, moves unconfigured or disallowed recipients to review (instead of futile retries), bounds retry handling, isolates each claimed job, and records last_attempt_at / accepted_at / last_error_code. WhatsApp timeouts/ambiguous 5xx are not automatically re-sent; stale sending WhatsApp rows are moved to review because Meta offers no client idempotency key.
- _shared/resendEmail.ts, studioflow-booking-emails, studioflow-email-retry, resend-webhook: existing separate durable email bookkeeping, suppressions, claims, retry and signed provider event handler. Deduplicate across these existing paths before expanding delivery.
- nexora-whatsapp-webhook: salon-owned sender connection, vault key/token handling, 24h session checks and message logs; not proof of platform template approval.
- Environment names: WHATSAPP_API_TOKEN, BOOKING_WHATSAPP_PHONE_NUMBER_ID, BOOKING_WHATSAPP_GRAPH_VERSION, BOOKING_WHATSAPP_TEMPLATE, BOOKING_WHATSAPP_TEMPLATE_LANGUAGE, BOOKING_TEST_WHATSAPP_RECIPIENTS, EMAIL_API_KEY (legacy fallback), RESEND_API_KEY, RESEND_FROM_EMAIL, RESEND_REPLY_TO, RESEND_WEBHOOK_SECRET, EMAIL_RETRY_WORKER_TOKEN, BOOKING_ADMIN_EMAIL, BOOKING_TEST_EMAIL_RECIPIENTS, BOOKING_RAZORPAY_MODE. Actual values, sender readiness, approved template and delivery not verified. No secrets read or changed.

## Remaining end-to-end gaps — explicitly not closed by this tranche
- **Tenant owner email routing:** the current `admin_email` receipt worker sends to the single `BOOKING_ADMIN_EMAIL` environment value. That is not evidence of per-salon owner delivery. The owner push/in-app notification pipeline is separate and must be audited against tenant ownership and assigned branch before claiming the salon owner is alerted.
- **Provider delivery state:** this worker records Resend API acceptance (`accepted` and provider message ID), not final delivery. The existing signed Resend webhook processes the separate `studioflow_transactional_email_outbox`; it has not been wired to update `studioflow_booking_receipts`. Bounces, complaints and delivered status for these booking receipts therefore remain unverified.
- **Reminders and lifecycle notices:** the new trigger covers confirmation only. Reminder scheduling, cancellation/refund notices, reschedule-change notices, no-show follow-ups and their consent/preferences need a separate event map and must not be conflated with a booking-confirmation receipt.
- **Historical bookings:** no bulk backfill/re-send is included. This avoids unexpectedly emailing or WhatsApp-messaging people with old confirmed bookings. Any recovery campaign must use an explicit, reviewed date/status/consent filter and idempotency plan.
- **Tenant/provider readiness:** no production secrets were read, no sender or approved Meta template was verified, no real Resend/Meta call was made, and no actual recipient delivery is claimed.
- **Runtime scope:** current database proof is offline PGlite and CI only. The PR has not verified the migration against the live Supabase catalog, nor confirmed production Vercel/Edge Function deployment and browser checkout with real configured providers.

## Gate and limitations
Tree lists 269 migration files. Targeted booking, QR, payment-link, push-preference and mail-worker paths were traced; the complete owner/staff action map, reminder scheduler, all alternate confirmation paths and end-to-end RLS audit remain open. Regression tests were added for accepted Resend delivery, malformed queue payloads, non-allowlisted test recipients, ambiguous WhatsApp timeout isolation, and retryable 429 handling; CI is the required execution evidence. No real provider delivery has been exercised. Phase 01 gate remains open, Phase 02 is not declared complete, PR stays draft, and no production migration/deploy or secret change is authorized.

## Phase 01 follow-up — source audit at 085598b55d33081808370214bf7c70d43c41a972

| Surface | Inspected source and evidence | Finding |
|---|---|---|
| Template modal | src/components/BookingModal.tsx: 351–357, 678–717, 1576 | Single/multi-service, mens and branch slot RPCs, manual confirmation/reminder email and receipt UI; coordinate manual and automatic sends. |
| Customer account | src/components/CustomerBookings.tsx: 19–79; src/components/CustomerApp.tsx: 46–61,98 | Customer-ID filtered records, cancellation RPC, email actions, tab=bookings and realtime refresh; booking-specific authenticated deep link not yet implemented. |
| Customer details | src/components/customer/Appointments.tsx: 11–62; bookingExports.ts; BookingReceiptActions.tsx | Existing calendar and receipt export, reschedule RPC; reminder filter erroneously treated IST as UTC and invented 09:00 when time absent. This tranche corrects the filter and adds boundary tests. |
| Owner | src/components/SaaSDashboard.tsx: 135–136,212,465; SalonBookingsDialog.tsx | Existing appointment calendar and status/email actions; owner path must preserve existing authorization. |
| Initial booking RLS | 20261010012441_studioflow_secure_workspace_backend.sql: 21–42 | Authenticated owner/customer select policy. 20261121120000_domain_tables_fail_closed_rls.sql adds branch-scoped staff writes/inserts; do not broaden grants. |
| Android/mobile | 20261015150903_studioflow_native_customer_app.sql: 134,180–187,196–197; 20261122065342_branch_scope_private_booking_guards.sql | Existing booking RPC, customer request deduplication, push queue and reschedule ownership. |
| Web advance / venue / zero coupon | 20261128120000_studioflow_web_checkout_advance_deposit.sql: 115–196,285–371 | BEFORE UPDATE confirmation verifies captured 25% advance, or zero coupon / venue; queues existing receipt channels atomically. This supersedes original full-payment trigger body. |
| Capture / QR | 20261203092000_studioflow_capture_time_settlement.sql: 16–117; nexora-mobile-qr/index.ts | Service-only settlement locks order and booking, verifies amount and hold at capture time, checks conflicts, marks refund_required instead of confirming invalid reservations. |
| Payment link | 20261203091000_studioflow_payment_link_capture_recovery.sql: 15–156 | Service-only link settlement and confirmation; existing WhatsApp-origin receipt path must be deduplicated. |
| Marketplace | 20261204125000_nexora_marketplace_checkout_origin.sql: 14–88 | Authenticated marketplace reservation; service-only attribution; do not change commercial logic. |
| Cancellation | 20261203090000_studioflow_cancellation_refund_queue.sql: 15–108 | Owner/customer/staff guards, captured refund queuing and status transition; no new refund system. |
| Reminder worker | 20261024030349_studioflow_customer_engagement.sql: 99–106; 20261024030527_studioflow_reminder_subscription_account_scope.sql | Existing cron dispatches web push at 60/1440 minutes; subscription/customer scope and confirmed status checked. Not evidence of automatic reminder email/WhatsApp. |
| Email delivery | 20261127140000_studioflow_resend_transactional_email.sql: 8,42,54,304,429–452 | Separate transactional outbox, webhook events, suppressions, service-only event RPC; receipt acceptance still not linked to final delivery. |
| Retention | 20261201121000_studioflow_customer_retention_automation.sql | Separate retention scheduler and delivery ledger; do not repurpose as appointment confirmation queue. |

### Provider / production observations (operator supplied, not independently queried)
- Tawk.to WhatsApp Business connection shown connected; six Utility templates submitted, last observed In Review. Workflow action exists; signed trigger contract and delivery remain unverified.
- Resend domain verified, OTPs delivered, signed webhook replay returned HTTP 200 after operator configured RESEND_WEBHOOK_SECRET. This does not prove a booking receipt was delivered.
- Operator SQL showed three receipt jobs (admin_email, customer_email, whatsapp), seven attempts each, no accepted provider IDs. Cron jobs 6 and 8 succeeded. BOOKING_ADMIN_EMAIL subsequently configured. Latest retry result unknown.
- Connected production SQL API rejected access on both available account links; no production mutations performed by assistant.

### Reproducible feature baseline
GitHub Actions CI run 47808835258 on 085598b: Linux lint/typecheck/test/build plus built Customer App and 16 template flows, disposable PostgreSQL concurrency, Windows build and offline SQL migration validation all succeeded. npm test includes lint, lint:edge, build, run-all-verifications and bookingReceipts.test.ts. Render Bun run 47808835269, security 47808835185, dependency 47808835225, Render preview 47808835305, Supabase Preview 47808835275 and Jaipur CI 47808835238 succeeded at workflow level. Hosted preview and main-only live steps are not claimed as executed. New reminder regression requires fresh CI after this commit.

Phase gate remains PARTIAL: concrete mapping and baseline expanded; exhaustive migration inventory/owner path verification and current production catalog are not independently verified. No Phase 02 or provider live-delivery PASS claimed. No new migration in this follow-up; existing pending coverage migration remains unapproved.

## PR check applicability audit — 3f7580cb

- CI run 47819360337: all four jobs passed, including loopback built Customer App and 16 template flows, disposable PostgreSQL concurrency, offline SQL migration validation, Windows build.
- Supabase Preview run 47819360313, job 146629574635: availability step succeeded; five subsequent hosted/source steps skipped. Same-repository guard passed. No path or draft restriction; PR types opened/synchronize/reopened (ready_for_review added in this follow-up). The exact availability branch is not established by step conclusions alone. Hosted config can be disabled, missing, malformed, or target an excluded project.
- Change: setup, npm ci and source contract verification now run even with hosted preview disabled. Hosted CLI and remote dry-run remain conditional. An explicitly enabled but incomplete/invalid/excluded configuration fails instead of appearing green. No secret value read or changed.
- To enable hosted validation: GitHub Settings > Secrets and variables > Actions: repository variable SUPABASE_PREVIEW_ENABLED=true; secrets SUPABASE_PREVIEW_PROJECT_REF, SUPABASE_PREVIEW_ACCESS_TOKEN, SUPABASE_PREVIEW_DB_PASSWORD for an isolated non-production database. Never use production ref zilwgiuiygqqardzutxi or excluded ref ckgrgnokgxgjxzfeoigg. Re-run the workflow after configuration. Do not enable until all credentials are ready.
- Render Preview CI run 47819360379: regression job 146629575486 passed; live job 146632454172 skipped intentionally because it requires a main push and verifies the exact deployed commit on nexorasalon.online. No path/draft guard. Do not remove the production-only condition. Existing required CI loopback browser test already verifies the PR build without production deployment; an independent hosted Render preview would require isolated infrastructure and exact-commit routing.
- Both workflows use cancel-in-progress concurrency; observed runs completed, not cancelled. No production deployment, migration or merge performed. Hosted dry-run and production live audit cannot be reported as passed based on this change.

## Supabase Preview offline fallback (supersedes prior fail-on-missing-credentials decision)
Operator selected offline validation rather than creating another project. Run 47827292234/job 146656788047 confirmed the repository variable was true but all three hosted secrets were unavailable. Missing hosted credentials now select offline mode even when the variable is true. No new project, token or password is required. Explicit complete but malformed/excluded hosted project configuration still fails closed. The two known excluded references remain blocked. No credential values are logged.
Every eligible run installs locked dependencies and executes existing migration ledger, SQL application, PGlite/UI integration, database unit, domain RLS and cross-tenant BOLA, payment/receipt, notification preference, email security, WhatsApp contract, Edge type/source, and workflow contract tests. No continue-on-error or fake success. The success summary is written only after required offline steps pass. Optional CLI/hosted dry-run remains conditional; its skip is not evidence of hosted verification. Existing disposable PostgreSQL concurrency and 16-template loopback browser checks remain required in CI. Production-only Render check remains unchanged.
New workflow execution evidence is pending at commit time. This does not complete the Phase 01 live database/provider verification gate.

## Consolidation into PR #285
Owner instruction supersedes earlier branch choice: carry existing booking work from PR #284 head 8450176f75f2f95c9367a9b6dcfebc2d23ee83c2 into invoice PR #285 without merging either PR. Pre-consolidation invoice head fc3c6944c8173facff3a5209d924f813100e3305: all six workflows passed; CI run 47833938089 includes 16-template browser, disposable PostgreSQL concurrency, offline SQL. Preserve invoice worker dispatch and all four pending invoice migrations, plus the booking coverage migration. Combined CI must pass separately. Original Phase 00 guide not recovered; no full acceptance claim. Phase 01 live catalog/provider delivery and exhaustive RLS acceptance remain unverified. No production action authorized.
