// Official Supabase Root 2021 CA for direct and shared session-pooler TLS.
// Source: https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt
// Supabase documents this trust anchor for verify-full connections:
// https://supabase.com/docs/guides/platform/ssl-enforcement
// Review certificate rotations explicitly; never trust a certificate learned
// from an unverified database connection or disable hostname checking.
import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';

const CA_FINGERPRINT = '80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA';

export function supabaseDatabaseTlsOptions() {
  const ca = readFileSync(new URL('./supabase-root-2021-ca.crt', import.meta.url), 'utf8');
  const certificate = new X509Certificate(ca);
  if (!certificate.ca || certificate.fingerprint256 !== CA_FINGERPRINT ||
      !certificate.checkIssued(certificate) || !certificate.verify(certificate.publicKey)) {
    throw new Error('Bundled Supabase database CA failed integrity validation; review the official CA before retrying.');
  }
  // Scope trust to this provider, and keep Node's default hostname verification.
  return { ca, rejectUnauthorized: true };
}
