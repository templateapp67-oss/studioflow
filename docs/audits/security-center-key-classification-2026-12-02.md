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

## Shared limiter deployment checklist (not yet verified live)

- Set `SUPABASE_URL` (or `VITE_SUPABASE_URL`) to the correct HTTPS project
  origin for the shared rate-limit RPC; otherwise the code uses the built-in
  default project URL. Set server-only `SUPABASE_SERVICE_ROLE_KEY`, or
  `SUPABASE_SECRET_KEY` if the former is absent, to that project's privileged
  key. Never put this key in a `VITE_` variable or Security Center public-key
  setting; the Security Center verifies sessions with its publishable/anon key.
- Leave `STUDIOFLOW_DISABLE_DISTRIBUTED_RATE_LIMIT` unset (or anything other
  than `1`). The deployed database must have the service-role-only
  `studioflow_edge_rate_limit_claim` RPC and the server must reach PostgREST.
  Confirm project identity, RPC grants and environment variable *names* without
  recording values. Validate proxy trust settings against the actual ingress:
  untrusted forwarded headers must not select the client's address.
- A missing key, invalid URL, or explicit disable causes per-process address
  fallback, including across cold starts; there is **no** user fallback. A
  configured store returning an error fails closed with 503. Monitor the
  `[rate-limit]` fallback warning, 429s and `rate_limit_unavailable` 503s.
- In an authorized isolated staging project, verify address 60/min enforcement
  across instances and an authenticated user's 60/min budget across addresses,
  429/Retry-After, and 503 when an otherwise configured store is unreachable.
  Confirm per-process fallback and warning with the store deliberately disabled,
  then restore configuration. Use test identities; avoid production load tests.
  Record redacted timestamps, environment, deployment revision and outcomes in
  `docs/security-center/redacted-results.md` before sign-off.
