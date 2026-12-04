# Auth role selection — remaining gaps closed — 1 December 2026

Branch: `arena/c94b7f90-studioflow`, branched from `main` at
`c4d371af86ea8ba09c8990749e685863102e5fdb` (the merge of PR #231).

The role selector shipped in PR #231 (`2cd159c`, merged as `c4d371a`) but the
merge commit did not contain that tree, so this branch cherry-picks the feature
commit as `09fa0fb` and then closes the three gaps that audit of the merged work
left open. No template, booking, payment, RLS or CI behaviour was relaxed.

## 1. Owner redirect now requires an actual salon website

Before: `readOwnerOnboardingCompleted()` read `profiles.onboarding_completed`
only, so an owner whose profile was flagged complete — or whose flag was
unreadable — landed on `/` with no website.

Now: `readOwnerSiteState(userId)` reads both `profiles.onboarding_completed` and
`studioflow_websites` (`select('slug').eq('owner_id', userId).maybeSingle()`),
and `ownerDestination(state)` decides:

| State | Destination |
|---|---|
| onboarding not completed | `/?create=1` |
| completed, no `studioflow_websites` row | `/?create=1` |
| completed, website row exists | `/` |
| no user id / both reads failed | `/` (previous behaviour, never traps an owner) |
| website read failed but onboarding completed | `/` (no transient bounce) |

Call sites updated to the new API: the Google owner sign-in effect in
`src/App.tsx` and `roleDestination()` in `src/components/AuthPage.tsx`.
Both selects are already covered by existing RLS (`profiles_select_owner`,
`studioflow_websites_read`); no policy or grant changed.

Note on the schema: `studioflow_websites.published_at` is `not null default
now()`, so every stored row is a published site and "created but unpublished" is
not representable. "No website" therefore means "no row" — the same meaning
`src/App.tsx` already uses when it decides whether to open the wizard.

## 2. `profiles.role` — durable, constrained, metadata-synced

New migration `supabase/migrations/20261201140000_profiles_role_and_owner_site_state.sql`
(registered in `docs/integrations/release-pending-migrations.json` for owner
review, which is what the migration-history check requires):

* `alter table public.profiles add column if not exists role text` — nullable,
  no default, so every legacy row stays valid.
* `profiles_role_check` constraint (`role is null or role in ('customer','owner')`)
  added through an idempotent `do $$ ... $$` guard.
* Backfill from `auth.users.raw_user_meta_data->>'role'` **only** where the
  profile role is null **and** the metadata value is one of the two supported
  roles.
* `public.handle_new_user()` re-created to insert the validated metadata role in
  the same statement, and to keep `role = coalesce(profiles.role, excluded.role)`
  on the `on conflict` path, so a stored role is never overwritten.
* `studioflow_private.sync_profile_role_from_metadata()` +
  `studioflow_profile_role_sync` trigger on `auth.users` (after update of
  `raw_user_meta_data`) backfills a missing role from the
  `auth.updateUser({ data: { role } })` call that sign-in and Google OAuth
  already make, and never overwrites an existing value.
* Nothing new is executable by `anon`/`authenticated`; the column inherits the
  existing `profiles` grants and owner-scoped RLS, so `role` stays a routing and
  reporting hint, not an authorization boundary.

Client code reads no new column (`readOwnerSiteState` selects
`onboarding_completed` and `slug` only), so a preview environment that has not
run the migration still behaves.

## 3. Customer sign-up, banner sync and phone-width hardening

* Customer sign-up payloads no longer contain `salon_name` at all — the key is
  conditionally spread only for owner sign-ups, instead of sending `''`.
* `Salon name` remains `required` for owners, is validated again in the submit
  handler (`Enter your full name and salon name.`) before any auth call, and is
  written to the sign-up metadata for owners only.
* The customer banner is a wrapped, `min-w-0` block with two ≥44 px actions
  (switch card / open customer app) instead of inline links, on `/login`,
  `/sign-in` and `/sign-up`. The switch always drives the same role state the
  cards show and records `role=customer` in the URL; selecting the owner card
  brings the banner back.
* Role cards stay `min-h-16` (64 px) stacked in one column below `sm`, with
  `min-w-0` label containers and no fixed pixel widths.

## Verification

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | PASS |
| `npm run lint` | PASS |
| `npm run lint:edge` | PASS |
| `npm run build` | PASS (exit 0, prerender + server renderer built) |
| `node --test tests/*.test.mjs` | 18/18 PASS |
| `node scripts/run-all-verifications.mjs` | 220/220 PASS (6 optional skipped) |
| `node scripts/verify-supabase-migration-history.mjs` | PASS — 232 sources match the ledger |
| `node scripts/verify-sql-migrations.mjs` | PASS — all 58 backend migrations apply |
| `node scripts/verify-profiles-role-sync.mjs` (new) | PASS |
| `node scripts/verify-auth-role-selection.mjs` | PASS (extended) |
| `node scripts/verify-owner-signin-home-redirect.mjs` | PASS (extended) |

Built-output checks (`dist/assets/AuthPage-*.js`, `dist/assets/*.css`): the role
cards ship `min-h-16`, the banner actions ship `min-h-11`, the customer payload
compiles to `...(ownerSignup ? { salon_name } : {})`, and `/sign-in` and
`/sign-up` are rewritten to `login.html` in `vercel.json`.

The Playwright mobile audit in `scripts/verify-nexora-responsive-browser.mjs`
now measures `/login` at 320/375/390 px (no horizontal overflow, one column of
cards, ≥44 px tap targets on both cards and both banner actions, banner switch
selects only the customer card) and asserts `/sign-in` and `/sign-up` carry the
same banner and owner-first selection. It runs in the required Responsive
Marketing Audit job.

## Remaining gaps

None known for this scope. Two deliberate non-changes:

* The audit could not fetch `https://nexorasalon.online` from the sandbox
  (outbound TLS to non-GitHub hosts is blocked), so production pixel checks are
  the CI browser audit plus the built-output inspection above.
* `src/components/EnvironmentDiagnostic.tsx` selects a non-existent `id` column
  from `studioflow_websites` (pre-existing, unrelated to role routing). It was
  left untouched so this branch stays scoped; the new owner-state query does not
  copy it.
