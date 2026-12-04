export type RazorpayFailureDetails = {
  providerStatus: number | null;
  providerCode: string;
  providerRequestId: string | null;
};

const PROVIDER_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;
const REQUEST_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{5,95}$/;

function safeProviderCode(value: unknown): string {
  if (typeof value !== "string") return "UNKNOWN_PROVIDER_ERROR";
  const normalized = value.trim().toUpperCase();
  return PROVIDER_CODE.test(normalized) ? normalized : "UNKNOWN_PROVIDER_ERROR";
}

function safeRequestId(value: string | null): string | null {
  if (!value) return null;
  const normalized = value.trim();
  return REQUEST_ID.test(normalized) ? normalized : null;
}

/**
 * Extract only the provider's machine-readable diagnostic fields.
 * Do not persist or log the provider response body: it can contain
 * descriptions, request payload fragments, or other account information.
 */
export function sanitizeRazorpayFailure(
  status: number,
  headers: Headers,
  payload: unknown,
): RazorpayFailureDetails {
  const safeStatus = Number.isInteger(status) && status >= 100 && status <= 599
    ? status
    : null;
  const object = payload && typeof payload === "object"
    ? payload as Record<string, unknown>
    : null;
  const error = object?.error && typeof object.error === "object"
    ? object.error as Record<string, unknown>
    : null;
  const providerCode = safeProviderCode(error?.code ?? error?.error_code);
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
