# Render transfer audit — PR #274 / StudioFlow

Audit date: 2026-12-06
Repository: templateapp67-oss/studioflow
PR branch: feat/sarvam-voice-assistant
Boundary: read-only inspection only; no Render service, environment variable, secret, build/start setting, domain, deployment or Blueprint was changed.

## Existing Render service found

The connected Render workspace exposes an existing web service:

| Field | Read-only observed value |
|---|---|
| Service name | nexora-studioflow-preview |
| Service ID | srv-dc9rmj6k1f9s73ftqbqg |
| Repository | templateapp67-oss/studioflow |
| Branch | deploy/render-free-preview |
| Root directory | repository root |
| Runtime | Node |
| Region | Oregon |
| Plan | Free |
| Build command | npm ci --include=dev && npm run build |
| Start command | npm start |
| Health check path | /api/health |
| Auto-deploy | Enabled, commit-triggered |
| Pull request previews | Disabled |
| Preview generation | Off |
| Instances | 1 |
| Service status | Not suspended; latest inspected deploy is live |
| Service URL | https://nexora-studioflow-preview.onrender.com |

The service is not tracking this PR branch. It tracks the dedicated `deploy/render-free-preview` branch, so merging PR #274 would not by itself move this Render service to the voice feature branch. Do not change its branch as part of this PR; establish a separately approved isolated preview flow first.

## Environment-variable audit

Render's read-only environment endpoint returns variable names only, never values. The following keys were present:

- NODE_ENV
- NODE_VERSION
- STUDIOFLOW_RENDER_PREVIEW
- SUPABASE_ANON_KEY
- SUPABASE_URL
- VITE_SUPABASE_PUBLISHABLE_KEY
- VITE_SUPABASE_URL

Important gaps/limits:

- `NODE_VERSION` exists, but its value is not exposed by this read-only API. It may override the repository `.node-version` pin (22.23.5); inspect the actual value in the Render Dashboard before making any decision.
- `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_SECRET_KEY` were not listed. Render logs confirm the general distributed rate limiter currently falls back to a per-process budget because its shared service-role store is unconfigured.
- The latest deploy commit message says “Connect Render customer preview to approved production Supabase”. The exact SUPABASE_URL/project values were not exposed, so the actual target could not be confirmed. Treat the service as potentially connected to production data until the owner verifies the target in Render Dashboard. Do not run live booking, payment, migration or phone tests against this service.
- No Sarvam/OpenAI voice secrets or phone fixture token were added or copied.

## Latest deploy and logs

Latest inspected deploy:
- Deploy ID: dep-dca2enek1f9s738hqfig
- Commit: 610959809f3d3fa73a48a7dd65dc689e43ead294
- Commit message: Connect Render customer preview to approved production Supabase
- Trigger: blueprint_sync
- Status: live

Logs from that build/deploy show:
- `npm ci --include=dev && npm run build` completed successfully.
- Vite emitted a chunk-size warning: SalonWebsitePreview bundle was approximately 1.10 MB after minification (over the default 500 kB warning threshold).
- Server bundle was created and `npm start` launched `node dist/server.cjs`.
- Server reported listening on `0.0.0.0:10000`; Render marked the service live.
- Runtime emitted a shared rate-limit fallback warning because the service-role key was not configured.

The service's configured health-check path is `/api/health`; an independent HTTP health response was not verified by this connector audit.

## Repository compatibility

| Item | Repository evidence | Render readiness |
|---|---|---|
| Runtime | Node.js + Express | Suitable for Render Node Web Service |
| Build command | `npm ci && npm run build` | Existing Render command adds `--include=dev`, also compatible |
| Start command | `npm start` starts `node dist/server.cjs` | Matches service |
| Port binding | Server binds `0.0.0.0` and uses Render `PORT` | Matches service logs |
| Health path | `GET /api/health` | Configured; external response not independently verified |
| Node version | `.node-version = 22.23.5` | Dashboard `NODE_VERSION` value still needs owner-side check |
| Blueprint | No `render.yaml` or `render.yml` found | No repository-managed Blueprint |
| Docker / Procfile | None found | Existing service uses native Node runtime |
| Render CI workflow | None found in repository | Service auto-deploy is dashboard-side |

## Phone TEST idempotency requirement

This PR now adds a Postgres-backed shared fixture claim RPC and migration:
- `supabase/migrations/20261206002000_voice_phone_fixture_idempotency.sql`
- `public.studioflow_voice_phone_fixture_claim(...)`
- Event key and fingerprint are SHA-256 hashes only; no raw synthetic call or event IDs are stored.
- The phone fixture handler fails closed with HTTP 503 when the service-role shared store is absent or unavailable. It no longer accepts an event based on process-local Map state.
- The migration is committed to the PR only; it has not been applied to any Supabase project.
- Existing Render service lacks both service-role key names, so this endpoint will remain unavailable there until a separately approved isolated TEST service is configured with the correct TEST project credential. Do not add the key to this existing service as part of the audit.

## Remaining transfer gaps / owner-side checks

1. In Render Dashboard, inspect the actual `NODE_VERSION` value; it is hidden by the API.
2. Verify which Supabase project the existing preview service points to. Its latest deploy message indicates production Supabase connectivity; treat it as non-isolated until proved otherwise.
3. Decide whether to keep this dedicated Render branch or create a separate, explicitly approved TEST preview flow. PR previews are currently off and the service tracks `deploy/render-free-preview`.
4. For the new phone fixture migration, use an isolated TEST Supabase project and configure the service-role credential only there; never copy production service-role credentials into this feature.
5. Optionally reduce the large `SalonWebsitePreview` bundle if its performance impact is unacceptable; the build itself succeeded.

## Conclusion

A live, existing Render preview service is present and its current configuration/deploy was inspected read-only. It is not deployed from PR #274's branch; PR previews are disabled. Its current Supabase target and effective Node version remain hidden and require owner-side verification. The shared phone fixture storage code is now in the PR, but its migration remains unapplied and the existing service lacks the shared-store credential, so phone fixtures fail closed there. No Render settings, secrets, deployment, domain or Blueprint were changed.
