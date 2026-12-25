# Pending-migration release plan — 2026-12-17

## Status and guardrails

**Planning only. No migration was applied, no production write was made, and no release was authorized.** This plan is based on local migration sources plus read-only catalog/history checks. Disposable/staging PostgreSQL and the protected production parity URL are not configured, so this is not an apply runbook or evidence of staging approval.

The active branch is `arena/06f365c7-studioflow`. Keep the work on this branch; do not merge to `main` or create a PR unless separately requested. Keep phone sign-in disabled. Customer identity remains keyed only by the signed-in Auth user ID: do not merge accounts, match ownership by phone, or transfer bookings.

## Reconciled migration snapshot

**Current checked-in view: 327 executable migration sources; 302 versions in the offline applied-history union; 25 local pending entries (21 in restored history plus four supplemental entries).** Five of those 25 are `pending_owner_review`; 20 are recorded `approved_pending_apply`. This supersedes the original 317-source / 18-pending snapshot and reflects the five owner approvals recorded in the latest PR-branch ledger. A fresh read-only production history query in this pass returned 302 recorded migration rows and a targeted query found none of the 25 pending versions in live history. This reconciles migration-history status for the listed set only; it does not prove schema parity or staging safety.

A targeted read-only production query returned the exact rows for `20261218131716`, `20261218134235`, and `20261218135528`, with 302 total recorded rows through `20261218135528`. All three now have tracked source evidence in this checkout. The captured observation records mark them as direct read-only Supabase migration-table results: the archived production SQL for `20261218131716` matches its recorded production SHA-256, while its guarded executable replay source matches the recorded Git blob hash; the `20261218134235` and `20261218135528` sources also match their recorded Git blob hashes. This resolves the prior missing-source discrepancy for these exact versions. It does **not** prove full live schema parity or authorize applying any pending migration.

The four specifically reported StudioFlow drafts remain pending owner review and retain pre-hotfix timestamps earlier than the latest observed applied version. The `legacy_pre_hotfix` allowlist is an offline audit classification only; it is **not** permission to apply them or evidence that Supabase can safely deploy them out of timestamp order.

| Version | Migration | Owner-review scope | Local SHA-256 |
|---|---|---|---|
| `20261217110000` | `staff_public_projection_and_owner_payroll` | Remove broad anonymous staff reads while preserving tenant-scoped owner CRUD and payroll isolation. | `511bb88ba162eeaf7493460f265b61343229061ee0e48a4b24fb7e161c93e309` |
| `20261217120000` | `customer_profile_conflict_count_projection` | Return only the caller's count; never expose conflict phone values or other Auth IDs. | `1ca4515ae0a01248fbc7ad0323bf425fc293dc74fb4c0c092d62fa2b00fedf11` |
| `20261217130000` | `studioflow_save_booking_message` | Save a private note only to the caller's own pending booking; no direct booking-table grant. | `4dadfd38274294ba620191de36d8e8408eb830005ca080f8bb9434eb1f80f9a1` |
| `20261217140000` | `studioflow_whatsapp_booking_reminders` | Explicit-consent one-hour reminders; worker token and approved Meta template remain unverified gates. | `fe26807a7e1a8b73fda68a9bd629c10f64d007273d2407c6b8f6986210d45d92` |

There is **one additional current owner-review hold** beyond the four reported drafts: `20261218135529_customer_unified_identity.sql` (fresh review required despite prior approval). The five formerly held entries `20261218135545`–`20261218135548` (profile/contact recovery, reasserted guarded read/split save, verified-phone compatibility, and global phone/WhatsApp uniqueness) and `20261219193000_marketplace_partner_review_consent.sql` now have owner approvals recorded for their exact source hashes in the restored-history ledger. They remain `approved_pending_apply`, are not recorded as live-applied, and are still subject to exact-chain staging and the protected workflow. The marketplace review request does not activate enrollment, commission, or payouts. There are now five pending owner-review holds total (the four reported drafts plus `20261218135529`) and 20 approved-pending-apply entries. The 20 approved versions are `20261218135530`–`20261218135544`, `20261218135545`–`20261218135548`, and `20261219193000`. Do not treat these approvals as authorization to deploy the entire chain.

