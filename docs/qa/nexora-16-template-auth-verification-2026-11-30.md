# NEXORA 16-template authentication verification

**Rechecked:** 30 November 2026 (Asia/Kolkata)  
**Repository base:** main at 2e56bd7070fc29962f7db146fa924da48db9f4ff  
**Scope:** owner signup/login, Supabase Auth email OTP, resend, logout, tab session persistence, dashboard/template redirect and tenant isolation.  
**Important:** This report distinguishes repository/live-service evidence from a completed per-template browser journey. It does not mark a UI test passed when no browser session was available.

## Current result

The 16 templates are catalogue entries rendered by the same StudioFlow application. They do not each create an independent auth provider. The owner auth entry routes /login, /sign-in and /sign-up map to one prerendered login document and one shared AuthPage. That page calls the single browser Supabase client for signup, OTP verification, resend and password login. The root client uses Supabase Auth session persistence with the sessionStorage-backed adapter.

The production email path is also present: Supabase's studioflow-auth-email-hook was observed ACTIVE, version 17; the Resend sender domain mail.nexorasalon.online was observed verified with sending enabled. Supabase auth logs showed 21 run_hook events in the inspected 24-hour window. Resend returned four delivered verification-email records on 30 November.

These facts establish a functioning shared integration and provider-side delivery for those four messages. They do not prove that each recipient opened an inbox, entered an OTP, successfully verified, exercised resend, or reached the intended dashboard.

## Template-wise status

The same shared auth path serves all 16 entries. Static mapping is checked by scripts/verify-nexora-16-template-auth.mjs; live interaction still needs to be executed against each template's signup URL.

| # | Template | Template ID | Shared auth mapping | Live signup → delivered OTP → verify/resend → login/logout/session/redirect |
|---:|---|---|---|---|
| 01 | NEXORA Ziya Women’s Haircut Studio | hair_salon | PASS — shared path | NOT RUN — browser journey not captured |
| 02 | NEXORA Royal Blade Men’s Barber Shop | barber | PASS — shared path | NOT RUN — browser journey not captured |
| 03 | NEXORA Roop Mahal Beauty Parlour | beauty_parlour | PASS — shared path | NOT RUN — browser journey not captured |
| 04 | NEXORA Pinky Nails Studio | nail_studio | PASS — shared path | NOT RUN — browser journey not captured |
| 05 | NEXORA Aura Unisex Salon | unisex_salon | PASS — shared path | NOT RUN — browser journey not captured |
| 06 | NEXORA KeshKraft Men’s Hair Studio | mens_hair_studio | PASS — shared path | NOT RUN — browser journey not captured |
| 07 | NEXORA Kesh Prakriti Hair Spa | hair_spa | PASS — shared path | NOT RUN — browser journey not captured |
| 08 | NEXORA Dermacure Aesthetic Clinic | skincare_clinic | PASS — shared path | NOT RUN — browser journey not captured |
| 09 | NEXORA Vogue Noir Makeup Studio | makeup_studio | PASS — shared path | NOT RUN — browser journey not captured |
| 10 | NEXORA Shringaar Royal Bridal Lounge | bridal_lounge | PASS — shared path | NOT RUN — browser journey not captured |
| 11 | NEXORA Prism & Chroma Hair Colour Studio | hair_coloring | PASS — shared path | NOT RUN — browser journey not captured |
| 12 | NEXORA Bodhi Tree Massage & Wellness | massage_wellness | PASS — shared path | NOT RUN — browser journey not captured |
| 13 | NEXORA Iron & Ink Tattoo Studio | tattoo_studio | PASS — shared path | NOT RUN — browser journey not captured |
| 14 | NEXORA Arch & Flutter Lash & Brow Bar | lash_brow | PASS — shared path | NOT RUN — browser journey not captured |
| 15 | NEXORA Veda Sanjeevani Ayurvedic Spa | ayurvedic_spa | PASS — shared path | NOT RUN — browser journey not captured |
| 16 | NEXORA Aurelia Beauty Parlour | aurelia_beauty_parlour | PASS — shared path | NOT RUN — browser journey not captured |

## Live service evidence captured

- **Resend domain:** mail.nexorasalon.online — verified; sending enabled; region ap-northeast-1.
- **Supabase Auth email function:** studioflow-auth-email-hook — ACTIVE v17.
- **Supabase auth logs:** 21 run_hook actions in the inspected rolling 24-hour window.
- **Resend verification email events:** four messages with provider status delivered on 30 November 2026. Recipient identities and OTPs are intentionally omitted.
- **Historical provider errors:** eight Resend POST /emails calls returned 403 between 06:27 and 06:29 UTC on 30 November. The inspected response stated the sending domain was not verified. Later sends at 07:50 UTC onward returned 200, and Resend now reports the domain verified. This appears resolved by domain verification; no production auth settings were changed during this review.
- **Delivery interpretation:** Resend's delivered status is provider delivery evidence. It is not evidence that a human opened the mailbox or that the OTP was entered and accepted.

