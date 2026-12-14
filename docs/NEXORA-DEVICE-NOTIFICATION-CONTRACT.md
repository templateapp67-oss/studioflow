# Nexora device app — `booking_notifications_enabled` contract

How the owner's **Notifications** switch (bookings, reminders and payment alerts)
reaches the device app,
what the device must do in each metadata state, and what was verified in this
repository versus what has to be confirmed on the app side.

Audited against `feat/notification-toggle` @ `4f14ad6`. Verification commands are
at the bottom.

---

## 1. What the switch writes

| Layer | Location | Value |
| --- | --- | --- |
| Device (instant) | `localStorage['booking_notifications_enabled']` | `'on'` / `'off'` |
| Account (authoritative for servers) | `auth.users.raw_user_meta_data.booking_notifications_enabled` | JSON **boolean** `true` / `false` |

The account write is `supabase.auth.updateUser({ data: { booking_notifications_enabled: <boolean> } })`
from `src/lib/notificationPreferences.ts`. `updateUser` **merges** `user_metadata`
server-side (it does not replace it), so `full_name`, `phone` and every other key
survive the toggle.

## 2. Three-state semantics — the rule the device app must implement

| Metadata state | Meaning | Owner alerts (booking / reminder / payment) |
| --- | --- | --- |
| `false` (or `'off'`/`'0'`/`'no'`/`'disabled'`/`'false'`) | owner explicitly switched notifications OFF | **suppress** — do not deliver, do not display |
| `true` (or `'on'`/`'1'`/`'yes'`/`'enabled'`/`'true'`) | owner explicitly switched notifications ON | **deliver** |
| key missing, `null`, `''`, or any unrecognised value | owner never expressed a choice | **deliver** (default enabled) |

**Never treat "missing" as off.** A brand-new owner who has never opened
`/notifications` has no metadata key at all; defaulting that to "off" would
silently drop every salon alert — the worst possible failure mode. This is the
one rule both the web client and the Edge guard already enforce:

- server guard `supabase/functions/_shared/bookingNotificationPreference.ts` →
  `ownerBookingAlertsEnabled()` returns `true` unless the value is exactly false.
- browser `readNotificationMetadata()` returns `null` (no account choice) for
  missing/`null`/`''`/unrecognised values, so a fresh device adopts the account
  value and never invents one.

The browser's *local* default for an unknown local value is `off` (no opt-in on
this device), while the *server* fails open. The asymmetry is intentional and
documented in code; it never changes what the device app should do.

## 3. After `updateUser` and session refresh — verified behaviour

Checked against the real `@supabase/supabase-js` client with a stubbed transport
(`/auth/v1/user` PUT + `grant_type=refresh_token`), not mocked at the JS level:

1. `updateUser({ data: { booking_notifications_enabled: false } })` →
   the returned `user.user_metadata` already carries `booking_notifications_enabled: false`,
   and `supabase.auth.getSession()` reflects it **immediately** (no refetch needed).
2. A later `refreshSession()` / token refresh returns the **server** metadata
   verbatim, so a change made on another device or in another tab propagates on
   the next refresh.
3. `user_metadata` is merged, not replaced: sibling keys are preserved.
4. The device app therefore **must not cache the preference across sessions**.
   Re-read `session.user.user_metadata.booking_notifications_enabled` after
   every `onAuthStateChange` event and after every refresh/token renewal; a stale
   cached `true` would keep alerting after the owner turned the switch off.

Observed event → call mapping for the toggle:

```
signIn → POST /auth/v1/token?grant_type=password
toggle → PUT  /auth/v1/user            { data: { booking_notifications_enabled } }
refresh → POST /auth/v1/token?grant_type=refresh_token   (returns server metadata)
```

## 4. Where the device app should read it

The pairing token (`nexora_create_notification_link()`, 64 hex) is a one-time
device credential; it does **not** carry the preference and is intentionally not
gated by the switch (`BusinessNotificationLink` keeps pairing available while
alerts are off). Do not treat a successful pairing as consent to alert.

