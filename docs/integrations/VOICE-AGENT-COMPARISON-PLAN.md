# NEXORA SalonOS voice agent — TEST-only implementation and provider comparison

**Decision:** build both customer surfaces (website voice assistant and phone calling agent), while comparing OpenAI and Sarvam before selecting a default provider.

**Release boundary:** this document authorizes implementation and verification on the existing PR branch only. It does not authorize production activation, live phone calls, deployment, production secrets, live booking writes, payment actions, database migrations, or PR merge.

## 1. Existing PR #274 baseline

PR #274 already contains a Sarvam server adapter at `/api/sarvam/*`:

- server-only Sarvam API key injection to the fixed Sarvam app-runtime host;
- bearer-authenticated catalogue, availability and TEST-booking tools;
- test requests written only to the isolated WhatsApp test ledger;
- reschedule, cancellation and reminder actions fail closed in TEST mode;
- no browser microphone widget yet.

The existing adapter must remain behind explicit TEST-only configuration. A public `/config` response is not an entitlement check and must never be treated as proof that a salon owner has enabled or paid for voice.

## 2. Target architecture

Keep salon business logic provider-neutral. The provider must never own booking truth.

```text
Website microphone ─┐
                    ├─ Voice session adapter (OpenAI | Sarvam)
Inbound test call ──┘                 │
                                      ▼
                            Server-side tool gateway
                                      │
                     catalogue / availability / test-booking
                                      │
                                      ▼
                       Existing TEST-only booking API
                                      │
                                      ▼
                       Isolated test-request ledger
```

Required separation:

- **Transport:** browser WebRTC/WebSocket or SIP/telephony; transport code must not contain booking rules.
- **Provider adapter:** creates provider sessions, translates tool-call envelopes and normalizes errors/usage metadata.
- **Tool gateway:** authenticates the provider, validates strict schemas, rate-limits, applies tenant/salon scope and invokes only the existing TEST API.
- **Booking authority:** StudioFlow APIs remain the source of truth for services and availability. A voice transcript or model response is never proof of a confirmed booking.
- **Tenant isolation:** every tool call must resolve the published salon slug to a verified tenant context server-side. Never trust a model-supplied owner id, salon id or branch id without server-side validation.
- **Audit:** record provider, transport, opaque session id, tool name, outcome, duration and estimated/returned usage. Do not log raw audio, transcript, phone, customer name, API keys or bearer tokens by default.

## 3. Website assistant — first implementation surface

A floating, accessible microphone control is now mounted on published salon storefronts, but remains hidden unless server-side TEST mode, the website flag, a provider flag and the explicit `NEXORA_VOICE_TEST_SALON_SLUGS` allowlist all match. The OpenAI browser path uses a short-lived client secret and WebRTC. The Sarvam browser adapter is an injected SDK seam until the official browser SDK dependency is installed and contract-tested. The website widget is mounted but remains invisible unless the explicit test-salon allowlist and all feature gates match.

Acceptance requirements:

1. Ask for microphone permission only after an explicit user gesture.
2. Provide visible listening/thinking/speaking/stopped states, mute/stop controls, keyboard access and reduced-motion support.
3. Handle permission denial, unsupported browser, network failure, provider quota, timeout and session expiry without blocking normal booking UI.
4. Provide text fallback and a clear handoff to the existing booking interface.
5. Announce clearly that this is a TEST assistant; never claim a real appointment was booked.
6. Keep provider API keys server-side. For OpenAI Realtime browser sessions, issue short-lived ephemeral client credentials from an authenticated/rate-limited server endpoint; never return the long-lived API key.
7. Microphone permission is requested only after the visitor presses Start. The OpenAI adapter uses WebRTC; no broad CSP/Permissions-Policy changes have been made. Sarvam SDK origin policy remains pending until the SDK is installed and its documented endpoints are verified.

## 4. Phone calling agent — second implementation surface

Implement phone transport behind a separate TEST flag and adapter. Start with inbound-only test calls; do not implement outbound campaigns, auto-dialling, reminders or customer re-engagement in this PR.

- OpenAI path: Realtime session connected through a SIP trunk/telephony provider. A phone number, SIP provider configuration and carrier charges are separate dependencies.
- Sarvam path: use the Voice Agents telephony capability only after the account, number and inbound routing are explicitly configured. Sarvam's per-minute voice-agent fee does not include telephony/number charges.
- Before any real call, require a dedicated test number, written owner approval, call disclosure, consent/opt-out behavior, local calling-hour controls and a carrier/provider test.
- Until those external prerequisites exist, verify SIP/webhook parsing with fixtures and mocked transport only. Do not place a real call.

## 5. Provider comparison — facts and limits

| Dimension | OpenAI Realtime | Sarvam Voice Agents |
|---|---|---|
| Website voice | Realtime speech-to-speech; browser WebRTC flow documented | Existing PR proxy is prepared for Sarvam browser SDK; widget is not implemented |
| Tool use | Realtime supports server-side tools/function calling | Agent HTTP tools can call the existing TEST gateway |
| Phone | SIP connection is supported; external SIP carrier/trunk is required | Voice Agents documents phone-number/telephony support; telephony is billed separately |
| Language evaluation | Must test actual salon Hindi/Hinglish and code-mixing; do not assume quality | Documents Hindi plus 10 other Indian languages and code-mixed speech; still must test salon vocabulary |
| Pricing model | Token-based Realtime audio/text usage; estimate from measured sessions and current model rates | Public Voice Agents rate is ₹3.50/min Pay-as-you-go, excluding GST; prepaid; telephony/number extra |
| Cost comparability | Not directly comparable to a per-minute bundled agent rate | Includes agent platform and speech/language/voice models in the per-minute rate |
| Main cost risk | Audio token usage, model choice, session duration, carrier/SIP costs | Billed conversation minutes, prepaid balance, telephony/number charges, GST |

