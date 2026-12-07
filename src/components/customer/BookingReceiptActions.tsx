import React,{useState} from 'react';
import type { Appointment } from '../../types';
import { bookingReceipt, bookingRemainingAmount, downloadBookingReceipt } from '../../lib/platformPayments';

type IdentifierProps={bookingReference?:string|null;slotPassCode?:string|null;status:string;slotRevision?:number|null;className?:string};

async function copyText(value:string):Promise<boolean>{
  try{
    if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(value);return true;}
    const field=document.createElement('textarea');field.value=value;field.setAttribute('readonly','');field.style.position='fixed';field.style.opacity='0';document.body.appendChild(field);field.select();
    const copied=document.execCommand('copy');field.remove();return copied;
  }catch{return false;}
}

/** Customer-safe display for identifiers; a pass is never exposed before confirmation. */
export function BookingIdentifiers({bookingReference,slotPassCode,status,slotRevision,className=''}:IdentifierProps){
  const [copied,setCopied]=useState('');
  const confirmed=status==='confirmed';
  const copy=async(label:string,value:string)=>{
    const ok=await copyText(value);
    setCopied(ok?`${label} copied`:`Could not copy ${label.toLowerCase()}`);
    window.setTimeout(()=>setCopied(''),2200);
  };
  return <section aria-label="Booking identifiers" className={`space-y-2 ${className}`}>
    {bookingReference&&<div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2.5 text-slate-900">
      <div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-800">Booking reference</p><p className="break-all font-mono text-base font-bold tracking-wider">{bookingReference}</p></div>
      <button type="button" className="shrink-0 rounded-md border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" aria-label="Copy booking reference" onClick={()=>void copy('Booking reference',bookingReference)}>Copy</button>
    </div>}
    {confirmed&&slotPassCode&&<div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3 text-slate-900">
      <div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">Your slot pass code</p><p className="break-all font-mono text-xl font-extrabold tracking-[0.16em] text-emerald-950">{slotPassCode}</p><p className="mt-1 text-xs text-emerald-800">Show this pass at the salon for your confirmed reservation.</p></div>
      <button type="button" className="shrink-0 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700" aria-label="Copy slot pass code" onClick={()=>void copy('Slot pass code',slotPassCode)}>Copy code</button>
    </div>}
    {status==='cancelled'&&<p role="status" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">Booking cancelled · any previously issued slot pass is no longer valid.</p>}
    {confirmed&&!slotPassCode&&<p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">Your booking is confirmed. The slot pass is not available yet; refresh My Bookings shortly.</p>}
    {status==='pending'&&<p className="text-xs text-slate-600">Slot pass appears here after your booking is confirmed.</p>}
    {confirmed&&slotRevision!=null&&slotRevision>1&&<p role="status" className="text-xs font-medium text-indigo-700">Appointment rescheduled · this is the active pass for the updated slot.</p>}
    {copied&&<p role="status" aria-live="polite" className="text-xs font-medium text-emerald-800">{copied}</p>}
  </section>;
}

export function BookingReceiptActions({ booking }: { booking: Appointment }) {
  const receipt = bookingReceipt(booking);
  const total = Math.max(0, Number(booking.totalAmount ?? booking.servicePrice ?? 0));
  const paid = Math.max(0, Number(booking.advancePaid ?? booking.paidAmount ?? booking.amountPaid ?? 0));
  const balance = booking.remainingAmount !== undefined && Number.isFinite(Number(booking.remainingAmount))
    ? Math.max(0, Number(booking.remainingAmount))
    : bookingRemainingAmount(total, paid);
  const money = (value: number) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const bookingReference=booking.bookingReference??booking.booking_reference;
  const slotPassCode=booking.status==='confirmed'?(booking.slotPassCode??booking.slot_pass_code):undefined;

  return (
    <section aria-label="Booking receipt" className="rounded-xl border border-slate-200 bg-white p-4 text-slate-900">
      <BookingIdentifiers bookingReference={bookingReference} slotPassCode={slotPassCode} status={booking.status} slotRevision={(booking as Appointment & {slot_revision?:number}).slot_revision}/>
      <dl className="mb-4 mt-4 space-y-2 text-sm">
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
