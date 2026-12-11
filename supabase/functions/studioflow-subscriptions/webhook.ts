export class SubscriptionWebhookError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code);
  }
}

const MAX_REQUEST_BYTES = 65_536;

export async function readSubscriptionRequest(request: Request): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(request.headers.get("content-length")) > MAX_REQUEST_BYTES) {
    throw new SubscriptionWebhookError("REQUEST_TOO_LARGE", 413);
  }
  const buffer = new Uint8Array(MAX_REQUEST_BYTES);
  const reader = request.body?.getReader();
  if (!reader) return buffer.subarray(0, 0);

  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return buffer.subarray(0, length);
      if (length + value.length > MAX_REQUEST_BYTES) {
        void reader.cancel().catch(() => undefined);
        throw new SubscriptionWebhookError("REQUEST_TOO_LARGE", 413);
      }
      buffer.set(value, length);
      length += value.length;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function signatureMatches(
  secret: string,
  message: string | Uint8Array<ArrayBuffer>,
  signature: string,
): Promise<boolean> {
  if (!secret || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"],
  );
  const expected = Uint8Array.from(signature.match(/../g)!, (pair) => Number.parseInt(pair, 16));
  return crypto.subtle.verify(
    "HMAC", key, expected, typeof message === "string" ? encoder.encode(message) : message,
  );
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
  return Array.from(digest, (value) => value.toString(16).padStart(2, "0")).join("");
}

export function parseSubscriptionRequest(raw: Uint8Array<ArrayBuffer>) {
  try {
    // Reject encodings that cannot be preserved byte-for-byte by UTF-8 text storage.
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);
    const body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new SubscriptionWebhookError("INVALID_REQUEST", 400);
    }
    return { text, body };
  } catch (error) {
    if (error instanceof SubscriptionWebhookError) throw error;
    throw new SubscriptionWebhookError("INVALID_JSON", 400);
  }
}

export async function verifyRazorpaySubscriptionEvent(
  request: Request,
  secret: string,
  previousSecret: string,
) {
  const signature = request.headers.get("x-razorpay-signature");
  if (!signature) throw new SubscriptionWebhookError("MISSING_WEBHOOK_SIGNATURE", 401);
  if (!secret) throw new SubscriptionWebhookError("WEBHOOK_NOT_CONFIGURED", 503);
  if (!/^[a-f0-9]{64}$/i.test(signature)) {
    throw new SubscriptionWebhookError("INVALID_WEBHOOK_SIGNATURE", 401);
  }
  const raw = await readSubscriptionRequest(request);
  if (!await signatureMatches(secret, raw, signature) &&
      !await signatureMatches(previousSecret, raw, signature)) {
    throw new SubscriptionWebhookError("INVALID_WEBHOOK_SIGNATURE", 401);
  }

  const { text, body } = parseSubscriptionRequest(raw);
  if (typeof body.event !== "string" || !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(body.event) ||
      body.event.length > 100 || !body.payload || typeof body.payload !== "object" ||
      Array.isArray(body.payload)) {
    throw new SubscriptionWebhookError("INVALID_WEBHOOK_PAYLOAD", 400);
  }

  const hash = await sha256Hex(raw);
  const eventId = request.headers.get("x-razorpay-event-id") || `sha256_${hash}`;
  if (!/^[A-Za-z0-9_-]{4,255}$/.test(eventId)) {
    throw new SubscriptionWebhookError("INVALID_WEBHOOK_EVENT_ID", 400);
  }
  const paymentId = body.payload.payment?.entity?.id ?? body.payload.refund?.entity?.payment_id;
  return {
    eventId,
    eventType: body.event as string,
    hash,
    text,
    paymentId: typeof paymentId === "string" && /^pay_[A-Za-z0-9]{1,100}$/.test(paymentId)
      ? paymentId : null,
  };
}

export async function workerTokenMatches(expected: string, supplied: string): Promise<boolean> {
  if (!expected || !supplied || supplied.length > 256) return false;
  const encoder = new TextEncoder();
  const [expectedHash, suppliedHash] = await Promise.all(
    [expected, supplied].map((token) => sha256Hex(encoder.encode(token))),
  );
  let difference = 0;
  for (let i = 0; i < expectedHash.length; i++) {
    difference |= expectedHash.charCodeAt(i) ^ suppliedHash.charCodeAt(i);
  }
  return difference === 0;
}
