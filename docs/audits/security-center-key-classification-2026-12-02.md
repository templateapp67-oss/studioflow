# Security Center API key classification follow-up

The previous configuration check rejected `sb_secret_` keys and literal
`service_role` strings, but legacy Supabase service-role JWTs encode the role
in their payload and passed that check. The Security Center now rejects JWT-like
keys unless their decoded role is `anon`, including malformed JWTs. This is a
configuration guard, not JWT authentication or proof that an opaque key is
public. Operators must still configure the correct publishable/anon key and
protect all service-role secrets. User tokens remain verified by Supabase and
AAL2 and authorization remain enforced in the database.

The per-user distributed budget remains unavailable when the shared store is
unconfigured or explicitly disabled; only the per-process address budget then
applies. Production operators should configure and monitor the shared limiter.
The prior audit's staging sign-offs and live deployment checks remain open; this
follow-up does not perform production calls or establish production compliance.
