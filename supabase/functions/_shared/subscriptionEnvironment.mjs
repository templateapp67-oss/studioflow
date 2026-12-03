const PRODUCTION_SUPABASE_ORIGIN = "https://zilwgiuiygqqardzutxi.supabase.co";
const STAGING_SUPABASE_ORIGIN = "https://nuwhwhlbhirzcrwzquzg.supabase.co";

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
 * session or payment to another database. Production accepts only explicit
 * Live Mode with a live key identifier; isolated historical QA accepts only test.
 * No credentials are fetched from another project.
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
  if (origin === STAGING_SUPABASE_ORIGIN && gatewayMode === "test" && gatewayId.startsWith("rzp_test_")) {
    return { allowed: true, mode: "isolated-staging", databaseUrl: origin, serviceRoleKey: key };
  }
  return blocked;
}

/** Pure fail-closed decision; never use browser-supplied mode or price. */
export function resolveSubscriptionGatewayState({
  databaseTarget, keySecret, webhookSecret, checkoutEnabled,
  liveReleaseApproved, supplierTaxReady,
}) {
  const configured = databaseTarget.allowed === true &&
    Boolean(typeof keySecret === "string" && keySecret.trim()) &&
    Boolean(typeof webhookSecret === "string" && webhookSecret.trim());
  const live = databaseTarget.mode === "production-live";
  const checkoutReady = configured && checkoutEnabled === true &&
    (!live || (liveReleaseApproved === true && supplierTaxReady === true));
  return { configured, checkoutReady };
}
