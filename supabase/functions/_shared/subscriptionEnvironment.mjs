const PRODUCTION_SUPABASE_ORIGIN = "https://zilwgiuiygqqardzutxi.supabase.co";

const SUBSCRIPTION_WEB_ORIGINS = new Set([
  "https://nexorasalon.online",
  "https://www.nexorasalon.online",
]);

// Allow only this project's Vercel team-scoped preview hostname. Do not use
// a blanket *.vercel.app rule: unrelated deployments must not call billing.
const STUDIOFLOW_PREVIEW_HOST =
  /^studioflow-[a-z0-9-]+-templateapp67-oss-projects\.vercel\.app$/i;

/** True only for the exact public production origins, never a preview hostname. */
export function isProductionSubscriptionOrigin(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      parsed.pathname === "/" &&
      !parsed.search &&
      !parsed.hash &&
      parsed.origin === value.toLowerCase() &&
      SUBSCRIPTION_WEB_ORIGINS.has(parsed.origin.toLowerCase());
  } catch {
    return false;
  }
}

/** True only for canonical HTTPS origins on this StudioFlow Vercel preview project. */
export function isScopedSubscriptionPreviewOrigin(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      parsed.pathname === "/" &&
      !parsed.search &&
      !parsed.hash &&
      parsed.origin === value.toLowerCase() &&
      STUDIOFLOW_PREVIEW_HOST.test(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Only owner checkout actions are origin-restricted here. Signed Razorpay
 * webhooks are handled earlier and may legitimately have no browser Origin.
 * Test orders and verification are allowed only from the exact public NEXORA
 * origins or this project's scoped Vercel Preview deployments; origin-less
 * and unrelated origins remain blocked for owner checkout actions.
 */
export function subscriptionModeRequestError({ action, gatewayMode, requestOrigin }) {
  const normalizedAction = typeof action === "string" ? action : "";
  if (![
    "create_order",
    "verify_payment",
    "create_recurring_subscription",
    "recurring_status",
    "recurring_cancel_at_period_end",
  ].includes(normalizedAction)) {
    return null;
  }
  const mode = typeof gatewayMode === "string" ? gatewayMode.trim().toLowerCase() : "";
  const productionOrigin = isProductionSubscriptionOrigin(requestOrigin);
  const scopedPreviewOrigin = isScopedSubscriptionPreviewOrigin(requestOrigin);
  if (productionOrigin && mode !== "live" && mode !== "test") {
    return "PRODUCTION_REQUIRES_LIVE_RAZORPAY";
  }
  if (mode === "test" && !productionOrigin && !scopedPreviewOrigin) {
    return "TEST_CHECKOUT_PREVIEW_ORIGIN_REQUIRED";
  }
  return null;
}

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
  requestOrigin,
}) {
  const origin = normalizeSupabaseOrigin(authProjectUrl);
  const key = typeof authServiceKey === "string" ? authServiceKey.trim() : "";
  const gatewayId = typeof gatewayKeyId === "string" ? gatewayKeyId.trim() : "";
  const normalizedGatewayMode = typeof gatewayMode === "string"
    ? gatewayMode.trim().toLowerCase()
    : "";
  const blocked = { allowed: false, mode: "blocked", databaseUrl: "", serviceRoleKey: "" };
  if (!origin || !key) return blocked;

  // Both gateway modes use this exact production project. The selected key
  // prefix below binds Live and Test to separate server-side ledger paths;
  // the request-origin guard above limits who can initiate owner Test actions.
  if (
    isProductionSubscriptionOrigin(requestOrigin) &&
    normalizedGatewayMode !== "live" &&
    normalizedGatewayMode !== "test"
  ) {
    return blocked;
  }

  if (origin === PRODUCTION_SUPABASE_ORIGIN && normalizedGatewayMode === "live" && gatewayId.startsWith("rzp_live_")) {
    return { allowed: true, mode: "production-live", databaseUrl: origin, serviceRoleKey: key };
  }
  if (origin === PRODUCTION_SUPABASE_ORIGIN && normalizedGatewayMode === "test" && gatewayId.startsWith("rzp_test_")) {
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
  // Test Mode is sandbox-only and uses a separate ledger; it does not depend
  // on live release approval, invoice configuration, or webhook setup.
  // Webhooks are accepted only when the matching Test webhook secret exists.
  const checkoutReady = test
    ? apiConfigured
    : live && apiConfigured && webhookConfigured && checkoutEnabled === true &&
      liveReleaseApproved === true && supplierTaxReady === true;
  return { configured, webhookConfigured, checkoutReady };
}
