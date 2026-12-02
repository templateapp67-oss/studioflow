# Subscription Phase 02 — Auth and staging safety

## Current implementation synced from Supabase

The manually deployed `studioflow-subscriptions` Edge Function was version 9 and was not present in GitHub `main`. This change adds its source to `supabase/functions/studioflow-subscriptions/index.ts` and records its non-default gateway configuration in `supabase/config.toml`.

The function keeps `verify_jwt = false` because the same endpoint receives Razorpay webhooks, which do not contain a Supabase user JWT. Owner requests are authenticated in-handler using Supabase Auth `getUser(access_token)`; webhook requests are authenticated using the raw-body Razorpay signature.

## INVALID_SESSION finding

The Supabase Dashboard Test panel currently has a literal placeholder in its Authorization field rather than a signed-in user's JWT. That is not a valid bearer token, so `401 INVALID_SESSION` is expected from that test. It does not establish that the production user's session is invalid.

The Edge Function now checks the existing `studioflow_is_salon_owner` RPC with a user-scoped client carrying the same verified bearer token. This matters because that RPC deliberately requires `auth.uid() = p_owner`; a service-role client cannot satisfy that invariant. The Owner Plan & Billing page reads the active session from the existing Supabase client and invokes the status action. It does not ask the owner to copy or expose a token and never logs the token.

## Critical Auth/database separation fix

The deployed version 9 code used one `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` client for both Auth verification and all commercial writes, while requiring that same project URL to match the staging URL. With the production function's normal Supabase environment, changing the same client to staging would make valid production user tokens fail Auth verification.

The updated source uses:
- `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` only to verify the production user token and apply the existing server-side rate limit.
- `SUBSCRIPTION_STAGING_PROJECT_URL` + `SUBSCRIPTION_STAGING_SERVICE_ROLE_KEY` for all subscription order and activation database operations.

The staging database must be a different project from the Auth project and production project `zilwgiuiygqqardzutxi`. Missing staging URL/key fails closed, so order creation, webhook activation and payment verification remain disabled. The staging service-role key is server-only and must never be placed in Vite/browser variables.

## Remaining staging setup blocker

The connected Supabase organization currently exposes only the production project `zilwgiuiygqqardzutxi` and has no separate staging project. A default/main branch is not an isolated Supabase project. The staging project and `SUBSCRIPTION_STAGING_SERVICE_ROLE_KEY` therefore cannot be provisioned or verified from the currently connected environment. Do not point the staging URL at production and do not test Razorpay payments against production tables.

## Explicitly not certified by this change

This PR does not claim completion of subscriptions, trials, invoices, refunds, renewals, or production rollout. The live commercial foundation, 8 paid plan versions and 2 trial versions exist, but live `workspace_terms`, `subscription_orders` and `subscription_payment_events` are currently empty. GST supplier identity/legal details were not supplied or verified, and invoice/credit-note storage is not present in the live commercial schema. Do not issue production tax invoices until supplier GSTIN/address and statutory requirements are verified.

Production checkout remains disabled. No production database migration, secret mutation, Razorpay payment, Edge Function deployment, or Vercel production deployment was performed.
