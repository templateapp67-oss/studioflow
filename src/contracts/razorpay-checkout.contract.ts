import { runSingleFlightPaymentAttempt } from "../lib/payments/paymentAttempt";

export interface RazorpayCheckoutAdapterDependencies<TInput, TResult> {
  getAttemptKey(input: TInput): string;
  start(input: TInput): Promise<TResult>;
  /** Returns true only when the failure leaves the remote payment outcome uncertain. */
  shouldReconcile?(error: unknown): boolean;
  /** Returns a result only when the server confirms a completed payment. */
  reconcile?(input: TInput, originalError: unknown): Promise<TResult | null>;
}

/** Wraps the existing Razorpay launcher; the backend remains authoritative for orders, signatures and captures. */
export function createRazorpayCheckoutAdapter<TInput, TResult>(
  dependencies: RazorpayCheckoutAdapterDependencies<TInput, TResult>,
) {
  return {
    checkout(input: TInput): Promise<TResult> {
      const key = String(dependencies.getAttemptKey(input) ?? "").trim();
      if (!key) return Promise.reject(new Error("A booking reference is required before checkout."));
      return runSingleFlightPaymentAttempt(key, async () => {
        try {
          return await dependencies.start(input);
        } catch (error) {
          if (dependencies.reconcile && (dependencies.shouldReconcile?.(error) ?? true)) {
            try {
              const recovered = await dependencies.reconcile(input, error);
              if (recovered !== null) return recovered;
            } catch {
              // Preserve the original error. The explicit status-recheck action remains available.
            }
          }
          throw error;
        }
      });
    },
  };
}
