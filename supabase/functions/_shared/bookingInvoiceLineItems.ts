import { rupeesToPaise } from './bookingInvoiceTax.ts';

export type BookingInvoiceLineItem = {
  description: string;
  quantity: number;
  amount_paise: number;
};

export type BookingInvoiceLineItemsResult = {
  items: BookingInvoiceLineItem[];
  discountPaise: number;
};

/**
 * Resolve the service-price snapshot stored with the booking. The normal
 * StudioFlow booking RPC writes serviceItems at reservation time; this keeps
 * invoice itemization independent from later catalogue price edits.
 */
export function buildBookingInvoiceLineItems(
  payload: Record<string, any>,
  totalPaise: number,
): BookingInvoiceLineItemsResult {
  if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0) {
    throw new RangeError('totalPaise must be a positive safe integer');
  }

  const source = Array.isArray(payload.serviceItems) ? payload.serviceItems
    : Array.isArray(payload.lineItems) ? payload.lineItems
      : Array.isArray(payload.items) ? payload.items
        : Array.isArray(payload.services) ? payload.services : [];

  const items: BookingInvoiceLineItem[] = source.slice(0, 12).map((item: any) => {
    const quantityRaw = Number(item?.quantity ?? item?.qty ?? 1);
    const quantity = Number.isFinite(quantityRaw)
      ? Math.max(1, Math.min(20, Math.floor(quantityRaw)))
      : 1;
    const hasLineTotal = item?.total !== undefined || item?.amount !== undefined;
    const amountValue = item?.total ?? item?.amount ?? item?.price ?? item?.servicePrice ?? 0;
    const amountPaise = rupeesToPaise(amountValue) * (hasLineTotal ? 1 : quantity);
    return {
      description: String(item?.name ?? item?.serviceName ?? item?.title ?? item?.description ?? 'Salon service')
        .replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Salon service',
      quantity,
      amount_paise: amountPaise,
    };
  }).filter(item => item.amount_paise > 0);

  const sum = items.reduce((amount, item) => amount + item.amount_paise, 0);
  if (items.length) {
    if (sum > totalPaise) {
      const discountPaise = sum - totalPaise;
      const coupon = String(payload.couponCode || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40);
      return {
        items: [...items, {
          description: coupon ? 'Discount / coupon ' + coupon : 'Booking discount',
          quantity: 1,
          amount_paise: -discountPaise,
        }],
        discountPaise,
      };
    }
    if (sum < totalPaise) {
      return {
        items: [...items, {
          description: 'Additional booking charges / add-ons',
          quantity: 1,
          amount_paise: totalPaise - sum,
        }],
        discountPaise: 0,
      };
    }
    return { items, discountPaise: 0 };
  }

  const description = String(payload.serviceName ?? payload.service_name ?? 'Salon service')
    .replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || 'Salon service';
  return {
    items: [{ description, quantity: 1, amount_paise: totalPaise }],
    discountPaise: 0,
  };
}
