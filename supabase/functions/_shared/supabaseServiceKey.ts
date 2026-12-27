/**
 * Resolve the privileged Supabase API key for server-only Edge Function work.
 * Prefer the replacement secret API key during rotation; retain the legacy
 * service-role value as a compatibility fallback until all runtimes are cut over.
 */
export function resolveSupabaseServiceKey(
  readEnv: (name: string) => string | undefined,
): string {
  const replacement = readEnv("SUPABASE_SECRET_KEY")?.trim();
  if (replacement) return replacement;

  const legacy = readEnv("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  if (legacy) return legacy;

  // Older Supabase worker deployments expose a JSON key map. Keep this last
  // fallback for compatibility; explicit replacement/legacy variables win.
  try {
    const parsed = JSON.parse(readEnv("SUPABASE_SECRET_KEYS") || "{}");
    return typeof parsed?.default === "string" ? parsed.default.trim() : "";
  } catch {
    return "";
  }
}
