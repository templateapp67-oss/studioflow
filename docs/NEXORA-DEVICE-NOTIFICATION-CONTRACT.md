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
GET /auth/v1/admin/users/{owner_id}          # service role only
  → user.user_metadata.booking_notifications_enabled   (boolean | missing)

decision = value !== false ? DELIVER : SUPPRESS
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

## 7. Gaps found during this audit (not fixed here — they need a database change)

1. **`nexora_create_notification_link()` is not in `supabase/migrations/`.**
   It exists only in `backend/studioflow-android-foundation.sql`, which is **not**
   part of the ordered `supabase/migrations/` chain. If the function was never
   applied to the production project by hand, the "Create pairing link" button
   fails on a fresh deploy. Manual check:
   `select proname from pg_proc where proname = 'nexora_create_notification_link';`
   *Today the same button only compiles-out the `#connect=` flow from the web
   app; it is unrelated to alert delivery.*
2. **`public.in_app_notifications` is unreachable by clients.** The baseline
   migration creates the table, enables RLS and writes four owner policies, but
   issues **no `GRANT`** to `authenticated`. Verified by replaying the real DDL:
   `authenticated` holds zero privileges, the table ACL is `null` (owner-only),
   and an owner reading their own row gets
   `permission denied for table in_app_notifications` (insert fails too).
   An in-app owner inbox therefore cannot work until a migration adds
   `grant select, insert, update (is_read) on public.in_app_notifications to authenticated;`
   and an RPC or policy that lets a sender write for the owner.
3. **The Android push enqueue trigger is attached to *customer* pushes only.**
   `studioflow_android_booking_push` on `public.studioflow_bookings` enqueues a
   row with `customer_id` — it is the customer app's queue, not an owner alert
   path. Note the comment in `backend/studioflow-android-foundation.sql` claiming
   "the enqueue trigger is intentionally not attached" is stale: the migration
   attaches it. Not a correctness bug for this feature, but the comment should
   not be trusted as the current state.

None of gaps 1–3 are introduced by this branch; they are recorded here so the
device app's contract is not built on an unreachable inbox.

## 8. Manual QA (needs the real device app + a real account)

1. **Fresh owner, no metadata** → open the device app, make a test booking.
   *Expect:* alert delivered. Check `user_metadata` has no
   `booking_notifications_enabled` key beforehand.
2. **Switch OFF** → dashboard `/notifications`, toggle off, confirm
   *"Notifications turned off."* → create a booking, a reminder, and a payment.
   *Expect:* nothing alerts on the device; in-app history (if shown) still lists
   the booking.
3. **Switch ON** → toggle on, accept the browser prompt. Create the same three
   events. *Expect:* alerts arrive.
4. **Cross-device propagation** → toggle OFF on device A, toggle ON on the web,
   wait for a token refresh on device A (or force sign-out/in). *Expect:* device
   A follows the account value on refresh, not a cached one.
5. **Account sync failure** → block `PUT /auth/v1/user` (offline) and toggle.
   *Expect:* the web switch stays where it was clicked and shows *"Saved on this
   device, but could not sync to your account. Try again."*; the device app keeps
   its last known account value (the mirror never landed).
6. **Permission blocked** → block notifications in browser settings, toggle ON.
   *Expect:* switch stays ON with *"browser alerts are currently blocked…"*; the
   account mirror still writes `true` (blocked browser ≠ opt-out).
7. **Repeat after force-stop** → kill and reopen the app between 2 and 3.
   *Expect:* no stale cached preference; the app re-reads metadata on launch.

## 9. Verification

```bash
npx tsx scripts/verify-notification-connect-route.tsx   # 121 checks: UI + tri-state metadata
node scripts/verify-booking-notification-guard.mjs      # 14 groups: Edge guard, true/false/undefined
npm run typecheck
npm run build                                           # includes the Node-20-safe prerender
```
