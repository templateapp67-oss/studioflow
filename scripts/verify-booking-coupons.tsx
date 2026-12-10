import React from 'react';import {act,create} from 'react-test-renderer';import assert from 'node:assert/strict';
import {BookingCoupon,useBookingCoupon} from '../src/components/BookingCoupon';import {supabase} from '../src/lib/supabase';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
let latest:ReturnType<typeof useBookingCoupon>,calls=0,pending:any;
const quote={claimId:'claim',code:'GLOW10-TEST123',title:'10% OFF',originalPrice:1000,discountAmount:100,finalPrice:900,advanceAmount:225};
supabase.rpc=(async (_:string,args:any)=>{calls++;if(args.p_code==='DELAY')return new Promise(resolve=>{pending=resolve});if(args.p_code==='WRONG')return {error:{message:'Coupon not found for your account at this salon'}};return {data:quote,error:null}}) as any;
function Harness({ids=['base']}:{ids?:string[]}){latest=useBookingCoupon('qa',ids);return <BookingCoupon coupon={latest}/>}
const text=(n:any):string=>typeof n==='string'?n:n?.children?.map(text).join('')||'';
let ui:any;await act(async()=>{ui=create(<Harness/>)});await act(async()=>latest.change('glow10-test123'));await act(async()=>latest.apply());assert.equal(latest.quote?.finalPrice,900);assert.equal(latest.quote?.advanceAmount,225);assert.equal(latest.code,quote.code);assert.equal(calls,1);
assert.match(text(ui.toJSON()),/−₹100.*Discounted total amount₹900.*Advance payable now \(25%\)₹225.*Remaining balance \(Pay at salon\)₹675/);
await act(async()=>latest.change('wrong'));assert.equal(latest.quote,null);await act(async()=>latest.apply());assert.match(latest.notice,/Coupon not found/);
await act(async()=>latest.change(quote.code));await act(async()=>latest.apply());await act(async()=>ui.update(<Harness ids={['base','extra']}/>));assert.equal(latest.quote,null);
await act(async()=>latest.change('delay'));let promise:Promise<void>;await act(async()=>{promise=latest.apply()});await act(async()=>latest.remove());await act(async()=>{pending({data:quote});await promise});assert.equal(latest.quote,null);assert.equal(latest.code,'');await act(async()=>ui.unmount());
console.log('PASS: 1000 minus 100 gives discounted total 900, 25% advance 225, and salon balance 675; real-code normalization, errors, service invalidation, stale response rejection.');

import {BookingModal} from '../src/components/BookingModal';import {INITIAL_SALON_PROFILE} from '../src/mockData';import {CATEGORY_TEMPLATES} from '../src/categoryTemplates';
globalThis.fetch=async()=>new Response(JSON.stringify({webCheckout:{online:true,venue:true,mode:'test'}}),{headers:{'Content-Type':'application/json'}});
const profile={...INITIAL_SALON_PROFILE,subdomain:'qa'},staff={...CATEGORY_TEMPLATES.hair_salon.stylists[0],id:'staff'},service={...CATEGORY_TEMPLATES.hair_salon.services[0],id:'base',price:1000,durationMinutes:30},extra={...service,id:'extra',price:400};
supabase.rpc=(async(name:string)=>name==='studioflow_save_booking_birth_date'?{data:null,error:null}:name==='studioflow_public_branches'?{data:[],error:null}:name==='studioflow_coupon_quote'?{data:quote,error:null}:name==='studioflow_booking_specialists'?{data:{published:true,specialistIds:['staff']},error:null}:{data:[{time:'12:00',label:'12:00 PM',available:true,stylistId:'staff'}],error:null}) as any;
let reservations=0;await act(async()=>{ui=create(<BookingModal isOpen onClose={()=>{}} profile={profile} services={[service,extra]} stylists={[staff]} onAddAppointment={async a=>{reservations++;return a}}/>)});
const button=(label:string)=>ui.root.findAllByType('button').find((n:any)=>text(n).includes(label));await act(async()=>button('Continue to Date & Slot').props.onClick());await act(async()=>button('12:00 PM').props.onClick());await act(async()=>button('Continue to Guest Details').props.onClick());await act(async()=>{ui.root.findByProps({placeholder:'e.g. Aarti Sharma'}).props.onChange({target:{value:'QA Guest'}});ui.root.findByProps({placeholder:'98765 43210'}).props.onChange({target:{value:'9876543210'}});ui.root.findByProps({placeholder:'name@example.in'}).props.onChange({target:{value:'qa@example.invalid'}});
 ui.root.findByProps({'data-testid':'booking-guest-dob'}).props.onChange({target:{value:'1990-05-07'}});});const guest=()=>ui.root.findAll(n=>typeof n.props.onSubmit==='function')[0];await act(async()=>guest().props.onSubmit({preventDefault(){}}));

