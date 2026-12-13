/**
 * Safe raw-request parsing and signature primitives for the Razorpay
 * subscription webhook. The caller must verify the signature before decoding
 * or parsing the JSON body.
 */
export const MAX_SUBSCRIPTION_WEBHOOK_BYTES = 64 * 1024;

export class SubscriptionWebhookInputError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code);
    this.name = "SubscriptionWebhookInputError";
  }
}

export async function readBoundedRequestBody(
  request: Request,
  maxBytes = MAX_SUBSCRIPTION_WEBHOOK_BYTES,
): Promise<Uint8Array> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) {
      throw new SubscriptionWebhookInputError("INVALID_CONTENT_LENGTH", 400);
    }
    if (BigInt(contentLength) > BigInt(maxBytes)) {
      throw new SubscriptionWebhookInputError("REQUEST_TOO_LARGE", 413);
    }
  }

  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) {
        throw new SubscriptionWebhookInputError(
          "REQUEST_BODY_READ_FAILED",
          400,
        );
      }
      length += value.byteLength;
      if (length > maxBytes) {
        try {
          await reader.cancel();
        } catch { /* bounded read is already rejected */ }
        throw new SubscriptionWebhookInputError("REQUEST_TOO_LARGE", 413);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof SubscriptionWebhookInputError) throw error;
    throw new SubscriptionWebhookInputError("REQUEST_BODY_READ_FAILED", 400);
  } finally {
    try {
      reader.releaseLock();
    } catch { /* stream may already be errored */ }
  }

  const raw = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    raw.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return raw;
}

export function verifyHmacSha256Hex(
  secret: string,
  raw: Uint8Array,
  signature: string | null | undefined,
  cryptoProvider?: Crypto,
): Promise<boolean> {
  return (async () => {
    try {
      if (
        !secret || !(raw instanceof Uint8Array) ||
        typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)
      ) {
        return false;
      }
      const subtle = (cryptoProvider || globalThis.crypto)?.subtle;
      if (!subtle) return false;
      const key = await subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const rawCopy = new Uint8Array(raw.byteLength);
      rawCopy.set(raw);
      const expected = new Uint8Array(
        await subtle.sign("HMAC", key, rawCopy.buffer),
      );
      const provided = new Uint8Array(32);
      for (let i = 0; i < provided.length; i++) {
        provided[i] = Number.parseInt(signature.slice(i * 2, i * 2 + 2), 16);
      }
      let difference = expected.length ^ provided.length;
      for (let i = 0; i < 32; i++) difference |= expected[i] ^ provided[i];
      return difference === 0;
    } catch {
      // Crypto provider/import/sign errors are a rejection, never an unhandled
      // exception or an authentication bypass.
      return false;
    }
  })();
}

export function decodeWebhookUtf8(raw: Uint8Array): string {
  if (!raw.byteLength) {
    throw new SubscriptionWebhookInputError("EMPTY_REQUEST_BODY", 400);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    throw new SubscriptionWebhookInputError("INVALID_UTF8", 400);
  }
}

export function parseJsonObject(raw: Uint8Array): Record<string, any> {
  const text = decodeWebhookUtf8(raw);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new SubscriptionWebhookInputError("INVALID_JSON", 400);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new SubscriptionWebhookInputError("INVALID_JSON_OBJECT", 400);
  }
  return value as Record<string, any>;
}

export type SubscriptionWebhookReceiptDecision =
  | { accepted: true; duplicate: boolean }
  | {
    accepted: false;
    status: 409 | 503;
    error: "WEBHOOK_EVENT_CONFLICT" | "WEBHOOK_LEDGER_UNAVAILABLE";
  };

export type SubscriptionWebhookEnqueueArgs = {
  p_provider_event_id: string;
  p_event_type: string;
  p_payload_sha256: string;
  p_raw_payload: string;
};

export type SubscriptionWebhookIngressResult =
  | {
    status: 200;
    body: { status: "ok" };
    eventId: string;
    eventType: string;
    duplicate: boolean;
  }
  | { status: 400 | 401 | 409 | 413 | 503; body: { error: string } };

