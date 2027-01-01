# Nexora first-time Customer and Salon Owner WhatsApp registration

## Scope and behavior

When the registration feature is enabled, a first-time customer enters their
name, date of birth and WhatsApp number, consents to one verification message,
verifies the six-digit WhatsApp OTP, then continues with Google. There is no
new SMS or email OTP provider. Owner signup requires a WhatsApp proof with the email before Google or email/password registration; owner onboarding otherwise remains unchanged. Existing customer/owner/staff sign-in, booking, payments and Meta/AiSensy messaging are not changed. A newly authenticated Google identity reached directly
through sign-in must complete WhatsApp verification before customer activation.

The browser gets only a short-lived opaque proof; the OTP is not stored in
browser storage. For OAuth, the proof is kept in session storage and expires
at the challenge deadline. Changing the phone or losing the proof requires
verification again. The database consumes the proof once in the same
transaction as activation and customer profile creation. A failed transaction
does not consume it. A server-owned pending status gates customer access;
client metadata, session storage and the public project key do not grant
activation.

The server-only HTTPS transport uses the dedicated OpenWA app
`nexora-registration` in Baileys mode. It rejects redirects and unexpected
provider responses. The private challenge store uses domain-separated HMACs,
one active challenge per phone/subject, a five-minute deadline and a maximum
of five verify attempts. Initial rollout reservation quotas are 30/hour, 30/day and 150/calendar month (India time) globally,
and 3/hour and 5/day per phone or subject. These are the existing safety
limits, not guarantees of WhatsApp delivery or unlimited registrations.
A contact already claimed by a customer cannot start another first-time
registration OTP. Existing customer sign-in never asks for this OTP.
The signup form displays a disabled resend countdown for five minutes after
a successful send; it does not automatically resend. An incomplete signup
can request another OTP only after the cooldown, subject to existing quotas;
otherwise a missed message could permanently lock out a legitimate customer.

## Preview verification

Use only the dedicated StudioFlow Preview database and Preview credentials.
The guarded manual `initialize_studioflow_preview` workflow is an initialization
operation for that isolated database, not a production migration command.
Do not replay it against an already initialized database.

The isolated Preview signup was tested with the owner's consented WhatsApp
recipient and a real Google account: OTP delivery and verification, account
activation and My Bookings landing succeeded. The named Preview gateway is
a restricted HTTPS route; the administrator UI must not be publicly exposed.
Preview is not evidence of a production-ready always-online sender.

Local repeatable tests (no real messages, no hosted DB writes):

- `npm run test:openwa-registration` — transport, durable store, server HTTP,
  atomic activation, React consent/proof and regression checks.
- `PLAYWRIGHT_PACKAGE_ROOT=/path/to/pinned/playwright node scripts/verify-openwa-registration-browser.mjs`
  — actual signup and profile-completion UI, desktop and mobile, mock Auth,
  provider and Turnstile only. Optionally set `CHROMIUM_EXECUTABLE`.
- `npm run typecheck` and the existing hosted CI/Release Gate.

## Production readiness and rollout (explicit approval required)

The owner authorized the protected production release of #410 on 31 December. Owner-specific repairs must be released from the application source and canonical migrations through the same protected workflow. The feature is disabled by default in the
client, Edge Function and private database rollout table. The generic production deployment intentionally
excludes the registration Edge Function. Merging alone must not enable it.

Before a separate authorized release:

1. Verify the exact reviewed commit's hosted CI and Release Gate. Verify the
   production migration dry-run against the correct project and the normal
   production release/parity gate. Apply only approved canonical migrations.
2. Provision a durable, continuously available production OpenWA sender with
   a separate registration app/key, stable restricted HTTPS origin, persisted
   pairing state, monitoring and restart recovery. Do not depend on the
   owner's temporary Windows Preview process or expose its admin port.
   Verify health, ready sender, admin denial, unauthenticated OTP denial,
   and consented real send/verify/replay rejection. Capacity must fit the
   expected registration demand; keep the current limits unless reviewed.
3. Use production hostname `https://otp.nexorasalon.online` exclusively for the
   durable, restricted gateway. Configure the dedicated registration Edge Function in Production:
   - `NEXORA_REGISTRATION_OTP_ENABLED=false` initially
   - `NEXORA_REGISTRATION_ALLOWED_ORIGINS` (exact deployed HTTPS origins)
   - `NEXORA_REGISTRATION_TURNSTILE_SECRET` (matching public site key and
     `nexora-registration` action/hostname)
   - `NEXORA_REGISTRATION_PUBLIC_KEY` (the actual application's public project
     key, not a service-role key)
   - `NEXORA_REGISTRATION_OPENWA_ORIGIN`, `NEXORA_REGISTRATION_OPENWA_KEY`
   - `NEXORA_REGISTRATION_HMAC_KEY` and Vault
     `nexora_registration_hmac_key`: the **same** random 256-bit hex secret.
   Keep keys server-only; never commit or paste them into chat/logs.
   Deploy the dedicated Edge Function only when authorized.
4. Verify the production Google OAuth provider and exact callback allowlist
   without changing existing sign-in or exposing Preview credentials.
   For the protected GitHub `production` environment, set the exact production
   `VITE_SUPABASE_URL` and public `VITE_SUPABASE_ANON_KEY`; use a dedicated
   `VITE_NEXORA_REGISTRATION_TURNSTILE_SITE_KEY` matching the registration Edge
   secret, and `NEXORA_REGISTRATION_PRODUCTION_GATEWAY_ORIGIN=https://otp.nexorasalon.online`.
   Leave `VITE_NEXORA_REGISTRATION_OTP_ENABLED=false` for disabled staging.
   Only set it true in the coordinated approved rollout. The protected build
   preflight checks the gateway and paired sender, database RPC and dedicated
   Edge route with no OTP send; it fails closed for a Preview origin or
   unavailable production service. No lead/booking Turnstile key is changed.
5. Establish both private rollout cutoffs (new_customer_since and new_owner_since) at the approved activation time,
   preserving pre-cutover users. Enable Edge and database rollout in the
   controlled release window with the client. Confirm new-account OTP first,
   Google callback, successful activation, My Bookings, wrong/expired/replay
   rejection, and existing customer/owner/booking/payment regressions.
   Stop and investigate immediately if any check fails. Never send unsolicited
   customer OTP messages during testing.

## Recovery

During verification failure or gateway outage, do not turn off the database
guard alone: that would permit unverified new registrations. Keep existing
sign-in working and pause affected new registration traffic. Preserve the
original cutoff, activation records and proof history. Diagnose the actual
gateway/Edge/configuration cause; do not expose admin routes or extend OTP
lifetimes to work around it. Any full rollback to the legacy registration
policy must be separately approved and coordinated across client, server and
database. Never silently reset the cutoff or delete verified accounts.

No production activation is implied by Preview success, CI success or merge.