assert.equal(text(button('Pay ₹')),'Pay ₹250 with Razorpay');
await act(async()=>ui.root.findByProps({'aria-label':'Coupon code'}).props.onChange({target:{value:quote.code}}));assert.equal(button('Pay ₹').props.disabled,true);
await act(async()=>button('Apply coupon').props.onClick());
assert.equal(button('Pay ₹').props.disabled,false);
assert.equal(text(button('Pay ₹')),'Pay ₹225 with Razorpay');
assert.ok(ui.root.findByProps({'aria-label':'Coupon price breakdown'}));
const breakdownText=text(ui.root.findByProps({'aria-label':'Payment breakdown'}));
assert.match(breakdownText,/Total Service Amount₹900/);
assert.match(breakdownText,/Advance Payable Now \(25%\)₹225/);
assert.match(breakdownText,/Remaining Balance \(Pay at Salon\)₹675/);
assert.match(breakdownText,/Final payable amount₹225/);
await act(async()=>button('Remove coupon').props.onClick());
assert.equal(text(button('Pay ₹')),'Pay ₹250 with Razorpay');
assert.equal(reservations,0);
await act(async()=>ui.unmount());

// Verify explicit ₹600 service -> ₹150 advance (15000 paise) + ₹450 salon balance.
const service600={...service,id:'svc600',name:'Classic Cut',price:600};
let sdkOrder600:any;
globalThis.fetch=async(_url,request)=>{
 const body=request?.body?JSON.parse(String(request.body)):null;
 if(body?.action==='prepareWebCheckout')return new Response(JSON.stringify({booking:{id:'booking-600',serviceId:'svc600',serviceName:'Classic Cut',servicePrice:600,clientName:'QA Guest',clientPhone:'+91 9876543210',clientEmail:'qa@example.invalid',stylistId:'staff',stylistName:staff.name,date:'2026-11-28',time:'12:00',status:'pending',paymentStatus:'pay_at_salon',amountPaid:0,createdAt:new Date().toISOString()}}),{headers:{'Content-Type':'application/json'}});
 if(body?.action==='create')return new Response(JSON.stringify({keyId:'rzp_test_600',orderId:'order_600',amount:15000,currency:'INR',bookingId:'booking-600'}),{headers:{'Content-Type':'application/json'}});
 if(body?.action==='verify')return new Response(JSON.stringify({booking:{id:'booking-600',serviceId:'svc600',serviceName:'Classic Cut',servicePrice:600,totalAmount:600,advancePaid:150,paidAmount:150,remainingAmount:450,amountPaid:150,paymentStatus:'paid_deposit',paymentId:'pay_600',orderId:'order_600',clientName:'QA Guest',clientPhone:'+91 9876543210',clientEmail:'qa@example.invalid',stylistId:'staff',stylistName:staff.name,date:'2026-11-28',time:'12:00',status:'confirmed',createdAt:new Date().toISOString()}}),{headers:{'Content-Type':'application/json'}});
 return new Response(JSON.stringify({webCheckout:{online:true,venue:true,mode:'test'}}),{headers:{'Content-Type':'application/json'}});
};
(globalThis as any).Razorpay=class{constructor(opts:any){sdkOrder600=opts;}on(){}open(){void sdkOrder600.handler({razorpay_order_id:'order_600',razorpay_payment_id:'pay_600',razorpay_signature:'sig_600'});}};
await act(async()=>{ui=create(<BookingModal isOpen onClose={()=>{}} profile={profile} services={[service600]} stylists={[staff]} onAddAppointment={async a=>({...a,id:'booking-600'})}/>)});
await act(async()=>button('Continue to Date & Slot').props.onClick());
await act(async()=>button('12:00 PM').props.onClick());
await act(async()=>button('Continue to Guest Details').props.onClick());
await act(async()=>{ui.root.findByProps({placeholder:'e.g. Aarti Sharma'}).props.onChange({target:{value:'QA Guest'}});ui.root.findByProps({placeholder:'98765 43210'}).props.onChange({target:{value:'9876543210'}});ui.root.findByProps({placeholder:'name@example.in'}).props.onChange({target:{value:'qa@example.invalid'}});
 ui.root.findByProps({'data-testid':'booking-guest-dob'}).props.onChange({target:{value:'1990-05-07'}});});
