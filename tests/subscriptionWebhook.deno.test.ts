import {
  acceptSubscriptionWebhookIngress,
  parseJsonObject,
  readBoundedRequestBody,
  type SubscriptionWebhookEnqueueArgs,
  SUPPORTED_RAZORPAY_WEBHOOK_EVENTS,
  validateRazorpayWebhookMetadata,
} from "../supabase/functions/_shared/subscriptionWebhook.ts";

const SECRET = "deno-runtime-fixture-webhook-secret";
const RAW = new TextEncoder().encode(
  '{\n "id":"evt_deno_fixture_01",\n "event":"payment.captured",\n "note":"Jaipur नमस्ते café",\n "payload":{"payment":{"entity":{"id":"pay_fixture123","order_id":"order_fixture123"}}}\n}',
);

async function sign(raw: Uint8Array, secret = SECRET): Promise<string> {
  const keyBytes = new TextEncoder().encode(secret);
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  const signature = await crypto.subtle.sign("HMAC", key, copy.buffer);
  return Array.from(
    new Uint8Array(signature),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

function acceptedReceipt(duplicate = false) {
  return {
    data: {
      accepted: true,
      duplicate,
      status: duplicate ? "processing" : "received",
    },
    error: null,
  };
}

Deno.test("Deno Web Crypto verifies original bytes and rejects modified or malformed HMAC", async () => {
  const signature = await sign(RAW);
  const valid = await acceptSubscriptionWebhookIngress({
    raw: RAW,
    signature,
    secret: SECRET,
    headerEventId: "evt_deno_fixture_01",
    enqueue: async () => acceptedReceipt(),
  });
  if (valid.status !== 200) {
    throw new Error(`expected 200, got ${valid.status}`);
  }

  const modified = await acceptSubscriptionWebhookIngress({
    raw: new Uint8Array([...RAW, 0x20]),
    signature,
    secret: SECRET,
    headerEventId: "evt_deno_fixture_01",
    enqueue: async () => {
      throw new Error("invalid signature must not enqueue");
    },
  });
  if (
    modified.status !== 401 ||
    modified.body.error !== "INVALID_WEBHOOK_SIGNATURE"
  ) {
    throw new Error("modified raw bytes were not rejected");
  }
  const malformed = await acceptSubscriptionWebhookIngress({
    raw: RAW,
    signature: "x".repeat(64),
    secret: SECRET,
    headerEventId: null,
    enqueue: async () => {
      throw new Error("invalid signature must not enqueue");
    },
  });
  if (malformed.status !== 401) {
    throw new Error("malformed HMAC was not rejected");
  }
});

Deno.test("Deno ingress persists exact Unicode UTF-8 bytes/hash before exact 200 acknowledgement", async () => {
  const signature = await sign(RAW);
  let persisted: SubscriptionWebhookEnqueueArgs | undefined;
  const result = await acceptSubscriptionWebhookIngress({
    raw: RAW,
    signature,
    secret: SECRET,
    headerEventId: "evt_deno_fixture_01",
    enqueue: async (args) => {
      persisted = args;
      return acceptedReceipt();
    },
  });
  const expectedHashBytes = await crypto.subtle.digest(
    "SHA-256",
    new Uint8Array(RAW).buffer,
  );
  const expectedHash = Array.from(
    new Uint8Array(expectedHashBytes),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
  if (
    result.status !== 200 || JSON.stringify(result.body) !== '{"status":"ok"}'
  ) {
    throw new Error(
      "successful receipt did not return the exact public acknowledgement",
    );
  }
  if (
    !persisted || persisted.p_provider_event_id !== "evt_deno_fixture_01" ||
    persisted.p_event_type !== "payment.captured" ||
    persisted.p_payload_sha256 !== expectedHash ||
    persisted.p_raw_payload !== new TextDecoder().decode(RAW)
  ) {
    throw new Error(
      "RPC contract did not retain exact UTF-8 payload/hash metadata",
    );
  }
});

Deno.test("Deno ingress acknowledges accepted duplicates but rejects conflicting IDs and storage failures", async () => {
  const signature = await sign(RAW);
  const duplicate = await acceptSubscriptionWebhookIngress({
    raw: RAW,
    signature,
    secret: SECRET,
    headerEventId: "evt_deno_fixture_01",
    enqueue: async () => acceptedReceipt(true),
  });
  if (
    duplicate.status !== 200 ||
    JSON.stringify(duplicate.body) !== '{"status":"ok"}' || !duplicate.duplicate
  ) {
    throw new Error(
      "durably accepted duplicate was not acknowledged idempotently",
    );
  }
  const conflict = await acceptSubscriptionWebhookIngress({
    raw: RAW,
    signature,
    secret: SECRET,
    headerEventId: "evt_deno_fixture_01",
    enqueue: async () => ({
      data: null,
      error: { message: "WEBHOOK_EVENT_PAYLOAD_CONFLICT" },
    }),
  });
  if (conflict.status !== 409) {
    throw new Error("conflicting event ID did not return 409");
  }
  const unavailable = await acceptSubscriptionWebhookIngress({
    raw: RAW,
    signature,
    secret: SECRET,
    headerEventId: "evt_deno_fixture_01",
    enqueue: async () => {
      throw new Error("private database diagnostic");
    },
  });
  if (
    unavailable.status !== 503 ||
    unavailable.body.error !== "WEBHOOK_LEDGER_UNAVAILABLE"
  ) {
    throw new Error(
      "database exception was not converted to sanitized retryable 503",
    );
  }
});

Deno.test("Deno ingress times out its durable RPC without returning success", async () => {
  const signature = await sign(RAW);
  const result = await acceptSubscriptionWebhookIngress({
    raw: RAW,
    signature,
    secret: SECRET,
    headerEventId: "evt_deno_fixture_01",
    enqueueTimeoutMs: 5,
    enqueue: async (_args, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")), {
          once: true,
        });
      }),
  });
  if (result.status !== 503 || result.body.error !== "WEBHOOK_LEDGER_TIMEOUT") {
    throw new Error("slow durable RPC was not mapped to retryable timeout");
  }
});

