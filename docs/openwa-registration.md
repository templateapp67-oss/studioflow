# OpenWA registration integration (inactive)

This first phase is a server-only transport for new customer signup. It is intentionally not connected to a public endpoint or the existing signup UI. No changes to email verification, Google login, existing customer accounts, owner registration, booking, payments, or WhatsApp billing.

Use a dedicated OpenWA app (`nexora-registration`), six-digit OTPs and a 300-second TTL. Configure its HTTPS origin and API key only through server-side secrets after the service is paired. The adapter rejects redirects, incompatible provider/health responses, unexpected app identifiers, invalid OTP input, and malformed success responses. No raw provider data or secret is returned. It requires a ready Baileys sender; Meta is not yet enabled for this registration transport.

Before enabling: implement durable server-side challenge reservation, rate limiting, exact phone/email or OAuth UID binding, hash-only single-use proof consumption in the Auth transaction, and enforce pending Google account restrictions without breaking existing users. Preserve existing global phone uniqueness and email confirmation. Verify direct Auth API bypass, resend/concurrent attempts, wrong phone/identity, replay, expiry, existing sign-in, booking and payments in isolated preview. The adapter alone does not authenticate a registration.

Run `npm run test:openwa-registration` for mock transport tests; no real WhatsApp messages are sent. Production activation requires a verified dedicated gateway, sender pairing, consented real OTP delivery and a reviewed deployment configuration.
