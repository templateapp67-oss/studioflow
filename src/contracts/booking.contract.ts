export type BookingIdempotentRequest = { idempotencyKey: string };

export class BookingOutcomeUnknownError extends Error {
  readonly cause: unknown;
  readonly reconciliationError: unknown;
  constructor(idempotencyKey: string, cause: unknown, reconciliationError: unknown) {
    super("The booking request could not be confirmed. Recheck the booking before submitting it again.");
    this.name = "BookingOutcomeUnknownError";
    this.cause = cause;
    this.reconciliationError = reconciliationError;
    Object.assign(this, { idempotencyKey });
  }
}

export interface BookingAdapterDependencies<TRequest extends BookingIdempotentRequest, TResult> {
  create(request: TRequest): Promise<TResult>;
  /** Must return only a booking proven to belong to this request key. */
  reconcile?(request: TRequest): Promise<TResult | null>;
}

/** Collapses duplicate RPC submissions and reconciles uncertain results without changing the request key. */
export function createBookingAdapter<TRequest extends BookingIdempotentRequest, TResult>(
  dependencies: BookingAdapterDependencies<TRequest, TResult>,
) {
  const inFlight = new Map<string, Promise<TResult>>();
  return {
    async create(request: TRequest): Promise<TResult> {
      const key = String(request?.idempotencyKey ?? "").trim();
      if (!key || key.length > 128) throw new Error("A valid booking idempotency key is required.");
      const current = inFlight.get(key);
      if (current) return current;
      let pending: Promise<TResult>;
      pending = (async () => {
        try {
          return await dependencies.create(request);
        } catch (cause) {
          if (dependencies.reconcile) {
            try {
              const recovered = await dependencies.reconcile(request);
              if (recovered !== null) return recovered;
            } catch (reconciliationError) {
              throw new BookingOutcomeUnknownError(key, cause, reconciliationError);
            }
          }
          throw cause;
        }
      })().finally(() => { if (inFlight.get(key) === pending) inFlight.delete(key); });
      inFlight.set(key, pending);
      return pending;
    },
  };
}
