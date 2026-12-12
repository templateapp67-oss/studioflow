import { findOrderByReceipt } from '../_shared/razorpayOrderRecovery.ts';
import { signatureMatches } from './payment-security.ts';

export type SalonOnlineMode = 'test' | 'live';
type Client = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: any }> };
type Provider = (path: string, options?: RequestInit) => Promise<any>;
type Reply = (body: unknown, status?: number) => Response;
type Checkout = { id: string; status: string; amount: number; name: string; receipt: string; recipient: string; orderId: string | null; claimed: boolean };
const PURPOSE = 'studioflow_salon_purchase';
const orderIdPattern = /^order_[a-zA-Z0-9]+$/;
const paymentIdPattern = /^pay_[a-zA-Z0-9]+$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function captureSalonPurchase(
  service: Client, provider: Provider, mode: SalonOnlineMode, orderId: string, paymentId: string, acknowledgeRefund = false,
) {
  if (!orderIdPattern.test(orderId) || !paymentIdPattern.test(paymentId)) throw new Error('Invalid purchase payment reference.');
  const payment = await provider('payments/' + encodeURIComponent(paymentId));
  if (payment.id !== paymentId || payment.order_id !== orderId || !Number.isSafeInteger(payment.amount)
      || payment.status !== 'captured' || payment.currency !== 'INR') {
    throw new Error('The provider has not verified a captured payment for this order.');
  }
  if (Number(payment.amount_refunded || 0) > 0) {
    const held = await holdRefundedSalonPurchase(service, orderId, paymentId);
    if (held && acknowledgeRefund) return true;
    throw new Error('A refunded purchase needs review.');
  }
  const { data, error } = await service.rpc('studioflow_capture_salon_online_payment', {
    p_order: orderId, p_payment: paymentId, p_amount: payment.amount, p_currency: payment.currency, p_mode: mode,
  });
  if (error) throw new Error('The payment could not be applied to the purchase.');
  return data === true;
}

export async function holdRefundedSalonPurchase(service: Client, orderId: string, paymentId: string) {
  const { data, error } = await service.rpc('studioflow_mark_salon_purchase_refund', { p_order: orderId, p_payment: paymentId });
  if (error) throw new Error('Refund review could not be recorded.');
  return data === true;
}

export async function handleSalonCommerceCheckout(
  service: Client, provider: Provider, mode: SalonOnlineMode | null, key: string, secret: string, customer: string,
  body: Record<string, unknown>, respond: Reply,
) {
  if (body.action === 'salonPurchaseStatus') {
    if (!mode || typeof body.slug !== 'string') return respond({ online: false });
    const { data, error } = await service.rpc('studioflow_can_checkout_salon_online', { p_slug: body.slug, p_mode: mode });
    if (error) return respond({ error: 'Salon checkout status is unavailable.' }, 503);
    return respond({ online: data === true, mode });
  }
  if (!mode) return respond({ error: 'Online shopping is unavailable for this salon.' }, 409);
  if (typeof body.purchaseId !== 'string' || !uuidPattern.test(body.purchaseId)) return respond({ error: 'Purchase reference required.' }, 400);
  const { data, error } = await service.rpc('studioflow_salon_online_order', {
    p_id: body.purchaseId, p_customer: customer, p_mode: mode, p_create: body.action === 'salonPurchaseCreate',
  });
  if (error) return respond({ error: 'Online checkout could not start. Check the purchase status or pay at the salon.' }, 409);
  if (!data) return respond({ error: 'Online purchase unavailable.' }, 404);
  const order = data as Checkout;
  if (order.status === 'paid') return respond({ paid: true, mode });
  if (order.status !== 'pending') return respond({ error: 'This purchase is closed or under review.' }, 409);

  if (body.action === 'salonPurchaseCreate') {
    let orderId = order.orderId;
    if (!orderId) {
      const notes = { purpose: PURPOSE, purchase_receipt: order.receipt, settlement_account: order.recipient };
      const detail = order.claimed
        ? await provider('orders', { method: 'POST', body: JSON.stringify({
          amount: order.amount, currency: 'INR', receipt: order.receipt, payment_capture: 1,
          transfers: [{ account: order.recipient, amount: order.amount, currency: 'INR' }], notes,
        }) })
        : await findOrderByReceipt((skip, count) => provider(
          'orders?' + new URLSearchParams({ receipt: order.receipt, skip: String(skip), count: String(count) }),
        ), {
          receipt: order.receipt, amountPaise: order.amount, ownerId: order.recipient, purpose: PURPOSE,
          receiptNote: 'purchase_receipt', ownerNote: 'settlement_account',
        });
      if (!detail) return respond({ error: 'The gateway order is being checked. Retry status shortly.' }, 409);
      if (!orderIdPattern.test(detail.id) || detail.amount !== order.amount || detail.currency !== 'INR'
          || detail.receipt !== order.receipt || detail.notes?.purpose !== PURPOSE
          || detail.notes?.settlement_account !== order.recipient) throw new Error('Invalid salon gateway order.');
      const binding = await service.rpc('studioflow_bind_salon_online_order', {
        p_id: order.id, p_order: detail.id, p_receipt: order.receipt, p_amount: order.amount, p_mode: mode,
      });
      if (binding.error || binding.data !== detail.id) throw new Error('Salon gateway order could not be saved.');
      orderId = detail.id;
    }
    return respond({ orderId, keyId: key, amount: order.amount, currency: 'INR', name: order.name, mode });
  }

  if (!order.orderId) return respond({ error: 'Open checkout to continue the purchase.' }, 409);
  let paymentId: string;
  if (body.action === 'salonPurchaseVerify') {
    if (body.orderId !== order.orderId || typeof body.paymentId !== 'string' || !paymentIdPattern.test(body.paymentId)
      || typeof body.signature !== 'string' || !await signatureMatches(secret, order.orderId + '|' + body.paymentId, body.signature)) {
      return respond({ error: 'Invalid payment signature.' }, 400);
    }
    paymentId = body.paymentId;
  } else {
    const payments = await provider('orders/' + encodeURIComponent(order.orderId) + '/payments');
    const captured = Array.isArray(payments.items) ? payments.items.find((p: any) => p.status === 'captured') : null;
    if (!captured) return respond({ error: 'Payment is pending. Retry checking its status.' }, 409);
    paymentId = captured.id;
  }
  if (!await captureSalonPurchase(service, provider, mode, order.orderId, paymentId)) {
    throw new Error('Salon purchase order could not be found.');
  }
  return respond({ paid: true, mode });
}
