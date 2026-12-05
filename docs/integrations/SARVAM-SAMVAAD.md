# Sarvam Samvaad integration (StudioFlow)

## Status and safety

This adapter connects the Sarvam Voice Agent runtime to StudioFlow on the server. It is deliberately **TEST ONLY**.

- The catalogue and availability tools read the published salon catalogue and live calendar availability.
- `book-appointment` writes only to `studioflow_whatsapp_test_bookings`.
- A test request does not create a row in `studioflow_bookings`, reserve a calendar slot, create a Razorpay order, or send a reminder.
- Reschedule, cancellation and reminder tool endpoints return `409 live_action_disabled`.
- No production Supabase migration or Razorpay mode change is required.

Do not tell a customer that an appointment is confirmed from a TEST result.

## Required Sarvam setup

All voice endpoints are default-deny. Before the Sarvam website widget can appear in an isolated TEST deployment, set `NEXORA_VOICE_TEST_MODE=true`, `NEXORA_VOICE_WEBSITE_ENABLED=true`, `NEXORA_VOICE_SARVAM_ENABLED=true`, and add the exact published test salon slug to `NEXORA_VOICE_TEST_SALON_SLUGS`. These flags are not configured by this PR and must not be copied into production. The widget remains hidden unless every gate matches.

1. In Indus → Samvaad, open the Aarti agent and **commit** the draft. The Web SDK requires a committed version.
2. Copy the actual `org_id`, `workspace_id` and **app_id** from the Sarvam agent/workspace settings. Do not copy the dashboard route id as the app id.
3. Configure the following server-only environment variables in the deployment:
   - `SARVAM_API_KEY`
   - `SARVAM_ORG_ID`
   - `SARVAM_WORKSPACE_ID`
   - `SARVAM_APP_ID`
   - `SARVAM_APP_VERSION` (optional positive version number)
   - `SARVAM_TOOL_API_KEY` (a new random value with at least 32 characters)
   - `NEXORA_TAWK_BOOKING_API_KEY` (the same existing value already set for the `studioflow-whatsapp-booking` Supabase Edge Function)
4. Add `SARVAM_TOOL_API_KEY` as the Bearer Authorization secret for each Sarvam HTTP tool. Keep every key out of `VITE_*` variables and browser code.

## Runtime proxy

The browser SDK must use:

- `apiKey: ''`
- `baseUrl: '/api/sarvam/'`

The browser obtains public, non-secret agent settings from:

`GET /api/sarvam/config?slug=<published-salon-slug>`

The server proxies only to Sarvam's fixed app-runtime host and injects `SARVAM_API_KEY` as `X-API-Key`. Caller-supplied hosts, credentials and redirects are not accepted. Config and runtime responses use no-store caching and are rate-limited.

## Sarvam HTTP tool endpoints

All tools use `POST`, `Content-Type: application/json`, and:

`Authorization: Bearer <SARVAM_TOOL_API_KEY>`

Use the canonical production origin, for example `https://nexorasalon.online`.

| Sarvam tool | URL | Required JSON fields |
|---|---|---|
| Get Salon Catalogue (add this HTTP tool) | `/api/sarvam/tools/catalogue` | `slug` |
| Check Availability | `/api/sarvam/tools/availability` | `slug`, `serviceIds`, `date`, `stylistId`; `branchId` when the salon has multiple active branches |
| Book Appointment (TEST request only) | `/api/sarvam/tools/book-appointment` | `slug`, `serviceIds`, `date`, `time`, `stylistId`, `customerName`, `customerPhone`, `requestId`, `customerConfirmed: true`; optional `branchId`, `notes` |

### Example payloads

Catalogue:

```json
{ "slug": "salon-slug" }
```

Availability:

```json
{
  "slug": "salon-slug",
  "serviceIds": ["service-id"],
  "date": "2026-12-12",
  "stylistId": "any",
  "branchId": "123e4567-e89b-12d3-a456-426614174000"
}
```

Test booking request:

```json
{
  "slug": "salon-slug",
  "serviceIds": ["service-id"],
  "date": "2026-12-12",
  "time": "11:30",
  "stylistId": "stylist-id",
  "customerName": "Test Customer",
  "customerPhone": "9876543210",
  "notes": "",
  "requestId": "a-new-uuid-per-distinct-test-request",
  "customerConfirmed": true
}
```

The test booking response includes `mode: "test_only"`, `calendarReserved: false`, `paymentCreated: false`, and an explicit non-confirmation message. The request id must be a UUID; reuse the same id only when retrying the exact same request.

The existing Sarvam tools named Reschedule Appointment, Cancel Appointment and Send Reminder must remain unavailable in TEST mode. Their endpoints intentionally return HTTP 409; they do not call production booking or reminder RPCs.

## Frontend widget follow-up

The backend proxy is ready for the official `sarvam-conv-ai-sdk/browser` Web SDK. The floating React voice widget is a separate frontend change: it must use the SDK's user-gesture start, stop and cleanup lifecycle, show microphone permission errors and never embed a Sarvam API key.

Before turning microphone access on, update the shared Express/Vercel Permissions-Policy and CSP to allow microphone access and only Sarvam's documented WebSocket origin. Those policies currently deny microphone access by default and are intentionally not weakened by this backend-only change.
