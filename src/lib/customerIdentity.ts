export type CustomerLoginIdentifier =
  | { kind: 'email'; value: string }
  | { kind: 'phone'; value: string };

/** Normalize an Indian mobile phone into E.164 without guessing country codes. */
export function normalizeIndianPhone(value: string): string {
  const trimmed = String(value ?? '').trim();
  if (/[^0-9+().\s-]/.test(trimmed)) throw new Error('Enter a phone number using digits and standard separators only.');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return '+91' + digits;
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) return '+' + digits;
  if (digits.length === 14 && digits.startsWith('0091') && /^[6-9]/.test(digits.slice(4))) return '+91' + digits.slice(4);
  throw new Error('Enter a valid 10-digit Indian mobile number, optionally with +91.');
}

/** Resolve an email or Indian phone without querying public profile data. */
export function normalizeCustomerLoginIdentifier(value: string): CustomerLoginIdentifier {
  const input = String(value ?? '').trim();
  if (!input) throw new Error('Enter your email address or phone number.');
  if (input.includes('@')) {
    const email = input.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new Error('Enter a valid email address.');
    }
    return { kind: 'email', value: email };
  }
  return { kind: 'phone', value: normalizeIndianPhone(input) };
}
