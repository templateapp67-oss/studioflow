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

### 7.2 Owner in-app inbox — `20261204150001_in_app_notifications_owner_access.sql`

The baseline created `public.in_app_notifications` with RLS and four policies but
issued **no `GRANT`**, so `authenticated` held zero privileges and an owner reading
their own row got `permission denied for table in_app_notifications`. The
subscription worker (service role) was the only writer.

| Privilege | `authenticated` |
| --- | --- |
| `select` | yes |
| `insert (owner_id, user_email, title, message, is_read, created_at)` | yes, column-scoped |
| `update (is_read)` | yes, column-scoped — a client can mark read but cannot rewrite the message |
| `delete` | **no** — history cannot be destroyed by a mis-tap (service role can still purge) |
| `truncate`, `references`, `trigger` | no |
| `anon` | nothing at all |

Policies are all `to authenticated` (the baseline's were implicitly `PUBLIC`) and
all four are `owner_id = (select auth.uid())`:

| Policy | Command | Rule |
| --- | --- | --- |
| `notifications_select_owner` | select | own row, **or** an unattributed row (`owner_id is null`) whose `user_email` equals the JWT email |
| `notifications_insert_owner` | insert | `with check (owner_id = auth.uid())` — a null owner is no longer accepted |
| `notifications_update_owner` | update | `using` and `with check` both scope to the caller, so a row cannot be re-attributed |
| `notifications_delete_owner` | delete | own row, by id only (no email fallback) |

The email fallback survives for rows the worker may have written without an
owner id, but it is fenced behind `owner_id is null`: an already-attributed row
can never be surfaced to a different email. The migration also backfills
`user_email` from `auth.users` for attributed rows that are missing it, so an
older notice cannot stay invisible to its owner.

Delivery, not history, is what the toggle controls (see §5) — granting read
access here does not mean an in-app inbox should be muted when the switch is off.

### 7.3 Not a bug: the Android push enqueue trigger is customer-only

`studioflow_android_booking_push` on `public.studioflow_bookings` enqueues with
`customer_id`: it is the customer app's queue, not an owner alert path. The
comment in `backend/studioflow-android-foundation.sql` claiming "the enqueue
trigger is intentionally not attached" is stale — the migration attaches it.
