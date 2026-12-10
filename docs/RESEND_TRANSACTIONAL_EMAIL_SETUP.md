# Nexora transactional email rollout

The Resend integration and Supabase Auth Send Email Hook are checked into the StudioFlow repository. The instructions below record the original rollout sequence; re-check the live project before changing any setting or repeating a setup step.

**Live recheck — 30 November 2026:** Resend reports mail.nexorasalon.online as **verified** with sending enabled; Supabase reports studioflow-auth-email-hook **ACTIVE v17**; its auth logs show 21 run_hook events in the inspected rolling 24-hour window; and Resend lists four delivered NEXORA verification emails. Eight earlier Resend sends returned 403 because the domain was then unverified. Later requests returned 200 after verification. The four delivered events confirm provider-side delivery for those messages, not successful OTP entry or per-template browser testing. No live Auth configuration, SQL, Edge Function or production data was changed in this review.

The signup form submits and resends its code through Supabase Auth; Supabase's Send Email Hook sends the message through Resend. All 16 templates share this central auth path. Mobile SMS verification uses a separately configured SMS provider.

## target Supabase project

Use the existing NEXORA application backend:

- Project ref: `zilwgiuiygqqardzutxi`
- Edge Function base: `https://zilwgiuiygqqardzutxi.supabase.co/functions/v1`
- Application project URL: https://zilwgiuiygqqardzutxi.supabase.co. The existing application already uses this project's publishable key. Do not change the application's project URL or expose service-role credentials in browser builds.

## 1. Sending domain DNS

A dedicated Resend sending subdomain has been created:

- Domain: `mail.nexorasalon.online`
- Resend region: `ap-northeast-1`
- Current status (rechecked 30 Nov 2026): **verified**; Resend reports sending enabled.
- Sending enabled; receiving disabled; open/click tracking disabled.

Add these records at the DNS provider managing `nexorasalon.online`. Use DNS-only records (no Cloudflare proxy/CDN).

| Type | Host / Name | Value / Target | Priority | TTL |
|---|---|---|---:|---|
| TXT | `resend._domainkey.mail` | `p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC7NMomu9jouNfg7ntzGbHRngHfgk470/AMrIdvrYx0/TdnrCBwqdfnl7jxviDxPT0zekZ4nLqViRrBFWq+5xNJAfUd/xPpGL1UtUauWbxziJr7nO4cScIvWCY3yuR4tsLHyTXBjXp3HqtO6kf4kx+hOUmWQK6SMGbRSzm1mBgAAQIDAQAB` | — | Auto |
| MX | `send.mail` | `feedback-smtp.ap-northeast-1.amazonses.com` | 10 | 60 |
| TXT | `send.mail` | `v=spf1 include:amazonses.com ~all` | — | 60 |
| CNAME | `rsend.mail` | `send.forge.rmta.net` | — | 60 |

If the DNS dashboard automatically appends `.nexorasalon.online`, enter the host part only (for example `resend._domainkey.mail`), not the full name. If an SPF TXT record already exists at `send.mail`, merge the mechanisms into the existing SPF record; do not create a second SPF TXT record. If an MX record already exists at `send.mail`, stop and check before replacing it.

After adding records, tell the implementer they are in place. The Resend domain must be verified before live sending. Do not change the root domain's existing mail records.

Recommended sender after verification:

`NEXORA SalonOS <notifications@mail.nexorasalon.online>`

Use a monitored reply-to inbox. Do not use a made-up or unmonitored support address.

## 2. Apply the SQL migration

In Supabase Dashboard, open **NEW FINAL TEMLETE APP** (project ref above) → SQL Editor → New query. Run the complete migration:

`supabase/migrations/20261127140000_studioflow_resend_transactional_email.sql`

The same file is in this branch:

`https://github.com/templateapp67-oss/studioflow/blob/feat/nexora-resend-transactional-email/supabase/migrations/20261127140000_studioflow_resend_transactional_email.sql`

This is the user's correct configured project. Do not run the migration until the existing production migration history and deployment plan have been checked and the user approves the change. The migration creates the transactional email outbox, delivery-event ledger, suppression table and service-role-only RPCs. It does not change booking states, payment balances, Razorpay tables or production data.

After running it, report the SQL Editor result. Do not run a partial copy.

## 3. Add Edge Function secrets in NEW FINAL TEMLETE APP

In Supabase Dashboard → **NEW FINAL TEMLETE APP** → Project Settings → Edge Functions → Secrets, add the following values:

| Secret | Value |
|---|---|
| `RESEND_API_KEY` | A Resend API key with sending permission restricted to `mail.nexorasalon.online` |
| `RESEND_FROM_EMAIL` | `NEXORA SalonOS <notifications@mail.nexorasalon.online>` |
| `RESEND_REPLY_TO` | A real, monitored customer-support email address |
| `APP_BASE_URL` | `https://nexorasalon.online` |
| `EMAIL_RETRY_WORKER_TOKEN` | A newly generated random secret, at least 32 random bytes |

Do not paste API keys or signing secrets into this chat, GitHub, SQL, frontend `VITE_*` variables, or screenshots. Add them directly in the Supabase Dashboard.

