import { useCallback, useEffect, useRef, useState } from "react";

export class AsyncActionTimeoutError extends Error {
  readonly outcomeUnknown = true;
  constructor(timeoutMs: number) {
    super(`The request did not finish within ${Math.ceil(timeoutMs / 1000)} seconds. Check its status before retrying.`);
    this.name = "AsyncActionTimeoutError";
  }
}

/** Single-flight async UI action with abort signalling and an explicit uncertain-outcome timeout. */
export function useAsyncAction<TArgs extends unknown[], TResult>(
  action: (signal: AbortSignal, ...args: TArgs) => Promise<TResult>,
  options: { timeoutMs?: number } = {},
) {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [result, setResult] = useState<TResult | null>(null);
  const mounted = useRef(true);
  const active = useRef<{ exposed: Promise<TResult>; controller: AbortController } | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; active.current?.controller.abort(); };
  }, []);

  const run = useCallback((...args: TArgs): Promise<TResult> => {
    if (active.current) return active.current.exposed;
    const controller = new AbortController();
    if (mounted.current) { setLoading(true); setError(null); }
    const remote = Promise.resolve().then(() => action(controller.signal, ...args));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new AsyncActionTimeoutError(timeoutMs)); }, timeoutMs);
    });
    const exposed = Promise.race([remote, deadline]).then((value) => {
      if (mounted.current) setResult(value);
      return value;
    }).catch((cause) => {
      const normalized = cause instanceof Error ? cause : new Error("The operation could not be completed.");
      if (mounted.current) setError(normalized);
      throw normalized;
    }).finally(() => {
      if (timer) clearTimeout(timer);
      if (mounted.current) setLoading(false);
    });
    active.current = { exposed, controller };
    // Do not unlock on UI timeout until the remote operation really settles.
    void remote.finally(() => { if (active.current?.exposed === exposed) active.current = null; }).catch(() => undefined);
    return exposed;
  }, [action, timeoutMs]);

  const cancel = useCallback(() => { active.current?.controller.abort(); }, []);
  const reset = useCallback(() => { if (mounted.current) { setError(null); setResult(null); } }, []);
  return { run, loading, error, result, cancel, reset };
}
