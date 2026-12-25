# Ziya loyalty compatibility redesign — 2026-12-17

## Decision

**Do not apply `supabase/pending-features/202611020001_ziya_promotions_and_loyalty.sql` as-is.** Keep it deferred and outside `supabase/migrations/`. It uses `CREATE TABLE IF NOT EXISTS public.loyalty_rewards` as if the legacy table had a new schema; on production that relation already exists with a different contract. The next index references absent columns, and later RPCs assume the same incompatible shape. This document is a design proposal only: it adds no migration and performs no production change.

Preferred direction: **leave the legacy loyalty tables and their identifiers intact; split promotions from loyalty; put the new Ziya contract behind namespaced v2 tables/RPCs.** Do not rename, replace, truncate, or reinterpret the legacy table in place.

## Read-only production snapshot

At audit time the live catalog showed:

- `public.loyalty_rewards` has the legacy columns `id`, `owner_id`, `title`, `required_points`, `reward_type`, `discount_value`, `applicable_category`, `description`, `is_active`, `coupon_code_prefix`, `sort_order`, and `created_at`.
- `public.loyalty_redeemed_rewards.reward_id` is a nullable UUID foreign key to `loyalty_rewards(id) ON DELETE SET NULL`. The row also holds its own `reward_title`, `discount_summary`, `points_spent`, coupon, and status snapshot.
- `public.loyalty_point_transactions` is the legacy points history (`owner_id`, `client_id`, `points_change`, `type`, dates/description); `public.loyalty_config` is the legacy owner-level program configuration.
- `public.studioflow_customer_reward_claims` is a separate existing customer-claim ledger. Its `reward_id` is **text**, not a foreign key; it stores `reward_title`, `reward_terms` JSON, `points_spent`, coupon, `request_id`, and `status`. It has a unique `(customer_id, request_id)` key and a unique coupon key; status is constrained to `active` or `used`.
- `salon_promotions`, `promotion_redemptions`, `loyalty_program_settings`, and `loyalty_points_ledger` do not exist in the live public schema.
- Read-only aggregate counts returned zero rows in `loyalty_config`, `loyalty_point_transactions`, `loyalty_rewards`, `loyalty_redeemed_rewards`, and `studioflow_customer_reward_claims` at the time of inspection. This is a point-in-time observation, not permission to skip preservation or a guarantee the counts will still be zero at release time.

## Why the current draft is incompatible

The draft's `CREATE TABLE IF NOT EXISTS public.loyalty_rewards` expects `salon_id`, `points_cost`, `min_booking_amount`, `applicable_service_ids`, `validity_days`, `display_order`, and `updated_at`; it also builds `(salon_id, is_active, display_order, points_cost)` and installs a trigger that writes `updated_at`. `IF NOT EXISTS` does not add those columns to the legacy relation. It also uses new reward semantics and later functions as if the old table were already a v2 catalog. The existing `loyalty_redeemed_rewards.reward_id` foreign key makes a drop/replace or ID rewrite particularly unsafe.

The same draft has an independent demo-approval gap: the public reward projection returns active rewards without a `demo_approved` predicate, and the redemption RPC accepts an active reward without rechecking demo approval. Returning an `isDemo` display flag is not an authorization or publication gate. Fix this before any Ziya loyalty release.

## Proposed compatibility shape (not migration SQL)

### A. Keep legacy tables stable

- Leave `loyalty_rewards`, `loyalty_redeemed_rewards`, `loyalty_point_transactions`, and `loyalty_config` in place with their current columns, keys, policies, and historical meaning.
- Do not change the type or meaning of `loyalty_redeemed_rewards.reward_id`; preserve the current FK and the claim snapshot columns.
- Do not rewrite `studioflow_customer_reward_claims.reward_id` from text to UUID or impose a new FK on historical claim identifiers. Keep its immutable title/terms snapshot and idempotency keys.
- Do not copy customer or owner identities by phone, email, or fuzzy profile matching. Any future carry-forward must be explicitly mapped to the same verified Auth user/owner identity and remain within that identity boundary.

### B. Isolate the new catalog and ledger

Split the old all-in-one draft into separately reviewable migrations. For new loyalty behavior, introduce namespaced relations such as:

- `studioflow_ziya_loyalty_settings` — keyed by the exact `studioflow_accounts.user_id`/website owner ID.
- `studioflow_ziya_loyalty_rewards` — UUID reward IDs, exact owner ID, title/description, points cost, discount type/value, minimum spend, service IDs, validity, display order, active state, `is_demo`, `demo_approved`, and timestamps.
- `studioflow_ziya_points_ledger` — append-only earn/redeem/reversal/adjustment events with an idempotency key, customer Auth ID, owner ID, and a typed reference to the new catalog. Link new claims to the existing claim ID only where its current contract is preserved.

Use `owner_id` consistently with `studioflow_websites.owner_id`, `studioflow_accounts.user_id`, and `studioflow_customer_reward_claims.owner_id`; do not introduce a second tenant identifier named `salon_id` unless a reviewed contract proves it is an exact same-ID alias. For new redemptions, retain a complete immutable claim snapshot. If a typed v2 claim reference is needed, add it as a nullable, additive field or a new extension relation after caller review; do not overload the legacy text field.

