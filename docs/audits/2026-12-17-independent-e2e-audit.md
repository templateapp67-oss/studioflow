# Independent end-to-end audit — 2026-12-17

## Status

**No-Go; audit remains incomplete.** This initial snapshot recorded 302 production-applied versions through `20261218135528`, an earlier checkout with 299 captured-applied versions plus 18 pending, and three newer live versions without local SQL sources. That exact-version check applied to the earlier set only. Draft PR #362 has since advanced to `ea16fb70`; the current checked-in ledger records 326 local sources, 302 applied-history entries, and 24 pending (nine owner-review holds). No fresh live query has reconciled the current 24-entry set or the three missing sources. The last catalog inventory recorded an overbroad anonymous staff-data policy and 32 missing RPCs/eight missing relations. No authorized StudioFlow staging branch was found, and disposable PostgreSQL, browser/Lighthouse, live-SEO, and live schema-parity checks remain blocked. No production data, schema, Auth settings, or Edge Functions were changed. See `docs/audits/2026-12-17-pending-migration-release-plan.md` for the current staging-first gates and reconciled counts.

## Scope and method

- Initial audit source: branch `arena/06f365c7-studioflow` at `5579218`; Draft PR #362 later advanced to `ea16fb70` on the same branch.
- Read-only production inspection used the connected Supabase catalog/Auth tools. No production writes or customer-facing requests were made.
- A literal-reference scan covered the main app's `src/`, `server/`, `api/`, and primary `supabase/functions/` tree; the nested Veda function tree is treated as a separate app. The current scanner finds 252 unique RPC references and 74 public-relation candidates, plus three Storage bucket names. A read-only live query checked the full 252-name RPC batch, resolving the prior 251-reference/250-name undercount; it found 32 missing public RPCs. A separate live query checked all 74 relation candidates and found seven absent app relations. The clinic audit table is an additional backend-only missing relation. The exact shrinking inventory is recorded in `scripts/fixtures/production-sourceless-migrations.json`; it is not a release waiver.
- At the original audit capture, read-only production migration queries returned 302 distinct applied versions, from `20260928010916` through `20261218135528`. The latest three (`20261218131716`, `20261218134235`, `20261218135528`) had no corresponding source in that checkout. The then-current local set contained 317 timestamped executable sources: 299 captured-applied and 18 release-pending (12 restored-history entries plus six supplemental entries). An exact-version query checked those 18 only; seven were owner-review holds and 11 were recorded as `approved_pending_apply`. The current checked-in set has since changed; use `docs/audits/2026-12-17-pending-migration-release-plan.md` for its 326/302/24 reconciliation. Version counts/timestamps do not prove full schema parity; the live parity checker still requires an authorized `SUPABASE_DB_URL`.

## Findings

### 1. High — anonymous `staff` reads are broader than the intended public visibility rule

Live `public.staff` has RLS enabled. `anon` has table-level `SELECT`; `authenticated` has table-level `SELECT`, `INSERT`, `UPDATE`, and `DELETE`; column-level grants also cover all 29 staff columns, including `phone`, `email`, `mobile`, `auth_user_id`, `app_access_role`, `base_salary`, `monthly_allowance`, and commission fields. The live catalog has two permissive public-read policies:

- `staff_public_read`: `is_active = true` for `anon, authenticated`.
- `public_live_site_staff_read`: additionally checks `is_public` and that the salon is active.

Postgres combines permissive policies with **OR**, so the first policy makes the second policy's `is_public`/active-salon restrictions ineffective. Any active staff row can be read with the anonymous key, including non-public staff and sensitive columns. An aggregate check found **0 currently active staff rows** at audit time, so no current qualifying row was observed; this is nevertheless a live policy exposure for future/currently active data.

The live policy inventory also includes owner-scoped `nexora_editor_repair_own`, `staff_owner_all`, and `staff_payroll_owner_select`; these do not cause the anonymous exposure but must be preserved/reviewed. The pending `202611060001_studioflow_public_access_hardening.sql` and `202611070007_nexora_public_visibility_reconcile.sql` drafts remove the broad public policy names, but row filtering alone does not protect private columns. A new, unapplied migration at `supabase/migrations/20261217110000_staff_public_projection_and_owner_payroll.sql` removes both public-read policies, keeps a stricter active/public/undeleted + active/undeleted-salon predicate, revokes existing table/column grants, regrants a narrow public projection, and routes payroll fields through an owner-checked RPC. Live `staff` (29 columns) and `salons.deleted_at` match the referenced column contract; a PGlite execution test now verifies the migration’s RLS, column grants, and owner/non-owner RPC behavior. A targeted source scan found `StaffPayroll.tsx` was the only direct frontend `.from('staff')` caller; it now uses the RPC. Staff invite/attendance and payroll mutations use their dedicated RPCs; commission-rule trigger validation reads only `staff.id`/`salon_id`, which remain in the narrow grant. The live invoker `get_public_website_by_slug(text)` reads only public staff profile fields that the proposed grant retains; the SECURITY DEFINER booking-options RPC explicitly returns eligible name/title/photo fields. The PGlite test now exercises the public-site invoker query shape as `anon`. This is still not staged or production-applied, and source review/PGlite are not substitutes for staging and live post-deploy checks.

