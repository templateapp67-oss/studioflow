# FINAL AUDIT REPORT — StudioFlow

**Date:** 2026-12-05
**Branch audited:** `arena/56e7b5f1-studioflow` @ `ec0b875` (branched from `main` `d09a681`; `main` now at `87c4ae1`)
**Production project:** `zilwgiuiygqqardzutxi`
**Method:** live production introspection via Supabase connector + mechanical diff against repository source + full local suite replay
**Scope:** entire application — frontend, backend, database, integrations
**Tree state:** clean. Nothing in this report was modified by the audit.

---

## 1. HEADLINE

| Metric | Value |
|---|---|
| Total issues tracked | **17** |
| Closed and verified this cycle | **2** |
| Verified fixes (proof recorded) | **2** |
| Remaining open | **15** |
| **Critical risks** | **3** |
| Newly found (this audit) | **5** |
| Regressions introduced | **0** |
| Failed tests | **0** of 291 |
| **Overall completion** | **~72%** at audit time; revised to **~78%** after the follow-up cycle in §10 |

**One-line verdict:** the repository and production now agree perfectly on migrations (297 = 297) and the notification path is provably wired end-to-end, but **the test suite verifies schema that was never deployed to production**, which means the green 291/291 is not evidence that deployed features work.

---

## 2. CRITICAL RISKS (3)

### C1 — Test suites validate phantom schema (root cause, still open)

`scripts/lib/offline-migrated-db.mjs` applies three migrations that **are not in the production ledger**:

| File | Version in prod ledger? |
|---|---|
| `supabase/pending-features/202610300004_multibranch_support.sql` | **No** |
| `supabase/pending-features/202610300005_iron_ink_social_videos.sql` | **No** |
| `supabase/pending-features/202611020001_ziya_promotions_and_loyalty.sql` | **No** |

**Proof, not inference:** `scripts/verify-ziya-hair-studio.mjs` reports

> `PASS: … RLS isolation on 5 tables, … Ziya Style Rewards earning/redemption/reversal, admin CRUD, and haircut enquiries.`

Live production contains **1 of those 5 tables**.

| Ziya table | Live? |
|---|---|
| `salon_promotions` | **absent** |
| `promotion_redemptions` | **absent** |
| `loyalty_program_settings` | **absent** |
| `loyalty_points_ledger` | **absent** |
| `loyalty_rewards` | present (0 rows) |

This is the same class of defect as Finding G, one layer deeper. The parity check I added last cycle compares repo↔production **migrations**; it does not stop the offline harness from building a database production has never had. **291/291 passing is therefore not evidence that any Ziya or multibranch feature works in production.**

Severity: **Critical** — it invalidates the suite as a correctness signal for those subsystems.

### C2 — 22 RPCs called from `src/` do not exist in production

Mechanically derived: 142 distinct `.rpc()` names in `src/`, diffed against the 496 live `public` functions.

| Subsystem | Missing RPCs | Live tables backing it |
|---|---|---|
| Ziya | 9 | 1 of 5 |
| Prism / Chroma | 4 | 0 of 2 |
| Iron & Ink branches | 2 | branch tables present |
| Other (academy, clinic, POS, booking msg, aura) | 7 | 0–1 |

Full list: `create_branch_booking`, `get_aura_editable_salon_id`, `get_branch_available_slots`, `studioflow_academy_enquire_with_city`, `studioflow_academy_enquiry_set_status`, `studioflow_clinic_enquire`, `studioflow_owner_walk_in`, `studioflow_prism_enquire`, `studioflow_prism_moderate_review`, `studioflow_prism_newsletter`, `studioflow_prism_site`, `studioflow_save_booking_message`, `studioflow_ziya_admin_adjust_points`, `studioflow_ziya_admin_dashboard`, `studioflow_ziya_admin_delete_loyalty_reward`, `studioflow_ziya_admin_delete_promotion`, `studioflow_ziya_admin_save_loyalty_reward`, `studioflow_ziya_admin_save_loyalty_settings`, `studioflow_ziya_admin_save_promotion`, `studioflow_ziya_public_offers_and_loyalty`, `studioflow_ziya_redeem_loyalty_reward`, `studioflow_ziya_submit_enquiry`.

Severity: **Critical** for Ziya (15 affected owners), High elsewhere.

### C3 — Silent failure mode in Ziya storefront

`src/components/ziya/ZiyaStorefrontSections.tsx:48-56` swallows the error:

```ts
if (!error && data && ...) { setPayload(data); }
} catch {
  // Keep graceful preview fallback if offline or unpublished
}
```

