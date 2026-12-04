const PRODUCTION_SUPABASE_ORIGIN = "https://zilwgiuiygqqardzutxi.supabase.co";

const SUBSCRIPTION_WEB_ORIGINS = new Set([
  "https://nexorasalon.online",
  "https://www.nexorasalon.online",
]);

// Allow only this project's Vercel team-scoped preview hostname. Do not use
// a blanket *.vercel.app rule: unrelated deployments must not call billing.
const STUDIOFLOW_PREVIEW_HOST =
  /^studioflow-[a-z0-9-]+-templateapp67-oss-projects\.vercel\.app$/i;

/** CORS allowlist for the production site and this app's scoped Vercel previews. */
export function isAllowedSubscriptionOrigin(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash ||
      parsed.origin !== value.toLowerCase()
    ) {
      return false;
    }
    return SUBSCRIPTION_WEB_ORIGINS.has(parsed.origin.toLowerCase()) ||
      STUDIOFLOW_PREVIEW_HOST.test(parsed.hostname);
  } catch {
    return false;
  }
}

function normalizeSupabaseOrigin(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
        parsed.pathname !== "/" || parsed.search || parsed.hash) return "";
    return parsed.origin.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Same-project Auth and commercial database only. Never route a production
 * session or payment to another database. Both Razorpay modes use the same
 * production project: Live Mode writes to the live commercial ledger; Test Mode
 * writes only to the separate subscription_test_* ledger and never activates access.
 */
export function resolveSubscriptionDatabaseTarget({
  authProjectUrl,
  authServiceKey,
  gatewayMode,
  gatewayKeyId,
}) {
  const origin = normalizeSupabaseOrigin(authProjectUrl);
  const key = typeof authServiceKey === "string" ? authServiceKey.trim() : "";
  const gatewayId = typeof gatewayKeyId === "string" ? gatewayKeyId.trim() : "";
  const blocked = { allowed: false, mode: "blocked", databaseUrl: "", serviceRoleKey: "" };
  if (!origin || !key) return blocked;
  if (origin === PRODUCTION_SUPABASE_ORIGIN && gatewayMode === "live" && gatewayId.startsWith("rzp_live_")) {
    return { allowed: true, mode: "production-live", databaseUrl: origin, serviceRoleKey: key };
  }
  if (origin === PRODUCTION_SUPABASE_ORIGIN && gatewayMode === "test" && gatewayId.startsWith("rzp_test_")) {
    return { allowed: true, mode: "production-test", databaseUrl: origin, serviceRoleKey: key };
  }
  return blocked;
}

/** Pure fail-closed decision; never use browser-supplied mode or price. */
export function resolveSubscriptionGatewayState({
  databaseTarget, keySecret, webhookSecret, checkoutEnabled,
  liveReleaseApproved, supplierTaxReady,
}) {
  const apiConfigured = databaseTarget.allowed === true &&
    Boolean(typeof keySecret === "string" && keySecret.trim());
  const webhookConfigured = Boolean(typeof webhookSecret === "string" && webhookSecret.trim());
  const live = databaseTarget.mode === "production-live";
  const test = databaseTarget.mode === "production-test";
  const configured = apiConfigured;
  // Test Mode is sandbox-only and uses a separate database ledger. It may be
  // used to validate Checkout without live release, GST supplier, or webhook
  // approvals. Signed test webhooks remain disabled until their secret exists.
  const checkoutReady = test
    ? apiConfigured
    : live && apiConfigured && webhookConfigured && checkoutEnabled === true &&
      liveReleaseApproved === true && supplierTaxReady === true;
  return { configured, webhookConfigured, checkoutReady };
}) {
  const configured = databaseTarget.allowed === true &&
    Boolean(typeof keySecret === "string" && keySecret.trim()) &&
    Boolean(typeof webhookSecret === "string" && webhookSecret.trim());
  const live = databaseTarget.mode === "production-live";
  const checkoutReady = configured && checkoutEnabled === true &&
    (!live || (liveReleaseApproved === true && supplierTaxReady === true));
  return { configured, checkoutReady };
}
