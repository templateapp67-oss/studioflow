import { buildSubscriptionPdf } from '../../supabase/functions/_shared/subscriptionPdf';

type Receipt = {
  payment_id: string;
  order_id: string | null;
  amount_paise: number;
  currency: string;
  paid_at: string | null;
  plan_key?: string;
  billing_period?: string;
  payment_method?: string | null;
  starts_at?: string;
  ends_at?: string;
  tax_invoice?: { status: string; invoice_number?: string | null };
};

type ReceiptCustomer = { name: string; email: string; mobile: string; workspace: string };

export function downloadSubscriptionReceipt(
  receipt: Receipt, mode: 'test' | 'live', customer?: ReceiptCustomer | null,
) {
  const isTest = mode === 'test';
  const lines = [
    isTest ? 'NEXORA SalonOS - Test payment receipt' : 'NEXORA SalonOS - Subscription payment receipt',
    'Payment reference: ' + receipt.payment_id,
    'Razorpay order: ' + receipt.order_id,
    'Amount paid: ' + receipt.currency + ' ' + (receipt.amount_paise / 100).toFixed(2),
    ...(receipt.paid_at ? ['Verified payment date: ' + receipt.paid_at] : []),
    ...(receipt.payment_method ? ['Payment method: ' + receipt.payment_method] : []),
    ...(receipt.plan_key ? ['Plan: ' + receipt.plan_key] : []),
    ...(receipt.billing_period ? ['Billing cycle: ' + (receipt.billing_period === 'annual' ? 'Annual' : '30 days')] : []),
    ...(receipt.starts_at ? ['Valid from: ' + receipt.starts_at] : []),
    ...(receipt.ends_at ? ['Valid until: ' + receipt.ends_at] : []),
    ...(customer?.name ? ['Account holder: ' + customer.name] : []),
    ...(customer?.workspace ? ['Workspace: ' + customer.workspace] : []),
    isTest ? 'Test Mode. No live subscription was activated.' : 'Payment verified by the NEXORA billing system.',
    'This payment receipt is not a tax invoice.',
    ...(!isTest && receipt.tax_invoice?.status === 'issued' && receipt.tax_invoice.invoice_number
      ? ['Separate tax invoice: ' + receipt.tax_invoice.invoice_number]
      : []),
  ];
  const bytes = buildSubscriptionPdf(lines.map(line => line.slice(0, 85)));
  const paymentId = receipt.payment_id.replace(/[^a-z0-9_-]/gi, '');
  const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `nexora-${mode}-receipt-${paymentId}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