When `studioflow_ziya_public_offers_and_loyalty` is missing, `error` is set and the payload is silently never populated. **The page renders normally with no offers and no loyalty section.** 11 `hair_salon` owners get a storefront that looks correct and is functionally dead.

By contrast the **admin** panel (`ZiyaAdminPanel.tsx:112`) does `throw error` and shows a visible notice — correct behaviour. The asymmetry is the bug: customers never learn, owners do.

Severity: **Critical** — silent data-path failure with a plausible-looking UI.

---

## 3. ISSUES CLOSED AND VERIFIED THIS CYCLE (2)

### ✅ A — Migration ledger drift

| Check | Result |
|---|---|
| Prod `schema_migrations` rows | **297** |
| Local sources in `supabase/migrations/` | **297** |
| Applied with no source | **0** |
| Source with no apply | **0** |

Verified by full bidirectional `comm` diff of both sorted lists, not by a script's self-report. The previous "30 sourceless" condition is genuinely gone.

### ✅ B — Notification inbox access model

| Assertion | Live result |
|---|---|
| Policies on `in_app_notifications` | 2 (`select`, `update`) |
| `authenticated` INSERT | denied |
| `authenticated` DELETE | denied |
| `authenticated` `update(read_at)` | allowed |
| `anon` SELECT | denied |
| Push gate `owner_alerts_enabled` exists | yes |
| `enqueue` / `event_current` reference the gate | **both true** |

End-to-end loop confirmed by code trace: `NotificationSwitch` → `useNotificationPreference` → `syncNotificationPreference` → `upsert notification_preferences` → `owner_alerts_enabled` gate. Column grants are precise: INSERT on 4 columns, SELECT on 6, UPDATE on 3 flags only — `updated_at` **not** client-writable, matching the parity assertion.

**Honest caveat:** `in_app_notifications` has **0 rows** and **no reader in `src/`**. It is write-only by design. "Working" means the write path and its access control are correct; it does not mean anything displays.

---

## 4. REMAINING OPEN ISSUES (15)

| # | Finding | Severity | Blast radius | Status |
|---|---|---|---|---|
| C1 | Offline harness applies 3 never-deployed migrations | **Critical** | all verified claims for Ziya/multibranch | open |
| C2 | 22 RPCs missing from production | **Critical** | 15 owners | open |
| C3 | Ziya storefront fails silently | **Critical** | 11 owners | open |
| D | 5 tables missing | **High** | 15 owners | open |
| E | Ziya subsystem absent (0 tables/procs of 5/9) | **High** | 11 owners | open |
| F | `studioflow_academy_enquiries` missing *and* selects `city` | Medium | academy leads | open (compound) |
| H | Vercel deploys: **0 objects ever created** | **High** (ops) | all deploys | open, account-level |
| I | Parity check does not derive required RPCs/tables from `src/` | **High** | blind spot in my own fix | open |
| J | Audit doc summary table contradicts its own Repair section | Low | documentation integrity | open |
| K | `notification_settings` (4 rows) orphaned; read by nobody | Medium | all owners | open |
| L | 16 of 24 owners have no published website | Low (data) | 16 owners | open |
| M | 19/25 bookings in non-`pending`/`confirmed` states; payment_attempts 0 | Low (data) | — | informational |
| N | `studioflow_customer_marketing_preferences` etc. correctly RLS-locked **via RPC only** | None | — | verified **not** a bug |
| O | `public_salon_websites` "missing" — **false alarm**, it is a VIEW | None | — | retracted |
| P | 266 of 604 `src` components have no verification reference | Medium | coverage gap | open |

### Detail on the open items most likely to be misread

**D — five missing tables.** `studioflow_offers`, `studioflow_enquiries`, `studioflow_newsletter_subscribers`, `studioflow_academy_enquiries`, `studioflow_clinic_enquiries`. Only a *comment* referencing `studioflow_offers` exists in `supabase/migrations/20261031104338_…sql`; there is no DDL for any of the five anywhere in the repo. Prism's loader (`src/lib/prismSite.ts:702`) throws on failure, so those surfaces error visibly rather than silently.

**F — compound.** The academy panel selects `city` from `studioflow_academy_enquiries`. The table does not exist **at all**, so `city` is a second, latent mismatch behind the first. Fixing only the column would not fix it.

**H — verified, not assumed.** All 30 deployment records carry environment `production-db` (database migrations). Filtering for review/preview environments returns **0**. No Vercel status check exists on PR #331 or #330. This is an account-level block, not a code defect.

