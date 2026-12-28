import {supabase} from './supabase';
import type { Appointment } from '../types';
import { createRazorpayCheckoutAdapter } from '../contracts/razorpay-checkout.contract';

type Order = {
  keyId: string;
  orderId: string;
  amount: number;
  totalAmountPaise?: number;
  remainingAmountPaise?: number;
  depositPercent?: number;
  currency: string;
  bookingId: string;
};

let sdk: Promise<void> | undefined;
function loadRazorpay() {
  if ((globalThis as any).Razorpay) return Promise.resolve();
  if (sdk) return sdk;
  sdk = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    const timer = setTimeout(() => {
      script.remove();
      sdk = undefined;
      reject(new Error('Payment checkout did not load. Check your connection and retry.'));
    }, 15000);
    script.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      clearTimeout(timer);
      script.remove();
      sdk = undefined;
      reject(new Error('Payment checkout is unavailable. Check your connection and retry.'));
    };
    document.head.appendChild(script);
  });
  return sdk;
}

export function bookingAdvancePaise(totalRupees: unknown): number {
  const parsed = typeof totalRupees === 'string' && totalRupees.trim() !== ''
    ? Number(totalRupees.trim().replace(/,/g, ''))
    : Number(totalRupees);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  const [whole, fraction = ''] = parsed
    .toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 })
    .split('.');
  const scale = 10n ** BigInt(fraction.length);
  const numerator = (BigInt(whole) * scale + BigInt(fraction || '0')) * 100n;
  const denominator = 4n * scale;
  return Number((numerator + denominator - 1n) / denominator);
}

export function bookingAdvanceAmount(totalRupees: unknown): number {
  return bookingAdvancePaise(totalRupees) / 100;
}

export function bookingRemainingAmount(totalRupees: unknown, paidRupees?: unknown): number {
  const totalPaise = Math.max(0, Math.round((Number(totalRupees) || 0) * 100));
  const paidPaise = paidRupees !== undefined
    ? Math.max(0, Math.round((Number(paidRupees) || 0) * 100))
    : bookingAdvancePaise(totalRupees);
  return Math.max(0, totalPaise - paidPaise) / 100;
}

export function bookingTotalAmount(booking: any): number {
  const raw = booking?.total_amount ?? booking?.totalAmount ?? booking?.payload?.totalAmount ?? booking?.servicePrice ?? booking?.payload?.servicePrice ?? 0;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.round(n * 100) / 100) : 0;
}

export function bookingPaidAmount(booking: any): number {
  const raw = booking?.paid_amount ?? booking?.paidAmount ?? booking?.payload?.paidAmount ?? booking?.amountPaid ?? booking?.payload?.amountPaid ?? 0;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.round(n * 100) / 100) : 0;
}

export function bookingRemainingDue(booking: any): number {
  const explicit = booking?.remaining_amount ?? booking?.remainingAmount ?? booking?.payload?.remainingAmount;
  if (explicit !== undefined && explicit !== null && explicit !== '' && Number.isFinite(Number(explicit))) {
    return Math.max(0, Math.round(Number(explicit) * 100) / 100);
  }
  return bookingRemainingAmount(bookingTotalAmount(booking), bookingPaidAmount(booking));
}

export function isPartialAdvancePaid(booking: any): boolean {
  if (!booking || booking?.demo || booking?.payload?.demo) return false;
  const status = String(booking?.status ?? booking?.payload?.status ?? '');
  if (status === 'cancelled') return false;
  const due = bookingRemainingDue(booking);
  if (due <= 0) return false;
  const recordStatus = String(
    booking?.payment_status ??
    booking?.paymentRecordStatus ??
    booking?.payload?.paymentRecordStatus ??
    booking?.paymentStatus ??
    booking?.payload?.paymentStatus ??
    '',
  );
  if (recordStatus === 'paid_full' || recordStatus === 'cancelled') return false;
  return recordStatus === 'partial_paid' || recordStatus === 'paid_deposit' || bookingPaidAmount(booking) > 0;
}

