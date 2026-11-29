# Production verification runbook — remaining live checks (29 Nov 2026)

Status of every check that cannot run inside an agent sandbox (no Supabase CLI,
no outbound `*.supabase.co`, no Vercel or Razorpay credentials), plus what was
already verified read-only against project `zilwgiuiygqqardzutxi`.

Read the **Findings** section first: two items in the previous audit
(`docs/audits/production-reliability-security-audit-2026-11-29-*.md`, PR #207)
are already resolved, and one **live production regression** was found and is
repaired by migration `20261129120003`.

---

## Findings (verified 29 Nov 2026, read-only Supabase connector)

| # | Item | Result |
| - | ---- | ------ |
| F1 | `supabase_migrations.schema_migrations` vs `supabase/migrations` | **Mismatch fixed in this branch.** Production held 225 rows; the repo held 224 sources. `20261129055123_studioflow_payment_worker_schedule` had no local source at all (applied via connector) and `20261129120000_studioflow_payment_worker_schedule` only existed on the unmerged `arena/27785be6-studioflow` branch (PR #207). Both are now restored, byte-verified against the SQL production recorded (md5 `b73b3ee62f8f08d3d07fcc4090d76c9b` and `e0f3096370575ce8ef2d574f7296e376`), and recorded in the reviewed ledger. The protected `migrate` job now gets past *Verify local and remote Supabase migration history*. |
| F2 | `studioflow-payments` Edge Function version | **Already deployed.** Live version is **108**, updated 2026-11-29 (`workerTick`/`paymentHealth` code path). The audit's "still v97 — deploy required" note is stale. |
| F3 | Payment worker cron | **Live and correct.** `cron.job` has exactly one `studioflow-payment-worker` (`* * * * *`, active), Vault secret `studioflow_payment_refund_worker` exists (created 05:51:23 UTC), one `studioflow_private.payment_worker` row, `studioflow_payments_verify_worker('invalid') = false`, `studioflow_payment_health()` = `{agedCreatedOrders: 15, agedRefundRequired: 0, agedRefunding: 0}`. |
| F4 | 🔴 **Live regression: browser booking is broken** | The applied worker schedule ran `revoke all on schema studioflow_private from public, anon, authenticated`. Live ACL is now `{postgres=UC/postgres, service_role=U/postgres}` — `authenticated` has **no USAGE**. 13 public wrappers are `SECURITY INVOKER` and route into that schema (`studioflow_book`, `studioflow_branch_book`, `studioflow_coupon_book`, `studioflow_branch_coupon_book`, `studioflow_coupon_quote`, `studioflow_available_slots`, `studioflow_branch_available_slots`, `studioflow_branch_android_slots`, `studioflow_ensure_account`, `studioflow_save_workspace`, `studioflow_publish`, `studioflow_update_booking`, `studioflow_validate_ref`), so every signed-in customer booking and owner workspace call fails with `42501 permission denied for schema studioflow_private`. **Repair:** `20261129120003_restore_studioflow_private_authenticated_usage.sql` (release-pending; grants schema USAGE only, plus a guard that fails if a private relation is ever exposed). |
| F5 | `20261129071352` / `20261129094002` ordering | Both were authored as release-pending but production later recorded `055123`/`120000`, so they sorted *before* applied versions and would block the protected push. Retimestamped **without SQL changes** to `20261129120001` / `20261129120002`; originals archived in `supabase/reconciled-migrations/` with checksums in `retimestamped_applied_migrations`. Both remain unapplied and owner-review pending. |
| F6 | `20261129071352` (Razorpay retry) applied? | **No.** Live `public.studioflow_claim_webhook_event` still has the previous body; the retry-age separation is not live. |
| F7 | 🔴 **Live regression: landing leads are rejected** | `TURNSTILE_SECRET_KEY` is set in Edge secrets (2026-11-29 05:04 UTC) and the deployed `submit-landing-lead` fails closed: a missing or unverifiable `turnstile_token` returns `403` and stores nothing (`supabase/functions/submit-landing-lead/index.ts`). But `main` has **no client-side Turnstile widget and never sends `turnstile_token`** — `src/lib/nexoraLandingData.ts` posts the lead without it. So every landing-page enquiry currently gets `403`. The widget (`TurnstileWidget.tsx`, `DemoProvider.tsx`, `turnstile_token` in the payload) exists **only on the unmerged `arena/27785be6-studioflow` branch (PR #207)**, which is now `CONFLICTING`. `VITE_TURNSTILE_SITE_KEY` is also set as an **Edge secret**, where it does nothing. |
| F8 | PR #207 status | **Open, `CONFLICTING`, 20 checks with no failures recorded.** It is the only place that carries the Turnstile widget, `src/lib/reportError.ts`, `server/clientError.ts` and `api/client-error.ts`, plus `20261129120000` (already applied in production and restored here). It must be rebased and reviewed, or ported in pieces; its audit docs describe `studioflow-payments` as v97 and the worker as undeployed, both now stale (F2/F3). |

---

## 0. Unblock production first (release order)

1. Merge the PR that carries this runbook and `20261129120003`.
2. Run the protected **Production** workflow on `main` with `release_mode=apply_and_deploy`
   (Actions → Production → Run workflow). It applies, in this order, the three
   release-pending migrations, then deploys the reviewed Edge Functions, then Vercel:
   - `20261129120001_studioflow_razorpay_webhook_retry.sql`
   - `20261129120002_studioflow_commercial_foundation.sql`
   - `20261129120003_restore_studioflow_private_authenticated_usage.sql` ← **restores booking**
3. Verify the repair immediately (read-only, SQL editor):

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
`workerTick` claim → expire holds → process refunds → `reconcileStaleOrders` →
`payment_health`, and no `unauthorized` line. A `401` here means the token in
`studioflow_private.payment_worker` does not match `x-worker-token`
verification — re-read the Vault secret and compare its SHA-256.

## 2. Turnstile: missing-token `403` and a real lead

> **Prerequisite (F7):** `main` ships no Turnstile widget, so a real lead cannot
> succeed until the widget from PR #207 lands. Until then, step 3 below is an
> expected `403` rather than a bug, and step 4 cannot pass. Land the widget
> first, then run this section end-to-end. Do **not** try to work around it by
> unsetting `TURNSTILE_SECRET_KEY`: the function fails closed, so that still
> returns `403`. Ship the widget.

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
select order_id, payment_id, status, failure_code, created_at
from public.studioflow_payment_attempts order by created_at desc limit 10;
```

| # | Scenario | What must happen |
| - | -------- | ---------------- |
| 1 | Failed payment, then retry → captured | first attempt records `failed` and the order stays unpaid; retry creates a **new** attempt (no duplicate order), capture settles once |
| 2 | Browser closed mid-payment, webhook delivered | `payment.captured` settles the order and the booking becomes confirmed without any client callback |
| 3 | Browser closed, **webhook lost** | `reconcileStaleOrders` finds the aged `created` order on a worker tick, queries Razorpay, settles within ~16 min; `agedCreatedOrders` drops |
| 4 | Cancel a captured booking → partial refund → full refund | ledger accumulates refunded paise, never exceeding the captured amount; order ends `refunded`, `refunding`/`refund_required` clear |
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
  foundation) are still **unapplied**. `apply_and_deploy` applies them in that
  order ahead of `20261129120003`. Review them before releasing; if you only
  need the booking repair, apply `20261129120003` alone and keep the other two
  pending.
- `studioflow-payment-health` alerting reads `agedCreatedOrders >= 5`,
  `agedRefundRequired > 0` in >15 min, `agedRefunding > 0` in >15 min. There
  are currently 15 aged `created` orders, so the next tick will emit
  `studioflow_payment_health_alert` — expected, not a new incident.
- The `deploy` job stays skipped (grey) until `migrate` succeeds **and**
  reports `pending_migrations == 0`; with three pending migrations it will
  stay skipped after this merge until `apply_and_deploy` runs.