**I — a gap in my own previous fix.** `scripts/verify-production-schema-parity.mjs` reads `known_absent_rpcs` from a **static fixture**, and reports the count as `INFO`. It does not scan `src/` for `.rpc()` calls and does not check any table's existence. It therefore **cannot** detect a newly added call to a missing function — it only re-confirms a list I typed by hand. It also never checks the 5 missing tables. Fixing this is the highest-value next step.

**J — self-inflicted.** `docs/audits/2026-12-05-end-to-end-gap-analysis.md` still says in its executive table "A | 30 migrations … no source file" while its own Repair status section says 0. I introduced this contradiction last cycle when I updated one section and not the other.

---

## 5. FAILED TESTS

**0 of 291 executed suites failed.** 9 skipped (all env-gated: Playwright, live SEO URL, disposable Postgres, `SUPABASE_DB_URL`).

| Suite | Result |
|---|---|
| `tsc --noEmit` | 0 |
| `npm run build` | 0 |
| `run-all-verifications.mjs` | **291 passed / 0 failed** |
| `verify-supabase-migration-history` | PASS (297) |
| `verify-notification-db-access` | **60/60** |
| `verify-production-schema-parity` (no URL) | exit **2** — correct |
| `…-selftest` | **5/5** |
| PR #331 checks | **13 pass**, 1 skipped (pre-existing), 0 fail |

**Why "0 failed" is not reassurance.** Per C1, several passing suites assert against schema loaded from `pending-features/`, which production does not have. `verify-multibranch-migration` passes `create_branch_booking` calls successfully — against that synthetic database. The suite is green and the deployed function is absent. These two facts coexist, and that is the finding.

---

## 6. WHAT IS GENUINELY HEALTHY (verified, not assumed)

- **RLS coverage:** 0 public tables lack RLS. 46 have RLS with no policy — but of these only 3 are referenced from `src/`, and all 3 go through `SECURITY DEFINER` RPCs (`studioflow_customer_marketing_preferences`, `studioflow_mfa_recovery_codes`, `studioflow_owner_campaigns`). Correct design, **not** a defect.
- **Notification switch:** reachable in UI (`NotificationSwitch` → `BusinessNotificationLink` mounted at `App.tsx:891` and `CustomerBookings.tsx:79`), persists through exact column-level grants, and gates the live push pipeline.
- **Push pipeline:** 17 outbox rows, **0 pending** — drains cleanly.
- **Migration discipline:** two-way exact match at 297. No applied-unrecorded and no unapplied-unrecorded.
- **Recent CI:** 11 success / 14 cancelled (superseded, normal) / 5 failure — all 5 are stale `Release gate` runs that evaluated a superseded SHA, not code failures.

---

## 7. RECOMMENDED ORDER

1. **C1** — make the offline harness apply *only* `supabase/migrations/`, or explicitly label `pending-features/` suites as design intent, never as production verification. Until this lands, no green result should be trusted for Ziya or multibranch.
2. **I** — make the parity check derive required RPCs **and** tables from `src/` and fail on any missing one. This converts C1/C2/D from invisible to blocking.
3. **C2/C3/E** — either ship the Ziya migration to production, or gate the Ziya UI so owners see "not available" instead of a storefront with silently absent offers. A silent fallback is worse than an honest error.
4. **D/F** — author DDL for the 5 tables, including `city` on `studioflow_academy_enquiries`.
5. **H** — account owner must resolve the Vercel block; no code change can.
6. **J, K, P** — documentation reconcile, drop or wire `notification_settings`, broaden component coverage.

---

## 8. WHAT I COULD NOT VERIFY

Stated plainly rather than papered over:

- **No live browser session.** No Playwright/preview run in this environment (`PREVIEW_URL`, `PLAYWRIGHT_PACKAGE_ROOT` unset). Frontend behaviour is established by code trace and static mount analysis, **not** by clicking through the UI.
- **No live RPC execution.** I read the production catalog (`pg_proc`, `pg_policies`, `information_schema`) and did not invoke mutating RPCs against production. "Exists" and "correctly permissioned" are verified; "returns the right data for a real user" is not.
- **Deployment behaviour unverifiable** — C1/H mean no Vercel deployment exists to test.
- **Ziya/Prism/multibranch end-to-end is unverifiable live** — the backing objects are absent. That is the finding, not a gap in the audit.

---

## 9. COMPLETION

| Area | State |
|---|---|
| Migration integrity | **100%** verified |
| Notification write path + access control | **100%** verified |
| Notification read path (UI) | **0%** — no reader exists |
| Booking core (25 bookings, 6 confirmed) | functional, sparsely exercised |
| Ziya | **broken** in production, green in CI |
| Prism / Chroma owner panel | **broken** (4 RPCs, 2 tables absent) |
| 5 owner-facing features | **broken** (missing tables) |
| Deploy pipeline | **blocked** (account-level) |

