# NEXORA Phase 06 registration rollout

**Status** · Started · PR #208

## First change

Workspace hydration no longer copies the Supabase sign-in email into the business email field. Business email comes from an explicit draft value, including a deliberately cleared field. Existing saved contact values are preserved. The workspace save RPC still mirrors the business phone and WhatsApp into the shared profile, so their existing fallback is preserved until those writers and consumers can be separated without erasing existing contacts.

The existing setup shows where the public owner or artist name, profile photo, business phone, WhatsApp and optional business email belong. Independent professionals can use their own business or artist name in the existing workspace. Contact visibility still follows each template's publication rules.

## Acceptance criteria for the rest of Phase 06

| Area | Existing path | Acceptance check |
| --- | --- | --- |
| Owner registration | Email/password and Google signup in `AuthPage` | Preserve redirects for plan, template, existing owner and referral entry. Reuse the existing Supabase account and check email confirmation from Auth. Verify the configured email confirmation flow in staging. |
| Mobile verification | Business phone and WhatsApp can be edited. A saved business number is not proof of identity. | Link or verify a mobile number on the current authenticated account using the approved Auth SMS configuration. Test invalid and expired codes, resend limits, duplicate numbers and number changes. Keep verification evidence separate from website fields. |
| Business location | Business details and branch location editor | Accept a valid business location through manual entry, with map confirmation where supported. Test draft save, reload, explicit approval to publish the display location, and shared or appointment-only workspaces. |
| Public photos | Existing owner photo upload | Ask for a photo intended for the website. Test supported formats and limits, replace/remove behavior, and published projection. Keep verification documents out of public photo storage. |
| Solo artist | Shared owner workspace | A single operator can complete registration with a public artist name and business contact. Confirm the setup does not require extra staff accounts. Booking availability is covered by the later central booking phase. |
| Existing workspaces | Saved draft and public projection | Reopen an older draft with intentional contact values or cleared fields. Review and republish if a previously saved contact should be removed. Never infer verification from a legacy contact value. |

## Email verification screen

An email signup waiting for verification opens a dedicated code screen. Signing in again with a pending email/password account reopens the same screen when Supabase returns `email_not_confirmed`. The screen accepts a pasted code or OS autofill, keeps the code bound to the pending address, offers resend and change-email actions, and continues to the selected template, pricing or customer flow after verification.

## Verification

Run `npm run typecheck` and the existing `verify-profile-loading`, `verify-owner-signin-home-redirect` and `verify-google-oauth` scripts. The profile fixture covers new accounts, malformed or cleared contact fields, preservation of saved business email, and compatibility with existing phone and WhatsApp setup.

Resend is wired to the Supabase Auth Send Email Hook for signup email OTP and resend. See [Resend setup](RESEND_TRANSACTIONAL_EMAIL_SETUP.md). Hosted email activation and delivery verification require a verified sender and configured staging secrets. Mobile verification still requires an SMS provider. Hosted location and photo acceptance remain pending.

[Supabase Auth users](https://supabase.com/docs/guides/auth/users) · [Email confirmation](https://supabase.com/docs/guides/auth/auth-email-templates)
