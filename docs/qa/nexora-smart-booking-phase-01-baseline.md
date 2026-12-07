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