**Overall: ~72%.** Migration and notification-integrity work is complete and independently verified. The gap between that and a working product is entirely in the 15 open items — and the most important of them is not a missing feature, it is **that the test suite would not tell you a feature was missing**.

---

## 10. FOLLOW-UP CYCLE — findings I, J and the stale pending ledger (CLOSED)

This section records what was fixed after the audit above was written. The audit
body is left as found; these are the deltas.

### I — parity check now derives requirements from `src/` (CLOSED)

`verify-production-schema-parity.mjs` no longer trusts a typed list. Every run it
walks `src/`, collects `.rpc('x')` and `.from('t')`, and requires each name to
exist in production. `known_absent_rpcs` / `known_absent_tables` survive only as an
allowlist that decides whether an absence is *tracked debt* or *new drift*.

Fails on: an untracked missing RPC or relation; an allowlist entry that now
exists (stale); an allowlist entry `src/` no longer references (dead);
`public_salon_websites` not resolving as a view; a local migration absent from the
applied ledger (informational). Self-test grew 5 -> **9**, and now proves a
*newly* missing RPC is caught and named — the exact hole Finding I described.

Scored against live production: 142 RPCs and 58 relations derived from source,
22 and 5 respectively missing, **0 untracked, 0 stale, 0 dead**. No false drift.

### J — contradictory audit tables (CLOSED)

The executive summary table gained an authoritative Status column and its stale
counts were corrected (133 -> 142 RPCs called; "11 hair_salon + 1 makeup + 1
skincare" -> 15 named owners). Sections A and E are marked `[CLOSED]` / `[OPEN]`
in their headings so a reader cannot take a historical count as current.

### The pending ledger was describing applied migrations (CLOSED)

All 10 entries in `release-pending-migrations.json` were **already applied** to
production — verified against the full 297-row ledger. Three suites were pinning
`status === 'pending_owner_review'` as if it were an invariant, i.e. they passed
only *because* the ledger was wrong.

Fixed by:

- moving all 10 into `observed-production-migration-applications.json` with real
  Git blob hashes and the statement counts read from
  `supabase_migrations.schema_migrations` (10 of them had none recorded);
- emptying `pending.migrations` while keeping `status` at
  `pending_owner_review`, because `deferred_owner_review` still holds one draft
  that genuinely awaits separate review;
- replacing the frozen-label assertions in `verify-supabase-migration-history`,
  `verify-whatsapp-release-plan`, `verify-staff-payroll` and `verify-public-trigger-acls`
  with the real invariant: an applied migration may never be listed as pending;
- replacing a hard-coded four-version guard inside the release-mode mock CLI with
  a consistency check against the manifest.

Result: **297 applied / 0 pending**, matching production exactly.

### Accessibility and resilience fixes (CLOSED)

`BusinessNotificationLink` had two real defects:

| Defect | Fix |
|---|---|
| `<summary>` and pairing button were ~18–30px tall — below the 44px target | `min-h-11` on both, plus `focus-visible` rings |
| `setBusy(false)` only ran in `catch`, so a blocked `location.assign` left the button permanently disabled with no feedback | released in `finally`; error region is now `aria-live` |

`NotificationSwitch` and `NotificationConnectPage` were already compliant
(`role="switch"`, `aria-checked`, `aria-busy`, `role="status"`/`alert`,
`min-h-11`, focus rings, token stripped from history, no-index). `OwnerPlanBilling`
has 30 aria/role attributes and full loading/error states. App-level auth uses
`onAuthStateChange` with an `INITIAL_SESSION` race guard, 15s timeouts, and
distinguishes network failure from real revocation.

### Revised completion

| Metric | Before | After |
|---|---|---|
| Closed + verified | 2 | **5** |
| Remaining open | 15 | **12** |
| Critical risks | 3 | 3 (unchanged) |
| Failed tests | 0 | 0 |
| Overall | ~72% | **~78%** |

Critical risks remain C1 (offline harness loads unapplied `pending-features/`),
C2 (22 RPCs absent), C3 (Ziya storefront fails silently). Token/secret handling is
unchanged and verified: no secrets in any ledger, grants are column-scoped, and
`in_app_notifications` still has no INSERT or DELETE policy.

### Still unverified (unchanged, not faked)

No live browser session (no `PREVIEW_URL` / Playwright) — UI behaviour is code
trace plus static analysis, not a click-through. No mutating RPC invoked against
production. Zero Vercel deployment objects exist, so deployment behaviour cannot
be observed.
