# NEXORA AI Phone Receptionist

## Product boundary

The Phone Receptionist is a separate PSTN/SIP telephony product. It is not the public website browser-microphone widget. A normal mobile/landline call reaches the AI only after the existing carrier/telephony provider routes the salon number to a supported voice-agent deployment or SIP trunk.

The owner workspace module is `AI Phone Receptionist` (module 36). It is owner-only because it contains telephone routing and future calling controls.

## Current PR implementation status

This PR adds:
- A separate Phone Receptionist owner console with setup, inbound flow, outbound workflow previews, call-history empty state, handover preview and analytics empty state.
- A local mock inbound scenario. It creates a client-side timeline only; it does not call an AI provider, PSTN/SIP, Supabase booking APIs, SMS or WhatsApp.
- Provider and salon-number draft inputs. They are not saved to a database or transmitted to a carrier.
- Copyable provider setup checklist and a link to Sarvam's console.
- Default-off feature flags and a server-side eligibility helper for purpose-specific outbound consent.
- Automated tests that ensure live inbound/outbound calling, recording and transcript persistence are hard-disabled by this code.

Not implemented/enabled yet:
- Actual phone-number connection, forwarding, SIP trunk, inbound deployment, real booking lookup/create/reschedule, campaign creation, outbound dialing, human call transfer, audio recording, transcript storage and call log ingestion.
- No telephony credentials, provider secrets, phone numbers or recording consents are configured by this PR.
- No migration or production database change is applied by this PR.

## Provider architecture

Recommended first implementation target: **Sarvam Voice Agents with the salon's existing supported telephony provider (BYOT)**. Keep the existing salon number at its current provider while the provider/vendor confirms whether call forwarding, number routing or SIP trunking is supported. Porting the salon's number is not assumed and is not required merely to build the dashboard.

