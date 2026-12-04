/**
 * @typedef {{
 *   providerStatus: number | null,
 *   providerCode: string,
 *   providerRequestId: string | null
 * }} RazorpayFailureDetails
 */

/** @type {RegExp} */
const PROVIDER_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;
/** @type {RegExp} */
const REQUEST_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{5,95}$/;

/**
 * @param {unknown} value
 * @returns {string}
 */
function safeProviderCode(value) {
  if (typeof value !== "string") return "UNKNOWN_PROVIDER_ERROR";
  const normalized = value.trim().toUpperCase();
  return PROVIDER_CODE.test(normalized)
    ? normalized
    : "UNKNOWN_PROVIDER_ERROR";
}

/**
 * @param {string | null} value
 * @returns {string | null}
 */
function safeRequestId(value) {
  if (!value) return null;
  const normalized = value.trim();
  return REQUEST_ID.test(normalized) ? normalized : null;
}

/**
 * Extract only the provider's machine-readable diagnostic fields.
 * Do not persist or log the provider response body: it can contain
 * descriptions, request payload fragments, or other account information.
 *
 * @param {number} status
 * @param {Headers} headers
 * @param {unknown} payload
 * @returns {RazorpayFailureDetails}
 */
export function sanitizeRazorpayFailure(status, headers, payload) {
  const safeStatus = Number.isInteger(status) && status >= 100 && status <= 599
    ? status
    : null;
  const object = payload && typeof payload === "object" ? payload : null;
  const candidateError = object && "error" in object ? object.error : null;
  const error = candidateError && typeof candidateError === "object"
    ? candidateError
    : null;
  const candidateCode = error && "code" in error ? error.code : null;
  const candidateErrorCode = error && "error_code" in error ? error.error_code : null;
  const providerCode = safeProviderCode(candidateCode ?? candidateErrorCode);
  const providerRequestId = safeRequestId(
    headers.get("x-razorpay-request-id") ??
      headers.get("x-request-id") ??
      headers.get("request-id"),
  );
  return {
    providerStatus: safeStatus,
    providerCode,
    providerRequestId,
  };
}