### 2. High, deployment-dependent — production lacks subscription RPCs required by this checkout's source

The updated read-only catalog query confirmed **32 missing public RPC names among all 252 current source references**: 22 previously tracked absences, nine further dependencies represented by local/pending subscription, receipt, and expense migrations, and the new `staff_payroll_owner_staff` RPC introduced by the proposed staff privacy migration. The nine subscription/receipt/expense dependencies are:

- `get_subscription_billing_profile_for_checkout`
- `get_subscription_invoice_generation_context`
- `queue_subscription_operational_alert`
- `record_subscription_recurring_invoice_context`
- `studioflow_customer_catalog_gstins`
- `studioflow_owner_has_expense_access`
- `studioflow_owner_subscription_test_receipts`
- `studioflow_snapshot_subscription_order`
- `studioflow_subscription_order_status`

`staff_payroll_owner_staff` is defined only by the pending `20261217110000` migration; the source UI now calls it instead of reading salary columns directly. The subscription APIs are in pending migration sources after the observed production migration ceiling. In `supabase/functions/studioflow-subscriptions/index.ts`, a missing billing-profile RPC returns a checkout preflight `503`; a missing commercial snapshot RPC returns `ORDER_SNAPSHOT_UNAVAILABLE`/`503`; a missing order-status RPC returns `ORDER_STATUS_UNAVAILABLE`/`503`; and missing recurring invoice-context RPCs defer invoice issuance. The operational-alert RPC is non-core alerting. The `studioflow_customer_catalog_gstins` failure is explicitly best-effort and does not block customer discovery.

**Deployment caveat:** the connected project reports an active `studioflow-subscriptions` Edge Function, but its deployed source could not be matched to this checkout. Thus these are definite live catalog gaps and definite dependencies in this repository, but the exact current production route impact was not runtime-tested. The appropriate release decision is to deploy the reviewed migrations and matching code together, or keep callers gated until then.

### 3. Medium — non-empty consultation/booking notes block checkout while the message RPC is absent

`public.studioflow_save_booking_message(uuid,text)` is missing from production. The checkout calls it before `prepareWebCheckout` for a non-empty consultation/booking note. In this working tree, the modal now **pauses checkout** when the note RPC is missing and offers retry/remove-note guidance; it does not silently discard a non-empty note. Authorization, validation, network, and other RPC failures also remain errors. The versioned candidate `supabase/migrations/20261217130000_studioflow_save_booking_message.sql` uses the authenticated customer ID, permits only that customer's pending booking, updates only `payload.consultationMessage`, and grants no direct booking-table access. Its PGlite verifier passes offline, but staging/production behavior remains unverified and the migration is still owner-gated.

### 4. Medium — owner expense UI has no live table or entitlement RPC

The live catalog lacks both `public.studioflow_owner_expenses` and `studioflow_owner_has_expense_access()`. `OwnerExpensesPanel` calls the RPC and queries the table during load; either missing dependency surfaces an error and prevents the panel from loading. Both are supplied by the pending `20261214200000_studioflow_owner_expense_records.sql` migration, so this is a release-sequencing gap rather than proof of an incident in the currently deployed UI.

### 5. Medium — customer phone sign-in is disabled in live Auth

The live Auth configuration reports phone sign-in disabled; email and Google are enabled. The checkout/customer flow requires an authenticated session before booking, so the phone-OTP sign-in path in this checkout cannot be treated as available in production. Email/Google remain alternatives. No Auth setting was changed. Enabling phone auth should wait until its SMS provider/configuration and a real sign-in flow are validated; otherwise keep the UI aligned with the available sign-in methods.

### 6. Medium, deployment-blocking — pending Ziya migration conflicts with the live legacy loyalty table

