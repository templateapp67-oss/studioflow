# Studioflow staging release gate

Start on the reviewed branch in a fresh checkout. A passing fixture run cannot certify hosted Auth, bank settlement or an authenticated browser session. Stop if the project is inactive, shared, contains real users, has production redirects, shares provider credentials or can send real notifications. Never use the production workflow to run this procedure.

## 1. Prepare the runner

Use Linux, Bash, Node 22 or 24, Docker, a display for the guided tests, GitHub CLI, and Supabase CLI 3.0.0 as pinned in this repository. Work from the repository root. Keep secrets in a protected environment, never in the checkout, screenshots or logs. Disable shell tracing. No deploy credentials are needed in PR jobs.

```bash
set -euo pipefail
set +x
git switch fix/studioflow-audit-3576b94
git status --short
git rev-parse HEAD
npm ci
node --test tests/stagingGate.test.mjs
export PLAYWRIGHT_PACKAGE_ROOT="$(mktemp -d)"
npm install --prefix "$PLAYWRIGHT_PACKAGE_ROOT" --no-save --no-package-lock playwright@1.65.1
"$PLAYWRIGHT_PACKAGE_ROOT/node_modules/.bin/playwright" install chromium firefox --with-deps
npm run typecheck
npm run build
```

Build the offline bundle before loading any staging variables. Use a machine with direct database connectivity. Provision a new disposable Supabase project with the reviewed Studioflow baseline and migration history. The historical export depends on hosted objects. If the baseline or migration versions do not match, stop and inspect the diff. Do not repair history automatically. Enable password signup and email autoconfirm only in this project. Disable outbound email, SMS, WhatsApp, scheduled production workers and external forwarding. Test signup creates persistent accounts, sites and bookings. Dispose of the isolated project through its owner after evidence retention.

## 2. Configure credentials

In GitHub, protect the **supabase-preview** environment with review and trusted branch rules. The existing preview workflow reads three environment secrets and one repository variable. Only run the next block after independently checking the target in the dashboard. Load these values through the runner secret manager.

| Name | Meaning |
| --- | --- |
| SUPABASE_ACCESS_TOKEN | Management token scoped to the sandbox organization |
| SUPABASE_DB_PASSWORD | Disposable project database password |
| STUDIOFLOW_STAGING_REF | New 20-letter project ref, also used for the GitHub SUPABASE_PROJECT_REF secret |
| STUDIOFLOW_DISPOSABLE_SUPABASE | Explicit value yes after the target check |
| STUDIOFLOW_STAGING_PUBLISHABLE_KEY | Project sb_publishable_ key |
| STUDIOFLOW_STAGING_DB_URL | Direct postgresql://postgres:URL_ENCODED_PASSWORD@db.PROJECT_REF.supabase.co:5432/postgres with no query string |
| QA_OWNER_EMAIL, QA_OWNER_PASSWORD, QA_OWNER_B_EMAIL, QA_OWNER_B_PASSWORD | Separate salon owners |
| QA_CUSTOMER_EMAIL, QA_CUSTOMER_PASSWORD, QA_STAFF_EMAIL, QA_STAFF_PASSWORD | Customer A and assigned service provider A |
| QA_ADMIN_EMAIL, QA_ADMIN_PASSWORD | Separate app admin with an explicit app_admins grant |
| QA_BOOKING_A, QA_BOOKING_B | Two seeded booking UUIDs in different salons. A belongs to customer A and staff A. B has a different customer and staff |
| RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET | Test account only. Keep private values in the staging Edge Function secret store |
| QA_WORKER_TOKEN | Existing staging-only token recognized by studioflow_payments_verify_worker |

The remaining STUDIOFLOW and QA inputs are for a trusted operator runner. The PR workflow does not consume those secrets. Keep MFA enabled. Password-only probes do not prove AAL2. Use enrolled test factors in a separate interactive session and keep a failed policy check blocked.

```bash
export STUDIOFLOW_DISPOSABLE_SUPABASE=yes
check_target() {
  node --input-type=module -e "import {stagingTarget} from './scripts/staging-target.mjs'; stagingTarget()"
}
check_target
repo=templateapp67-oss/studioflow
printf %s "$STUDIOFLOW_STAGING_REF" | gh secret set SUPABASE_PROJECT_REF --env supabase-preview -R "$repo"
printf %s "${SUPABASE_ACCESS_TOKEN:?}" | gh secret set SUPABASE_ACCESS_TOKEN --env supabase-preview -R "$repo"
printf %s "${SUPABASE_DB_PASSWORD:?}" | gh secret set SUPABASE_DB_PASSWORD --env supabase-preview -R "$repo"
gh variable set SUPABASE_PREVIEW_ENABLED --body true -R "$repo"
supabase db push --dry-run --remote="$STUDIOFLOW_STAGING_REF" --password "$SUPABASE_DB_PASSWORD"
```

