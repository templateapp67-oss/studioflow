import assert from 'node:assert/strict';
import { awaitSubscriptionWebhookRpc } from '../supabase/functions/_shared/subscriptionWebhookRpc.mjs';

let receivedSignal;
const result = await awaitSubscriptionWebhookRpc({
  abortSignal(signal) {
    receivedSignal = signal;
    return Promise.resolve({ data: { ok: true }, error: null });
  },
}, 1000);
assert.deepEqual(result, { data: { ok: true }, error: null });
assert.ok(receivedSignal instanceof AbortSignal);
assert.equal(receivedSignal.aborted, false);

const timedOutRpc = awaitSubscriptionWebhookRpc({
  abortSignal(signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) reject(signal.reason);
      else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  },
}, 5).catch((error) => error);
// Node may unref AbortSignal.timeout timers; keep a regular timer alive while
// the simulated PostgREST request observes its cancellation signal. Attach
// the rejection handler immediately to avoid a transient unhandled rejection.
await new Promise((resolve) => setTimeout(resolve, 15));
const timeoutError = await timedOutRpc;
assert.equal(timeoutError?.name, 'TimeoutError',
  'an unresponsive PostgREST call times out and rejects for the worker to fail closed');
await assert.rejects(
  () => awaitSubscriptionWebhookRpc({ abortSignal: () => Promise.resolve(null) }, 0),
  /INVALID_SUBSCRIPTION_WEBHOOK_RPC_TIMEOUT/,
);
console.log('PASS: subscription worker RPCs accept bounded abort signals and reject on timeout without fabricating a successful result.');