The live `public.loyalty_rewards` relation exists with the legacy contract (`owner_id`, `required_points`, `reward_type`, `discount_value`, `applicable_category`, `coupon_code_prefix`, `sort_order`, etc.). The pending `supabase/pending-features/202611020001_ziya_promotions_and_loyalty.sql` uses `CREATE TABLE IF NOT EXISTS` for that same name but expects a different contract (`salon_id`, `points_cost`, `display_order`, `min_booking_amount`, `applicable_service_ids`, `validity_days`, `is_demo`, and `updated_at`). Because the table already exists, `CREATE TABLE IF NOT EXISTS` will not reconcile it; the next Ziya index on `(salon_id, is_active, display_order, points_cost)` references absent columns, and later RPCs depend on them. `loyalty_redeemed_rewards.reward_id` is also a live FK to the legacy reward UUID with `ON DELETE SET NULL`. A read-only aggregate query found zero rows in the legacy loyalty/config/claims tables at audit time, but that snapshot is not a reason to drop or replace the schema. Do not apply the draft as-is. A data-preserving, namespaced v2 compatibility design is now documented in `docs/audits/2026-12-17-ziya-loyalty-compatibility-redesign.md`; it keeps the legacy tables and IDs, separates new catalogs/ledgers, and requires a fresh inventory plus staging replay. The related `salon_promotions`, `promotion_redemptions`, `loyalty_program_settings`, and `loyalty_points_ledger` relations are absent live.

Separate pre-release logic issue: the same draft filters unapproved demo promotions, but its public loyalty reward projection and redemption function do not enforce a `demo_approved` gate. Fix and add a targeted assertion as part of that migration redesign; this is not a confirmed live exploit because the draft is unapplied.

### 7. Operational note — the documented account-snapshot path is not configured in the inspected database

`public.studioflow_accounts_backup` is absent. The documented `snapshot-accounts` Edge Function is active, but the database has no matching `cron.job` entry (12 cron jobs total; zero refer to `snapshot-accounts`/the backup table). This means the documented `pg_cron` path is not currently scheduled and has no target table. If nightly snapshots are expected, provision and test the reviewed service-role-only target and schedule; if not, document that the function is intentionally dormant.

## Production catalog and access review

- Of 74 public relation names referenced by the current app/server/API/primary-Edge source scan, **67 exist and 7 are absent**: `studioflow_academy_enquiries`, `studioflow_accounts_backup`, `studioflow_clinic_enquiries`, `studioflow_enquiries`, `studioflow_newsletter_subscribers`, `studioflow_offers`, and `studioflow_owner_expenses`. The three referenced Storage buckets (`ink-references`, `studioflow-media`, `subscription-invoices`) existed in the earlier live catalog check.
- No existing referenced table was found with RLS disabled. Twelve referenced RLS tables had no policies, but none had direct `SELECT`, `INSERT`, `UPDATE`, or `DELETE` privileges for `anon` or `authenticated`. Across the full catalog, 46 RLS-enabled public tables lacked policies; the same direct-client-privilege check found zero among those 46. This is a limited direct-table-grant check, not a complete access-control certification.
- The public catalog contained 505 functions, including 236 `SECURITY DEFINER` functions. **Zero** public `SECURITY DEFINER` functions lacked a configured `search_path`. Five retained `PUBLIC EXECUTE`; this inventory is not a full body-by-body review of every function.
- The live `public_salon_websites` view is `security_invoker=true` and projects only `slug`, `content`, and `published_at`.

The seven absent app relations split into five already tracked feature relations (`studioflow_academy_enquiries`, `studioflow_clinic_enquiries`, `studioflow_enquiries`, `studioflow_newsletter_subscribers`, `studioflow_offers`), the pending owner-expenses table, and the optional account-backup runbook table. Their presence in source does not prove those features are deployed. A separate backend-only check also found `public.studioflow_clinic_service_audit` absent; `backend/dermacure-editorial-privacy.sql` expects it for service-change audit trigger writes, but it is not among the 74 app/server/API/primary-Edge `.from()` candidates.

## Credential-handling note

A read-only Auth configuration inspection returned secret-bearing fields for the Google OAuth provider and the Supabase Auth send-email hook. No secret values were copied into this repository or this report, and no Auth settings were changed. Treat the returned credentials as potentially exposed. The staging-first rotation and post-check runbook is `docs/runbooks/2026-12-17-auth-secret-rotation-post-checks.md`; it requires protected consoles, sanitized evidence, verified Google/email flows, and `external_phone_enabled=false` before and after. No rotation was performed. Do not paste replacement values into chat.

## Verification

Results are separated by evidence level. Local/offline checks do not prove staging or production behavior.

