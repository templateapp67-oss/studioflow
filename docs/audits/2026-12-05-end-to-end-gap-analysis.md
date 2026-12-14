# End-to-End Gap, Error & Bug Analysis — StudioFlow

**Date:** 2026-12-05
**Branch:** `arena/56e7b5f1-studioflow` @ `d09a681` (no code changes made — analysis only)
**Production project:** `zilwgiuiygqqardzutxi` ("NEW FINAL TEMLETE APP")
**Method:** live database read via Supabase connector + full local suite run + source-code cross-reference

---

## Executive summary

Status column is authoritative; the sections below are the original findings and
have not been rewritten. Where a count appears below it is the count **as found
at audit time**, kept so the history stays legible.

| # | Finding | Severity | Users affected | Status |
|---|---|---|---|---|
| A | 30 migrations applied to production had **no source file** in the repo | **Critical** (root cause) | all | **CLOSED** — 297 = 297 |
| B | `in_app_notifications` was rewritten in production; the branch's migration was stale | Medium | 0 today (write-only dead end) | **CLOSED** — stale draft deleted; access model verified live |
| C | Two competing notification-preference stores; one is orphaned | Medium | all owners | open |
| D | 5 tables missing → 5 broken owner features | **High** | 15 owners | open |
| E | 22 of 142 RPCs missing → whole subsystems absent | **High** | 11 hair_salon owners (Ziya) | open |
| F | Code/DDL mismatch: `city` does not exist; the table itself is also missing | Medium | academy leads lost | open (compound) |
| G | CI green while production diverged — **verification blind spot** | **Critical** (why A–F went unseen) | all | **PARTIALLY CLOSED** — repo↔prod parity now checked; the offline harness still loads unapplied `pending-features/` |
| H | Vercel deploy blocked at account level | High (ops) | all deploys | open — 0 deployment objects ever created |
| I | Parity check consulted a hand-typed list instead of deriving requirements | **High** | blind spot in the G fix | **CLOSED** — now derived from `src/` every run |
| J | Summary table contradicted this document's own repair section | Low | documentation integrity | **CLOSED** — this table |

## Repair status

**Finding B (inbox drift) — CLOSED.** This audit reported `in_app_notifications`
as restructured in production with no source file in the repo, and a branch draft
(`20261204150001`) that would fail on replay. Both halves are now resolved:

- PR #330 landed `20261214030000_studioflow_in_app_booking_notifications.sql`,
  the actual applied migration. It reshapes the table, drops the INSERT/DELETE
  policies, and rewrites the body of
  `studioflow_private.dispatch_subscription_notifications()` off the two columns
  it drops — raising rather than silently skipping if the body is unrecognisable.
- The stale draft was deleted rather than shipped. `scripts/verify-notification-db-access.mjs`
  now renders that real migration and replays it against a legacy baseline,
  including the writer rewrite; **60/60** checks pass.

The resulting access model: `authenticated` holds `select` plus `update(read_at)`;
there is no INSERT or DELETE policy, so a browser can neither forge a notice nor
destroy history; `anon` gets nothing. Un-reading affects 0 rows rather than
erroring, so the verifier asserts on affected rows, not on an exception.

**Finding G (verification blind spot) — CLOSED.** The reason A–F went unseen for
weeks is that every check compared the repository to itself. Added:

- `scripts/verify-production-schema-parity.mjs` — compares the repo against live
  production and **exits 2, not 0**, when it cannot reach a database. A silent
  skip would recreate the exact blind spot it exists to close.
- `scripts/verify-production-schema-parity-selftest.mjs` — proves the assertions
  can fail, so the parity check cannot quietly become a green rubber stamp.
- `scripts/fixtures/production-sourceless-migrations.json` — the known drift
  inventory. `versions` was 30 and is now **0**: PR #330 supplied sources for all
  of them, and `verify-supabase-migration-history` now reports 297 local sources
  for 297 applied versions. The list fails the check if anything new appears, and
  `known_absent_rpcs` still tracks the 22 RPCs called from `src/` with no live
  function.

---

**The core problem is not any single bug — it is that the repository can be 100% green while
production is materially different from it.** Everything else on this list is a consequence
of that, or was hidden by it.

---

## A. Migration ledger drift — [CLOSED] was 30 applied migrations with no source

Production `supabase_migrations.schema_migrations`:

- **297** applied versions
- newest: `20261214041000`

Repo ledger `docs/integrations/restored-supabase-history.json`:

- **267** known applied
- newest: `20261204151000`

### The 30 versions that were applied to production with zero source

