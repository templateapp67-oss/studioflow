export type RazorpayOrder = {
  id: string;
  receipt?: string;
  amount: number;
  currency: string;
  status?: string;
  notes?: Record<string, unknown>;
};

export type OrderPage = {
  items?: RazorpayOrder[];
};

export type OrderPageFetcher = (skip: number, count: number) => Promise<OrderPage>;

export async function findOrderByReceipt(
  fetchPage: OrderPageFetcher,
  expected: { receipt: string; amountPaise: number; ownerId: string; purpose?: string; receiptNote?: string; ownerNote?: string },
  options: { pageSize?: number; maxPages?: number } = {},
): Promise<RazorpayOrder | null> {
  const pageSize = options.pageSize ?? 100;
  const maxPages = options.maxPages ?? 5;

  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new RangeError('pageSize must be between 1 and 100');
  }
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 10) {
    throw new RangeError('maxPages must be between 1 and 10');
  }

  const matches: RazorpayOrder[] = [];
  let complete = false;

  for (let page = 0; page < maxPages; page += 1) {
    const response = await fetchPage(page * pageSize, pageSize);
    const items = Array.isArray(response?.items) ? response.items : [];

    for (const order of items) {
      if (order?.receipt !== expected.receipt) continue;
      if (
        order.amount !== expected.amountPaise ||
        order.currency !== 'INR' ||
        order.notes?.purpose !== (expected.purpose ?? 'nexora_subscription') ||
        order.notes?.[expected.receiptNote ?? 'subscription_order'] !== expected.receipt ||
        order.notes?.[expected.ownerNote ?? 'workspace_owner'] !== expected.ownerId
      ) {
        throw new Error('PROVIDER_ORDER_RECEIPT_CONFLICT');
      }
      matches.push(order);
    }

    if (items.length < pageSize) {
      complete = true;
      break;
    }
  }

  if (!complete) throw new Error('ORDER_RECONCILIATION_REQUIRED');
  if (matches.length > 1) throw new Error('MULTIPLE_PROVIDER_ORDERS_FOR_RECEIPT');
  return matches[0] ?? null;
}