- `npm run typecheck` — PASS. `npm test` — PASS on the full rerun after making PGlite booking fixtures use a valid local-time window. Build and offline suites passed; the runner marked 10 environment-specific checks SKIPPED: live Supabase, booking/browser E2E, Playwright cross-browser, PostgreSQL concurrency, live SEO HTTP, and production schema parity.
- `npm run verify:security` — **3/3 static checks and 20/20 suites passed**, including staff privacy, reminder behavior, and the release-plan safeguards.
- `npm run test:whatsapp-booking-reminder` — PASS with local PGlite and mocked Meta only. `node scripts/verify-staff-private-access.mjs` and `node scripts/verify-booking-message-migration.mjs` — PASS using offline PGlite; these are not staging/PostgreSQL deployment tests.
- `node scripts/verify-whatsapp-release-plan.mjs` — PASS against the captured migration ledger; **317 local sources = 299 captured applied + 18 pending**. Recomputed SHA-256 values for all four requested migrations match their ledger entries. Their approval state remains owner-review; Gmail searches for exact versions and filenames returned no messages.
- A read-only exact-version query confirmed all 18 local pending versions are absent from production. A separate count query found **302** live applied versions through `20261218135528`; the three newest versions are not present in this checkout. This drift blocks migration release until the source/history is reconciled.
- `node scripts/verify-production-schema-parity-selftest.mjs` — **12/12 passed**. `node scripts/verify-production-release-modes.mjs`, `node scripts/verify-workflow-release-safety.mjs`, and `node scripts/verify-edge-functions.mjs` — PASS. Strict zero-debt gate ordering is covered offline; the live parity checker was **skipped** because `SUPABASE_DB_URL` is unset.
- The last recorded live catalog inventory checked 252 RPC references and found 32 absent; it checked 74 app/server/API/primary-Edge relations and found seven absent, plus one backend-only clinic audit relation (eight total). The current pass cross-referenced the same 32 RPC/eight-relation inventory offline; it did not refresh the live catalog. Live staff privilege inspection previously confirmed anonymous `SELECT` includes private columns; the proposed fix remains unapplied.
- Supabase discovery found no authorized Studioflow staging branch; the reviewed project's only listed branch is `main` with `MIGRATIONS_FAILED`. `STUDIOFLOW_TEST_POSTGRES_URL`, `SUPABASE_DB_URL`, `PREVIEW_URL`, `PLAYWRIGHT_PACKAGE_ROOT`, `BROWSER_TOOLS_ROOT`, and `LIVE_SEO_URL` are absent. Lighthouse, Playwright, PostgreSQL concurrency, and live SEO checks remain skipped.
- Read-only Auth metadata confirmed email and Google enabled and phone sign-in disabled. The response included secret-bearing fields; values are intentionally omitted from this audit and must be treated as potentially exposed. No rotation was performed; use the protected provider/Supabase consoles per the runbook.
- No production migration/data/Auth/Edge writes, reminder deployment, or secret rotation occurred. No staging apply, real Meta delivery/webhook/read receipt, post-apply SQL audit, live SEO, or browser verification is evidenced.

## Recommended next steps

1. Treat the secret-bearing Auth response as potentially exposed. Follow `docs/runbooks/2026-12-17-auth-secret-rotation-post-checks.md` via protected Google/Supabase consoles in isolated staging; keep phone sign-in disabled.
2. Use `docs/audits/2026-12-17-pending-migration-release-plan.md` for fresh owner review, authorized exact-chain staging replay, and release sequencing. Do not dispatch apply: the workflow sweeps all 18 local pending migrations once holds clear, production has three later migration versions absent from this checkout, and its strict parity check is post-apply.
3. Keep staff migration `20261217110000` owner-gated until its complete caller/policy inventory and disposable/staging PostgreSQL test pass. Re-query live column/table grants and policies after any owner-authorized release.
4. Keep `20261214100000`, `20261217100500`, and the four requested `20261217110000`–`20261217140000` migrations owner-gated. Preserve the exact conflict-only recovery rule and Auth-ID boundary; never match/merge users or transfer bookings by phone.
5. Keep the reminder Edge Function out of generic production deployment until its worker-token configuration and approved Meta template are verified; then prove real staging delivery, webhook, and read receipt.
6. Do not apply the Ziya draft as-is. Keep `loyalty_rewards` quarantined and use `docs/audits/2026-12-17-ziya-loyalty-compatibility-redesign.md` to redesign before proposing new migration SQL.
7. Reconcile the 302-version live ledger with the 299-version captured history, identify an authorized staging target, resolve or explicitly gate the 32 missing RPCs and eight missing relations, configure protected `SUPABASE_DB_URL`, disposable PostgreSQL, preview/browser, and live SEO environments, then rerun the skipped checks.