Review the proposed migrations, target host and backup. Apply only to the approved disposable baseline.

```bash
check_target
supabase db push --remote="$STUDIOFLOW_STAGING_REF" --password "$SUPABASE_DB_PASSWORD" --yes
supabase db push --dry-run --remote="$STUDIOFLOW_STAGING_REF" --password "$SUPABASE_DB_PASSWORD"
```

Require an empty second dry-run. Use the following clean environment for the integrated run. It starts a separate disposable PostgreSQL container for concurrency and uses the hosted database only for the scoped schema check and integration test. Do not export an ambient SUPABASE_DB_URL. The schema suite here verifies staging only.

```bash
check_target
env -i PATH="$PATH" HOME="$HOME" PLAYWRIGHT_PACKAGE_ROOT="$PLAYWRIGHT_PACKAGE_ROOT" \
  STUDIOFLOW_DISPOSABLE_SUPABASE=yes STUDIOFLOW_STAGING_REF="$STUDIOFLOW_STAGING_REF" \
  STUDIOFLOW_STAGING_PUBLISHABLE_KEY="$STUDIOFLOW_STAGING_PUBLISHABLE_KEY" \
  STUDIOFLOW_STAGING_DB_URL="$STUDIOFLOW_STAGING_DB_URL" bash scripts/staging-regression.sh
node scripts/staging-evidence.mjs roles
```

Require zero FAIL, BLOCKED and SKIPPED in test-results/qa/staging.json. The live integration creates two users, checks cross-account access, booking creation, cancellation, storage, sign-out and password changes. The separate role probe checks five distinct identities, two positive booking fixtures, isolation and admin entitlement. Also check denied edits and staff reassignment using synthetic records. A read probe alone cannot certify write policy.

## 3. Razorpay sandbox

Use a fresh test account and test-only webhook. Set the values below on the staging Edge Function, never the PR build. Supabase injects SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server. Never copy privileged keys to VITE variables. Configure the project webhook in the Razorpay test dashboard for payment.captured, payment.failed, refund.created, refund.processed and refund.failed. Use the exact endpoint printed below. Keep a separate secret for this endpoint.

```bash
check_target
export BOOKING_RAZORPAY_MODE=test ENABLE_LIVE_RAZORPAY_ROUTE=false ENABLE_RAZORPAY_ROUTE_SIMULATION=true
[[ "${RAZORPAY_KEY_ID:?}" =~ ^rzp_test_[A-Za-z0-9]+$ ]]
export endpoint="https://$STUDIOFLOW_STAGING_REF.supabase.co/functions/v1/studioflow-payments"
printf '%s\n' "$endpoint"
(
  umask 077
  secrets=$(mktemp)
  trap 'rm -f "$secrets"' EXIT
  printf '%s\n' "RAZORPAY_KEY_ID=$RAZORPAY_KEY_ID" "RAZORPAY_KEY_SECRET=${RAZORPAY_KEY_SECRET:?}" \
    "RAZORPAY_WEBHOOK_SECRET=${RAZORPAY_WEBHOOK_SECRET:?}" BOOKING_RAZORPAY_MODE=test \
    ENABLE_LIVE_RAZORPAY_ROUTE=false ENABLE_RAZORPAY_ROUTE_SIMULATION=true >"$secrets"
  supabase secrets set --project-ref "$STUDIOFLOW_STAGING_REF" --env-file "$secrets"
)
supabase functions deploy studioflow-payments --project-ref "$STUDIOFLOW_STAGING_REF"
node scripts/staging-evidence.mjs preflight
```

Confirm both the dashboard and checkout show test mode. Stop on any mismatch. Do not use personal bank, UPI or card details. Use the provider's test instrument only in the staging UI below. Run a failed attempt, then a successful capture. Check no failed attempt confirms a booking. Match the payment ID, amount in paise, booking UUID and exact event ID in the test dashboard against the ledger. The current implementation uses a 25% advance. Obtain a product decision if 100% is required.

```bash
check_target
read -rp 'Captured booking UUID: ' QA_PAYMENT_BOOKING
read -rp 'Test payment ID: ' QA_PAYMENT_ID
read -rp 'Captured amount in paise: ' QA_AMOUNT_PAISE
read -rp 'payment.captured event ID: ' QA_EVENT_ID
export QA_PAYMENT_BOOKING QA_PAYMENT_ID QA_AMOUNT_PAISE QA_EVENT_ID
node scripts/staging-evidence.mjs captured
```