## Tenant isolation / session security evidence

Read-only inspection confirmed RLS enabled on the live profiles, studioflow_accounts, salons, services, branches, studioflow_websites, studioflow_bookings, studioflow_services and studioflow_branch_staff_members tables. The observed policies bind profile/account reads to auth.uid(); booking reads bind to owner/customer identity with additional branch-scoped staff policies; owner write policies constrain the owner or assigned branch. The restrictive MFA policy remains on owner account and booking paths.

Repository regression coverage already includes two-owner isolation, MFA gating, booking identity guards and domain-table RLS role tests. This is policy/configuration and automated-fixture evidence, not a fresh live two-account penetration test.

## Regression checks added for CI

scripts/verify-nexora-16-template-auth.mjs verifies:
- all 16 ordered template IDs resolve in the category catalogue;
- signup, OTP verification, OTP resend and password login use the shared Supabase client;
- the three auth paths share the login document and the template-specific redirect is retained;
- logout, session rehydration, sessionStorage token handling and the Resend Auth Hook remain wired;
- existing two-owner and domain RLS isolation suites remain present.

The repository runner discovers verify-*.mjs suites automatically, so the new check is part of npm test without changing unrelated package scripts. Existing verify-resend-auth-email-hook.mjs, verify-auth-storage.mjs, verify-auth-access-hardening.mjs, verify-domain-rls.mjs, verify-owner-signin-home-redirect.mjs and verify-password-reset.mjs continue to provide additional offline coverage.

## Vercel Preview browser evidence (separate from auth journey)

The fresh preview for this PR was deployed at commit 6ce1f969ba4c703f945189b06ab0de494c0e4f3b and the required **Preview Browser E2E (Playwright)** job completed successfully.

- **16/16 actual template previews:** Playwright opened each direct template preview iframe; all rendered the app banner and safe app-link targets. Template 06's custom account CTA was separately checked and did not navigate the iframe.
- **16/16 booking-preview fixtures:** service and example-slot flows rendered with payment disabled; the clinic unverified-demo path failed closed; the tattoo path used its non-paying shared preview. These runs made **zero template booking remote requests** and performed no reservation or payment write.
- **Customer directory:** the synthetic customer-directory path passed through a validated example slot and checkout summary to guest sign-in, without creating a reservation or payment.
- **Preview interaction / responsive checks:** the marketing and owner-route Playwright audit passed; Lighthouse mobile preview audit passed; template image/responsiveness audit passed.
- **Preview HTTP/SEO:** live preview route verification passed for 30 sitemap URLs, robots.txt, llms.txt, partner-rewards prerendering, X-Robots-Tag precedence and 12 redirect checks.
- **Workflow evidence:** [Vercel Preview workflow run 46400146239](https://github.com/templateapp67-oss/studioflow/actions/runs/46400146239) — all jobs completed successfully.

This preview evidence verifies template rendering and safe demo booking surfaces. It does not submit a real owner signup, receive/enter an OTP, request a resend, sign in as an owner, refresh an authenticated session, sign out or prove a per-template dashboard redirect.

## CI evidence

- `npm test` completed successfully: **214/214 verification suites passed**, including `verify-nexora-16-template-auth.mjs`; four node test files finished with zero failures.
- Six optional suites were skipped because they require standalone environment inputs: booking preview browser, live SEO HTTP, interaction responsiveness, responsive browser, PostgreSQL concurrency (also covered by the dedicated required CI job), and preview browser E2E (also covered by the dedicated Vercel Preview job).
- Dedicated required CI jobs passed: PostgreSQL booking concurrency; Supabase Free Plan migration validation; Windows PowerShell release/deploy contract; security scans (Semgrep and Gitleaks); high/critical dependency audit; Vercel Preview deployment and Playwright; Supabase Preview workflow.

## What remains before 16/16 can be called ALL GREEN

1. Run the actual browser journey with a controlled test inbox for each of the 16 URLs: signup; receive the newest six-digit OTP; reject an incorrect/expired OTP; verify the current OTP; request resend and verify the newer OTP; sign in; refresh/restore the session; sign out; confirm the expected template/dashboard redirect and no cross-tenant records.
2. Capture a unique test-run ID and sanitized evidence per template (route, timestamp, Resend delivery state/message ID, OTP verify result, redirect, session state and logout).
3. Run the two-account live isolation check using distinct test owners, without reading or altering customer records.
4. Wait for all required PR checks to complete. Merge only after owner approval; only then deploy and repeat smoke checks on production.

**Current honest score:** 16/16 shared auth architecture mappings inspected; 16/16 Vercel template preview browser checks passed; 4 delivered Auth emails observed at provider; **0/16 complete live authentication journeys recorded**. The overall authentication target remains open, not green.
