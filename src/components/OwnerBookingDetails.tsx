import React,{useState} from 'react';
import type {Appointment} from '../types';
import {bookingRemainingDue} from '../lib/platformPayments';
import {supabase} from '../lib/supabase';

const money=(value:unknown)=>'₹'+Number(value||0).toLocaleString('en-IN',{maximumFractionDigits:2});
const ist=(value?:string)=>{if(!value)return 'Unavailable';const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST':'Unavailable';};

type Verification={
  verified?:boolean;reason?:string;retryAfterSeconds?:number;reference?:string;revision?:number;
  customerName?:string;services?:string;staff?:string;branch?:string;startsAt?:string;endsAt?:string;
  paid?:number;due?:number;message?:string;
};

/** Read-only owner arrival verification. It never completes or charges a booking. */
export function OwnerBookingDetails({appointment,ownerId}:{appointment:Appointment;ownerId?:string}){
  const [pass,setPass]=useState('');
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<Verification|null>(null);
  const [error,setError]=useState('');
  const due=bookingRemainingDue(appointment);
  const active=appointment.status==='confirmed'&&Boolean(appointment.slotPassCode)
    &&Boolean(appointment.endsAt)&&Date.parse(appointment.endsAt||'')>Date.now();
  const verify=async()=>{
    if(!ownerId){setError('Owner session unavailable. Sign in again.');return;}
    if(!pass.trim()){setError('Enter or scan the customer slot pass.');return;}
    setBusy(true);setError('');setResult(null);
    try{
      const {data,error}=await supabase.rpc('studioflow_owner_verify_slot_pass',{
        p_owner:ownerId,p_pass:pass.trim(),p_booking:appointment.id,p_revision:appointment.slotRevision||1,
      });
      if(error)throw error;
      setResult(data as Verification);
    }catch(err){setError(err instanceof Error?err.message:'Could not verify this pass. Try again.');}
    finally{setBusy(false);}
  };
  return <details className="mt-2 text-left">
    <summary className="cursor-pointer text-[11px] font-semibold text-indigo-700">Details &amp; slot pass</summary>
    <div className="mt-2 space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-700">
      <p><strong>Customer:</strong> {appointment.clientName||'Not provided'} · {appointment.clientPhone||'No phone'}</p>
      <p><strong>Reference:</strong> <span data-testid="owner-booking-reference">{appointment.bookingReference||appointment.id}</span> · revision {appointment.slotRevision||1}</p>
      {active?<p><strong>Slot pass:</strong> <code data-testid="owner-slot-pass">{appointment.slotPassCode}</code></p>:<p><strong>Slot pass:</strong> No active pass</p>}
      <p><strong>Services:</strong> {appointment.serviceName}</p>
      <p><strong>Professional:</strong> {appointment.stylistName||'Not assigned'} · <strong>Branch:</strong> {appointment.branchName||'Salon'}</p>
      <p><strong>Time:</strong> {ist(appointment.startsAt||undefined)} – {ist(appointment.endsAt||undefined)}</p>
      <p><strong>Paid:</strong> {money(appointment.paid_amount ?? appointment.amountPaid)} · <strong>Due:</strong> {money(due)}</p>
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <input aria-label="Customer slot pass" value={pass} onChange={event=>setPass(event.target.value)} maxLength={80} placeholder="Scan or enter slot pass" onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();void verify();}}} className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1 text-[11px]"/>
        <button type="button" disabled={busy} onClick={()=>void verify()} className="rounded bg-slate-800 px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50">{busy?'Verifying…':'Verify pass'}</button>
      </div>
      <p className="text-slate-500">Verification is read-only. Continue with the existing owner workflow; no payment or status is changed.</p>
      {error&&<p role="alert" className="text-red-700">{error}</p>}
      {result&&<p role="status" className={result.verified?'font-semibold text-emerald-700':'font-semibold text-amber-800'}>{result.verified?'Active appointment verified':result.reason==='rate_limited'?`Too many attempts. Retry in ${result.retryAfterSeconds||60}s.`:result.reason==='not_authorized'?'Not authorized for this workspace.':'Pass is invalid, inactive, or belongs to a different appointment/revision.'}</p>}
      {result?.verified&&<div className="rounded border border-emerald-200 bg-emerald-50 p-2 text-emerald-900">
        <p>{result.customerName} · {result.services}</p><p>{result.staff} · {result.branch}</p><p>{ist(result.startsAt)} – {ist(result.endsAt)}</p><p>Paid {money(result.paid)} · Due {money(result.due)}</p>
      </div>}
    </div>
  </details>;
}
