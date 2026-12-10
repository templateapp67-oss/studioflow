# NEXORA SalonOS voice agent — TEST-only implementation and provider comparison

**Decision:** build both customer surfaces (website microphone and inbound phone calling agent), while comparing OpenAI and Sarvam before selecting a default provider.

**Release boundary:** this document authorizes code and verification on the existing PR branch only. It does not authorize production activation, live phone calls, deployment, production secrets, live booking writes, payment actions, database migrations or PR merge.

## 1. Current implementation on PR #274

- Provider-neutral voice session contract/controller for website and phone surfaces.
- Independent feature flags for TEST mode, website, phone, OpenAI and Sarvam; all default OFF.
- Explicit test salon allowlist and a 10-minute HMAC-signed capability bound to provider, surface and salon.
- OpenAI Realtime endpoint issues a short-lived client credential and registers only three tools: catalogue, availability and TEST booking request.
- OpenAI browser WebRTC adapter requests microphone only from the Start gesture, waits for connection, maps microphone errors and cleans up peer/audio/tracks on timeout or stop.
- Server-only voice gateway verifies signed scope, rejects model-supplied tenant/owner IDs, validates strict tool arguments and calls only the existing TEST booking Edge Function actions: catalogue, availability and test-booking.
- TEST booking writes only to the existing studioflow_whatsapp_test_bookings ledger. It does not create live appointments, reserve a calendar slot or create payment.
- Sarvam server proxy uses a fixed upstream host and safeOutboundFetch. Sarvam HTTP tools require a server bearer secret plus the signed per-session scope token in agent_variables.
- Sarvam browser adapter follows the documented ConversationAgent, BrowserAudioInterface, start, waitForConnect and stop lifecycle using an injected factory. However, sarvam-conv-ai-sdk is not yet in package.json/package-lock. NEXORA_VOICE_SARVAM_BROWSER_SDK_READY defaults OFF, so the public config does not offer Sarvam until the dependency is pinned and verified.
- Phone fixture endpoint requires a server-only secret, provider flag, synthetic `fixture_` call ID and event UUID. It never dials. Event identity and payload fingerprints are SHA-256 hashes stored through the shared Postgres RPC `public.studioflow_voice_phone_fixture_claim`; duplicate retries return `duplicate=true`, reusing an event ID with a changed payload returns 409, and an unavailable/unconfigured shared store fails closed with 503.
- Express applies microphone and provider CSP allowances only on allow-listed TEST salon storefront routes. Static Vercel security headers remain deny-by-default.

The booking Edge Function reads the salon's published data/availability, resolves the owner server-side from the slug, and stores only the TEST request ledger entry. It remains the source of truth. A transcript is never proof that an appointment is confirmed.

## 2. Provider-neutral architecture

Website microphone or inbound phone fixture
→ provider adapter (OpenAI or Sarvam)
→ signed session capability
→ server-side tool gateway
→ existing TEST-only booking Edge Function
→ isolated test-request ledger

The model never owns tenant identity. The provider cannot select a salon slug, owner ID or branch owner ID. These values are derived and checked server-side from the signed capability and the existing booking Edge Function.

## 3. Website assistant

The widget is mounted on published salon sites but hidden unless TEST mode, website flag, a ready provider, HMAC signing secret and the explicit salon allowlist all match.

Acceptance checks:
1. Request microphone permission only after explicit user gesture.
2. Show listening/thinking/speaking/stopped and error states.
3. Map permission denied, missing microphone, microphone busy, unsupported browser, timeout, provider failure and expired session into a text-booking fallback.
4. Stop/cleanup audio tracks, peer, data channel and provider session on user stop, route unmount and failure.
5. Clearly state TEST mode; never say an appointment is confirmed.
6. Keep long-lived provider keys on the server.
7. Keep route security policy scoped to the allow-listed TEST storefront. Vercel static headers are still restrictive; no global microphone/CSP relaxation has been made.

OpenAI's browser path uses a short-lived client secret and WebRTC. The browser sends allowed tool calls to the signed-scope server gateway.

Sarvam's adapter maps the documented browser SDK lifecycle and public proxy config. Its npm package/lockfile is still pending a reproducible install and CI review. The separate SDK-readiness flag must stay false until that is complete.

## 4. Phone calling agent

Phone transport remains fixture-only. The fixture endpoint checks a server token, enabled phone/provider TEST flags, synthetic call ID and event ID. It returns explicit dialed=false and bookingCreated=false. Replayed event IDs return duplicate=true; reusing an event ID for a different payload returns 409.

