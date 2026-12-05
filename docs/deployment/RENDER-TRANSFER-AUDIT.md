# Render transfer audit — PR #274 / StudioFlow

Audit date: 2026-12-05
Repository: templateapp67-oss/studioflow
Branch: feat/sarvam-voice-assistant
Boundary: inspect-only; no Render service, domain, environment variable, secret, build/start setting, or deployment was changed.

## What is verified in the repository

| Item | Repository evidence | Render readiness |
|---|---|---|
| Runtime | Node.js + Express server | Suitable for a Render Web Service |
| Build command | npm run build | Use after locked dependency install |
| Suggested Render build command | npm ci && npm run build | Compatible with package scripts; not applied to the dashboard |
| Start command | npm start | Starts node dist/server.cjs |
| Port binding | server.ts listens on process.env.PORT or 3000 and 0.0.0.0 | Compatible with Render-provided PORT |
| Health endpoint | GET /api/health returns JSON status=ok | Candidate health check path |
| Node version pin | Added .node-version = 22.23.5, matching the CI runner's Node 22 line | Repository build runtime is now reproducible; an existing Render Dashboard NODE_VERSION setting takes precedence and must be inspected before changing anything |
| Render Blueprint | No render.yaml or render.yml found | No repository-managed Render Blueprint |
| Docker / Procfile | No Dockerfile or Procfile found | Render should use its native Node runtime unless the existing service is configured differently |
| Render workflow/scripts | No Render deploy workflow or Render deployment script found; this inspect-only audit record is now in docs/deployment/RENDER-TRANSFER-AUDIT.md | No repository-managed Render deploy automation or Blueprint |
| Vercel config | vercel.json exists and contains Vercel rewrites/headers | This is not Render configuration |

## What is not verified

No Render account/dashboard connector or selected Render service context was available during this audit. The existing service name/ID, region, plan, linked Git repository and branch, root directory, auto-deploy, preview environment, custom domains, TLS, environment variables/secrets, health-check setting, instance count, scaling, build logs and latest successful deploy could not be verified.

Do not conclude that a Render service does not exist. Do not create a second Render service or replace an existing Blueprint based only on this repository audit.

## Safe comparison baseline (do not apply without matching the existing service)

For an existing Render Node Web Service, compare its current settings against these repository-compatible values:

- Runtime: Node
- Repository: templateapp67-oss/studioflow
- Branch: feat/sarvam-voice-assistant only for an isolated preview/transfer environment; do not change the production service's branch as part of this PR
- Root directory: repository root
- Build command: npm ci && npm run build
- Start command: npm start
- Health check path: /api/health
- Port: Render-provided PORT; server binds 0.0.0.0
- Node runtime pin: .node-version specifies 22.23.5 (the CI runner version). Render Dashboard NODE_VERSION has higher precedence; verify the existing value before changing it.
- No pre-deploy migration command is needed for this PR; no database migration was added.

Compare and preserve any current region, plan, domains, environment variables, secrets, auto-deploy or scaling settings. Only report them once verified from the Render service itself.

## Voice feature environment boundary

All new voice feature flags in .env.example default false. The Sarvam browser SDK readiness gate also defaults false. This PR has not copied provider keys, HMAC secrets, test booking keys or phone fixture tokens into Render. Do not enable these on the existing production Render service.

For an isolated test service, a later, separately approved configuration would require:
- NEXORA_VOICE_TEST_MODE=true
- Explicit website and provider flags
- NEXORA_VOICE_TEST_SALON_SLUGS containing only a dedicated test salon
- NEXORA_VOICE_SESSION_SIGNING_SECRET
- Test-only booking Edge credentials
- OpenAI or Sarvam test credentials, separately scoped
- Phone fixture token only if exercising synthetic phone webhook tests

Do not set NEXORA_VOICE_SARVAM_BROWSER_SDK_READY=true until the official SDK dependency is installed, lockfile is updated, and the SDK/browser contract tests pass.

## Conclusion

Repository compatibility for a Render Node Web Service is present. The external Render transfer/preview state remains unverified and unchanged. The next safe step is read-only inspection of the existing Render service settings and latest deploy logs, then a comparison against this document. No service creation, Blueprint replacement, secret edit, domain change, deployment or production action is authorized by this audit.
