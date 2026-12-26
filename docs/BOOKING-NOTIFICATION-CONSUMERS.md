# Booking & payment alert consumers

What the `/notifications` switch actually controls, who has to respect it, and how
a new sender stays honest. Last audited: commit `0d2c8ba` (`feat/notification-toggle`).

## The switch writes two places

| Layer | Location | Written by | Read by |
| --- | --- | --- | --- |
| Device (instant) | `localStorage['booking_notifications_enabled']` (`'on'` / `'off'`) | `src/lib/notificationPreferences.ts` | the switch UI on this browser |
| Account (synced) | `auth.users.raw_user_meta_data.booking_notifications_enabled` (boolean) | `supabase.auth.updateUser` via the same hook | Edge Functions / Postgres, through the shared guard |

A device-local value is invisible to the server, so **the account value is the
server-side source of truth**. Only an explicit `false` turns alerts off:
`undefined`/missing means "the owner never expressed a choice", and the guard
fails **open** there. The alternative — treating "unset" as off — would silently
drop alerts for every owner who never opened the switch, which is the worst
possible failure for a salon.

## The one shared guard

`supabase/functions/_shared/bookingNotificationPreference.ts`

```ts
import { ownerBookingAlertsEnabled, resolveOwnerBookingAlerts, suppressedReason }
  from '../_shared/bookingNotificationPreference.ts';

// From a user object (getUser(), a profile join, auth.users row):
if (!ownerBookingAlertsEnabled(user)) return { sent: false, reason: suppressedReason('booking') };

// From an owner id, with the service-role client:
const { enabled } = await resolveOwnerBookingAlerts(service, booking.owner_id);
if (!enabled) return { sent: false, reason: suppressedReason('payment') };
```

`parseBookingNotificationPreference` accepts booleans, the browser's `'on'`/`'off'`
strings, `1`/`0` and `yes`/`no`, so both layers agree. Lookup errors fail open and
report `explicit: false` so a caller can log that it could not confirm the choice.

### Storage layers, in authority order

| Layer | Where | Read by |
| --- | --- | --- |
| Table | `public.notification_preferences` (`booking_enabled`, `reminder_enabled`, `payment_enabled`) | `resolveOwnerBookingAlerts` and the `owner_notification_preference(uuid)` RPC |
| Metadata (legacy) | `auth.users.raw_user_meta_data.booking_notifications_enabled` | fallback when the table has no row |
| Device | `localStorage['booking_notifications_enabled']` | `src/lib/notificationPreferences.ts` only (never the server) |

The browser writes the table **and** keeps mirroring the metadata copy, so an
account that predates the table still resolves. A preference row wins whenever it
exists; an owner is alerted only when all three flags are `true`. An account with
no row and no metadata resolves `NULL`, which callers treat as enabled — only an
explicit opt-out suppresses.

## Audit result — every sender in `supabase/functions`

**Owner-facing alerts (must consult the guard): none currently exist.**

> **Corrected — a delivery path does exist, outside this repository.** An earlier
> version of this note claimed there was no delivery path at all. That was wrong,
> and it was wrong because it was derived from this repository only. Production
> runs a push pipeline held entirely in the schema `nexora_push_private`, which no
> file here records:
>
> | Piece | What it does |
> | --- | --- |
> | `nexora_push_private.enqueue()` | trigger `nexora_push_booking` on `public.studioflow_bookings`, after insert or update of `status`; writes `booking_created` (to `owner_id`) and `booking_confirmed` (to `customer_id`) rows into `outbox` |
> | `nexora_push_private.outbox` | the queue: `event_key`, `kind`, `source_id`, `recipient_id`, `status_label`, lease/attempt columns |
> | `nexora_push_private.kick()` | `security definer`, called every minute by cron job `nexora-beauty-business-push`; POSTs to the Nexora push bridge using a Vault secret |
> | `nexora_push_private.event_current(e)` | re-validates each queued event against its source row immediately before sending |
> | `nexora_push_private.bridge(p_secret, p_action, p_data)` | the device-side API — `redeem`, `connections`, `disconnect`, `health`, `claim`, `ack` |
>
> **The gap this leaves, and what closes it.** `enqueue()` never consulted any
> preference, so before
> `20261204150300_push_pipeline_preference_gate.sql` the switch was cosmetic: it
> saved a row that the live path never read, and turning alerts off did not stop a
> single push. That migration adds `nexora_push_private.owner_alerts_enabled()` and
> splices it into both `enqueue()` and `event_current()`, so an owner-directed
> `booking_created` is suppressed when `booking_enabled` is false — including when
> the switch is flipped *after* the row was queued. Customer confirmations, rewards
> and commissions stay ungated on purpose: the owner's alarm must not silence the
> customer's receipt.
>
> The switch copy still says alerts are *"saved for your account"* rather than
> promising device delivery, because browser delivery needs a service-worker
> `push` handler and a `PushSubscription` that this repository does not yet have.
> What changed is that the preference is now actually honoured by the sender that
> exists today.

