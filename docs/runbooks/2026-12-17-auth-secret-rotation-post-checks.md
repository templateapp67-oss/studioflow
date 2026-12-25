# Auth secret rotation and post-rotation checks — 2026-12-17

## Scope

This is a **staging-first operator runbook**, not authorization to change production. The 2026-12-17 read-only Auth inspection showed email and Google providers enabled and phone sign-in disabled. Secret-bearing provider and send-email-hook fields were returned by that inspection; values were not copied into this repository or this document. Treat the values as potentially exposed and rotate them through the owners' protected provider/Supabase consoles.

**Do not change Auth/OAuth/email-hook secrets through CLI, repository files, a SQL migration, or chat.** Do not paste old or replacement values into logs, issues, screenshots, terminal output, or this conversation. Do not enable phone sign-in as part of rotation.

## Before rotation

1. Confirm an isolated staging Supabase project/branch and staging Google OAuth client are available. The inspected project currently exposes only its default branch; do not substitute production if isolated staging is unavailable.
2. Record the change owner, maintenance window, provider/client identifiers, and a rollback contact. Store all secret values only in the approved secret manager/provider UI.
3. In a **read-only** Auth configuration check, record only boolean status: email enabled, Google enabled, and phone disabled. Do not retrieve or export secret values.
4. Confirm the exact staging redirect/callback URLs in the Supabase Auth and Google OAuth consoles. Keep production callbacks and credentials separate from staging.
5. Confirm the current send-email hook handler, its expected authentication mechanism, and whether it supports an overlap period. Do not assume dual-key support.

## Rotate in staging

### Google OAuth client secret

1. Use the provider's documented secret-rotation procedure. If it supports overlapping credentials, keep the old credential active only for the documented overlap window.
2. Update the **staging** Supabase Auth Google provider through the protected dashboard UI; do not put the value in source or a CLI command.
3. Test Google sign-in with a controlled existing staging account and a controlled new staging account. Confirm the expected staging callback, successful session, stable Auth user ID for the existing account, intended role/profile continuation, and no redirect loop or duplicate account creation.
4. Check sanitized Auth/provider logs for success and absence of secret/token values. Revoke the old provider secret only after the new credential has passed the full staging flow and the owner approves the cutover.

### Supabase Auth send-email hook secret

1. Coordinate the **staging** hook receiver and Supabase Auth hook configuration using the handler's documented rotation mechanism. If dual-key overlap is explicitly supported, use it only for its documented interval. Otherwise perform a coordinated cutover with an owner-approved rollback plan.
2. Exercise controlled staging flows for confirmation email, resend, password reset, and any configured Auth notification path. Confirm Auth accepts the request, the hook authenticates, the provider accepts the message, and a controlled inbox receives it. Distinguish “accepted” from “delivered”; do not claim delivery based only on an HTTP 2xx.
3. In staging only, verify a wrong/retired hook credential is rejected fail-closed and does not result in an unauthenticated send. Do not run this negative test against production.
4. Review sanitized logs for status, timestamp, request/correlation ID, and delivery outcome only. Ensure no hook secret, OAuth secret, bearer token, OTP, or full sensitive payload is logged.

## Required post-rotation checks

- Read back configuration metadata without retrieving secret values: email remains enabled, Google remains enabled, and `external_phone_enabled` remains **false**.
- Repeat Google sign-in in a fresh browser session and a controlled existing-account session; verify callback, Auth ID continuity, session establishment, and return to the intended app route.
- Repeat the controlled email confirmation/resend/password-reset flows; verify hook authentication, provider acceptance, inbox receipt, and sanitized error handling.
- Verify that an invalid hook credential fails closed in staging; verify the old credential is revoked after the authorized overlap window, if any.
- Confirm the app continues to present only supported sign-in paths. Do not issue a phone OTP, configure an SMS provider, turn on phone sign-in, or imply phone sign-in is available.
- Save only sanitized evidence (environment label, booleans, timestamps, status codes, correlation IDs, and pass/fail results). Never attach secret-bearing configuration exports.

## Production change control / rollback

No production rotation was performed for this audit. If an authorized owner later approves a production change, use the protected consoles and the provider's supported rotation procedure in a scheduled window; this agent must not perform it via CLI or alter Auth settings from this branch. Keep a secure, access-controlled rollback record outside Git. Do not revert to a credential known or suspected to be exposed; if the new credential fails, stop, repair the protected configuration, and rerun the same checks. Keep phone sign-in disabled throughout.