The device claims the token, learns the `owner_id`, and must resolve the
preference server-side — reading `user_metadata` from its own backend, not from
whatever it cached locally:

```
# Authoritative: the typed preference table (20261204150100)
GET /rest/v1/notification_preferences?owner_id=eq.{owner_id}   # service role
  → booking_enabled, reminder_enabled, payment_enabled   (booleans, NOT NULL)

# Or through the audited helper, which applies the fallback rules for you:
POST /rest/v1/rpc/owner_notification_preference   { p_owner_id }
  → { booking, reminder, payment, source: 'table' | 'metadata' }  |  null

# Legacy fallback, only when the table has no row:
GET /auth/v1/admin/users/{owner_id}          # service role only
  → user.user_metadata.booking_notifications_enabled   (boolean | missing)

decision = (no explicit false anywhere) ? DELIVER : SUPPRESS
```

The shared TS helper for a JS/Deno worker is
`supabase/functions/_shared/bookingNotificationPreference.ts` →
`ownerBookingAlertsEnabled(user)` / `resolveOwnerBookingAlerts(service, ownerId)`.
A native app or non-JS backend reimplements the same three-state rule above.

## 5. What happens to IN-APP history when alerts are off

Distinguish **delivery** from **history**. The switch promises *"No booking or
payment alerts will be sent to this device."* It should silence pushes,
sounds and toasts. Whether the app still lists the booking in its own inbox is a
product decision — recommended: keep history visible (read-only), suppress only
the alert. Never delete booking rows because a preference is false.

## 6. Verified in this repository

| Claim | Status | Evidence |
| --- | --- | --- |
| Only explicit `false` suppresses | ✅ enforced | `_shared/bookingNotificationPreference.ts` (`!== false`), suite asserts `true`/`false`/`undefined` |
| `undefined` defaults to enabled | ✅ enforced | guard test group "undefined defaults to enabled" |
| `updateUser` merges and is reflected immediately | ✅ verified | real supabase-js + stubbed transport |
| Refresh returns server metadata | ✅ verified | `refreshSession()` round trip |
| Browser and Edge read the same key, same tri-state | ✅ enforced | `verify-notification-connect-route` + `verify-booking-notification-guard` |
| No server-side sender alerts the owner yet | ✅ audited | `docs/BOOKING-NOTIFICATION-CONSUMERS.md` |
| Pairing mint is SECURITY DEFINER, `search_path = ''`, EXECUTE to `authenticated` only | ✅ enforced | `verify-notification-db-access` (§7.1) |
| Inbox is owner-scoped; cross-owner read/update/insert all denied | ✅ enforced | `verify-notification-db-access` (§7.2) |

## 7. Database contract (was: gaps found during this audit)

Two gaps were found by replaying the production DDL. Both are now closed by
version-controlled migrations and re-proven offline against a real PostgreSQL
replay (`scripts/verify-notification-db-access.mjs`, 37 checks).

### 7.1 Pairing-token mint — live only, **not** in the migration chain

`public.nexora_create_notification_link()` exists in production but **not** in
`supabase/migrations/`. Nothing in this repository creates it, and it must not be
assumed to match any file here.

Production shape, read from the live database:

| Object | Actual definition |
| --- | --- |
| `public.nexora_create_notification_link()` | `security invoker` wrapper, no arguments, `set search_path = ''`, body is `select nexora_push_private.create_link()` |
| EXECUTE | `postgres`, `service_role`, `authenticated` |
| `nexora_push_private.create_link()` | `security definer`, mints the token and writes the pending pairing row |
| `nexora_push_private.tickets` | `code_hash text`, `user_id uuid`, `expires_at timestamptz`; RLS on — the device redeems the code through `bridge()` |
| `nexora_push_private.links` | `source_user_id uuid`, `site_user_id text`, `linked_at timestamptz` — a paired device |

