# StudioFlow / NEXORA Security Center — Staging review package v2

Baseline StudioFlow repository commit: `6fac45f8bb2b75c68d86bce98dffe44a78fce634`. This updated package contains the original defensive code and additive migrations for the remaining requested staging features. No repository, deployment, production database, DNS configuration, live scan or external message was changed.

## Where to start

1. Read `BLOCKED/sign-off.md` and record the six approval decisions.
2. Run the read-only commands from `NOT-VERIFIED/live-checks.md` under your authorized accounts. Send only a redacted copy of `NOT-VERIFIED/redacted-results.md`.
3. Use `STAGING/integrate.md` for the isolated checkout, Supabase migration order, React mount points, DNS monitor service and staging acceptance. Do not apply these migrations to production during this review.

| Status | Delivered | Still requires evidence or approval |
|---|---|---|
| GAP | Original DNS TXT, scoped jobs, owner/admin controls and audit, plus platform case creation, queue, lifecycle, version checks, independent approver closure, and separate audit. PDF/JSON attachments use the same report authorization. DNS monitor supports TXT ownership rechecks, optional approved-zone NS drift, reminders, revocation and in-app inbox. React entry and route examples are included. | Confirm the tenant model and admin role assignments. Wire the staging routes and verify the actual app build. Approve pilot hosts, zone baselines and the scheduler. |
| RISK | Non-root offline worker Compose, read-only Docker isolation validator, digest/signature/attestation/SBOM procedure and written vendor/counsel sign-off record. No autonomous PentAGI integration included. | Verify real host settings and behavioral containment in disposable staging. Obtain written license clarification and counsel approval against the exact container artifact. |
| BLOCKED | Six-item staging approval form and recommended provisioning defaults. | Confirm canonical tenancy, admin roles, pilot scope, retention/legal hold, private infrastructure and budget, and commercial decision. |
| NOT VERIFIED | Read-only Vercel, Supabase and Docker instructions and a redacted results form. | Production state, network controls, current runtime images, monitoring and alerting. These were not accessed. |

## Code layout

- `GAP/api/` and `GAP/server/`: authenticated Node API, fixed DNS observations, platform and alert operations, and an attachment generator. PDF uses standard fonts and escapes unsupported characters to explicit Unicode code points. JSON preserves full Unicode. Report bodies contain no raw headers or credentials.
- `GAP/supabase/migrations/`: install in timestamp order. The core migration ties each domain claim and job to the authenticated owner, provisions the initial tenant from `studioflow_websites.owner_id`, and removes caller-supplied actor identity from the restricted result RPC. Additional migrations create admin-only platform records/audit, restrict DNS monitor execution to an independent role, and add controlled retention. Default table access is denied. Only the designated RPCs grant access. The staged defensive application intake remains stopped until approved.
- `GAP/src/components/security/`: owner and admin views, PDF/JSON buttons, DNS alerts and case workflow. The entry hook uses the existing authenticated session and fetches server capabilities before mounting.
- `GAP/ops/`: private DNS monitor entry point and optional systemd service/timer. Disabled by default. TXT and optional zone NS read-only DNS queries are made only for explicitly enrolled domains using configured resolvers. No HTTP, network discovery or external alert delivery.
- `RISK/`: existing offline normalizer and new host/provenance validation, SDK/license evidence and vendor/counsel templates.

## Configuration

| Server configuration | Staging setting |
|---|---|
| `SECURITY_CENTER_ENABLED` | `auto` (default), `true` or `false`. Availability is derived from the project identity, so a deployment no longer answers 404 because the variable was never set; `false` still disables the endpoint. An independent DB flag controls DNS request intake. |
| `SECURITY_CENTER_SUPABASE_URL`, `SECURITY_CENTER_SUPABASE_PUBLIC_KEY` | Isolated Supabase project URL and publishable key. Both default to `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY`, then to the public project identity already shipped to browsers. A secret or service-role key is rejected. |
| `SECURITY_CENTER_WRITER_DATABASE_URL` | Private TLS connection for dedicated login assigned `nexora_security_writer`. The URL disallows query options. |
| `SECURITY_CENTER_DNS_WATCH_ENABLED` | Omit or use `false` until isolated scheduler and DNS scopes are approved. |
| `SECURITY_CENTER_DNS_MONITOR_DATABASE_URL` | Private TLS connection for dedicated login assigned `nexora_security_dns_monitor`. |
| `SECURITY_CENTER_DATABASE_CA` | Approved PEM CA when the system trust store does not trust the DB endpoint. |
| `SECURITY_CENTER_DNS_RESOLVERS` | One to three approved recursive DNS IPs, used with a provider-enforced network allowlist. |
| `EVIDENCE_IMAGE`, `PYTHON_IMAGE` | Separate digest-qualified registry references for the offline normalizer and its optional build. |

Use the restricted `nexora_security_maintenance` role for `nexora_sec_maintenance()` and, after retention approval, `nexora_sec_platform_retention()`. DBA must review inherited existing PostgreSQL PUBLIC grants for every restricted login. Preserve audit-safe case references and do not include private records or credentials in case summaries. Reviewed platform cases hold manual evidence summaries only.