- `nexora_create_notification_link()` mints a one-time device token consumed by the
  external **Nexora device app**; the delivery itself is outside this repository.
  In production it is a thin wrapper over `nexora_push_private.create_link()`
  (one-time tokens in `nexora_push_private.tickets`, `SECURITY DEFINER`, empty
  `search_path`) and it has **no version-controlled migration** — the repository
  never recorded that schema, so the function must be treated as live-only. A
  draft migration that would have re-pointed it at a new
  `public.studioflow_notification_links` table was **discarded** before ever
  being applied: that table does not exist in production and the wrapper would
  have started failing.
  `BusinessNotificationLink` is right not to gate the pairing action on the switch —
  the token is a credential, and silencing alerts must not also disable pairing.
  The device-side read rule (three-state, read-on-refresh, where to look up the
  owner) is specified in `docs/NEXORA-DEVICE-NOTIFICATION-CONTRACT.md`.
- `public.in_app_notifications` (an owner inbox table with RLS) has **no browser
  writers and no browser readers** in this repository. Writers are server-side
  only: the service-role subscription worker in
  `20261203093100_studioflow_subscription_lifecycle_documents.sql`, and the
  `SECURITY DEFINER` trigger `studioflow_booking_in_app_notifications` on
  `public.studioflow_bookings`
  (`20261214030000_studioflow_in_app_booking_notifications.sql`). Any new sender
  must call the guard before inserting.
  Client access is defined by that same migration: `authenticated` may
  `select` its own rows and `update (read_at)` only. There is deliberately **no**
  INSERT or DELETE policy — a signed-in user cannot forge or destroy a notice.
  The table's shape follows production, which removed `user_email`/`is_read` and
  added `type`/`link`/`booking_id`/`dedupe_key`/`read_at`. No component reads
  this table yet, so the inbox is write-only by UI as well as by design.

**Customer-facing sends (must NOT be gated on the owner switch):**

| Function | What it sends | Recipient |
| --- | --- | --- |
| `studioflow-booking-emails` | booking confirmation email | customer address on the booking |
| `studioflow-payments` | payment receipt + automatic booking confirmation email | customer address on the booking |
| `nexora-whatsapp-webhook` | WhatsApp replies + payment receipt | `booking.payload.clientPhone` |
| `studioflow-customer-retention` | retention / recall WhatsApp reminder | customer conversation |
| `studioflow-welcome-whatsapp`, `studioflow-campaign-whatsapp` | welcome / campaign WhatsApp | customer (own opt-in) |
| `studioflow-whatsapp-booking` | WhatsApp booking test flow | customer |
| `studioflow-email-retry` | transactional email retry | stored job recipient |
| `studioflow-auth-email-hook` | account security email | the user taking the action |
| `resend-webhook` | delivery-status ingest | none |

**Non-sending functions** (intake, payments setup, media, snapshots, maps,
subscriptions, support tokens) send no alerts and need no gate.

Customer messages have their own consent surfaces (`whatsapp_notifications_enabled`,
WhatsApp `optOut` flow state, campaign opt-ins). Gating them on the owner's device
switch would silence receipts the owner never controlled — so the verifier asserts
they do **not** import the guard.

## Client-side failure modes (all user-visible)

