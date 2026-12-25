# PR title
Fix customer profile loading for legacy contact collisions

# PR description

## Root cause

`/customer-app` calls the authenticated profile RPC, whose read-time upsert executed the customer contact `BEFORE INSERT` guard even when the customer row already existed. Duplicate legacy phone/WhatsApp contacts therefore surfaced as a hard profile-loading error. The pending unified-identity migration also synchronized shared profiles using guarded upserts during backfill; pre-existing duplicates could abort that migration. Neither a saved contact nor a booking ID establishes account ownership.

## Changes

- Avoid the contact-claiming upsert on existing profile reads. On the specific legacy collision, create only the current Auth user's contact-free customer profile and flag it for review; unrelated errors still propagate. Preserve the quarantine across unrelated Auth updates.
- Make the pending identity migration's shared-profile synchronization tolerate existing duplicate contacts while preserving safeguards on new contact claims. Normalize Indian `0091` legacy numbers consistently with `+91` in the contact guard.
- Offer Retry, account switching and Go to Home on profile-load failure; use a validated `?site=` for the salon storefront. Present review guidance and booking reference without granting access based on that reference.
- Preserve validated booking and salon navigation context across supported sign-in redirects and refresh profile state after session-token changes. No RLS policy is changed; no accounts, bookings or rewards are merged.
- Register the new migration and the revised pending migration checksum; provide a read-only release verification and incident runbook at `docs/runbooks/customer-profile-collision-release.md`.

## Verification

- `npm test`: TypeScript, Edge TypeScript, build and 297 verification scripts passed; nine environment-dependent browser/live/real-Postgres checks skipped.
- `node --import tsx --test tests/customerProfileCollision.test.ts`: booking ownership, invalid/multiple booking IDs, safe home and return paths.
- `node scripts/verify-customer-profile-collision-db.mjs`: disposable PostgreSQL-compatible migration chain, legacy duplicate backfill, quarantined hydration, repeated reads, unrelated Auth update, normalization, and anonymous denial.
- Read-only target preflight: prerequisite `20261214090000` is applied; both identity migrations are absent. Five normalized contact numbers span multiple accounts (23 account-number pairs); none includes a confirmed Auth phone. No live migration, post-flight or staging/browser test was performed.

## Staging / production manual checklist

- [ ] Confirm target project, actual migration history, checksums, backup/restore readiness, all pending dependencies, approval and exact-chain staging validation using the release runbook. Stop if the edited migration version is already applied.
- [ ] In staging, seed separate test accounts with colliding legacy contact formats; confirm profiles load for their own Auth UUID, contact conflict is reviewed, and no account or booking is merged.
- [ ] Open `/customer-app?tab=bookings&booking=<owned-test-booking>` and confirm the correct signed-in account sees only its own booking. Try the same link on a different account and confirm no booking details leak.
- [ ] Retry after an error and after session update; switch accounts using the original provider and confirm the booking ID survives supported authentication redirects.
- [ ] Confirm the review message and booking reference remain after an unrelated Auth update; verify phone linking is rejected for conflicting contacts, and successful OTP verification requires actual proof.
- [ ] On the error screen, test Go to Home without `site` and with a valid `?site=<test-salon>`; test invalid/duplicate site parameters and browser Back.
- [ ] Test email code, password, Google and email verification redirects against the staging Supabase redirect allowlist. Check expired session, network failure, keyboard accessibility and mobile layout.
- [ ] Run the runbook's post-release read-only checks and monitor errors; stop and follow its incident procedure if any check fails.
