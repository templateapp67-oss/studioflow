# NEXORA Header, OTP and Performance Work — 30 November 2026

## Branch and scope

Branch: `feat/header-otp-performance-2026-11-30`, created from `main` at `5b3fe7fa9904edf0f3784b8e534977b4f58e172f`.

No production deployment, database migration, Auth hook configuration change, Resend webhook change, or merge was performed. PR #219 was left untouched (already merged/closed when inspected).

## Production performance baseline (before code changes)

Measured against `https://nexorasalon.online` before this branch's code changes.

| Homepage lab metric | Desktop | Mobile (Pixel 7 emulation) |
|---|---:|---:|
| Lighthouse Performance | 99/100 | 92/100 |
| LCP | 0.93 s | 1.06 s |
| FCP | 0.29 s | 1.06 s |
| CLS | 0.000 | 0.000 |
| Total Blocking Time | 0 ms | 349 ms |

These are single Lighthouse lab runs on the public homepage, not field Core Web Vitals. Lighthouse's lab interaction metric is not INP. Production TTFB curl samples from the BOM-region sandbox ranged about 128–380 ms on first/cold requests and 16–40 ms on warmed requests across `/`, `/salon-os`, `/pricing`, and `/privacy`. Those are origin-response samples, not field TTFB. Lighthouse lab's TTFB audit displayed "Root document took 0 ms" for these runs; it is not used as the origin TTFB figure.

## Performance scope and limitations

A template-level dynamic-import experiment reduced the client preview chunk in an isolated build, but it caused published salon server rendering to return an incomplete Suspense fallback and broke existing static-render/template verification. That experiment has been reverted from this branch. No code-splitting or post-change performance improvement is claimed.

Critical homepage hero loading behavior was not changed or converted to lazy loading. The image audit identified a small set of shared JPEG assets in the 700–850 kB range; WebP conversion was tested in the isolated sandbox but is intentionally not included in this PR because the generated binaries were not transferred into the branch. No asset-compression improvement is claimed here.

The public-production Lighthouse figures above are a pre-change baseline only. A comparable post-change run was not completed; the isolated manual Lighthouse trace attempt failed with Chromium `NO_NAVSTART`, and the PR's Lighthouse step was skipped after the booking-preview browser check failed. No production publish was made.

## OTP and email delivery evidence

- Supabase project `zilwgiuiygqqardzutxi` had an active `studioflow-auth-email-hook` (v17) when inspected.
- The latest available Supabase Edge Function sample contained 40 calls; all returned HTTP 200, with execution times around 219–415 ms. Supabase Auth logs did not expose a usable per-hook invocation identifier to join a given Auth request to a Resend message ID.
- Resend's sending domain `mail.nexorasalon.online` is currently verified and sending-enabled.
- Historical Resend `POST /emails` requests returned 403 at 06:27–06:29 UTC because the provider response explicitly reported that the sending domain was not verified at those timestamps. Later messages in the inspected sample were accepted and marked delivered. No bounce or post-verification provider rejection was identified in that sample.
- One delivered-event sample occurred about 1.54 seconds after the provider email creation timestamp. This is provider-event timing, not a joined Supabase-request-to-inbox measurement.
- The current Resend webhook points to `https://nexorasalon.online/`, subscribes only to `email.delivered`, and inspected event attempts received HTTP 405. It should be configured to the deployed `resend-webhook` Edge Function with relevant bounce/failure events enabled. The live webhook was not changed without approval.
- Earlier authorized QA recorded Gmail aliases only. No authorized Outlook or Yahoo test inbox credentials were available, so those inbox checks were not executed.
- The branch Auth hook now returns retryable HTTP 503 with a non-empty `Retry-After` header for transient Resend/network/timeout failures. Permanent provider 4xx responses retain the existing non-retryable Auth error envelope. The Resend idempotency key remains stable, the provider request deadline is 1.2 seconds, and Supabase Auth owns the bounded retry schedule. Existing OTP rate limits and resend cooldowns are unchanged.
- The source change is not deployed to production. Production hook deployment and post-deploy verification remain separate approval-gated steps.

A complete per-message request-to-inbox latency distribution, and therefore a measured under-10-second end-to-end OTP claim, cannot be derived from the current log joinability. Provider-event timing and Edge Function execution times are component signals, not an inbox delivery SLA.

## Verification

Focused checks on the branch workspace passed:

- `npm run lint`
- `npm run lint:edge`
- `node scripts/verify-resend-auth-email-hook.mjs`
- `node scripts/verify-nexora-16-template-auth.mjs`
- `node scripts/verify-nexora-site-header.mjs`
- `node scripts/verify-owner-navigation.mjs`
- `npm run build`
- `git diff --check`

The production build still reports the >500 kB main-entry chunk noted above. Full `npm test` was started but the Vercel sandbox timed out before completion/output could be collected; it is not reported as passing. Pull-request CI remains authoritative for the full suite.