| Situation | What the owner sees | State |
| --- | --- | --- |
| `supabase.auth.updateUser` fails | *"Saved on this device, but could not sync to your account. Try again."* + retry | local value kept |
| Browser refuses storage (private mode, blocked cookies, full quota) | *"This browser is blocking saved settings…"* + "allow site data" hint, no pointless retry | switch stays where clicked, nothing persisted |
| Browser permission `denied` | switch reverts to **OFF** with *"Notifications are blocked for this site. Allow notifications in your browser’s site settings, then turn this on again."* | stores `off` and mirrors `false`, so the server stops alerting too |
| Another tab changes the device preference | switch follows immediately (`storage` event) | no drift |
| Owner unblocks alerts in browser settings | guidance clears when the tab is shown again | permission re-read |
| Prompt never answered (`default`) | switch stays ON with *"…has not allowed alerts yet"* | preference kept; alerts appear once allowed |

The one-time pairing code can be removed from the address bar after use
("I'm done — remove code"), so the bearer token does not stay in history.

## Keeping it honest

`scripts/verify-booking-notification-guard.mjs` (runs automatically in
`node scripts/run-all-verifications.mjs`) enforces the contract:

1. Runs `_shared/bookingNotificationPreference.test.ts` offline and checks the
   parse/lookup/fail-open matrix.
2. Requires every function in `supabase/functions/` to be **classified** in the
   suite — owner alert (then it must import the guard and log `suppressedReason`)
   or customer-facing / non-sending (then it must not import the guard).
   A new sender therefore fails CI until someone decides which it is.
3. Pins the metadata key in both `src/lib/notificationPreferences.ts` and the Edge
   guard, so the browser and the server can never drift apart.

When the first owner-alert sender lands, add it to `OWNER_ALERT_SENDERS` in the
suite, import the guard, and log `suppressedReason('<booking|reminder|payment>')`
when the send is skipped.

## Browser delivery still matters

The switch also keeps the owner's browser permission honest: turning it ON asks
for `Notification.permission` when it is `'default'`, and a `'denied'` browser
keeps the switch enabled while showing *"browser alerts are currently blocked in
your browser settings"*. Those alerts are produced by the client/app, not by the
Edge functions above.

## Phase 05 — automatic customer confirmation email

Confirmed bookings now send their customer confirmation without anyone clicking
send, in two steps that share one queue:

1. **Enqueue.** Web checkout already queued `customer_email`/`admin_email`/`whatsapp`
   receipts in `studioflow_booking_receipts` from `studioflow_complete_web_checkout`.
   Migration `20261208040000_studioflow_auto_booking_confirmation_email.sql`
   (observed already applied on the production project at the 8 Dec 2026
   read-only recheck and now recorded under `post_export_applied_versions` in
   `docs/integrations/restored-supabase-history.json`; see the live record in
   `docs/RESEND_TRANSACTIONAL_EMAIL_SETUP.md`) adds an `AFTER INSERT OR UPDATE OF status` trigger for bookings
   **without** a `web_checkout_method` — owner dashboard, android app, walk-ins —
   which enqueues the `customer_email` row only. Demo bookings and re-confirms of
   an already confirmed booking are not enqueued; the web and non-web paths cannot
   double-enqueue because of the `(booking_id, channel)` primary key.
2. **Receipt drain.** The `studioflow-payment-worker` cron calls `sendBookingReceipts`
   (`studioflow-payments/booking-receipts.ts`). The `customer_email` branch renders
   the Phase 05 template (`_shared/bookingConfirmationEmail.ts`) and submits through
   the shared transactional outbox (`sendTransactionalEmail`, kind
   `booking_confirmation`, event key `booking-confirmation:<booking uuid>` — the
   same key `studioflow-booking-emails` uses, so the browser click and automatic
   drain deduplicate). Admin email and WhatsApp receipts keep their existing direct
   paths. Before the scheduled drain, the worker runs a bounded reconciliation for
   recent confirmed non-web bookings that have no customer-email receipt row; this
   repairs the trigger's intentionally non-fatal enqueue failure without sending
   old bookings or duplicating existing rows.
