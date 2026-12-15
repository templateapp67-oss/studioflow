import React,{useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';

type Pass = {reference:string;revision?:number;slotPass:string|null;status:string;startsAt:string|null;endsAt:string|null;emailStatus:string;whatsappStatus:string;emailStatusReason?:string|null;whatsappStatusReason?:string|null};
const label=(status:string)=>({pending:'Pending',sending:'Sending',accepted:'Accepted by provider (delivery not verified)',review:'Needs review',not_queued:'Not queued',skipped:'Not sent (skipped)'} as Record<string,string>)[status]||'Unknown';
const reason=(value?:string|null)=>value?` (${String(value).slice(0,80)})`:'';
const dateTime=(value:string|null)=>{if(!value)return 'Unavailable';const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST':'Unavailable';};
export function BookingPass({id,status,demo=false}:{id:string;status:string;demo?:boolean}){
 const [pass,setPass]=useState<Pass|null>(null),[feedback,setFeedback]=useState(''),[unavailable,setUnavailable]=useState(false);
 useEffect(()=>{let active=true;setPass(null);setUnavailable(false);setFeedback('');if(demo)return;const load=async()=>{try{const {data,error}=await supabase.rpc('studioflow_customer_booking_pass',{p_booking:id});if(active){setPass(error?null:data as Pass|null);setUnavailable(!!error||!data);}}catch{if(active){setPass(null);setUnavailable(true);}}};void load();const timer=setInterval(()=>void load(),30000);return()=>{active=false;clearInterval(timer)}},[id,status,demo]);
 async function copy(value:string){try{await navigator.clipboard.writeText(value);setFeedback('Copied');}catch{setFeedback('Copy unavailable. Select and copy the reference manually.');}}
 if(demo)return null;
 const activePass=status==='confirmed'&&pass?.status==='confirmed'&&pass.endsAt&&Date.parse(pass.endsAt)>Date.now()?pass.slotPass:null;
 return <section aria-label="Booking confirmation reference" className="cr-summary-box">
 <div className="cr-booking-reference" style={{background:'#B90058',color:'white',padding:12,borderRadius:10,overflowWrap:'anywhere',display:'grid',gap:8,minWidth:0}}>
 <strong>Booking reference</strong><div>{pass?.reference||id}</div>{pass?.revision?<small>Current slot revision: {pass.revision}</small>:null}<button type="button" className="cr-outline cr-tiny" aria-label="Copy booking reference" onClick={()=>void copy(pass?.reference||id)}>Copy reference</button>
 {activePass&&<div><strong>Slot Pass</strong><div>{activePass}</div><button type="button" className="cr-outline cr-tiny" aria-label="Copy slot pass" onClick={()=>void copy(activePass)}>Copy pass</button></div>}
 {status==='confirmed'&&!activePass&&<p>{unavailable?'Slot pass unavailable. Refresh My Bookings.':pass?'No active slot pass':'Loading slot pass…'}</p>}
 </div><p role="status">{feedback}</p>
 {pass&&<><p>{dateTime(pass.startsAt)} – {dateTime(pass.endsAt)}</p><p>Email: {label(pass.emailStatus)}{reason(pass.emailStatusReason)} · WhatsApp: {label(pass.whatsappStatus)}{reason(pass.whatsappStatusReason)}</p></>}
 <a className="cr-outline cr-tiny" href={'/customer-app?tab=bookings&booking='+encodeURIComponent(id)}>Manage booking</a>
 </section>;
}
