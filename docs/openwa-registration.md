# OpenWA registration integration (inactive)

This first phase is a server-only transport for new customer signup. It is intentionally not connected to a public endpoint or the existing signup UI. No changes to email verification, Google login, existing customer accounts, owner registration, booking, payments, or WhatsApp billing.

Use a dedicated OpenWA app (`nexora-registration`), six-digit OTPs and a 300-second TTL. Configure its HTTPS origin and API key only through server-side secrets after the service is paired. The adapter rejects redirects, incompatible provider/health responses, unexpected app identifiers, invalid OTP input, and malformed success responses. No raw provider data or secret is returned. It requires a ready Baileys sender; Meta is not yet enabled for this registration transport.

Before enabling: implement durable server-side challenge reservation, rate limiting, exact phone/email or OAuth UID binding, hash-only single-use proof consumption in the Auth transaction, and enforce pending Google account restrictions without breaking existing users. Preserve existing global phone uniqueness and email confirmation. Verify direct Auth API bypass, resend/concurrent attempts, wrong phone/identity, replay, expiry, existing sign-in, booking and payments in isolated preview. The adapter alone does not authenticate a registration.

Run `npm run test:openwa-registration` for mock transport tests; no real WhatsApp messages are sent. Production activation requires a verified dedicated gateway, sender pairing, consented real OTP delivery and a reviewed deployment configuration.

## Phase 2 — durable private challenge store

The same PR now includes an additive, inactive SQL migration with private service-role-only storage, exact phone/subject/challenge binding, serialized reservation, rolling quotas (30/hour, 150/day globally, up to 3/hour and 5/day per phone or subject), five verification attempts, and one-time proof consumption. The proof must be consumed in the same transaction as successful account activation. Tests run against a disposable PGlite database, run the migration twice, and do not access hosted Supabase or WhatsApp.

Gateway source: `templateapp67-oss/OpenWA-OTP@b71f305d3a4633a97d5e2f166e304bcf9af4f59f`. This is an independently hosted dependency; all Nexora UI, API and registration-enforcement changes remain in StudioFlow PR #410. This migration alone does not activate OTP, and must not be deployed until the trusted server endpoint, atomic Auth proof consumption and new Google account registration boundary are integrated and direct-API and live-provider acceptance tests pass.

The private registration orchestration service now binds canonical Indian phone plus normalized email/verified Google UID through domain-separated HMAC, reserves before sending, serializes verification, and returns an opaque random proof only after provider success and durable acknowledgement. The service test uses the actual migration and a mocked provider. No public endpoint or account activation is enabled yet.

The privileged server store now uses the narrow `nexora_registration_challenge_rpc` PostgREST bridge. It grants execution exclusively to `service_role`, calls invoker-only private functions, rejects malformed actions, and never exposes proof consumption as a separate RPC. The integration test exercises the migration through that bridge and checks browser roles cannot execute it. The migration remains pending owner review; this is not a deploy or a public signup endpoint.
