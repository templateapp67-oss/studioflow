# Pending-migration release plan — 2026-12-17

## Status and guardrails

**Planning only. No migration was applied, no production write was made, and no release was authorized.** This plan is based on local migration sources plus read-only catalog/history checks. Disposable/staging PostgreSQL and the protected production parity URL are not configured, so this is not an apply runbook or evidence of staging approval.

The active branch is `arena/06f365c7-studioflow`. Keep the work on this branch; do not merge to `main` or create a PR unless separately requested. Keep phone sign-in disabled. Customer identity remains keyed only by the signed-in Auth user ID: do not merge accounts, match ownership by phone, or transfer bookings.

## Reconciled migration snapshot

Read-only queries against the reviewed production `supabase_migrations.schema_migrations` ledger now return **302 distinct applied versions** (min `20260928010916`, max `20261218135528`). Its three newest versions (`20261218131716`, `20261218134235`, `20261218135528`) have no executable source in this checkout; reconcile that live/local history drift before any release. A separate exact-version query confirmed all **18 locally listed pending versions** are absent from production, including the four requested migrations. The checked-in offline history verifier passes against its captured baseline: **317 executable migration sources = 299 captured applied + 18 pending**. That offline pass does not reconcile the three newer live versions.

The 18 local pending sources are represented by 12 restored-history entries and six supplemental entries in `docs/integrations/release-pending-migrations.json`. Seven of the 18 remain owner-review holds. The four requested migrations' local SHA-256 values were recomputed and match the ledger; the ledger still marks them pending owner review. A Gmail search for their version IDs and filenames returned no messages, so no approval is evidenced here:

| Version | Migration | Owner-review scope | Local SHA-256 |
|---|---|---|---|
| `20261214100000` | `customer_unified_identity` | Fresh review of Auth-ID identity, verified-phone ownership and the private legacy-contact conflict inventory. | `d5d01d2291fd9cb26875f541d4190494051cf599d282c8cd935cba65db7098ab` |
| `20261217050000` | `preserve_existing_workspace_name_claims` | Preserve an existing storefront display name when a workspace save does not intentionally claim a new unique name. | `5413963b2589675476e09940698059820503e96291dd3b7d355990e29da5617c` |
| `20261217100500` | `allow_legacy_customer_contact_profile_hydration` | Allow only the exact, pre-inventoried contact conflict for the same Auth ID; do not loosen verified-phone ownership. | `27e7cd02291c23eeaaef9d5c93c11d5456fe87c0f959c890cac8526e00196555` |
| `20261217110000` | `staff_public_projection_and_owner_payroll` | Remove broad anonymous staff reads, preserve tenant-scoped owner CRUD, and keep private payroll reads behind an owner-checked RPC. | `511bb88ba162eeaf7493460f265b61343229061ee0e48a4b24fb7e161c93e309` |
| `20261217120000` | `customer_profile_conflict_count_projection` | Return only the signed-in caller's conflict count; no phone values or other Auth IDs. | `1ca4515ae0a01248fbc7ad0323bf425fc293dc74fb4c0c092d62fa2b00fedf11` |
| `20261217130000` | `studioflow_save_booking_message` | Persist a private note only to the caller's own pending booking, without direct booking-table grants. | `4dadfd38274294ba620191de36d8e8408eb830005ca080f8bb9434eb1f80f9a1` |
| `20261217140000` | `studioflow_whatsapp_booking_reminders` | Schedule only explicit-consent one-hour reminders; worker token and approved Meta template remain external release gates. | `fe26807a7e1a8b73fda68a9bd629c10f64d007273d2407c6b8f6986210d45d92` |

The other 11 pending sources have `approved_pending_apply` history entries, but remain unapplied and still require exact-chain verification and release sequencing:

`20261214105000`, `20261214110000`, `20261214110001`, `20261214120000`, `20261214140000`, `20261214160000`, `20261214170000`, `20261214180000`, `20261214200000`, `20261215100000`, and `20261215202500`.

`20261205090000_harden_public_trigger_function_acls.sql` remains outside the executable chain in `supabase/pending-features/` under its sequence hold. `20261206002000_voice_phone_fixture_idempotency.sql` is test-only and is not a production migration. Neither is part of the 317/299/18 local count.

## Hold-by-hold review and release plan

### 1. `20261214100000_customer_unified_identity.sql`

- **Dependencies:** first in the identity series; it creates the private conflict inventory and the verified-phone identity contract used by later profile migrations.
- **Required review:** fresh owner/security review of the exact source hash; inspect its conflict inventory and normalization against the current Auth/profile data contract; verify the same-Auth-ID rule. Do not merge accounts, reassign a booking, or treat a legacy contact number as verified identity.
- **Validation:** `node scripts/verify-unified-customer-identity.mjs`, `node scripts/verify-customer-unified-identity.mjs`, and `node scripts/verify-customer-profile-auth-recovery.mjs`; then replay the exact predecessor chain on disposable/staging PostgreSQL and assert profile/booking ownership remains unchanged.
- **Post-apply:** verify conflict rows are private, the profile is still keyed by `auth.uid()`, verified phone uniqueness is enforced, and phone sign-in remains disabled.