Supabase normally provides `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Keep the service-role key server-only. Do not replace, rotate, or copy the existing production Razorpay credentials. The payment function update must retain the current live Razorpay configuration; a separate test environment must use its own test credentials.

Two more secrets are added only after their respective hooks are created:

- `RESEND_WEBHOOK_SECRET`: the signing secret returned by the new Resend webhook.
- `SEND_EMAIL_HOOK_SECRET`: the separate signing secret generated by the Supabase Auth Send Email Hook. This is **not** the Resend webhook secret.

## 4. Supabase Auth OTP settings

The code keeps Supabase Auth as the identity authority. It does not create a parallel OTP table or mint login sessions itself.

In the approved target Supabase project → Authentication → Providers → Email:

- Keep email provider enabled.
- Set Email OTP Expiration to **600 seconds (10 minutes)**.
- Keep email confirmation enabled for signup.
- Review the provider's OTP/email request rate limits.

After the Auth Hook function is deployed, go to Authentication → Hooks → Send Email Hook. Configure the HTTPS hook URL on the same target project:

`https://<project-ref>.supabase.co/functions/v1/studioflow-auth-email-hook`

Generate the hook secret in Supabase, then save that exact value as `SEND_EMAIL_HOOK_SECRET` in Edge Function secrets. Enable the hook only after the function is deployed and the secret is present. The function handles signup OTP, magic-link, recovery, invite, email-change and security-notification actions. The handler uses a shared four-second send deadline. Supabase owns the OTP expiration setting.

Run `node scripts/verify-resend-auth-email-hook.mjs` for the repository check. In hosted staging, verify signup, wrong-code rejection, resend, valid confirmation and representative existing recovery flows before enabling the production hook.

## 5. Resend webhook on the target project

After `resend-webhook` has been deployed, create a **separate new webhook** in Resend for the new transactional-email handler. Leave the existing endpoint unchanged during rollout.

Webhook endpoint:

`https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/resend-webhook`

Subscribe to exactly:

- `email.delivered`
- `email.bounced`
- `email.failed`
- `email.complained`

Copy the new webhook's signing secret into the target Supabase secret `RESEND_WEBHOOK_SECRET`. The existing production webhook currently points to `https://nexorasalon.online/` and subscribes only to `email.delivered`; leave it unchanged until the new endpoint is verified and the owner approves the production cutover.

## Deployment safety for the existing live project

The target project is active and already serves the application. It currently has active functions named `studioflow-booking-emails` (version 7) and `studioflow-payments` (version 91).

Deploying a function with either existing name replaces the live version immediately. Therefore:

- Do not deploy either modified function until the owner explicitly approves the production cutover.
- Deploy the new uniquely named functions only after their secrets and SQL objects are ready, and only with approval.
- Preserve the existing Razorpay credentials, WhatsApp integrations, payment webhooks, booking records and current email behavior until the cutover is approved.
- The source changes are on the feature branch only; no merge or live deployment has occurred.

Production migration history was subsequently reconciled through `20261204150300`. The subscription-success flow has two ordered, owner-review-pending migrations: `20261204151000_studioflow_subscription_success_email.sql`, then `20261204152000_studioflow_subscription_payment_success_email.sql`. Re-run the protected remote migration dry-run and confirm both appear only as pending, in that order, immediately before any approved apply. Neither migration is applied by this code change.

## 6. Retry schedule

The retry function drains both the regular transactional-email outbox and the subscription payment-success queue (including invoice-pending jobs). Subscription jobs call the internal `studioflow-subscriptions` retry action using the same worker token. The retry function is protected by `EMAIL_RETRY_WORKER_TOKEN` in the `x-email-worker-token` header. After the required SQL migration and both updated Edge Functions are deployed, configure a Supabase scheduled Edge Function invocation every 5 minutes:

- Method: POST
- URL: `https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-email-retry`
- Header: `x-email-worker-token: <the same EMAIL_RETRY_WORKER_TOKEN>`
- Body: `{}`

The live project reviews on 4 December and 8 December 2026 found no active `studioflow-email-retry` cron job in `cron.job`; the 8 December read-only recheck confirmed that only `studioflow-payment-worker` is scheduled. The Edge Function being ACTIVE does not create a schedule. Add and verify this five-minute schedule before relying on automatic invoice/email retries. Keep the worker token in Supabase secrets only; never add it to Vercel public environment variables or browser code. As of PR #290 the schedule is also codified declaratively in pending migration `20261208170000_studioflow_email_retry_schedule.sql` (Vault-gated dispatch, no-op until the owner adds the `studioflow_email_retry_worker` Vault secret) — see the gaps analysis in the Phase 05 live record.

Do not expose this token in browser code. Deploy the retry function with JWT verification disabled only because it authenticates using this independent server-only token.

## 7. Verification plan

Because this is the live application project, do not create test bookings or trigger real payment attempts until the owner approves a controlled test window. Validate templates, webhook signatures, idempotency and retry logic locally first; then perform controlled live-project checks using an owner-approved test account and no customer-impacting payment.

1. Booking confirmation for an ordinary salon appointment.
2. Booking confirmation for home service (address and instructions).
3. Razorpay test-mode deposit payment; receipt only after the payment is captured and booking is settled.
4. Supabase Auth signup: six-digit OTP, expiry after 10 minutes, wrong-code rejection, resend and valid verification.
5. Resend webhook: delivered, hard bounce, failed, complaint, invalid signature and duplicate event replay.
6. Retry worker: temporary send failure is retried with the same idempotency key; hard bounce/complaint address is not sent again.
7. Booking and payment remain complete if email delivery fails.
8. Tenant ownership checks still prevent one salon/customer from sending another tenant's booking email.

