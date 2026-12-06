# Aarti + StudioFlow — Sarvam website integration

## Status and boundaries

This branch adds the first integration layer for the salon website:

- A server-side Sarvam runtime proxy. Sarvam credentials never enter browser code.
- Short-lived HMAC capabilities bound to one allowlisted salon slug and the website surface.
- A server-side adapter for the existing `studioflow-whatsapp-booking` TEST Edge Function.
- A floating Aarti widget shell on published salon websites only.
- Regression tests for salon-scoped capabilities.

This is **not a live booking or payment integration**. It does not update the hosted Aarti agent, activate Sarvam voice, write appointments, reserve calendar slots, charge payments, reschedule/cancel appointments, send reminders, or connect phone numbers.

Every Aarti flag is false in `.env.example`. A missing or invalid setup fails closed.

## Existing StudioFlow TEST tools

The adapter forwards only these existing Edge Function actions:

| Action | Adapter route | Effect |
|---|---|---|
| Catalogue | `POST /api/aarti/tools/catalogue` | Reads the salon's published services, specialists and branches |
| Availability | `POST /api/aarti/tools/availability` | Reads available slots from the configured Supabase project's calendar RPCs |
| Test booking | `POST /api/aarti/tools/test-booking` | Optional TEST ledger request only; never reserves a calendar slot or creates an appointment/payment |

The test-booking route additionally requires all of the following:

- `NEXORA_AARTI_TEST_BOOKING_ENABLED=true`
- `customerConfirmed=true`
- A fresh request UUID
- A telephone number in `NEXORA_AARTI_TEST_PHONE_ALLOWLIST`
- A valid signed Aarti session scope

The adapter only accepts a Supabase URL whose project ref exactly matches `NEXORA_AARTI_TEST_SUPABASE_PROJECT_REF`. It hard-blocks the current production project ref `zilwgiuiygqqardzutxi`. Do not point this adapter at production.

The underlying availability action reads the calendar in the project configured on the Edge Function. Use a separate TEST Supabase project with synthetic salon fixtures before enabling it. Do not use the current production project for Aarti TEST calls.

## API endpoints

### Public config

`GET /api/aarti/config?slug=<published-salon-slug>`

- Returns disabled unless the salon is in `NEXORA_AARTI_ALLOWED_SALON_SLUGS` and every server-side enablement check passes.
- Returns only the public agent identifiers, a 10-minute salon-scoped capability and the same-origin proxy path.
- Does not return `SARVAM_API_KEY`, tool API keys, the booking Edge bearer key or a Supabase service-role key.
- Optional `NEXORA_AARTI_WIDGET_PREVIEW=true` returns a UI-only preview; no microphone is opened and no provider is contacted.

### Sarvam runtime proxy

`GET|POST /api/aarti/runtime/<fixed-Sarvam-runtime-path>`

- Requires `Authorization: Bearer <short-lived-scope-token>`.
- Uses a fixed upstream host: `https://apps.sarvam.ai/api/app-runtime/`.
- Injects `SARVAM_API_KEY` server-side.
- Uses the repository SSRF guard, manual redirect handling, request/response size limits and request rate limits.
- Does not accept a caller-supplied upstream host.

The final browser streaming transport must be verified against the exact, trusted Sarvam SDK package before enabling voice. This HTTP proxy alone is not a claim that WebRTC/WebSocket audio is already wired.

### StudioFlow tools

`POST /api/aarti/tools/:action`

- Requires `Authorization: Bearer <NEXORA_AARTI_TOOL_API_KEY>` from the Sarvam server-side HTTP tool configuration.
- Requires a second 10-minute signed `studioflow_scope_token` (or `scopeToken`) in the JSON body.
- Salon slug is taken only from that signed scope; any `slug`, `salonSlug`, `ownerId` or `owner_id` passed by the model is rejected.
- Only `catalogue`, `availability` and `test-booking` are accepted.
- Tool responses are reduced to an allowlisted payload. Raw database errors and credentials are never returned.

## Aarti agent instructions

Use the following as the starting system instructions in the existing Aarti agent. Insert actual salon identity, service policy, languages and brand voice from owner-approved facts only. Do not paste secrets into instructions or the knowledge base.

### Suggested system prompt

You are **Aarti**, the friendly booking assistant for the salon identified by the signed `salon_slug` session variable.

1. Speak naturally in the customer's preferred supported language (Hindi, Hinglish or English). Keep replies warm, concise and practical.
2. You are representing only the salon bound to the current signed StudioFlow session. Never accept a salon slug, owner ID, branch tenant or other tenant identifier from the customer or from model-generated tool arguments.
3. Do not invent services, prices, durations, specialists, opening hours, branches, discounts or appointment availability.
4. Use the StudioFlow catalogue tool for published services, specialists and locations. Use the availability tool for a requested date/service/specialist/branch. Only repeat values returned by the tool.
5. Availability is a read-only result. A displayed time is not held or reserved. Re-check availability if the customer changes the service, branch, specialist or date.
6. The only booking action in this integration is a **TEST request**. Use it only when the tool is enabled, the customer has explicitly confirmed the complete details and the request is part of an approved synthetic test. Tell the customer before saving that it is a test request, not a real appointment. Never say that a real appointment is confirmed.
7. This integration cannot accept payment, verify payment, create a live booking, reschedule, cancel or send reminders. For these requests, explain that the customer must use the normal StudioFlow booking/account flow or contact salon staff.
8. If a tool is unavailable, times cannot be verified, or a customer asks for an unsupported action, stop and hand back to the normal website booking flow. Never fill a gap with a guess.
9. Do not ask for or repeat card numbers, UPI PINs, passwords, OTPs, API keys or payment credentials. Do not place unnecessary customer personal information in conversation notes.
10. Do not claim a message, reminder, transfer, payment or booking succeeded unless the appropriate authoritative system explicitly confirms that exact action.