Retimestamp history preserves the originals outside the executable chain: `20261214100000` → `20261218135529` (now **pending owner review**); `20261217050000` → `20261218135541`; `20261217100500` → `20261218135542`; `20261217133000` → `20261218135543`; and `20261217161300` → `20261218135544`. The latter four are recorded as approved-pending-apply, not applied; their old SQL remains hash-pinned under `supabase/reconciled-migrations/` where applicable.

`20261205090000_harden_public_trigger_function_acls.sql` remains outside the executable chain in `supabase/pending-features/` under its sequence hold. `20261206002000_voice_phone_fixture_idempotency.sql` is test-only and is not a production migration.

## Hold-by-hold review and release plan

### 1. `20261218135529_customer_unified_identity.sql` (retimestamped from `20261214100000`)

- **Dependencies:** first in the identity series; it creates the private conflict inventory and the verified-phone identity contract used by later profile migrations.
- **Required review:** fresh owner/security review of the exact source hash; inspect its conflict inventory and normalization against the current Auth/profile data contract; verify the same-Auth-ID rule. Do not merge accounts, reassign a booking, or treat a legacy contact number as verified identity.
- **Validation:** `node scripts/verify-unified-customer-identity.mjs`, `node scripts/verify-customer-unified-identity.mjs`, and `node scripts/verify-customer-profile-auth-recovery.mjs`; then replay the exact predecessor chain on disposable/staging PostgreSQL and assert profile/booking ownership remains unchanged.
- **Post-apply:** verify conflict rows are private, the profile is still keyed by `auth.uid()`, verified phone uniqueness is enforced, and phone sign-in remains disabled.

### 2. `20261218135541_preserve_existing_workspace_name_claims.sql` (retimestamped from `20261217050000`)

- **Review state:** prior approval is recorded for this source hash, but it remains unapplied and is not authorization to release the full chain.
- **Dependencies:** relies on the existing workspace save RPC and normalized owner-name claim helpers; no identity merge is involved.
- **Required review:** confirm an unchanged/empty name does not submit a new claim or release the prior claim; an intentional rename still hits uniqueness checks; the site slug changes only through explicit publish.
- **Validation:** `node scripts/verify-owner-signup-name-uniqueness.mjs` (includes a replay of this migration) plus staging tests for unchanged-name saves, a conflicting rename, stale revision, and retained published URL.
- **Post-apply:** test one owner workspace save with a controlled staging account; compare profile claim, draft, storefront content, and slug.

### 3. `20261218135542_allow_legacy_customer_contact_profile_hydration.sql` (retimestamped from `20261217100500`)

- **Dependencies:** follows `20261218135529`; it reads the exact normalized phone and Auth-ID membership from `phone_identity_conflicts`.
- **Review state:** the ledger records prior owner approval for this exact source hash, but that is not current release authorization; replay and sequence approval remain required.
- **Required review:** preserve the exception's two-part predicate (exact conflict value **and** same customer Auth ID). New users, newly introduced numbers, and verified Auth phone linking must still fail closed.
- **Validation:** run `npm run test:customer-identity` and replay the identity/hydration sources together on disposable/staging PostgreSQL. Test an inventoried user's hydration succeeds, another Auth ID using that contact fails, and a new un-inventoried collision fails.
- **Post-apply:** confirm no conflict phone or other Auth ID is returned to the browser and the verified-phone guard remains strict.

### 4. `20261217110000_staff_public_projection_and_owner_payroll.sql`

