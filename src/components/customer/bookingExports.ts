import type {Booking,Salon} from './model';
import {bookingTotalAmount,bookingPaidAmount,bookingRemainingDue} from '../../lib/platformPayments';
export function formatCustomerAddress(value:string){return value.replace(/\bPUNJAB NATINOL BANK\b/gi,'Punjab National Bank').replace(/\bsheetal regidensy\b/gi,'Sheetal Residency');}
function escapeCalendar(value:string){return value.replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,')}
function utc(date:Date){return date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'')}
export function bookingVenue(b:Booking,salon?:Salon){
 const p=b.payload||{},profile=salon?.content?.profile||{},id=b.branch_id||p.branchId;
 const branch=id&&Array.isArray(profile.branches)?profile.branches.find((item:any)=>item.id===id):undefined;
 const name=String(branch?.name||p.branchName||'');
 const sameProfileCity=!branch?.city||!profile.city||String(branch.city).trim().toLowerCase()===String(profile.city).trim().toLowerCase();
 const addressParts=branch?[
  branch.shopFlatNo,
  branch.address,
  branch.areaLocality||(sameProfileCity?profile.areaLocality:''),
  branch.city||(sameProfileCity?profile.city:''),
  branch.state||(sameProfileCity?profile.state:''),
  branch.postalCode||(sameProfileCity?profile.postalCode:''),
 ]:id?[
  p.branchAddress,
  p.branchAreaLocality,
  p.branchCity,
  p.branchState,
  p.branchPostalCode,
 ]:[
  profile.shopFlatNo,profile.address,profile.areaLocality,profile.city,profile.state,profile.postalCode,
 ];
 const address=[...new Set(addressParts.map((value:any)=>String(value||'').trim()).filter(Boolean))].join(', ');
 const gstin=String(profile.gstin||profile.archFlutter?.gstin||profile.vogueNoir?.gstin||profile.shringaarRoyal?.gstin||'').trim().toUpperCase();
 return {
  salonName:profile.businessName||p.salonName||'Salon appointment',
  name,address,
  logoUrl:String(profile.logoUrl||''),
  phone:String(branch?.phone||profile.phone||''),
  whatsapp:String(profile.whatsapp||''),
  gstin:/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)?gstin:'',
 };
 const address=id?[branch?.address||p.branchAddress,branch?.city||p.branchCity].filter(Boolean).join(', '):[profile.address,profile.city].filter(Boolean).join(', ');
 return {salonName:profile.businessName||p.salonName||'Salon appointment',name,address:formatCustomerAddress(address)};
}
export function bookingDirections(b:Booking,salon?:Salon){const venue=bookingVenue(b,salon);return venue.address?'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(venue.address):'';}
export function bookingManageUrl(id:string){return 'https://nexorasalon.online/customer-app?tab=bookings&booking='+encodeURIComponent(id);}
export function bookingWindow(b:Booking){
 const p=b.payload||{},time=String(p.time||''),start=new Date(b.starts_at||String(p.date||'')+'T'+(time.length===5?time+':00':time)+'+05:30');
 const end=b.ends_at?new Date(b.ends_at):new Date(start.getTime()+Number(p.durationMinutes)*60000);
 return Number.isFinite(start.getTime())&&Number.isFinite(end.getTime())&&end>start?{start,end}:null;
}
const ist=(date:Date)=>date.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST';
export function bookingWindowLabel(b:Booking){const w=bookingWindow(b);return w?ist(w.start)+' – '+ist(w.end):'Appointment window unavailable';}
export function activeBookingPass(b:Booking,now=Date.now()){const w=bookingWindow(b);return !b.payload?.demo&&b.status==='confirmed'&&w&&w.end.getTime()>now&&b.slot_pass_code?b.slot_pass_code:null;}
export function bookingCalendar(b:Booking,salon?:Salon){
 if(b.payload?.demo||b.status!=='confirmed')throw new Error('Calendar export is available for confirmed appointments.');
 const w=bookingWindow(b);if(!w)throw new Error('Appointment time could not be exported.');
 const venue=bookingVenue(b,salon);
 return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Nexora//Salon Appointments//EN','BEGIN:VEVENT','UID:'+escapeCalendar(b.id)+'@nexora','DTSTAMP:'+utc(new Date()),'DTSTART:'+utc(w.start),'DTEND:'+utc(w.end),'SUMMARY:'+escapeCalendar(venue.salonName+' · '+(b.payload?.serviceName||'Appointment')),'DESCRIPTION:'+escapeCalendar('Booking ID: '+b.id+'\nStatus: '+b.status),'URL:'+bookingManageUrl(b.id),'LOCATION:'+escapeCalendar(venue.address),'STATUS:CONFIRMED','END:VEVENT','END:VCALENDAR',''].join('\r\n');
}
export function bookingReceipt(b:Booking,salon?:Salon){
 const p=b.payload||{},total=bookingTotalAmount(b),refundedPaise=Math.max(0,Number(p.refundedAmountPaise)||0),paid=bookingPaidAmount(b),balance=b.status==='cancelled'?0:bookingRemainingDue(b),venue=bookingVenue(b,salon),pass=activeBookingPass(b);
 return ['NEXORA — APPOINTMENT RECEIPT',p.demo?'₹0 DEMO — practice only':'Booking record · payment amounts reflect verified account data','',
 'Booking ID: '+b.id,...(b.booking_reference?['Booking reference: '+b.booking_reference]:[]),'Salon: '+venue.salonName,...(venue.name?['Branch: '+venue.name]:[]),...(venue.address?['Address: '+venue.address]:[]),'Status: '+b.status,
 ...(!p.demo?['Slot Pass: '+(pass||'Not active or unavailable'),'Manage booking: '+bookingManageUrl(b.id)]:[]),
 'Services: '+(p.serviceName||'Salon service'),'Date: '+(p.date||'—')+' · '+(p.time||'—')+' IST','Appointment window: '+bookingWindowLabel(b),'Professional: '+(p.stylistName||'Salon professional'),
 'Total Amount: INR '+total.toFixed(2),'Amount Paid: INR '+paid.toFixed(2),...(refundedPaise>0?['Refunded to Original Method: INR '+(refundedPaise/100).toFixed(2)]:[]),'Balance Due at Salon: INR '+balance.toFixed(2),...(p.paymentId?['Transaction ID: '+p.paymentId]:[]),'','This booking receipt is not a tax invoice. Salon policies apply.'].join('\n');
}
export function bookingShareUrl(b:Booking,salon?:Salon){return b.payload?.demo?'':'https://wa.me/?text='+encodeURIComponent(bookingReceipt(b,salon));}
export function downloadBookingFile(text:string,name:string,type:string){const url=URL.createObjectURL(new Blob([text],{type})),link=document.createElement('a');link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