### 2. `20261217050000_preserve_existing_workspace_name_claims.sql`

- **Dependencies:** relies on the existing workspace save RPC and normalized owner-name claim helpers; no identity merge is involved.
- **Required review:** confirm an unchanged/empty name does not submit a new claim or release the prior claim; an intentional rename still hits uniqueness checks; the site slug changes only through explicit publish.
- **Validation:** `node scripts/verify-owner-signup-name-uniqueness.mjs` (includes a replay of this migration) plus staging tests for unchanged-name saves, a conflicting rename, stale revision, and retained published URL.
- **Post-apply:** test one owner workspace save with a controlled staging account; compare profile claim, draft, storefront content, and slug.

### 3. `20261217100500_allow_legacy_customer_contact_profile_hydration.sql`

- **Dependencies:** must follow `20261214100000`; it reads the exact normalized phone and Auth-ID membership from `phone_identity_conflicts`.
- **Required review:** preserve the exception's two-part predicate (exact conflict value **and** same customer Auth ID). New users, newly introduced numbers, and verified Auth phone linking must still fail closed.
- **Validation:** run the customer identity/profile recovery tests and replay both migrations together on disposable/staging PostgreSQL. Test an inventoried user's hydration succeeds, another Auth ID using that contact fails, and a new un-inventoried collision fails.
- **Post-apply:** confirm no conflict phone or other Auth ID is returned to the browser and the verified-phone guard remains strict.

### 4. `20261217110000_staff_public_projection_and_owner_payroll.sql`

- **Dependencies:** independent of the identity migrations; must be released with the already-updated `StaffPayroll.tsx` caller.
- **Required review:** inventory every production staff caller and the live RLS policy/grant set; confirm `staff_owner_all` checks the owner tenant in both `USING` and `WITH CHECK`, preserves owner CRUD only within that tenant, and does not widen public/private-column reads. Confirm attendance/invite paths and the public-site projection remain intact.
- **Validation:** `node scripts/verify-staff-private-access.mjs` passes its offline PGlite contract, including anon private-column denial, owner insert/update/delete, cross-tenant write denial, and owner-only payroll reads; it is **not** staging proof. Repeat against disposable/staging PostgreSQL and test public-site rendering.
- **Post-apply:** run the read-only queries in `supabase/verification/20261217_audit_dependency_post_apply.sql`; re-query live policies, table/column grants, and RPC execution grants before declaring the privacy finding closed.

### 5. `20261217120000_customer_profile_conflict_count_projection.sql`

- **Dependencies:** must follow `20261214100000`; it extends the existing profile JSON using the private conflict inventory and leaves the public RPC signature unchanged.
- **Required review:** ensure the count is scoped to `auth.uid()` and returns no raw phone, conflict array, or other Auth ID; check that only the caller's current phone/WhatsApp values are counted.
- **Validation:** replay the identity migration and this migration in order on disposable/staging PostgreSQL; test zero/one/multiple conflicts, cross-user isolation, malformed profile inputs, and unchanged response compatibility.
- **Post-apply:** verify the caller sees only their own count through the existing profile RPC.

### 6. `20261217130000_studioflow_save_booking_message.sql`

- **Dependencies:** independent of customer identity; requires the live `studioflow_bookings(id, customer_id, status, payload)` contract.
- **Required review:** preserve `auth.uid()` ownership and `status='pending'`; keep the 1–1000 trimmed-character validation; update only `payload.consultationMessage`; do not grant direct table access or modify price/payment/slot/status/identity.
- **Validation:** `node scripts/verify-booking-message-migration.mjs` passes offline PGlite ownership, state, validation, grant, and payload-preservation tests. Still replay it on disposable/staging PostgreSQL and test another user's booking, non-pending booking, empty/oversize note, and concurrent checkout.
- **Client behavior:** the modal now pauses checkout when a non-empty note cannot be saved because the RPC is absent, with retry/remove-note guidance; the missing-RPC condition no longer silently discards the note.
- **Post-apply:** test that an authenticated customer's note persists and only that note field changes; confirm cross-customer and direct-table writes are denied.

### 7. `20261217140000_studioflow_whatsapp_booking_reminders.sql`

- **Dependencies:** requires the existing booking lifecycle, explicit booking-specific consent, tenant-connected Meta sender, and the one-hour scheduler path. It is distinct from booking receipts and marketing.
- **Required review:** retain owner review; independently verify that the dedicated Vault worker token matches the Edge worker configuration without exposing its value, and confirm the exact Meta template is approved for the target account/locale. Neither external gate is verified in this pass.
- **Offline validation:** `npm run test:whatsapp-booking-reminder` passes using local PGlite and mocked Meta only. It covers one-hour due timing, reschedule revision replacement, cancellation suppression, STOP suppression, consent/phone rechecks, and ambiguous-send review. It does **not** prove real schedule execution, delivery, webhook, or read receipt.
- **Deployment:** the worker was not deployed and is deliberately excluded from the generic production Edge allowlist until the worker-token configuration and approved template are independently confirmed. Do not treat the source assertion that it uses a template as approval evidence.
- **Post-apply/live proof:** only after owner approval and authorized staging setup, run `supabase/verification/20261217_audit_dependency_post_apply.sql`, `node scripts/verify-staff-private-access.mjs`, and `node scripts/verify-booking-message-migration.mjs` after the exact migration chain. Then verify schedule timing, reschedule replacement, cancellation skip, STOP suppression, and a controlled real Meta webhook delivery/read receipt. None of those live checks has run.