## Reproducible local checks

```bash
npm ci
node --test tests/securityCenter.test.mjs tests/dnsWatch.test.mjs tests/reportPdf.test.mjs tests/database.test.mjs
printf '%s' '{"code":"dns_proof_present"}' | python3 -B RISK/normalizer.py
```

Disposable PostgreSQL tests simulate Supabase JWT claims and validate code and database behavior, including access denial, retention permissions, revocation and workflow concurrency guards. These do not establish deployed Supabase behavior. Run real PostgREST and browser acceptance only in staging. No Docker host or live endpoint is needed to rerun the local tests.


PentAGI execution is not implemented in this release. Keep `SECURITY_CENTER_PENTAGI_ENABLED=false`; no API action starts PentAGI, Docker containers, commands, or autonomous assessments. The capability probe reports `pentagi: { enabled, autonomous: false }` so the UI can state that plainly instead of implying a scanner is running.

## Availability contract (2026-12-01)

The owner screen used to dead-end on "Security Center access is unavailable." because the API returned 404 unless `SECURITY_CENTER_ENABLED` was exactly `"true"`, and because every failure collapsed into a single message. The replacement contract is:

| Signal | Meaning | UI action |
|---|---|---|
| `GET /api/security-center` | Credential-free probe: `enabled`, `configured`, `dns_checks`, `pentagi`, `reason`. Never returns a URL, key or connection string. | Shown as a one-line deployment status on failure. |
| `404 { error: "disabled" }` | `SECURITY_CENTER_ENABLED=false`. | "Turned off for this deployment." |
| `401 { error: "authentication_required" }` | Missing, expired or malformed bearer token. | Sign in again. |
| `403 { error: "forbidden" }` | Authenticated but no owner tenant, no AAL2, or no admin grant. | Enrolment/grant guidance. |
| `503 { error: "not_provisioned" }` | PostgREST 404: the `nexora_sec_*` RPCs are absent. | Apply the migrations, retry. |
| `503 { error: "dns_unconfigured" }` | Writer login and/or resolver list missing. Read-only centre still works. | DNS actions disabled with an explanation. |
| `503 { error: "unavailable", retryable: true }` | Transient upstream failure. | Retry (the client retries once automatically). |

Verification: `node scripts/verify-security-center-availability.mjs` (11 checks), `node --test tests/securityCenter.test.mjs` (handler + configuration), `node --test tests/database.test.mjs` (RBAC, RLS, tenant isolation, capability probe).

## Hardening contract (2026-12-02)

A follow-up audit of the HTTP edge — everything a request touches before the
existing authentication, AAL2 and RLS layers — found two gaps. Both are fixed
without changing the database contract, the UI or any response body the app
relies on.

| Gap | Before | Now |
|---|---|---|
| **No budget on `/api/security-center`** | Every POST performs one outbound Supabase `/auth/v1/user` verification plus at least one PostgREST RPC on the deployment's behalf, with nothing bounding the rate. A stream of attacker-chosen bearer strings amplified against the project's own Auth and PostgREST quotas. | Both mounts (`server.ts` and `api/account/recovery-codes/[action].ts`) put POST behind the shared `rateLimit()` store: 60 requests/minute, `429` + `Retry-After` + `RateLimit-*` when exceeded, and a fail-closed `503 { code: "rate_limit_unavailable" }` when the store is unconfigured or unreachable. The credential-free GET/HEAD probe is separately limited to 60 requests/minute per instance without any shared-store or outbound calls, so it can diagnose that very outage. It never dispatches an authenticated action. |
| **No per-session ceiling** | One valid session could drive the proxy at any rate, and a leaked token could rotate addresses to escape an IP budget. | After the token is verified, `claimSecurityCenterUserBudget()` claims one attempt from the session's own window in the same Postgres store (opaque SHA-256 bucket key, 60/minute). A denial answers `429 { code: "rate_limited" }` before any PostgREST call; a store outage fails closed with `503`. Without a configured store (local development) the claim reports `null` and only the address budget applies. |

Every response — the credential-free probe, denials, validation failures, rate
limits, outages, JSON reports and PDF attachments — now carries:

```
Cache-Control: private, no-store
Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
Cross-Origin-Resource-Policy: same-origin
Referrer-Policy: no-referrer
Vary: Authorization
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
X-Permitted-Cross-Domain-Policies: none
```

No `Access-Control-Allow-Origin` is ever sent: the endpoint is same-origin only,
and the body depends on the caller's bearer token.

Ordering is now explicit and asserted: method → configuration → token grammar →
content type → size → JSON → schema → **token verification** → **session budget**
→ RPC. A request that fails any cheap check spends no network call at all.

Verify with:

```bash
node scripts/verify-security-center-hardening.mjs   # 32 checks, offline
node scripts/verify-security-center-availability.mjs
node --test tests/securityCenter.test.mjs tests/database.test.mjs
npm run verify:security                             # master runner, includes the suite above
```

Report: `docs/audits/security-center-hardening-2026-12-02.md`.