- **Release state:** one of the four reported `legacy_pre_hotfix` drafts; its original version sorts before the latest observed applied migration. Keep it owner-gated; the verifier exception is not deployment permission.
- **Dependencies:** independent of the identity migrations; must be released with the already-updated `StaffPayroll.tsx` caller.
- **Required review:** inventory every production staff caller and the live RLS policy/grant set; confirm `staff_owner_all` checks the owner tenant in both `USING` and `WITH CHECK`, preserves owner CRUD only within that tenant, and does not widen public/private-column reads. Confirm attendance/invite paths and the public-site projection remain intact.
- **Validation:** `node scripts/verify-staff-private-access.mjs` passes its offline PGlite contract, including anon private-column denial, owner insert/update/delete, cross-tenant write denial, and owner-only payroll reads; it is **not** staging proof. Repeat against disposable/staging PostgreSQL and test public-site rendering.
- **Post-apply:** run the read-only queries in `supabase/verification/20261217_audit_dependency_post_apply.sql`; re-query live policies, table/column grants, and RPC execution grants before declaring the privacy finding closed.

### 5. `20261217120000_customer_profile_conflict_count_projection.sql`

- **Release state:** another `legacy_pre_hotfix` draft. Its timestamp sorts before the retimestamped identity source `20261218135529` that it depends on; the exact migration order is unresolved and blocks release. Do not retimestamp or apply it without owner-approved reconciliation.
- **Dependencies:** logically follows `20261218135529`; it extends the existing profile JSON using the private conflict inventory and leaves the public RPC signature unchanged.
- **Required review:** ensure the count is scoped to `auth.uid()` and returns no raw phone, conflict array, or other Auth ID; check that only the caller's current phone/WhatsApp values are counted.
- **Validation:** replay the identity migration and this migration in order on disposable/staging PostgreSQL; test zero/one/multiple conflicts, cross-user isolation, malformed profile inputs, and unchanged response compatibility.
- **Post-apply:** verify the caller sees only their own count through the existing profile RPC.

### 6. `20261217130000_studioflow_save_booking_message.sql`

- **Release state:** one of the four `legacy_pre_hotfix` drafts; it sorts before the latest observed applied migration and remains owner-gated until its deploy order is reconciled.
- **Dependencies:** independent of customer identity; requires the live `studioflow_bookings(id, customer_id, status, payload)` contract.
- **Required review:** preserve `auth.uid()` ownership and `status='pending'`; keep the 1–1000 trimmed-character validation; update only `payload.consultationMessage`; do not grant direct table access or modify price/payment/slot/status/identity.
- **Validation:** `node scripts/verify-booking-message-migration.mjs` passes offline PGlite ownership, state, validation, grant, and payload-preservation tests. Still replay it on disposable/staging PostgreSQL and test another user's booking, non-pending booking, empty/oversize note, and concurrent checkout.
- **Client behavior:** the modal now pauses checkout when a non-empty note cannot be saved because the RPC is absent, with retry/remove-note guidance; the missing-RPC condition no longer silently discards the note.
- **Post-apply:** test that an authenticated customer's note persists and only that note field changes; confirm cross-customer and direct-table writes are denied.

### 7. `20261217140000_studioflow_whatsapp_booking_reminders.sql`

- **Release state:** one of the four `legacy_pre_hotfix` drafts; it sorts before the latest observed applied migration and remains owner-gated until its deploy order is reconciled.
- **Dependencies:** requires the existing booking lifecycle, explicit booking-specific consent, tenant-connected Meta sender, and the one-hour scheduler path. It is distinct from booking receipts and marketing.
- **Required review:** retain owner review; independently verify that the dedicated Vault worker token matches the Edge worker configuration without exposing its value, and confirm the exact Meta template is approved for the target account/locale. Neither external gate is verified in this pass.
- **Offline validation:** `npm run test:whatsapp-booking-reminder` passes using local PGlite and mocked Meta only. It covers one-hour due timing, reschedule revision replacement, cancellation suppression, STOP suppression, consent/phone rechecks, and ambiguous-send review. It does **not** prove real schedule execution, delivery, webhook, or read receipt.
- **Deployment:** the worker was not deployed and is deliberately excluded from the generic production Edge allowlist until the worker-token configuration and approved template are independently confirmed. Do not treat the source assertion that it uses a template as approval evidence.
- **Post-apply/live proof:** only after owner approval and authorized staging setup, run `supabase/verification/20261217_audit_dependency_post_apply.sql`, `node scripts/verify-staff-private-access.mjs`, and `node scripts/verify-booking-message-migration.mjs` after the exact migration chain. Then verify schedule timing, reschedule replacement, cancellation skip, STOP suppression, and a controlled real Meta webhook delivery/read receipt. None of those live checks has run.