The shared idempotency ledger is defined in `supabase/migrations/20261206002000_voice_phone_fixture_idempotency.sql`. That migration is listed as `pending_owner_review` and has not been applied to any Supabase environment. Until an owner approves it for an isolated TEST Supabase project and the TEST service has its own server-only service-role credential, the fixture endpoint correctly returns 503 rather than falling back to an in-memory map. Once the isolated TEST migration is applied, the RPC provides cross-instance replay protection. No SIP provider, phone number, real inbound call or outbound dialling is configured.

## 5. Provider comparison

| Dimension | OpenAI Realtime | Sarvam Voice Agents |
|---|---|---|
| Website voice | Browser WebRTC and short-lived credentials skeleton implemented | Documented ConversationAgent lifecycle represented; npm package not yet pinned/installed |
| Tool use | Server-side allow-listed tools via signed scope | HTTP tools via signed scope in agent_variables |
| Phone | Requires SIP trunk/carrier; fixture only here | Requires account/number/telephony setup; fixture only here |
| Hindi/Hinglish | Must benchmark with same prompts and salon vocabulary | Must benchmark with same prompts and salon vocabulary |
| Cost | Token/audio usage; measure actual provider usage | Per-minute platform pricing; telephony and GST are separate |

Official references (verify again before any commercial packaging):
- OpenAI Realtime guide: https://developers.openai.com/api/docs/guides/realtime
- OpenAI Realtime model pricing: https://developers.openai.com/api/docs/models/gpt-realtime-2.1
- OpenAI API pricing: https://developers.openai.com/api/docs/pricing
- Sarvam browser SDK: https://docs.sarvam.ai/conversational-ai/web-sdk
- Sarvam Voice Agents pricing: https://docs.sarvam.ai/voice-agents/pricing

Do not convert token pricing into an invented flat INR/minute estimate. Run identical synthetic scenarios, measure actual provider usage, latency, tool accuracy and failure recovery, and include telephony separately. Do not promise unlimited minutes or customer allowances until per-session usage and tenant metering have been measured.

## 6. Automated tests added

- Default-off flags and allowlisted test salon scope.
- Session lifecycle, mock provider start/stop, tool routing and provider failure fallback.
- Signed scope expiry/provider/surface/tenant validation.
- OpenAI microphone permission denial, WebRTC timeout, failure cleanup, success and stop cleanup.
- Sarvam SDK constructor config, documented baseUrl/apiKey contract and stop after connection timeout.
- Route-scoped microphone permission and provider CSP origins.
- Phone fixture authentication, synthetic call ID/event ID validation, duplicate replay and event-ID collision rejection.

The tests are included in npm run test:voice and the main npm test command. They have not yet been confirmed green on the latest PR head.

## 7. Current verification and blockers

- Previous head 9e2339e passed main CI, security scans, dependency audit and Supabase Preview after Sarvam outbound calls were switched to safeOutboundFetch.
- A later CI run failed TypeScript at voiceToolGateway.ts and voiceProviders.ts. The discriminated-union guard and Sarvam adapter callback type have since been corrected, but the new head still needs a fresh full CI run.
- Security scans, dependency audit and Supabase Preview were successful on the later run before the TypeScript fixes.
- Vercel Preview can access the existing project, pull Preview environment and build. The deploy command fails with an other-or-unknown category; Browser E2E is skipped and no preview URL is verified.
- Render account/dashboard state has not been accessible from the connected tools. The repository contains no Render Blueprint (render.yaml/render.yml), Render deployment workflow, Render-specific docs/scripts, Dockerfile/Procfile, or Node-version pin. Do not assume that no Render service exists; the already-configured Render service's domain, environment, health check, instance and deploy settings remain unverified. No Render configuration has been overwritten or created.

## 8. Remaining work

1. Verify latest PR head and rerun full CI; fix all newly surfaced type/test/build/security failures.
2. Pin and install the official sarvam-conv-ai-sdk package and update package-lock in a network-enabled, reviewed environment. Keep the readiness gate false until its exact SDK contract tests pass.
3. Run OpenAI and Sarvam gateway tests with synthetic salon fixtures and prove there are no live booking tool registrations.
4. Obtain owner approval and apply the pending phone-fixture idempotency migration only to an isolated TEST Supabase project; verify the TEST-only server credential and duplicate/replay contract there. Never apply this migration to production as part of this PR.
5. Resolve Vercel Preview deployment and get browser E2E evidence; separately obtain Render dashboard/service evidence before making Render transfer claims.
6. Run matched Hindi/English/Hinglish scenarios and record actual usage/latency before selecting a provider or proposing plan minute allowances.

No production secrets, migrations, deployments, live calls, live appointments or PR merge are authorized by this PR.
