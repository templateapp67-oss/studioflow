import { CUSTOMER_APP_PUBLIC_PATH } from './lib/customerApp';
import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Appointment, BusinessTypeId, SalonService } from './types';
import type { SalonWebsitePreviewProps } from './components/SalonWebsitePreview';
import { useCustomerProfile } from './components/customer/useCustomerProfile';
import { hasAuthErrorParams } from './lib/authEntry';
import { applyWebsiteFavicon, websiteFavicon } from './lib/websiteFavicon';
import { developmentTemplateForSiteSlug } from './lib/templateEntry';
import { SalonBookingsDialog } from './components/SalonBookingsDialog';
import { TawkPublicWidget } from './components/TawkPublicWidget';
import VoiceAssistantWidget from './components/VoiceAssistantWidget';
import { normalizeWorkspace, isRecord } from './lib/normalizeWorkspace';
import { messageOf, withTimeout } from './lib/asyncDeadline';
import { normalizeServices } from './lib/dermacureContent';
import { CustomerReferralBridge } from './components/CustomerReferralBridge';
import { supabase } from './lib/supabase';
import { applySeoMetadata } from './lib/useSeoMetadata';

const AuthPage = lazy(() => import('./components/AuthPage').then(m => ({ default: m.AuthPage })));
const WebsiteCustomerAccount = lazy(() => import('./components/WebsiteCustomerAccount').then(m => ({ default: m.WebsiteCustomerAccount })));
function Loading({text}:{text:string}){return <main role="status" className="min-h-screen flex items-center justify-center bg-[#f9f9ff]"><p>{text}</p></main>;}