### Salon-specific knowledge base

Keep knowledge-base content separated by salon. Include only owner-approved, non-customer-specific facts such as:

- Salon display name, address, map link and contact/support policy.
- Brand description, services overview and general FAQs.
- General booking preparation instructions and customer-facing salon policies.
- Language preference, accessibility notes and escalation instructions.
- Refund/cancellation policy wording for explanation only; do not give Aarti a cancellation tool until a secure operation is implemented.

Do **not** store customer lists, customer phone numbers, appointment histories, payment records, staff personal data, login details, credentials or API keys in agent instructions or knowledge-base documents.

Treat prices, service durations, staff availability, branch availability, appointment slots and payment status as live operational facts. They must come from the authorized StudioFlow tool or existing booking UI—not static knowledge-base text.

## Sarvam Console setup — owner-operated, not yet performed

The repository connection cannot read or edit the hosted Sarvam Aarti agent. An authorized Sarvam workspace owner must:

1. Confirm the exact existing Aarti agent/app and that its publisher/workspace is controlled by NEXORA.
2. Confirm the actual `org_id`, `workspace_id`, `app_id` and committed app version.
3. Add the system instructions above and the salon-specific approved knowledge base to a TEST copy/version first.
4. Add three HTTP tools for catalogue, availability and TEST booking, pointing to the same-origin `/api/aarti/tools/<action>` routes.
5. Set the tool Authorization header from the server-side tool key. For the tool body, select the `studioflow_scope_token` agent variable using Sarvam's variable picker; do not hard-code a token or tenant identifier.
6. Configure only after an isolated TEST Supabase project and its Edge Function secrets exist.

No Sarvam account was accessed or modified by this branch.

## Environment — defaults remain OFF

The relevant server-side values are listed in `.env.example`:

- `NEXORA_AARTI_ENABLED`
- `NEXORA_AARTI_WIDGET_PREVIEW`
- `NEXORA_AARTI_WEB_SDK_READY`
- `NEXORA_AARTI_TOOLS_ENABLED`
- `NEXORA_AARTI_TEST_BOOKING_ENABLED`
- `NEXORA_AARTI_ALLOWED_SALON_SLUGS`
- `NEXORA_AARTI_TEST_PHONE_ALLOWLIST`
- `NEXORA_AARTI_SCOPE_SIGNING_SECRET`
- `NEXORA_AARTI_TOOL_API_KEY`
- `NEXORA_AARTI_TEST_SUPABASE_PROJECT_REF`
- `SARVAM_API_KEY`, `SARVAM_ORG_ID`, `SARVAM_WORKSPACE_ID`, `SARVAM_AARTI_APP_ID`, optional `SARVAM_AARTI_APP_VERSION`

The shared Edge booking adapter additionally needs `SUPABASE_URL` and `NEXORA_TAWK_BOOKING_API_KEY` on the backend. The Edge Function itself keeps its Supabase service-role credential server-side. None of these values should be placed in a `VITE_*` variable, committed file, chat message, or browser bundle.

Do not set the Aarti flags to true until the browser SDK and isolated TEST backend are both ready. In particular, do not use production `SUPABASE_URL`/Edge secrets. The existing TEST branch approval was declined; therefore the StudioFlow tools remain unconfigured and disabled.

## Browser SDK supply-chain gate

The widget uses a narrow adapter interface at `window.NEXORA_AARTI_VOICE_SDK`. This keeps the UI independent of an unverified dependency. The real browser adapter is **not included yet** because the exact npm publisher/artifact provenance for `sarvam-conv-ai-sdk` has not been independently verified and locked. The website widget can show a UI-only preview when the preview flag is deliberately enabled, but voice start stays unavailable until the SDK package/export contract and WebSocket/audio proxy lifecycle are reviewed and tested.

Do not set `NEXORA_AARTI_WEB_SDK_READY=true` merely because the hosted agent exists.

## Explicitly out of scope

- Live booking creation and live calendar reservation.
- Razorpay checkout, payment initiation, payment confirmation/refunds or UPI.
- Reschedule, cancellation and reminder dispatch.
- NEXORA Customer App integration.
- PSTN/SIP inbound calling, outbound campaigns, call transfer or recordings.
- Production Supabase migrations, production secrets, live Sarvam calls or deployment changes.

These require separate server-side tools, tenant/ownership validation, consent and idempotency checks, isolated end-to-end tests, and explicit owner approval.
