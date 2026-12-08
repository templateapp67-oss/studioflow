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

The live project reviews on 4 December and 8 December 2026 found no active `studioflow-email-retry` cron job in `cron.job`; the 8 December read-only recheck confirmed that only `studioflow-payment-worker` is scheduled. The Edge Function being ACTIVE does not create a schedule. Add and verify this five-minute schedule before relying on automatic invoice/email retries. Keep the worker token in Supabase secrets only; never add it to Vercel public environment variables or browser code.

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
  non-web enqueue trigger and the receipts `skip_reason`/`skipped` state. It is
  registered in `docs/integrations/release-pending-migrations.json` as
  `pending_owner_review` and must pass the protected remote-history dry-run before
  it is applied, in timestamp order after `20261207163500`.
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
this repository, chat, SQL, or `VITE_*` variables):

1. Run the protected remote-history dry-run and confirm
   `20261208040000_studioflow_auto_booking_confirmation_email.sql` is the single
   pending migration, newest after `20261207163500`; apply it with owner approval.
2. Confirm the §3 secrets exist on the project (`RESEND_API_KEY`,
   `RESEND_FROM_EMAIL`, `APP_BASE_URL`) plus `RESEND_WEBHOOK_SECRET` (§5) so
   delivery callbacks verify.
3. Deploy `studioflow-payments` with the Phase 05 receipt worker and confirm the
   `studioflow-payment-worker` cron is active; it drains `studioflow_booking_receipts`.
4. Separately deploy `studioflow-email-retry`, verify `EMAIL_RETRY_WORKER_TOKEN`,
   `RESEND_API_KEY` and `RESEND_FROM_EMAIL`, then confirm its own five-minute
   scheduled invocation is active. This worker drains transactional outbox retries
   and subscription payment-success email jobs. The payment worker does not call it.
5. Confirm a booking outside web checkout (owner dashboard or android app) →
   a `studioflow_booking_receipts` row reaches `accepted` with a
   `provider_message_id`, and the matching outbox row reaches `sent` with the
   same `resend_email_id`.
6. In the Resend dashboard, confirm delivery of
   `Booking Confirmed — <salon> | <booking id>` from
   `NEXORA SalonOS <notifications@mail.nexorasalon.online>`, then confirm the
   webhook flips the outbox row to `delivered` (or `bounced` + suppression for a
   hard bounce — a later booking for that address must skip with
   `recipient_suppressed`).
7. Replay/duplicate check: the browser "Send confirmation" click and the
   automatic drain share `booking-confirmation:<uuid>` — exactly one provider
   send per booking (one Resend message, one `Idempotency-Key`
   `nexora/booking-confirmation:<uuid>`).

## Subscription email retry policy

The payment-success job queue may remain pending for up to 12 attempts over 14 days while invoice/tax prerequisites are completed. Once a Resend send attempt is recorded in the transactional-email outbox, retries are limited to 12 attempts within 23 hours (below Resend's 24-hour idempotency-key retention), with exponential backoff capped at six hours. Existing booking-email kinds retain their original 5-attempt / 20-hour policy.
