# Phase 08 Production Verification — 2026-12-10

**Release status: PASS**
**Project:** `zilwgiuiygqqardzutxi`
**Verification run:** [48502022013](https://github.com/templateapp67-oss/studioflow/actions/runs/48502022013)
**Verified branch commit:** `07dc8ac9f869500e9ce734553b5c11bc6c4864d3`
**Mode:** `verify_only` — no migration apply and no Edge redeploy in this final run.

## Totals

- **Required CI jobs:** 4/4 passed.
- **Production gate:** 1/1 passed.
- **Applied migration history:** 283 total; newest `20261210120200`; all three Phase 08 migrations present and ordered.
- **Pending executable production migrations:** 0.
- **Edge Functions verified:** 3/3 active, with the expected current versions, hashes, JWT setting, and import-map setting.
- **Safe live Edge requests:** 6 checks; **provider requests: 0**.
- **Rollback-only lifecycle smoke:** all 12 result fields passed, all 7 post-rollback synthetic-row counts were zero, and no provider work was dispatched.

## Production database

The production migration ledger contains the Phase 08 versions in order:

1. `20261210120000_studioflow_booking_slot_lifecycle.sql`
2. `20261210120100_studioflow_booking_lifecycle_push.sql`
3. `20261210120200_studioflow_booking_reminder_schedule.sql`

The final gate passed its read-only migration-history check and postflight contract assertions. Postflight covered the migration ledger, required function identities and definitions, table RLS, function ACLs, triggers, slot revision default, legacy receipt key, retry cron, and absence of smoke fixtures before execution. **No SQL was reapplied in run 48502022013.**

## Deployed Edge Functions

Supabase metadata, independently returned by the read-only project function listing, agrees with the exact-release assertions in the workflow:

| Function | Version | SHA-256 (`ezbr_sha256`) | Status | `verify_jwt` | `import_map` |
|---|---:|---|---|---|---|
| `studioflow-booking-emails` | 44 | `afcce644d00ceb32dc855c5243a52d78345d141c5fd8768989fc8d8b4151abcb` | ACTIVE | false | true |
| `studioflow-email-retry` | 35 | `cb20b94d7ad6e977cc4a2914c8798494e5b83e0b8f1acbdf7d996584c3131071` | ACTIVE | false | true |
| `studioflow-payments` | 142 | `3a6c0ab6e5d345836d0c54cc20fc506eeda20b03958a85bbda45b72cb3acf1c1` | ACTIVE | false | true |

The final `verify_only` run confirmed these exact versions and hashes without deploying them again. Safe live checks passed for booking-email health/configuration, CORS preflight, unauthenticated email rejection, payment health/configuration, and missing/invalid retry-worker tokens.

## Rollback-only production lifecycle smoke

The final live smoke ran a synthetic transaction with `supabase db query --yes`. The transaction raised its intentional terminal result exception; the CLI connection then rolled the transaction back. The test verified:

- revision progression `[1, 2]`, stable booking reference, old-pass rejection and new-pass issuance;
- reschedule and cancellation history, captured-payment refund retention, reminder supersession/replacement, and revision-bound push;
- zero provider requests and the expected rollback marker;
- after rollback, zero rows for each of: synthetic Auth user, booking, website, transactional email outbox, push outbox, payment order, and lifecycle delivery.

The fixture uses the synthetic owner's existing active branch and an explicitly non-template professional with scheduled availability. This avoids creating an extra branch on the production Free plan.

## Evidence and caveats

- The workflow uploaded non-secret report artifact **16381730527** (`phase08-production-verification`, 697 bytes) after the smoke passed. Local artifact download returned an external blob-store EOF; the uploaded artifact remains attached to the Actions run.
- The separate Hosted Preview provisioning/URL remains blocked by the previously observed HTTP 403. It was not counted as a production release check or as a passing preview.
- No provider request was sent. No migration or Edge deployment occurred during the final `verify_only` run.
- PR #302 remained open while this verification report was recorded; merging is a separate repository action after its current PR checks settle.

## Follow-up read-only capture — 2026-12-10 09:52 UTC

Capture run [48519044052](https://github.com/templateapp67-oss/studioflow/actions/runs/48519044052) downloaded the three active production Edge Function sources and ran the read-only database contract query. The captured migration ledger reported 283 applied migrations, latest `20261210120200`; queued reminders and push count were both zero. The four critical source files (`bookingConfirmationEmail.ts`, the booking-email handler, email-retry worker, and payment receipt worker) were byte-identical to the reviewed repository sources. Pattern scans found no raw credential values; the database snapshot did contain schema/security metadata and Vault secret **names** (not values), so the snapshot and source backups plus their recurring capture workflow were removed from the PR branch after review. No production write or provider call occurred during this capture.

The two separate local release-pending migrations (`20261210120300` social publication guard and `20261210120400` staff attendance) remain unapplied and require owner approval. Main's latest Production run still failed at migration-history verification; its Render Production Audit was cancelled after the failed gate. GitHub's available job details expose only the failed step name, while log download returns EOF, so the exact underlying error remains unresolved. PR #302 remains open; no main-readiness or merge claim is made.