Provider connection types to validate with the carrier:
- Existing Indian telephony account using a supported Sarvam BYOT connection (for example Exotel, Smartflo, Plivo or custom SIP, subject to the current provider's support and account eligibility).
- A dedicated voice/SIP number with a documented fallback to the staffed salon line.
- A carrier-confirmed human handover destination. Transfer support depends on the provider and SIP/REFER implementation; test the receiving phone before any live launch.

Official documentation:
- Sarvam Voice Agents: https://docs.sarvam.ai/voice-agents/overview
- BYOT / telephony connections: https://docs.sarvam.ai/voice-agents/deploy/telephony
- Inbound deployments: https://docs.sarvam.ai/voice-agents/deploy/inbound
- Inbound deployment API: https://docs.sarvam.ai/voice-agents/api/deployments/create
- Call transfer: https://docs.sarvam.ai/voice-agents/build/tools/call-transfer
- Outbound campaigns: https://docs.sarvam.ai/voice-agents/deploy/campaigns/create-campaign
- Analytics / interactions: https://docs.sarvam.ai/voice-agents/analytics/overview
- Sarvam pricing: https://www.sarvam.ai/pricing

## Inbound call flow

1. Carrier routes a call for the verified salon number to the provider.
2. Agent identifies the salon and discloses that it is an AI assistant.
3. It classifies the caller intent: service/pricing, availability, new appointment, existing booking, reschedule, cancel, complaint or staff request.
4. Catalogue and prices are fetched from the salon's published service source of truth. The model must never invent or improvise prices.
5. Availability is fetched from the salon's booking system. No slot is promised/held until the booking API confirms it.
6. Before booking, the agent repeats service, date, time, branch, stylist and customer details, then asks for explicit confirmation.
7. The server revalidates tenant ownership, service availability, opening hours, booking conflicts, payment/deposit requirements and request idempotency.
8. For existing appointments, the server performs authenticated customer/booking ownership checks before returning details or applying reschedule/cancel changes.
9. Human handover is used for explicit customer request, low confidence, complaints/payment issues, repeated misunderstanding, provider failure or unresolved booking state.
10. If transfer fails or staff do not answer, the agent offers a callback path and records a failure event without claiming that a transfer succeeded.

### Booking permission separation

- Read catalogue and availability: read-only.
- Create booking: requires confirmation and must use the existing authoritative booking service.
- Lookup: verify the customer using a suitable booking reference plus a second factor; do not reveal a booking based on phone number alone.
- Reschedule/cancel: verify ownership and repeat all changed details before writing.
- Payment: never collect full card/bank credentials in a call. If a deposit is required, send an approved secure payment link and verify payment status server-side before stating that payment succeeded.

## Outbound call flow

Every outbound job has a purpose, customer eligibility, a permitted time window, an approved caller ID, attempt cap, retry policy, opt-out check and an audit reference.

| Workflow | Trigger | Gate |
|---|---|---|
| Appointment confirmation | Confirmed booking event | Transactional purpose; do not claim success until provider result is recorded |
| Appointment reminder | Configured interval before appointment | Booking still active; avoid unnecessary repeated calls |
| Missed booking follow-up | Customer explicitly asks for callback or has purpose-specific consent | Callback window and consent evidence |
| 45-day rebooking | 45 days after last completed appointment | Marketing-purpose consent, opt-out and eligibility checks |
| Customer feedback | Completed appointment / approved survey window | Disclose purpose and provide a human fallback |

A booking or service relationship alone is not treated as blanket consent for marketing calls. The current UI previews workflows but does not queue or dial them. Before any India launch, confirm the latest TRAI/TCCCPR and carrier requirements for caller identity, sender/telemarketer registration, consent evidence, service-vs-promotional calling category, calling window, DND/opt-out, number registration and complaint handling with the telecom provider and legal/compliance owner. TRAI's current telemarketer guidance says commercial communications must use the appropriate registered sender/header arrangements and distinguishes service calls from promotional calls; do not assume a booking automatically permits a later promotional call. Official guidance: https://www.trai.gov.in/advice-telemarketers and https://www.trai.gov.in/telecom-commercial-communications-customer-preference-regulations

## Human handover

- Destination must be verified by the salon and owned/controlled by the salon.
- Maintain a fallback destination and a callback collection path.
- Capture handover reason and whether the transfer actually connected.
- Never tell the customer that staff answered until the provider confirms connection.
- Keep provider transfer mechanics separate from the booking workflow.

## Call history, transcripts and analytics

Use provider attempt and interaction identifiers as references. Store only the minimum metadata needed for reporting:
- direction, timestamps, connection/termination reason, duration, outcome, provider interaction ID, booking reference (not unnecessary personal details), transfer outcome, failure category and workflow purpose.
- Mask phone numbers by default; restrict any unmasked number to authorized staff.
- Audio recording and transcript storage remain OFF by default. Configure clear caller disclosure, consent, retention, access controls and deletion handling before enabling.
- Analytics should distinguish attempted calls from answered interactions and confirmed bookings; do not report an attempted call as a successful contact or booking.

## Environment flags

All defaults are false in `.env.example`:
- `NEXORA_PHONE_RECEPTIONIST_TEST_MODE`
- `NEXORA_PHONE_RECEPTIONIST_CONSOLE_ENABLED`
- `NEXORA_PHONE_RECEPTIONIST_INBOUND_SIMULATION`
- `NEXORA_PHONE_RECEPTIONIST_OUTBOUND_PREVIEW`

The guard does not define any environment switch for live calling, outbound dispatch, recording or transcript persistence. These are hard-coded off.

## Commercial model — do not set final NEXORA prices from provider tariff alone

Sarvam publishes separate agent-minute and telephony pricing, with GST and carrier/number charges to be checked separately. BYOT means the telecom provider still bills for PSTN/SIP use. NEXORA's customer plans should be finalized only after measuring real call duration, average call cost, transfer rate, no-answer/retry, language mix, concurrency and carrier charges on an isolated test account.

Do not include unlimited voice calling in a low-priced salon plan. Launch with a paid add-on or minute bundle, hard monthly included minutes, overage alerts, maximum call duration and an owner-controlled spend cap. Do not bill the salon for unconnected/failed interactions unless the provider tariff actually charges for them.

## Release gates before a real phone number is connected

1. Salon owner confirms telecom provider, number ownership, routing capability and staffed fallback.
2. Create an isolated TEST voice agent/workspace; keep production credentials separate.
3. Verify signed server-side tenant scope on every booking tool; model cannot supply owner/salon IDs.
4. Complete booking lookup/create/reschedule contract tests against an isolated test ledger.
5. Verify handover and failure fallback using a controlled test phone.
6. Verify campaign consent evidence, opt-out and calling window on synthetic test cohorts.
7. Verify logs, recordings/transcripts default-off, retention and access controls.
8. Measure cost and latency before publishing packages.
9. Obtain explicit owner approval and separate change authorization before enabling actual PSTN/SIP calls or outbound dispatch.

## Current safety status

PR #274 remains Draft. No live number has been connected, no call forwarded, no outbound call/campaign launched, no booking created/changed, no production secret copied, no recording/transcript collected, no production migration applied and no PR merged.
