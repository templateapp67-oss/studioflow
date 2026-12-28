/** Fail fast at startup instead of silently borrowing another environment's project. */
export function assertRequiredEnvironment(source: NodeJS.ProcessEnv = process.env): void {
  const has = (...names: string[]) => names.some((name) => (source[name] || '').trim());
  const missing: string[] = [];
  if (!has('SUPABASE_URL', 'VITE_SUPABASE_URL')) missing.push('SUPABASE_URL');
  if (!has('SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_ANON_KEY')) {
    missing.push('SUPABASE_PUBLISHABLE_KEY');
  }
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
}
