import test from "node:test";
import assert from "node:assert/strict";
import { createBookingAdapter } from "../src/contracts/booking.contract";
import { createRazorpayCheckoutAdapter } from "../src/contracts/razorpay-checkout.contract";
import { createSubscriptionActivationAdapter } from "../supabase/functions/_shared/subscription-activation.contract";
import { createAuthWorkspaceAdapter } from "../src/contracts/auth-workspace.contract";
import { createBookingListAdapter } from "../src/contracts/booking-list.contract";
import { createUploadAdapter } from "../src/contracts/upload.contract";

test("booking adapter collapses concurrent calls with the same RPC request key", async () => {
  let calls = 0;
  const adapter = createBookingAdapter<{ idempotencyKey: string }, { id: string }>({
    create: async () => { calls += 1; await new Promise(resolve => setTimeout(resolve, 5)); return { id: "booking-1" }; },
  });
  const request = { idempotencyKey: "same-request-id" };
  const [first, second] = await Promise.all([adapter.create(request), adapter.create(request)]);
  assert.equal(calls, 1);
  assert.deepEqual(first, second);
});

test("booking adapter reconciles an uncertain create before returning an error", async () => {
  const adapter = createBookingAdapter<{ idempotencyKey: string }, { id: string }>({
    create: async () => { throw new Error("network interrupted"); },
    reconcile: async () => ({ id: "server-confirmed" }),
  });
  assert.deepEqual(await adapter.create({ idempotencyKey: "request-2" }), { id: "server-confirmed" });
});

test("Razorpay adapter reconciles an uncertain checkout before allowing a retry", async () => {
  let starts = 0;
  const adapter = createRazorpayCheckoutAdapter<{ bookingId: string }, { status: string }>({
    getAttemptKey: input => input.bookingId,
    start: async () => { starts += 1; throw new Error("checkout response lost"); },
    reconcile: async () => ({ status: "captured" }),
  });
  assert.deepEqual(await adapter.checkout({ bookingId: "booking-2" }), { status: "captured" });
  assert.equal(starts, 1);
});

test("subscription activation adapter invokes the exact existing RPC and shares same-capture work", async () => {
  let calls = 0;
  const client = { rpc: async (name: string, args: Record<string, unknown>) => {
    calls += 1;
    assert.equal(name, "studioflow_activate_paid_subscription");
    assert.deepEqual(args, {
      p_provider_order: "order_abc123", p_provider_payment: "pay_def456",
      p_amount_paise: 149900, p_currency: "INR",
    });
    await new Promise(resolve => setTimeout(resolve, 5));
    return { data: { success: true }, error: null };
  } };
  const adapter = createSubscriptionActivationAdapter({
    execute: (database: typeof client, input) => database.rpc("studioflow_activate_paid_subscription", {
      p_provider_order: input.providerOrder, p_provider_payment: input.providerPayment,
      p_amount_paise: input.amountPaise, p_currency: input.currency,
    }),
  });
  const input = { providerOrder: "order_abc123", providerPayment: "pay_def456", amountPaise: 149900, currency: "INR" as const };
  const [first, second] = await Promise.all([adapter.activate(client, input), adapter.activate(client, input)]);
  assert.equal(calls, 1);
  assert.deepEqual(first, second);
});

test("auth workspace adapter preserves session restoration and auth state subscription", async () => {
  const session = { user: { id: "owner-1" } };
  let listener: ((event: string, value: typeof session | null) => void) | undefined;
  const adapter = createAuthWorkspaceAdapter({
    getSession: async () => ({ data: { session } }),
    subscribe: callback => { listener = callback; return { unsubscribe() { listener = undefined; } }; },
  });
  assert.deepEqual(await adapter.restoreSession(), { data: { session } });
  let observed = "";
  const subscription = adapter.onAuthStateChange(event => { observed = event; });
  listener?.("SIGNED_IN", session);
  assert.equal(observed, "SIGNED_IN");
  subscription.unsubscribe();
  assert.equal(listener, undefined);
});

test("booking-list adapter builds a stable page cursor and removes duplicate IDs", async () => {
  const rows = [
    { id: "b3", starts_at: "2026-12-20T10:00:00Z" },
    { id: "b2", starts_at: "2026-12-20T09:00:00Z" },
    { id: "b2", starts_at: "2026-12-20T09:00:00Z" },
    { id: "b1", starts_at: "2026-12-20T08:00:00Z" },
  ];
  const adapter = createBookingListAdapter({
    pageSize: 2, fetchPage: async () => rows,
    getCursor: item => ({ startsAt: item.starts_at, id: item.id }),
  });
  const page = await adapter.list({ userId: "customer-1" });
  assert.deepEqual(page.items.map(item => item.id), ["b3", "b2"]);
  assert.deepEqual(page.nextCursor, { startsAt: "2026-12-20T09:00:00Z", id: "b2" });
  assert.equal(page.hasMore, true);
});

test("upload adapter reconciles the exact owner-scoped object after a lost response", async () => {
  let uploadCalls = 0;
  const adapter = createUploadAdapter<Blob, string>({
    prepare: async () => ({ path: "owner-1/sha256.png", contentType: "image/png" }),
    upload: async () => { uploadCalls += 1; throw new Error("upload response lost"); },
    reconcile: async ({ path }) => path === "owner-1/sha256.png" ? "https://storage.example/owner-1/sha256.png" : null,
  });
  const result = await adapter.upload({ file: new Blob(["image-bytes"], { type: "image/png" }), ownerId: "owner-1" });
  assert.equal(result, "https://storage.example/owner-1/sha256.png");
  assert.equal(uploadCalls, 1);
});
