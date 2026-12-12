import { supabase } from './supabase';
import { loadRazorpay, paymentRequest } from './platformPayments';

export type ProductKind = 'package' | 'membership';
export type PurchaseChannel = 'venue' | 'online';
export type SalonProduct = {
  id: string; name: string; kind: ProductKind; price_paise: number; visits: number;
  validity_days: number; service_id: string; active: boolean;
};
export type SalonPurchase = {
  id: string; customer_id: string; owner_id: string; kind: ProductKind | 'credit'; name: string; amount_paise: number;
  remaining_paise: number; remaining_visits: number; service_id: string | null; channel: PurchaseChannel;
  status: 'pending' | 'paid' | 'cancelled' | 'refund_review'; environment: 'test' | 'live' | null;
  expires_at: string | null; created_at: string;
};
export type CommerceCatalogue = { selling: boolean; products: SalonProduct[] };
export const formatPaise = (paise: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2,
}).format(paise / 100);

export function purchasePaise(rupees: string) {
  const match = /^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(rupees.trim());
  const paise = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : 0;
  if (paise < 100 || paise > 2500000) throw new Error('Enter an amount from ₹1 to ₹25,000 with up to two decimal places.');
  return paise;
}

export async function salonCatalogue(slug: string): Promise<CommerceCatalogue> {
  const { data, error } = await supabase.rpc('studioflow_salon_catalogue', { p_slug: slug });
  if (error) throw error;
  return data ?? { selling: false, products: [] };
}

export async function mySalonPurchases(slug: string): Promise<SalonPurchase[]> {
  const { data, error } = await supabase.rpc('studioflow_my_salon_purchases', { p_slug: slug });
  if (error) throw error;
  return data ?? [];
}

export async function requestSalonPurchase(id: string, slug: string, product: SalonProduct | null, amount: number, channel: PurchaseChannel) {
  const { data, error } = await supabase.rpc('studioflow_request_salon_purchase', {
    p_id: id, p_slug: slug, p_product: product?.id ?? null, p_amount: amount, p_channel: channel,
  });
  if (error) throw error;
  return data as SalonPurchase;
}

export async function openSalonCheckout(purchase: SalonPurchase) {
  const order = await paymentRequest('salonPurchaseCreate', { purchaseId: purchase.id });
  if (order.paid) return order.mode;
  if (order.amount !== purchase.amount_paise || order.currency !== 'INR' || !/^order_[a-zA-Z0-9]+$/.test(order.orderId)
    || !['live', 'test'].includes(order.mode) || !order.keyId?.startsWith('rzp_' + order.mode + '_')) {
    throw new Error('The online checkout does not match this purchase.');
  }
  await loadRazorpay();
  return await new Promise<string>((resolve, reject) => {
    let verifying = false;
    const Razorpay = (globalThis as any).Razorpay;
    const checkout = new Razorpay({
      key: order.keyId, amount: order.amount, currency: order.currency, order_id: order.orderId,
      name: order.mode === 'test' ? 'Salon checkout (test)' : 'Salon checkout', description: purchase.name,
      handler: async (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
        verifying = true;
        try {
          const result = await paymentRequest('salonPurchaseVerify', {
            purchaseId: purchase.id, orderId: response.razorpay_order_id,
            paymentId: response.razorpay_payment_id, signature: response.razorpay_signature,
          });
          if (!result.paid) throw new Error('Payment is pending. Check status before retrying.');
          resolve(result.mode);
        } catch (error) { reject(error); }
      },
      modal: { ondismiss: () => { if (!verifying) reject(new Error('Checkout closed. Check status if you already paid.')); } },
    });
    checkout.on('payment.failed', () => reject(new Error('Payment failed. Check the purchase before retrying.')));
    checkout.open();
  });
}

export function eligiblePrepaidVisit(purchases: SalonPurchase[], services: string[], date: string) {
  return services.length === 1 && purchases.some(purchase =>
    purchase.status === 'paid' && purchase.environment !== 'test' && purchase.remaining_visits > 0
    && purchase.service_id === services[0] && !!purchase.expires_at
    && Date.parse(purchase.expires_at) > Date.parse(date + 'T23:59:59+05:30'),
  );
}

export function purchaseStatus(purchase: SalonPurchase) {
  if (purchase.status === 'refund_review') return 'Refund under review';
  if (purchase.status === 'pending') return purchase.channel === 'venue' ? 'Awaiting payment at salon' : 'Awaiting online payment';
  if (purchase.status === 'cancelled') return 'Cancelled';
  if (purchase.environment === 'test') return 'Test payment';
  if (purchase.expires_at && Date.parse(purchase.expires_at) <= Date.now()) return 'Expired';
  return purchase.kind === 'credit' ? formatPaise(purchase.remaining_paise) + ' remaining'
    : purchase.remaining_visits + ' visits remaining';
}
