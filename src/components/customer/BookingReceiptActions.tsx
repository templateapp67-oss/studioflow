import React from 'react';
import type { Appointment } from '../../types';
import { bookingReceipt, bookingRemainingAmount, downloadBookingReceipt } from '../../lib/platformPayments';

export function BookingReceiptActions({ booking }: { booking: Appointment }) {
  const receipt = bookingReceipt(booking);
  const total = Math.max(0, Number(booking.totalAmount ?? booking.servicePrice ?? 0));
  const paid = Math.max(0, Number(booking.advancePaid ?? booking.paidAmount ?? booking.amountPaid ?? 0));
  const balance = booking.remainingAmount !== undefined && Number.isFinite(Number(booking.remainingAmount))
    ? Math.max(0, Number(booking.remainingAmount))
    : bookingRemainingAmount(total, paid);
  const money = (value: number) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

  return (
    <section aria-label="Booking receipt" className="rounded-xl border border-slate-200 bg-white p-4 text-slate-900">
      <dl className="mb-4 space-y-2 text-sm">
        {booking.bookingReference && <div><dt className="font-semibold">Booking reference</dt><dd>{booking.bookingReference}</dd></div>}
        {booking.status === 'confirmed' && booking.slotPassCode && <div><dt className="font-semibold">Slot pass</dt><dd>{booking.slotPassCode}</dd></div>}
        <div><dt className="font-semibold">Booking ID</dt><dd className="break-all">{booking.id}</dd></div>
        <div><dt className="font-semibold">Service</dt><dd>{booking.serviceName}</dd></div>
        <div><dt className="font-semibold">Appointment</dt><dd>{booking.date} · {booking.time} IST</dd></div>
        <div><dt className="font-semibold">Total Amount</dt><dd>{money(total)}</dd></div>
        <div><dt className="font-semibold">25% Advance Paid</dt><dd>{money(paid)}</dd></div>
        <div><dt className="font-semibold">Balance Due at Salon</dt><dd>{money(balance)}</dd></div>
        {booking.paymentId && <div><dt className="font-semibold">Transaction ID</dt><dd className="break-all">{booking.paymentId}</dd></div>}
      </dl>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button type="button" className="underline" onClick={() => downloadBookingReceipt(booking)}>Download receipt</button>
        {receipt.whatsappUrl && <a className="underline" href={receipt.whatsappUrl} target="_blank" rel="noopener noreferrer">Send receipt on WhatsApp</a>}
      </div>
    </section>
  );
}

export function BookingPaymentOptions({ method, onChange, venue, locked, onlineAvailable = true, onlineMessage }: {
  method: 'online' | 'venue';
  onChange: (method: 'online' | 'venue') => void;
  venue: boolean;
  locked: boolean;
  onlineAvailable?: boolean;
  onlineMessage?: string;
}) {
  return (
    <fieldset disabled={locked} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-900">
      <legend className="px-1 font-semibold">Payment options</legend>
      <label className={`flex items-start gap-2 ${onlineAvailable ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}>
        <input
          type="radio"
          checked={method === 'online'}
          disabled={!onlineAvailable}
          onChange={() => onChange('online')}
          aria-describedby={!onlineAvailable ? 'razorpay-unavailable-reason' : undefined}
        />
        <span>
          <span className="block">Online payment · UPI, cards or netbanking via Razorpay</span>
          <span className="mt-0.5 block text-xs text-slate-600">Pay 25% advance now to confirm your slot · Remaining 75% balance due at salon</span>
          {!onlineAvailable && onlineMessage && (
            <span id="razorpay-unavailable-reason" role="status" className="mt-1 block text-xs font-medium text-amber-800">
              {onlineMessage}
            </span>
          )}
        </span>
      </label>
      {venue && <label className="flex cursor-pointer items-center gap-2">
        <input type="radio" checked={method === 'venue'} onChange={() => onChange('venue')} />
        <span>Pay at Venue</span>
      </label>}
    </fieldset>
  );
}
