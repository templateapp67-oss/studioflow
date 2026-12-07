# Smart booking confirmation — Phase 01 baseline

Status: PARTIAL / gate not passed. Baseline commit 506d007f1c480e1a3a820ec18c29cd83a9d489b0. GitHub API only. No production changes.

## CI evidence
- Production run 47777029977: required Linux lint/typecheck/test/build, Windows build, offline SQL migration validation, disposable PostgreSQL concurrency, remote dry-run and 16-template browser tests succeeded; production migration apply skipped.
- Render Preview CI 47777029978: Bun frozen lockfile, npm test, offline publish and exact-commit browser/16-template checks succeeded.
- Security scans 47777029837: Semgrep and Gitleaks succeeded.
- Dependency audit 47777029873: succeeded.
- These are historical baseline results, not new feature tests. Both bun.lock and package-lock.json exist; Render uses Bun 1.4.5 and npm test; required CI uses npm locked dependencies.

## Source map
- src/components/customer/BookingFlow.tsx: public branches, dated slots, specialists, demo RPCs, marketplace/branch/android/coupon booking RPCs; prepareWebCheckout carries email and WhatsApp consent.
- src/components/customer/model.ts: booking UUID/status/branch/starts_at/ends_at/financial columns and payload.
- src/components/customer/Appointments.tsx and src/components/CustomerApp.tsx: existing authenticated booking list, cancellation/reschedule, realtime refresh. src/types.ts Appointment; BookingReceiptActions.tsx and src/lib/platformPayments.ts provide receipt and Razorpay checkout/reconciliation.
- supabase/functions/studioflow-payments/index.ts: create, verify, reconcile, webhook and workerTick; studioflow_settle_payment_capture and studioflow_settle_payment_link_capture; refund worker and marketplace accounting. nexora-mobile-qr/index.ts also settles through studioflow_settle_payment_capture.
- 20261127143000_studioflow_web_checkout_receipts.sql: studioflow_booking_receipts primary key (booking_id,channel), RLS enabled and browser roles revoked; service role select/update; existing BEFORE UPDATE pending -> confirmed trigger conditioned on web checkout method; consent gates WhatsApp; existing claim RPC uses SKIP LOCKED. Later migrations may supersede definitions; do not edit historical migration.
- 20261122065342_branch_scope_private_booking_guards.sql: authenticated booking and customer ownership on reschedule; pending 15-minute hold, actual starts_at/ends_at, advisory locks; 20261121120000_domain_tables_fail_closed_rls.sql: booking staff insert/update branch-scope policies.
- 20261128195000_studioflow_payment_attempts_refund_ledger.sql: service-only attempts/refund events and claim RPCs; 20261129120000_studioflow_payment_worker_schedule.sql: service-only private worker, cron every minute.

## Confirmation path matrix (source trace, not new E2E)
| Path | Existing entry | Remaining verification |
|---|---|---|
| Online | prepareWebCheckout / create / verify / reconcile / capture RPC | latest settlement definition and all trigger ordering |
| QR | nexora-mobile-qr / settle capture RPC | latest settlement and conflict behavior |
| Payment link | settle_payment_link_capture | deduplication with salon WhatsApp receipt |
| Venue | prepare_web_checkout | latest definition and guard |
| Free/coupon | branch/aura/general coupon RPCs | insert-confirmed paths and outbox coverage |
| Demo | separate demo RPCs/table | exclusion from new pass/notifications |
| Owner/reschedule | existing booking staff policies and customer reschedule RPC | all owner paths and authoritative revision rules |

## Provider readiness
- studioflow-payments/booking-receipts.ts: real Graph template API and Resend transport, customer/admin email and WhatsApp channels, test allowlists, accepted provider IDs, ambiguous WhatsApp sends marked review. Reuse queue rather than create parallel system.
- _shared/resendEmail.ts, studioflow-booking-emails, studioflow-email-retry, resend-webhook: existing separate durable email bookkeeping, suppressions, claims, retry and signed provider event handler. Deduplicate across these existing paths before expanding delivery.
- nexora-whatsapp-webhook: salon-owned sender connection, vault key/token handling, 24h session checks and message logs; not proof of platform template approval.
- Environment names: WHATSAPP_API_TOKEN, BOOKING_WHATSAPP_PHONE_NUMBER_ID, BOOKING_WHATSAPP_GRAPH_VERSION, BOOKING_WHATSAPP_TEMPLATE, BOOKING_WHATSAPP_TEMPLATE_LANGUAGE, BOOKING_TEST_WHATSAPP_RECIPIENTS, EMAIL_API_KEY (legacy fallback), RESEND_API_KEY, RESEND_FROM_EMAIL, RESEND_REPLY_TO, RESEND_WEBHOOK_SECRET, EMAIL_RETRY_WORKER_TOKEN, BOOKING_ADMIN_EMAIL, BOOKING_TEST_EMAIL_RECIPIENTS, BOOKING_RAZORPAY_MODE. Actual values, sender readiness, approved template and delivery not verified. No secrets read or changed.

## Gate and limitations
Tree lists 269 migration files; targeted source/migration review completed, exhaustive migration body scan was interrupted by API tool-call limit. Latest overriding definitions, complete owner/notification/reminder map and RLS audit remain open. No fresh tests run, no application code changed, no delivery verified. Phase 02 must not be marked started until Phase 01 gate is supported. This report is a tracking artifact, not implementation completion. No merge or production deploy authorized.
