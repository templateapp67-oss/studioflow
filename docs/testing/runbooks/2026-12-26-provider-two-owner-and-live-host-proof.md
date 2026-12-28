# Provider, two-owner and live-host proof runbooks (2026-12-26)

> **2026-12-27 reconciliation (supersedes the earlier candidate snapshot below):** Main `e7d97db2c247aa4cbbdbe3d7d8a09a139a356f9d` was deployed successfully by [Production run 51978421304](https://github.com/templateapp67-oss/studioflow/actions/runs/51978421304). The actual hosted production database dry-run, 336 migration version matches, zero genuinely pending migrations and 17/17 strict schema parity checks passed; the [exact-commit Cloudflare live audit 51981120757](https://github.com/templateapp67-oss/studioflow/actions/runs/51981120757) also passed. PR #388 had already recorded the four legacy applied versions in the observed ledger; `salon_wa_hub` was already accounted for in `restored-supabase-history.json`. Keep the verified main ledgers unchanged; this PR preserves the earlier read-only evidence as a historical snapshot, not a competing ledger or a new approval. Migration version observations do not attest executed SQL bytes. Provider-backed Razorpay/Resend/WhatsApp delivery, two-owner runtime isolation, exact source attestation where required, and independent exhaustive release review remain unverified. Do not infer full launch readiness or use older CI results as evidence for a newer PR head.


Purpose: close the remaining **mandatory** release blockers recorded in
[`docs/audits/2026-12-26-release-readiness-final-audit.md`](../../audits/2026-12-26-release-readiness-final-audit.md) §8/§10 and
[`docs/testing/nexora-section11-test-matrix.md`](../nexora-section11-test-matrix.md).

These steps cannot run inside the auditing sandbox: outbound HTTPS to Razorpay, Resend, Meta and
`nexorasalon.online` returns `curl 000`, and no browser engine starts (`libnspr4.so`). They are written for an
**owner workstation or GitHub Actions runner** with real egress and the approved secret path.

> Hard rules
> - Never paste credentials into this repository, a shell history, a screenshot or a ticket. Read them into
>   environment variables with `read -rs` or from the owner's password manager.
> - **Do not** re-point production to live Razorpay keys for this proof. `SUBSCRIPTION_RAZORPAY_MODE` is
>   currently `test` (verified by digest, see §0.2).
> - Do not write test identities or test rows into the production project. Use a disposable project
>   (`STUDIOFLOW_STAGING_REF`) for §4.
> - Every run must record the **exact commit** it certifies. Store evidence under
>   `docs/testing/evidence/2026-12-26-provider-run-<provider>.json` and link it from the matrix.

## 0. Preflight (read-only, safe to run anywhere)

### 0.1 Branch and commit under test

```bash
git fetch origin arena/ff1b3c47-studioflow
git checkout --detach origin/arena/ff1b3c47-studioflow
COMMIT=$(git rev-parse HEAD); echo "certifying commit $COMMIT"
```

### 0.2 Secret inventory without reading values

The Edge Function environment of project `zilwgiuiygqqardzutxi` was inventoried read-only on 2026-12-26.
The connector returns SHA-256 digests, never plaintext. Two digests resolve to known literals:

| Secret | Digest (first 12) | Interpretation |
|---|---|---|
| `SUBSCRIPTION_RAZORPAY_MODE` | `9f86d081884c` | SHA-256(`"test"`) → subscription checkout is in **Test Mode** |
| `SUBSCRIPTION_CHECKOUT_ENABLED` | `b5bea41b6c62` | SHA-256(`"true"`) → subscription checkout is **enabled** |

Present (names only): `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`,
`SUBSCRIPTION_RAZORPAY_KEY_ID`, `SUBSCRIPTION_RAZORPAY_KEY_SECRET`, `SUBSCRIPTION_RAZORPAY_WEBHOOK_SECRET`,
`RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_REPLY_TO`, `RESEND_WEBHOOK_SECRET`, `WHATSAPP_API_TOKEN`,
`NEXORA_WA_ACCESS_TOKEN`, `NEXORA_WA_PHONE_NUMBER_ID`, `NEXORA_WA_WELCOME_TEMPLATE`, `NEXORA_WA_TEMPLATE_LANGUAGE`,
`NEXORA_WA_GRAPH_VERSION`, `BOOKING_WHATSAPP_PHONE_NUMBER_ID`, `BOOKING_WHATSAPP_GRAPH_VERSION`,
`EMAIL_RETRY_WORKER_TOKEN`, `SEND_EMAIL_HOOK_SECRET`.

So the blocker is **not** missing configuration. It is the absence of an authorized test payer/recipient, a
reachable webhook capture, and the run itself.

### 0.3 Webhook targets already deployed

| Provider | Endpoint |
|---|---|
| Razorpay (subscriptions) | `https://<project-ref>.supabase.co/functions/v1/studioflow-subscriptions` (signature-verified) |
| Resend delivery events | `https://<project-ref>.supabase.co/functions/v1/resend-webhook` → `public.studioflow_resend_webhook_events` |
| WhatsApp status callbacks | `https://<project-ref>.supabase.co/functions/v1/nexora-whatsapp-webhook` |

## 1. Razorpay Test Mode — checkout → webhook → refund → reconciliation

Closes matrix rows **PAY-03, SUB-03, SUB-04** and the live half of **PAY-07**.

1. Sign in to the app as a throwaway owner on a **disposable** project (or the owner's own paid account with
   explicit approval) and open **Billing → Subscribe**.
2. Choose monthly Grow, start checkout. Use the Test Mode UPI handle `success@razorpay` (or the documented
   test card) so the payment succeeds. Record the provider order id (`order_...`) and payment id (`pay_...`).
3. In the Razorpay dashboard open **Transactions → Payments → `pay_...` → Webhooks** and confirm the
   `payment.captured` delivery with HTTP 200 and its `x-razorpay-event-id`.
4. Trigger a Test Mode refund on the same payment from the dashboard and record the refund id (`rfnd_...`).
5. Read-only verification (SQL editor, `service_role` not required for these tables if run as the owner who just paid):

```sql
-- latest orders and status transitions
select order_id, status, provider_order_id, amount_paise, currency, created_at, updated_at
from studioflow_commercial.subscription_orders
order by created_at desc
limit 5;

-- provider callbacks received and processed
select event_id, event_type, received_at, processed_at
from studioflow_commercial.subscription_webhook_events
order by received_at desc
limit 10;

-- refund + reconciliation trail
select refund_id, payment_id, status, amount_paise, created_at
from studioflow_commercial.subscription_refunds
order by created_at desc
limit 5;

select event_type, from_status, to_status, created_at
from studioflow_commercial.subscription_lifecycle_events
order by created_at desc
limit 10;
```

If a column name differs in the deployed schema, run `select to_jsonb(t) from <table> t order by 1 desc limit 1`
and adjust. Do not run `update`/`delete` to “fix” a row during the proof.

6. PASS evidence: order id, payment id, refund id, one `payment.captured` webhook with 200 and event id, one
   refund row, one activation/refund lifecycle event, and a screenshot of the confirmation receipt with the
   required fields. Redact card/UPI details.

## 2. Resend — test delivery plus delivery webhook

Closes matrix row **MSG-03**.

1. Send a controlled test message through the same sender the app uses (`RESEND_FROM_EMAIL`):

```bash
read -rsp 'RESEND_API_KEY: ' RESEND_KEY; echo
curl -sS https://api.resend.com/emails \
  -H "Authorization: Bearer $RESEND_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"from":"<RESEND_FROM_EMAIL>","to":["<owner-authorized-mailbox>"],
       "subject":"[RELEASE PROOF] Resend delivery 2026-12-26",
       "html":"<p>Delivery proof for the exact release commit.</p>"}'
```

2. Capture the returned `id` (`email_...`). In the Resend dashboard, **Emails** must show `delivered`, and
   **Webhooks** must show a `email.delivered` attempt to
   `https://<project-ref>.supabase.co/functions/v1/resend-webhook` returning 200.
3. Send a real subscription payment-success receipt through the app (Test Mode payment from §1) and confirm the
   inbox received it (this is the row that matters; the manual send only proves sender/domain).
4. Read-only verification:

```sql
select event_id, event_type, resend_email_id, recipient_email, created_at
from public.studioflow_resend_webhook_events
order by created_at desc
limit 10;

select status, attempts, last_error, created_at
from public.studioflow_transactional_email_outbox
order by created_at desc
limit 5;
```

5. PASS evidence: Resend message id + `delivered` state, one webhook 200 with event id, one outbox row reaching
   `sent`, and the mailbox screenshot with headers showing the authenticated sender domain.

## 3. WhatsApp — approved template delivery and callbacks

Closes matrix rows **MSG-02, MSG-04 (WhatsApp half), MSG-05**.

1. Confirm which sender/template is configured, names only:

```bash
# Meta Graph API; read token from the owner's secret store, never from git
read -rsp 'META_SYSTEM_USER_TOKEN: ' META_TOKEN; echo
curl -sS "https://graph.facebook.com/${NEXORA_WA_GRAPH_VERSION:-v21.0}/${NEXORA_WA_PHONE_NUMBER_ID}/message_templates?fields=name,status,language,category" \
  -H "Authorization: Bearer $META_TOKEN" | jq -r '.data[] | [.name,.status,.language] | @tsv'
```

2. Send the approved template (name must match `NEXORA_WA_WELCOME_TEMPLATE` / the approved receipt template) to a
   recipient number the owner controls and has consented to:

```bash
curl -sS "https://graph.facebook.com/${NEXORA_WA_GRAPH_VERSION:-v21.0}/${NEXORA_WA_PHONE_NUMBER_ID}/messages" \
  -H "Authorization: Bearer $META_TOKEN" -H 'Content-Type: application/json' \
  -d '{"messaging_product":"whatsapp","to":"<authorized-e164>","type":"template",
       "template":{"name":"<approved-template>","language":{"code":"<language-code>"}}}' | jq .
```

3. Capture the `wamid` and wait for status callbacks (`sent` → `delivered`, ideally `read`). The webhook writes to
   `public.wa_messages` (and booking reminders to their own tables). Read-only verification:

```sql
select id, direction, status, template_name, created_at
from public.wa_messages
order by created_at desc
limit 10;

select id, status, attempts, last_error, created_at
from public.studioflow_whatsapp_payment_receipt_jobs
order by created_at desc
limit 5;
```

4. PASS evidence: template name + approved status, `wamid`, callback rows for `sent`/`delivered`, and the
   recipient device screenshot. Sandbox/test-mode numbers are acceptable; unattempted templates are not.

## 4. Two-owner isolation, Realtime delivery and revoked session

Closes matrix row **SEC-03** and the delivery half of **MSG-04**. Use a **disposable** Supabase project
(`STUDIOFLOW_STAGING_REF`) or a preview branch — never production identities.

```bash
export STAGING_URL="https://<staging-ref>.supabase.co"
read -rsp 'staging anon key: ' STAGING_ANON; echo
read -rsp 'staging service role key: ' STAGING_SERVICE; echo
```

1. Create owners A and B with the Admin API, sign both in, seed one `in_app_notifications` row for A and one
   invoice object owned by A.
2. In a Node script (or the app in two browser profiles) subscribe to `postgres_changes` on
   `in_app_notifications` as A and as B. Insert an A-owned notification with the service key. Assert A receives
   exactly one event and B receives none.
3. As A, request a signed URL for A's invoice and download it (200). As B, request the same object path and
   assert denial. Cross-tenant `select` on `subscription_orders` as B must return zero rows.
4. Revoke A's session (`auth.admin.signOut(aUserId, 'global')`), then replay A's old access token against
   `studioflow-subscriptions` and PostgREST; both must return 401/`42501`, and the app must land on sign-in.
5. PASS evidence: two user ids, one delivered event for A, zero for B, signed-URL 200 for A and denial for B,
   revoked-token 401, plus a JSON transcript.

## 5. Cloudflare live hostname and exact revision

Closes matrix row **OPS-03**. Only after an authorized deploy of `main`:

```bash
DEPLOYED=$(git rev-parse origin/main)
curl -fsS https://nexorasalon.online/api/health -o /tmp/health.json
jq -e --arg sha "$DEPLOYED" '.status == "ok" and .commit == $sha' /tmp/health.json
curl -sSI https://www.nexorasalon.online | sed -n '1,6p'      # expect 301/308 to apex (or 200)
curl -sSI https://nexorasalon.online | sed -n '1,6p'
```

PASS evidence: health JSON with `commit` equal to the deployed commit, apex 200, `www` redirect, and the
Cloudflare deployment id from the Production run. A local `workerd` smoke (already PASS) does **not** satisfy this.

## 6. Owner attestation for the four applied-but-unattested migrations

The four legacy pre-hotfix migrations are recorded applied in production (17/6/6/37 statements) but were never
byte-attested against an approved review artifact. `docs/integrations/release-pending-migrations.json`
keeps them `pending_owner_review` on purpose; the verifiers
(`verify-supabase-migration-history.mjs` legacy guard, `verify-unified-customer-identity.mjs` projection gate)
fail closed if they disappear without attestation.

For each version, the owner must supply the fields listed in
`review_2026_12_26.owner_attestation.required_fields`:

```json
{
  "version": "20261217110000",
  "reconciliation_status": "approved_applied_reconciled",
  "reconciled_by": "<named human>",
  "reconciled_at": "2026-12-26",
  "approval_reference": "<PR review / ticket / signed note URL>",
  "approved_source_sha256": "<sha256 of the LF-normalized file below>",
  "evidence": "docs/testing/evidence/<deployment-or-observation>.json"
}
```

Reproduce the candidate hash exactly as the verifiers do:

```bash
python3 - <<'PY'
import hashlib, pathlib
for f in [
  '20261217110000_staff_public_projection_and_owner_payroll.sql',
  '20261217120000_customer_profile_conflict_count_projection.sql',
  '20261217130000_studioflow_save_booking_message.sql',
  '20261217140000_studioflow_whatsapp_booking_reminders.sql',
]:
    b = pathlib.Path('supabase/migrations', f).read_bytes().replace(b'\r\n', b'\n')
    print(hashlib.sha256(b).hexdigest(), f)
PY
```

After the owner signs off, move the four records to
`docs/integrations/observed-production-migration-applications.json` **and** update the legacy guards; PR #388
already carries that full rewrite (including the seven forward dependency repairs), so rebase on it rather than
duplicating the change. Then re-run:

```bash
node scripts/verify-supabase-migration-history.mjs
node scripts/verify-supabase-applied-history.mjs
node scripts/verify-whatsapp-release-plan.mjs
node scripts/verify-unified-customer-identity.mjs
node scripts/verify-cloudflare-production-gating.mjs
node scripts/verify-production-release-modes.mjs
```

## 7. Recording the results

For each provider create one evidence file:

```json
{
  "schemaVersion": 1,
  "kind": "provider-live-proof",
  "provider": "razorpay-test-mode | resend | whatsapp | two-owner-rls | cloudflare-live",
  "certifiedCommit": "<40-hex>",
  "runAt": "<ISO-8601 with timezone>",
  "operator": "<name>",
  "assertions": [{ "id": "PAY-03", "result": "PASS", "observed": "<ids/timestamps>" }],
  "redactions": ["card/UPI/phone masked"],
  "artifacts": ["<relative path or URL>"]
}
```

Then flip the corresponding matrix row from **BLOCKED** to **PASS (live)** with the evidence link, update audit
§8/§10, and only when every mandatory blocker in §10 has such a record may the verdict change to **GO**.
