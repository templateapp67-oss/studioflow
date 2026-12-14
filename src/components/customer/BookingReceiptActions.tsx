import React, { useState } from 'react';
import type { Appointment } from '../../types';
import { bookingReceipt, bookingRemainingDue, bookingPaidAmount, bookingTotalAmount, downloadBookingReceipt } from '../../lib/platformPayments';

export function BookingReceiptActions({ booking }: { booking: Appointment }) {
  const receipt = bookingReceipt(booking);
  const total = bookingTotalAmount(booking);
  const paid = bookingPaidAmount(booking);
  const balance = booking.status === 'cancelled' ? 0 : bookingRemainingDue(booking);
  const money = (value: number) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadError('');
    try { await downloadBookingReceipt(booking); }
    catch (error) { setDownloadError(error instanceof Error ? error.message : 'PDF receipt could not be prepared.'); }
    finally { setDownloading(false); }
  };

  return (
    <section aria-label="Booking receipt" className="rounded-xl border border-slate-200 bg-white p-4 text-slate-900">
      <dl className="mb-4 space-y-2 text-sm">
        <div><dt className="font-semibold">Booking ID</dt><dd className="break-all">{booking.id}</dd></div>
        <div><dt className="font-semibold">Status</dt><dd>{booking.status}</dd></div>
        <div><dt className="font-semibold">Service</dt><dd>{booking.serviceName}</dd></div>
        <div><dt className="font-semibold">Appointment</dt><dd>{booking.date} · {booking.time} IST</dd></div>
        <div><dt className="font-semibold">Total Amount</dt><dd>{money(total)}</dd></div>
        <div><dt className="font-semibold">Amount Paid</dt><dd>{money(paid)}</dd></div>
        <div><dt className="font-semibold">Balance Due at Salon</dt><dd>{money(balance)}</dd></div>
        {booking.paymentId && <div><dt className="font-semibold">Transaction ID</dt><dd className="break-all">{booking.paymentId}</dd></div>}
      </dl>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button type="button" className="underline" disabled={downloading} onClick={() => void handleDownload()}>{downloading ? 'Preparing PDF…' : 'Download receipt (PDF)'}</button>
        {receipt.whatsappUrl && <a className="underline" href={receipt.whatsappUrl} target="_blank" rel="noopener noreferrer">Send receipt on WhatsApp</a>}
      </div>
      {downloadError && <p role="alert" className="mt-2 text-xs text-red-700">{downloadError}</p>}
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