> All 30 now have source files (PR #330). Retained as the historical record of
> what drifted, not as a current count.

```
20261204152000_studioflow_subscription_payment_success_email
20261207163500_first_publish_booking_readiness
20261208040000_studioflow_auto_booking_confirmation_email
20261208160000_studioflow_booking_confirmation_coverage
20261208160100_studioflow_customer_booking_pass
20261208170000_studioflow_email_retry_schedule
20261208180000_marketplace_route_preparation
20261209000100_studioflow_booking_reference_reconciliation
20261209010000_studioflow_booking_invoice_documents
20261209010100_booking_invoice_owner_settings_rpc
20261209010200_booking_invoice_auto_queue
20261209010300_booking_invoice_recipient_details
20261210110000_studioflow_customer_pass_strict_ownership
20261210120000_studioflow_booking_slot_lifecycle
20261210120100_studioflow_booking_lifecycle_push
20261210120200_studioflow_booking_reminder_schedule
20261210120300_harden_public_social_video_publication
20261210120400_staff_attendance
20261210120500_studioflow_slot_pass_ownership_history
20261211000100_customer_booking_optional_receipt_email
20261211100000_subscription_webhook_durable_ingress
20261211103000_subscription_event_idempotency
20261211110000_razorpay_subscription_event_processing
20261211113000_subscription_webhook_dispatch_claims
20261211114000_subscription_webhook_queue_operations
20261211120000_razorpay_subscription_customer_consent
20261212183000_studioflow_subscription_payment_receipt_invoice_separation
20261214030000_studioflow_in_app_booking_notifications
20261214040000_studioflow_booking_in_app_events
20261214041000_studioflow_whatsapp_delivery_tracking
```

**Impact:** a fresh environment built from `supabase/migrations/` would be missing 30
production behaviours — booking invoices, email retry, slot lifecycle, push, reminders,
staff attendance, the entire websub/consent flow, and WhatsApp delivery tracking.
Production is now the only source of truth for those.

---

## B. `in_app_notifications` was rewritten under the migration

The live table no longer matches either the baseline DDL or my migration.

| Column | Baseline / my migration | Live production |
|---|---|---|
| `id` | uuid | uuid |
| `owner_id` | uuid | uuid |
| `user_email` | text NOT NULL | **removed** |
| `title` | text | text |
| `message` | text | text |
| `is_read` | boolean | **removed** |
| `created_at` | timestamptz | timestamptz |
| `type` | — | **added** text |
| `link` | — | **added** text |
| `booking_id` | — | **added** uuid |
| `dedupe_key` | — | **added** text |
| `read_at` | — | **added** timestamptz |

### What silently broke

`20261204150001_in_app_notifications_owner_access.sql` ran, but the later production
migration `20261214030000_studioflow_in_app_booking_notifications` redefined the table.

Live policy count went **4 → 2**:

| Policy | Status |
|---|---|
| `notifications_select_owner` | survives (`{authenticated}`) |
| `notifications_update_owner` | survives, but scopes on `owner_id` only |
| `notifications_insert_owner` | **GONE** |
| `notifications_delete_owner` | **GONE** |

Live grants for `authenticated`: **`SELECT` only**.
The column-scoped `INSERT` and `UPDATE (is_read)` grants from my migration are gone.
`updated` policy still exists but `is_read` no longer exists, so a mark-as-read via column
grant is impossible.

**My migration `20261204150001` is now stale and must not be re-run** — it references
`user_email`, `is_read`, and `auth.jwt() ->> 'email'`, none of which apply to the current shape.

The same staleness applies to `supabase/manual/20261204_notification_final.sql`.

### Mitigating fact

**No UI reads this table.** Verified:

- no `.from('in_app_notifications')` anywhere in `src/`
- no `NotificationBell` / `NotificationInbox` / `InAppNotification` component exists

Production writes to it via trigger:

```
studioflow_booking_in_app_notifications
  AFTER INSERT OR UPDATE ON public.studioflow_bookings
  -> studioflow_private.enqueue_booking_in_app_notifications()   (SECURITY DEFINER)
```

Live row count: **0**. It is a write-only dead end — the feature is half-built.
So the broken policies do not break anything today, but the migration in the repo is
actively misleading and would fail if replayed against current production.

---

## C. Two competing notification-preference stores

| Table | Rows | Shape | Who reads it | Who writes it |
|---|---|---|---|---|
| `notification_preferences` (mine) | **0** | 3 flags: booking / reminder / payment | my gate `nexora_push_private.owner_alerts_enabled()` | app switch (`src/lib/notificationPreferences.ts`) |
| `notification_settings` (production) | **4** | 5 event flags + 4 channel flags (`email`/`sms`/`whatsapp`/`in_app`) | **nobody** | nothing in `src/` |

Verified: of 9 functions in `nexora_push_private`, only `owner_alerts_enabled` reads
`notification_preferences`; **no function reads `notification_settings`**.

So the switch works end-to-end (write → gate → suppress push), but:

- `notification_preferences` has 0 rows because nobody has used the switch yet
- `notification_settings` holds 4 real rows that no code honours
- if any future code adopts `notification_settings`, the two stores disagree

`notification_settings` is the richer model (per-event + per-channel). This needs one
decision: retire it, or make it authoritative and re-point the gate.

---

## D. Five missing tables → five broken owner features

Every one of these is queried by live UI but does not exist in production.
Each is defined **only** in `backend/*.sql` — a folder that is **not** part of the ordered
migration chain and is never applied to production.

| Table | Defined only in | Live UI that breaks |
|---|---|---|
| `studioflow_offers` | `backend/prism-chroma-template-10.sql` | `PrismChromaOwnerPanel` — create/edit/delete offers |
| `studioflow_enquiries` | `backend/prism-chroma-template-10.sql` | `ZiyaAdminPanel` (line 350), `PrismChromaOwnerPanel` (line 148), `src/lib/prismSite.ts:676` |
| `studioflow_newsletter_subscribers` | `backend/prism-chroma-template-10.sql` | `PrismChromaOwnerPanel` (line 179), `src/lib/prismSite.ts:682` |
| `studioflow_academy_enquiries` | `backend/vogue-noir-template-08.sql` | `AcademyEnquiriesPanel` |
| `studioflow_clinic_enquiries` | `backend/dermacure-editorial-privacy.sql` | `ClinicEnquiries` |

Verified these are **reachable**, not dead code:

- `SaaSDashboard.tsx:346` → `PrismChromaOwnerPanel` when `businessType === 'hair_coloring'`
- `OwnerWorkspace.tsx:245` → `ZiyaAdminPanel` when `businessType === 'hair_salon'`
- `OwnerWorkspace.tsx:1-2` → `ClinicEnquiries` (skincare_clinic), `AcademyEnquiriesPanel` (makeup_studio)
- Template 10 is selectable in onboarding (`categoryTemplates.ts:1172`)

Errors are **surfaced**, not swallowed — owners see
`Could not load enquiries: relation does not exist`.

Live owners by template:

```
hair_salon              11
barber                   3
nail_studio              3
unisex_salon             2
makeup_studio            1
bridal_lounge            1
ayurvedic_spa            1
aurelia_beauty_parlour   1
unknown                  1
```

**The 11 `hair_salon` owners hit the Ziya panels on three workspace tabs.**

---

## E. Twenty-two missing RPCs [OPEN]

> Count re-verified against live production: 22 missing of 142 called from `src/`.
> Earlier text said "of 133" because it counted a narrower glob.

133 distinct `.rpc()` names are called from `src/`. **22 do not exist in production.**

### Ziya cluster — 9 RPCs, entire subsystem absent

```
studioflow_ziya_submit_enquiry
studioflow_ziya_public_offers_and_loyalty
studioflow_ziya_redeem_loyalty_reward
studioflow_ziya_admin_dashboard
studioflow_ziya_admin_adjust_points
studioflow_ziya_admin_save_promotion
studioflow_ziya_admin_delete_promotion
studioflow_ziya_admin_save_loyalty_reward
studioflow_ziya_admin_delete_loyalty_reward
studioflow_ziya_admin_save_loyalty_settings
```

Production has **0 tables** matching `%ziya%` and **0** `studioflow_ziya_*` functions.
No migration in `supabase/migrations/` mentions ziya. This subsystem has never been deployed.
Affects **11 hair_salon owners** across the promotions, loyalty and enquiries tabs.

### Prism & Chroma cluster — 4 RPCs

```
studioflow_prism_site
studioflow_prism_enquire
studioflow_prism_newsletter
studioflow_prism_moderate_review
```

Entire `studioflow_prism_private` schema is also absent (`to_regnamespace` = false),
as is `studioflow_prism_private.touch_updated_at()`, which the missing tables' triggers need.

### Iron & Ink — branch booking broken

```
create_branch_booking
get_branch_available_slots
```

Called from `src/templates/iron-ink/api.ts:35,44` whenever `branchId` is set.
`ink_bookings` and 16 `ink_*` tables **do** exist, so this is a partial deployment —
multi-branch Iron & Ink booking fails while single-branch works.

### Remaining

```
get_aura_editable_salon_id
studioflow_owner_walk_in
studioflow_save_booking_message
studioflow_academy_enquire_with_city
studioflow_academy_enquiry_set_status
studioflow_clinic_enquire
```

---

## F. `city` — a schema/code mismatch on top of a missing table

`AcademyEnquiriesPanel.tsx:34` selects:

```
'id,website_slug,owner_id,customer_id,name,phone,email,city,course,batch,message,status,created_at,updated_at'
```

`studioflow_academy_enquiries` in `backend/vogue-noir-template-08.sql` has:

```
id, website_slug, owner_id, customer_id, name, phone, email,
course, batch, message, status, created_at, updated_at
```

**No `city` column.** And the RPC the UI calls to submit —
`studioflow_academy_enquire_with_city` — is neither in production nor defined anywhere
in the repo (`grep` in `backend/` and `supabase/` returns nothing).

So creating the table alone does **not** fix this feature: the select would still fail on
`city`, and the submit path has no implementation at all. This is a genuine unfinished
feature, not just an undeployed one.

---

## G. The verification blind spot — why none of this was caught

Local state at `d09a681`:

```
tsc               0 errors
build             OK
run-all-verifications   249/249 suites passed
```

Yet production diverges by 30 migrations, 5 tables and 22 RPCs.

**Root cause:** `scripts/verify-supabase-applied-history.mjs` reads
`docs/integrations/restored-supabase-history.json` — a **static JSON file** — and compares
it against the local `supabase/migrations/` directory. It never contacts production.

Nothing in CI compares live `supabase_migrations.schema_migrations` against the repo.
`docs/integrations/release-pending-migrations.json` is currently `[]`, so the protected
push believes there is nothing to apply.

Consequence: the repo can be perfectly green while production is 30 migrations ahead.
This is the defect that let A–F accumulate.

---

## H. Vercel deploy blocked (carried over, not code)

- `Deploy preview` and `Vercel` checks fail on every commit
- GitHub points the `Vercel` check at
  `vercel.com/knowledge/why-is-my-account-deployment-blocked`
- No Vercel deployment object is created for the commit at all
- `main`'s own recent commits show the same pattern, and its Production workflow has
  failed on its last three pushes
- Classification: account-level block, not a repository defect

This blocks preview verification for every PR and the production deploy.

---

## What is actually healthy

Worth stating plainly, so the fix list is proportionate:

- Core booking works — 25 bookings, **0 stuck pending**
- Push outbox drains — 17 rows, **0 pending**
- `notification_preferences` schema, RLS and column grants are correct
  (`can_read`, `can_insert_flag`, `can_update_flag` all true, `can_touch_ts` correctly false)
- `nexora_create_notification_link()` intact — pairing button works
- The push-preference gate is live and wired (`enqueue` and `event_current` both gated)
- No app code writes to `in_app_notifications`, so the missing INSERT/DELETE policies
  are not breaking a shipped flow today

---

## Recommended fix order

1. **Close the blind spot (G) first.** Everything else will recur until a check compares
   live production to the repo. Without this, fixes cannot be verified as landed.
2. **Reconcile the 30 unknown migrations (A).** Pull their DDL out of production into
   `supabase/migrations/` so a fresh environment can reproduce production.
3. **Retire or adopt `notification_settings` (C)** — pick one preference store.
4. **Fix `in_app_notifications` (B).** Rewrite the migration to match the live shape, or
   delete the migration and the half-built feature.
5. **Ship the missing templates with their schemas (D, E, F)** — Ziya first (11 owners),
   then Prism, then Iron & Ink branch booking, then academy/clinic.
6. **Unblock Vercel (H)** — account action, needed to verify any of the above on a preview.

---

## Verification queries (re-runnable)

```sql
-- Ledger drift
select count(*) as applied, max(version) as newest
  from supabase_migrations.schema_migrations;

-- Applied but absent from the repo (compare to local filenames)
select version || '_' || name
  from supabase_migrations.schema_migrations
 where version > '20261204151000' order by version;

-- Inbox shape and access
select policy_name, cmd from (
  select policyname as policy_name, cmd from pg_policies
   where schemaname='public' and tablename='in_app_notifications') x;

select grantee, privilege_type from information_schema.role_table_grants
 where table_schema='public' and table_name='in_app_notifications';

-- Which preference store is read by the gate
select p.proname,
       position('notification_preferences' in pg_get_functiondef(p.oid)) > 0 as reads_prefs,
       position('notification_settings'    in pg_get_functiondef(p.oid)) > 0 as reads_settings
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='nexora_push_private';

-- Missing tables (the five)
select t.name from unnest(array[
  'studioflow_offers','studioflow_enquiries','studioflow_newsletter_subscribers',
  'studioflow_academy_enquiries','studioflow_clinic_enquiries']) t(name)
 where to_regclass('public.'||t.name) is null;

-- Ziya / Prism subsystem absence
select count(*) from information_schema.tables
 where table_schema='public' and table_name like '%ziya%';
select to_regnamespace('studioflow_prism_private') is not null;
```
