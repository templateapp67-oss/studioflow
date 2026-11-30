# NEXORA 16-template live authentication verification

**Run date:** 30 November 2026 (Asia/Kolkata)  
**Environment:** Production NEXORA app and live Supabase Auth project; authorized Gmail QA inbox  
**Repository:** `templateapp67-oss/studioflow`  
**PR:** [#219 — Add 16-template auth regression coverage and live evidence](https://github.com/templateapp67-oss/studioflow/pull/219)  
**Scope:** per-template owner signup, verification email delivery, OTP rejection/verification, resend, password login, logout, session refresh/rehydration and owner-workspace redirect.

## Result

**16/16 live authentication journeys passed.** Each template used a separate newly created QA alias and owner account. Each account received a NEXORA verification email, used a fresh code obtained after the in-app resend action, completed email verification, and reached the signed-in owner workspace. Password login after sign-out, workspace/session restoration and logout were checked for every template.

The account IDs and credentials were never included in this report. OTP values, passwords, reset URLs and access/refresh tokens are intentionally omitted. Resend provider message IDs below are delivery evidence only; they are not authentication tokens.

## Template-wise live evidence

All routes below were opened with their corresponding `template` query value. Provider status is `delivered` for the listed latest verification message. The app's resend control was exercised before the accepted OTP was entered.

| # | Template | Template ID | Resend verification email — Resend ID | Live result |
|---:|---|---|---|---|
| 01 | NEXORA Ziya Women’s Haircut Studio | `hair_salon` | `01a22d08-dd41-7bfc-9ad8-b392652d2097` | **PASS** — signup; deliberately incorrect OTP rejected; resend/new OTP accepted; owner workspace; refresh; logout; password login back to workspace |
| 02 | NEXORA Royal Blade Men’s Barber Shop | `barber` | `01a22d10-c899-7e5a-9a23-830769b4ecc8` | **PASS** — signup; resend/new OTP accepted; template-aware owner workspace; refresh; logout; password login |
| 03 | NEXORA Roop Mahal Beauty Parlour | `beauty_parlour` | `01a22d15-8931-724e-971a-cc511958eabd` | **PASS** — signup; resend/new OTP accepted in a clean browser context; owner workspace; refresh; logout; password login |
| 04 | NEXORA Pinky Nails Studio | `nail_studio` | `01a22d1b-1613-780b-9177-7828f98a1088` | **PASS** — signup; resend/new OTP accepted; template 04 shown in owner onboarding; refresh; logout; password login |
| 05 | NEXORA Aura Unisex Salon | `unisex_salon` | `01a22d1e-6b6e-7a4b-a9d1-e5ee426d2b1d` | **PASS** — signup; resend/new OTP accepted; template 05 shown in owner onboarding; refresh; logout; password login |
| 06 | NEXORA KeshKraft Men’s Hair Studio | `mens_hair_studio` | `01a22d23-8ae3-733a-8a06-0801f172bbcc` | **PASS** — signup; resend/new OTP accepted; template 06 shown in owner onboarding; refresh; logout; password login |
| 07 | NEXORA Kesh Prakriti Hair Spa | `hair_spa` | `01a22d3e-2c33-76b5-811c-86669b764aed` | **PASS** — first code expired during browser recovery and was rejected; fresh resend/new OTP accepted; workspace restored from the signed-in homepage; logout; password login |
| 08 | NEXORA Dermacure Aesthetic Clinic | `skincare_clinic` | `01a22d49-4cf8-7af4-b955-f6a661ccf22b` | **PASS** — signup; resend/new OTP accepted; clinic template shown in owner onboarding; password login; refresh/session restore; logout |
| 09 | NEXORA Vogue Noir Makeup Studio | `makeup_studio` | `01a22d52-1fce-79a5-8ef2-1388575a29d1` | **PASS** — signup; resend/new OTP accepted; makeup template shown in owner onboarding; refresh/home-to-workspace recovery; logout; password login |
| 10 | NEXORA Shringaar Royal Bridal Lounge | `bridal_lounge` | `01a22d54-4772-7765-9f13-8ae551b97a78` | **PASS** — signup; resend/new OTP accepted; bridal template shown in owner onboarding; refresh/home-to-workspace recovery; logout; password login |
| 11 | NEXORA Prism & Chroma Hair Colour Studio | `hair_coloring` | `01a22d4e-d072-70e0-ad0d-cc616a803cf4` | **PASS** — signup; resend/new OTP accepted; hair-colour template shown in owner onboarding; refresh/home-to-workspace recovery; logout; password login |
| 12 | NEXORA Bodhi Tree Massage & Wellness | `massage_wellness` | `01a22d55-6dba-797f-bb2f-38c29339638d` | **PASS** — signup; resend/new OTP accepted; wellness template shown in owner onboarding; password login; refresh/session restore; logout |
| 13 | NEXORA Iron & Ink Tattoo Studio | `tattoo_studio` | `01a22d58-1cb1-7ac3-a663-d3e468029011` | **PASS** — signup; resend/new OTP accepted; owner workspace; password login; refresh/session restore; logout |
| 14 | NEXORA Arch & Flutter Lash & Brow Bar | `lash_brow` | `01a22d59-599d-75f7-88a2-45191989ec6b` | **PASS** — signup; resend/new OTP accepted; owner workspace from signed-in homepage; refresh/session restore; logout; password login |
| 15 | NEXORA Veda Sanjeevani Ayurvedic Spa | `ayurvedic_spa` | `01a22d5d-4cc8-7ae4-86db-494a2f1879d1` | **PASS** — signup; resend/new OTP accepted; an initial credential entry was rejected; a reset-email request was accidentally triggered during recovery, but its link was not opened or used and no password reset completed; a later password login with the original QA-only credential, refresh/session restore and logout passed |
| 16 | NEXORA Aurelia Beauty Parlour | `aurelia_beauty_parlour` | `01a22d68-3654-7c29-b43e-1950c7bad2bd` | **PASS** — signup; resend/new OTP accepted; owner workspace; password login; refresh/session restore after the app's asynchronous workspace bootstrap; logout |

## Sanitized evidence and interpretation

- **Inbox ownership/access:** the authorized Gmail connection was readable before the first signup. Sixteen distinct plus-address aliases were used; the pre-existing base mailbox/Auth identity was not used as a test account or modified.
- **Delivery:** Resend provider records list a delivered verification email for each QA alias. The table records the provider's Resend email IDs for the accepted post-resend delivery. Some aliases also generated an earlier initial verification email.
- **OTP/security behavior:** the app rejected an intentionally incorrect code in QA01. A stale/expired code was rejected for QA07 after a desktop restart. Both journeys then continued using a newly requested code. No code was injected into Auth or verified outside the app UI.
- **Resend behavior:** the in-app resend control was used on all 16 journeys. Cooldown/countdown behavior was observed and respected; fresh delivery was checked in the connected inbox before entering the replacement code.
- **Login/session/logout:** each of the 16 QA identities completed a password login after signup/sign-out, owner-workspace access and an explicit sign-out back to the Auth form. Refresh tests allowed the app's asynchronous session/workspace bootstrap to finish before recording the result. Some refreshes first displayed the public homepage or a loading state; the signed-in workspace was then restored through the app's normal `Open Workspace` path. This transient route behavior is recorded rather than represented as an instantaneous redirect.
- **Reset-email note:** app navigation accidentally requested password-reset emails for QA08 and QA15. Neither reset link was opened or used, and no password reset was completed; both QA identities were later removed during cleanup.
- **Tenant/data scope:** all test owner names and salons were QA-prefixed. No bookings, payments, WhatsApp connections or customer records were created or edited. The prior read-only RLS/policy inspection and repository two-owner regression tests remain separate from this run; this run did not perform a destructive or read-based probe against existing customer/owner tenants.

## QA cleanup

The sixteen test identities were created solely for this run and were subsequently removed after verification.

- The exact QA alias set `templateapp67+qa01@gmail.com` through `templateapp67+qa16@gmail.com` was deleted from live Supabase Auth.
- Their test-owned profile/account rows and Auth child data were removed through the existing Auth cascade.
- The 16 non-cascading QA placeholder rows in `public.nexora_food_loyalty_accounts` were identified and removed for those QA user IDs.
- Before cleanup, all other inspected non-cascading foreign-key references to those QA users had a count of zero.
- Post-cleanup SQL reconciliation returned **0** matching QA Auth users, **0** QA `studioflow_accounts`, **0** QA `profiles` and **0** QA food-loyalty rows. The pre-existing base mailbox/Auth identity still returned a count of **1**.
- No pre-existing salon owner or customer account was deleted, updated or used as a test identity.

## QA password-recovery notes

- **QA08:** recovery navigation opened the in-app password-reset form and accidentally requested a reset email. The email's reset link was never opened or used, no password update completed, and the subsequent password login succeeded with the original QA-only credential.
- **QA15:** recovery navigation also accidentally submitted the in-app reset-email request. The reset email was received, but its link was never opened or used and no password update completed. The subsequent password login succeeded with the original QA-only credential in the isolated browser.
- **Reconciliation:** the earlier sentence claiming QA15 completed a password reset was inaccurate and has been removed. For both QA08 and QA15, the only reset action completed was requesting the reset email; neither identity's password was changed. Both temporary QA identities were deleted during the exact-scope cleanup.

These were recovery-navigation detours during QA, not successful password resets. No real customer or salon-owner password was changed.

## Existing automated and preview evidence

The repository-level regression check, previous required CI and Vercel Preview browser work remain as documented in the PR history. The existing preview tests cover all sixteen preview template surfaces and safe preview booking fixtures; they are distinct from, and do not substitute for, the live Auth journeys recorded above. No migration, Auth runtime implementation, payment, booking, WhatsApp or production business-data code was changed in this verification.

## Final status

**Live authentication: 16/16 PASS.**  
**QA cleanup: 16/16 Auth identities removed; QA-owned test rows reconciled to zero.**  
**PR status:** keep #219 open and draft. Do not merge or deploy without explicit owner approval.
