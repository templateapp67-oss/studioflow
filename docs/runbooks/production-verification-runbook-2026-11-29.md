# Production verification runbook — remaining live checks (30 Nov 2026)

**30 Nov production re-check:** Supabase reports 228 applied migrations (newest `20261129120003`), `studioflow-payments` ACTIVE v110, `submit-landing-lead` ACTIVE v51, and payment health `agedCreatedOrders: 15`, `agedRefundRequired: 0`, `agedRefunding: 0` (checked 08:16:59 UTC).

> **Superseding note — 2026-11-30 SEO release:** the branch now adds
> `20261130120000_nexora_site_settings_seo_sync.sql`, listed as
> `pending_owner_review` in `docs/integrations/release-pending-migrations.json`.
> Until it is applied, the protected `migrate` job reports **1 pending**
> migration and the deploy gate stays closed. The 228 / 0-pending figures below
> describe the previous release; see
> `docs/seo/metadata-and-schema-2026-11-30.md` for the apply step and the
> post-apply ledger update.

Status of every check that cannot run inside an agent sandbox (no Supabase CLI,
no outbound `*.supabase.co`, no Vercel or Razorpay credentials), plus what was
already verified read-only against project `zilwgiuiygqqardzutxi`.

Read the **Findings** section first: two items in the previous audit
(`docs/audits/production-reliability-security-audit-2026-11-29-*.md`, PR #207)
are already resolved, one **live production regression** was found and repaired
by migration `20261129120003`, and **all three release-pending migrations have
since been applied to production** (see *Post-apply state* below). The remaining
owner actions are the Vercel Turnstile site key/redeploy and lead checks, six
Razorpay Test-mode scenarios, alert routing, and triage of the 15 aged created orders.

---

## Post-apply state (re-verified 30 Nov 2026, read-only Supabase connector)

`apply_and_deploy` has run. Production now holds **228** applied migrations
(`supabase_migrations.schema_migrations`), the newest is
**`20261129120003`**, and the protected `deploy` job's gate
`pending_migrations == 0` is satisfied. Re-check with:

```sql
select count(*) as applied from supabase_migrations.schema_migrations;
select max(version) as newest from supabase_migrations.schema_migrations;
```

| Was | Now |
| --- | --- |
| F4: `authenticated` had no USAGE on `studioflow_private` | **Repaired by `20261129120003`.** `has_schema_privilege('authenticated','studioflow_private','USAGE') = true`, `anon` still `false`. |
| F5: `20261129120001` / `20261129120002` unapplied | **Both applied**, recorded in history. |
| F6: `studioflow_claim_webhook_event` had the pre-retry body | **`v_future_max` + the 5-minute bound are live** (`20261129120001`). |
| F7: no client-side Turnstile widget on `main` | **Widget shipped** (`TurnstileWidget.tsx`, mounted in `DemoProvider.tsx`, `turnstile_token` sent on both routes). Blocked only on the Vercel build variable. |

Nothing in this section required a schema change at read time; it is a record of
what the applied migrations did. Do **not** re-run them.

---

## Findings (verified 29 Nov 2026, read-only Supabase connector)

| # | Item | Result |
| - | ---- | ------ |
| F1 | `supabase_migrations.schema_migrations` vs `supabase/migrations` | **Mismatch fixed in this branch.** Production held 225 rows; the repo held 224 sources. `20261129055123_studioflow_payment_worker_schedule` had no local source at all (applied via connector) and `20261129120000_studioflow_payment_worker_schedule` only existed on the unmerged `arena/27785be6-studioflow` branch (PR #207). Both are now restored, byte-verified against the SQL production recorded (md5 `b73b3ee62f8f08d3d07fcc4090d76c9b` and `e0f3096370575ce8ef2d574f7296e376`), and recorded in the reviewed ledger. The protected `migrate` job now gets past *Verify local and remote Supabase migration history*. |
| F2 | `studioflow-payments` Edge Function version | **Already deployed.** Live version is **110**, updated 2026-11-30 (`workerTick`/`paymentHealth` and webhook retry code path). The audit's "still v97 — deploy required" note is stale. |
| F3 | Payment worker cron | **Live and correct.** `cron.job` has exactly one `studioflow-payment-worker` (`* * * * *`, active), Vault secret `studioflow_payment_refund_worker` exists (created 05:51:23 UTC), one `studioflow_private.payment_worker` row, `studioflow_payments_verify_worker('invalid') = false`, `studioflow_payment_health()` = `{agedCreatedOrders: 15, agedRefundRequired: 0, agedRefunding: 0}`. |
| F4 | ✅ **Live regression, now repaired** | The applied worker schedule ran `revoke all on schema studioflow_private from public, anon, authenticated`. Live ACL was `{postgres=UC/postgres, service_role=U/postgres}` — `authenticated` had **no USAGE**, so 13 `SECURITY INVOKER` public wrappers (`studioflow_book`, `studioflow_branch_book`, `studioflow_coupon_book`, `studioflow_branch_coupon_book`, `studioflow_coupon_quote`, `studioflow_available_slots`, `studioflow_branch_available_slots`, `studioflow_branch_android_slots`, `studioflow_ensure_account`, `studioflow_save_workspace`, `studioflow_publish`, `studioflow_update_booking`, `studioflow_validate_ref`) failed with `42501 permission denied for schema studioflow_private` for every signed-in customer booking and owner workspace call. **`20261129120003_restore_studioflow_private_authenticated_usage.sql` is now applied** (grants schema USAGE only, plus a guard that fails if a private relation is ever exposed). Verified: `authenticated` USAGE `true`, `anon` `false`. |
| F5 | ✅ **`20261129071352` / `20261129094002` ordering, resolved and applied** | Both were authored as release-pending but production later recorded `055123`/`120000`, so they sorted *before* applied versions and would block the protected push. Retimestamped **without SQL changes** to `20261129120001` / `20261129120002`; originals archived in `supabase/reconciled-migrations/` with checksums in `retimestamped_applied_migrations`. **Both are now applied** and present in `schema_migrations`. |
| F6 | ✅ **`20261129071352` (Razorpay retry) applied** | **Yes, as `20261129120001`.** Live `public.studioflow_claim_webhook_event` now carries `v_future_max` and the **5-minute** retry bound; the retry-age separation is live. |
| F7 | ⚠️ **Widget shipped; one deployment variable outstanding** | `TURNSTILE_SECRET_KEY` is set in Edge secrets (2026-11-29 05:04 UTC) and the deployed `submit-landing-lead` fails closed: a missing or unverifiable `turnstile_token` returns `403` and stores nothing (`supabase/functions/submit-landing-lead/index.ts`). The client side now exists on `main`: `TurnstileWidget.tsx` renders the widget when `VITE_TURNSTILE_SITE_KEY` is present, `DemoProvider.tsx` mounts it, blocks submit until it is solved, and sends a single-use `turnstile_token` on **both** the Edge call and the same-origin fallback. `src/lib/nexoraLandingData.ts` maps a `403` to `LEAD_VERIFICATION_RETRY_MESSAGE` ("Please complete the human verification, then send your request again.") and `shouldFallbackLead` refuses **all 4xx**, so a rejected verification is never silently re-posted. **What is left is deployment config, not code:** `VITE_TURNSTILE_SITE_KEY` must be a **Vercel build env** variable (an Edge secret with that name does nothing for Vite) followed by a redeploy. Until then the widget renders nothing and every enquiry still gets `403` — correctly, because the Edge gate never loosens. |
| F8 | ✅ PR #207 status, resolved | **Merged into `main`.** It carried the Turnstile widget, `src/lib/reportError.ts`, `server/clientError.ts` and `api/client-error.ts`, plus `20261129120000` (already applied in production and restored here). The earlier `CONFLICTING` state and its stale audit notes about `studioflow-payments` v97 / an undeployed worker no longer apply (see F2/F3). The only follow-up is the Vercel build variable in F7. |

---

## 0. Release order — already completed

**Done.** The protected **Production** workflow ran with
`release_mode=apply_and_deploy` on `main` and applied, in this order, the three
release-pending migrations, then deployed the reviewed Edge Functions and
Vercel:

- `20261129120001_studioflow_razorpay_webhook_retry.sql`
- `20261129120002_studioflow_commercial_foundation.sql`
- `20261129120003_restore_studioflow_private_authenticated_usage.sql` ← **restored booking**

Production now reports 228 applied migrations and newest version
`20261129120003`. The 30 Nov re-check also confirmed `studioflow-payments` ACTIVE v110,
`submit-landing-lead` ACTIVE v51, and 15 aged created orders. Keep steps 3–4 below as the **post-deploy acceptance check** —
run them to confirm the release landed, not to perform it. Do not re-run the
migrations.

3. Verify the repair (read-only, SQL editor):

```sql
select has_schema_privilege('authenticated', 'studioflow_private', 'USAGE') as booking_can_reach_private,
       has_schema_privilege('anon', 'studioflow_private', 'USAGE') as anon_is_expected_false;
```

```sql
-- expect exactly one active job, still one row, still one secret
select jobname, schedule, active from cron.job where jobname = 'studioflow-payment-worker';
select count(*) as worker_rows from studioflow_private.payment_worker;
select name from vault.secrets where name = 'studioflow_payment_refund_worker';
```

4. Smoke-test the customer path end-to-end in the browser (signed-in customer):
   load a published site → open the booking modal → slots load → complete a
   test booking → cancel it from *My bookings*. Every one of those calls the
   wrappers in F4; before the repair each fails with "permission denied for
   schema studioflow_private".

---

## 1. `studioflow-payments` Edge Function and `studioflow_payment_health()`

Already deployed (F2), so this is verification, not deployment. Re-run only
after changing `supabase/functions/studioflow-payments/`.

```bash
supabase login                                   # owner account
supabase functions deploy studioflow-payments \
  --project-ref zilwgiuiygqqardzutxi --use-api
```

Do **not** add `--no-verify-jwt` or `--prune`; the repo's gate check
(`scripts/verify-whatsapp-release-plan.mjs`) fails if either appears.

```sql
-- health + the aged-order buckets the alerting rule uses
select public.studioflow_payment_health();
--   agedCreatedOrders  >= 5   -> stale `created` orders not being reconciled
--   agedRefundRequired > 0    -> refunds stuck before processing  (>15 min)
--   agedRefunding      > 0    -> refunds stuck mid-flight         (>15 min)

-- the aged rows themselves (order_id is the Razorpay order, booking_id the link)
select order_id, booking_id, status, amount_paise, created_at, now() - created_at as age
from public.studioflow_payment_orders
where status = 'created' and created_at < now() - interval '60 minutes'
order by created_at
limit 20;

-- prove the worker authenticates, then watch the function response
select studioflow_private.dispatch_payment_worker();   -- returns a pg_net request id
select id, status_code, content, created
from net._http_response order by created desc limit 5;
```

Watch the Edge log for `studioflow-payments` while the tick runs: expect
`workerTick` claim → `reconcileStaleOrders` (web/UPI-QR + WhatsApp Payment
Links, before hold expiry) → expire holds → process refunds →
`payment_health`, and no `unauthorized` line. A `401` here means the token in
`studioflow_private.payment_worker` does not match `x-worker-token`
verification — re-read the Vault secret and compare its SHA-256.

## 2. Turnstile: missing-token `403` and a real lead

> **Prerequisite (F7):** the widget code shipped, but `main`'s build only renders
> it when `VITE_TURNSTILE_SITE_KEY` is present in the **Vercel build
> environment**. Set it and redeploy *before* running step 4; until then the
> widget renders nothing and step 3 is an expected `403` rather than a bug while
> step 4 cannot pass. Do **not** try to work around it by unsetting
> `TURNSTILE_SECRET_KEY`: the function fails closed, so that still returns `403`.
> Do not widen the Edge gate either — the fix is the build variable plus a
> redeploy.

`TURNSTILE_SECRET_KEY` is verified live in Edge secrets; `VITE_TURNSTILE_SITE_KEY`
must be a **Vercel build env** var (an Edge secret with that name does nothing).

1. Vercel → Project → Settings → Environment Variables → add
   `VITE_TURNSTILE_SITE_KEY` (Cloudflare Turnstile **site key**) for
   *Production* (and Preview if wanted), then **redeploy** — Vite inlines the
   value at build time, so a redeploy is mandatory.
2. Confirm the built bundle actually carries it:

```bash
curl -s https://www.nexorasalon.online/ | grep -o 'challenges.cloudflare.com/turnstile[^"]*' | head -2
```

3. Missing-token rejection (must be `403` and must not insert a row):

```bash
BASE=https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/submit-landing-lead
curl -s -o /tmp/body.txt -w '%{http_code}\n' -X POST "$BASE" \
  -H 'Content-Type: application/json' \
  -d '{"full_name":"Turnstile Probe","phone":"+919000000000","city":"Jaipur","lead_type":"demo"}'   # expect 403
cat /tmp/body.txt
```

```sql
-- expect 0 rows for the probe
select count(*) from public.landing_leads where full_name = 'Turnstile Probe';
```

4. Real submission through the browser with the widget present (or the
   Cloudflare test keys `1x00000000000000000000AA` site /
   `1x0000000000000000000000000000000AA` secret in a preview env), then:

```sql
select id, full_name, phone, city, lead_type, status, created_at
from public.landing_leads order by created_at desc limit 5;
```

5. Negative check: a token replayed a second time must also be `403`
   (single-use enforcement), still with no new row.

## 3. Razorpay test-mode lifecycle (6 scenarios)

Use test keys (`rzp_test_…`) in `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`
(Edge secrets, `zilwgiuiygqqardzutxi`) and Razorpay **Test mode** → Webhooks →
`https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-payments`
with `RAZORPAY_WEBHOOK_SECRET`; subscribe to `payment.captured`,
`payment.failed`, `refund.created`, `refund.processed`.

For each scenario record: order status, `studioflow_payment_attempts` rows,
`studioflow_payment_orders` status, and any `studioflow_payment_health_alert`.

```sql
select order_id, booking_id, status, amount_paise, refunded_amount_paise,
       refund_attempts, created_at, verified_at
from public.studioflow_payment_orders order by created_at desc limit 10;
select order_id, payment_id, status, error_code, recorded_at
from public.studioflow_payment_attempts order by recorded_at desc limit 10;
```

| # | Scenario | What must happen |
| - | -------- | ---------------- |
| 1 | Failed payment, then retry → captured | first attempt records `failed` and the order stays unpaid; retry creates a **new** attempt (no duplicate order), capture settles once |
| 2 | Browser closed mid-payment, webhook delivered | `payment.captured` settles the order and the booking becomes confirmed without any client callback |
| 3 | Browser closed, **webhook lost** | `reconcileStaleOrders` finds the aged `created` order on a worker tick before hold expiry, queries Razorpay, settles within ~16 min; `agedCreatedOrders` drops |
| 3b | WhatsApp Payment Link paid, **`payment_link.paid` webhook lost** | link reconciliation fetches the paid link (aged scan plus the pending-hold scan for holds expiring within five minutes), settles via `studioflow_settle_payment_link_capture`, marks `payment_link_status='paid'`, sends the WhatsApp receipt; no generic `studioflow_settle_payment` call |
| 4 | Cancel a captured booking → partial refund → full refund | customer or owner/POS cancellation queues `refund_required` exactly once; ledger accumulates refunded paise, never exceeding the captured amount; order ends `refunded`, `refunding`/`refund_required` clear |
| 5 | Duplicate webhook delivery (replay same event id) | `processed_webhook_events` dedupes; no second settle/refund; `claimed=false` in the log |
| 6 | Kill the worker mid-refund, then let it run again | the stale claim is reclaimed after the lease window and the refund completes exactly once |

Worker-only shortcuts for 3–6 (fast, still test-mode):

```sql
-- force a stale `created` order and let one tick reconcile it
update public.studioflow_payment_orders set created_at = now() - interval '2 hours' where order_id = '<razorpay-order-id>';
select studioflow_private.dispatch_payment_worker();
select public.studioflow_payment_health();
```

### Alert routing

| Signal | Source | Where it lands |
| ------ | ------ | -------------- |
| `studioflow_payment_health_alert` | `studioflow-payments` worker via `safeLogger` (aged thresholds above) | Edge function logs / log drain |
| `client_error_report` | `POST /api/client-error` (`server.ts`, rate-limited, always `204`) and the Edge-side reporter | server logs / log drain |

```bash
# crash reporting path (expect 204; never 5xx for a malformed body)
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://www.nexorasalon.online/api/client-error \
  -H 'Content-Type: application/json' -d '{"kind":"verification","path":"/runbook","at":"2026-11-29T00:00:00Z"}'
```

There is **no** `client_error_report` table in production: `POST /api/client-error`
rate-limits, always answers `204`, and logs the payload through `safeLogger` as
event `client_error_report`. Confirm the event in the server/log-drain output
instead of querying a table.

Wire one log-drain rule per event name (`studioflow_payment_health_alert`,
`client_error_report`) to the owner's alert channel; the thresholds live in the
worker, so the rule only needs to match the event name.

---

## What this branch changed (for review)

- `supabase/migrations/20261129055123_*`, `20261129120000_*`: byte-restored
  sources of the applied worker schedule, made replay-safe (they no longer drop
  browser-role schema USAGE).
- `supabase/migrations/20261129120001_*`, `20261129120002_*`: identical-SQL
  retimestamps of the two release-pending files; originals archived under
  `supabase/reconciled-migrations/`.
- `supabase/migrations/20261129120003_*`: the booking repair (F4).
- `docs/integrations/restored-supabase-history.json`,
  `docs/integrations/release-pending-migrations.json`: reviewed ledger records.
- `scripts/verify-supabase-migration-history.mjs`: pending migrations must sort
  after the newest applied version unless the ledger records the retimestamp.
- `scripts/lib/offline-migrated-db.mjs`: replays the restored worker sources
  twice, the repair twice, and proves the admin/tenant booking path works.

---

## Notes that prevent a bad recovery

- **Never run `supabase migration repair --status reverted`** against this
  project. `20261129055123` and `20261129120000` are already applied; removing
  their history makes the worker schedule replay, and earlier versions of that
  file re-run the schema revoke.
- **Never run the archived copies** under `supabase/reconciled-migrations/`;
  they exist only for checksum review.
- `20261129120001` (Razorpay retry) and `20261129120002` (commercial
  foundation) are **applied** — `apply_and_deploy` released them in version
  order ahead of `20261129120003`. They are now part of production history; the
  archived originals under `supabase/reconciled-migrations/` stay read-only.
- `studioflow-payment-health` alerting reads `agedCreatedOrders >= 5`,
  `agedRefundRequired > 0` in >15 min, `agedRefunding > 0` in >15 min. There
  are currently 15 aged `created` orders, so the next tick will emit
  `studioflow_payment_health_alert` — expected, not a new incident.
- The `deploy` job stays skipped (grey) until `migrate` succeeds **and**
  reports `pending_migrations == 0`. That gate is now **satisfied** (228
  applied, 0 pending), so the job deploys instead of staying grey.