await act(async()=>guest().props.onSubmit({preventDefault(){}}));
const breakdown600=text(ui.root.findByProps({'aria-label':'Payment breakdown'}));
assert.match(breakdown600,/Total Service Amount₹600/);
assert.match(breakdown600,/Advance Payable Now \(25%\)₹150/);
assert.match(breakdown600,/Remaining Balance \(Pay at Salon\)₹450/);
assert.match(breakdown600,/Final payable amount₹150/);
assert.equal(text(button('Pay ₹')),'Pay ₹150 with Razorpay');
await act(async()=>button('Pay ₹150 with Razorpay').props.onClick());
assert.equal(sdkOrder600.amount,15000);
assert.match(sdkOrder600.description,/₹150.*₹600.*₹450/);
const confirmedText=text(ui.toJSON());
assert.match(confirmedText,/Total Amount:₹600/);
assert.match(confirmedText,/25% Advance Paid:₹150/);
assert.match(confirmedText,/Balance Due at Salon:₹450/);
delete (globalThis as any).Razorpay;
await act(async()=>ui.unmount());

// Verify 100%-discount coupon (₹0 payable) confirms directly without launching Razorpay.
const freeQuote={claimId:'claim-free',code:'FREE100',title:'100% OFF',originalPrice:600,discountAmount:600,finalPrice:0,advanceAmount:0};
supabase.rpc=(async(name:string)=>name==='studioflow_save_booking_birth_date'?{data:null,error:null}:name==='studioflow_public_branches'?{data:[],error:null}:name==='studioflow_coupon_quote'?{data:freeQuote,error:null}:name==='studioflow_booking_specialists'?{data:{published:true,specialistIds:['staff']},error:null}:{data:[{time:'12:00',label:'12:00 PM',available:true,stylistId:'staff'}],error:null}) as any;
let razorpayCalled=false,prepareCalls=0;
(globalThis as any).Razorpay=class{constructor(){razorpayCalled=true;}on(){}open(){}};
globalThis.fetch=async(_url,request)=>{
 const body=request?.body?JSON.parse(String(request.body)):null;
 if(body?.action==='prepareWebCheckout'){prepareCalls++;return new Response(JSON.stringify({booking:{id:'booking-free',serviceId:'svc600',serviceName:'Classic Cut',originalPrice:600,discountAmount:600,servicePrice:0,totalAmount:0,advancePaid:0,paidAmount:0,remainingAmount:0,amountPaid:0,paymentStatus:'paid_full',coupon:{code:'FREE100'},clientName:'QA Guest',clientPhone:'+91 9876543210',clientEmail:'qa@example.invalid',stylistId:'staff',stylistName:staff.name,date:'2026-11-28',time:'12:00',status:'confirmed',createdAt:new Date().toISOString()}}),{headers:{'Content-Type':'application/json'}});}
 return new Response(JSON.stringify({webCheckout:{online:true,venue:false,mode:'test'}}),{headers:{'Content-Type':'application/json'}});
};
await act(async()=>{ui=create(<BookingModal isOpen onClose={()=>{}} profile={profile} services={[service600]} stylists={[staff]} onAddAppointment={async a=>({...a,id:'booking-free'})}/>)});
await act(async()=>button('Continue to Date & Slot').props.onClick());
await act(async()=>button('12:00 PM').props.onClick());
await act(async()=>button('Continue to Guest Details').props.onClick());
await act(async()=>{ui.root.findByProps({placeholder:'e.g. Aarti Sharma'}).props.onChange({target:{value:'QA Guest'}});ui.root.findByProps({placeholder:'98765 43210'}).props.onChange({target:{value:'9876543210'}});ui.root.findByProps({placeholder:'name@example.in'}).props.onChange({target:{value:'qa@example.invalid'}});
 ui.root.findByProps({'data-testid':'booking-guest-dob'}).props.onChange({target:{value:'1990-05-07'}});});
await act(async()=>guest().props.onSubmit({preventDefault(){}}));
assert.match(text(ui.toJSON()),/Pay 25% now to confirm your slot\. Remaining 75% is payable directly at the salon\./);
await act(async()=>ui.root.findByProps({'aria-label':'Coupon code'}).props.onChange({target:{value:'FREE100'}}));
await act(async()=>button('Apply coupon').props.onClick());
assert.match(text(ui.toJSON()),/100% discount applied — no Razorpay payment required\./);
const freeBtn=button('Confirm Free Booking — ₹0');
assert.ok(freeBtn,'100% coupon renders Confirm Free Booking — ₹0');
await act(async()=>freeBtn.props.onClick());
assert.equal(razorpayCalled,false,'Razorpay SDK must not be invoked for ₹0 coupon bookings');
assert.equal(prepareCalls,1,'prepareWebCheckout confirms ₹0 coupon booking directly');
delete (globalThis as any).Razorpay;
await act(async()=>ui.unmount());
console.log('PASS: website checkout Apply guard, discounted 900 -> 225 advance / 675 balance, Remove restores 1,000 -> 250 advance, ₹600 -> ₹150 (15000 paise) / ₹450 Razorpay checkout, and 100%-coupon ₹0 direct confirmation.');
