import React,{useEffect,useRef,useState} from 'react';
import {supabase} from '../lib/supabase';
import {bookingAdvanceAmount,bookingRemainingAmount} from '../lib/platformPayments';
export type CouponQuote={claimId:string;code:string;title:string;originalPrice:number;discountAmount:number;finalPrice:number;advanceAmount:number};
export function useBookingCoupon(slug:string,services:string[],quoteRpc:string='studioflow_coupon_quote'){
 const scope=JSON.stringify([slug,services]);const [code,setCode]=useState(''),[result,setResult]=useState<{scope:string;quote:CouponQuote}|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const request=useRef(0),alive=useRef(true);const currentScope=useRef(scope);currentScope.current=scope;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;request.current++}},[]);
 useEffect(()=>{request.current++;setResult(null);setBusy(false);setNotice('')},[scope]);
 function change(value:string){request.current++;setCode(value.toUpperCase());setResult(null);setBusy(false);setNotice('')}
 async function apply(){const token=++request.current;setBusy(true);setNotice('');setResult(null);try{const {data,error}=await supabase.rpc(quoteRpc,{p_slug:slug,p_services:services,p_code:code.trim()});if(!alive.current||token!==request.current||scope!==currentScope.current)return;if(error)throw error;if(!data||!Number.isFinite(data.finalPrice)||!Number.isFinite(data.discountAmount))throw new Error('Coupon quote unavailable. Please retry.');setResult({scope,quote:data});setCode(data.code);setNotice('Coupon applied! Final booking mein server dobara verify karega.')}catch(error){if(alive.current&&token===request.current&&scope===currentScope.current)setNotice(error instanceof Error?error.message:(error as any)?.message||'Could not apply coupon.')}finally{if(alive.current&&token===request.current)setBusy(false)}}
 return {code,change,apply,remove:()=>change(''),quote:result?.scope===scope?result.quote:null,busy,notice};
}
const money=(n:number)=>'₹'+n.toLocaleString('en-IN',{maximumFractionDigits:2});
export function CouponPriceSummary({quote}:{quote:CouponQuote}){
 const isFree=Number(quote.finalPrice)===0;
 const advance=isFree?0:Number.isFinite(Number(quote.advanceAmount))&&Number(quote.advanceAmount)>0?Number(quote.advanceAmount):bookingAdvanceAmount(quote.finalPrice);
 const remaining=isFree?0:bookingRemainingAmount(quote.finalPrice,advance);
 return <><dl className="sf-coupon-summary" aria-label="Coupon price breakdown">{[
  ['Coupon discount · '+quote.code,'−'+money(quote.discountAmount)],
  ['Discounted total amount',money(quote.finalPrice)],
  ['Advance payable now (25%)',money(advance)],
  ['Remaining balance (Pay at salon)',money(remaining)],
 ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{isFree&&<p role="status" className="text-xs text-emerald-700 font-medium mt-1">100% discount applied — no Razorpay payment required.</p>}</>;
}
export function BookingCoupon({coupon,disabled=false}:{coupon:ReturnType<typeof useBookingCoupon>;disabled?:boolean}){return <section className="sf-coupon-box"><h3>Promo / loyalty coupon code</h3><p>Salon promotion code (e.g. AURA10, ZIYA15) ya Customer Rewards se issued voucher code enter karke Apply karein. Server discount calculate karke 25% advance aur remaining salon balance dikhaayega aur booking confirm hone par hi redemption save karega.</p><div className="sf-coupon-entry"><label>Coupon code<input aria-label="Coupon code" placeholder="Enter coupon or reward code" value={coupon.code} maxLength={100} disabled={disabled||coupon.busy} onChange={e=>coupon.change(e.target.value)}/></label><button type="button" disabled={disabled||coupon.busy||!coupon.code.trim()} onClick={()=>void coupon.apply()}>{coupon.busy?'Checking…':'Apply coupon'}</button>{coupon.code&&<button type="button" disabled={disabled||coupon.busy} onClick={coupon.remove}>Remove coupon</button>}</div>{coupon.code.trim()&&!coupon.quote&&!coupon.busy&&<p>Continue karne se pehle coupon Apply karein ya remove karein.</p>}{coupon.notice&&<p role="status" aria-live="polite">{coupon.notice}</p>}{coupon.quote&&<CouponPriceSummary quote={coupon.quote}/>}</section>}