Deno.test("Deno request body parser rejects invalid UTF-8, empty JSON and overflow", async () => {
  try {
    parseJsonObject(new Uint8Array([0xc3, 0x28]));
    throw new Error("invalid UTF-8 unexpectedly parsed");
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("INVALID_UTF8")) {
      throw error;
    }
  }
  try {
    parseJsonObject(new Uint8Array());
    throw new Error("empty body unexpectedly parsed");
  } catch (error) {
    if (
      !(error instanceof Error) || !error.message.includes("EMPTY_REQUEST_BODY")
    ) throw error;
  }
  const oversized = new Uint8Array(64 * 1024 + 1).fill(0x61);
  try {
    await readBoundedRequestBody(
      new Request("https://edge.test/hook", {
        method: "POST",
        body: oversized,
      }),
    );
    throw new Error("oversized body unexpectedly read");
  } catch (error) {
    if (
      !(error instanceof Error) || !error.message.includes("REQUEST_TOO_LARGE")
    ) throw error;
  }
});

Deno.test("Razorpay webhook metadata accepts exactly the 17 supported payment, order, subscription and refund events", async () => {
  for (const [index, event] of SUPPORTED_RAZORPAY_WEBHOOK_EVENTS.entries()) {
    const payload = event.startsWith("payment.")
      ? {
        payment: {
          entity: { id: `pay_fixture${index}`, order_id: "order_fixture123" },
        },
      }
      : event === "order.paid"
      ? { order: { entity: { id: "order_fixture123" } } }
      : event.startsWith("subscription.")
      ? {
        subscription: { entity: { id: `sub_fixture${index}` } },
        ...(event === "subscription.charged"
          ? { payment: { entity: { id: `pay_fixture${index}` } } }
          : {}),
      }
      : { refund: { entity: { id: `rfnd_fixture${index}` } } };
    const body = { id: `evt_fixture_${index}`, event, payload };
    const raw = new TextEncoder().encode(JSON.stringify(body));
    const result = await validateRazorpayWebhookMetadata(
      body,
      body.id,
      raw,
    );
    if (result.eventType !== event || result.eventId !== body.id) {
      throw new Error(`supported event was not validated: ${event}`);
    }
  }

  const unsupported = {
    id: "evt_unconfigured_01",
    event: "subscription.paused_unknown",
    payload: { subscription: { entity: { id: "sub_fixture1" } } },
  };
  try {
    await validateRazorpayWebhookMetadata(
      unsupported,
      unsupported.id,
      new TextEncoder().encode(JSON.stringify(unsupported)),
    );
    throw new Error("unsupported event unexpectedly accepted");
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !error.message.includes("INVALID_WEBHOOK_EVENT_TYPE")
    ) throw error;
  }
});