If legacy rewards ever need to appear in the v2 UI, use an explicit bridge relation with a unique `legacy_reward_id` and retain the original UUID. Do not infer a bridge from title, discount amount, phone, or salon display name. The safest first release is no automatic backfill: keep old records readable in the legacy path and let an owner explicitly recreate/approve a new v2 reward.

### C. Keep publication and authorization in the database

- Enable RLS on every new relation; grant no browser writes to ledger/claims. Use narrow `SECURITY DEFINER` RPCs with `SET search_path = ''`, explicit execute grants, and an `auth.uid()` ownership check.
- Public/customer reads use a narrow RPC projection; owner CRUD uses authenticated owner-scoped RPCs. Avoid exposing the v2 ledger or private claim records directly.
- Public listing **and redemption** both require `is_active` plus date/service eligibility and either `is_demo = false` or an explicit owner/admin-approved `demo_approved = true`. Apply the same predicate in customer/owner dashboards where required; do not treat a UI flag as the gate.
- Make redemption idempotent under concurrency: lock the exact owner/customer scope, enforce `(customer_id, request_id)` uniqueness, append a single ledger event, and return the existing result only for the same reward/request pair.
- Reconcile refunds/cancellations through append-only reversal entries; do not edit old transaction history or silently recompute balances.

### D. Treat backfill as a separate, optional reviewed phase

If fresh release-time inventory later finds legacy rows, retain every source row and UUID. Produce a read-only mapping report first. A possible field mapping is:

| Legacy field | V2 candidate | Rule |
|---|---|---|
| `owner_id` | `owner_id` | Only exact same-ID mapping to `studioflow_accounts.user_id`; reject unmatched/ambiguous owners. |
| `required_points` | `points_cost` | Copy only positive values accepted by v2 constraints. Keep zero/null/out-of-range rows legacy-only; never invent a cost. |
| `sort_order` | `display_order` | Copy only after range validation; retain original unchanged. |
| `title`, `description`, `reward_type`, `discount_value`, `is_active` | same-name/normalized v2 fields | Preserve source values; map only recognized reward types and valid values. Unknown values remain legacy-only for owner review. |
| `applicable_category` | possibly reviewed service IDs | No automatic string-to-ID conversion. Preserve the raw category; require an explicit owner-approved service mapping. |
| `coupon_code_prefix` | v2 coupon prefix, if needed | Preserve exactly; validate collisions before publishing. |

Do not import legacy point transactions or claims into a new balance until the existing booking/referral earn calculations and claim deductions are reconciled. If migration is approved, use stable source IDs as idempotency keys and prove that each earning/redemption is represented exactly once. `client_id` is not automatically an Auth ID; no phone-based identity transfer is permitted. Keep the legacy path intact until the owner explicitly approves a same-Auth-ID mapping and cutover.

## Validation and release phases

1. **Fresh inventory:** repeat the read-only column, constraint, FK, RLS/grant, caller, and aggregate-count queries immediately before release. Do not export row contents. If any counts or schema differ from this snapshot, stop and revise the design.
2. **Split the draft:** separate promotional CRUD from loyalty schema/functions and template content changes. Keep the old draft deferred; create a new versioned candidate only after review.
3. **Offline tests:** use PGlite for SQL contract tests, including legacy and v2 tables side-by-side, stable old IDs, the `loyalty_redeemed_rewards.reward_id` FK, unchanged claim text IDs/snapshots, no direct writes, demo approval gates, owner/customer isolation, idempotency, and rollback on invalid data.
4. **Disposable/staging PostgreSQL:** replay the exact migrations, seed representative legacy rows plus concurrent v2 redemptions, and compare source/target counts and IDs. Test the no-backfill and approved-backfill modes, invalid legacy rows, refunds, retries, and cross-owner attempts. PGlite alone is insufficient.
5. **Owner review:** approve the final migration hashes, the mapping report, the exact client/Edge release, demo approval semantics, and rollback/forward-fix plan. Keep the feature disabled until the schema and matching code are both deployed.
6. **Production:** only use the protected release workflow after the 18-migration local chain, live/history drift, and current production schema dependencies are resolved/gated. Re-query history, grants, RLS, row counts, and RPCs after the owner-authorized release. Keep the legacy tables and bridge for a retention window; do not drop them as part of the first v2 deployment.

## Acceptance criteria before any Ziya release

- The old `loyalty_rewards` definition is never assumed to be the v2 contract; no `DROP`, `TRUNCATE`, replacement table rename, or UUID rewrite affects it.
- Existing redemption FK and snapshots remain valid; all prior claim/transaction IDs and request idempotency remain stable.
- New public reward listing and redemption both reject unapproved demo records server-side.
- No double-earning/double-spending is possible across legacy and v2 ledgers; any balance transfer is same-Auth-ID only and exactly-once.
- Exact-chain tests pass on a real disposable/staging PostgreSQL database and migration history is clean.
- The current deferred draft remains unapplied until these gates pass and the owner approves a new candidate.
