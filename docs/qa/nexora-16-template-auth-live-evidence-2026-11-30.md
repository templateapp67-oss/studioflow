# NEXORA 16-template live authentication evidence

**Test date:** 30 November 2026 (Asia/Kolkata)  
**Target:** production NEXORA SalonOS at `https://nexorasalon.online`  
**PR:** [#219 — Add 16-template auth regression coverage and live evidence](https://github.com/templateapp67-oss/studioflow/pull/219)  
**Result:** **16/16 live template authentication journeys passed**  
**Cleanup:** completed; all 16 dedicated QA Auth accounts and their linked test account data were removed after evidence capture.

## Scope and method

Each template was exercised through the live owner signup and authentication UI using a separate `+qaNN` test identity delivered to the authorized QA inbox. The test used Supabase Auth's normal signup, email verification, resend, password-login and sign-out flows. The newest delivered OTP was entered only in the app verification form. No API or database operation was used to mark email addresses verified, create sessions, or bypass auth policy.

For each template the live journey covered:
1. Submit owner signup with that template's route query.
2. Reach the six-digit email verification screen.
3. Find the matching NEXORA verification email in the connected QA inbox.
4. Request a resend using the app's resend control and use the newest message.
5. Verify the email in the app and reach the authenticated owner flow.
6. Confirm that the intended template is selected and persisted in `studioflow_accounts.draft.profile.businessType`.
7. Refresh the authenticated session. When the app returned to the public homepage, use **Open Workspace** to restore the authenticated owner workspace.
8. Sign out, then sign in again with the same QA-only identity and confirm authenticated owner access.

Invalid/expired OTP handling was also observed: QA01 rejected an intentionally incorrect code, and QA07 rejected its expired code after a browser restart; both recovered using a fresh app-requested resend. No incorrect/expired code was treated as a pass.

## Per-template evidence

The message ID is the Gmail message identifier for the newest matching resend email searched by its QA alias. It is a delivery reference only; no OTP, password, access token, refresh token, or user UUID is recorded here.

| # | Template | Template ID | QA identity | Newest verification email message ID | Persisted template | Live result |
|---:|---|---|---|---|---|---|
| 01 | NEXORA Ziya Women’s Haircut Studio | `hair_salon` | `qa01` | `1a22d08e4c4735e7` | `hair_salon` | PASS |
| 02 | NEXORA Royal Blade Men’s Barber Shop | `barber` | `qa02` | `1a22d10cd913df9a` | `barber` | PASS |
| 03 | NEXORA Roop Mahal Beauty Parlour | `beauty_parlour` | `qa03` | `1a22d158ecaef12e` | `beauty_parlour` | PASS |
| 04 | NEXORA Pinky Nails Studio | `nail_studio` | `qa04` | `1a22d1b1aba59de6` | `nail_studio` | PASS |
| 05 | NEXORA Aura Unisex Salon | `unisex_salon` | `qa05` | `1a22d1e70e180121` | `unisex_salon` | PASS |
| 06 | NEXORA KeshKraft Men’s Hair Studio | `mens_hair_studio` | `qa06` | `1a22d2391042f88b` | `mens_hair_studio` | PASS |
| 07 | NEXORA Kesh Prakriti Hair Spa | `hair_spa` | `qa07` | `1a22d3e356e5f91f` | `hair_spa` | PASS |
| 08 | NEXORA Dermacure Aesthetic Clinic | `skincare_clinic` | `qa08` | `1a22d4951000fd76` | `skincare_clinic` | PASS |
| 09 | NEXORA Vogue Noir Makeup Studio | `makeup_studio` | `qa09` | `1a22d52258e37995` | `makeup_studio` | PASS |
| 10 | NEXORA Shringaar Royal Bridal Lounge | `bridal_lounge` | `qa10` | `1a22d544c97c1fb0` | `bridal_lounge` | PASS |
| 11 | NEXORA Prism & Chroma Hair Colour Studio | `hair_coloring` | `qa11` | `1a22d4ed42714e35` | `hair_coloring` | PASS |
| 12 | NEXORA Bodhi Tree Massage & Wellness | `massage_wellness` | `qa12` | `1a22d5573a33a70d` | `massage_wellness` | PASS |
| 13 | NEXORA Iron & Ink Tattoo Studio | `tattoo_studio` | `qa13` | `1a22d5821eb57ee2` | `tattoo_studio` | PASS |
| 14 | NEXORA Arch & Flutter Lash & Brow Bar | `lash_brow` | `qa14` | `1a22d595e4f58f40` | `lash_brow` | PASS |
| 15 | NEXORA Veda Sanjeevani Ayurvedic Spa | `ayurvedic_spa` | `qa15` | `1a22d5d5173d2e31` | `ayurvedic_spa` | PASS |
| 16 | NEXORA Aurelia Beauty Parlour | `aurelia_beauty_parlour` | `qa16` | `1a22d6840ba1da3a` | `aurelia_beauty_parlour` | PASS |

## Database verification before cleanup

Immediately before deletion, a read-only query of the 16 exact QA aliases confirmed for every row:
- `email_confirmed_at` was populated;
- `last_sign_in_at` was populated;
- a separate `public.studioflow_accounts` row existed;
- the saved `draft.profile.businessType` matched the intended template ID above.

The saved template values were reconciled after the browser tests. QA09, QA11, QA14 and QA15 had temporary mismatches caused by template selection during recovery; each was corrected through that account's normal workspace template picker, and the final read-only database check showed all 16 exact IDs matched before cleanup.

## Cleanup performed and verified

After capturing the evidence, the following cleanup was performed using exact email matching for the 16 aliases only:
- deleted the 16 rows from `auth.users`;
- removed their linked `public.studioflow_accounts` and other Auth-owned data through the database's declared cascading foreign keys;
- explicitly deleted their 16 auto-created, zero-balance Bronze rows from `public.nexora_food_loyalty_accounts`, because that table's `user_id` foreign key does not cascade.

Post-cleanup verification returned:
- remaining matching QA Auth users: **0**;
- remaining matching QA `studioflow_accounts` rows: **0**;
- remaining matching QA food-loyalty rows: **0**;
- original `templateapp67@gmail.com` Auth account: **1 row remains**.

No existing salon-owner or customer account was deleted or edited. No booking, appointment, payment, WhatsApp connection, customer record, or salon publication was created as part of these auth tests. Gmail inbox messages and provider audit/delivery logs were not deleted.

## Operational note

During recovery navigation, the app's password-recovery control was accidentally triggered for QA08 and QA15, producing reset-email notifications. Neither reset link was opened or used, and no password reset was completed. Both QA accounts were subsequently deleted during the exact-scope cleanup.

## Boundaries

This evidence records live authentication, inbox delivery/resend, template persistence, session refresh, sign-out and return-login behavior. It is not a separate two-owner live BOLA penetration test, a production booking/payment test, or a full salon publishing/onboarding completion test. The existing CI/preview evidence remains separate and was not rerun for this live auth task.

**PR handling:** PR #219 remains open and draft. No merge or production deployment was performed.
