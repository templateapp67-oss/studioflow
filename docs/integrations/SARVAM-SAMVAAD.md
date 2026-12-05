# Sarvam Samvaad integration (StudioFlow)

## Status and safety

The Sarvam server proxy, signed TEST tool bridge and documented browser SDK adapter lifecycle are represented on PR #274. The actual sarvam-conv-ai-sdk package is not yet pinned in package.json/package-lock.json; the browser provider remains unavailable until a reviewed install and lockfile update completes.

- Catalogue and availability are read-only tools against StudioFlow.
- TEST booking request writes only to studioflow_whatsapp_test_bookings.
- No live appointment row, calendar reservation, Razorpay order, payment or reminder is created.
- Reschedule, cancellation and reminder are not allow-listed and return 409 live_action_disabled.
- No production secret, flag or deployment was changed.

## Default-off feature gates

All voice flags in .env.example default false. For Sarvam website voice on an isolated TEST service, each gate is required:

- NEXORA_VOICE_TEST_MODE=true
- NEXORA_VOICE_WEBSITE_ENABLED=true
- NEXORA_VOICE_SARVAM_ENABLED=true
- NEXORA_VOICE_SARVAM_BROWSER_SDK_READY=true — only after the package is pinned, installed and CI-verified
- NEXORA_VOICE_TEST_SALON_SLUGS includes the exact dedicated test salon
- NEXORA_VOICE_SESSION_SIGNING_SECRET is 32+ random characters
- Sarvam server credentials, SARVAM_TOOL_API_KEY and existing TEST Edge booking key are present

The separate phone flag is independent. Do not copy any TEST values to production. No environment has been changed by this PR.

## Server-only credentials

The optional isolated TEST deployment requires:
- SARVAM_API_KEY
- SARVAM_ORG_ID
- SARVAM_WORKSPACE_ID
- SARVAM_APP_ID
- SARVAM_APP_VERSION (optional positive committed version)
- SARVAM_TOOL_API_KEY (32+ random characters; HTTP tool Bearer secret)
- NEXORA_TAWK_BOOKING_API_KEY (same existing value as isolated TEST Edge Function)
- NEXORA_VOICE_SESSION_SIGNING_SECRET (32+ random characters)

Keep all values server-side, never in VITE_ variables, browser bundles, logs or public config.

## Browser SDK contract

The adapter follows the official sarvam-conv-ai-sdk/browser lifecycle:

1. Construct BrowserAudioInterface.
2. Construct ConversationAgent with apiKey: '', baseUrl: '/api/sarvam/', and server-provided org_id, workspace_id, app_id, optional version, user_identifier, InteractionType.CALL, sample rates and agent_variables.
3. Call agent.start() only after the visitor explicitly presses Start.
4. Await agent.waitForConnect(10). On false/timeout/error, call agent.stop() and present the text-booking fallback.
5. Call agent.stop() on stop, error or route unmount.

Official Sarvam documentation describes this constructor and lifecycle. The current code defines an injectable factory so CI can mock the contract, but does not import the package yet. Keep NEXORA_VOICE_SARVAM_BROWSER_SDK_READY=false until package pin/install, lockfile generation, supply-chain review and full CI succeed.

## Signed tenant scope and HTTP tools

The server mints a 10-minute HMAC-signed voice_scope_token and injects it into Sarvam agent_variables. It is bound to provider=sarvam, surface=website and the explicit allowed salon slug. Tool endpoints require:

- POST
- Authorization: Bearer <SARVAM_TOOL_API_KEY>
- Content-Type: application/json

Use the agent variable @voice_scope_token in the HTTP tool JSON body. For each tool, map the other argument placeholders from the agent's defined tool schema.

Catalogue body:
```json
{ "voice_scope_token": "@voice_scope_token" }
```

Availability body:
```json
{
  "voice_scope_token": "@voice_scope_token",
  "serviceIds": "@serviceIds",
  "date": "@date",
  "stylistId": "@stylistId",
  "branchId": "@branchId"
}
```

TEST booking body:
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

Do not ask the model to provide slug, salonSlug, ownerId, owner_id or tenant ID. The gateway rejects those fields and derives the salon from the signed scope. Request IDs are deterministic for a repeated session/tool request, allowing the downstream Edge Function's (owner_id, request_id) idempotency contract to recognize retries.

Only three tools exist:
- get_salon_catalogue → catalogue (read only)
- check_availability → availability (read only, no slot hold)
- create_test_booking → test-booking (isolated TEST ledger only)

No reschedule, cancellation, reminder, payment, refund or live booking tool is registered.

## Browser security and phone fixture

Express changes Permissions-Policy/CSP only for an explicit TEST allow-listed storefront. The baseline still denies microphone. Vercel static headers remain microphone=() and were not relaxed in this PR; test the Render Express preview separately.

The phone fixture route requires NEXORA_VOICE_PHONE_FIXTURE_TOKEN, a synthetic fixture_ call ID, UUID eventId and an enabled TEST provider. Repeated same fixture event returns duplicate=true; eventId reused with different payload returns 409. This replay store is per-process/in-memory, intended for mock CI only and not suitable for multi-instance real webhook idempotency. It never dials and never creates a booking.

## Remaining verification

- Pin/install sarvam-conv-ai-sdk and update package-lock.
- Verify the actual SDK package exports and TypeScript types against the documented ConversationAgent/BrowserAudioInterface contract.
- Run BrowserAudioInterface permission, connect timeout, start/stop, transcript/error and network-failure tests.
- Verify the Sarvam tool request body inserts agent_variables.voice_scope_token correctly.
- Keep the SDK readiness flag false until those checks pass.
