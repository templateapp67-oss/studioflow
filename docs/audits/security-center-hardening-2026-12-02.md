# Security Center — hardening audit (2026-12-02)

**Scope:** the Security Center shipped in #225 — `server/securityCenter.mjs`,
`server/securityReportPdf.mjs`, `server/dnsWatch.mjs`, the React console
(`src/components/security/`), both mount points (`server.ts`,
`api/account/recovery-codes/[action].ts`) and the five
`studioflow_security*` migrations.
**Base:** `main@a0662a9` · **Method:** line-level review of the handler, the
client API layer, the PDF builder and every security migration, plus the existing
suites (`tests/securityCenter.test.mjs`, `tests/database.test.mjs`,
`verify-security-center-availability.mjs`, `verify-route-parity.mjs`). No live
Supabase call, no production change, no deployment.

## 1. What the audit re-confirmed (no change needed)

| Area | Evidence |
|---|---|
| Authentication | `POST /api/security-center` requires a `Bearer` token matching `[A-Za-z0-9_.-]{20,8192}`, verified against `/auth/v1/user` with a 3.5 s timeout and `redirect: 'error'`; a non-UUID `id` is rejected. The deployment's publishable key is used for verification and a privileged key is rejected at configuration time. |
| Authorization | AAL2 is required inside the database for every path (`owner_ok`, `admin_ok`, and the opening guard in `nexora_sec_request`); admin permissions come from `studioflow_security.admin_grants` with an expiry; closure of a platform case requires an approver different from the submitter (`submitted_by is null or submitted_by = auth.uid()` is rejected). |
| RLS / grants | Every `studioflow_security` table has RLS enabled and all grants are revoked from `public`, `anon`, `authenticated` and `service_role`; the schema is revoked too, so adding it to PostgREST exposes nothing. Direct client access is denied (`tests/database.test.mjs`). |
| Definer hygiene | Every `security definer` function pins `set search_path = ''` and fully qualifies names. Execution is granted only to `authenticated` (`nexora_sec_request`, `nexora_sec_platform`, `nexora_sec_dns_inbox`), `nexora_security_writer` (`nexora_sec_result`) or `nexora_security_maintenance` (`nexora_sec_maintenance`, `nexora_sec_deactivate_tenant`). |
| Input validation | The handler whitelists the action, the exact field set for that action, UUID/ticket grammar, enum values, control characters, hostname canonicalisation (IDNA, no IPs/URLs/local suffixes) and a 4 KB body. Unknown actions, extra fields and `format` on non-report actions are rejected. |
| SSRF | DNS checks resolve only `_nexora-security.<hostname>` through up to three operator-configured resolvers, with a 1.8 s resolver timeout and a 4 s hard cancel; no HTTP request is made to the target. |
| Report attachments | `Content-Disposition` filenames are built from a whitelist; the PDF builder reduces text to printable ASCII and escapes `\`, `(` and `)` so a hostname cannot inject PDF operators; `nosniff` prevents MIME confusion. |
| Multi-tenant isolation | The tenant comes from the JWT, never from the request; `p_tenant` never appears in the client contract; a cross-tenant id answers `not_found`, and the audit log records denials. |
| UI | The console holds the access token in memory through the existing session hook, never in storage or a URL; downloads are object URLs; no `dangerouslySetInnerHTML`. |

## 2. Findings

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | **Medium** | `/api/security-center` had **no rate limiting**. Each POST costs an outbound token verification and at least one PostgREST RPC, so an attacker could drive that traffic at the process's full rate using arbitrary bearer strings — amplifying against the project's Auth/PostgREST quotas — and a valid session could do the same from many addresses. | The address goes behind the shared `rateLimit()` store on **both** mounts (60/min, `429` + `Retry-After` + `RateLimit-*`, fail-closed `503 rate_limit_unavailable` when the store is configured but unreachable). |
| 2 | **Medium** | No per-session ceiling: the address budget cannot key on the account until the handler has verified the token, so one verified session (or a leaked token rotating addresses) was unbounded. | New `server/securityCenterBudget.ts` + `userBudget` hook: after verification the handler claims one attempt from a hashed session bucket (60/min) before any RPC; denial is `429`, store failure is fail-closed `503`. |
| 3 | **Low** | The response envelope carried only `Cache-Control` and `X-Content-Type-Options`, so nothing stopped a shared cache from mixing callers, a browser from framing the JSON/PDF, or a referrer leaking the endpoint. | Every answer class now pins CSP `default-src 'none'` + `frame-ancestors 'none'`, CORP `same-origin`, `Referrer-Policy: no-referrer`, `Vary: Authorization`, `X-Frame-Options: DENY`, `X-Permitted-Cross-Domain-Policies: none`; no ACAO is ever sent. |
| 4 | Info | Ordering was implicit: the schema and the token check both preceded the budget, but nothing pinned it, so a future edit could spend network calls on cheap rejections. | `scripts/verify-security-center-hardening.mjs` asserts the order (method → config → token grammar → content type → size → JSON → schema → verification → budget → RPC) and that `415`/`413`/`404`/`401` requests make **zero** outbound calls. |

Deliberately unchanged: response bodies, status codes, the database contract, the
UI, and every other route. Local development and CI keep working with no shared
store (the claim reports `null`, the per-process address budget still applies).

## 3. Verification

| Gate | Result |
|---|---|
| `node scripts/verify-security-center-hardening.mjs` | **32/32** |
| Negative control — envelope removed | 18/32 (fails as intended) |
| Negative control — budget disabled | 28/32 (fails as intended) |
| `node scripts/verify-security-center-availability.mjs` | PASS |
| `node scripts/verify-route-parity.mjs` | PASS (both mounts assert the limiter and the budget claim) |
| `node scripts/verify-security-policy.mjs` / `verify-webhook-security.mjs` | PASS |
| `node --test tests/securityCenter.test.mjs` | 13/13 |
| `node --test tests/database.test.mjs` | PASS (RBAC, RLS, tenant isolation, capability probe) |
| `npx tsc --noEmit`, `npm run lint`, `npm run lint:edge`, `npm run build` | 0 |
| `node scripts/master-security-check.mjs` | PASS — 15 suites + 3 static checks |
| `node scripts/run-all-verifications.mjs` | PASS (see PR) |

## 4. Remaining items (not code)

These stay with the operator and are unchanged by this audit; they are the
staging approvals already listed in `docs/security-center/sign-off.md`:
canonical tenancy and ownership-transfer evidence, named admin identities with
MFA and expiry, pilot hosts and zone baselines, retention/legal hold, private
infrastructure and budget, and the PentAGI commercial decision (recommended
**HOLD**). `SECURITY_CENTER_DNS_WATCH_ENABLED` stays off until those are signed,
and `SECURITY_CENTER_PENTAGI_ENABLED` stays `false` — no code path starts an
autonomous assessment.
