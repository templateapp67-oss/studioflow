# Sarvam Samvaad integration (StudioFlow)

## Status and safety

The server proxy and TEST-only tools are implemented. The browser adapter follows the documented sarvam-conv-ai-sdk/browser lifecycle, but the npm SDK package is not yet pinned or installed in this branch; the widget therefore keeps Sarvam unavailable until a reviewed SDK factory is supplied.

- Catalogue and availability tools read the published salon catalogue and live calendar availability.
- book-appointment writes only to studioflow_whatsapp_test_bookings.
- A test request does not create a row in studioflow_bookings, reserve a calendar slot, create a Razorpay order, or send a reminder.
- Reschedule, cancellation and reminder actions return 409 live_action_disabled.
- No production Supabase migration or Razorpay mode change is required.
- No live booking, phone call or production secret is enabled by this PR.

Do not tell a customer that an appointment is confirmed from a TEST result.

## Required TEST gates

All voice endpoints are default-deny. In an isolated TEST service only, the Sarvam website path requires:

- NEXORA_VOICE_TEST_MODE=true
- NEXORA_VOICE_WEBSITE_ENABLED=true
- NEXORA_VOICE_SARVAM_ENABLED=true
- NEXORA_VOICE_TEST_SALON_SLUGS=<exact-test-salon-slug>
- NEXORA_VOICE_SESSION_SIGNING_SECRET (32+ random characters)
- server-only Sarvam credentials and the existing TEST booking Edge key

The phone flag is separate. Do not copy TEST flags to production. No deployment environment has been changed in this PR.

## Server-only configuration

Set these only in an isolated TEST environment when ready to perform a provider connection test:

- SARVAM_API_KEY
- SARVAM_ORG_ID
- SARVAM_WORKSPACE_ID
- SARVAM_APP_ID
- SARVAM_APP_VERSION (optional positive committed version)
- SARVAM_TOOL_API_KEY (at least 32 random characters; used as the HTTP tool Bearer secret)
- NEXORA_TAWK_BOOKING_API_KEY (existing secret for the isolated TEST Edge Function)
- NEXORA_VOICE_SESSION_SIGNING_SECRET (at least 32 random characters)

Never put these values in VITE_ variables, browser code, logs or public config. Do not create a new production secret for this PR.

## Documented browser SDK lifecycle

The adapter is designed around the official Web SDK API:

1. Construct BrowserAudioInterface.
2. Construct ConversationAgent with apiKey: '', baseUrl: '/api/sarvam/', and the server-provided org_id, workspace_id, app_id, version, InteractionType.CALL, sample rates and agent_variables.
3. Call agent.start() only after the visitor presses the widget's Start button.
4. Await agent.waitForConnect(10); on false/timeout, call agent.stop() and offer the text-booking fallback.
5. Call agent.stop() on user stop, route unmount or error.

The server provides public, non-secret config from:

GET /api/sarvam/config?slug=<allow-listed-test-salon-slug>

It injects a per-session HMAC-signed voice_scope_token into agent_variables. The long-lived Sarvam API key stays on the server and is injected by the proxy to the fixed Sarvam runtime host. The SDK package and its lockfile entry remain pending a reproducible dependency/supply-chain check; the widget must not be made visible until that dependency is pinned and installed.

## Server-side HTTP tools

Configure each Sarvam HTTP tool with:

- Method: POST
- URL: /api/sarvam/tools/catalogue, /api/sarvam/tools/availability, or /api/sarvam/tools/book-appointment
- Header: Authorization: Bearer <SARVAM_TOOL_API_KEY>
- Header: Content-Type: application/json

Add a dynamic tool body variable named voice_scope_token whose value is the agent variable @voice_scope_token. The signed token is specific to the provider, website surface, allow-listed salon slug and ten-minute session. Do not ask the model to supply a slug, owner id, tenant id or branch owner id.

Example catalogue body:

```json
{
  "voice_scope_token": "@voice_scope_token"
}
```

Example availability body (map each @... to the matching agent/tool argument):

```json
{
  "voice_scope_token": "@voice_scope_token",
  "serviceIds": "@serviceIds",
  "date": "@date",
  "stylistId": "@stylistId",
  "branchId": "@branchId"
}
```

Example TEST request body:

```json
{
  "voice_scope_token": "@voice_scope_token",
  "serviceIds": "@serviceIds",
  "date": "@date",
  "time": "@time",
  "stylistId": "@stylistId",
  "branchId": "@branchId",
  "customerName": "@customerName",
  "customerPhone": "@customerPhone",
  "notes": "@notes",
  "customerConfirmed": "@customerConfirmed"
}
```

The gateway rejects any model-supplied slug, salonSlug, ownerId or owner_id. It derives the salon from the signed token. The request ID is derived deterministically from the signed session and tool request/arguments for retries. The downstream Edge Function then enforces owner-scoped idempotency using (owner_id, request_id) and writes only to studioflow_whatsapp_test_bookings.

Only these tools are allow-listed:

| Tool | Backend action | Side effect |
|---|---|---|
| Get salon catalogue | catalogue | Read-only |
| Check availability | availability | Read-only calendar query |
| Create TEST booking request | test-booking | Isolated TEST ledger only |

Reschedule, cancel, reminder, payment, refund and live booking tools are not registered and return a fail-closed response if requested.

## Current integration limitations

- The documented SDK constructor/lifecycle is represented in the TypeScript adapter and mock tests.
- The package sarvam-conv-ai-sdk is not yet included in package.json or package-lock.json. Do not enable the Sarvam widget until a pinned package has been installed and the lockfile/CI security review pass.
- The Indus agent must be committed and its real IDs supplied to an isolated TEST service before an actual SDK connection can be verified.
- No Sarvam real connection, phone call or live booking has been attempted.
