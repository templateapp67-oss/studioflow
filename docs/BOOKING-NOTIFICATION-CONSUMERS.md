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

> **Known gap — no in-browser delivery path.** The switch saves a preference and
> every future sender must consult the guard, but nothing in this repository
> *delivers* an owner alert to a browser: there is no service-worker `push`
> handler, no `PushSubscription` registration, no VAPID key and no
> `notifications`-table dispatcher for salon bookings. The only web-push
> infrastructure (`nexora_job_push_*`) belongs to the NEXORA job portal, and the
> Nexora device app is the documented delivery path for pairing.
>
> The switch copy therefore says alerts are *"saved for your account"* rather
> than promising they will arrive on the device — the latter would be a claim the
> code does not keep. Closing this needs three pieces, in order:
> 1. a `studioflow_push_subscriptions` table + `push` handler in a service worker,
> 2. a sender that calls `resolveOwnerBookingAlerts` before dispatching,
> 3. the switch's ON state requesting a `PushSubscription` and POSTing it.

- `nexora_create_notification_link()` mints a one-time device token consumed by the
  external **Nexora device app**; the delivery itself is outside this repository.
  It is version-controlled by `20261204080000_nexora_notification_link_mint.sql`
  together with its `public.studioflow_notification_links` table (32 random bytes
  as 64 hex, owner-scoped RLS, `SECURITY DEFINER` with an empty `search_path`).
  `BusinessNotificationLink` is right not to gate the pairing action on the switch —
  the token is a credential, and silencing alerts must not also disable pairing.
  The device-side read rule (three-state, read-on-refresh, where to look up the
  owner) is specified in `docs/NEXORA-DEVICE-NOTIFICATION-CONTRACT.md`.
- `public.in_app_notifications` (an owner inbox table with RLS) has **no browser
  writers** in this repository. The one writer is the service-role subscription
  worker in `20261203093100_studioflow_subscription_lifecycle_documents.sql`, which
  inserts the owner's notice. Any new sender must call the guard before inserting.
  Client access is now granted by
  `20261204080001_in_app_notifications_owner_access.sql`: `authenticated` may
  `select`, insert its own row and update `is_read` only, under four
  owner-scoped policies. Before that migration the table was unreachable —
  the baseline issued no `GRANT` at all, so an owner reading their own row got
  `permission denied`.

**Customer-facing sends (must NOT be gated on the owner switch):**

| Function | What it sends | Recipient |
| --- | --- | --- |
| `studioflow-booking-emails` | booking confirmation email | customer address on the booking |
| `studioflow-payments` | payment receipt email | customer address on the booking |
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