3. **Outbox retry drain.** `studioflow-email-retry` is a separate Edge Function and
   must have its own authenticated five-minute schedule using
   `EMAIL_RETRY_WORKER_TOKEN`. The payment-worker cron does not invoke this function
   and does not drain the transactional-email retry queue. Without that separate
   schedule, transient Resend failures can remain queued after the initial attempt.
   The schedule is codified in migration
   `20261208170000_studioflow_email_retry_schedule.sql` (PR #290, applied on
   production 2026-12-08; Vault-gated dispatch, no-op until the owner
   provisions the `studioflow_email_retry_worker` Vault secret). PR #290 also fixes the
   receipt/outbox composition: while a retryable outbox attempt is pending,
   the receipt requeues as `awaiting_outbox_retry` without burning one of its
   eight attempts, so it cannot exhaust itself before the retry worker sends.
   The same migration also drops the superseded 08040000 enqueue
   trigger (the hardened coverage trigger becomes the single enqueue path;
   the reconciliation RPC remains as backfill) and harmonizes the outbox
   failure horizon to the documented 5-attempt / 20-hour booking policy.

**Consent stance:** confirmations are transactional messages the customer
requested by booking. They are **not** gated on `booking_notifications_enabled`
(that switch governs owner push/device alerts), and only an explicit opt-out
suppresses — here that means the Resend outbox suppression list. A missing or
invalid address never falls back to a global recipient; every dead end is
recorded as `status='skipped'` with a `skip_reason` instead of retrying:

| `skip_reason` | Meaning |
| --- | --- |
| `missing_or_invalid_recipient` | no usable address in payload, enqueue snapshot, or the customer's account |
| `guest_recipient` | `…@guest.in` placeholder — never sends |
| `recipient_suppressed` | recipient is on the suppression list |
| `test_recipient_not_allowlisted` | test-mode key and address not allowlisted |
| `demo_booking` | isolated demo booking (also not enqueued) |
| `booking_not_confirmed` | booking left `confirmed` before the drain ran |
| `invalid_recipient` | outbox rejected the address as invalid |

**Live status (8 Dec 2026 read-only recheck; full record in
`docs/RESEND_TRANSACTIONAL_EMAIL_SETUP.md`):** the enqueue trigger, the
`skip_reason`/`skipped` receipt state, the reconciliation RPC and the webhook
RPC all exist on the production project; `studioflow-payments` v139 with the
unified receipt worker is deployed and its `studioflow-payment-worker` cron is
active every minute. The declarative `studioflow-email-retry` schedule in
`cron.job` (`*/5 * * * *`, active) is applied via migration `20261208170000`
and `studioflow-email-retry` v33 is deployed. Three operational items keep live
E2E pending: (1) Dashboard → Vault secret `studioflow_email_retry_worker`
(matching Edge secret `EMAIL_RETRY_WORKER_TOKEN`) remains absent, so the
five-minute cron dispatch safely no-ops until provisioned; (2) Resend disabled
the webhook endpoint `https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/resend-webhook`
on 6 Dec 2026 after prior delivery failures (endpoint dashboard:
`https://resend.com/webhooks/d3ee2e32-ded2-4dcb-beb9-72cc686465ff`), and the
owner must re-enable it in the Resend dashboard now that `RESEND_WEBHOOK_SECRET`
is configured; and (3) no live `booking_confirmation` outbox row,
`accepted`/`skipped` customer-email receipt, bounce, or suppression has been
observed yet (receipts: 12 rows all `review` from 7 Dec; suppressions: 0;
webhook events: 53 × `email.delivered`, all processed). The happy path,
duplicate suppression, 429 retry with the same idempotency key, webhook
lifecycle → suppression, and every `skip_reason` above are therefore proven by
the offline suites (`verify-booking-confirmation-email.mjs`,
`verify-web-booking-receipts.mjs`) only, pending one owner-approved controlled
test booking on a non-web path (see detailed no-PII SQL runbook in
`docs/RESEND_TRANSACTIONAL_EMAIL_SETUP.md#safe-controlled-non-web-test-booking-runbook-no-pii-sql`).
This doc's guard contract is unchanged: customer confirmations must not be
gated on the owner notification switch, and the verifier still asserts the
customer-facing senders do not import the owner guard.