export function partialAdvanceBadgeText(remainingAmount: unknown): string {
  const formatted = Math.max(0, Number(remainingAmount) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return `25% Advance Paid • ₹${formatted} Due at Salon`;
}

export async function collectBookingBalance(
  bookingId: string,
  method: 'cash' | 'upi' | 'card' = 'cash',
  amount?: number,
): Promise<Appointment> {
  const { data, error } = await supabase.rpc('studioflow_collect_balance', {
    p_id: bookingId,
    p_method: method,
    p_amount: amount ?? null,
  });
  if (error) throw new Error(error.message || 'Could not mark the remaining salon balance as paid.');
  return data as Appointment;
}

export async function paymentRequest(action: string, data: Record<string, unknown> = {}) {
  const { data: result, error } = await supabase.functions.invoke('studioflow-payments', { body: { action, ...data } });
  if (error) {
    let message = error.message;
    try {
      message = (await (error as any).context?.json())?.error || message;
    } catch {}
    throw new Error(message || 'Payment service is unavailable');
  }
  if (result?.error) throw new Error(result.error);
  return result;
}

export type WebPaymentMethod = 'online' | 'venue';
export type WebCheckoutStatus = {
  online: boolean;
  venue: boolean;
  mode: string;
  onlineReason?: 'available' | 'credentials_missing' | 'mode_mismatch' | 'invalid_mode';
  onlineMessage?: string;
};

export const bookingEmailValid = (email: string) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export const bookingMobileValid = (phone: string) => /^(91)?[6-9]\d{9}$/.test(phone.replace(/\D/g, ''));

export async function webCheckoutStatus(): Promise<WebCheckoutStatus> {
  const { data, error } = await supabase.functions.invoke('studioflow-payments', { method: 'GET' });
  if (error || !data?.webCheckout) throw new Error('Booking checkout is temporarily unavailable. Please retry.');
  return data.webCheckout as WebCheckoutStatus;
}

export async function prepareWebCheckout(bookingId: string, email: string, method: WebPaymentMethod, whatsapp: boolean): Promise<Appointment> {
  const result = await paymentRequest('prepareWebCheckout', { bookingId, email: email.trim(), method, whatsapp });
  return result.booking;
}

/** Save separate, booking-specific consent for the optional one-hour WhatsApp reminder. */
export async function saveBookingWhatsAppReminderPreference(bookingId: string, optIn: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('studioflow_save_booking_whatsapp_reminder_preference', {
    p_booking: bookingId,
    p_opt_in: optIn,
  });
  if (error) throw new Error(error.message || 'Could not save the optional WhatsApp reminder preference.');
  return data === true;
}

export async function saveBookingReceiptPreferences(bookingId: string, email: string, whatsapp: boolean): Promise<void> {
  const { error } = await supabase.rpc('studioflow_save_booking_receipt_preferences', {
    p_booking: bookingId,
    p_email: email.trim() || null,
    p_whatsapp: whatsapp,
  });
  if (error) throw new Error(error.message || 'Could not save your receipt preferences. Please retry.');
}

export function bookingReceipt(booking: Appointment) {
  const money = (value: number) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const total = bookingTotalAmount(booking);
  const refundedPaise = Math.max(0, Number(booking.refundedAmountPaise ?? 0));
  // Once a refund is processed the net paid fields are authoritative; the gross
  // advancePaid record must not present refunded money as still collected.
  const paid = Math.max(0, Number(refundedPaise > 0
    ? (booking.paidAmount ?? booking.amountPaid ?? 0)
    : (booking.paidAmount ?? booking.amountPaid ?? booking.advancePaid ?? 0)));
  const balance = booking.status === 'cancelled' ? 0
    : booking.remainingAmount !== undefined && Number.isFinite(Number(booking.remainingAmount))
      ? Math.max(0, Number(booking.remainingAmount))
      : bookingRemainingAmount(total, paid);
  const text = [
    `Nexora booking receipt — ${booking.status || 'status unavailable'}`,
    `Booking ID: ${booking.id}`,
    `Service: ${booking.serviceName}`,
    `Appointment: ${booking.date} ${booking.time} IST`,
    `Total Amount: ${money(total)}`,
    `Amount Paid: ${money(paid)}`,
    ...(refundedPaise > 0 ? [`Refunded to Original Method: ${money(refundedPaise / 100)}`] : []),
    `Balance Due at Salon: ${money(balance)}`,
    booking.paymentId ? `Transaction ID: ${booking.paymentId}` : `Pay at Salon: ${money(balance)}`,
  ].join('\n');
  const phone = String(booking.clientPhone || '').replace(/\D/g, '');
  return { text, whatsappUrl: bookingMobileValid(phone) ? `https://wa.me/91${phone.slice(-10)}?text=${encodeURIComponent(text)}` : '' };
}

export async function downloadBookingReceipt(booking: Appointment) {
  const { downloadAppointmentReceiptPdf } = await import('./bookingReceiptPdf');
  return downloadAppointmentReceiptPdf(booking);
}

async function startBookingDepositCheckout(booking: Appointment): Promise<Appointment> {
  if (Number(booking.servicePrice) === 0 && booking.status === 'confirmed') return booking;
  const created = await paymentRequest('create', { bookingId: booking.id });
  if (created?.refund_required) {
    throw new Error(
      created.refunded
        ? 'This reservation expired. The captured advance was refunded automatically to the original payment method.'
        : 'Payment was captured after the reservation hold expired. A refund is being processed; do not pay again.',
    );
  }
  // The server checks the existing provider order before it returns a checkout
  // payload. Re-read the owner-authorized canonical booking instead of opening
  // Razorpay again when that same booking already has a verified capture.
  if (created?.alreadyPaid === true) return reconcileBookingPayment(booking.id);
  const order: Order = created;
  const publicKey = import.meta.env?.VITE_RAZORPAY_KEY_ID?.trim();
  if (publicKey && order.keyId !== publicKey) throw new Error('Razorpay checkout key does not match this environment.');
  const expectedAdvancePaise = bookingAdvancePaise(booking.servicePrice);
  if (expectedAdvancePaise > 0 && Number(order.amount) !== expectedAdvancePaise) {
    throw new Error('Payment order amount does not match the 25% advance deposit.');
  }
  await loadRazorpay();
  const total = Math.max(0, Number(booking.servicePrice || 0));
  const advanceAmt = Number(order.amount) / 100;
  const balanceAmt = bookingRemainingAmount(total, advanceAmt);
  const description = total > 0
    ? `25% Advance Deposit (₹${advanceAmt.toLocaleString('en-IN', { maximumFractionDigits: 2 })} of ₹${total.toLocaleString('en-IN', { maximumFractionDigits: 2 })} · Balance ₹${balanceAmt.toLocaleString('en-IN', { maximumFractionDigits: 2 })} at salon)`
    : '25% Appointment Advance Deposit';
  return new Promise((resolve, reject) => {
    let verifying = false;
    const checkout = new (globalThis as any).Razorpay({
      key: order.keyId,
      amount: order.amount,
      currency: order.currency,
      order_id: order.orderId,
      name: 'Salon booking',
      description,
      notes: {
        booking_id: booking.id,
        total_amount: String(total),
        advance_amount: String(advanceAmt),
        remaining_balance: String(balanceAmt),
      },
      prefill: { name: booking.clientName, contact: booking.clientPhone, email: booking.clientEmail },
      handler: async (response: any) => {
        verifying = true;
        try {
          const result = await paymentRequest('verify', {
            bookingId: booking.id,
            orderId: response.razorpay_order_id,
            paymentId: response.razorpay_payment_id,
            signature: response.razorpay_signature,
          });
          if (result.booking?.refund_required || result.refund_required) {
            throw new Error(
              result.refunded
                ? 'This reservation expired. The captured advance was refunded automatically to the original payment method.'
                : 'Payment received after the reservation expired. A refund has been requested; check your original payment method shortly.',
            );
          }
          resolve(result.booking);
        } catch (error) {
          reject(error);
        }
      },
      modal: {
        ondismiss: () => {
          if (!verifying) reject(new Error('Checkout closed. Your slot is held for up to 15 minutes. Retry payment or check payment status.'));
        },
      },
    });
    checkout.on('payment.failed', () => {
      verifying = true;
      checkout.close?.();
      reject(new Error('Payment failed. Retry checkout or check payment status before paying again.'));
    });
    checkout.open();
  });
}

export async function reconcileBookingPayment(id: string): Promise<Appointment> {
  const result = await paymentRequest('reconcile', { bookingId: id });
  if (result.booking?.refund_required || result.refund_required) {
    throw new Error(
      result.refunded
        ? 'This reservation expired. The captured advance was refunded automatically.'
        : 'Payment after expiry is being refunded to the original method. Do not pay again.',
    );
  }
  return result.booking;
}

const razorpayCheckoutAdapter = createRazorpayCheckoutAdapter<Appointment, Appointment>({
  getAttemptKey: booking => booking.id,
  start: startBookingDepositCheckout,
  shouldReconcile: error => {
    const candidate = error && typeof error === "object"
      ? error as { name?: unknown; message?: unknown }
      : {};
    const name = typeof candidate.name === "string" ? candidate.name : "";
    const message = typeof candidate.message === "string" ? candidate.message : String(error ?? "");
    return name === "AbortError" || name === "TimeoutError" ||
      /failed to fetch|network request failed|fetch failed|network error|networkerror|timed?\s?out|connection reset|socket hang up|load failed/i.test(message);
  },
  reconcile: async booking => {
    try {
      const latest = await reconcileBookingPayment(booking.id);
      const status = String((latest as any).payment_status ?? (latest as any).paymentStatus ?? (latest as any).payload?.paymentStatus ?? "");
      const paymentId = String((latest as any).paymentId ?? (latest as any).payment_id ?? (latest as any).payload?.paymentId ?? "");
      const paidAmount = bookingPaidAmount(latest);
      return latest.status === "confirmed" && (Boolean(paymentId) || paidAmount > 0 || ["partial_paid", "paid_deposit", "paid_full"].includes(status))
        ? latest : null;
    } catch {
      return null;
    }
  },
});

/** Reuses a server-reconciled capture after a lost checkout response. */
export function payBookingDeposit(booking: Appointment): Promise<Appointment> {
  return razorpayCheckoutAdapter.checkout(booking);
}

export async function refundBookingPayment(id: string) {
  return paymentRequest('refundBooking', { bookingId: id });
}
