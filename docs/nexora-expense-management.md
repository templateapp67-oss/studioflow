# Owner Expense Management — S12-P2-001 closure record

**Issue:** `S12-P2-001` — the 2026-12-17 independent audit reported that the owner Expense UI existed but the live database had neither `public.studioflow_owner_expenses` nor `studioflow_owner_has_expense_access()`, so the panel could not load (release-sequencing gap, not a live incident).
**Resolution chosen:** implementation retained and completed (option 1 of the task), not an entitlement rollback. The Grow/Standard/Premium entitlement published in `src/lib/nexoraPlanEntitlements.ts` and `src/lib/nexoraPricing.ts` is correct and is now enforced server-side.
**Status:** **CLOSED — implemented locally, applied in production, verified read-only on 2026-12-26.** No SQL, migration or deployment was performed by the verification that produced this record.

## 1. Workflow inventory

| Layer | Artefact | What it does |
|---|---|---|
| Route / module | `src/components/OwnerWorkspace.tsx` line 255 — `active === 39 && actorRole === 'owner'` mounts `OwnerExpensesPanel` | Owner-only workspace module 39. Every one of the 14 templates exposes the "Expenses" business tool (`scripts/verify-owner-modules.mjs`). |
| UI | `src/components/OwnerExpensesPanel.tsx` | Month-scoped list, create, edit, delete, recorded-total display, category allow-list, integer-paise amounts, owner filter, read-only history for non-entitled plans, explicit fail-closed state when the table or access RPC is missing. |
| Domain helpers | `src/lib/ownerExpenses.ts` | `EXPENSE_CATEGORIES` (8), `parseExpenseAmountToPaise`, `formatExpenseAmount`, `isExpenseDate`, `isExpenseCategory`. |
| Data access | Supabase PostgREST on `public.studioflow_owner_expenses` with an owner-filtered query | No bespoke Express route or Edge Function is introduced: this is the same authenticated Supabase client path used by the rest of the owner workspace, and authorization is enforced in the database, not in the browser. |
| Database | `supabase/migrations/20261218135538_studioflow_owner_expense_records.sql` (repo) / version `20261218135538` (production ledger) | Table + index + RLS + owner-only policy + `BEFORE INSERT OR UPDATE` entitlement trigger + `studioflow_owner_has_expense_access()` gate + least-privilege grants. |
| Entitlement (TS) | `src/lib/nexoraPlanEntitlements.ts` — `expenses: [F, T, T, T]` | Lite excluded; Grow, Standard, Premium included. Published under approval `NEXORA-PLAN-ENTITLEMENTS-2026-11-07`. |
| Entitlement (pricing copy) | `src/lib/nexoraPricing.ts` | Feature row `expenses` labelled "Expense Management — Business expense records." and FAQ text "Expense management and revenue reporting start from Grow." |
| Entitlement (DB) | `studioflow_commercial.plan_access(p_plan)` and `studioflow_commercial.assert_plan_feature(uuid, text)` | Live values verified: `lite: null`, `grow/standard/premium: included`. |

### Why this is not a GST/accounting feature

The approved scope is a simple INR record log: date, allow-listed category, merchant, description (≤500 chars), amount in integer paise (1 … 99,999,999,999). There is deliberately no receipt upload, GST input-credit claim, tax-deductibility marker or accounting statement. The UI states this on screen so an owner cannot mistake the log for a tax filing.

### Authorization chain

1. RLS policy `studioflow_owner_expenses_owner_access` (ALL, `authenticated`): `owner_id = auth.uid() AND EXISTS (SELECT 1 FROM public.studioflow_accounts a WHERE a.user_id = auth.uid())`.
2. Trigger `enforce_owner_expense_plan_access` calls `studioflow_commercial.assert_plan_feature(owner, 'expenses')`, which raises `PLAN_FEATURE_UNAVAILABLE` for Lite and for lapsed terms.
3. `studioflow_owner_has_expense_access()` is the read gate used by the UI (SECURITY DEFINER, pinned `search_path`, `EXECUTE` to `authenticated` only; `anon` has no grant).
4. `anon` has no table privilege at all — verified live as `ERROR 42501: permission denied`.

## 2. Owner approval provenance (unchanged)

- Entitlement publication: `NEXORA-PLAN-ENTITLEMENTS-2026-11-07`, recorded in `src/lib/nexoraPlanEntitlements.ts` (`APPROVED_ENTITLEMENT_POLICY`) and `docs/nexora-plan-entitlements.md` §3/§5. Grow is the first plan that grants expenses; Standard and Premium inherit it.
- Migration source: the production evidence ledger records `owner_review: approved` for version `20261218135538` on **2026-12-17** with `approved_source_sha256 = bc772140597789a7dd183bd773037155e20f836130270f97fd600ee9a2518d25`. The current file hashes to exactly that value, so the reviewed source is the source in the branch.
- No entitlement was widened, narrowed or silently re-approved in this task.

## 3. Verification evidence

Local (2026-12-26, branch `arena/ff1b3c47-studioflow`, head `0ec4c32`):

| Check | Result |
|---|---|
| `node --import tsx --test tests/ownerExpenses.test.ts` | PASS — 4/4 |
| `node --import tsx scripts/verify-owner-expenses-ui.tsx` | PASS — create/edit/delete, owner filtering, read-only non-entitled history, fail-closed missing dependency |
| `node scripts/verify-nexora-plan-access.mjs` | PASS — expenses resolves to grow/standard/premium only; server-side denial for Lite |
| `verify-owner-modules.mjs` (inside `npm test`) | PASS — module 39 and the Expenses tool exist for all templates |
| `npm test` | PASS — 328 suites, 150 node tests, 0 failed |

Production read-only (2026-12-26, project `zilwgiuiygqqardzutxi`; no writes):

| Check | Result |
|---|---|
| `supabase_migrations.schema_migrations` version `20261218135538` | present, name `studioflow_owner_expense_records`, 17 statements |
| `to_regclass('public.studioflow_owner_expenses')` | present, RLS enabled, 1 owner policy |
| Grants | `anon`: none; `authenticated`: select/insert/update/delete; `service_role`: all |
| `studioflow_owner_has_expense_access()` | present, SECURITY DEFINER, pinned search path |
| `plan_access` expenses | lite `null`; grow/standard/premium `included` |
| Authenticated synthetic non-owner probe | access `false`, 0 rows visible |
| Anonymous probe | `42501 permission denied` |

Evidence files: `docs/testing/evidence/2026-12-26-local-verification-run.json`, `docs/testing/evidence/2026-12-26-supabase-production-read-only.json`.

## 4. Residual limits (not defects)

- A real browser walk-through of the panel against the production build was not possible in this sandbox (no runnable Chromium; see the provider/host blocking evidence). UI behaviour is proven by the React test-renderer verifier, not by a browser.
- The panel has no dedicated Edge Function, so there is no Edge-level test; the database RLS/trigger is the security boundary and was verified read-only in production.
- Multi-month reporting, exports, receipts, GST and accounting integrations remain explicitly out of the approved scope.
- Expense records created before a downgrade stay readable (read path is RLS-only); writes fail via the trigger. This is intentional and asserted by the UI verifier.

**Closure verdict:** S12-P2-001 is closed as *implemented and production-present*, with the commercial entitlement unchanged. Bundling, receipts, GST and accounting remain out of scope by design.