### 8. `20261218135545`–`20261218135548` customer identity recovery chain

Exact-hash owner approvals for all four sources are recorded as `approved_pending_apply` in `docs/integrations/restored-supabase-history.json`; the fresh production-history query found none applied. These are no longer owner-review holds, but approval does not authorize deployment: the exact predecessor chain, ordering, and behavior still require an explicitly authorized staging replay. The separate `20261218135529_customer_unified_identity.sql` remains a fresh `pending_owner_review` hold. Local checks (`npm run test:customer-identity`, including the PGlite recovery contract) pass offline; they do not prove remote migration order, live constraints, or data parity. Keep Auth-ID ownership strict, do not auto-merge users, and do not change account/booking ownership.

### 9. `20261219193000_marketplace_partner_review_consent.sql`

- **Release state:** owner approval for source SHA-256 `17ca584b3f33e2fbfdc5e071011a82c1972b1402c5ee822885434b69f413854f` is recorded in the restored-history ledger as `approved_pending_apply`. It is not recorded as live-applied. The migration records an owner-only, versioned agreement/review request; it does not enroll a partner, apply commission terms, or schedule a payout.
- **Staging validation:** confirm the `marketplace-partner-v1` agreement-version gate, owner-only access, repeat-safe request key, audit-event retention, and that enrollment/billing stay blocked until a separate owner approval.
- **Offline validation:** `node scripts/verify-marketplace-partner-application.mjs` exercises access control, idempotency, agreement validation, audit logging, and zero active commission using local PGlite only. It is not production or staging evidence.
- **Release gate:** keep the migration pending until an authorized staging replay verifies the existing commercial plan/audit schema. Do not apply as part of an unrelated release.

## Staging-first reconciliation and release gates

