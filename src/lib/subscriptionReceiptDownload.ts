import { buildSubscriptionPdf } from '../../supabase/functions/_shared/subscriptionPdf';

type Receipt = {
  payment_id: string;
  order_id: string | null;
  amount_paise: number;
  currency: string;
  paid_at: string | null;
  plan_key?: string;
  billing_period?: string;
  plan_version?: number;
  payment_method?: string | null;
  starts_at?: string;
  ends_at?: string;
  entitlements?: { features?: Record<string, unknown> };
  tax_invoice?: { status: string; invoice_number?: string | null };
};

type ReceiptCustomer = { name: string; email: string; mobile: string; workspace: string };

function humanize(value: string): string {
  return value.replaceAll(/[-_]+/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
}

function formatReceiptDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
  }).format(date) + ' IST';
}

function formatInr(paise: number): string {
  const amount = Number.isSafeInteger(paise) && paise >= 0 ? paise / 100 : 0;
  return `INR ${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)}`;
}

function formatPaymentMethod(value: string): string {
  const labels: Record<string, string> = {
    upi: 'UPI', card: 'Card', netbanking: 'Net Banking', wallet: 'Wallet',
    emi: 'EMI', paylater: 'Pay Later', bank_transfer: 'Bank Transfer', nach: 'NACH',
  };
  return labels[value.toLowerCase()] ?? humanize(value);
}

function customerLine(label: string, value: string | undefined): string | null {
  if (!value?.trim()) return null;
  // The bundled PDF font is ASCII-only. Do not silently corrupt a customer's
  // name/workspace or let a Unicode value abort the receipt download.
  return /^[\x20-\x7e]*$/.test(value)
    ? `${label}: ${value.trim()}`
    : `${label}: [not rendered: this PDF font does not support Unicode]`;
}

export function buildSubscriptionReceiptLines(
  receipt: Receipt,
  mode: 'test' | 'live',
  customer?: ReceiptCustomer | null,
): string[] {
  const isTest = mode === 'test';
  const cycle = receipt.billing_period === 'annual'
    ? 'Annual'
    : receipt.billing_period === 'days_30' ? '30-day' : receipt.billing_period ? humanize(receipt.billing_period) : null;
  const includedFeatures = Object.entries(receipt.entitlements?.features ?? {})
    .filter(([, enabled]) => enabled === true || enabled === 'included')
    .map(([feature]) => humanize(feature));
  return [
    isTest ? 'NEXORA SalonOS - Test payment receipt' : 'NEXORA SalonOS - Subscription payment receipt',
    `Payment reference: ${receipt.payment_id}`,
    ...(receipt.order_id ? [`Razorpay order ID: ${receipt.order_id}`] : []),
    `Amount paid: ${formatInr(receipt.amount_paise)}`,
    ...(receipt.paid_at ? [`Payment date: ${formatReceiptDate(receipt.paid_at) || 'Date unavailable'}`] : []),
    ...(receipt.payment_method ? [`Payment method: ${formatPaymentMethod(receipt.payment_method)}`] : []),
    ...(receipt.plan_key ? [`Plan: ${humanize(receipt.plan_key)}${cycle ? ` - ${cycle}` : ''}`] : []),
    ...(Number.isSafeInteger(receipt.plan_version) && Number(receipt.plan_version) > 0 ? [`Purchased plan version: ${receipt.plan_version}`] : []),
    ...(receipt.starts_at ? [`Valid from: ${formatReceiptDate(receipt.starts_at) || 'Date unavailable'}`] : []),
    ...(receipt.ends_at ? [`Valid until: ${formatReceiptDate(receipt.ends_at) || 'Date unavailable'}`] : []),
    ...[customerLine('Account holder', customer?.name), customerLine('Account email', customer?.email),
      customerLine('Mobile', customer?.mobile), customerLine('Workspace', customer?.workspace)]
      .filter((line): line is string => line !== null),
    ...(includedFeatures.length ? ['Purchased features:', ...includedFeatures.map(feature => `- ${feature}`)] : []),
    isTest ? 'Test Mode. No live subscription was activated.' : 'Payment verified by the NEXORA billing system.',
    'This payment receipt is not a tax invoice.',
    ...(!isTest && receipt.tax_invoice?.status === 'issued' && receipt.tax_invoice.invoice_number
      ? [`Separate tax invoice: ${receipt.tax_invoice.invoice_number}`]
      : []),
  ];
}

export function downloadSubscriptionReceipt(
  receipt: Receipt,
  mode: 'test' | 'live',
  customer?: ReceiptCustomer | null,
) {
  const lines = buildSubscriptionReceiptLines(receipt, mode, customer);
  const bytes = buildSubscriptionPdf(lines);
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
