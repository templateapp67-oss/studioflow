// Bound PostgREST RPC waits used by the subscription webhook worker. An
// aborted claim/finalize call is treated as an unknown outcome by its caller;
// the durable lease fences late workers and permits safe recovery.
export async function awaitSubscriptionWebhookRpc(query, timeoutMs) {
  if (
    !query || typeof query.abortSignal !== "function" ||
    !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000
  ) {
    throw new TypeError("INVALID_SUBSCRIPTION_WEBHOOK_RPC_TIMEOUT");
  }
  return await query.abortSignal(AbortSignal.timeout(timeoutMs));
}