1. **Select an authorized non-production target first.** No authorized StudioFlow staging branch, disposable PostgreSQL URL, or staging credentials were available in this audit. The production project exposes only its default `main` branch, reported as `MIGRATIONS_FAILED`; a separate active project named `wacrm-test` has no branches and was not confirmed as an authorized StudioFlow staging target. An owner must identify the project/branch, verify it is non-production, and provision access through protected environment configuration. Do not use the production project as a test target.
2. **Reconcile histories before replay.** The current pass read the exact production migration rows and exact-version-queried all 25 pending entries; none of the pending versions appears in live migration history. The three previously called live-only versions have tracked, hash-reconciled source evidence as described above. Do not guess SQL, mark versions reverted, or run `supabase migration repair` to make counts match. Resolve the four `legacy_pre_hotfix` order conflicts explicitly; in particular, `20261217120000` logically follows `20261218135529` but its timestamp sorts before it. The verifier's allowlist is bookkeeping only.
3. **Record fresh owner decisions.** Review the five current `pending_owner_review` entries against their exact checked-in hashes (the four reported drafts `20261217110000`–`20261217140000` and `20261218135529`). Five additional exact-hash approvals for `20261218135545`–`20261218135548` and `20261219193000` are now recorded as `approved_pending_apply`; together with the original 15, 20 approved entries remain unapplied and still need exact-chain staging validation. Approval is not permission to deploy the entire set.
4. **Replay the exact candidate chain on staging.** Reconcile the full current set of 25 pending source versions, in an owner-approved order, with each predecessor and data contract present. Run migration-specific checks, ACL/tenant tests, booking-ownership tests, and repeat exact history queries afterward. PGlite is offline coverage, not staging evidence.
5. **Clear or explicitly scope schema debt.** A fresh read-only query against the production catalog reconfirmed 32 absent RPCs and eight absent relations (seven app relations plus backend-only `studioflow_clinic_service_audit`). The live `staff` table also still has anon/authenticated table-level and private-column SELECT grants plus the broad `staff_public_read` policy; this is a live access-control exposure. The 32-RPC/eight-relation cross-reference and 12/12 strict-gate self-test are offline evidence only. Run the live parity verifier with `REQUIRE_ZERO_TRACKED_SCHEMA_DEBT=1` against the authorized staging target and resolve each finding or put an individually justified, owner-approved entry in the inventory; do not disable the strict gate or infer parity from the fixture.
6. **Review production workflow semantics before dispatch.** The manual `apply_and_deploy` path pushes **every** unapplied migration under `supabase/migrations/`, not one selected hold. The strict zero-debt parity check runs after `supabase db push`; a failure blocks subsequent deployment but cannot undo SQL already applied. Do not dispatch while history drift, owner review, exact-chain staging, or known dependency debt remains unresolved.
7. **Keep external product/security gates closed.** Keep `studioflow-booking-whatsapp-reminder` out of the generic Edge deploy allowlist until a protected owner verifies the dedicated worker token and the approved Meta template/account/locale; do not reveal token values. Keep Ziya `loyalty_rewards` quarantined and do not apply its incompatible draft. Complete the Auth credential rotation/post-check runbook through protected Google/Supabase consoles, keep phone sign-in disabled, and avoid copying secrets into logs, PR comments, or the repository.
8. **Only after all gates:** obtain recorded owner approval, rerun CI, staging migration replay and live schema parity, then have the authorized owner use the protected production workflow with a reviewed all-pending scope. Run post-release ACL, RPC, relation, Auth, booking, reminder, and SEO checks. This document is planning only and does not authorize deployment.

### Paste-ready PR comment / owner checklist

> **Release remains blocked pending manual owner action:**
> - [ ] Identify and authorize a non-production StudioFlow staging target; confirm its project/branch and access path.
> - [ ] Preserve the source/hash reconciliation for the three previously live-only versions and approve the exact ordered migration set; record fresh owner decisions for the five remaining pending-review entries. Keep the 20 approved-pending-apply entries unapplied until staging and release gates pass.
> - [ ] Verify the approved Meta reminder template for the target account/locale and verify the dedicated worker token is present/configured without exposing its value. Keep the reminder worker gated until both are confirmed.
> - [ ] Rotate the potentially exposed Google OAuth/Auth email-hook credentials in protected consoles and complete the post-rotation sign-in checks; keep phone sign-in disabled.
> - [ ] Resolve or explicitly scope the 32 missing RPC/eight missing relation findings; pass staging replay and `REQUIRE_ZERO_TRACKED_SCHEMA_DEBT=1` before any production dispatch.
> - [ ] Keep Ziya `loyalty_rewards` quarantined. No production migration, Auth change, worker deployment, or live data change is authorized by this PR review.

## Checks already run for this plan

