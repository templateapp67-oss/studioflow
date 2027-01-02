# NEXORA Customer Booking — read-only voice guide

The existing bottom navigation item on Customer Home and Book opens one isolated voice frame. This integration supersedes the earlier proposed checkout-selection implementation. It does not operate a booking or payment.

- Homepage workflow 16972, Builder 17203 and Booking 17270 are independent. The booking frame uses the dedicated public embed restricted in Dograh to www.nexorasalon.online. Never reuse the Homepage embed for booking.
- The parent begins sharing only after the user opens AI Guide. It reads fixed allowlisted public UI section IDs and viewport visibility, never arbitrary text, field values, actual salon names, account data, location coordinates, prices, slots, screenshots or pixels.
- Only public directory Home/Book are supported; the guide is removed on checkout, salon detail, authentication, private tabs and account/location dialogs. Other/hidden modal views revoke the capability. The public Advanced Filters dialog exposes only its fixed label. Filters may change during an already approved public call.
- Separate random read session and writer capability; browser POST requires exact canonical Origin and same-origin Fetch Metadata. Dograh receives only the read session, with operation read at /api/booking-voice/tool; all other operations fail closed. Session namespace is separate from Builder, and the existing durable store enforces owner/revision/18-second expiry, closure, replay refusal and 30-minute call lifetime. No new Worker binding, database migration or admin secret.
- No persistent voice authority, booking writes, selection, payment or confirmation. The customer uses secure checkout themselves. Unavailable views must be described honestly. Conversation name/city are optional; do not persist as booking data or ask exact address, OTP or telephone.
- The Dograh workflow and widget are managed outside CI. Verify exact release, tool preset session from initial_context.booking_session and POST operation read. Actual production provider voice and physical microphone need owner-device acceptance.

## QA
1. Run offline scoped session and browser fixtures: `node scripts/verify-khushi-dograh-live.mjs` and the existing browser audit which invokes `verifyHomepageVoiceFrameBrowser`.
2. Exact commit CI must complete, including release gate. Do not bypass hosted checks.
3. After authorized merge and deployment, verify exact /api/health commit, one AI Guide in Home and Book, separate Booking voice greeting, and current controls after scrolling or opening filters. Verify private checkout and profile are excluded, close revokes capability, and unavailable view gives an honest response. Confirm Homepage and Builder greetings and physical audio; no paid appointment or real checkout test.
