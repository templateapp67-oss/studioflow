# Cloudflare + Supabase service-key cutover checklist

**Status:** prepared; not a deployment record. Both `SUPABASE_SECRET_KEY` and the legacy `SUPABASE_SERVICE_ROLE_KEY` must remain configured until the owner authorizes a later revocation. Do not put either value in chat, logs, screenshots, command output, or this document.

## 1. Cloudflare deployment checks

1. In the production Cloudflare Workers/Pages project that serves the app, open **Settings → Variables and Secrets**. Confirm `SUPABASE_SECRET_KEY` is configured as a **secret** for the production environment. Keep the existing `SUPABASE_SERVICE_ROLE_KEY` secret unchanged as the compatibility fallback. Do not add either name to a `VITE_*` variable.
2. Deploy the reviewed application revision using the project's established Cloudflare release path. Confirm the active deployment is the expected revision before testing. Do not use the retired hosting workflow as a deployment check.
3. Request `GET /api/health` on the production origin. Require HTTP 200, JSON `status: "ok"`, and the expected deployed commit/revision where the platform supplies it. This is a process/revision check, not a Supabase-key check by itself.
4. With an authorized test owner session, submit one minimal, non-personal AI bio-generation request. Confirm it does not return HTTP 503 or `rate_limit_unavailable`; confirm the application handles the provider result normally. This consumes one AI request. In Cloudflare Worker/Pages logs, check for Supabase authentication failures and distributed-rate-limit fallback/error messages. Never copy environment values into logs or support notes.

## 2. Supabase Edge Function checks

1. In the Supabase project's Edge Function secrets, confirm `SUPABASE_SECRET_KEY` is present for the production function environment. Leave `SUPABASE_SERVICE_ROLE_KEY` present during this entire verification window.
2. Deploy the reviewed Edge Function sources. Confirm the deployed source includes the shared resolver and the replacement-first call sites for all 19 consumers:
   - `nexora-mobile-qr`
   - `nexora-whatsapp-connect`
   - `nexora-whatsapp-webhook`
   - `resend-webhook`
   - `snapshot-accounts`
   - `staff-attendance`
   - `studioflow-booking-emails`
   - `studioflow-booking-invoices`
   - `studioflow-campaign-whatsapp`
   - `studioflow-customer-retention`
   - `studioflow-email-retry`
   - `studioflow-map-locations`
   - `studioflow-payments`
   - `studioflow-service-ai-images`
   - `studioflow-subscriptions`
   - `studioflow-tawk-connect`
   - `studioflow-welcome-whatsapp`
   - `studioflow-whatsapp-booking`
   - `submit-landing-lead`
3. Using a signed-in owner account, run only these read-only UI checks:
   - Open **My Plan & Billing**; confirm the plan/status data loads. Do not start checkout, verify a payment, or cancel a recurring plan.
   - Open the booking-invoice settings view; confirm `studioflow-booking-invoices` / `get_settings` returns the existing settings. Do not save changes or issue/download an invoice.
   - Open the owner WhatsApp panel; confirm `config` and `status` load and the current connection remains unchanged. Do not connect, disconnect, send, or reply.
4. Review Supabase Edge Function logs for the 19 consumers above. Require no replacement-key authentication failures, PostgREST 401/403 due to the key, startup configuration failures, or new unexplained 5xx responses. Signature/auth failures from deliberately invalid requests are not a key smoke test. Do not manually trigger email, webhook, snapshot, retention, or messaging workers.

## 3. Go / No-Go gate

**GO to request a separate revocation review only if all are true:**

- Cloudflare reports the expected production deployment and `/api/health` is healthy.
- The single AI bio smoke request completes without a rate-limit-store 503/fallback.
- The three authenticated, read-only Supabase UI checks above succeed.
- All 19 affected Edge Functions are deployed and their logs show no replacement-key/configuration failures.
- Both variables remained configured throughout the checks; no secret was logged or disclosed.

**NO-GO** if any check fails, a function is not deployed, Cloudflare/Supabase secret presence cannot be confirmed, or error logs are ambiguous. Leave both keys in place, fix the issue, and rerun the checks. Passing this checklist does not revoke a key or authorize revocation; that requires a separate explicit approval.
