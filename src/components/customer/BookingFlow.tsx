import {BookingCoupon,useBookingCoupon} from '../BookingCoupon';
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import {X,ArrowLeft,CalendarDays,Clock,User,Phone,Scissors,MapPin,Pencil} from 'lucide-react';
import {supabase} from '../../lib/supabase';
import {parseBookingSlots,type BookingSlot} from '../../lib/bookingSlots';
import {indiaDate,indiaDateLabel} from '../../lib/bookingDates';
import {bookingMobileValid,bookingRemainingAmount,payBookingDeposit,prepareWebCheckout,saveBookingReceiptPreferences,reconcileBookingPayment,webCheckoutStatus,type WebPaymentMethod} from '../../lib/platformPayments';
import type {Appointment} from '../../types';
import {BookingPass} from './BookingPass';
import {bookingShareUrl,bookingDirections,bookingWindowLabel} from './bookingExports';

import {clearPendingBookingFlow,savePendingBookingFlow} from '../../lib/authEntry';
import {CustomerPhoneOtp} from './PhoneOtp';
import {Salon,Slot,Booking,menu,staff,rupees,istDate,dateLabel,advance,message} from './model';
import {Photo,ServiceCard,Notice} from './Parts';
import { createBookingAdapter } from '../../contracts/booking.contract';
import { localEligibleSpecialists } from '../../lib/bookingSelection';
import { SmartButtonLoader } from '../loaders/NexoraLoaders';
import type {BookingVoiceChoice,BookingVoiceModel} from './BookingVoiceCharacter';
export type BookingVoiceBinding={slug:string;model:BookingVoiceModel};

type BookingBranchOption = {id:string;name:string;city?:string;address?:string;phone?:string;isActive?:boolean;operatingHours?:unknown[]};

const bookingAdapter = createBookingAdapter<{idempotencyKey:string;execute:()=>Promise<any>}, any>({
 create: request => request.execute(),
});

function readAppointmentSlots(slug:string,ids:string[],date:string,stylist:string,branchId:string){
 // The slot RPC derives the full bundle duration from these published service IDs
 // on the server. Do not send a client-calculated duration as booking authority.
 const args={p_slug:slug,p_services:ids,p_date:date,p_stylist:stylist};
 return branchId?supabase.rpc('studioflow_branch_android_slots',{...args,p_branch:branchId}):supabase.rpc('studioflow_android_slots',args);
}