The current payment schema supports the existing booking advance/payment order. It does not provide a multi-payment split ledger for a booking; the receipt will report the actual recorded amount paid and remaining balance rather than invent split/payout data.

## 8. Production cutover

The configured project `zilwgiuiygqqardzutxi` is the live application project. The SQL migration and deployment will affect it. Do not merge, apply the SQL, replace an active Edge Function, enable the Auth hook, or change webhooks until the owner explicitly approves the production cutover. Preserve existing data, payment credentials, WhatsApp integrations and active functions.


## 9. Stacked PR merge order

The subscription payment-success implementation is stacked on StudioFlow PR #266 (post-payment plan confirmation and the first ordered SQL migration). Merge PR #266 into `main` first. Only then synchronize/rebase this branch onto the updated `main`, rerun the full required CI and Preview checks, and merge this email/retry layer second. Do not merge this PR ahead of #266. Both SQL migrations remain pending owner approval and must be applied in timestamp order only after the production remote-history dry-run.


## Phase 05 — automatic booking confirmation email

Confirmed bookings now send their customer confirmation automatically through the
same transactional email outbox this document describes — no new secrets and no
new sender:

- **Transport:** `sendTransactionalEmail` in `supabase/functions/_shared/resendEmail.ts`,
  called by the `customer_email` branch of `studioflow-payments/booking-receipts.ts`
  (receipt rows drained by the existing `studioflow-payment-worker` cron). The
  separate `studioflow-email-retry` function drains failed transactional outbox
  sends and subscription email jobs; it is not invoked by the payment worker.
- **Kind / event key:** `booking_confirmation` / `booking-confirmation:<booking uuid>`.
  The browser-triggered send in `studioflow-booking-emails` uses the same event key,
  so whichever reaches the outbox first wins and the other observes the stored
  outcome instead of re-sending. The `Idempotency-Key` header is
  `nexora/booking-confirmation:<booking uuid>`.
- **Secrets:** the payment function uses the existing `RESEND_API_KEY`,
  `RESEND_FROM_EMAIL` (`NEXORA SalonOS <notifications@mail.nexorasalon.online>`,
  unchanged) and `APP_BASE_URL` for the manage-booking link. The separate retry
  function additionally requires `EMAIL_RETRY_WORKER_TOKEN`; its five-minute
  schedule must be configured independently as described in §6.
- **SQL:** `20261208040000_studioflow_auto_booking_confirmation_email.sql` adds the
  non-web enqueue trigger and the receipts `skip_reason`/`skipped` state.
  **Applied state (observed 8 Dec 2026):** the read-only live recheck below found
  `20261208040000` — and, after it in timestamp order, `20261208160000` and
  `20261208160100` — already present in the production project's
  `supabase_migrations.schema_migrations`, with their objects live (see the
  live-verification record). They are therefore recorded as applied in
  `docs/integrations/restored-supabase-history.json`
  (`post_export_applied_versions`) and `release-pending-migrations.json` no
  longer lists them. This reconciles the ledger: Production run 48123195431
  failed its remote-history step precisely because the ledger still called
  these remotely-applied versions pending. Future migrations still require
  the protected remote-history dry-run and explicit owner approval before
  any apply, in timestamp order.
- **Offline proof:** `node scripts/verify-booking-confirmation-email.mjs` (template
  unit suite + PGlite dispatch: happy path, duplicate suppression, provider-outage
  retry, lost-enqueue reconciliation, every skip reason, webhook lifecycle →
  suppression, migration double-apply idempotency) and the reworked
  `node scripts/verify-web-booking-receipts.mjs`. These are deterministic and
  fully mocked — `fetch` is replaced with a fixture and no secret is read, so
  `npm test` never touches `api.resend.com` and never needs a real key.

### Live verification checklist (target Supabase project only)

Nothing below can run in the offline sandbox; each step needs the target
project's own secrets, entered only through the Supabase Dashboard (never in
this repository, chat, SQL, or `VITE_*` variables). Status tags below are from
the **8 December 2026 read-only recheck** recorded after this list; steps
marked pending still need the owner (dashboard credentials, a controlled
test window, or a Resend-dashboard check) and must not be read as done.

1. ~~Run the protected remote-history dry-run and confirm
   `20261208040000_studioflow_auto_booking_confirmation_email.sql` is the single
   pending migration, newest after `20261207163500`; apply it with owner approval.~~
   **Done differently — observed already applied.** The recheck found all three
   pending migrations (`20261208040000`, `20261208160000`, `20261208160100`)
   already in remote history with their objects live, so no apply was run from
   the sandbox. The ledger now records them as applied (see §Phase 05 SQL
   above). The protected GitHub dry-run remains the required gate for any
   *future* migration; after this reconciliation merges, its remote-history
   step should report 272 local = 272 remote, 0 pending.
2. Confirm the §3 secrets exist on the project (`RESEND_API_KEY`,
   `RESEND_FROM_EMAIL`, `APP_BASE_URL`) plus `RESEND_WEBHOOK_SECRET` (§5) so
   delivery callbacks verify. — **Names present (8 Dec recheck):** all of the
   above plus `EMAIL_RETRY_WORKER_TOKEN` and `RESEND_REPLY_TO` exist on the
   project. Presence by name was verified through the Management API secret
   listing (values are never read into chat, docs, or SQL); whether each
   value still matches the Resend account/domain can only be confirmed by a
   live send (step 5).
