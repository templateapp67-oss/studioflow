// Read-only check of hosted Auth settings. Needs SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF.
const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref } = process.env;
if (!token || !ref) throw new Error('Set SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF.');
const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
  headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000),
});
if (!response.ok) throw new Error(`Management API returned HTTP ${response.status}`);
const c = await response.json();
const checks = {
  'Leaked password protection': c.password_hibp_enabled === true,
  'CAPTCHA enabled': c.security_captcha_enabled === true,
  'Refresh token rotation': c.refresh_token_rotation_enabled === true,
  'Access token lifetime <= 3600s': c.jwt_exp <= 3600,
  'Minimum password length >= 8': c.password_min_length >= 8,
  'Token verification rate limit <= 30': c.rate_limit_verify <= 30,
};
for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
process.exitCode = Object.values(checks).every(Boolean) ? 0 : 1;
