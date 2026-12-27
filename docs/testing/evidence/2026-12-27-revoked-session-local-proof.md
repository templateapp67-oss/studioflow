# Revoked-session regression — isolated local integration proof

Baseline PR #389: `f2934ed61d35f622e5b40740dee7d361803e6b6d`.
Candidate: `20261227181932_studioflow_revoked_session_guard.sql`.
Test date: December 27, 2026, IST. No hosted/production database writes.

## Real local integration

Disposable PostgreSQL 17.12, Supabase Auth v2.200.0, PostgREST v18.0,
two synthetic owner Auth accounts, exact notification table policies and
existing Data API pre-request/MFA functions. No real provider calls.

| Assertion | Before candidate | After candidate |
| --- | --- | --- |
| Distinct owners see only their own notification | PASS | PASS |
| Anonymous notification read denied | PASS | unchanged ACL |
| Global sign-out disallows refresh | PASS | unchanged Auth |
| Unexpired access token replay after sign-out | HTTP 200, one private own row (FAIL) | HTTP 403, SQLSTATE 42501 (PASS) |
| Legitimate re-login restores access | — | PASS |
| Direct notification RLS outside the Data API pre-request hook | — | revoked token returns zero rows (PASS) |

The migration was applied twice to the local fixture. The disposable
database was removed and local Auth/PostgREST services stopped.
The current production hook definition was corroborated through a read-only
catalog inspection; production was not tested with an old JWT.

Automated regression `scripts/verify-revoked-session-guard.mjs` also covers
missing/malformed/mismatched/expired session IDs, verified MFA and recovery
window preservation, anonymous/service-role pre-request behavior, and no
direct client access to Auth sessions. The full SQL migration verification,
migration ledger, WhatsApp release-plan, production release-mode, and
Cloudflare gating tests passed locally.

## Release status

Still **NO-GO**. New migration is pending independent owner review, hosted
Preview proof, and protected production application. This proof does not
certify hosted Realtime delivery or signed-URL storage behavior, Razorpay,
Resend, or WhatsApp live test callbacks. No gate was relaxed.