/** Full signed-ingress contract, injected with only the durable queue RPC. */
export async function acceptSubscriptionWebhookIngress(input: {
  raw: Uint8Array;
  signature: string | null;
  secret: string;
  previousSecret?: string;
  headerEventId: string | null;
  enqueue: (
    args: SubscriptionWebhookEnqueueArgs,
    signal: AbortSignal,
  ) => Promise<{ data: unknown; error: unknown }>;
  enqueueTimeoutMs?: number;
}): Promise<SubscriptionWebhookIngressResult> {
  if (input.signature === null) {
    return { status: 401, body: { error: "MISSING_WEBHOOK_SIGNATURE" } };
  }
  if (!input.secret) {
    return { status: 503, body: { error: "WEBHOOK_NOT_CONFIGURED" } };
  }
  if (
    !await verifyHmacSha256Hex(input.secret, input.raw, input.signature) &&
    (!input.previousSecret || !await verifyHmacSha256Hex(input.previousSecret, input.raw, input.signature))
  ) {
    return { status: 401, body: { error: "INVALID_WEBHOOK_SIGNATURE" } };
  }

  let body: Record<string, any>;
  let metadata: Awaited<ReturnType<typeof validateRazorpayWebhookMetadata>>;
  let rawPayload: string;
  try {
    body = parseJsonObject(input.raw);
    metadata = await validateRazorpayWebhookMetadata(
      body,
      input.headerEventId,
      input.raw,
    );
    rawPayload = decodeWebhookUtf8(input.raw);
  } catch (error) {
    if (error instanceof SubscriptionWebhookInputError) {
      return {
        status: error.status as 400 | 413 | 503,
        body: { error: error.code },
      };
    }
    return { status: 400, body: { error: "WEBHOOK_VALIDATION_FAILED" } };
  }

  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let response: { data: unknown; error: unknown };
  try {
    const deadline = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        controller.abort();
        reject(new Error("WEBHOOK_LEDGER_TIMEOUT"));
      }, input.enqueueTimeoutMs ?? 1600);
    });
    response = await Promise.race([
      input.enqueue({
        p_provider_event_id: metadata.eventId,
        p_event_type: metadata.eventType,
        p_payload_sha256: metadata.payloadSha256,
        p_raw_payload: rawPayload,
      }, controller.signal),
      deadline,
    ]);
  } catch {
    return {
      status: 503,
      body: {
        error: controller.signal.aborted
          ? "WEBHOOK_LEDGER_TIMEOUT"
          : "WEBHOOK_LEDGER_UNAVAILABLE",
      },
    };
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }

  const receipt = resolveSubscriptionWebhookReceipt(
    response?.data,
    response?.error,
  );
  if (receipt.accepted === false) {
    return { status: receipt.status, body: { error: receipt.error } };
  }
  return {
    status: 200,
    body: { status: "ok" },
    eventId: metadata.eventId,
    eventType: metadata.eventType,
    duplicate: receipt.duplicate,
  };
}

/** Convert Supabase RPC outcomes into fail-closed ingress acknowledgement states. */
export function resolveSubscriptionWebhookReceipt(
  data: unknown,
  error: unknown,
): SubscriptionWebhookReceiptDecision {
  if (!error && data && typeof data === "object" && !Array.isArray(data)) {
    const receipt = data as Record<string, unknown>;
    if (
      receipt.accepted === true && typeof receipt.duplicate === "boolean" &&
      ["received", "processing", "processed", "failed"].includes(
        String(receipt.status),
      )
    ) {
      return { accepted: true, duplicate: receipt.duplicate };
    }
  }
  const message = error && typeof error === "object" && "message" in error &&
      typeof (error as { message?: unknown }).message === "string"
    ? (error as { message: string }).message
    : "";
  if (
    message.includes("WEBHOOK_EVENT_PAYLOAD_CONFLICT") ||
    message.includes("TEST_WEBHOOK_EVENT_PAYLOAD_CONFLICT")
  ) {
    return { accepted: false, status: 409, error: "WEBHOOK_EVENT_CONFLICT" };
  }
  return { accepted: false, status: 503, error: "WEBHOOK_LEDGER_UNAVAILABLE" };
}

export async function sha256Hex(raw: Uint8Array): Promise<string> {
  try {
    const rawCopy = new Uint8Array(raw.byteLength);
    rawCopy.set(raw);
    const digest = await globalThis.crypto.subtle.digest(
      "SHA-256",
      rawCopy.buffer,
    );
    return Array.from(
      new Uint8Array(digest),
      (value) => value.toString(16).padStart(2, "0"),
    ).join("");
  } catch {
    throw new SubscriptionWebhookInputError("WEBHOOK_CRYPTO_UNAVAILABLE", 503);
  }
}

const EVENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{3,254}$/;
const EVENT_TYPE_PATTERN = /^[a-z][a-z0-9]*(?:[._][a-z0-9]+)*$/;
const PAYMENT_ID_PATTERN = /^pay_[A-Za-z0-9]+$/;
const ORDER_ID_PATTERN = /^order_[A-Za-z0-9]+$/;
const REFUND_ID_PATTERN = /^rfnd_[A-Za-z0-9]+$/;
const SUBSCRIPTION_ID_PATTERN = /^sub_[A-Za-z0-9]+$/;

