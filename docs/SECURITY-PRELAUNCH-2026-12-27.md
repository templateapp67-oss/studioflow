# Pre-launch security notes

## Required environment variables
No production fallback exists in the browser client, `server/nexoraEnv.ts` or the rate limiter.
- Build: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (or `VITE_SUPABASE_ANON_KEY`).
- Server: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`); `SUPABASE_SERVICE_ROLE_KEY` for rate limits and signed uploads.
- Preview workflow: GitHub variables `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_ANON_KEY`. Unset means an offline placeholder.

## Release order
This release has one migration, `20270102120000` (duplicate enquiry guard). The additive table trigger preserves the existing RPC validation and rate limits, and also protects direct inserts.
- The production workflow blocks `apply_and_deploy` while it is `pending_owner_review`.
- Tattoo booking limits come from `20261228120000_iron_ink_booking_rate_limit` on `main`.
- Anonymous direct upload to `ink-references` stays open. Removing it is a follow-up release after the signed upload endpoint is live.

Edge Functions and their live JWT verification on 2026-12-29:
- on: `nexora-whatsapp-connect`, `nexora-mobile-qr`, `studioflow-campaign-whatsapp`
- off: `nexora-whatsapp-webhook`, `resend-webhook`, `studioflow-payments`

`nexora-whatsapp-webhook` and `studioflow-campaign-whatsapp` keep `main`'s error messages.

Compare live code with the repository before deploying; `nexora-whatsapp-webhook` was updated recently.

## Auth dashboard
Run `node scripts/check-auth-hardening.mjs`. Also confirm asymmetric JWT signing keys in the dashboard.
Do not enable CAPTCHA until the login, signup and OTP calls send `captchaToken`; they do not today, so enabling it would block sign-in.
Sessions are stored in `localStorage`, so any XSS could read them. Keep the CSP free of inline and unpinned scripts.

## Not covered
- Directory reads and `studioflow_owner_signup_name_availability` are called straight from the browser to Supabase; Express limits cannot see them. They need a Cloudflare rule on a proxy or a database-side limiter.
- `api/*` Vercel functions (preview only) bypass Express rate limits.
- Production public values remain (see the audit below).
- 226 foreign keys lack a covering index: `docs/SECURITY-FK-INDEX-GAPS.md`.

## Privileged function audit
No `admin_*` or `nexora_sec_*` function is executable anonymously. Caller checks were confirmed by pattern match plus spot reads, not a full review. No grants were changed.

## Hardcoded production values still present (not changed)
These are public values, not secrets, but they let a non-production host talk to production.
- `api/storefront.ts:32,35,36`: fixed URL, key and expected host; always reads production.
- `server/sitemap.ts:163,165`: falls back to production.
- `server/staffInviteEmail.ts:19-20,78-79,173-174`: falls back to production.
- `server/bookingEmail.ts:14-15,91-92`: falls back to production.
- `server/supabaseAuth.ts:31,62`: falls back to the key in `server/publicProjectIdentity.js:12-16`.
- `vercel.json:34`: a rewrite sends requests to the production `studioflow-payments` function.
- `supabase/functions/studioflow-map-locations/index.ts:5`: fixed publishable key.
- Project identity checks (intentional pins): `server/nexoraEnv.ts:11`, `src/lib/nexoraEnv.ts:12`, `server/aartiSarvam.ts:134`, `supabase/functions/_shared/subscriptionEnvironment.mjs:1`.