// The dated slot RPC validates the full bundle, branch, real shifts and conflicts.
// The undated specialist RPC is a picker hint, not an availability authority.
function eligibleAppointmentSlots(data:unknown[],ids:string[],stylist:string,branchId:string){
 return parseBookingSlots(data).filter((s):s is BookingSlot&{stylistId:string}=>
  s.available&&typeof s.stylistId==='string'&&ids.includes(s.stylistId)
  &&(stylist==='any'||s.stylistId===stylist)&&(!s.branchId||s.branchId===branchId));
}
function slotMinutes(value:string){
 const match=String(value||'').trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
 if(!match)return Number.MAX_SAFE_INTEGER;
 let hour=Number(match[1]),minute=Number(match[2]);
 if(minute>59||hour>23)return Number.MAX_SAFE_INTEGER;
 if(match[3]){hour=hour%12+(match[3].toUpperCase()==='PM'?12:0);}
 return hour*60+minute;
}
function slotPeriod(slot:Slot){
 const minutes=slotMinutes(slot.time||slot.label||'');
 return minutes<12*60?'Morning':minutes<17*60?'Afternoon':'Evening';
}
export function useCustomerDialog(close:()=>void){const ref=useRef<HTMLElement>(null);const closeRef=useRef(close);closeRef.current=close;useEffect(()=>{if(typeof document==='undefined')return;const previous=document.activeElement as HTMLElement|null;const old=document.body.style.overflow;document.body.style.overflow='hidden';ref.current?.querySelector<HTMLElement>('button,input')?.focus();const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();closeRef.current();}if(e.key==='Tab'){const controls=Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]')||[]) as HTMLElement[];const visible=controls.filter(x=>x.getClientRects().length);if(!visible.length)return;if(e.shiftKey&&document.activeElement===visible[0]){e.preventDefault();visible.at(-1)?.focus()}else if(!e.shiftKey&&document.activeElement===visible.at(-1)){e.preventDefault();visible[0]?.focus()}}};document.addEventListener('keydown',key);return()=>{document.body.style.overflow=old;document.removeEventListener('keydown',key);previous?.focus()};},[]);return ref;}
async function qrRequest(action:string,id:string){const {data,error}=await supabase.functions.invoke('nexora-mobile-qr',{body:{action,bookingId:id}});if(error){let text=error.message;try{text=(await (error as any).context?.json())?.error||text}catch{}throw new Error(text)}if(data?.error)throw new Error(data.error);return data;}
export function CustomerBookingFlow({salon,initialIds=[],initialStylist='any',initialDate,initialSlot,initialBranchId='',initialNotes='',initialStage,session,customerProfile,close,onCreated,onConfirmed,existing,demo=false,marketplace=false,voiceAdvance:initialVoiceAdvance=false,voiceModelRef,onVoiceSafeChange}:{key?:React.Key;salon:Salon;initialIds?:string[];initialStylist?:string;initialDate?:string;initialSlot?:Slot;initialBranchId?:string;initialNotes?:string;initialStage?:'select'|'summary';session:Session|null;demo?:boolean;marketplace?:boolean;voiceAdvance?:boolean;voiceModelRef?:React.RefObject<BookingVoiceBinding|null>;onVoiceSafeChange?:(safe:boolean)=>void;customerProfile?:{full_name:string;phone:string};close:()=>void;onCreated:()=>void;onConfirmed:()=>void;existing?:Booking}){
 const services=Array.from(new Map(menu(salon).filter(s=>typeof s.id==='string'&&s.id.trim()).map(s=>[s.id,s] as const)).values());const stylists=Array.from(new Map(staff(salon).filter(s=>typeof s.id==='string'&&s.id.trim()).map(s=>[s.id,s] as const)).values());const valid=Array.from(new Set(initialIds.filter(id=>services.some(s=>s.id===id))));
 const [ids,setIds]=useState(initialIds.length?valid:[]),[stylist,setStylist]=useState(initialStylist),[date,setDate]=useState(initialDate||istDate()),[slots,setSlots]=useState<Slot[]>([]),[slot,setSlot]=useState<Slot|null>(initialSlot||null),[slotLoading,setSlotLoading]=useState(false),[retry,setRetry]=useState(0),[slotError,setSlotError]=useState(''),[name,setName]=useState(customerProfile?.full_name||(typeof session?.user.user_metadata?.full_name==='string'?session.user.user_metadata.full_name:'')),[phone,setPhone]=useState(customerProfile?.phone||''),[notes,setNotes]=useState(initialNotes||''),[stage,setStage]=useState<'select'|'summary'|'payment'|'confirmed'>(existing?'payment':initialStage==='summary'&&initialSlot?'summary':'select'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[auth,setAuth]=useState(false),[reserved,setReserved]=useState<Booking|null>(existing||null),[qr,setQr]=useState<any>(null),[now,setNow]=useState(Date.now());
 const setUniqueIds=(next:React.SetStateAction<string[]>)=>setIds((current:string[])=>{const proposed=typeof next==='function'?next(current):next;return Array.from(new Set(proposed.filter(id=>services.some(service=>service.id===id))));});
 const [email,setEmail]=useState<string>(String(existing?.payload?.clientEmail||session?.user.email||''));
 const [method,setMethod]=useState<WebPaymentMethod>('online');
 const [spokenBooking,setSpokenBooking]=useState(false);
 const voiceAdvance=initialVoiceAdvance||spokenBooking;
 const [whatsappConsent,setWhatsappConsent]=useState(false);
 const [checkout,setCheckout]=useState<{online:boolean;venue:boolean;mode:string;onlineReason?:string;onlineMessage?:string}|null>(null);
 const [confirmation,setConfirmation]=useState<Appointment|null>(null);
 const [confirmedRow,setConfirmedRow]=useState<Booking|null>(null);
 const inFlight=useRef(false);
 const p=salon.content.profile,chosen=services.filter(s=>ids.includes(s.id)),originalTotal=chosen.reduce((n,s)=>n+Number(s.price),0),minutes=chosen.reduce((n,s)=>n+Number(s.durationMinutes),0),actual=stylists.find(s=>s.id===slot?.stylistId)||stylists.find(s=>s.id===stylist);
 // Template 03 uses its own server-side coupon validation RPC.
 const isAuraCheckout=p.businessType==='unisex_salon';
 const coupon=useBookingCoupon(salon.slug,ids,isAuraCheckout?'studioflow_aura_coupon_quote':'studioflow_coupon_quote'),total=Number(reserved?.payload?.servicePrice??coupon.quote?.finalPrice??originalTotal);
 const advanceNow=reserved?.payload?.servicePrice!=null?advance(Number(reserved.payload.servicePrice)):coupon.quote?.advanceAmount!=null&&Number.isFinite(Number(coupon.quote.advanceAmount))&&Number(coupon.quote.advanceAmount)>0?Number(coupon.quote.advanceAmount):advance(total);
 const balanceAtSalon=bookingRemainingAmount(total,advanceNow);
 const validCheckoutAmount=Number.isFinite(total)&&total>0&&advanceNow>=1;
 const zeroCouponFree=Boolean(coupon.quote||Number(reserved?.payload?.discountAmount)>0)&&total===0;
 const rawBranches:BookingBranchOption[]=Array.isArray(p.branches)?p.branches:[];
 const publishedBranches=Array.from(new Map(rawBranches.filter((branch:BookingBranchOption)=>typeof branch.id==='string'&&branch.id.trim()&&typeof branch.name==='string'&&branch.name.trim()).map(branch=>[branch.id,branch] as const)).values());
 const initialActiveBranches=publishedBranches.filter((branch:BookingBranchOption)=>branch.isActive!==false);
 const [branchChoices,setBranchChoices]=useState<BookingBranchOption[]>(publishedBranches);
 const [branchId,setBranchId]=useState(initialBranchId||(initialActiveBranches.length===1?initialActiveBranches[0].id:''));
 const branch=branchChoices.find((branch:BookingBranchOption)=>branch.id===branchId);
 const hasMatchingSlot=initialSlot&&(!initialSlot.branchId||initialSlot.branchId===branchId);
 const hasPreselectedService=valid.length===1;
 const [selectStep,setSelectStep]=useState(hasMatchingSlot||(hasPreselectedService&&(branchId||initialActiveBranches.length<=1))?2:1);
 const [serviceCategory,setServiceCategory]=useState('all');
 const content=useRef<HTMLDivElement>(null);
 useEffect(()=>{content.current?.scrollTo({top:0,behavior:'auto'})},[stage,selectStep,auth]);
 const initialSlotApplied=useRef(false);
 const request=useRef({finger:'',id:''});const ref=useCustomerDialog(()=>{if(!busy)close()});const serviceKey=JSON.stringify(ids);
 const [locationCheck,setLocationCheck]=useState<{slug:string;error?:string}|null>(null);
 const [eligibleStaff,setEligibleStaff]=useState<{key:string;ids:string[];servicesWithStaff?:string[];error?:string}|null>(null);
 const activeBranches=branchChoices.filter((b:any)=>b.isActive!==false);
 const locationReady=locationCheck?.slug===salon.slug&&!locationCheck.error
  &&(!activeBranches.length||activeBranches.some((b:any)=>b.id===branchId));
 useEffect(()=>{
  if(reserved||locationCheck?.slug!==salon.slug||locationCheck.error||activeBranches.length<=1||branchId)return;
  setSelectStep(1);
  setStage(current=>current==='summary'?'select':current);
 },[reserved,locationCheck,salon.slug,activeBranches.length,branchId]);
 const staffQueryKey=JSON.stringify([salon.slug,serviceKey,branchId]);
 const currentStaff=eligibleStaff?.key===staffQueryKey?eligibleStaff:null;
 const staffLoading=ids.length>0&&!reserved&&!locationCheck?.error&&(!locationReady||!currentStaff);
 const locallyEligibleStaff=localEligibleSpecialists(stylists as any,ids,branchId,services as any);
 // A successful empty server roster is authoritative for the rolling hint.
 // Fall back only while the RPC is unavailable; do not replace verified empty
 // results with locally guessed professionals. Dated slots remain server-led.
 const selectableStaff=currentStaff&&!currentStaff.error
  ?stylists.filter(s=>currentStaff.ids.includes(s.id)||s.id===stylist):locallyEligibleStaff;
 const invalidStylistSelection=stylist!=='any'&&!stylists.some(s=>s.id===stylist);
 const canCheckSlots=locationReady&&ids.length>0&&!invalidStylistSelection;
 const availabilityError=locationCheck?.error||slotError;
 const slotQueryKey=JSON.stringify([salon.slug,serviceKey,stylist,date,branchId,demo]);
 const nextDateRequest=useRef(0);
 const [nextDate,setNextDate]=useState<{checking?:boolean;date?:string;message?:string}>({});
 useEffect(()=>{
  setNextDate({});
  return()=>{nextDateRequest.current++;};
 },[slotQueryKey,retry]);
 const lastSlotQueryKey=useRef(slotQueryKey);
 const [validatedSlotQueryKey,setValidatedSlotQueryKey]=useState('');
 // A restored summary can render before its availability request completes.
 // Only enable the handoff after this exact selection has been revalidated.
 const slotVerified=canCheckSlots&&!!date&&!!slot&&!slotLoading&&validatedSlotQueryKey===slotQueryKey
  &&!(branchChoices.some((b:any)=>b.isActive!==false)&&!branchId)
  &&slots.some(s=>s.time===slot.time&&s.stylistId===slot.stylistId);
 const slotQueryPending=ids.length>0&&!availabilityError&&(!locationReady||(canCheckSlots&&(slotLoading||validatedSlotQueryKey!==slotQueryKey)));
 const stepTwoContinueHint=!date?'Choose a date':availabilityError?'Retry availability to continue':invalidStylistSelection?'Choose Any available professional or select another stylist':slotQueryPending?'Checking availability…':!slot?(validatedSlotQueryKey===slotQueryKey&&ids.length>0&&!slots.length?'No slots available — choose another date or professional':'Select a time slot'):!slotVerified?'Verifying selected time slot…':'Ready to confirm';
 useEffect(()=>{if(auth&&!session&&!existing)savePendingBookingFlow({salonSlug:salon.slug,ids,stylist,date,slot,branchId,notes,demo,marketplace,voiceAdvance});},[auth,session?.user.id,existing,salon.slug,serviceKey,stylist,date,slot,branchId,notes,demo,marketplace,voiceAdvance]);
 useEffect(()=>{
  if(!salon.slug||reserved)return;
  let active=true;
  setLocationCheck(null);
  void Promise.resolve(supabase.rpc('studioflow_public_branches',{p_slug:salon.slug})).then(({data,error})=>{
   if(error||!Array.isArray(data)||!data.every(b=>typeof b?.id==='string'&&typeof b?.name==='string')){
    throw new Error('Could not verify the salon location. Please retry.');
   }
   if(!active)return;
   const locations=(data as BookingBranchOption[]).filter((b:BookingBranchOption)=>b.isActive!==false);
   setBranchChoices(locations);
   setBranchId((current:string)=>locations.some((b:BookingBranchOption)=>b.id===current)?current:locations.length===1?locations[0].id:'');
   setLocationCheck({slug:salon.slug});
  }).catch(()=>{
   if(active)setLocationCheck({slug:salon.slug,error:'Could not verify the salon location. Please retry.'});
  });
  return()=>{active=false;};
 },[salon.slug,retry,reserved?.id]);
 useEffect(()=>{
  if(!locationReady||!ids.length||reserved)return;
  let active=true;
  setEligibleStaff(null);
  void Promise.all(ids.map(id=>branchId
   ?supabase.rpc('studioflow_branch_specialists',{p_slug:salon.slug,p_service_id:id,p_branch:branchId})
   :supabase.rpc('studioflow_booking_specialists',{p_slug:salon.slug,p_service_id:id})))
   .then(results=>{
    if(!active)return;
    if(results.some(({data,error})=>error||data?.published!==true||!Array.isArray(data.specialistIds))){
     throw new Error('Could not verify the professionals for this service. Please retry.');
    }
    const matching=(results[0].data.specialistIds as unknown[]).filter(
     (id):id is string=>typeof id==='string'&&results.every(({data})=>data.specialistIds.includes(id))
    );
    const servicesWithStaff=ids.filter((_,index)=>results[index].data.specialistIds.some((id:unknown)=>typeof id==='string'));
    setEligibleStaff({key:staffQueryKey,ids:matching,servicesWithStaff});
    // Do not reset a selected professional based on the rolling seven-day hint.
   }).catch(()=>{
    if(active)setEligibleStaff({key:staffQueryKey,ids:[],error:'Could not verify the professionals for this service. Please retry.'});
   });
  return()=>{active=false;};
 },[staffQueryKey,locationReady,retry,reserved?.id]);
 useEffect(()=>{
  let active=true;
  if(reserved||!ids.length){setSlots([]);setValidatedSlotQueryKey('');setSlotLoading(false);return;}
  if(!canCheckSlots||!/^\d{4}-\d{2}-\d{2}$/.test(date)){setSlots([]);setValidatedSlotQueryKey('');setSlotLoading(false);setSlotError('');return;}
  const queryChanged=lastSlotQueryKey.current!==slotQueryKey;lastSlotQueryKey.current=slotQueryKey;
  if(queryChanged)setSlot(null);
  setSlotLoading(true);setSlotError('');setValidatedSlotQueryKey('');
  void Promise.resolve().then(()=>readAppointmentSlots(salon.slug,ids,date,stylist,branchId)).then(({data,error})=>{
   if(!active)return;
   setSlotLoading(false);
   if(error||!Array.isArray(data)){setSlots([]);setSlot(null);setSlotError(error?message(error):'Could not load availability. Please retry.')}
   else {
    const rows=eligibleAppointmentSlots(data,stylists.map(s=>s.id),stylist,branchId)
     .slice().sort((a,b)=>slotMinutes(a.time||a.label||'')-slotMinutes(b.time||b.label||''));
    setSlots(rows);setValidatedSlotQueryKey(slotQueryKey);
    if(!initialSlotApplied.current){
     initialSlotApplied.current=true;
     const matched=initialSlot&&date===initialDate&&(!initialSlot.branchId||initialSlot.branchId===branchId)?rows.find((s:Slot)=>s.time===initialSlot.time&&s.stylistId===initialSlot.stylistId)||null:null;
     setSlot(matched);
     if(!matched&&initialStage==='summary'&&initialSlot){setStage('select');setSelectStep(2);setError('Your previous slot is no longer available. Please select another time.');}
    }else{
     setSlot(previous=>{
      const stillAvailable=!queryChanged&&previous?rows.find((s:Slot)=>s.time===previous.time&&s.stylistId===previous.stylistId):null;
      return stillAvailable||null;
     });
    }
   }
  },error=>{if(active){setSlotLoading(false);setSlots([]);setSlot(null);setSlotError(message(error));}});
  return()=>{active=false}
 },[salon.slug,serviceKey,stylist,date,retry,reserved?.id,branchId,demo,slotQueryKey,canCheckSlots]);
 async function findNextAvailableDate(){
  if(!canCheckSlots||nextDate.checking)return;
  const selectedDay=new Date(`${date}T12:00:00+05:30`);
  if(!Number.isFinite(selectedDay.getTime()))return;
  const ticket=++nextDateRequest.current;
  setNextDate({checking:true});
  try{
   const latest=istDate(90);
   for(let offset=1;offset<=7;offset++){
    const candidate=indiaDate(offset,selectedDay);
    if(candidate>latest)break;
    if(candidate<istDate())continue;
    const {data,error}=await readAppointmentSlots(salon.slug,ids,candidate,stylist,branchId);
    if(ticket!==nextDateRequest.current)return;
    if(error||!Array.isArray(data))throw new Error('Could not check the next dates.');
    if(eligibleAppointmentSlots(data,stylists.map(s=>s.id),stylist,branchId).length){
     setNextDate({date:candidate});return;
    }
   }
   setNextDate({message:'No availability found in the next 7 days for this selection.'});
  }catch{
   if(ticket===nextDateRequest.current)setNextDate({message:'Could not check the next dates. Please retry.'});
  }
 }
 useEffect(()=>{if(session){setAuth(false);setName(n=>n||customerProfile?.full_name||(typeof session.user.user_metadata?.full_name==='string'?session.user.user_metadata.full_name:''));setPhone(n=>n||customerProfile?.phone||session.user.phone||'');}},[session?.user.id,customerProfile?.full_name,customerProfile?.phone]);
 const [checkoutCheckAttempt,setCheckoutCheckAttempt]=useState(0);
 useEffect(()=>{
  if(demo||existing)return;
  let active=true;
  setCheckout(null);
  void webCheckoutStatus().then(status=>{
   if(!active)return;
   setCheckout(status);
   if(!voiceAdvance&&!status.online&&status.venue)setMethod('venue');
   setError(status.online?'':status.onlineMessage||'Online payment is currently unavailable. Please contact the salon.');
  }).catch(error=>{
   if(!active)return;
   const detail=message(error);
   setCheckout({online:false,venue:false,mode:'unavailable',onlineMessage:detail});
   setError(detail);
  });
  return()=>{active=false};
 },[demo,existing,checkoutCheckAttempt,voiceAdvance]);
 useEffect(()=>{if(session)setEmail((current:string)=>current||session.user.email||'');},[session?.user.email]);
 useEffect(()=>{if(stage!=='payment')return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer)},[stage]);
 function summary(){setError('');if(branchChoices.filter((b:any)=>b.isActive!==false).length>1&&!branchId){setError('Choose a location before selecting your specialist and time.');return;}if(!ids.length){setError('Choose at least one service.');return;}if(!slotVerified){setError('Choose an available appointment slot.');return;}setStage('summary');}
 function showConfirmation(booking:Appointment){
  if(booking.status!=='confirmed')throw new Error('Payment is being verified. Recheck its status shortly.');
  setConfirmation(booking);
  setConfirmedRow(null);
  void Promise.resolve(supabase.from('studioflow_bookings').select('*').eq('id',booking.id).maybeSingle()).then(({data,error})=>{if(!error&&data?.id===booking.id)setConfirmedRow(data as Booking)}).catch(()=>{});
  setStage('confirmed');
  onCreated();
 }

 async function pay(){
  if(inFlight.current)return;
  if(voiceAdvance&&method!=='online'){setError('AI-assisted bookings require the 25% online advance.');return;}
  if(!reserved&&!slotVerified){setError('Please wait for availability or choose another slot.');return;}
  if(!demo&&!zeroCouponFree&&method==='online'&&!validCheckoutAmount){setError('Razorpay checkout requires a payable amount above ₹0. Check the selected service prices and try again.');return;}
  if(!reserved&&branchChoices.some((b:BookingBranchOption)=>b.isActive!==false)&&!branchId){setError('Choose a salon location first.');return;}
  if(!reserved&&(!slot||name.trim().length<2||!bookingMobileValid(phone))){
   setError('Enter your name and a valid mobile number, and choose an available slot.');return;
  }
  if(!session){setAuth(true);return;}
  inFlight.current=true;
  setBusy(true);
  setError('');
  try{
   if(demo){
    const finger=JSON.stringify([salon.slug,branchId,ids,date,slot,name.trim(),phone.trim()]);
    if(request.current.finger!==finger)request.current={finger,id:crypto.randomUUID()};
    const demoRequest={p_slug:salon.slug,p_services:ids,p_date:date,p_time:slot!.time,p_stylist:slot!.stylistId,p_name:name.trim(),p_phone:phone.trim(),p_request:request.current.id};
    await bookingAdapter.create({
     idempotencyKey: request.current.id,
     execute: async()=>{
      const {error}=await (branchId?supabase.rpc('studioflow_branch_demo_book',{...demoRequest,p_branch:branchId}):supabase.rpc('studioflow_demo_book',demoRequest));
      if(error)throw error;
      return true;
     },
    });
    onCreated();onConfirmed();return;
   }

   let booking=reserved;
   if(!booking){
    if(!zeroCouponFree){
     const activeCheckout=await webCheckoutStatus();
     setCheckout(activeCheckout);
     if(method==='online'?!activeCheckout.online:!activeCheckout.venue)
      throw new Error(method==='online'?activeCheckout.onlineMessage||'Razorpay checkout is unavailable.':'Pay at Venue is not enabled for this salon.');
    }
    const finger=JSON.stringify([salon.slug,branchId,ids,date,slot,name.trim(),phone.trim(),notes,coupon.quote?.code]);
    if(request.current.finger!==finger)request.current={finger,id:crypto.randomUUID()};
    const fields={p_slug:salon.slug,p_services:ids,p_date:date,p_time:slot!.time,p_stylist:slot!.stylistId,
      p_name:name.trim(),p_phone:phone.trim(),p_instructions:notes,p_request:request.current.id};
    booking=await bookingAdapter.create({
     idempotencyKey: request.current.id,
     execute: async()=>{
      const {data,error}=await (coupon.quote
        ?supabase.rpc(branchId?'studioflow_branch_coupon_book':isAuraCheckout?'studioflow_aura_coupon_book':'studioflow_coupon_book',{
          p_slug:salon.slug,p_request:{serviceIds:ids,stylistId:slot!.stylistId,date,time:slot!.time,
            clientName:name.trim(),clientPhone:phone.trim(),instructions:notes,requestId:request.current.id,
            couponCode:coupon.quote.code,couponExpectedTotal:coupon.quote.finalPrice,branchId:branchId||undefined}})
        :marketplace&&method==='online'
          ?supabase.rpc('studioflow_marketplace_book',{...fields,p_branch:branchId||null})
          :branchId?supabase.rpc('studioflow_branch_android_book',{...fields,p_branch:branchId})
          :supabase.rpc('studioflow_android_book',fields));
      if(error)throw error;
      return data as Booking;
     },
    });
    if(!booking?.id)throw new Error('Reservation could not be created. Please retry.');
    setReserved(booking);
    onCreated();
    if(Number(booking.payload?.servicePrice)!==total)throw new Error('The salon updated the payable amount. Review it before continuing.');
   }

   if(existing&&!existing.web_checkout_method){
    if(booking.status==='pending')await saveBookingReceiptPreferences(booking.id,email,whatsappConsent);
    const mode=await qrRequest('mode',booking.id);
    if(mode.mode==='qr'){
     const result=await qrRequest('create',booking.id);
     if(!result.imageUrl?.startsWith('https://'))throw new Error('Payment QR is unavailable.');
     setQr(result);return;
    }
    showConfirmation(await payBookingDeposit({...booking.payload,id:booking.id}));
    return;
   }
   const prepared=existing?.web_checkout_method==='online'?{...booking.payload,id:booking.id} as Appointment
     :await prepareWebCheckout(booking.id,email,zeroCouponFree?'online':method,whatsappConsent);
   if(zeroCouponFree||prepared.status==='confirmed'){showConfirmation(prepared);return;}
   setStage('payment');
   showConfirmation(await payBookingDeposit(prepared));
  }catch(e){setError(message(e))}
  finally{inFlight.current=false;setBusy(false);}
 }

 async function reconcile(){
  if(!reserved||inFlight.current)return;
  inFlight.current=true;
  setBusy(true);setError('');
  try{
   if(existing&&!existing.web_checkout_method){
    if(reserved.status==='pending')await saveBookingReceiptPreferences(reserved.id,email,whatsappConsent);
    const mode=await qrRequest('mode',reserved.id);
    if(mode.mode==='qr'){
     const result=await qrRequest('reconcile',reserved.id);
     if(result.refund_required)throw new Error('Payment received after the reservation expired. Contact support for a refund.');
     showConfirmation(result.booking||result);return;
    }
   }
   showConfirmation(await reconcileBookingPayment(reserved.id));
  }catch(e){setError(message(e))}
  finally{inFlight.current=false;setBusy(false);}
 }

 // Independent booking-call model: published labels + current RPC-verified choices only.
 // No DOM, customer form, reservation identifier, payment data or free-text notes.
 const voiceSafe=!demo&&!existing&&!auth&&!busy&&!reserved&&(stage==='select'||stage==='summary');
 const chooseByVoice=(action:()=>void)=>()=>{setSpokenBooking(true);setMethod('online');action();};
 const voiceChoices:BookingVoiceChoice[]=[];
 if(voiceSafe&&stage==='select'){
  if(selectStep===1){
   if(locationCheck?.slug===salon.slug&&!locationCheck.error)for(const b of activeBranches.slice(0,15))voiceChoices.push({key:'branch:'+b.id,kind:'branch',label:b.name,selected:b.id===branchId,apply:chooseByVoice(()=>{setBranchId(b.id);setStylist('any');setSlot(null);setError('');})});
   for(const service of services.slice(0,75)){
    const selected=ids.includes(service.id);
    if(!selected&&ids.length>=10)continue;
    voiceChoices.push({key:(selected?'remove:':'add:')+service.id,kind:selected?'remove_service':'add_service',label:(selected?'Remove ':'')+service.name,selected,...(typeof service.price==='number'&&Number.isFinite(service.price)&&service.price>=0&&service.price<=10_000_000?{price:service.price}:{}),apply:chooseByVoice(()=>{setUniqueIds(list=>selected?list.filter(id=>id!==service.id):list.length<10?[...list,service.id]:list);setSlot(null);})});
   }
   if(ids.length&&locationReady)voiceChoices.unshift({key:'services-next',kind:'next',label:'Continue to time slot',apply:chooseByVoice(()=>setSelectStep(2))});
  }else{
   voiceChoices.push({key:'slots-back',kind:'back',label:'Back to services',apply:chooseByVoice(()=>{setSelectStep(1);setSlot(null);setError('');})});
   if(locationReady&&ids.length){
    voiceChoices.push({key:'staff:any',kind:'staff',label:'Any available professional',selected:stylist==='any',apply:chooseByVoice(()=>{setStylist('any');setSlot(null);})});
    if(currentStaff&&!currentStaff.error)for(const person of selectableStaff.filter(s=>currentStaff.ids.includes(s.id)).slice(0,15))voiceChoices.push({key:'staff:'+person.id,kind:'staff',label:person.name,selected:stylist===person.id,apply:chooseByVoice(()=>{setStylist(person.id);setSlot(null);})});
   }
   for(const day of Array.from({length:31},(_,offset)=>istDate(offset)))voiceChoices.push({key:'date:'+day,kind:'date',label:day,selected:date===day,apply:chooseByVoice(()=>{setDate(day);setSlot(null);})});
   if(canCheckSlots&&!slotLoading&&!availabilityError&&validatedSlotQueryKey===slotQueryKey){
    for(const choice of slots.slice(0,45))voiceChoices.push({key:'slot:'+choice.time+':'+choice.stylistId,kind:'slot',label:(choice.label||choice.time)+' · '+(stylists.find(s=>s.id===choice.stylistId)?.name||'Available professional'),selected:slot?.time===choice.time&&slot?.stylistId===choice.stylistId,apply:chooseByVoice(()=>setSlot(choice))});
   }
   if(slotVerified)voiceChoices.unshift({key:'slots-next',kind:'next',label:'Continue to review (not booking confirmation)',apply:chooseByVoice(summary)});
  }
 }
 const voiceModel:BookingVoiceModel=!voiceSafe?{stage:'private',status:'Private customer, identity or payment stage. Voice sharing stopped.',choices:[]}:stage==='summary'?{stage:'review',status:'Review stage. Customer must enter details and confirm or pay directly in secure checkout.',choices:[]}:{stage:selectStep===1?'services':'slots',salon:String(p.businessName||'Salon'),selectedServices:chosen.map(s=>s.name),...(branch?.name?{location:branch.name}:{}),status:selectStep===1?(!locationReady?'Choose or verify location and services.':'Choose services, then continue. Listed prices are estimates until checkout.'):(availabilityError?'Availability unavailable. User can retry.':slotQueryPending?'Checking live availability. Wait for the current result.':slotVerified?'Selected slot verified. Continue to review when requested.':'Choose an available date, professional and slot. Options may be partial.'),choices:voiceChoices};
 useLayoutEffect(()=>{if(voiceModelRef)voiceModelRef.current={slug:salon.slug,model:voiceModel};});
 useLayoutEffect(()=>{onVoiceSafeChange?.(voiceSafe);},[voiceSafe,onVoiceSafeChange]);
 useEffect(()=>()=>{onVoiceSafeChange?.(true);},[onVoiceSafeChange]);
 useEffect(()=>()=>{if(voiceModelRef?.current?.slug===salon.slug)voiceModelRef.current=null;},[voiceModelRef,salon.slug]);
 const reservedTotal=Number(reserved?.payload?.servicePrice??total);
 const payAmount=qr?Number(qr.amount)/100:advance(reservedTotal);
 const expires=reserved?.hold_expires_at?new Date(reserved.hold_expires_at).getTime():0;
 const left=Math.max(0,Math.floor((expires-now)/1000));
 const timeout=expires>0&&left===0;
 const nextDateControl=canCheckSlots?nextDate.date
  ?<button type="button" className="cr-outline" onClick={()=>{setSlot(null);setDate(nextDate.date!);}}>Show slots for {dateLabel(nextDate.date)}</button>
  :<button type="button" className="cr-outline" disabled={nextDate.checking} onClick={()=>void findNextAvailableDate()}>{nextDate.checking?'Checking next dates…':'Find next available date'}</button>:null;
 const anyProfessionalFallback=stylist!=='any'?<button type="button" className="cr-outline" onClick={()=>{setStylist('any');setSlot(null);setError('');}}>Use Any available professional</button>:null;
 const nextDateMessage=nextDate.message&&<Notice>{nextDate.message}</Notice>;
 const edit=()=>{if(reserved){setError('This reservation is already created. Close this screen to manage it in My Bookings.');return;}setSelectStep(2);setStage('select')};
 return <div className="cr-overlay"><section ref={ref as React.RefObject<HTMLDivElement>} className={'cr-booking-dialog cr-quick-booking cr-booking-flow-dialog '+(stage==='select'&&selectStep===2?'cr-time-slot-dialog ':'')+(stage==='payment'?'cr-payment-dialog':'')} role="dialog" aria-modal="true" aria-label={stage==='summary'?'Confirm booking':stage==='payment'?'Payment':'Book appointment'}><header className="cr-dialog-header">{stage==='summary'?<><button className="cr-icon" onClick={edit} aria-label="Back to booking"><ArrowLeft size={18}/></button><div><strong>CONFIRM BOOKING</strong><small>One final check before your appointment</small></div></>:<h2>{stage==='confirmed'?'Booking confirmed':stage==='payment'?'Complete your payment':'Book Appointment'}</h2>}<button className="cr-icon" onClick={close} disabled={busy} aria-label="Close booking"><X size={17}/></button></header>
 <div className="cr-zip-booking-progress cr-reference-booking-progress" aria-label="Booking progress">{['Services','Time slot','Confirm'].map((label,index)=><span key={label} aria-current={(stage==='select'?selectStep:3)===index+1?'step':undefined}>{index+1} · {label}</span>)}</div><div className="cr-dialog-content" ref={content}>{voiceAdvance&&!demo&&<Notice>AI-assisted booking · 25% advance through secure Razorpay checkout. Your appointment is confirmed only after verified payment (or a valid ₹0 total).</Notice>}{demo&&<Notice>₹0 DEMO — no payment, no real appointment, no staff slot blocked.</Notice>}{error&&<Notice>{error}</Notice>}{auth&&!session?<><CustomerPhoneOtp name={name} phone={phone} onNameChange={setName} onPhoneChange={setPhone}/><button className="cr-outline cr-wide" onClick={()=>setAuth(false)}>Back to booking</button></>:stage==='select'?(selectStep===1?<section className="cr-selection-panel cr-services-step"><div className="cr-booking-salon"><strong>{p.businessName}</strong><small><MapPin size={10}/>{[branch?.address||p.address,branch?.city||p.city].filter(Boolean).join(' · ')}</small></div>{branchChoices.filter((b:any)=>b.isActive!==false).length>0&&<label className="cr-branch-select"><MapPin size={14}/> Choose location<select value={branchId} onChange={e=>{setBranchId(e.target.value);setStylist('any');setSlot(null);setError('');setSelectStep(1)}}>{branchChoices.filter((b:any)=>b.isActive!==false).length>1&&<option key="branch-placeholder" value="">Select a location first</option>}{branchChoices.filter((b:any)=>b.isActive!==false).map((b:any)=><option value={b.id} key={b.id}>{b.name}{b.city?` · ${b.city}`:''}</option>)}</select>{branch&&<small>{branch.address}{branch.city?` · ${branch.city}`:''}{branch.phone?` · ${branch.phone}`:''}</small>}</label>}<div className="cr-step-title"><h3><span>1</span> Select Services</h3><small>Multiple selection enabled</small></div><div className="cr-pills" aria-label="Booking service categories"><button className={serviceCategory==='all'?'active':''} onClick={()=>setServiceCategory('all')}>All Menu</button>{[...new Set(services.map(s=>s.category).filter(Boolean))].map(category=><button key={category} className={serviceCategory===category?'active':''} onClick={()=>setServiceCategory(category!)}>{category}</button>)}</div>{services.filter(s=>serviceCategory==='all'||s.category===serviceCategory).map(s=><ServiceCard key={s.id} service={s} selected={ids.includes(s.id)} onSelect={()=>{setError('');setUniqueIds(list=>list.includes(s.id)?list.filter(id=>id!==s.id):list.length<10?[...list,s.id]:list)}}/>)}{services.length===0&&<Notice>This salon has not published its services yet.</Notice>}
 </section>:<section className="cr-selection-panel cr-time-slot-step"><div className="cr-quick-selection"><div><strong>{p.businessName}</strong><small>{chosen.map(service=>service.name).join(', ')} · {minutes} min · {rupees(total)}</small></div><button type="button" className="cr-text-button" onClick={()=>setSelectStep(1)}>Edit services</button></div>
 <details className="cr-specialist-picker" open><summary>{stylist==='any'?'Any available professional':actual?.name||'Choose a professional'}</summary><div className="cr-stylist-select"><button type="button" className={stylist==='any'?'active':''} disabled={!locationReady||!ids.length} onClick={()=>{setStylist('any');setSlot(null);}}><span className="cr-avatar-placeholder"><User size={19}/></span><strong>Any Available</strong><small>First available professional</small></button>{selectableStaff.map(s=><button type="button" className={s.id===stylist?'active':''} key={s.id} onClick={()=>{setStylist(s.id);setSlot(null);}}><Photo src={s.avatarUrl} alt="" className="cr-avatar-photo"/><strong>{s.name}</strong><small>{s.role}</small></button>)}</div>{staffLoading&&<div className="cr-step2-skeleton-row" role="status" aria-label="Loading professionals"><span/><span/><span/></div>}{currentStaff?.error&&<><Notice>{currentStaff.error}</Notice><button type="button" className="cr-outline" onClick={()=>setRetry(value=>value+1)}>Retry professionals</button></>}{currentStaff&&!currentStaff.error&&!currentStaff.ids.length&&<Notice>{ids.length>1?'No scheduled professional can perform this combination at this location in the current staff listing. Try an individual service or another date. Live time-slot availability decides which appointments can be booked.':'No professional with a booking schedule is listed for this service at this location in the current staff listing. Try another date or ask the salon to verify service assignments. Live time-slot availability decides which appointments can be booked.'}</Notice>}{!stylists.length&&<Notice>No published professionals are listed for this salon. Choose Any Available or contact the salon.</Notice>}{!staffLoading&&stylists.length>0&&!selectableStaff.length&&<Notice>No published professional appears assigned to this service in the salon roster. Choose Any Available to check live slots, or ask the salon to verify service assignments.</Notice>}</details>
 <div className="cr-step-title"><h3>Choose a date</h3><small>Live slots are checked for every date</small></div><div className="cr-fast-date-strip" role="group" aria-label="Choose appointment date">{Array.from({length:9},(_,offset)=>istDate(offset)).map((day,offset)=><button key={day} type="button" className={date===day?'active':''} aria-pressed={date===day} onClick={()=>{setDate(day);setSlot(null);}}><small>{offset===0?'TODAY':offset===1?'TOMORROW':indiaDateLabel(day,{weekday:'short'}).split(',')[0].toUpperCase()}</small><strong>{indiaDateLabel(day,{day:'numeric',month:'short'})}</strong></button>)}<label className="cr-fast-date-more"><span><CalendarDays size={13}/> Other date</span><input aria-label="Choose another appointment date" type="date" min={istDate()} max={istDate(90)} value={date} onChange={event=>{if(event.target.value){setDate(event.target.value);setSlot(null);}}}/></label></div><div className="cr-row cr-slot-heading"><span><Clock size={12}/> Available Time Slots</span><small>{slotQueryPending?'Checking availability…':availabilityError?'Availability unavailable':invalidStylistSelection?'Choose Any available professional':`${slots.length} slots available`}</small></div>{availabilityError?<div className="cr-step2-recovery-state"><Notice>{availabilityError}</Notice><div className="cr-step2-recovery-actions"><button type="button" className="cr-outline" onClick={()=>setRetry(x=>x+1)}>Retry availability</button>{anyProfessionalFallback}{nextDateControl}</div>{nextDateMessage}</div>:slotQueryPending?<div className="cr-step2-slot-skeleton" role="status" aria-label="Checking available time slots"><span/><span/><span/><span/><span/></div>:invalidStylistSelection?<div className="cr-step2-recovery-state"><Notice>The selected professional is no longer available for this salon. Choose Any available professional or select another stylist.</Notice><div className="cr-step2-recovery-actions">{anyProfessionalFallback}</div></div>:slots.length?<div className="cr-fast-slot-groups">{(['Morning','Afternoon','Evening'] as const).map(period=>{const grouped=slots.filter(item=>slotPeriod(item)===period);return grouped.length?<section key={period} className="cr-fast-slot-period"><h4>{period}</h4><div className="cr-slot-grid">{grouped.map(s=><button type="button" aria-label={'Select '+(s.label||s.time)} className={slot?.time===s.time&&slot?.stylistId===s.stylistId?'active':''} key={s.time+s.stylistId} onClick={()=>setSlot(s)} aria-pressed={slot?.time===s.time&&slot?.stylistId===s.stylistId}><strong>{s.label||s.time}</strong></button>)}</div></section>:null})}</div>:<div className="cr-step2-recovery-state"><Notice>{ids.length?'No slots available for this date/stylist. Try another date or choose Any available professional.':'Choose your services to see available slots.'}</Notice><div className="cr-step2-recovery-actions">{ids.length>0&&<button type="button" className="cr-outline" disabled={!canCheckSlots} onClick={()=>setRetry(value=>value+1)}>Retry availability</button>}{anyProfessionalFallback}{ids.length>1&&chosen.filter(service=>currentStaff?.servicesWithStaff?.includes(service.id)).map(service=><button key={service.id} type="button" className="cr-outline" onClick={()=>{setUniqueIds([service.id]);setSlot(null);setStylist('any');setError('');}}>Continue with {service.name} only</button>)}{nextDateControl}</div>{nextDateMessage}</div>}</section>):
 stage==='summary'?<>{!reserved&&slotLoading&&<Notice>Checking salon availability…</Notice>}{!reserved&&availabilityError&&<><Notice>{availabilityError}</Notice><button className="cr-outline" onClick={()=>setRetry(x=>x+1)}>Retry slots</button></>}{!demo&&<details className="cr-booking-coupon-details"><summary>Have a promo code?</summary><BookingCoupon coupon={coupon} disabled={!!reserved||busy}/></details>}<SummaryBox n="1" title="BOOKING DETAILS" action={edit}><div className="cr-fast-booking-summary"><strong>{p.businessName}</strong><span>{chosen.map(service=>service.name).join(' · ')}</span><span>{date} · {slot?.label||slot?.time} IST · {minutes} min</span><small>{actual?.name||'Available professional'} · {rupees(total)}</small></div></SummaryBox><SummaryBox n="2" title="YOUR DETAILS"><div className="cr-form"><label><User size={12}/> Full name<input value={name} required minLength={2} maxLength={150} disabled={!!reserved} onChange={event=>setName(event.target.value)} autoComplete="name" placeholder="Your name"/></label><label><Phone size={12}/> Mobile number<input value={phone} required type="tel" inputMode="tel" maxLength={20} disabled={!!reserved} onChange={event=>setPhone(event.target.value)} autoComplete="tel" placeholder="10-digit mobile number"/></label><label className="cr-consent-row"><input type="checkbox" checked={whatsappConsent} disabled={!!reserved} onChange={event=>setWhatsappConsent(event.target.checked)}/> Send my booking receipt on WhatsApp</label></div></SummaryBox>{demo?<SummaryBox n="3" title="DEMO — NO PAYMENT"><div className="cr-total-row"><b>Demo amount payable</b><b>₹0</b></div><p>No payment or real appointment will be created.</p></SummaryBox>:<SummaryBox n="3" title="PAYMENT"><div className="cr-fast-payment-choice" role="group" aria-label="Choose how to pay"><button type="button" className={method==='venue'?'active':''} aria-pressed={method==='venue'} disabled={voiceAdvance||busy||!!reserved||!checkout?.venue} onClick={()=>{if(!voiceAdvance)setMethod('venue')}}>Pay at Salon</button><button type="button" className={method==='online'?'active':''} aria-pressed={method==='online'} disabled={busy||!!reserved||(!zeroCouponFree&&(!checkout?.online||!validCheckoutAmount))} onClick={()=>setMethod('online')}>Pay Advance</button></div>{method==='online'?<p className="cr-muted">Pay {rupees(advanceNow)} now with Razorpay (25% advance). The remaining {rupees(balanceAtSalon)} is due at the salon.</p>:<p className="cr-muted">No advance payment. Pay {rupees(total)} directly at the salon.</p>}{coupon.quote&&<div className="cr-row"><span className="cr-muted">Coupon savings</span><b>{rupees(coupon.quote.discountAmount)}</b></div>}{!checkout&&<p className="cr-muted" role="status">Checking available payment methods…</p>}{checkout&&(!checkout.online||!checkout.venue)&&<button type="button" className="cr-outline cr-tiny" disabled={busy} onClick={()=>setCheckoutCheckAttempt(value=>value+1)}>Retry Razorpay availability</button>}{checkout&&method==='online'&&!checkout.online&&!zeroCouponFree&&<Notice>{checkout.onlineMessage||'Razorpay is unavailable for this salon right now.'}</Notice>}{checkout&&method==='venue'&&!checkout.venue&&<Notice>Pay at Salon is not enabled for this salon.</Notice>}{!zeroCouponFree&&method==='online'&&!validCheckoutAmount&&<Notice>Online payment requires a payable amount above ₹0.</Notice>}{zeroCouponFree&&<Notice>100% coupon applied — ₹0 payable. The booking will confirm without a payment.</Notice>}</SummaryBox>}</>:
 stage==='confirmed'&&confirmation?<><BookingPass id={confirmation.id} status={confirmation.status}/><section className="cr-fast-confirmation" aria-label="Booking confirmation"><header><span>BOOKING CONFIRMED</span><strong>{p.businessName}</strong></header><dl><div><dt>Booking ID</dt><dd>{confirmation.id}</dd></div><div><dt>Date & time</dt><dd>{confirmedRow?bookingWindowLabel(confirmedRow):`${confirmation.date} · ${confirmation.time} IST`}</dd></div><div><dt>Salon address</dt><dd>{[branch?.address||(!branchId?p.address:''),branch?.city||(!branchId?p.city:'')].filter(Boolean).join(', ')||'Address available in My Bookings'}</dd></div></dl>{confirmedRow&&bookingDirections(confirmedRow,salon)&&<a className="cr-fast-confirmation-map" href={bookingDirections(confirmedRow,salon)} target="_blank" rel="noopener noreferrer">Open Google Maps ↗</a>}{confirmedRow?<a className="cr-primary cr-fast-confirmation-share" href={bookingShareUrl(confirmedRow,salon)} target="_blank" rel="noopener noreferrer">WhatsApp Share</a>:<p className="cr-muted" role="status">Saving your booking details…</p>}</section><button className="cr-primary cr-wide" onClick={onConfirmed}>View My Bookings</button></>:
 <div className="cr-qr-wrap"><section className="cr-qr-card"><h2>{qr?'Nexora QR Payment':'Razorpay Checkout'}</h2>{qr&&<div className="cr-qr-image"><img src={qr.imageUrl} alt="Secure payment QR code generated for this booking"/></div>}<p>Amount payable</p><strong className="cr-pay-amount">{rupees(payAmount)}</strong>{expires>0&&<div className="cr-hold-timer"><Clock size={12}/>{timeout?'Slot reservation expired':'Slot reserved for'}<b>{timeout?'Choose a new slot':`${Math.floor(left/60).toString().padStart(2,'0')}:${(left%60).toString().padStart(2,'0')}`}</b></div>}{!qr&&<button className="cr-outline cr-wide" disabled={busy||timeout} onClick={()=>void pay()}>{busy?'Please wait…':'Retry payment'}</button>}<button className="cr-primary cr-wide" disabled={busy||!reserved} onClick={()=>void reconcile()}>{busy?'Please wait…':'Recheck payment status'}</button></section></div>}
 </div>{!auth&&stage==='select'&&selectStep===1&&<footer className="cr-dialog-footer"><div className="cr-row"><div><strong>{chosen.length} selected · {minutes} mins</strong><small>{rupees(total)}</small></div><button className="cr-primary" disabled={!ids.length||(branchChoices.filter((b:any)=>b.isActive!==false).length>1&&!branchId)} onClick={()=>setSelectStep(2)}>Select Slot →</button></div></footer>}{!auth&&stage==='select'&&selectStep===2&&<footer className="cr-dialog-footer cr-step2-footer"><div className="cr-row"><div><strong>{chosen.length} Service{chosen.length===1?'':'s'} • {minutes} min</strong><small>{chosen.map(s=>s.name).join(', ')}</small></div><div><small>Total Amount</small><b>{rupees(total)}</b></div></div><div className="cr-step2-footer-actions"><button type="button" className="cr-outline" onClick={()=>{setSelectStep(1);setSlot(null);setError('');}}>Back to Services</button><button className="cr-primary cr-wide" disabled={!date||!slot||!slotVerified||busy} onClick={summary}>Continue →</button></div><small className="cr-step2-continue-hint" role="status" aria-live="polite">{stepTwoContinueHint}</small></footer>}{!auth&&stage==='summary'&&<footer className="cr-dialog-footer"><div className="cr-row"><span className="cr-muted">{demo?'Demo booking':method==='venue'?'Pay the salon after your visit':'25% advance to reserve'}</span><b className="cr-purple">{demo?'₹0':rupees(method==='venue'?total:advanceNow)}</b></div><button className="cr-primary cr-wide" disabled={busy||!chosen.length||(!reserved&&!slotVerified)||(!demo&&(!zeroCouponFree&&(method==='online'?!checkout?.online||!validCheckoutAmount:!checkout?.venue)))||coupon.busy||(!reserved&&!!coupon.code.trim()&&!coupon.quote)} onClick={()=>void pay()}>{busy ? <SmartButtonLoader loading>{!session?'Verify mobile & book':demo?'Confirm demo booking':zeroCouponFree?'Confirm free booking':method==='venue'?'Confirm booking':'Pay advance with Razorpay'}</SmartButtonLoader> : !session?'Verify mobile & book':demo?'Confirm demo booking':zeroCouponFree?'Confirm free booking':method==='venue'?'Confirm booking':'Pay advance with Razorpay'}</button></footer>}
 </section></div>
}
function SummaryBox({n,title,children,action}:{n:string;title:string;children:React.ReactNode;action?:()=>void}){return <section className="cr-summary-box"><header><h3>{n}. {title}</h3>{action&&<button onClick={action}><Pencil size={10}/> Change</button>}</header>{children}</section>}

