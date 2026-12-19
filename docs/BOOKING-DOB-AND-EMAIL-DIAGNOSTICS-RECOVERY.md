# Booking DOB and email diagnostic recovery

## Scope and release status

This change addresses two independent customer/owner UI failures. It preserves the booking/Auth ownership boundary and the booking-email dispatch authorization contract.

- Branch: `fix/booking-dob-sync-email-diagnostics-r2-20261217`
- Database migration: `20261218135544_customer_dob_sync_only_changed_contacts.sql`
- Migration checksum: `e121340a0bb7235f02bb60e0799aa91acb15766c359e7895bd3cde94c981a04f`
- The migration is registered in `docs/integrations/release-pending-migrations.json` as pending owner review.
- No migration was applied to staging or production. No production email was sent. No PR merge or deployment is part of this change.

## 1. DOB save error before Razorpay

### Root cause

`src/components/BookingModal.tsx:630-632` calls the authenticated RPC `studioflow_save_booking_birth_date(p_dob)` before reserving the booking, and maps every RPC error to the generic “Could not save your date of birth” message. The generic message hid database-trigger errors.

The DOB input is `type="date"`, required, and submits the browser's ISO `YYYY-MM-DD` value directly as the PostgreSQL `date` argument. `src/lib/customerBirthDate.ts:9-36` validates the calendar date and age boundary using UTC date parsing and an India-local “today” value. The existing DOB column is SQL `date`; the issue is not a DD-MM-YYYY conversion or a timezone shift. DOB is required by this booking form (although the database column allows NULL for older profiles).

The RPC exists in production. Its authenticated identity/ownership contract is retained. It writes the caller's DOB to that same caller's `studioflow_android_profiles` row. The failure path is in the profile synchronization triggered by that update:

- `supabase/migrations/20261214090000_unified_customer_auth_identity.sql:453-501` defines the Customer App → shared profile trigger. The original UPSERT assigned the phone and WhatsApp mirror columns on every profile update, including a DOB-only update.
- `supabase/migrations/20261214090000_unified_customer_auth_identity.sql:503-564` defines the reverse shared profile → Customer App trigger. The original mapper could also derive contact values from unchanged legacy columns during a DOB-only shared-profile update.
- `supabase/migrations/20261218135542_allow_legacy_customer_contact_profile_hydration.sql:116-206` contains the contact identity guard. It intentionally rejects a changed contact that conflicts with another account, except for the narrowly inventoried same-user legacy case. That guard must not be bypassed for real phone changes.

When the two profile rows contained different legacy contact values, a DOB save caused the sync trigger to try to rewrite phone/WhatsApp fields. The strict contact guard could then reject the unrelated DOB operation; in the reverse direction, unchanged shared values could be copied back over the customer profile.

### Fix

The new migration makes both synchronization directions delta-aware:

- The forward sync only updates phone/phone_number when the Customer App phone actually changed, and only updates WhatsApp/whatsapp_number when the Customer App WhatsApp actually changed.
- The reverse sync does not derive or write contact values unless one of the corresponding shared-profile contact source columns actually changed.
- Inserts still populate all available profile fields.
- Real phone and WhatsApp edits still execute the unchanged BEFORE triggers and contact identity guards.
- The synchronization functions remain trigger-only SECURITY DEFINER functions with client EXECUTE revoked. Auth UID ownership, RLS, date constraints, verified-phone rules, and the DOB RPC are unchanged.

The regression extends `scripts/verify-unified-customer-identity.mjs` to run the new migration against disposable PGlite state. It simulates divergent legacy contact values, changes DOB from each profile direction, checks that contact fields remain unchanged, then confirms a genuine conflicting WhatsApp edit still fails with SQLSTATE `23505`.

## 2. “A valid booking reference is required” in Environment Diagnostics

### Root cause

`src/components/EnvironmentDiagnostic.tsx:54` previously generated a synthetic reference such as `TEST-1234` for the diagnostic send. That value was passed as `bookingRef`.

Both protected send implementations require the UUID primary key of a real `studioflow_bookings` row:

- `server/bookingEmail.ts:157-186` validates the UUID, authenticates the bearer token, reads the booking using the caller JWT (therefore retaining RLS), checks that the caller is the booking's owner or customer, and requires any submitted recipient to match the email stored on the booking.
- `supabase/functions/studioflow-booking-emails/index.ts:126-168` applies the same UUID, JWT, booking visibility/ownership and stored-recipient checks.

The synthetic `TEST-####` value could never identify a row, so the endpoint correctly returned “A valid booking reference is required.” The endpoint was not missing a reference from the user by accident; the UI created a value that violated the API contract.

### Fix

The diagnostic card now asks for:

1. The real Booking ID (UUID), i.e. `studioflow_bookings.id` (not the human-readable booking reference shown on receipts).
2. The recipient email saved on that booking.

The UI validates the UUID shape before sending and passes the supplied ID. The owner/customer authorization and stored-recipient comparison remain exclusively server enforced. A successful test sends a real confirmation email to the existing booking's stored recipient and remains subject to the existing rate limits; this is not a mock/dry-run email.

The form now uses a single-column mobile layout. The email input is full-width, with the send button full-width on small screens and inline from the `sm` breakpoint.

## Regression coverage

- `npm run test:customer-identity` exercises the PGlite profile/identity regression, including both DOB sync directions and the unchanged contact guard.
- `npm run test:booking-diagnostics` validates DOB ISO-date/age handling, the form's real-UUID contract, responsive layout, both Node and Edge ownership/recipient checks, and runs the existing Node/Edge email parity suite.
- The existing email security suite continues to verify invalid booking references, JWT requirements, inaccessible bookings, recipient binding and rate limiting.

## Review boundary

The new SQL migration is pending owner review and requires the protected release workflow plus exact migration-chain validation before production use. This PR does not apply SQL, send a test message, merge to main, or deploy production.
