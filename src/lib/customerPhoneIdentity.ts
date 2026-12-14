/**
 * Canonical customer phone identity normalization.
 *
 * Bare Indian mobile numbers are interpreted as +91. Explicit international
 * numbers must already be in E.164 form; ambiguous local numbers are rejected.
 */
export function normalizeCustomerPhone(value: string): string | null {
  const input = value.trim();
  if (!input) return null;

  const digits = input.replace(/\D/g, '');
  if (input.startsWith('+')) {
    if (/^[1-9]\d{7,14}$/.test(digits)) return `+${digits}`;
    return null;
  }

  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  if (/^0[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(1)}`;
  return null;
}

export function isCanonicalCustomerPhone(value: string): boolean {
  return normalizeCustomerPhone(value) === value;
}
