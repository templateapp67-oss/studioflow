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

## Performance scope and verification

A template-level dynamic-import experiment reduced the client preview chunk in an isolated build, but it caused published salon server rendering to return an incomplete Suspense fallback and broke existing static-render/template verification. That experiment has been reverted from this branch. No code-splitting or client-bundle reduction is claimed.

Critical homepage hero loading behavior was not changed or converted to lazy loading. The image audit identified a small set of shared JPEG assets in the 700–850 kB range; WebP conversion was tested in the isolated sandbox but is intentionally not included in this PR because the generated binaries were not transferred into the branch. No asset-compression improvement is claimed.

The corrected PR preview was measured with the repository's dedicated Lighthouse mobile workflow on 1 December 2026:

| Preview page | Performance | SEO | Accessibility | LCP | CLS | TBT |
|---|---:|---:|---:|---:|---:|---:|
| `/` | 100 | 100 | 100 | 1.055 s | 0.00000 | 49 ms |
| `/about` | 100 | 100 | 100 | 1.066 s | 0.00012 | 38 ms |
| `/pricing` | 98 | 100 | 96 | 1.079 s | 0.00006 | 160 ms |
| `/template-pages/hair-salon.html` | 100 | 100 | 100 | 1.827 s | 0.02251 | 34 ms |

These are single Lighthouse samples per route using simulated mobile throttling. Lighthouse TBT is a lab metric, not field INP. The scores document the corrected preview's current state; they do not establish a bundle-size or image-optimization gain from this PR. The public-production figures above remain a separate pre-change baseline and are not directly comparable to the preview's different run profile.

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

## Verification status from the first PR run

Passed on commit `6107fad`:
- PostgreSQL booking concurrency
- Windows production release/deploy contract
- Supabase Free Plan offline migration/publish validation
- Gitleaks secret detection
- Semgrep SAST
- High/critical dependency audit
- Vercel Preview build/deploy
- Preview HTTP/SEO verification
- Read-only Playwright storefront E2E and template image/responsiveness audit
- Responsive marketing/owner-route browser audit

The first full `npm test` run failed: 189 of 214 verification suites passed; 25 failed. The failures included published-site/static-render checks because the template lazy-import experiment returned incomplete Suspense fallbacks during SSR. Commit `8ce224d` reverts all 13 lazy template imports and the nested Suspense boundary; those suites must pass on the updated commit before merge.

The first preview browser run also failed at the KeshKraft guest preview's “Manage your customer account” CTA. Commit `8ce224d` restores that preview notice while retaining published Login/Sign Up and authenticated Bookings/Logout controls. The preview browser checks must pass again on the updated commit.

The Lighthouse step was skipped by the workflow after the booking-preview step failed. A separate manual trace attempt ended with Chromium `NO_NAVSTART`; no post-change Lighthouse or Core Web Vitals result is claimed. The production figures above remain a pre-change baseline only.

Supabase automatic PR preview creation remains skipped because the linked project is on the Free Plan. The separate offline Supabase migration/publish validation job passed; no live migration or production database operation was performed.

The earlier isolated checks for linting, edge lint/type checks, focused Auth-hook regression checks, site-header/owner-navigation checks, and the production build were run before the full CI failure surfaced. CI on the corrected commit is authoritative and must complete successfully before merge.

## Corrected-run interim results (commit `b5e1628`)

- The corrected preview browser workflow completed successfully: read-only storefront E2E, 16 template images/interactions, template preview and customer-directory booking flow, mobile Lighthouse, HTTP/SEO checks, and the responsive marketing/owner-route audit all passed.
- The mobile Lighthouse metrics are recorded in the performance table above.
- PostgreSQL booking concurrency, Windows release/deploy contract, Supabase Free Plan offline migration validation, Semgrep, Gitleaks, dependency audit, Vercel Preview deployment, and hero verification all passed.
- The full offline `npm test` suite passed 213/214 checks. The remaining failure was the `verify-website-wiring` assertion that expected one Dashboard tab total; the responsive header intentionally emits separate desktop/mobile navigation variants. The test is being updated to verify one Dashboard action per mutually exclusive breakpoint variant. The full suite must pass again on the new head before merge.

No production deployment, database migration, Auth hook configuration change, Resend webhook change, or merge was performed.
