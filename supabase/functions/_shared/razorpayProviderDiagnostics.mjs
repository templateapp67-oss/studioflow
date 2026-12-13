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
 * @typedef {{errorCode: string | null, errorDescription: string | null}} RazorpayPaymentFailureDetails
 */

/**
 * Return only bounded, redacted provider payment failure fields.
 *
 * @param {unknown} errorCode
 * @param {unknown} errorDescription
 * @returns {RazorpayPaymentFailureDetails}
 */
export function sanitizeRazorpayPaymentFailure(errorCode, errorDescription) {
  const safeCode = typeof errorCode === "string"
    ? safeProviderCode(errorCode)
    : null;
  if (typeof errorDescription !== "string") {
    return { errorCode: safeCode, errorDescription: null };
  }

  const safeDescription = errorDescription
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[redacted]")
    .replace(/\+?\d[\d ().-]{7,}\d/g, "[redacted]")
    .replace(/\b(?:rzp|sk|pk|secret|token)[_-][A-Z0-9_-]{6,}\b/gi, "[redacted]")
    .replace(/\b(?:bearer|basic)\s+[A-Z0-9+/=_-]+/gi, "[redacted]")
    .replace(/[^\x20-\x7e]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);

  return {
    errorCode: safeCode,
    errorDescription: safeDescription || null,
  };
}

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
