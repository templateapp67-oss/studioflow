import React,{useEffect,useMemo,useState} from 'react';
import {supabase} from '../lib/supabase';
import {bookingAdvanceAmount,bookingRemainingDue,collectBookingBalance,isPartialAdvancePaid,partialAdvanceBadgeText,paymentRequest} from '../lib/platformPayments';
import type {Appointment,SalonBranch,SalonService,Stylist} from '../types';

function istDate(offset=0){
  const now=new Date(Date.now()+offset*86400000);
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
function message(error:unknown){return error instanceof Error?error.message:typeof (error as any)?.message==='string'?(error as any).message:'Please try again.';}
export function remainingDue(apt:Appointment){return bookingRemainingDue(apt);}

type Props={
  slug?:string;
  services:SalonService[];
  stylists:Stylist[];
  appointments:Appointment[];
  branches?:SalonBranch[];
  onChanged:()=>Promise<void>|void;
};

export function OwnerPosPanel({slug,services,stylists,appointments,branches=[],onChanged}:Props){
  const published=stylists.filter(s=>s.status!=='Inactive');
  const [serviceId,setServiceId]=useState(services[0]?.id||'');
  const [stylistId,setStylistId]=useState('any');
  const activeBranches=branches.filter(branch=>branch.isActive);
  const [branchId,setBranchId]=useState(activeBranches.length===1?activeBranches[0].id:'');
  const [date,setDate]=useState(istDate());
  const [time,setTime]=useState('');
  const [availability,setAvailability]=useState<{key:string;slots:{time:string;label?:string;available?:boolean}[]}>();
  const slotKey=JSON.stringify([slug,serviceId,date,stylistId,branchId,activeBranches.length]);
  const slots=availability?.key===slotKey?availability.slots:[];
  const selectedTime=slots.some(slot=>slot.time===time)?time:'';
  const [name,setName]=useState('');
  const [phone,setPhone]=useState('');
  const [collectMode,setCollectMode]=useState<'none'|'deposit'|'full'>('deposit');
  const [posMethod,setPosMethod]=useState<'cash'|'upi'|'card'>('cash');
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [completeId,setCompleteId]=useState('');
  // Per-appointment collection method so one card's choice never leaks into another's payment record.
  const [completeMethods,setCompleteMethods]=useState<Record<string,'cash'|'upi'|'card'>>({});
  const methodFor=(id:string)=>completeMethods[id]||'cash';
  const service=useMemo(()=>services.find(s=>s.id===serviceId),[services,serviceId]);
  const deposit=service?bookingAdvanceAmount(service.price):0;

  useEffect(()=>{if(!services.some(s=>s.id===serviceId))setServiceId(services[0]?.id||'');},[services,serviceId]);
  useEffect(()=>{if(activeBranches.length===1)setBranchId(activeBranches[0].id);else if(!activeBranches.some(branch=>branch.id===branchId))setBranchId('');},[branches,branchId]);
  useEffect(()=>{
    if(!slug||!serviceId||!date||(activeBranches.length>1&&!branchId))return;
    let active=true;
    const request=branchId
      ? supabase.rpc('studioflow_branch_available_slots',{p_slug:slug,p_service_id:serviceId,p_date:date,p_stylist:stylistId||'any',p_branch:branchId})
      : supabase.rpc('studioflow_available_slots',{p_slug:slug,p_service_id:serviceId,p_date:date,p_stylist_id:stylistId||'any'});
    void request.then(({data,error})=>{
      if(!active)return;
      const open=error?[]:(data||[]).filter((slot:{available?:boolean})=>slot.available);
      setAvailability({key:slotKey,slots:open});
      setError(error?.message||'');
    });
    return()=>{active=false};
  },[slug,serviceId,date,stylistId,branchId,activeBranches.length,slotKey]);

  async function bookWalkIn(e:React.FormEvent){
    e.preventDefault();
    if(busy||!selectedTime)return;
    setBusy('walkin');setError('');setNotice('');
    try{
      if(!slug)throw new Error('Publish your salon website before accepting bookings.');
      const {data,error}=await supabase.rpc('studioflow_owner_walk_in',{p_request:{serviceId,stylistId,date,time:selectedTime,branchId:branchId||undefined,clientName:name.trim(),clientPhone:phone.trim(),collectMode,posMethod:collectMode==='none'?'none':posMethod}});
      if(error)throw error;
      setName('');setPhone('');setTime('');setNotice(`Walk-in booked${data?.clientName?` for ${data.clientName}`:''}.`);
      await onChanged();
    }catch(e){setError(message(e));}
    finally{setBusy('');}
  }

  async function markBalancePaid(apt:Appointment){
    setBusy(apt.id);setError('');setNotice('');
    try{
      const due=remainingDue(apt);
      await collectBookingBalance(apt.id,methodFor(apt.id),due);
      setNotice(`Remaining salon balance of ₹${due.toLocaleString('en-IN',{maximumFractionDigits:2})} marked paid.`);
      await onChanged();
    }catch(e){setError(message(e));}
    finally{setBusy('');}
  }

  async function collectAndComplete(apt:Appointment){
    setBusy(apt.id);setError('');setNotice('');
    try{
      const due=remainingDue(apt);
      const {data,error}=await supabase.rpc('studioflow_complete_visit',{p_id:apt.id,p_method:due>0?methodFor(apt.id):'cash',p_amount:due});
      if(error)throw error;
      setCompleteId('');setNotice(`Visit completed. Recorded ₹${Number(data?.amountPaid||apt.servicePrice).toLocaleString('en-IN')}.`);
      await onChanged();
    }catch(e){setError(message(e));}
    finally{setBusy('');}
  }

  async function cancelBooking(apt:Appointment){
    setBusy(apt.id);setError('');setNotice('');
    try{
      const {error}=await supabase.rpc('studioflow_update_booking',{p_id:apt.id,p_status:'cancelled'});
      if(error)throw error;
      // Never tell the front desk a refund is coming when the refund request
      // itself failed: booking is cancelled (refund_required stays queued for
      // the worker), but staff must see that a manual follow-up is needed.
      const refundError=await paymentRequest('refundBooking',{bookingId:apt.id}).then(()=>null,(e:unknown)=>e);
      setNotice(refundError
        ? 'Appointment cancelled. The online-advance refund could not be started — it remains queued; recheck Payments or contact support before telling the customer it is refunded.'
        : 'Appointment cancelled. Online advances are refunded automatically when captured.');
      await onChanged();
    }catch(e){setError(message(e));}
    finally{setBusy('');}
  }

  return <div className="stack space-y-4">
    <section className="workspace-card rounded-2xl border border-gray-200 bg-white p-5 space-y-3">
      <p className="eyebrow">Front desk</p>
      <h2>Walk-in booking</h2>
      <p className="muted text-sm">Book a guest who is at the salon, assign a specialist, and record cash / UPI / card now. Online 25% checkout stays for app and website reservations.</p>
      {!slug&&<p role="alert" className="text-sm text-amber-800">Publish the website before walk-in bookings can reserve a live slot.</p>}
      <form onSubmit={bookWalkIn} className="form-grid space-y-3">
        {activeBranches.length>0&&<label>Location<select className="workspace-input" required value={branchId} onChange={e=>{setBranchId(e.target.value);setTime('');}}>{activeBranches.length>1&&<option value="">Choose a location</option>}{activeBranches.map(branch=><option key={branch.id} value={branch.id}>{branch.name}{branch.city?` · ${branch.city}`:''}</option>)}</select></label>}
        <label>Service<select className="workspace-input" value={serviceId} onChange={e=>{setServiceId(e.target.value);setTime('');}} required>{services.map(s=><option key={s.id} value={s.id}>{s.name} · ₹{s.price.toLocaleString('en-IN')}</option>)}</select></label>
        <label>Specialist<select className="workspace-input" value={stylistId} onChange={e=>{setStylistId(e.target.value);setTime('');}}><option value="any">Any available</option>{published.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Date<input className="workspace-input" type="date" min={istDate()} max={istDate(90)} value={date} onChange={e=>{setDate(e.target.value);setTime('');}} required/></label>
        <label>Time<select className="workspace-input" value={selectedTime} onChange={e=>setTime(e.target.value)} required><option value="">Choose an open slot</option>{slots.map(s=><option key={s.time} value={s.time}>{s.label||s.time}</option>)}</select></label>
        <label>Guest name<input className="workspace-input" required minLength={2} maxLength={150} value={name} onChange={e=>setName(e.target.value)} autoComplete="name"/></label>
        <label>Phone<input className="workspace-input" required inputMode="tel" minLength={10} maxLength={15} value={phone} onChange={e=>setPhone(e.target.value)} autoComplete="tel"/></label>
        <fieldset className="col-span-full"><legend className="field-label">Collect now</legend>
          <label className="workspace-toggle"><input type="radio" name="collect" checked={collectMode==='none'} onChange={()=>setCollectMode('none')}/> Pay remaining at salon (₹0 now)</label>
          <label className="workspace-toggle"><input type="radio" name="collect" checked={collectMode==='deposit'} onChange={()=>setCollectMode('deposit')}/> 25% advance (₹{deposit.toLocaleString('en-IN')})</label>
          <label className="workspace-toggle"><input type="radio" name="collect" checked={collectMode==='full'} onChange={()=>setCollectMode('full')}/> Full ticket (₹{(service?.price||0).toLocaleString('en-IN')})</label>
        </fieldset>
        {collectMode!=='none'&&<label>Method<select className="workspace-input" value={posMethod} onChange={e=>setPosMethod(e.target.value as 'cash'|'upi'|'card')}><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select></label>}
        <button className="primary-action" disabled={!!busy||!slug||!selectedTime||(activeBranches.length>1&&!branchId)}>{busy==='walkin'?'Saving walk-in…':'Save walk-in booking'}</button>
      </form>
    </section>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {notice&&<p role="status" className="text-sm text-emerald-700">{notice}</p>}
    <section className="workspace-card rounded-2xl border border-gray-200 bg-white p-5">
      <h3 className="font-bold mb-3">Collect balance & complete visit</h3>
      {!appointments.length&&<p className="muted text-sm">No appointments yet. Walk-in bookings appear here immediately.</p>}
      <div className="space-y-3">{appointments.map(apt=>{
        const due=remainingDue(apt);
        const partialPaid=isPartialAdvancePaid(apt);
        return <article key={apt.id} className="rounded-xl border border-gray-200 p-3 flex flex-col gap-2 text-sm">
          <div className="flex justify-between gap-3"><strong>{apt.clientName}</strong><span className={`status ${apt.status}`}>{apt.status}</span></div>
          {partialPaid&&<span className="inline-flex items-center self-start rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900">{partialAdvanceBadgeText(due)}</span>}
          <p>{apt.serviceName} · {apt.stylistName} · {apt.date} {apt.time}</p>
          <p>Ticket ₹{Number(apt.servicePrice||0).toLocaleString('en-IN')} · Collected ₹{Number(apt.amountPaid||0).toLocaleString('en-IN')}{due>0?` · Due ₹${due.toLocaleString('en-IN')}`:' · Paid in full'}{apt.walkIn?' · Walk-in':''}</p>
          {(apt.status==='confirmed'||(apt.status==='completed'&&due>0))&&<div className="flex flex-wrap gap-2 items-center">
            {due>0&&<select className="workspace-input" aria-label={`Payment method for ${apt.clientName}`} value={methodFor(apt.id)} onChange={e=>{const value=e.target.value as 'cash'|'upi'|'card';setCompleteMethods(prev=>({...prev,[apt.id]:value}));}}><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select>}
            {due>0&&<button className="primary-action" type="button" disabled={!!busy} onClick={()=>void markBalancePaid(apt)}>{busy===apt.id?'Saving…':`Mark Balance Paid (₹${due.toLocaleString('en-IN',{maximumFractionDigits:2})})`}</button>}
            {apt.status==='confirmed'&&(completeId===apt.id?<>
              <button className="primary-action" disabled={!!busy} onClick={()=>void collectAndComplete(apt)}>{busy===apt.id?'Saving…':due>0?`Collect ₹${due.toLocaleString('en-IN')} & complete`:'Mark visit complete'}</button>
              <button className="secondary-action" type="button" onClick={()=>setCompleteId('')}>Back</button>
            </>:<button className="secondary-action" type="button" onClick={()=>setCompleteId(apt.id)}>Complete visit</button>)}
            {apt.status==='confirmed'&&<button className="secondary-action" type="button" disabled={!!busy} onClick={()=>void cancelBooking(apt)}>Cancel</button>}
          </div>}
        </article>;
      })}</div>
    </section>
  </div>;
}
