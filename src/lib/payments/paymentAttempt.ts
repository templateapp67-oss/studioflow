const activeAttempts = new Map<string, Promise<unknown>>();

/** Browser single-flight guard; server-side payment ledgers remain authoritative across tabs/devices. */
export function runSingleFlightPaymentAttempt<TResult>(
  attemptKey: string,
  start: () => Promise<TResult>,
): Promise<TResult> {
  const key = String(attemptKey ?? "").trim();
  if (!key) return Promise.reject(new Error("A stable payment attempt key is required."));
  const active = activeAttempts.get(key);
  if (active) return active as Promise<TResult>;
  let pending: Promise<TResult>;
  pending = Promise.resolve().then(start).finally(() => {
    if (activeAttempts.get(key) === pending) activeAttempts.delete(key);
  });
  activeAttempts.set(key, pending);
  return pending;
}
