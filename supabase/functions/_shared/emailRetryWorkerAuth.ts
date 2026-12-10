/**
 * Compare the caller-supplied retry token with the configured Edge secret.
 * The expected value is trimmed once at configuration load; header values are
 * compared byte-for-byte and are never logged or normalized.
 */
export function emailRetryWorkerTokenMatches(supplied: string, expected: string): boolean {
  if (!expected || supplied.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= supplied.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}