Redeliver the same signed test event with the same ID via the test provider. Require HTTP 200 with duplicate true and rerun the captured command. Confirm one order, one ledger event, no second booking or receipt. For retries, use a sandbox delivery failure and redelivery within the configured freshness window. Require a failed delivery followed by a successful processing record. If redelivery is unavailable, retain the provider retry gate as blocked. The local concurrency suite exercises simultaneous claims and crash recovery independently.

For simulated settlement use a separate completed marketplace booking, verified test linked account, eligible snapshot, positive owner advance and no refund. Set the four variables above to that capture. The worker also processes pending refunds and notifications, so use only a fully isolated project with outbound providers disabled. Run after the job is due at 22:00 Asia/Kolkata.

```bash
check_target
node scripts/staging-evidence.mjs preflight
curl --fail-with-body --silent --show-error -H 'Content-Type: application/json' \
  -H "x-worker-token: ${QA_WORKER_TOKEN:?}" -d '{"action":"workerTick"}' \
  "https://$STUDIOFLOW_STAGING_REF.supabase.co/functions/v1/studioflow-payments"
node scripts/staging-evidence.mjs simulation
```

A simulated job never proves a bank transfer. For refund testing select the original refundable capture again. Cancel through its test customer account, request the refund through the application, and wait for refund.processed. Confirm the exact refund amount and ID in the provider test dashboard. Redeliver that event and confirm only one refund.

```bash
read -rp 'refund.processed event ID: ' QA_EVENT_ID
export QA_EVENT_ID
node scripts/staging-evidence.mjs refunded
```

The ledger check verifies the supplied event and order separately. Match their relationship against the provider delivery payload before sign-off.

## 4. Authenticated browser checks

Use a clean checkout without .env files. Run the following after the offline bundle tests and before the checkout steps. The app allows localhost:3000 as a browser origin. Allow that redirect in the disposable Auth project. The preview server below blocks external Node TCP connections. This intentionally excludes server-side connectors. Use the browser client for these workflows.

```bash
check_target
export VITE_SUPABASE_URL="https://$STUDIOFLOW_STAGING_REF.supabase.co"
export VITE_SUPABASE_PUBLISHABLE_KEY="$STUDIOFLOW_STAGING_PUBLISHABLE_KEY"
[[ "${RAZORPAY_KEY_ID:?}" =~ ^rzp_test_[A-Za-z0-9]+$ ]]
env -i PATH="$PATH" HOME="$HOME" VITE_SUPABASE_URL="$VITE_SUPABASE_URL" \
  VITE_SUPABASE_PUBLISHABLE_KEY="$VITE_SUPABASE_PUBLISHABLE_KEY" \
  VITE_RAZORPAY_KEY_ID="$RAZORPAY_KEY_ID" NODE_OPTIONS="--require=$PWD/scripts/offline-browser.cjs" npm run build
env -i PATH="$PATH" HOME="$HOME" NODE_ENV=production PORT=3000 \
  node --require ./scripts/offline-browser.cjs dist/server.cjs > /tmp/studioflow-staging-server.log 2>&1 &
preview_pid=$!
trap 'kill "$preview_pid" 2>/dev/null || true' EXIT
sleep 3
kill -0 "$preview_pid"
curl -fsS http://localhost:3000/api/health
node scripts/staging-browser.mjs
```

This is an attended check on a machine with a display. Use test email/password accounts only. Each role gets a fresh context. The script checks the authenticated email against staging Auth after each step. The operator verifies the screen, booking ID, cancellation, calendar, authorization and admin action. Use a new time slot for Firefox. Save redacted screenshots and the matching booking IDs. A missing role, missing admin surface, blocked API or unavailable slot leaves that step blocked. No automatic pass is inferred from login. The guided browser blocks payment traffic, external origins and realtime sockets. Refresh manually to check persisted changes. For checkout, use a separate sandbox browser profile with egress limited to localhost, the approved project and test payment services. Stop on any reference to a different project or live checkout.

After both sections run, stop the local server and remove temporary browser credentials and sandbox artifacts. Keep sanitized results. Never upload raw traces, email addresses, passwords, tokens, cookies or payment payloads.

## 5. Review CI

```bash
git diff --check origin/main...HEAD
gh pr list -R templateapp67-oss/studioflow --head fix/studioflow-audit-3576b94
gh run list -R templateapp67-oss/studioflow --commit "$(git rev-parse HEAD)" --limit 20
```

Only approve the exact tested head after Actions has finished. Local workflow checks do not prove hosted CI passed. No production migration, release workflow, real bank transfer or live charge is part of this gate.