// Shared published route: keep the platform workspace outside the hydration graph.
function readInitialPublishedSite(slug:string){
 if(typeof document==='undefined')return null;
 const element=document.getElementById('nexora-published-site-data');
 if(!element?.textContent)return null;
 try{
  const payload=JSON.parse(element.textContent);
  return payload?.slug===slug&&payload?.site&&typeof payload.site==='object'?payload.site:null;
 }catch{return null;}
}
export function PublishedWebsite({slug,session,previewComponent,devFallbackComponent}:{key?:React.Key;slug:string;session:Session|null;previewComponent:React.ComponentType<SalonWebsitePreviewProps>;devFallbackComponent?:React.ComponentType<{templateId:BusinessTypeId}>}){
 const customerAccount=useCustomerProfile(session,0);
 const [customerReferralReady,setCustomerReferralReady]=useState(false);
 useEffect(()=>setCustomerReferralReady(true),[]);
 const [showBookings,setShowBookings]=useState(false);
 const [site,setSite]=useState<any>(()=>readInitialPublishedSite(slug));const hasServerRenderedSite=useRef(Boolean(site));const [error,setError]=useState('');const [retry,setRetry]=useState(0);const [countdown, setCountdown] = useState(0);
 const [devFallbackTemplate,setDevFallbackTemplate]=useState<BusinessTypeId|null>(null);
 const [authMode,setAuthMode]=useState<'signin'|'signup'|null>(null);
 const siteQueryParams=new URLSearchParams(location.search||'');
 const stayOnSitePath=siteQueryParams.has('site')||siteQueryParams.has('s')||siteQueryParams.has('subdomain')||(Boolean(location.pathname)&&location.pathname.replace(/^\/+|\/+$/g,'').toLowerCase()===slug.toLowerCase())?`/?site=${encodeURIComponent(slug)}`:'/';

  useEffect(() => {
    if (!error) {
      setCountdown(0);
      return;
    }
    setCountdown(15);
    const timer = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) {
          setRetry(r => r + 1);
          return 15;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [error]);

 useEffect(()=>{if(!authMode)return;const previous=document.activeElement as HTMLElement|null;const dialog=document.querySelector<HTMLElement>('[role=dialog][aria-label="Customer account"]');dialog?.querySelector<HTMLElement>('input,button')?.focus();const keyboard=(event:KeyboardEvent)=>{if(event.key==='Escape')setAuthMode(null);if(event.key==='Tab'&&dialog){const items=Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),a[href]'));const first=items[0],last=items.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}};document.addEventListener('keydown',keyboard);return()=>{document.removeEventListener('keydown',keyboard);previous?.focus();};},[authMode]);
 useEffect(()=>{if(customerReferralReady&&!session&&hasAuthErrorParams(location.search||'',location.hash||'')&&!authMode)setAuthMode('signin');},[customerReferralReady,session?.user?.id,authMode]);
 useEffect(()=>{if(session)setAuthMode(null);},[session?.user?.id]);
 useEffect(()=>{let active=true,loaded=Boolean(site)||hasServerRenderedSite.current,ticket=0;
   const refresh=async()=>{if(document.hidden)return;const request=++ticket;
   // A stalled read used to leave the published site on "Loading salon
   // website…" forever. Every read now has a deadline and surfaces the retry UI.
   let loadedRow:{data:any;error:any};
   // Public storefront read: the projection view omits owner_id, so an
   // anonymous visitor never receives a salon's owner UUID.
   try{loadedRow=await withTimeout(supabase.from('public_salon_websites').select('content').eq('slug',slug).maybeSingle(),15000,'Loading this salon website');}
   catch(deadline){loadedRow={data:null,error:{message:messageOf(deadline,'This salon website took too long to respond. Retrying will try again.')}};}
   const {data,error}=loadedRow;if(!active||request!==ticket)return;
   if(error){if(!loaded){setDevFallbackTemplate(null);setError(error.message||'Could not load this salon website.');}return;}
   if(!data){if(!loaded){const fallback=devFallbackComponent?developmentTemplateForSiteSlug(slug,import.meta.env.DEV):null;if(fallback){setDevFallbackTemplate(fallback.id);setError('');}else{setDevFallbackTemplate(null);setError('This salon website is not published.');}}return;}
   setDevFallbackTemplate(null);
   let parsedContent = data.content;
   if (typeof data.content === 'string') {
     try {
       parsedContent = JSON.parse(data.content);
     } catch (e) {
       console.error('Failed to parse salon website content:', e);
       if(!loaded) setError('The website content is invalid.');
       return;
     }
   }
   if(!isRecord(parsedContent)||!isRecord(parsedContent.profile)){if(!loaded)setError('The salon profile is missing from this website. Please ask the owner to publish it again.');return;}
   loaded=true;setError('');hasServerRenderedSite.current=false;setSite((prev:any)=>JSON.stringify(prev)===JSON.stringify(parsedContent)?prev:parsedContent);};
  // The SSR document already contains this exact public site payload. Avoid
  // immediately downloading the same content a second time during hydration.
  if(!hasServerRenderedSite.current)void refresh();const channel=supabase.channel(`public-site-${slug}`).on('postgres_changes',{event:'UPDATE',schema:'public',table:'studioflow_websites',filter:`slug=eq.${slug}`},()=>void refresh()).subscribe();const interval=setInterval(()=>void refresh(),60000);const browserWindow=typeof window!=='undefined'&&typeof window.addEventListener==='function'?window:null;const browserDocument=typeof document!=='undefined'&&typeof document.addEventListener==='function'?document:null;browserWindow?.addEventListener('focus',refresh);browserDocument?.addEventListener('visibilitychange',refresh);return()=>{active=false;void supabase.removeChannel(channel);clearInterval(interval);browserWindow?.removeEventListener('focus',refresh);browserDocument?.removeEventListener('visibilitychange',refresh);};
 },[slug,retry]);
  const locationKey = typeof window !== 'undefined' ? `${window.location.pathname}|${window.location.search}` : '';
  useEffect(()=>{
    if(!site?.profile)return;
    let canonical=site.profile.seo?.canonicalUrl;
    if(!canonical&&typeof window!=='undefined'&&typeof window.location?.href==='string'&&window.location.href){
      try{
        const currentUrl=new URL(window.location.href);
        const selector=currentUrl.searchParams.get('site')||currentUrl.searchParams.get('s')||currentUrl.searchParams.get('subdomain');
        canonical=selector?currentUrl.origin+'/?site='+encodeURIComponent(selector):currentUrl.origin+currentUrl.pathname;
      }catch{
        // Non-browser test harnesses may expose a partial location object.
      }
    }
    const cleanupSeo = applySeoMetadata(site.profile,canonical);
    const restoreIcon = applyWebsiteFavicon(document, websiteFavicon(site.branding, site.profile));
    return () => {
      cleanupSeo();
      restoreIcon();
    };
  },[site?.profile, locationKey]);
 if(devFallbackTemplate&&devFallbackComponent){const Fallback=devFallbackComponent;return <Fallback templateId={devFallbackTemplate}/>;}
 if(error)return <main className="p-10"><h1 className="text-2xl font-bold">Website unavailable</h1><p>{error.includes('not published') ? 'The salon owner has not published this website yet.' : error}</p><p className="text-sm text-slate-500 mt-2">Retrying automatically in {countdown} seconds...</p><div className="mt-4 flex flex-col gap-3"><div className="flex gap-3"><button className="primary-action" onClick={()=>{setError('');setSite(null);setRetry(r=>r+1);}}>Try again</button><a className="secondary-action" href="/">Open NEXORA</a></div><details className="mt-4 p-4 border rounded-xl"><summary className="font-semibold cursor-pointer">Need help publishing?</summary><p className="mt-2 text-sm text-slate-600">If you are the salon owner, please sign in to your Salon Workspace, complete the setup, and click the 'Publish' button in the dashboard to make your website live.</p></details></div></main>;
 if(!site)return <Loading text="Loading salon website…" />;
 const book=async(apt:Appointment)=>{if(!session){setAuthMode('signin');throw new Error('Please log in or create a customer account to continue your booking.');}if(typeof apt.requestId!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(apt.requestId))throw new Error('This booking session is missing its retry-safe request ID. Close the booking form and start again.');const isAura=site?.profile?.businessType==='unisex_salon';const isMens=site?.profile?.businessType==='mens_hair_studio';const rpc=isMens?'studioflow_mens_book':apt.branchId?(apt.couponCode?'studioflow_branch_coupon_book':'studioflow_branch_book'):(apt.couponCode?(isAura?'studioflow_aura_coupon_book':'studioflow_coupon_book'):'studioflow_book');const request={...apt,requestId:apt.requestId};const {data,error}=await supabase.rpc(rpc,{p_slug:slug,p_request:request});if(error)throw error;return data?.payload||data;};
 // The SSR payload is already normalized by renderPublishedSalonHtml.
 // Re-normalizing it before hydration can mutate demo flags, reviews, gallery
 // and catalogue defaults, so the first browser tree no longer matches HTML.
 // Use the exact serialized fields for hydration; later live refreshes return
 // the raw public view row and continue through normalizeWorkspace below.
 const PreviewComponent=previewComponent;
 const content=hasServerRenderedSite.current&&site?{
  profile:site.profile,
  services:Array.isArray(site.services)?site.services:[],
  stylists:Array.isArray(site.stylists)?site.stylists:[],
  loyaltyConfig:site.loyaltyConfig,
  extras:{
   gallery:Array.isArray(site.gallery)?site.gallery:[],
   policies:site.policies&&typeof site.policies==='object'?site.policies:{},
   whiteLabel:site.branding&&typeof site.branding==='object'?site.branding:{},
  },
 }:normalizeWorkspace({...site,extras:{gallery:site.gallery,policies:site.policies,whiteLabel:site.branding}});
 return <><div className="bg-white border-b px-4 py-2 flex justify-between gap-3 text-xs"><a className="text-violet-600 font-semibold" href={CUSTOMER_APP_PUBLIC_PATH+'?site='+encodeURIComponent(slug)}>Open this salon in Nexora App ↗</a><a className="text-violet-600" href={CUSTOMER_APP_PUBLIC_PATH+'?tab=bookings'}>My Bookings</a></div>{showBookings&&<SalonBookingsDialog profile={{...content.profile,subdomain:slug}} onClose={()=>setShowBookings(false)}/>}{authMode&&<div className="fixed inset-0 z-[100] bg-black/50 p-4 flex items-center justify-center" onClick={()=>setAuthMode(null)}><section role="dialog" aria-modal="true" aria-label="Customer account" className="bg-white text-slate-900 rounded-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto p-4" onClick={e=>e.stopPropagation()}><button className="secondary-action mb-3" onClick={()=>setAuthMode(null)}>Close</button>{session?<Suspense fallback={<p role="status">Loading account settings…</p>}><WebsiteCustomerAccount session={session} account={customerAccount}/></Suspense>:<Suspense fallback={<p role="status">Loading customer sign-in…</p>}><AuthPage key={authMode} compact customerMode initialMode={authMode} returnSlug={slug} redirectPathOverride={stayOnSitePath}/></Suspense>}</section></div>}<Suspense fallback={<main role="status">Loading salon website…</main>}><PreviewComponent key={slug} customerSignedIn={customerReferralReady&&!!session} customerName={customerReferralReady?(customerAccount.profile.full_name||session?.user.user_metadata?.full_name||'My account'):'My account'} customerPhotoUrl={customerReferralReady?customerAccount.photoUrl:''} onCustomerSignOut={()=>{void supabase.auth.signOut({scope:'local'});}} onCustomerAccount={mode=>setAuthMode(mode||'signin')} profile={{...content.profile,subdomain:slug}} services={!customerReferralReady&&hasServerRenderedSite.current?content.services:normalizeServices<SalonService>(content.services,'published site services')} stylists={content.stylists} gallery={content.extras.gallery} policies={site.policies} branding={site.branding} loyaltyConfig={site.loyaltyConfig} onAddAppointment={book} readOnly live /></Suspense><TawkPublicWidget slug={slug} /><VoiceAssistantWidget slug={slug} />{customerReferralReady&&<CustomerReferralBridge/>}</>;
}
