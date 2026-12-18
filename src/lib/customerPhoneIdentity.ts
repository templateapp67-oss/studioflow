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
    // +91 is the India country code; do not accept a domestic trunk zero
    // after it. Other international numbers must be complete E.164 values.
    if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  if (/^0091[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(4)}`;
    if (!digits.startsWith('91') && /^[1-9]\d{7,14}$/.test(digits)) return `+${digits}`;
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
