import { copyShareValue } from '../../lib/linkClipboard';
import {indiaDate,indiaDateLabel} from '../../lib/bookingDates';
import {isBookingServiceActive} from '../../lib/bookingSelection';
import {isRecord} from '../../lib/normalizeWorkspace';
import {bookingAdvanceAmount} from '../../lib/platformPayments';
import {CUSTOMER_APP_PUBLIC_PATH} from '../../lib/customerApp';
export type Service={id:string;name:string;category?:string;price:number;durationMinutes:number;description?:string;imageUrl?:string};
export type Stylist={workGallery?:import('../../types').StaffWorkPhoto[];expertiseServiceIds?:string[];experienceYears?:number;bio?:string;status?:string;id:string;name:string;role?:string;avatarUrl?:string;specialties?:string[];assignedServices?:string[];rating?:number};
export type Salon={slug:string;demoTemplateId?:string;content:{profile:any;services?:Service[];stylists?:Stylist[];gallery?:string[];policies?:Record<string,unknown>;loyaltyConfig?:any}};
export function isSalon(value: unknown): value is Salon {return isRecord(value)&&typeof value.slug==='string'&&isRecord(value.content)&&isRecord(value.content.profile);}
/**
 * Join key between a booking and a salon.
 *
 * The public catalogue no longer ships `owner_id` to anonymous readers, so
 * bookings are matched on the salon slug instead. Bookings created before the
 * payload carried a slug fall back to the server-resolved `salon_slug` column
 * (see migration 20261121130001); anything that still cannot be resolved
 * returns '' and simply does not match a card.
 */
export function salonSlugOf(booking:{payload?:any;slug?:string|null}|null|undefined):string{
  if(!booking)return '';
  const fromPayload=typeof booking.payload?.salonSlug==='string'?booking.payload.salonSlug:'';
  const direct=typeof booking.slug==='string'?booking.slug:'';
  return (fromPayload||direct).trim().toLowerCase();
}
export const findSalonForBooking=<T extends Salon>(salons:T[],booking:{payload?:any;slug?:string|null}|null|undefined):T|undefined=>{
  const slug=salonSlugOf(booking);
  return slug?salons.find(s=>s.slug.toLowerCase()===slug):undefined;
};
export type Booking={id:string;owner_id:string;status:string;slot_pass_code?:string|null;booking_reference?:string|null;slot_revision?:number;branch_id?:string|null;starts_at?:string;ends_at?:string;hold_expires_at?:string;web_checkout_method?:'online'|'venue'|null;total_amount?:number;advance_paid?:number;paid_amount?:number;remaining_amount?:number;payment_status?:string;payload:any};
export type Slot={time:string;label:string;available?:boolean;stylistId:string;branchId?:string;branchName?:string};
export const menu=(s:Salon)=>{const unique=new Map<string,Service>();for(const service of (Array.isArray(s?.content?.services)?s.content.services:[])){if(isBookingServiceActive(service)&&!unique.has(service.id))unique.set(service.id,service);}return [...unique.values()];};
export const staff=(s:Salon)=>Array.isArray(s?.content?.stylists)?s?.content?.stylists:[];
export const rupees=(n:unknown)=>'₹'+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2});
export const starting=(s:Salon)=>{const p=menu(s).map(x=>Number(x.price)).filter(Number.isFinite);return p.length?Math.min(...p):null;};
export const salonLink=(slug:string)=>(typeof location==='undefined'?'':location.origin)+CUSTOMER_APP_PUBLIC_PATH+'?site='+encodeURIComponent(slug);
export const istDate=(offset=0)=>indiaDate(offset);
export const dateLabel=(date:string)=>indiaDateLabel(date);
export const advance=(amount:number)=>bookingAdvanceAmount(amount);
export function coordinates(s:Salon):[number,number]|null{const p=s?.content?.profile;if(!p||p.latitude==null||p.longitude==null)return null;const lat=Number(p.latitude),lon=Number(p.longitude);return Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180?[lat,lon]:null;}
export function distanceFrom(point:[number,number]|null,s:Salon){const c=coordinates(s);if(!point||!c)return Infinity;const r=(v:number)=>v*Math.PI/180;const a=Math.sin(r(c[0]-point[0])/2)**2+Math.cos(r(point[0]))*Math.cos(r(c[0]))*Math.sin(r(c[1]-point[1])/2)**2;return 12742*Math.atan2(Math.sqrt(a),Math.sqrt(Math.max(0,1-a)));}
export const directions=(s:Salon)=>'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([s?.content?.profile?.address,s?.content?.profile?.city].filter(Boolean).join(', '));
export async function shareLink(url:string,title:string,text?:string){if(navigator.share)await navigator.share({url,title,text});else {await copyShareValue([text,url].filter(Boolean).join('\n'));return 'Link copied';}}
export function message(error:unknown){return error instanceof Error?error.message:typeof (error as any)?.message==='string'?(error as any).message:'Please check your connection and try again.';}