export const SUPPORTED_RAZORPAY_WEBHOOK_EVENTS = [
  "payment.authorized",
  "payment.captured",
  "payment.failed",
  "order.paid",
  "subscription.activated",
  "subscription.charged",
  "subscription.halted",
  "subscription.cancelled",
  "subscription.pending",
  "subscription.completed",
  "subscription.authenticated",
  "subscription.paused",
  "subscription.resumed",
  "subscription.updated",
  "refund.created",
  "refund.processed",
  "refund.failed",
] as const;

export type SupportedRazorpayWebhookEvent =
  typeof SUPPORTED_RAZORPAY_WEBHOOK_EVENTS[number];

export async function validateRazorpayWebhookMetadata(
  body: Record<string, any>,
  headerEventId: string | null,
  raw: Uint8Array,
): Promise<{ eventId: string; eventType: string; payloadSha256: string }> {
  if (
    typeof body.event !== "string" || body.event.length > 100 ||
    !EVENT_TYPE_PATTERN.test(body.event) ||
    !SUPPORTED_RAZORPAY_WEBHOOK_EVENTS.includes(
      body.event as SupportedRazorpayWebhookEvent,
    )
  ) {
    throw new SubscriptionWebhookInputError("INVALID_WEBHOOK_EVENT_TYPE", 400);
  }

  const payloadId = body.id;
  if (
    payloadId !== undefined &&
    (typeof payloadId !== "string" || !EVENT_ID_PATTERN.test(payloadId))
  ) {
    throw new SubscriptionWebhookInputError("INVALID_WEBHOOK_EVENT_ID", 400);
  }
  if (headerEventId !== null && !EVENT_ID_PATTERN.test(headerEventId)) {
    throw new SubscriptionWebhookInputError("INVALID_WEBHOOK_EVENT_ID", 400);
  }
  if (headerEventId && payloadId && headerEventId !== payloadId) {
    throw new SubscriptionWebhookInputError("WEBHOOK_EVENT_ID_MISMATCH", 400);
  }

  if (
    body.event === "payment.captured" || body.event === "payment.failed" ||
    body.event === "payment.authorized"
  ) {
    const payment = body.payload?.payment?.entity;
    if (
      !payment || typeof payment !== "object" ||
      typeof payment.id !== "string" || !PAYMENT_ID_PATTERN.test(payment.id) ||
      typeof payment.order_id !== "string" ||
      !ORDER_ID_PATTERN.test(payment.order_id)
    ) {
      throw new SubscriptionWebhookInputError(
        "INVALID_WEBHOOK_EVENT_PAYLOAD",
        400,
      );
    }
  } else if (body.event === "order.paid") {
    const order = body.payload?.order?.entity;
    if (
      !order || typeof order !== "object" || typeof order.id !== "string" ||
      !ORDER_ID_PATTERN.test(order.id)
    ) {
      throw new SubscriptionWebhookInputError(
        "INVALID_WEBHOOK_EVENT_PAYLOAD",
        400,
      );
    }
  } else if (body.event.startsWith("subscription.")) {
    const subscription = body.payload?.subscription?.entity;
    if (
      !subscription || typeof subscription !== "object" ||
      typeof subscription.id !== "string" ||
      !SUBSCRIPTION_ID_PATTERN.test(subscription.id)
    ) {
      throw new SubscriptionWebhookInputError(
        "INVALID_WEBHOOK_EVENT_PAYLOAD",
        400,
      );
    }
    if (body.event === "subscription.charged") {
      const payment = body.payload?.payment?.entity;
      if (
        !payment || typeof payment !== "object" ||
        typeof payment.id !== "string" || !PAYMENT_ID_PATTERN.test(payment.id)
      ) {
        throw new SubscriptionWebhookInputError(
          "INVALID_WEBHOOK_EVENT_PAYLOAD",
          400,
        );
      }
    }
  } else if (body.event.startsWith("refund.")) {
    const refund = body.payload?.refund?.entity;
    if (
      !refund || typeof refund !== "object" || typeof refund.id !== "string" ||
      !REFUND_ID_PATTERN.test(refund.id)
    ) {
      throw new SubscriptionWebhookInputError(
        "INVALID_WEBHOOK_EVENT_PAYLOAD",
        400,
      );
    }
  }

  const payloadSha256 = await sha256Hex(raw);
  const eventId = headerEventId || payloadId || `body-${payloadSha256}`;
  if (!EVENT_ID_PATTERN.test(eventId)) {
    throw new SubscriptionWebhookInputError("INVALID_WEBHOOK_EVENT_ID", 400);
  }
  return { eventId, eventType: body.event, payloadSha256 };
}