Official references (recheck before commercial packaging because rates and product capabilities can change):

- OpenAI Realtime guide: https://developers.openai.com/api/docs/guides/realtime
- OpenAI Realtime model pricing: https://developers.openai.com/api/docs/models/gpt-realtime-2.1
- OpenAI API pricing: https://developers.openai.com/api/docs/pricing
- Sarvam Voice Agents pricing: https://docs.sarvam.ai/voice-agents/pricing
- Sarvam Voice Agents overview: https://docs.sarvam.ai/conversations/why-voice-agents

**Important pricing rule:** do not convert OpenAI's token rates into a fabricated flat ₹/minute estimate. Run repeatable test sessions, capture actual usage fields, convert using a dated FX assumption only for internal comparison, and list telephony separately. Do not promise unlimited minutes or set customer plan allowances until observed per-session costs and tenant-level metering exist.

## 6. Fair comparison test protocol

Run the same scripted salon scenarios against both providers using the same salon catalogue, availability fixtures, prompt, tool schema and network environment.

Scenarios:

- Hindi, English and natural Hinglish opening and language switching.
- Service discovery, price, duration, working hours and branch clarification.
- Availability lookup for a requested date, stylist and branch.
- User correction / interruption while the assistant is speaking.
- Background salon noise, short utterances, names and service vocabulary.
- Ambiguous date/time, unavailable slot, closed day and missing customer detail.
- User asks to book, confirms details, then receives an explicit TEST-only non-confirmation.
- Tool timeout, invalid tool payload, expired session, provider quota and disconnect.
- Phone transport fixture: inbound event authentication, duplicate webhook/idempotency, hang-up and handoff.

Record per scenario: task completion, tool correctness, unsupported claims, language comprehension, first-audio latency, response latency, interruption recovery, failure recovery, actual provider usage/cost and operator effort. Keep a human-reviewed transcript with synthetic customer data only. No real customer data or real calls in the benchmark.

Do not select a provider based on a single demo. A provider must pass all safety and booking-tool correctness cases before latency or price can make it the preferred option.

## 7. TEST-only controls and release gates

- All new flags default OFF; test environment only.
- No live booking, calendar reservation, payment, reminder, cancellation, reschedule or refund tool is registered.
- No Razorpay or subscription checkout changes.
- No production Supabase migration, secret, Vercel environment or deployment change.
- Do not expose long-lived provider credentials in frontend bundles, public config, logs or client storage.
- Provider tool requests must use strict allow-listed schemas, tenant scoping, request-size caps, timeouts, rate limits and idempotency.
- Phone test fixtures must not dial a real number.
- Add automated checks proving default-off behavior, no secret exposure, no unguarded outbound fetch, no live booking route, and clear TEST non-confirmation.
- Keep PR #274 as draft until CI, security checks, and browser/transport tests are green. Do not merge.

## 8. Execution sequence

1. Resolve the existing CI failure caused by Sarvam's raw outbound fetch calls; use the repository's SSRF-guarded outbound helper.
2. Added provider-neutral voice contracts, default-off flags, an explicit test-salon allowlist, and mocked lifecycle/tool/error tests.
3. Added the website widget behind the default-off TEST flag and allowlist. OpenAI WebRTC browser transport and Sarvam SDK injection seam are present; route-scoped CSP/Permissions-Policy changes remain deferred until provider origins are verified.
4. Added an OpenAI Realtime ephemeral-session endpoint (`POST /api/voice/openai/session`) and browser WebRTC adapter; it returns 503 when the server-only key is absent and does not make paid calls in CI. Tool execution remains mock-only pending the server-side gateway integration.
5. Added a Sarvam browser adapter injection seam. The official browser SDK package/factory and real connection contract are not yet wired; keep credentials unset unless separately supplied.
6. Add phone adapter interfaces and fixture-based SIP/telephony tests; no real dialing.
7. Run the provider benchmark manually with synthetic data and record observed costs/latency before recommending a provider or plan allowance.
8. Re-run CI and update this PR's evidence. Keep the PR draft and unmerged.

## 9. Current blockers / external prerequisites

- No OpenAI API key, Sarvam key/app identifiers, committed Sarvam agent metadata, or dedicated test phone number has been supplied for this implementation session. The OpenAI session endpoint therefore stays unavailable until a TEST-only server key is supplied.
- No approved SIP/telephony provider or inbound test number has been selected.
- The current PR's Vercel preview deployment failed after the preview build; browser E2E is therefore not evidence of a deployed preview. The new provider/widget commits are still awaiting a fresh CI run.
- The previous head's `verify-http-validation.mjs` failure was fixed by routing Sarvam outbound requests through `safeOutboundFetch`; CI passed on commit `9e2339e`. New voice contract/widget changes are awaiting their own CI run.

These blockers do not prevent code-level interfaces, mocks, documentation and static security tests. They do prevent claiming a live provider connection or completed real-call comparison.
