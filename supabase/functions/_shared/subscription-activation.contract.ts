export type SubscriptionActivationInput = {
  providerOrder: string;
  providerPayment: string;
  amountPaise: number;
  currency: "INR";
};

export interface SubscriptionActivationDependencies<TClient, TResult> {
  execute(client: TClient, input: SubscriptionActivationInput): Promise<TResult>;
}

/** Single-flight wrapper for the existing atomic studioflow_activate_paid_subscription RPC. */
export function createSubscriptionActivationAdapter<TClient, TResult>(
  dependencies: SubscriptionActivationDependencies<TClient, TResult>,
) {
  const inFlight = new Map<string, Promise<TResult>>();
  return {
    activate(client: TClient, input: SubscriptionActivationInput): Promise<TResult> {
      if (!/^order_[A-Za-z0-9]+$/.test(input.providerOrder)) {
        return Promise.reject(new Error("INVALID_SUBSCRIPTION_ORDER_REFERENCE"));
      }
      if (!/^pay_[A-Za-z0-9]+$/.test(input.providerPayment)) {
        return Promise.reject(new Error("INVALID_SUBSCRIPTION_PAYMENT_REFERENCE"));
      }
      if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0 || input.currency !== "INR") {
        return Promise.reject(new Error("INVALID_SUBSCRIPTION_PAYMENT_AMOUNT"));
      }
      const key = input.providerPayment;
      const current = inFlight.get(key);
      if (current) return current;
      let pending: Promise<TResult>;
      pending = Promise.resolve().then(() => dependencies.execute(client, input))
        .finally(() => { if (inFlight.get(key) === pending) inFlight.delete(key); });
      inFlight.set(key, pending);
      return pending;
    },
  };
}