> **Discarded draft.** An earlier revision of this branch carried
> `20261204080000_nexora_notification_link_mint.sql`, which **replaced** the
> wrapper with an insert into a new `public.studioflow_notification_links`
> table. That table does not exist in production, so applying it would have
> broken the working "Create pairing link" button. The migration was deleted
> unapplied and the button is untouched.

The owner is always taken from `auth.uid()` inside `create_link()`, so a caller
cannot mint a token for somebody else. Minting never invalidates a previously
issued token — reconnecting a second device leaves the first working until it is
replaced.

### 7.2 Owner in-app inbox — `20261214030000_studioflow_in_app_booking_notifications.sql`

**Production moved ahead of this repository, and the source has since landed.**
An earlier draft on this branch (`20261204150001`) assumed the original baseline
shape: `user_email` text NOT NULL, `is_read` boolean, four owner policies, and an
email fallback in the select policy. Production had already restructured the table
with `20261214030000_studioflow_in_app_booking_notifications`, whose source file
was missing from this repo until PR #330 added it. That migration is the
authority; it changed the table as follows:

| Change | Columns |
| --- | --- |
| removed | `user_email`, `is_read` |
| added | `type`, `link`, `booking_id`, `dedupe_key`, `read_at` |

It also rewrote the body of `studioflow_private.dispatch_subscription_notifications()`
off the two dropped columns — raising rather than silently skipping the rewrite if
the function body is unrecognisable, which is why shipping a stale draft of this
migration would have been dangerous.

It also added `in_app_notifications_booking_type_check`,
`in_app_notifications_internal_link_check`, a partial unique index on
`(owner_id, dedupe_key)`, a partial index on unread rows, and the trigger
`studioflow_booking_in_app_notifications` → `studioflow_private.enqueue_booking_in_app_notifications()`
(`SECURITY DEFINER`, empty `search_path`). Replaying the old draft against this
table fails on `user_email`.

#### The live access model

Policies dropped from four to two, and that is deliberate — INSERT and DELETE
have **no permissive policy**, so RLS refuses both for browser roles. Rows are
written only by the `SECURITY DEFINER` trigger above.

| Privilege | `authenticated` |
| --- | --- |
| `select` | yes |
| `update (read_at)` | yes, column-scoped — mark-as-read only |
| `insert` | **no** — the old policy let any signed-in user forge a notice to themselves |
| `delete` | **no** — history is not client-destroyable |
| `truncate`, `references`, `trigger` | no |
| `anon` | nothing at all |

| Policy | Command | Rule |
| --- | --- | --- |
| `notifications_select_owner` | select | `owner_id = auth.uid()` |
| `notifications_update_owner` | update | `using` sees only still-unread own rows; `with check` requires the row to stay owned and become read |

The update policy encodes the transition rather than the column: unread in, read
out. Combined with the column-scoped grant, an owner can mark a notice read and
**cannot** un-read it, rewrite the message, or re-address it. Ownership is by
`owner_id` alone — there is no email fallback left to fence off, because
`user_email` no longer exists.

#### Known gap: nothing displays it

No component in `src/` reads `in_app_notifications` (verified: no
`.from('in_app_notifications')`, no notification-bell or inbox component). The
trigger writes rows that no UI shows, and the live table holds 0 rows. The table
is a half-built feature: the write path exists, the read path does not. Granting
read access does not mean an inbox should be muted when the switch is off — but
until a UI exists this access model is correct rather than observable.

### 7.3 Not a bug: the Android push enqueue trigger is customer-only

`studioflow_android_booking_push` on `public.studioflow_bookings` enqueues with
`customer_id`: it is the customer app's queue, not an owner alert path. The
comment in `backend/studioflow-android-foundation.sql` claiming "the enqueue
trigger is intentionally not attached" is stale — the migration attaches it.