## Ordering and workflow gates

1. Review the 18-migration local release set as a whole and record a fresh owner decision for each of the seven holds. Reconcile the three live production migration versions missing from this checkout before choosing any apply sequence. The customer identity migration must precede `20261217100500` and `20261217120000`; preserve timestamp order for all other migrations.
2. Identify an authorized disposable/staging PostgreSQL project or branch; none was identified. Then reconcile live/local migration history and replay the **exact 18-migration chain**, not isolated candidate files. Run the relevant verifiers and feature contract checks after replay. PGlite is useful offline coverage but does not satisfy this gate.
3. Resolve or explicitly gate the current production dependency debt before release. The last recorded live source/catalog checks found 252 literal RPC references with 32 absent public RPCs, plus 74 relation references with seven absent app relations and the backend-only `studioflow_clinic_service_audit` relation (eight absent relations total). The strict parity self-test passes 12/12; the live parity check is skipped because `SUPABASE_DB_URL` is not configured.
4. **Review the workflow's apply semantics before dispatch.** Once owner-review counts reach zero, the current `supabase db push` command applies every unapplied migration in `supabase/migrations/`, not just one selected hold. The strict zero-debt parity step runs after the manual `Apply production migrations` step; if it fails, it blocks later Edge Function/Render deployment but cannot undo SQL already applied. Do not treat that downstream gate as a rollback or use `apply_and_deploy` while history drift, known debt, owner review, or exact-chain staging remains unresolved.
5. Keep the reminder Edge Function out of the generic production allowlist until its dedicated worker-token configuration and approved Meta template are independently verified. Even then, verify real delivery and webhook/read-receipt behavior in authorized staging before an owner-controlled deployment.
6. Follow `docs/runbooks/2026-12-17-auth-secret-rotation-post-checks.md` in isolated staging using protected Google/Supabase consoles only. The read-only Auth response included secret-bearing fields; values are intentionally omitted and must be treated as potentially exposed. Keep phone sign-in disabled.
7. Only after fresh approval, exact-chain staging, history reconciliation, zero-debt parity, CI success, a protected database connection, and a reviewed all-pending release scope should an authorized owner use the protected manual workflow. Then run post-deployment ACL, RPC, relation, Auth, booking, webhook, and SEO checks. This plan itself does not authorize that action.

## Checks already run for this plan

- `npm run typecheck` — PASS; `npm test` — PASS on the full rerun. Ten live/environment-dependent verification checks were explicitly SKIPPED because their URLs/browser tooling are not configured.
- `npm run verify:security` — PASS: 3/3 static checks and 20/20 suites.
- `node scripts/verify-supabase-migration-history.mjs` — PASS against the 317-source captured local history only; it does not reconcile the current 302-version live ledger.
- Read-only production migration query — 302 distinct applied versions through `20261218135528`; the three latest live versions have no local executable source. A separate exact-version query confirmed all 18 locally pending versions are absent.
- `node scripts/verify-owner-signup-name-uniqueness.mjs`, `node scripts/verify-unified-customer-identity.mjs`, and `node scripts/verify-customer-unified-identity.mjs` — PASS in the full offline run.
- `node scripts/verify-staff-private-access.mjs` — PASS on PGlite only, including tenant-scoped owner CRUD; staging remains blocked.
- `node scripts/verify-audit-dependency-sources.mjs` — PASS, cross-references all 32 audit RPCs and eight relations to active/pending/draft/backend SQL sources; source inventory is not live catalog evidence.
- `node scripts/verify-booking-message-migration.mjs` — PASS on PGlite only; staging remains blocked.
- `npm run test:whatsapp-booking-reminder` — PASS on local PGlite and mocked Meta only; no live schedule or delivery proof.
- `node scripts/verify-production-schema-parity-selftest.mjs` — PASS, 12/12. `node scripts/verify-production-release-modes.mjs`, `node scripts/verify-workflow-release-safety.mjs`, and `node scripts/verify-edge-functions.mjs` — PASS.
- All four requested migration hashes match their local ledger records, but all remain owner-review holds and Gmail searches returned no approval messages. No authorized staging project/branch was identified.
- No production migrations, data, Auth settings, or Edge Functions were changed; the reminder worker was not deployed. No real Meta webhook/delivery/read receipt, Auth rotation, post-apply audit, live schema parity, browser/Lighthouse, or live SEO check was performed.
