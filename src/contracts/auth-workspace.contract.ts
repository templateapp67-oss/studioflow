import { withTimeout } from "../lib/asyncDeadline";

export interface AuthWorkspaceAdapterDependencies<TResult, TSubscription> {
  getSession(): Promise<TResult>;
  subscribe(listener: (event: any, session: any) => void): TSubscription;
  timeoutMs?: number;
}

/** Wraps the single existing Supabase auth client without creating a new session or signing users out. */
export function createAuthWorkspaceAdapter<TResult, TSubscription>(
  dependencies: AuthWorkspaceAdapterDependencies<TResult, TSubscription>,
) {
  const timeoutMs = Number.isFinite(dependencies.timeoutMs) && (dependencies.timeoutMs ?? 0) > 0
    ? Number(dependencies.timeoutMs) : 15_000;
  return {
    restoreSession(): Promise<TResult> {
      return withTimeout(Promise.resolve().then(() => dependencies.getSession()), timeoutMs, "Restoring your workspace");
    },
    onAuthStateChange(listener: (event: any, session: any) => void): TSubscription {
      return dependencies.subscribe(listener);
    },
  };
}