- `npm test` — PASS end-to-end: TypeScript and Edge typecheck, production build, built verification suite, voice and phone-receptionist tests, customer identity/recovery tests, and booking diagnostics. Ten environment-dependent checks were skipped (live Supabase, browser/preview, PostgreSQL concurrency, SEO HTTP, and live schema parity) because their targets/tooling are not configured.
- `npm run verify:security` — PASS: 3/3 static checks and 20/20 security suites.
- `node scripts/verify-supabase-migration-history.mjs` — PASS for 327 local sources against the checked-in captured ledger. The separate read-only production history queries are recorded above; this offline verifier does not prove live schema parity.
- `node scripts/verify-whatsapp-release-plan.mjs` — PASS: the checked-in ledger contains 302 recorded-applied versions and 25 pending entries; release approval and live apply remain separate.
- Current read-only production history queries — 302 recorded migration rows through `20261218135528`; the exact three later-version rows are present, and all three have tracked, hash-reconciled source evidence. A targeted query for all 25 current pending versions returned 0 production-history matches. This is migration-history evidence only; it does not establish live schema parity or staging readiness.
- Customer identity suite (`npm run test:customer-identity`) — PASS offline, including PGlite migration/recovery tests and booking ownership guards. `node scripts/verify-customer-profile-auth-recovery.mjs` also passes after the booking-tab exception was added.
- `node scripts/verify-staff-private-access.mjs` and `node scripts/verify-booking-message-migration.mjs` — PASS on PGlite only, including tenant-scoped owner CRUD and booking ownership; staging remains blocked.
- `node scripts/verify-audit-dependency-sources.mjs` — PASS, cross-references all 32 RPCs and eight relations to active/pending/draft/backend SQL; this is repository inventory only.
- `node scripts/verify-production-schema-parity-selftest.mjs` — PASS, 12/12; deterministic strict-gate fixtures reject known missing dependencies. Live `REQUIRE_ZERO_TRACKED_SCHEMA_DEBT=1` parity remains unverified without an authorized staging target.
- `node scripts/verify-production-release-modes.mjs`, `node scripts/verify-workflow-release-safety.mjs`, `node scripts/verify-edge-functions.mjs`, and `node scripts/verify-render-production-gating.mjs` — PASS.
- `npm run test:whatsapp-booking-reminder` — PASS on local PGlite and mocked Meta only; no live schedule or delivery proof. The worker remains excluded from generic deploy.
- The four specifically reported drafts `20261217110000`–`20261217140000` remain `pending_owner_review`; `20261218135529` is the fifth hold. Exact-hash approvals for `20261218135545`–`20261218135548` and `20261219193000` remain `approved_pending_apply` and unapplied. Read-only production history confirms the three previously sourceless versions are present and source-reconciled as documented above; none of the 25 pending versions is applied.
- A fresh read-only production catalog query against the tracked inventory confirmed 32 absent RPCs and eight absent relations. A separate read-only `staff` catalog query found RLS enabled but table-level SELECT and private-column SELECT privileges remain granted to `anon`/`authenticated`, and the broad `staff_public_read` policy remains. No customer rows were queried. This is live debt/exposure evidence, not a strict parity pass.
- `REQUIRE_ZERO_TRACKED_SCHEMA_DEBT=1 node scripts/verify-production-schema-parity.mjs` exits 2 because `SUPABASE_DB_URL` is unset; the production parity gate was not run against an authorized staging target. `node scripts/verify-production-schema-parity-selftest.mjs` passes 12/12 offline. The post-apply SQL and post-apply staging checks were not run because no staging target was authorized and these migrations remain unapplied.
- Current exact-head GitHub CI on `b3303ba7` passed the Full QA matrix (including Playwright/Lighthouse against the ephemeral local SSR preview) and Render exact-commit browser checks. In this workspace, `npm run qa:browser` skips because `PREVIEW_URL` and `PLAYWRIGHT_PACKAGE_ROOT` are unset and Playwright/browser binaries are absent; `LIVE_SEO_URL` is also unset. The CI pass does not establish live production SEO or staging parity.
- No production migrations, data, Auth settings, Edge Functions, or secrets were changed. The reminder worker is not deployed, the Vault secret-name check returned absent, and no reminder-template approval or real delivery/read-webhook evidence was verified. Auth credential rotation was not performed; phone sign-in remains disabled. Ziya `loyalty_rewards` remains quarantined.
