const PRODUCTION_SUPABASE_ORIGIN = "https://zilwgiuiygqqardzutxi.supabase.co";
const STAGING_SUPABASE_ORIGIN = "https://nuwhwhlbhirzcrwzquzg.supabase.co";

function normalizeSupabaseOrigin(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return "";
    return parsed.origin.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Resolves the only permitted database targets for subscription operations.
 *
 * - An Edge Function deployed inside the isolated staging project may use its
 *   injected SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY for staging writes.
 * - A production-authenticated function may target only the separately
 *   provisioned staging project, using explicit staging-only credentials.
 * - No other target, especially production, is ever accepted.
 */
export function resolveSubscriptionDatabaseTarget({
  authProjectUrl,
  authServiceKey,
  stagingProjectUrl,
  stagingServiceKey,
}) {
  const authOrigin = normalizeSupabaseOrigin(authProjectUrl);
  const authKey = typeof authServiceKey === "string" ? authServiceKey.trim() : "";
  const stageOrigin = normalizeSupabaseOrigin(stagingProjectUrl);
  const stageKey = typeof stagingServiceKey === "string" ? stagingServiceKey.trim() : "";

  const blocked = {
    allowed: false,
    mode: "blocked",
    databaseUrl: "",
    serviceRoleKey: "",
  };

  if (!authOrigin || !authKey) return blocked;

  // The function is physically deployed in staging. Its built-in Supabase
  // environment belongs to that same isolated project, so it is safe to use
  // directly. External target variables are deliberately ignored in this mode.
  if (authOrigin === STAGING_SUPABASE_ORIGIN) {
    return {
      allowed: true,
      mode: "isolated-staging",
      databaseUrl: STAGING_SUPABASE_ORIGIN,
      serviceRoleKey: authKey,
    };
  }

  // This mode supports a production-issued owner session while keeping every
  // subscription/payment write in the separately provisioned staging project.
  if (
    authOrigin === PRODUCTION_SUPABASE_ORIGIN &&
    stageOrigin === STAGING_SUPABASE_ORIGIN &&
    stageKey
  ) {
    return {
      allowed: true,
      mode: "production-auth-isolated-staging-db",
      databaseUrl: STAGING_SUPABASE_ORIGIN,
      serviceRoleKey: stageKey,
    };
  }

  return blocked;
}