3. Deploy `studioflow-payments` with the Phase 05 receipt worker and confirm the
   `studioflow-payment-worker` cron is active; it drains `studioflow_booking_receipts`.
   — **Deployed and scheduled:** `studioflow-payments` v138 (updated
   2026-12-08T17:51Z, shortly after PR #289 merged) bundles
   `booking-receipts.ts` and `_shared/bookingConfirmationEmail.ts`, and
   `studioflow-payment-worker` is active in `cron.job` every minute.
   **Late 8 Dec update:** PR #290's receipt/outbox composition fixes are now
   live — `studioflow-payments` v139 was redeployed on 2026-12-08 after the
   PR #290 merge (`0e264736`), bundling the updated `booking-receipts.ts`
   and `_shared/resendEmail.ts`.
4. Separately deploy `studioflow-email-retry`, verify `EMAIL_RETRY_WORKER_TOKEN`,
   `RESEND_API_KEY` and `RESEND_FROM_EMAIL`, then confirm its own five-minute
   scheduled invocation is active. This worker drains transactional outbox retries
   and subscription payment-success email jobs. The payment worker does not call it.
   — **Function deployed and schedule applied; Vault secret still missing
   (remaining blocker):** `studioflow-email-retry` v32 was ACTIVE (updated
   2026-12-06) and `resend-webhook` v32 ACTIVE (updated 2026-12-04); PR #289
   changed neither function's source. The morning 8 Dec `cron.job` listing
   (9 active jobs) contained **no `studioflow-email-retry` schedule**. PR #290
   (merged 2026-12-08, merge commit `0e264736`) codified it declaratively in
   migration `20261208170000_studioflow_email_retry_schedule.sql`
   (five-minute `studioflow_private.dispatch_email_retry()`, Vault-gated).
   **Late 8 Dec activation (observed read-only):** the migration is applied
   (273 remote versions, newest `20261208170000`), `cron.job` lists
   `studioflow-email-retry` at `*/5 * * * *` active, `studioflow-email-retry`
   was redeployed as v33 and `resend-webhook` remains v32 (its source did not
   change in PR #290). **Still pending:** Dashboard → Vault secret
   `studioflow_email_retry_worker` (same value as the Edge Function secret
   `EMAIL_RETRY_WORKER_TOKEN`) was absent at the late recheck, so the cron
   dispatch safely no-ops and failed outbox sends drain only when the receipt
   worker reclaims them until the owner provisions it. Note: the sandbox
   GitHub token could not dispatch the protected `apply_and_deploy` workflow
   (HTTP 403, missing `actions:write`); the apply/deploy above was performed
   owner-side immediately after the merge — future applies still go through
   the protected workflow dispatched by the owner.
5. Confirm a booking outside web checkout (owner dashboard or android app) →
   a `studioflow_booking_receipts` row reaches `accepted` with a
   `provider_message_id`, and the matching outbox row reaches `sent` with the
   same `resend_email_id`.
   — **Not yet observed (needs owner test window):** at recheck time the
   receipts table held only 12 rows, all `status='review'` from 7 Dec
   (pre-deploy); zero `customer_email` rows were `accepted`/`skipped`, and the
   outbox held zero `booking_confirmation` rows (only `payment_receipt`:
   3 delivered, 1 sent). Per §7, do not create test bookings on the live
   project until the owner approves a controlled window with a test account
   whose inbox the owner controls. Suggested read-only SQL for that window is
   in the record below.
6. In the Resend dashboard, confirm delivery of
   `Booking Confirmed — <salon> | <booking id>` from
   `NEXORA SalonOS <notifications@mail.nexorasalon.online>`, then confirm the
   webhook flips the outbox row to `delivered` (or `bounced` + suppression for a
   hard bounce — a later booking for that address must skip with
   `recipient_suppressed`).
   — **Webhook pipeline proven for `delivered` only; bounce path not yet
   exercised live; endpoint re-enable required:** `studioflow_resend_webhook_events`
   holds 53 events, all `email.delivered` (1–7 Dec) and all processed, and the
   domain was verified in the 30 Nov recheck above. No `bounced`/`complained`/`failed`
   event, no `booking_confirmation` delivery, and no suppression row (0) exist yet.
   **Crucial operational finding:** Resend sent an alert on 6 Dec 2026 stating
   that endpoint `https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/resend-webhook`
   was automatically disabled after failing to receive events since 1 Dec 2026.
   `RESEND_WEBHOOK_SECRET` has since been configured (updated 7 Dec). The owner
   must visit `https://resend.com/webhooks/d3ee2e32-ded2-4dcb-beb9-72cc686465ff`
   in the Resend dashboard and click **Re-enable** to resume delivery callbacks,
   as well as verifying the four event types (`email.delivered`, `email.bounced`,
   `email.failed`, `email.complained`) remain subscribed. The bounce → suppression
   → `recipient_suppressed` chain and the provider-429 → retry-drain-same-Idempotency-Key
   path remain covered by the offline suite only until a controlled live test exercises
   them.
7. Replay/duplicate check: the browser "Send confirmation" click and the
   automatic drain share `booking-confirmation:<uuid>` — exactly one provider
   send per booking (one Resend message, one `Idempotency-Key`
   `nexora/booking-confirmation:<uuid>`).
   — **Offline only so far** (see Offline proof above); confirm live during
   the same owner test window as step 5 by counting Resend messages for the
   test booking.

### Live verification record — 8 December 2026 (read-only recheck)

Scope: target production project `zilwgiuiygqqardzutxi` only, via the Supabase
Management API connector. **No production mutation was made by this recheck**
(no migration apply, no function deploy, no secret writes, no test bookings);
the three migrations and the payments deploy predate it. Secret *values* were
never read into this record — only secret names and update timestamps.
Recipient addresses were never selected.

Commands/queries run (read-only):

- `list_projects` — target project ACTIVE_HEALTHY.
- `list_migrations` + `SELECT version,name FROM supabase_migrations.schema_migrations ORDER BY version DESC LIMIT 12`
  — newest are `20261208160100`, `20261208160000`, `20261208040000`, then
  `20261207163500`. Remote count 272; `md5(string_agg(version,',' ORDER BY version))`
  over remote history equals the same fingerprint computed over the 272 local
  migration files, i.e. the version sets are identical.
- Object checks (`information_schema` / `pg_trigger` / `pg_proc`):
  `studioflow_booking_receipts.skip_reason` (+ `last_attempt_at`, `accepted_at`,
  `last_error_code`), trigger `studioflow_enqueue_non_web_booking_receipts`,
  `studioflow_private.enqueue_booking_confirmation_receipt()`,
  `public.studioflow_reconcile_booking_confirmation_receipts(integer)`,
  `public.studioflow_save_booking_receipt_preferences(uuid,text,boolean)`,
  `public.studioflow_bookings.slot_pass_code`,
  `public.studioflow_customer_booking_pass(uuid)`,
  `public.studioflow_resend_process_event`, and tables
  `studioflow_transactional_email_outbox`, `studioflow_resend_webhook_events`,
  `studioflow_email_suppressions`, `studioflow_booking_receipts` — all present.
- `SELECT jobname,schedule,active FROM cron.job` — `studioflow-payment-worker`
  active every minute; **no `studioflow-email-retry` job**.
- Aggregate counts (no addresses/IDs selected): receipts by channel/status =
  12 rows all `review` (7 Dec); outbox by kind/status = `payment_receipt`
  3 delivered + 1 sent, `booking_confirmation` 0; suppressions = 0; webhook
  events = 53 × `email.delivered`, all processed (1–7 Dec).
- `list_edge_functions` / `get_edge_function(studioflow-payments)` —
  payments v138 bundles `booking-receipts.ts` + `bookingConfirmationEmail.ts`;
  `studioflow-email-retry` v32 ACTIVE; `resend-webhook` v32 ACTIVE.
- `list_secrets` (names only) — `RESEND_API_KEY`, `RESEND_FROM_EMAIL`,
  `APP_BASE_URL`, `RESEND_REPLY_TO`, `EMAIL_RETRY_WORKER_TOKEN`,
  `RESEND_WEBHOOK_SECRET` all present.
- Offline gates (see PR): `verify-supabase-migration-history`,
  `verify-whatsapp-release-plan`, `verify-sql-migrations`,
  `verify-booking-confirmation-email`, `verify-web-booking-receipts`,
  `verify-production-release-modes`, full `npm test`. Before the ledger
  reconciliation, the history script in remote mode failed with
  "Local-only (pending) versions: (none) / Listed pending: 20261208040000,
  20261208160000, 20261208160100" — the same step that failed in Production
  run 48123195431. After reconciliation it passes: 272 local = 272 remote,
  0 pending.

### Live activation record — 8 December 2026 (late, post-merge)

PR #290 merged to `main` on 2026-12-08 (merge commit `0e264736`; head
`b5ab8876` after merging PR #141's `main`). Pre-flight on the merged tree:
history/whatsapp/sql/booking/web/release-mode gates PASS and full `npm test`
EXIT 0, locally and in PR CI (all checks pass; hosted Supabase Preview
skipped by design). Immediately after the merge the migration and functions
were applied/deployed owner-side; the following was then observed read-only
via the Supabase connector (no secret values read, no PII selected, no
production mutation by this record):

- `supabase_migrations.schema_migrations`: **273 versions**, newest
  `20261208170000` (`studioflow_email_retry_schedule`). The two production
  push runs (`48175389877`, `48175579043`) failed the remote-history step
  because the ledger still listed `20261208170000` as pending while remote
  already had it applied — the ledger reconciliation accompanying this
  record (post-export entry + empty pending list) restores 273 = 273.
- `cron.job`: `studioflow-email-retry` present at `*/5 * * * *`, active.
- Edge: `studioflow-payments` **v139** and `studioflow-email-retry` **v33**
  (redeployed 2026-12-08 after the merge, bundling the PR #290 fixes);
  `resend-webhook` remains **v32** (source unchanged in PR #290).
- Vault: 8 secrets; **`studioflow_email_retry_worker` still absent**, so
  cron dispatch no-ops until the owner adds it (value must match the Edge
  `EMAIL_RETRY_WORKER_TOKEN`; set it only via Dashboard/`supabase secrets set`).
- Data: `booking_confirmation` outbox rows **0**; suppressions **0**; webhook
  events still only 53 × `email.delivered`, all processed (last 2026-12-07).
  No non-web confirmed booking has drained since the deploy, so the live
  E2E chain (step 5–7 above) remains owner-window work.

### Gaps analysis & fixes — 8 December 2026 follow-up (PR #290)

End-to-end audit of enqueue → claim → outbox → retry → webhook → suppression.
Fixed in PR #290 (repo-side; the function fixes went live with the v139/v33
redeploys above and the migration applied 2026-12-08 — see the activation
record):

1. **Receipt attempts burned while the outbox owned the retry.** A
   provider 429/5xx left the outbox `failed`/retryable, but each receipt
   drain re-claim burned one of the receipt's 8 attempts (backoff capped at
   60 min ≈ 3 h to exhaustion), after which the receipt was silently
   abandoned even if the retry worker later sent the email. Fix:
   `booking-receipts.ts` now requeues as `awaiting_outbox_retry` (attempts
   unchanged, +5 min) when `sendTransactionalEmail` reports a duplicate
   retryable attempt. Pinned by scenario S3b in
   `verify-booking-confirmation-email.mjs`.
2. **Older `studioflow_email_claim` lacks a `retryable` field**, so a
   failed-but-retryable outbox row was misread as terminal. Fix:
   `resendEmail.ts` reads the outbox row's own `retryable` flag on the
   duplicate path.
3. **Transient unavailability became terminal review with no reason.**
   Suppression-check and outbox-claim errors returned non-retryable results,
   and the receipt fallthrough wrote `review` with a null error code (the
   shape of the 7 Dec live rows). Fix: both errors are now `retryable: true`;
   the fallthrough records `transactional_email_failed`.
4. **A throw from failure-marking rejected the whole drain**, stranding the
   receipt in `sending` until its claim lease expired. Fix: the receipt
   worker catches transport throws and requeues that receipt.
5. **Non-web enqueue could abort the booking write.**
   `enqueue_non_web_booking_receipts()` (20261208160000) cast
   `payload.amountPaid` unguarded (non-numeric text raised whenever
   `paid_amount` was null) and had no exception guard. Fix in pending
   migration `20261208170000`: numeric-pattern-guarded cast + WARNING guard
   restoring the never-fail-a-booking contract.
6. **No `studioflow-email-retry` schedule existed anywhere.** Fix: pending
   migration `20261208170000` codifies the five-minute Vault-gated dispatch
   (payment-worker pattern; no-op until the Vault secret is provisioned).
   Registered `pending_owner_review` in
   `docs/integrations/release-pending-migrations.json` (sha256
   `1f2081d9…`); remote-mode history check passes 273 local = 272 remote,
   1 pending.
7. **Dual enqueue triggers with the wrong winner.** The 08040000 and 160000
   triggers both fire on confirmed non-web bookings; PostgreSQL fires in
   name order, so the older trigger's payload-only `customer_email` row
   always won the `(booking_id, channel)` primary key and the coverage
   trigger's richer row (auth-fallback email, column totals) was discarded
   (the worker's payload/auth recipient resolution masked this). Fix in the
   same migration (applied 2026-12-08): drop the superseded trigger; the hardened
   coverage trigger is the single enqueue path, and the 08040000
   reconciliation RPC is retained as the backfill.
8. **Retry horizon mismatch.** `studioflow_email_mark_failed` used 23 h for
   booking kinds while `studioflow_email_claim_due` only claims up to 20 h,
   stranding 20–23 h rows as retryable-but-unclaimed. Fix in the same
   migration: non-subscription horizon harmonized to the documented
   5-attempt / 20-hour policy (subscription stays 12 / 23 h).

9. **Retry-worker failure codes mislabelled booking-kind failures.** Every
   network/attachment error was recorded as
   `invoice_attachment_or_network_unavailable`, including
   `booking_confirmation` jobs that never carry attachments, and provider
   error names were stored unsanitized. Fix: kind-aware codes
   (`network_or_timeout` for non-subscription kinds) and safe-code
   sanitization matching `resendEmail.ts`.

Webhook handling (signature verification, duplicate event-id suppression,
hard-bounce/complaint → suppression) audited clean. The browser-triggered
confirmation (`studioflow-booking-emails`, event key
`booking-confirmation:<booking uuid>`) and the automatic drain share the
same outbox event key and provider `Idempotency-Key`; the only direct
Resend sends outside the outbox are the auth OTP hook (unchanged, separate
flow) and the pre-existing admin-email receipt path.

Remaining owner actions, in order: (1) ~~merge PR #290~~ **done**
(2026-12-08, `0e264736`) and ~~apply `20261208170000` + redeploy the
functions~~ **done** (observed live above; the ledger reconciliation
accompanying this record restores the protected production history check to
green — 273 remote = 273 local, 0 pending); (2) provision Vault secret
`studioflow_email_retry_worker` (same value as the Edge
`EMAIL_RETRY_WORKER_TOKEN` — still absent at the late recheck, so the
five-minute dispatch no-ops), and confirm the Resend webhook subscription
(endpoint `resend-webhook` with `delivered`, `bounced`, `failed`,
`complained`) in the Resend dashboard (§5) — neither can be inspected or
completed from the sandbox (no Resend API access; secret values must never
enter chat/repo/SQL); (3) run one controlled non-web test booking in an
owner-approved window and
verify, with aggregate/no-PII SQL such as
`SELECT channel,status,skip_reason,count(*) FROM studioflow_booking_receipts GROUP BY 1,2,3`
and the equivalent outbox grouping by `kind,status`, the chain:
receipt `accepted` → outbox `booking_confirmation` `sent` with matching
`resend_email_id`/`provider_message_id` → webhook `delivered`; then the
bounce, duplicate-click, 429-retry (same
`Idempotency-Key: nexora/booking-confirmation:<booking uuid>`), and every
`skip_reason` path. Until (4) runs, live E2E for Phase 05 is **not** complete,
however green the offline suite is.

## Subscription email retry policy

The payment-success job queue may remain pending for up to 12 attempts over 14 days while invoice/tax prerequisites are completed. Once a Resend send attempt is recorded in the transactional-email outbox, retries are limited to 12 attempts within 23 hours (below Resend's 24-hour idempotency-key retention), with exponential backoff capped at six hours. Existing booking-email kinds retain their original 5-attempt / 20-hour policy.

## Safe controlled non-web test booking runbook (no-PII SQL)

This runbook guides the owner through validating the complete Phase 05 confirmation email pipeline in a controlled production window without polluting analytics, leaking customer PII, or breaking existing reservations.

### 1. Pre-requisites checklist (owner-only)
- [ ] **Vault secret:** Supabase Dashboard -> Project `zilwgiuiygqqardzutxi` -> **Project Settings** -> **Vault** -> Add secret `studioflow_email_retry_worker` with the exact token value from Edge Function secret `EMAIL_RETRY_WORKER_TOKEN`.
- [ ] **Resend webhook:** Open [https://resend.com/webhooks/d3ee2e32-ded2-4dcb-beb9-72cc686465ff](https://resend.com/webhooks/d3ee2e32-ded2-4dcb-beb9-72cc686465ff) -> Click **Re-enable** -> Confirm subscriptions for `email.delivered`, `email.bounced`, `email.failed`, `email.complained`.
- [ ] **Test address:** Choose an owner-controlled inbox (e.g., `tester+studioflow@example.com` or `templateapp67@gmail.com`) not currently in `studioflow_email_suppressions`.

### 2. Creating the test booking
Create one booking outside web checkout (using the Salon Owner Dashboard or staff POS with payment method 'pay_at_salon' or 'venue') for a real test service.
Record the generated booking UUID: `<TEST_BOOKING_UUID>`.

### 3. Verification SQL steps (no-PII, aggregate & status only)

Run these queries via Supabase SQL Editor:

#### Step A: Verify receipt enqueued by database trigger
The trigger `studioflow_enqueue_non_web_booking_receipts` immediately enqueues customer_email and admin_email rows upon booking status becoming `confirmed`:
```sql
SELECT channel, status, skip_reason, attempts, last_error_code, created_at
FROM public.studioflow_booking_receipts
WHERE booking_id = '<TEST_BOOKING_UUID>'
ORDER BY channel;
```
- **Expected before drain:** `status = 'pending'`, `attempts = 0`.
- **Expected after drain (within 60s):** `status = 'accepted'`, `skip_reason IS NULL`, or if the address is suppressed, `status = 'skipped'` with `skip_reason = 'recipient_suppressed'`.

#### Step B: Verify transactional outbox row & Idempotency Key
Within 1 minute, the scheduled `studioflow-payment-worker` drains the receipt and dispatches to the transactional outbox:
```sql
SELECT kind, status, event_key, attempts, next_attempt_at, last_error_code,
       (provider_message_id IS NOT NULL) AS has_provider_id
FROM public.studioflow_transactional_email_outbox
WHERE event_key = 'booking-confirmation:<TEST_BOOKING_UUID>';
```
- **Expected:** `kind = 'booking_confirmation'`, `status = 'sent'` (or `'delivered'`), `has_provider_id = true`, `attempts = 1`.
- **Idempotency verification:** Note that the provider `Idempotency-Key` sent in HTTP headers is `nexora/booking-confirmation:<TEST_BOOKING_UUID>`. Resend rejects duplicate sends with the same key.

#### Step C: Verify delivery callback from Resend webhook
Once Resend delivers to the destination inbox and posts to `resend-webhook`:
```sql
SELECT event_type, (processed_at IS NOT NULL) AS is_processed, received_at
FROM public.studioflow_resend_webhook_events
WHERE resend_email_id IN (
  SELECT provider_message_id
  FROM public.studioflow_transactional_email_outbox
  WHERE event_key = 'booking-confirmation:<TEST_BOOKING_UUID>'
);
```
- **Expected:** `event_type = 'email.delivered'`, `is_processed = true`.
- The outbox row in Step B also transitions from `status = 'sent'` to `status = 'delivered'`.

#### Step D: Bounce & suppression path verification (optional test address)
If testing a hard bounce (using Resend's test bounce address `bounced@resend.dev`):
1. The webhook receives `email.bounced` with permanent bounce subtype.
2. `studioflow_resend_process_event` records a row in `public.studioflow_email_suppressions`.
3. Verify suppression recorded:
```sql
SELECT reason, count(*)
FROM public.studioflow_email_suppressions
WHERE email = 'bounced@resend.dev'
GROUP BY reason;
```
4. A subsequent booking created for `bounced@resend.dev` will be skipped by `booking-receipts.ts` with:
   - `status = 'skipped'`, `skip_reason = 'recipient_suppressed'`.

#### Step E: Retry drain verification (simulated outage / 429)
If a send encounters temporary rate limit (429) or 5xx:
- Outbox transitions to `status = 'failed'`, `retryable = true`, `next_attempt_at = now() + interval`.
- Receipt transitions to `status = 'awaiting_outbox_retry'` without burning its 8 attempt budget.
- The 5-minute cron job `studioflow-email-retry` invokes `studioflow_private.dispatch_email_retry()`, draining the outbox using the same `Idempotency-Key: nexora/booking-confirmation:<TEST_BOOKING_UUID>`.

### 4. Cleanup & isolation
Cancel the test booking in the Salon Dashboard so the slot is freed:
```sql
UPDATE public.studioflow_bookings
SET status = 'cancelled'
WHERE id = '<TEST_BOOKING_UUID>'
  AND notes ILIKE '%test%';
```



## Owner-side activation: retry worker, Resend webhook and controlled POS booking

**Status: OWNER ACTION REQUIRED.** The items below are not completed by repository CI. Do not report the live retry path as active until the owner has performed the dashboard steps and confirmed the read-only checks.

### A. Provision the matching retry token

1. Open the production Supabase project **zilwgiuiygqqardzutxi** in the Supabase Dashboard. Open **Edge Functions → Secrets** and confirm that **EMAIL_RETRY_WORKER_TOKEN** exists for **studioflow-email-retry**. Do not paste its value into chat, SQL, GitHub, a ticket or this repository.
2. If it already exists, keep it and use the same value for Vault. Do not rotate it just to complete this checklist. If it is absent or the value cannot be recovered by the authorized owner, generate a fresh high-entropy value in the owner's password manager or secure terminal (at least 32 random bytes), then store it as the Edge Function secret **EMAIL_RETRY_WORKER_TOKEN**.
3. In the same project's **Vault → Secrets**, create or update a secret named exactly **studioflow_email_retry_worker**. Store the exact same secret value used for the Edge Function environment variable. The name is case-sensitive. Never put the token in a SQL migration or call vault.decrypted_secrets to print its value.
4. In **Edge Functions**, confirm **studioflow-email-retry** is deployed and ACTIVE. Also confirm **RESEND_API_KEY** and **RESEND_FROM_EMAIL** are configured for the function. The API key and sender must remain server-side.
5. In the SQL Editor, run these read-only checks. They report only presence and schedule metadata, never a secret value:

    select exists (
      select 1 from vault.secrets
      where name = 'studioflow_email_retry_worker'
    ) as retry_vault_secret_present;

    select jobname, schedule, active
    from cron.job
    where jobname = 'studioflow-email-retry';

   Expected: retry_vault_secret_present = true and exactly one active studioflow-email-retry job scheduled as */5 * * * *. The dispatch function is deliberately a no-op while the Vault secret is missing. Do not send a manual test request to the retry endpoint while production email jobs are queued.

### B. Re-enable the Resend webhook

1. Open the existing endpoint in Resend: [NEXORA production webhook](https://resend.com/webhooks/d3ee2e32-ded2-4dcb-beb9-72cc686465ff). Sign in to the Resend account that owns the verified mail.nexorasalon.online sending domain.
2. Open the endpoint details and select **Re-enable** (or the equivalent enable control if the dashboard wording has changed). Do not delete and recreate the endpoint as a shortcut.
3. Confirm the destination is exactly https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/resend-webhook.
4. Confirm all four event types are subscribed: email.delivered, email.bounced, email.failed and email.complained.
5. Confirm the endpoint's signing secret corresponds to the Supabase Edge Function secret RESEND_WEBHOOK_SECRET. If it must be replaced, update the Resend endpoint and Supabase secret together using the owner's secure secret manager. Never disclose either value.
6. Confirm the Resend dashboard reports the endpoint enabled. A successful offline test or a deployed Edge Function does not prove that Resend has re-enabled delivery callbacks.

### C. Run one owner-approved controlled non-web booking

1. Obtain explicit approval for a production test window. Use a dedicated QA salon/branch, a test customer identity or a booking with a QA contact email controlled by the owner, and an inbox the owner can inspect. Do not use a real customer's email or phone.
2. From the salon **Owner Dashboard or Android/POS workflow**, create and confirm one test appointment. Do not create it from the public website checkout. Use a pay-at-salon/test settlement path; do not initiate a Razorpay payment, capture, refund or real transfer.
3. Keep the booking ID in the owner's private test record. Allow the existing booking receipt worker to process the initial email. The five-minute studioflow-email-retry worker is for due retry jobs; it does not replace the initial receipt sender.
4. In Resend, confirm the single message was accepted/delivered and that the matching webhook callback was received. Do not deliberately generate a hard bounce or complaint on a real address; those paths are covered by offline regression tests.
5. Run this read-only query with the approved test booking UUID substituted:

    select
      b.id,
      b.status as booking_status,
      r.channel,
      r.status as receipt_status,
      r.skip_reason,
      r.provider_message_id,
      o.status as outbox_status,
      o.resend_email_id
    from public.studioflow_bookings b
    left join public.studioflow_booking_receipts r
      on r.booking_id = b.id and r.channel = 'customer_email'
    left join public.studioflow_transactional_email_outbox o
      on o.booking_id = b.id and o.kind = 'booking_confirmation'
    where b.id = 'REPLACE_WITH_APPROVED_TEST_BOOKING_UUID';

   The expected path is a confirmed booking, an accepted customer-email receipt with a provider message ID, and a matching outbox row that advances from sent to delivered after the signed webhook is processed. A skipped row, a missing provider ID or a sent-but-not-delivered outbox row is a gap to investigate, not a pass.
6. After the controlled test, remove or cancel the QA booking only through the normal owner workflow and retain the result (booking ID, timestamps and status fields) without copying recipient PII or secrets into the repository.

**Do not close the live acceptance gate** until the Vault name and cron checks pass, Resend shows the endpoint enabled with all four events, and the controlled non-web test produces the expected receipt/outbox/webhook lifecycle. CI passing alone is not live proof.
