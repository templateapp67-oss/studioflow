import { BookingNotificationInbox } from './components/BookingNotificationInbox';
import {TemplateBookingPreview} from './lib/templateBookingPreview';
import { OwnerDraftBookingPreview } from './lib/ownerBookingPreview';
import { AuthMfaChallenge } from './components/AuthMfa';
import './app.css';
import type { MensWorkspace } from './components/keshkraft/KeshKraftEditor';
import {MENS_LOYALTY,MENS_STAFF} from './lib/keshkraft';
import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useAuthSession } from './lib/useAuthSession';
import { appendAuthErrorParams, clearOAuthIntent, consumeOAuthCallbackForwarded, hasAuthCallbackFragment, hasAuthCallbackQuery, hasAuthErrorParams, hasOAuthExchangeParams, markOAuthCallbackForwarded, readAuthUrlError, readOAuthIntent } from './lib/authEntry';
import { isBillingInterval, isPricingPlanId, pricingResumePath } from './lib/nexoraPricing';
import { trackNexoraFunnel } from './lib/nexoraFunnelTracking';
import { metadataRole, OWNER_DASHBOARD_PATH, ownerDestination, ownerEntryView, readOwnerSiteState, readOwnerWebsite, readOwnerWebsiteSlug, roleMetadata } from './lib/authRole';
import { OWNER_OVERVIEW_MODULE } from './lib/ownerNavigation';
import { workspaceSnapshot, sameWorkspace, mergeWorkspace, revisionConflict, conflictMessage, type ConflictChoice } from './lib/workspaceSync';
import { clearWorkspaceRecovery, readWorkspaceRecovery, readWorkspaceUiState, saveWorkspaceRecovery, writeWorkspaceUiState } from './lib/workspacePersistence';
import { readWorkspaceRecoveryDraft, saveWorkspaceRecoveryDraft, clearWorkspaceRecoveryDraft } from './lib/workspaceDraftStore';
import { parsePublishedWebsite, publishSalonWebsite, publishingErrorDiagnostics, runOptionalPublishTracking } from './lib/publishing';
import { useCustomerProfile } from './components/customer/useCustomerProfile';
import { applyWebsiteFavicon, websiteFavicon } from './lib/websiteFavicon';
import { hasExplicitSiteQuery, isPlatformRootHost, isStorefrontRootHost, resolveSiteSlug } from './lib/resolveSite';
import { CATEGORY_TEMPLATES } from './categoryTemplates';
import { nexoraName } from './components/nexora/NexoraBrand';
import { upgradeBeautyParlourTemplate, upgradeLegacyBeautyParlourStylists } from './lib/roopMahalReference';
import { upgradeNailStudioTemplate } from './lib/pinkyNails';
import { upgradeMakeupStudioTemplate } from './lib/vogueNoir';
import { upgradeMassageWellnessTemplate } from './lib/bodhiTree';
import { upgradeHairColoringTemplate } from './lib/prismChroma';
import { upgradeShringaarTemplate } from './lib/shringaarRoyal';
import { upgradeArchFlutterTemplate } from './lib/archFlutter';
import { upgradeUnisexSalonTemplate } from './lib/auraUnisex';
import { applyCustomizerConfig, isArchFlutterTemplate, type ArchFlutterCustomizerConfig, type CustomizerWorkspace } from './lib/archFlutterCustomizer';
import { isVedaTemplate } from './lib/vedaSanjeevaniCustomizer';
import { developmentTemplateForSiteSlug, requestedTemplate, templateDraft } from './lib/templateEntry';
import { BusinessNotificationLink } from './components/BusinessNotificationLink';

import { isNotificationConnectPath } from './lib/notificationConnect';
import { SalonBookingsDialog } from './components/SalonBookingsDialog';
import { TawkPublicWidget } from './components/TawkPublicWidget';
import VoiceAssistantWidget from './components/VoiceAssistantWidget';
import { loadScreen } from './lib/loadScreen';
import { ensureTemplate12Seeded, syncIronInkWorkspace } from './templates/iron-ink/api';
import { useTemplate12Sync } from './hooks/useTemplate12Sync';


import { Rocket, Sliders } from 'lucide-react';
import { UnifiedTemplateActionButton, type TemplateAction } from './components/template-preview/TemplatePreviewChrome';
import { servicesForTemplate, withPairedServiceImages } from './lib/serviceCatalogue';
import { applyTemplateDesign } from './lib/templateSelection';
import { normalizeWorkspace, isRecord } from './lib/normalizeWorkspace';
import { bootstrapSalonAccount, loadTemplateCatalogue } from './lib/accountBootstrap';
import { messageOf, withTimeout } from './lib/asyncDeadline';
import { normalizeServices } from './lib/dermacureContent';
import { AccountLoading } from './components/AccountLoading';
import { AppView, SalonProfile, SalonService, Stylist, Appointment, ClientRecord, BusinessTypeId, LoyaltyConfig, CategoryTemplateConfig } from './types';
import { INITIAL_SALON_PROFILE } from './mockData';
import { calculateLoyaltyTier, DEFAULT_LOYALTY_CONFIG } from './loyaltyData';
import { ACCENT_PALETTES, applyPrimaryAccentCssVar, AccentPaletteKey } from './themeAccents';
import { Header } from './components/Header';
import { DEFAULT_EXTRAS } from './lib/workspaceDefaults';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { AuthPage } from './components/AuthPage';

import { useCustomerWelcomeDelivery } from './components/CustomerWelcomeDelivery';

import { isCustomerInviteEntry, clearCustomerReferral } from './lib/customerReferral';
import { CustomerReferralBridge } from './components/CustomerReferralBridge';
import { readGoogleOAuthIntent, clearGoogleOAuthIntent, isNewGoogleAccount, type GoogleOAuthIntent } from './lib/googleOAuth';
import { cleanGoogleSignupValues, googleSignupWhatsApp, missingGoogleSignupFields, type GoogleSignupValues } from './lib/googleProfileCompletion';
import { checkOwnerSignupNames, normalizeOwnerSignupName, ownerSignupNameConflict, OwnerSignupNameConflict } from './lib/ownerSignupNames';
import { ProfileCompletionGate } from './components/ProfileCompletionGate';
import { authModeForPath, isAuthEntryPath, isPlainOwnerAuthLocation } from './lib/authRoutes';
import { CUSTOMER_APP_PUBLIC_PATH, isCustomerAppPath } from './lib/customerApp';

import { supabase, captureReferral, websiteLink } from './lib/supabase';
import { applySeoMetadata } from './lib/useSeoMetadata';
import { applyNoIndexMetadata, applyPublicSeoMetadata, hasNoIndexPathPrefix, hasNoIndexQueryParams, NEXORA_HOME_SEO, NEXORA_LOGIN_SEO } from './lib/publicSeo';
import { loadApplicationFonts } from './lib/loadApplicationFonts';
import type { SalonWebsitePreviewProps } from './components/SalonWebsitePreview';

type Template12WorkspaceDraft = { profile: SalonProfile; services: SalonService[]; stylists: Stylist[]; galleryUrls: string[] };

// Secondary owner/customer views use the existing App Suspense boundary.
// Keep PublishedWebsite's synchronous hydration dependencies unchanged.
const KeshKraftEditor = lazy(() => loadScreen(() => import('./components/keshkraft/KeshKraftEditor').then(m => ({ default: m.KeshKraftEditor }))));
const NotificationConnectPage = lazy(() => loadScreen(() => import('./components/NotificationConnectPage').then(m => ({ default: m.NotificationConnectPage }))));
const CustomerBookings = lazy(() => loadScreen(() => import('./components/CustomerBookings').then(m => ({ default: m.CustomerBookings }))));
const CustomerInvitePage = lazy(() => loadScreen(() => import('./components/CustomerInvitePage').then(m => ({ default: m.CustomerInvitePage }))));
const CustomerApp = lazy(() => loadScreen(() => import('./components/CustomerApp').then(m => ({ default: m.CustomerApp }))));
const WebsitePublishPanel = lazy(() => loadScreen(() => import('./components/WebsitePublishPanel').then(m => ({ default: m.WebsitePublishPanel }))));
const WebsiteDeviceFrame = lazy(() => loadScreen(() => import('./components/WebsiteDeviceFrame').then(m => ({ default: m.WebsiteDeviceFrame }))));

const WebsiteCustomerAccount = lazy(() => import('./components/WebsiteCustomerAccount').then(m => ({ default: m.WebsiteCustomerAccount })));
const LandingPage = lazy(() => loadScreen(() => import('./components/LandingPage').then(m => ({ default: m.LandingPage ?? (m as unknown as { default: typeof m.LandingPage }).default }))));
const PublicHomepage = lazy(() => loadScreen(() => import('./components/PublicHomepage').then(m => ({ default: m.PublicHomepage }))));
const OnboardingWizard = lazy(() => loadScreen(() => import('./components/OnboardingWizard').then(m => ({ default: m.OnboardingWizard }))));
const SalonWebsitePreview = lazy(() => loadScreen(() => import('./components/SalonWebsitePreview').then(m => ({ default: m.SalonWebsitePreview }))));
const SaaSDashboard = lazy(() => loadScreen(() => import('./components/SaaSDashboard').then(m => ({ default: m.SaaSDashboard }))));
const OwnerWorkspace = lazy(() => loadScreen(() => import('./components/OwnerWorkspace').then(m => ({ default: m.OwnerWorkspace }))));
/** Template 13 (Arch & Flutter) only: the dedicated customizer drawer. */
const ArchFlutterCustomizerGate = lazy(() => loadScreen(() => import('./components/arch-flutter-customizer/ArchFlutterCustomizerGate').then(m => ({ default: m.ArchFlutterCustomizerGate }))));
/** Template 14 (Veda Sanjeevani) only: the Ayurvedic customizer drawer. */
const VedaCustomizerGate = lazy(() => loadScreen(() => import('./components/veda-sanjeevani/VedaCustomizerGate').then(m => ({ default: m.VedaCustomizerGate }))));

export default function App(){
  useEffect(() => loadApplicationFonts(), []);
  return <AppErrorBoundary><Suspense fallback={<Loading text="Loading NEXORA…" />}><CustomerReferralBridge/><Application /></Suspense></AppErrorBoundary>;
}
function readRecoveryFlag(){try{return sessionStorage.getItem('studioflow_recovery')==='1';}catch{return false;}}

/**
 * Write the profile a Google sign-up promised.
 *
 * Shared by the OAuth return effect and `ProfileCompletionGate`, so the two
 * paths cannot drift: the same customer RPC/referral claim and the same owner
 * `profiles` row are used whether the details arrived with the OAuth redirect
 * or were collected afterwards.
 */
async function applyGoogleSignupProfile(intent:GoogleOAuthIntent,values:GoogleSignupValues,userId:string):Promise<void>{
 const missing=missingGoogleSignupFields(intent.role,values);
 if(missing.length)throw new Error(`Google sign-up is missing ${missing.join(', ')}.`);
 const fullName=intent.role==='owner'?normalizeOwnerSignupName(values.fullName):values.fullName.trim();
 const whatsappNumber=googleSignupWhatsApp(values);
 if(intent.role==='customer'){
  const metadata={
   full_name:fullName,
   date_of_birth:values.dateOfBirth,
   whatsapp_number:whatsappNumber,
   customer_referral_code:intent.referralCode,
   role:'customer',
   source:'studioflow',
  };
  const updated=await supabase.auth.updateUser({data:metadata});
  if(updated.error)throw new Error(updated.error.message);
  const profile=await supabase.rpc('studioflow_customer_update_details',{
   p_name:fullName,
   p_phone:whatsappNumber,
   p_whatsapp:whatsappNumber,
   p_birth_date:values.dateOfBirth,
  });
  if(profile.error)throw new Error(profile.error.message);
  if(intent.referralCode){
   const referral=await supabase.rpc('studioflow_customer_claim_ref',{p_code:intent.referralCode});
   if(referral.error)throw new Error(referral.error.message);
   if(typeof window!=='undefined')window.dispatchEvent(new Event('nexora-customer-rewards-updated'));
  }
  return;
 }
 const salonName=normalizeOwnerSignupName(values.salonName);
 const issues=await checkOwnerSignupNames(fullName,salonName);
 if(issues.fullName||issues.salonName)throw new OwnerSignupNameConflict(issues);
 const profile=await supabase.from('profiles').update({full_name:fullName,salon_name:salonName}).eq('id',userId).select('id').maybeSingle();
 if(profile.error){
  const conflict=ownerSignupNameConflict(profile.error);
  if(conflict.fullName||conflict.salonName)throw new OwnerSignupNameConflict(conflict);
  throw new Error(profile.error.message);
 }
 if(!profile.data)throw new Error('Your salon profile was not found. Please retry Google sign-up.');
 const updated=await supabase.auth.updateUser({data:{full_name:fullName,salon_name:salonName,role:'owner',source:'studioflow'}});
 if(updated.error)throw new Error(updated.error.message);
}

/**
 * Record a finished onboarding wizard on the profile.
 *
 * `profiles.onboarding_completed` is the routing flag the sign-in redirect and
 * `get_onboarding_progress()` read, but nothing in the app ever set it — it
 * stayed false for every owner who finished the wizard. The website row stays
 * the primary signal (`readOwnerSiteState`), so a failure here must never block
 * the owner: the promise is deliberately fire-and-forget.
 */
async function markOwnerOnboardingComplete(userId:string):Promise<void>{
 try{
  // PostgREST reports the failure in `error` rather than rejecting; both outcomes
  // are ignored here because routing reads the published website row first.
  await supabase.from('profiles').update({onboarding_completed:true}).eq('id',userId);
 }catch{/* routing falls back to the website row */}
}

/** Remove referral/auth entry parameters after their values have been captured.
 * This keeps a callback URL from replaying an old referral on the next render.
 */
function clearReferralAuthQueryParams(){
 if(typeof window==='undefined')return;
 const url=new URL(window.location.href);
 const authMode=url.searchParams.get('auth');
 const preserveAuthMode=authMode==='signin'||authMode==='signup'||authMode==='forgot';
 if(!url.searchParams.has('ref')&&(!url.searchParams.has('auth')||preserveAuthMode))return;
 url.searchParams.delete('ref');
 if(!preserveAuthMode)url.searchParams.delete('auth');
 window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
}
function Application() {
 const [,setLocationTick]=useState(0);
 useEffect(()=>{
  const onPopState=()=>setLocationTick(tick=>tick+1);
  window.addEventListener('popstate',onPopState);
  return()=>window.removeEventListener('popstate',onPopState);
 },[]);
 const [account,setAccount]=useState<any>(null); const [templates,setTemplates]=useState<CategoryTemplateConfig[]>([]);
 const [error,setError]=useState(''); const [retry,setRetry]=useState(0);
 const [skipReferral,setSkipReferral]=useState(false);
 const [recovery,setRecovery]=useState(()=>readRecoveryFlag()||new URLSearchParams(location.search).has('recovery')||new URLSearchParams(location.hash.slice(1)).get('type')==='recovery');
 const [inviteEntry]=useState(isCustomerInviteEntry);
 const customerApp=isCustomerAppPath(location.pathname)||new URLSearchParams(location.search).has('app');
 const customer=new URLSearchParams(location.search).has('customer');
 // `/sign-in` and `/sign-up` are aliases of the same auth document, so all
 // three land on `AuthPage` and keep their own mode — even on salon subdomains
 // where `/` serves the published storefront unless `?site=` was requested explicitly.
 const isLoginRoute=isAuthEntryPath(location.pathname);
 const currentLocation=typeof location==='undefined'?undefined:location;
 const slug=isLoginRoute&&!hasExplicitSiteQuery(location.search)?null:resolveSiteSlug(currentLocation);
 const storefrontRootHost=isStorefrontRootHost(currentLocation);
 const entryTemplate=requestedTemplate(location.search);
 const createTemplate=new URLSearchParams(location.search).get('create')==='1';
 const ownerSlug=new URLSearchParams(location.search).get('owner');
 // Legacy root auth/create/owner/panel links keep working; new public links use /login explicitly.
 const reservedRootEntry=customer||recovery||!!ownerSlug||!!entryTemplate||createTemplate||new URLSearchParams(location.search).has('panel');
 const [authCallbackEntry]=useState(()=>hasAuthCallbackQuery(location.search)||hasAuthCallbackFragment(location.hash));
 const [oauthCallbackReturn]=useState(()=>hasOAuthExchangeParams(location.search,location.hash)||consumeOAuthCallbackForwarded());
 const authEntry=isLoginRoute||reservedRootEntry||authCallbackEntry||hasAuthCallbackQuery(location.search)||hasAuthCallbackFragment(location.hash);
 const publicHomeRoute=location.pathname==='/'&&!slug&&!customer&&!customerApp&&!inviteEntry&&!recovery&&!ownerSlug&&!entryTemplate&&!createTemplate&&!authEntry;
 const [oauthIntentPending,setOauthIntentPending]=useState(()=>location.pathname==='/'&&!slug&&!customer&&!customerApp&&!inviteEntry&&!ownerSlug&&!createTemplate&&authCallbackEntry&&Boolean(readOAuthIntent()));
 const pricingParams=new URLSearchParams(location.search);
 const pricingPlanId=pricingParams.get('pricing_plan');
 const pricingBilling=pricingParams.get('billing_interval');
 const onRecovery=useCallback(()=>{try{sessionStorage.setItem('studioflow_recovery','1');}catch{}setRecovery(true);},[]);
 const {session,ready:authReady,error:authError,mfa,retryMfa,retrySession}=useAuthSession(onRecovery);
 // Resume authenticated owners at the workspace root. Saved UI state (view, module,
 // wizard step, preview and dashboard tab) is applied below when it exists; older
 // owners without that cache still enter their existing workspace rather than the marketing page.
 const resumeWorkspaceEntry=Boolean(session?.user?.id&&publicHomeRoute&&metadataRole(session.user.user_metadata)!=='customer');
 const pricingRedirectTarget=session&&!recovery&&isPricingPlanId(pricingPlanId)?pricingResumePath({planId:pricingPlanId,billingInterval:isBillingInterval(pricingBilling)?pricingBilling:'annual'}):'';
 // Google owner sign-in returning to a plain platform /login, /sign-in or /sign-up callback
 // replaces history with `/` once the OAuth intent is consumed. Storefront subdomains (where `/`
 // is the customer site), direct `/login` workspace entries and cross-tab auth events stay out.
 const plainOwnerLoginEntry=!slug&&isPlatformRootHost(currentLocation)&&!storefrontRootHost&&!customer&&!customerApp&&!inviteEntry&&!recovery&&!ownerSlug&&!createTemplate&&!entryTemplate&&isPlainOwnerAuthLocation(location.pathname,location.search);
 const pendingGoogleIntent=oauthCallbackReturn?readGoogleOAuthIntent():null;
 const ownerSignInRedirectTarget=session&&plainOwnerLoginEntry&&!pricingRedirectTarget&&pendingGoogleIntent?.role==='owner'&&pendingGoogleIntent?.mode==='signin'?'/':'';
 const [googleOAuthStatus,setGoogleOAuthStatus]=useState<'idle'|'processing'|'incomplete'|'error'>('idle');
 const [googleOAuthMessage,setGoogleOAuthMessage]=useState('');
 const [googleOAuthRetry,setGoogleOAuthRetry]=useState(0);
 // Details a Google sign-up still owes before the profile can be written.
 const [googleProfileGate,setGoogleProfileGate]=useState<{intent:GoogleOAuthIntent;values:GoogleSignupValues}|null>(null);
 const [googleGateBusy,setGoogleGateBusy]=useState(false);
 const [googleGateError,setGoogleGateError]=useState('');
 useEffect(()=>{
  if(!authReady)return;
  const intent=readOAuthIntent();
  if(location.pathname==='/'&&!slug&&!customer&&!customerApp&&!inviteEntry&&!ownerSlug&&!createTemplate&&authCallbackEntry&&intent){
   clearOAuthIntent();
   if(intent.path!=='/'){
    const hasErrors=hasAuthErrorParams(location.search,location.hash);
    if(!hasErrors&&hasOAuthExchangeParams(location.search,location.hash))markOAuthCallbackForwarded();
    const nextTarget=!session&&hasErrors?appendAuthErrorParams(intent.path,location.search,location.hash):intent.path;
    location.replace(nextTarget);
    return;
   }
  }
  setOauthIntentPending(false);
  if(intent&&(isLoginRoute||customerApp||customer||slug||inviteEntry||ownerSlug||createTemplate||session||!authCallbackEntry)){
   clearOAuthIntent();
  }
 },[authReady,session?.user?.id,slug,customer,customerApp,inviteEntry,ownerSlug,createTemplate,isLoginRoute,authCallbackEntry]);
 useEffect(()=>{
  // A Google owner sign-up must finish writing the submitted salon details
  // before a pricing deep link can navigate away and discard its OAuth intent.
  const awaitingGoogleSignupProfile=Boolean(
   oauthCallbackReturn&&session&&pendingGoogleIntent?.role==='owner'&&pendingGoogleIntent?.mode==='signup'
  );
  if(!authReady||oauthIntentPending||!pricingRedirectTarget||awaitingGoogleSignupProfile||googleOAuthStatus==='processing'||googleOAuthStatus==='incomplete'||googleOAuthStatus==='error')return;
  clearGoogleOAuthIntent();
  clearOAuthIntent();
  location.replace(pricingRedirectTarget);
 },[authReady,oauthIntentPending,pricingRedirectTarget,oauthCallbackReturn,session?.user?.id,pendingGoogleIntent?.mode,pendingGoogleIntent?.role,googleOAuthStatus]);
 useEffect(()=>{
  if(!authReady||oauthIntentPending||!ownerSignInRedirectTarget||!session)return;
  let active=true;
  // Owners who have not finished a website continue into the creation wizard
  // instead of landing on an empty workspace.
  void readOwnerSiteState(session.user.id).then(state=>{
   if(!active)return;
   clearGoogleOAuthIntent();
   clearOAuthIntent();
   location.replace(ownerDestination(state));
  });
  return()=>{active=false;};
 },[authReady,oauthIntentPending,ownerSignInRedirectTarget,session?.user?.id]);
 useEffect(()=>{
  if(!authReady||oauthIntentPending||ownerSignInRedirectTarget)return;
  if(!session){
   if(!hasOAuthExchangeParams(location.search,location.hash))clearGoogleOAuthIntent();
   setGoogleOAuthStatus('idle');
   setGoogleOAuthMessage('');
   return;
  }
  if(!oauthCallbackReturn){
   clearGoogleOAuthIntent();
   setGoogleOAuthStatus('idle');
   setGoogleOAuthMessage('');
   return;
  }
  const intent=readGoogleOAuthIntent();
  if(!intent){setGoogleOAuthStatus('idle');return;}
  let active=true;
  setGoogleOAuthStatus('processing');setGoogleOAuthMessage('');
  void (async()=>{
   if(intent.mode==='signup'){
    // OAuth may return an existing Google identity even from the Sign up tab.
    // Only populate profile fields when Supabase created the auth user after
    // this exact signup attempt began; otherwise this is an ordinary sign-in.
    if(!isNewGoogleAccount(intent,session.user.created_at)){
     // This Google identity already existed. Discard signup-only attribution too.
     if(intent.role==='customer')clearCustomerReferral();
     else {try{localStorage.removeItem('studioflow_pending_ref');}catch{}}
     clearReferralAuthQueryParams();
     clearGoogleOAuthIntent();
     if(active){setGoogleOAuthStatus('idle');setGoogleOAuthMessage('');}
     return;
    }
    const values=cleanGoogleSignupValues({
     fullName:intent.fullName||String(session.user.user_metadata?.full_name||session.user.user_metadata?.name||''),
     salonName:intent.salonName,
     dateOfBirth:intent.dateOfBirth,
     whatsappNumber:intent.whatsappNumber,
    });
    if(missingGoogleSignupFields(intent.role,values).length){
      trackNexoraFunnel('form_validation_error', { form_type: 'account_signup', auth_method: 'google', error_code: 'required_profile_fields_missing' });
     // Google carried the identity but not the details this sign-up needs (for
     // example the account came from another device and the intent expired).
     // Collect the rest in place — the old behaviour threw an error and forced
     // a sign-out, stranding a brand-new account in the middle of onboarding.
     clearOAuthIntent();
     if(active){setGoogleProfileGate({intent,values});setGoogleOAuthStatus('incomplete');setGoogleOAuthMessage('');}
     return;
    }
    try{
     await applyGoogleSignupProfile(intent,values,session.user.id);
    }catch(error){
     if(!(error instanceof OwnerSignupNameConflict))throw error;
     trackNexoraFunnel('form_validation_error', {
      form_type: 'account_signup',
      auth_method: 'google',
      field: 'salon_or_owner_name',
      error_code: 'account_name_conflict',
     });
     clearOAuthIntent();
     if(active){
      setGoogleProfileGate({intent,values});
      setGoogleGateError(error.message);
      setGoogleOAuthStatus('incomplete');
      setGoogleOAuthMessage('');
     }
     return;
    }
   }
   if(intent.mode === 'signup') {
    trackNexoraFunnel('form_completion', {
     form_type: 'account_signup',
     auth_method: 'google',
     outcome: 'google_profile_saved',
    });
   }
   // Google sign-in backfills the role card the visitor used; an account that
   // already records a role keeps it, exactly like password sign-in.
   if(intent.mode==='signin'&&!metadataRole(session.user.user_metadata)){
    try{await supabase.auth.updateUser({data:roleMetadata(intent.role)});}catch{}
   }
   clearGoogleOAuthIntent();
   if(active){setGoogleOAuthStatus('idle');setGoogleOAuthMessage('');}
  })().catch(error=>{
   const msg=error instanceof Error?error.message:(typeof (error as {message?:unknown})?.message==='string'&&(error as {message:string}).message)||'Google sign-in could not finish. Please retry.';
   trackNexoraFunnel('form_error', {
    form_type: pendingGoogleIntent?.mode === 'signup' ? 'account_signup' : 'sign_in',
    auth_method: 'google',
    error_code: 'oauth_callback_failed',
   });
   if(active){setGoogleOAuthStatus('error');setGoogleOAuthMessage(msg);}
  });
  return()=>{active=false;};
 },[session?.user?.id,authReady,oauthIntentPending,ownerSignInRedirectTarget,oauthCallbackReturn,googleOAuthRetry]);
 useCustomerWelcomeDelivery(session);
 useEffect(()=>{captureReferral();clearReferralAuthQueryParams();},[]);
 const hasNoIndexQuery=hasNoIndexQueryParams(location.search);
 const hasNoIndexPath=hasNoIndexPathPrefix(location.pathname);
 useEffect(()=>{
  if(customerApp||customer||inviteEntry||recovery||hasNoIndexQuery||hasNoIndexPath){
   applyNoIndexMetadata();
   return;
  }
  if(slug)return;
  if(session&&(!publicHomeRoute||resumeWorkspaceEntry)){
   applyNoIndexMetadata('Owner Workspace — NEXORA Salon OS');
   return;
  }
  if(isLoginRoute){
   applyPublicSeoMetadata(NEXORA_LOGIN_SEO);
   return;
  }
  if(authEntry){
   applyNoIndexMetadata();
   return;
  }
  applyPublicSeoMetadata(NEXORA_HOME_SEO);
 },[slug,customer,customerApp,inviteEntry,recovery,hasNoIndexQuery,hasNoIndexPath,session,publicHomeRoute,isLoginRoute,authEntry]);
 useEffect(()=>{if(!session){setAccount(null);setError('');return;}if(slug||customer||customerApp||recovery||(publicHomeRoute&&!resumeWorkspaceEntry)||oauthIntentPending||pricingRedirectTarget||ownerSignInRedirectTarget||googleOAuthStatus!=='idle')return;let active=true;setAccount(null);setError('');
 (async()=>{
  const websiteRequest=readOwnerWebsite(session.user.id);
  if(ownerSlug){
   const ownedWebsiteSlug=await readOwnerWebsiteSlug(session.user.id);
   if(ownedWebsiteSlug===undefined)throw new Error('Could not check this salon website. Please try again.');
   if(ownedWebsiteSlug!==ownerSlug.trim().toLowerCase())throw new Error('Sign in with the owner account for this salon to manage its website.');
  }
  // Bounded, self-healing bootstrap: the RPC is tried first, the already-saved
  // workspace row is used when it fails or stalls, and only a total failure
  // reaches the error screen (never an endless "Loading your salon" spinner).
  const bootstrap=await bootstrapSalonAccount({
   userId:session.user.id,
   pRef:skipReferral?'':captureReferral()||null,
   ensureAccount:pRef=>supabase.rpc('studioflow_ensure_account',{p_ref:pRef}),
   loadAccountRow:()=>supabase.from('studioflow_accounts').select('draft,revision').eq('user_id',session.user.id).maybeSingle(),
  });
  if(!active)return;
  if(!bootstrap.account){
   // Last resort: a draft this browser already cached. The workspace opens on
   // it (the save path then reconciles with the cloud) instead of failing.
   const recoveryKey=`studioflow_draft_${session.user.id}`;
   const cachedDraft=(()=>{try{const raw=localStorage.getItem(recoveryKey);const parsed=raw?JSON.parse(raw):null;return parsed?.draft?.profile?parsed:null;}catch{return null;}})();
   const indexedDraft=await readWorkspaceRecovery(session.user.id,recoveryKey);
   const recoveredDraft=indexedDraft&&(!cachedDraft||Number(indexedDraft.savedAt)>Number(cachedDraft.savedAt||0))?indexedDraft:cachedDraft;
   if(!recoveredDraft?.draft?.profile)throw new Error(bootstrap.error||'Could not load your account');
    const website=await websiteRequest;
    if(!active)return;
    setTemplates(Object.values(CATEGORY_TEMPLATES));
    setAccount({user_id:session.user.id,draft:recoveredDraft.base||{},revision:Number(recoveredDraft.revision||0),identity:null,offline:!recoveredDraft.base,website,localDraft:recoveredDraft});
   let cachedDraft=(()=>{try{const raw=localStorage.getItem(`studioflow_draft_${session.user.id}`);const parsed=raw?JSON.parse(raw):null;return parsed?.draft?.profile?parsed:null;}catch{return null;}})();
   if(!cachedDraft)cachedDraft=await readWorkspaceRecoveryDraft(session.user.id);
   if(!cachedDraft?.draft?.profile)throw new Error(bootstrap.error||'Could not load your account');
   setTemplates(Object.values(CATEGORY_TEMPLATES));
   setAccount({user_id:session.user.id,draft:cachedDraft.base||{},revision:Number(cachedDraft.revision||0),identity:null,offline:!cachedDraft.base});
   return;
  }
  // Templates and profile details are conveniences: a slow or failing read
  // must not keep the salon closed, so both are best-effort and time-boxed.
   const [catalogue,identity,website]=await Promise.all([
   loadTemplateCatalogue<CategoryTemplateConfig>({
    load:()=>supabase.from('studioflow_templates').select('config').eq('active',true),
    fallback:Object.values(CATEGORY_TEMPLATES),
    upgrade:config=>upgradeUnisexSalonTemplate(upgradeArchFlutterTemplate(upgradeShringaarTemplate(upgradeHairColoringTemplate(upgradeMassageWellnessTemplate(upgradeMakeupStudioTemplate(upgradeNailStudioTemplate(upgradeBeautyParlourTemplate(config as CategoryTemplateConfig)),CATEGORY_TEMPLATES.makeup_studio),CATEGORY_TEMPLATES.massage_wellness),CATEGORY_TEMPLATES.hair_coloring),CATEGORY_TEMPLATES.bridal_lounge),CATEGORY_TEMPLATES.lash_brow),CATEGORY_TEMPLATES.unisex_salon),
   }),
   withTimeout(supabase.from('profiles').select('full_name,salon_name,phone_number,whatsapp,city,postal_code').eq('id',session.user.id).maybeSingle(),12000,'Loading your profile').then(({data,error:identityError})=>({data,error:identityError})).catch(()=>({data:null,error:null})),
    websiteRequest,
   ]);
   if(active){setTemplates(catalogue.templates.some(t=>t.id==='mens_hair_studio')?catalogue.templates:[...catalogue.templates,CATEGORY_TEMPLATES.mens_hair_studio]);setAccount({...bootstrap.account,identity:identity.error?null:identity.data,website});try{localStorage.removeItem('studioflow_pending_ref');}catch{}}
 })().catch(e=>{if(active){const issues=ownerSignupNameConflict(e||{});setError(issues.salonName||issues.fullName||e?.message||'Could not load your account');}});return()=>{active=false;};
 },[session?.user?.id,retry,slug,customer,customerApp,recovery,skipReferral,ownerSlug,publicHomeRoute,resumeWorkspaceEntry,oauthIntentPending,pricingRedirectTarget,ownerSignInRedirectTarget,googleOAuthStatus]);
  if (mfa) return <AuthMfaChallenge error={mfa.error} retry={retryMfa} />;
 if(oauthIntentPending||pricingRedirectTarget||ownerSignInRedirectTarget)return <Loading text="Continuing to your destination…" />;
 if(googleOAuthStatus==='incomplete'&&googleProfileGate){
  // The session exists but Google did not carry every mandatory detail back.
  // Finish the same sign-up instead of failing it.
  const gate=googleProfileGate;
  return <ProfileCompletionGate
   role={gate.intent.role}
   initial={gate.values}
   busy={googleGateBusy}
   error={googleGateError}
   onSubmit={async values=>{
    setGoogleGateBusy(true);setGoogleGateError('');
    try{
     await applyGoogleSignupProfile(gate.intent,values,session?.user?.id||'');
     trackNexoraFunnel('form_completion', { form_type: 'account_signup', auth_method: 'google', outcome: 'profile_completed' });
     clearGoogleOAuthIntent();
     setGoogleProfileGate(null);setGoogleOAuthStatus('idle');setGoogleOAuthMessage('');
     setRetry(n=>n+1);
    }catch(caught){
     trackNexoraFunnel('form_error', { form_type: 'account_signup', auth_method: 'google', error_code: 'profile_completion_failed' });
     setGoogleGateError(messageOf(caught,'Your details could not be saved. Please retry.'));
    }
    finally{setGoogleGateBusy(false);}
   }}
   onSignOut={async()=>{
    clearGoogleOAuthIntent();
    setGoogleProfileGate(null);setGoogleOAuthStatus('idle');setGoogleOAuthMessage('');
    await supabase.auth.signOut({scope:'local'});
   }}
  />;
 }
 if(googleOAuthStatus==='processing')return <Loading text="Finishing your Google sign-in…" />;
 if(googleOAuthStatus==='error')return <main className="min-h-screen flex items-center justify-center bg-[#f9f9ff] px-4"><section className="workspace-card w-full max-w-lg"><h1 className="text-2xl font-bold mb-2">Finish Google sign-in</h1><p role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-amber-900">{googleOAuthMessage}</p><div className="flex flex-wrap gap-3"><button className="primary-action" onClick={()=>setGoogleOAuthRetry(n=>n+1)}>Retry</button><button className="secondary-action" onClick={()=>void supabase.auth.signOut({scope:'local'})}>Sign out</button></div></section></main>;
 if(recovery&&session)return <AuthPage recovery onRecovered={()=>{setRecovery(false);setRetry(r=>r+1);}} />;
 if(customerApp&&!authReady)return <Loading text="Opening Nexora…" />;
 if(inviteEntry&&!recovery)return <CustomerInvitePage session={session}/>;
 if(customerApp)return <CustomerApp session={session}/>;
 // The device-pairing deep link (/notifications/#connect=<64 hex>) is an app
 // route, not a salon page: it must win over storefront resolution on salon
 // subdomains and over the public homepage for signed-out visitors, otherwise
 // the owner's "Connect notifications" click lands on the wrong screen.
 if(isNotificationConnectPath(location.pathname))return <NotificationConnectPage session={session}/>;
 if(slug)return <AppErrorBoundary resetKey={slug}><PublishedWebsite key={slug} slug={slug} session={session} /></AppErrorBoundary>;
 if(entryTemplate&&!createTemplate&&!isLoginRoute&&!slug&&!customer&&!recovery)return <TemplateEntry templateId={entryTemplate.id} />;
 if(publicHomeRoute)return <PublicHomepage authenticated={Boolean(session)} />;
 if(!authReady)return <Loading text="Restoring your workspace…" />;
 if(publicHomeRoute&&authReady&&!resumeWorkspaceEntry)return <PublicHomepage authenticated={Boolean(session)} />;
 if(!authReady)return <main className="min-h-screen grid place-items-center bg-slate-50 px-4"><section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm"><p role="status" className="font-semibold text-slate-900">Restoring your workspace...</p>{authError&&<><p role="alert" className="mt-3 text-sm text-amber-800">{authError}</p><button type="button" className="primary-action mt-4" onClick={retrySession}>Retry session restore</button></>}</section></main>;
 const urlAuthError=readAuthUrlError(location.search,location.hash);
 if(!session)return authEntry?<>{authError&&authError!==urlAuthError&&<p role="alert" className="p-4">{authError}</p>}<AuthPage initialMode={authModeForPath(location.pathname)||undefined} /></>:<PublicHomepage />;
 if(customer)return <CustomerBookings session={session} />;
 if(error)return <main className="p-8"><h1 className="text-2xl font-bold">Account could not load</h1><p role="alert" className="my-4">{error.includes('database') || error.includes('connection') ? 'There was a database connection issue. Please check your internet or try again later.' : error}</p><button className="primary-action" onClick={()=>setRetry(r=>r+1)}>Retry</button><button className="secondary-action ml-3" onClick={()=>void supabase.auth.signOut({scope:'local'})}>Sign out</button><button className="secondary-action ml-3" onClick={()=>{localStorage.removeItem('studioflow_pending_ref');const url=new URL(location.href);url.searchParams.delete('ref');history.replaceState(null,'',url);setSkipReferral(true);setRetry(r=>r+1);}}>Continue without pending referral</button></main>;
 if(!account||account.user_id!==session.user.id)return <AccountLoading profileState={account?'user-mismatch':'loading'} userId={session.user.id} onRetry={()=>setRetry(r=>r+1)} onSignOut={()=>void supabase.auth.signOut({scope:'local'})} />;
 return <AppErrorBoundary resetKey={session.user.id}><Workspace key={session.user.id} session={session} account={account} templates={templates} /></AppErrorBoundary>;
}
function TemplateEntry({templateId}:{templateId:BusinessTypeId}){
 const template=CATEGORY_TEMPLATES[templateId];
 const [remote,setRemote]=useState<any>(null);
 const [mensEditing,setMensEditing]=useState(false);
 const [mensDraft,setMensDraft]=useState<MensWorkspace|null>(null);
 useEffect(()=>{let active=true;void supabase.rpc('studioflow_customer_catalog').then(({data,error})=>{if(active&&!error)setRemote((data?.templates||[]).find((t:any)=>t.id===templateId)||null)});return()=>{active=false}},[templateId]);
 const mergedRemote=remote?upgradeUnisexSalonTemplate(upgradeArchFlutterTemplate(upgradeShringaarTemplate(upgradeHairColoringTemplate(upgradeMassageWellnessTemplate(upgradeMakeupStudioTemplate(upgradeNailStudioTemplate(upgradeBeautyParlourTemplate(remote)),CATEGORY_TEMPLATES.makeup_studio),CATEGORY_TEMPLATES.massage_wellness),CATEGORY_TEMPLATES.hair_coloring),CATEGORY_TEMPLATES.bridal_lounge),CATEGORY_TEMPLATES.lash_brow),CATEGORY_TEMPLATES.unisex_salon):null;
 const source=templateId==='mens_hair_studio'?template:mergedRemote?{...template,title:mergedRemote.title||template.title,tagline:mergedRemote.tagline||template.tagline,coverImageUrl:mergedRemote.coverImageUrl||template.coverImageUrl,services:mergedRemote.services?.length?mergedRemote.services:template.services,stylists:mergedRemote.stylists?.length?mergedRemote.stylists:template.stylists}:template;
 const draft=templateDraft(source);
 if(mergedRemote?.demoOffer)draft.profile.promoCampaign={selectedServiceId:'',campaignTheme:'flash_discount',discountPercent:0,customOfferText:'',promoCode:'',subtext:'',aspectRatio:'16:9',aesthetic:'minimalist_chic',imageUrl:source.coverImageUrl,customPrompt:'',...mergedRemote.demoOffer,headline:'TEMPLATE DEMO · '+(mergedRemote.demoOffer.headline||'Sample offer')};
 const create=()=>{if(templateId==='mens_hair_studio'&&mensDraft)try{sessionStorage.setItem('studioflow_template15_draft',JSON.stringify(mensDraft));}catch{}location.assign(`/?template=${encodeURIComponent(templateId)}&create=1`);};
 /* Same merged action as every other template viewer: the “Customize” and
  * “Create my website with this template” triggers are one primary button with
  * the individual flows organised in its dropdown. */
 const canCustomize=templateId==='mens_hair_studio';
 const templateActions:TemplateAction[]=[...(canCustomize?[{id:'customize' as const,label:'Customize this template',description:'Open the Men’s Hair Studio editor before creating your website.',icon:Sliders,onSelect:()=>setMensEditing(true)}]:[]),{id:'build' as const,label:'Create my website with this template',description:'Take this demo into your dashboard as a starting point.',icon:Rocket,onSelect:create}];
 return <><div data-template-preview-toolbar className="sticky top-0 z-[90] bg-white border-b px-4 py-3 flex flex-wrap justify-between items-center gap-3"><a className="font-semibold" href="/#nexora-template-library">← All templates</a><span><strong>{nexoraName(templateId, template.shortName)}</strong> · Demo template</span><UnifiedTemplateActionButton actions={templateActions} label={canCustomize?'Customize & Build Website':'Create my website with this template'} defaultActionId={canCustomize?'customize':'build'} /></div>{mensEditing&&templateId==='mens_hair_studio'?<KeshKraftEditor workspace={mensDraft||draft} onSave={next=>setMensDraft(next)} onClose={()=>setMensEditing(false)}/>:<TemplateBookingPreview.Provider value><SalonWebsitePreview readOnly profile={mensDraft?.profile||draft.profile} services={mensDraft?.services||draft.services} stylists={mensDraft?.stylists||draft.stylists} loyaltyConfig={mensDraft?.loyaltyConfig} gallery={draft.extras.gallery} onCustomerAccount={create} onAddAppointment={async()=>{throw new Error('This is a template preview. Choose Create my website to set up your own bookings.');}} /></TemplateBookingPreview.Provider>}</>;
}
function Loading({text}:{text:string}){return <main role="status" className="min-h-screen flex items-center justify-center bg-[#f9f9ff]"><p>{text}</p></main>;}
/**
 * Account loader that never becomes a dead end. It is a plain waiting message
 * for the first few seconds, then explains the delay and offers a retry — the
 * bootstrap behind it is time-boxed, so this state always resolves.
 */
export function Workspace({session,account,templates}:{key?:React.Key;session:Session;account:any;templates:CategoryTemplateConfig[]}) {
 const cacheKey=`studioflow_draft_${session.user.id}`;
 const uiStorageKey=`${cacheKey}_ui`;
 const marketingDraftKey=`${cacheKey}_marketing_sms`;
 const [cached,setCached]=useState(()=>{try{const draft=JSON.parse(localStorage.getItem(cacheKey)||'null');if(draft?.revision!==account.revision&&draft?.draft?.profile)localStorage.setItem(`${cacheKey}_conflict`,JSON.stringify(draft));return draft||JSON.parse(localStorage.getItem(`${cacheKey}_conflict`)||'null')||account.localDraft||null;}catch{return account.localDraft||null;}});
 const uiCacheKey=`studioflow_workspace_ui_${session.user.id}`;
 const [cached,setCached]=useState<any>(()=>{try{const draft=JSON.parse(localStorage.getItem(cacheKey)||'null');if(draft?.revision!==account.revision&&draft?.draft?.profile)localStorage.setItem(cacheKey+'_conflict',JSON.stringify(draft));return draft||JSON.parse(localStorage.getItem(cacheKey+'_conflict')||'null');}catch{return null;}});
 const [recoveryNotice,setRecoveryNotice]=useState(Boolean(cached?.draft?.profile && cached.revision!==account.revision));
 const [savedUiState]=useState(()=>{try{const value=JSON.parse(localStorage.getItem(uiCacheKey)||'null');return {view:['owner','wizard','preview','dashboard','landing'].includes(value?.view)?value.view:null,module:Number.isInteger(value?.module)&&value.module>=0&&value.module<=99?value.module:null,clientPreview:value?.clientPreview===true,clientDevice:['desktop','tablet','mobile'].includes(value?.clientDevice)?value.clientDevice:'desktop',dashboardTab:['overview','demo'].includes(value?.dashboardTab)?value.dashboardTab:'overview'};}catch{return {view:null,clientPreview:false,clientDevice:'desktop',dashboardTab:'overview'};}});
 const cloudDraft=account.draft||{};
 const [restored]=useState(()=>{
  if(!isRecord(cached?.draft?.profile))return {draft:cloudDraft,needsReview:false};
  if(cached.revision===account.revision)return {draft:cached.draft,needsReview:false};
  if(isRecord(cached.base?.profile)&&isRecord(cloudDraft.profile)){
   const merged=mergeWorkspace(workspaceSnapshot(cached.base),workspaceSnapshot(cached.draft),workspaceSnapshot(cloudDraft));
   if(!merged.conflicts.length)return {draft:merged.draft,needsReview:false};
  }
  return {draft:cloudDraft,needsReview:true};
 });
 const [recoveryNotice,setRecoveryNotice]=useState(restored.needsReview);
 const identity={...account.identity,full_name:account.identity?.full_name||session.user.user_metadata?.full_name,salon_name:account.identity?.salon_name||session.user.user_metadata?.salon_name};
 const baseInitial=normalizeWorkspace(restored.draft,identity);
 const [canStartWebsite]=useState(()=>account.website===null&&!recoveryNotice);
 const [entry]=useState(()=>{const query=new URLSearchParams(location.search);return canStartWebsite&&query.get('create')==='1'?requestedTemplate(location.search):null;});
 const [mensEntryDraft]=useState<MensWorkspace|null>(()=>{if(entry?.id!=='mens_hair_studio')return null;try{const durableKey=`studioflow_template15_draft_${session.user.id}`;const durable=localStorage.getItem(durableKey);if(durable){const saved=JSON.parse(durable);return saved?.profile?.businessType==='mens_hair_studio'?saved:null;}const legacy=sessionStorage.getItem('studioflow_template15_draft');if(!legacy)return null;const saved=JSON.parse(legacy);if(saved?.profile?.businessType!=='mens_hair_studio')return null;localStorage.setItem(durableKey,legacy);sessionStorage.removeItem('studioflow_template15_draft');return saved;}catch{return null;}});
 const seededInitial=entry?{...baseInitial,profile:{...applyTemplateDesign(baseInitial.profile,entry),serviceCatalogueInitialized:true},services:servicesForTemplate(baseInitial.services,baseInitial.profile,entry),stylists:entry.id==='mens_hair_studio'?[...baseInitial.stylists,...MENS_STAFF.filter(s=>!baseInitial.stylists.some(x=>x.id===s.id)).map(s=>({...s,isTemplateSeed:true}))]:baseInitial.stylists.length?baseInitial.stylists:entry.stylists.map(s=>({...s,isTemplateSeed:true})),...(entry.id==='mens_hair_studio'?{loyaltyConfig:structuredClone(MENS_LOYALTY)}:{})}:baseInitial;
 const initial=mensEntryDraft?{...seededInitial,profile:{...mensEntryDraft.profile,subdomain:''},services:[...baseInitial.services.filter(s=>s.mensTemplateId!=='mens_hair_studio'),...mensEntryDraft.services],stylists:[...baseInitial.stylists.filter(s=>s.businessType!=='mens_hair_studio'),...mensEntryDraft.stylists],loyaltyConfig:mensEntryDraft.loyaltyConfig||structuredClone(MENS_LOYALTY)}:seededInitial;
 const [savedUi]=useState(()=>readWorkspaceUiState<Record<string,unknown>>(uiStorageKey)||{});
 const safeViews:AppView[]=['owner','landing','wizard','preview','dashboard'];
 const queryState=new URLSearchParams(location.search);
 const requestedEntryView=ownerEntryView(location.search,Boolean(entry),canStartWebsite);
 const savedView=safeViews.includes(savedUi.currentView as AppView)?savedUi.currentView as AppView:null;
 const explicitEntry=Boolean(entry)||queryState.has('create')||queryState.has('panel')||queryState.has('module');
 const restoredView=savedView&&((savedView!=='wizard'&&savedView!=='landing')||canStartWebsite)?savedView:requestedEntryView;
 const [currentView,setCurrentView]=useState<AppView>(()=>explicitEntry?requestedEntryView:restoredView);
 // `?create=1` alone is the post-sign-in website-creation entry: it must open the wizard even without a ?template= hint.
 const [currentView,setCurrentView]=useState<AppView>(()=>{const query=new URLSearchParams(location.search);if(query.get('create')==='1')return 'wizard';if(query.get('panel')==='demo')return 'dashboard';if(query.get('module')==='20')return 'owner';return (savedUiState.view||ownerEntryView(location.search,Boolean(entry))) as AppView;});
 const editingViewBeforePreview=useRef<AppView>('wizard');
 const lastObservedView=useRef(currentView);
 useEffect(()=>{
  if(currentView==='preview'&&lastObservedView.current!=='preview')editingViewBeforePreview.current=lastObservedView.current;
  lastObservedView.current=currentView;
 },[currentView]);
 useEffect(()=>{
  if(typeof location==='undefined'||!location.href||typeof history==='undefined'||typeof history.replaceState!=='function')return;
  const url=new URL(location.href);
  let changed=false;
   if(entry||(!canStartWebsite&&url.searchParams.get('create')==='1')){
   for(const key of ['template','category','create']){if(url.searchParams.has(key)){url.searchParams.delete(key);changed=true;}}
    if(url.pathname==='/')url.pathname=OWNER_DASHBOARD_PATH;
  }
  if(authModeForPath(url.pathname)){url.pathname='/login';changed=true;}
  if(url.searchParams.has('auth')){url.searchParams.delete('auth');changed=true;}
  if(changed)history.replaceState(null,'',url);
  },[entry,canStartWebsite]);
 const [clientPreview,setClientPreview]=useState(()=>savedUi.clientPreview===true&&currentView==='preview');
 const [clientDevice,setClientDevice]=useState<'desktop'|'tablet'|'mobile'>(()=>savedUi.clientDevice==='mobile'||savedUi.clientDevice==='tablet'?savedUi.clientDevice:'desktop');
 const previewReturnView=useRef<AppView>(safeViews.includes(savedUi.previewReturnView as AppView)?savedUi.previewReturnView as AppView:'owner');
 const previewBackButton=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(clientPreview)previewBackButton.current?.focus();},[clientPreview]);
 const allowedDashboardTabs=['overview','calendar','demo','services','team','attendance','clients','contacts','loyalty','marketing','social_connectivity','seo','appearance','website_sections','templates','website','colour_studio','ziya_studio','aura_offers','iron_ink'];
 const savedDashboardTab=allowedDashboardTabs.includes(String(savedUi.dashboardTab))?String(savedUi.dashboardTab):'overview';
 const [dashboardTab,setDashboardTab]=useState(queryState.get('panel')==='demo'?'demo':savedDashboardTab);
 const openDashboard=(section='overview')=>{setDashboardTab(section);setCurrentView('dashboard');};
 },[entry]);
 const [clientPreview,setClientPreview]=useState(Boolean(savedUiState.clientPreview&&savedUiState.view==='preview'));
 const [clientDevice,setClientDevice]=useState<'desktop'|'tablet'|'mobile'>(savedUiState.clientDevice);
 const [dashboardTab,setDashboardTab]=useState<'overview'|'demo'>(new URLSearchParams(location.search).get('panel')==='demo'?'demo':savedUiState.dashboardTab);
 const openDashboard=(section:'overview'|'demo'='overview')=>{setDashboardTab(section);setCurrentView('dashboard');};
 function toggleDraftPreview(){
  if(currentView==='preview'){
   setClientPreview(false);
   setCurrentView(editingViewBeforePreview.current==='preview'?'wizard':editingViewBeforePreview.current);
   return;
  }
  editingViewBeforePreview.current=currentView;
  // Flush the latest in-memory snapshot on a best-effort basis. Preview is
  // deliberately immediate and stays available if Supabase is offline; the
  // autosave path retains any failed write in the local draft cache.
  void flush().catch(()=>{});
  setClientDevice('desktop');
  setClientPreview(true);
  setCurrentView('preview');
 }
 const [profile,setProfile]=useState<SalonProfile>(initial.profile);
 const [services,setServiceState]=useState<SalonService[]>(initial.services||[]);
 const setServices:React.Dispatch<React.SetStateAction<SalonService[]>>=useCallback(next=>{setProfile(prev=>({...prev,serviceCatalogueInitialized:true}));setServiceState(next);},[]);
 const [stylists,setStylists]=useState<Stylist[]>(initial.stylists||[]);
 const [clients,setClients]=useState<ClientRecord[]>(initial.clients||[]);
 const [loyaltyConfig,setLoyaltyConfig]=useState<LoyaltyConfig>(initial.loyaltyConfig||DEFAULT_LOYALTY_CONFIG);
 const [extras,setExtras]=useState({...DEFAULT_EXTRAS,...initial.extras});
 const [onboardingComplete,setOnboardingComplete]=useState(!!initial.onboardingComplete);
 const restoreTemplate12Draft=useCallback((draft:Template12WorkspaceDraft)=>{setProfile(draft.profile);setServiceState(draft.services||[]);setStylists(draft.stylists||[]);setExtras(prev=>({...prev,gallery:draft.galleryUrls||[]}));setOnboardingComplete(true);},[]);
 const template12Sync=useTemplate12Sync<Template12WorkspaceDraft>(session.user.id,{onRestore:restoreTemplate12Draft,enabled:profile.businessType==='tattoo_studio'});
 const [appointments,setAppointments]=useState<Appointment[]>([]);
 const [published,setPublished]=useState<NonNullable<Awaited<ReturnType<typeof readOwnerWebsite>>>|null>(account.website??null);
 const canCreateWebsite=canStartWebsite&&!published&&!onboardingComplete&&!profile.subdomain.trim();
 const [sync,setSync]=useState('Saved');
 const [syncError,setSyncError]=useState('');
 const [bookingError,setBookingError]=useState('');
 const [bookingRefreshError,setBookingRefreshError]=useState('');
 const [publishError,setPublishError]=useState('');
 const [dismissedNotices,setDismissedNotices]=useState<string[]>([]);
 const [localDraftSaved,setLocalDraftSaved]=useState(false);
 const [isOnline,setIsOnline]=useState(()=>typeof navigator==='undefined'||navigator.onLine!==false);
 useEffect(()=>{const online=()=>setIsOnline(true);const offline=()=>setIsOnline(false);window.addEventListener('online',online);window.addEventListener('offline',offline);return()=>{window.removeEventListener('online',online);window.removeEventListener('offline',offline);};},[]);
 const [saveConflicts,setSaveConflicts]=useState<string[]>([]);
 const workspaceActive=useRef(true);useEffect(()=>{workspaceActive.current=true;return()=>{workspaceActive.current=false}},[]);
 const revision=useRef(account.revision);
 const queue=useRef(Promise.resolve());
 const pendingSave=useRef<Promise<void>|null>(null);
 const unverifiedBaseline=useRef(Boolean(account.offline));
 const [savedBaseline]=useState(()=>workspaceSnapshot(isRecord(cloudDraft.profile)?cloudDraft:normalizeWorkspace(cloudDraft,identity)));
 const lastSaved=useRef(JSON.stringify(savedBaseline));
 const snapshot={profile:{...profile,bookingRules:{leadHours:extras.bookingLeadHours,cancellationWindow:extras.cancellationWindow}},services,stylists,clients,loyaltyConfig,extras,onboardingComplete};const latest=useRef<ReturnType<typeof workspaceSnapshot>>(snapshot);latest.current=snapshot;
 const initialRecoverySnapshot=useRef(workspaceSnapshot(initial));
 const applySnapshot=useCallback((next:ReturnType<typeof workspaceSnapshot>)=>{if(!isRecord(next)||!isRecord(next.profile))throw new Error('The saved workspace is incomplete. Your local edits are kept; retry loading.');latest.current=next;setProfile(next.profile);setServiceState(next.services);setStylists(next.stylists);setClients(next.clients);setLoyaltyConfig(next.loyaltyConfig);setExtras(next.extras);setOnboardingComplete(next.onboardingComplete);},[]);
 const localDraftWrite=useRef(Promise.resolve());
 const localDraftWriteVersion=useRef(0);
 useEffect(()=>{
  let active=true;
  void readWorkspaceRecovery(session.user.id,cacheKey).then(record=>{
   if(!active||!record||!isRecord(record.draft)||!isRecord(record.draft.profile))return;
   if(cached&&Number(cached.savedAt||0)>=record.savedAt)return;
   setCached(record);
   const alreadyDirty=unverifiedBaseline.current||!sameWorkspace(latest.current,JSON.parse(lastSaved.current));
   if(alreadyDirty){setRecoveryNotice(true);return;}
   const remote=workspaceSnapshot(cloudDraft);
   if(record.revision===revision.current){applySnapshot(workspaceSnapshot(record.draft));setRecoveryNotice(false);return;}
   if(isRecord(record.base)&&isRecord(record.base.profile)){
    const merged=mergeWorkspace(workspaceSnapshot(record.base),workspaceSnapshot(record.draft),remote);
    if(!merged.conflicts.length){applySnapshot(merged.draft);setRecoveryNotice(false);return;}
   }
   setRecoveryNotice(true);
  }).catch(()=>{});
  return()=>{active=false;};
 },[session.user.id,cacheKey,account.revision,applySnapshot]);
 const persistLocal=useCallback((draft:ReturnType<typeof workspaceSnapshot>)=>{
  const value={revision:revision.current,draft,savedAt:Date.now(),...(unverifiedBaseline.current?{}:{base:JSON.parse(lastSaved.current)})};
  let localSaved=false;
  try{localStorage.setItem(cacheKey,JSON.stringify(value));localSaved=true;}catch{}
  if(workspaceActive.current)setLocalDraftSaved(localSaved);
  const version=++localDraftWriteVersion.current;
  localDraftWrite.current=localDraftWrite.current.catch(()=>{}).then(async()=>{
   const indexedSaved=await saveWorkspaceRecovery(session.user.id,cacheKey,value);
   if(!workspaceActive.current||version!==localDraftWriteVersion.current)return;
   setLocalDraftSaved(localSaved||indexedSaved);
   if(typeof navigator!=='undefined'&&navigator.onLine===false&&(localSaved||indexedSaved))setSync('Offline – Saved on this device');
  });
  return localSaved;
 },[cacheKey,session.user.id]);
  const recoveryRecord={revision:revision.current,draft,...(unverifiedBaseline.current?{}:{base:JSON.parse(lastSaved.current)}),updatedAt:Date.now()};
  let localSaved=false;
  try{localStorage.setItem(cacheKey,JSON.stringify(recoveryRecord));localSaved=true;}catch{}
  if(localSaved)setLocalDraftSaved(true);
  void saveWorkspaceRecoveryDraft(session.user.id,recoveryRecord).then(()=>{
   if(!localSaved)setLocalDraftSaved(true);
  }).catch(()=>{
   if(!localSaved)setLocalDraftSaved(false);
  });
 },[cacheKey,session.user.id]);
 useEffect(()=>{
  let active=true;
  void readWorkspaceRecoveryDraft(session.user.id).then(record=>{
   if(!active||!record||record.updatedAt<=Number(cached?.updatedAt||0))return;
   setCached(record);
   const workspaceUnchangedSinceMount=sameWorkspace(latest.current,initialRecoverySnapshot.current);
   if(record.revision===account.revision&&workspaceUnchangedSinceMount){
    try{applySnapshot(workspaceSnapshot(record.draft));}catch{}
   }else{
    // Preserve a local recovery record as a visible conflict rather than
    // overwriting edits made while IndexedDB was opening.
    setRecoveryNotice(true);
    try{localStorage.setItem(cacheKey+'_conflict',JSON.stringify(record));}catch{}
   }
  });
  return()=>{active=false;};
 },[session.user.id,account.revision,cached?.updatedAt,applySnapshot,cacheKey]);
 useEffect(()=>{
  try{const existing=JSON.parse(localStorage.getItem(uiCacheKey)||'{}');const requested=new URLSearchParams(location.search).get('module');const moduleId=requested&&/^\\d{1,2}$/.test(requested)?Number(requested):existing.module;localStorage.setItem(uiCacheKey,JSON.stringify({...existing,view:currentView,module:moduleId,clientPreview,clientDevice,dashboardTab,savedAt:Date.now()}));}catch{}
 },[uiCacheKey,currentView,clientPreview,clientDevice,dashboardTab]);
 const flush=useCallback((choice:ConflictChoice='error')=>{
  if(pendingSave.current) return pendingSave.current;
  const pending=queue.current.catch(()=>{}).then(async()=>{
   try{
    for(let attempt=0;attempt<3;attempt++){
     if(!unverifiedBaseline.current && sameWorkspace(latest.current,JSON.parse(lastSaved.current))){
      setSync('Saved');setSyncError('');setSaveConflicts([]);
      await localDraftWrite.current.catch(()=>{});
      try{localStorage.removeItem(cacheKey);localStorage.removeItem(`${cacheKey}_conflict`);}catch{}
      await clearWorkspaceRecovery(session.user.id,cacheKey);
      setLocalDraftSaved(false);
      return;
     }
     if(typeof navigator!=='undefined'&&navigator.onLine===false){
      const onDevice=persistLocal(latest.current);
      setSync(onDevice?'Offline – Saved on this device':'Sync pending');
      setSyncError('');
      try{localStorage.removeItem(cacheKey);}catch{}void clearWorkspaceRecoveryDraft(session.user.id);
      return;
     }
     if(!workspaceActive.current)return;
     const currentAuth=await supabase.auth.getSession();
     if(!workspaceActive.current)return;
     if(currentAuth.error||currentAuth.data?.session?.user?.id!==session.user.id)throw new Error('Your sign-in changed. Sign in to the original account to sync edits.');
     const draft=latest.current;
     setSync('Saving…');
     const {data,error}=await supabase.rpc('studioflow_save_workspace',{p_draft:withPairedServiceImages(draft),p_revision:revision.current});
     if(!workspaceActive.current)return;
     if(error){
      if(!revisionConflict(error))throw error;
      const fresh=await supabase.from('studioflow_accounts').select('draft,revision').eq('user_id',session.user.id).single();
      if(fresh.error)throw fresh.error;
      if(!workspaceActive.current)return;
      if(!isRecord(fresh.data?.draft)||!isRecord(fresh.data.draft.profile))throw new Error('Could not read the latest saved workspace profile. Your edits are kept; retry saving.');
      const remote=workspaceSnapshot(fresh.data.draft);
      if(unverifiedBaseline.current && choice==='error'){
       setSaveConflicts(['workspace']);
       throw new Error(conflictMessage);
      }
      const merged=unverifiedBaseline.current
       ? {draft:choice==='remote'?remote:latest.current,conflicts:[]}
       : mergeWorkspace(workspaceSnapshot(JSON.parse(lastSaved.current)),latest.current,remote,choice);
      if(merged.conflicts.length&&choice==='error'){setSaveConflicts(merged.conflicts);throw new Error(conflictMessage);}
      revision.current=fresh.data.revision;unverifiedBaseline.current=false;lastSaved.current=JSON.stringify(remote);applySnapshot(merged.draft);setSaveConflicts([]);
      continue;
     }
     if(!data||typeof data.revision!=='number')throw new Error('The save response was incomplete. Your edits are kept; retry saving.');
     // Clinic approval metadata is generated by the database, not the browser.
     // Merge it back without discarding edits made while this request was pending.
     if(data.draft&&(!isRecord(data.draft)||!isRecord(data.draft.profile)))throw new Error('The save returned an incomplete workspace profile. Your local edits are kept; retry saving.');
     const saved=draft.profile.businessType==='skincare_clinic'&&data?.draft?workspaceSnapshot(data.draft):workspaceSnapshot(draft);
     const merged=mergeWorkspace(workspaceSnapshot(draft),workspaceSnapshot(latest.current),saved,'local');
     revision.current=data.revision;unverifiedBaseline.current=false;lastSaved.current=JSON.stringify(saved);setSaveConflicts([]);setSyncError('');
     if(!sameWorkspace(latest.current,merged.draft))applySnapshot(merged.draft);
     if(sameWorkspace(merged.draft,saved)){
      await localDraftWrite.current.catch(()=>{});
      try{localStorage.removeItem(cacheKey);localStorage.removeItem(`${cacheKey}_conflict`);}catch{}
      await clearWorkspaceRecovery(session.user.id,cacheKey);
      setLocalDraftSaved(false);
      try{localStorage.removeItem(cacheKey);}catch{}
      void clearWorkspaceRecoveryDraft(session.user.id);
      setSync('Saved');return;
     }
     persistLocal(merged.draft);
     setSync('Unsaved changes');return;
    }
    throw new Error('Workspace is still updating in another tab. Your edits are kept. Click Save now to retry.');
   }catch(error){
    if(!workspaceActive.current)throw error;
    persistLocal(latest.current);
    const issues=error && typeof error==='object'?ownerSignupNameConflict(error):{};
    const nameIssue=issues.salonName||issues.fullName;
    const message=error instanceof Error?error.message:'';
    const knownIssue=message===conflictMessage||message.startsWith('Your sign-in changed');
    setSync('Sync pending');
    setSyncError(nameIssue || (knownIssue?message:'Could not sync your changes to your account.'));
    if(nameIssue)throw new Error(nameIssue);
    throw error;
   }
  });
  queue.current=pending;
  pendingSave.current=pending;
  const release=()=>{if(pendingSave.current===pending)pendingSave.current=null;};
  void pending.then(release,release);
  return pending;
 },[session.user.id,applySnapshot,cacheKey,persistLocal]);
 const dirty=unverifiedBaseline.current||!sameWorkspace(snapshot,JSON.parse(lastSaved.current));
 useEffect(()=>{
  if(!dirty&&!recoveryNotice)try{localStorage.removeItem(`${cacheKey}_conflict`);}catch{}
 },[cacheKey,dirty,recoveryNotice]);
 const openClientPreview=()=>{
  previewReturnView.current=currentView;
  if(dirty&&!recoveryNotice&&navigator.onLine!==false)void flush().catch(()=>{});
  setClientDevice(window.matchMedia?.('(max-width: 640px)')?.matches?'mobile':'desktop');
  setClientPreview(true);
  setCurrentView('preview');
 };
 const closeClientPreview=()=>{
  setClientPreview(false);
  setCurrentView(previewReturnView.current);
 };
 useEffect(()=>{
  if(!unverifiedBaseline.current && sameWorkspace(latest.current,JSON.parse(lastSaved.current)))return;
  persistLocal(latest.current);
  const save=()=>{
   if(typeof navigator!=='undefined' && navigator.onLine===false)return;
   const activeSave=pendingSave.current;
   if(activeSave)void activeSave.then(()=>flush()).catch(()=>{});
   else void flush().catch(()=>{});
  };
  const saveOnBlur=(event:FocusEvent)=>{
   const target=event.target;
   if(!(target instanceof HTMLElement))return;
   if(!target.matches('input,textarea,select,[contenteditable="true"]'))return;
   // Let the control's React onBlur/onChange update commit before snapshotting.
   window.setTimeout(save,50);
  };
  const timer=setTimeout(save,800);
  const browserWindow=typeof window!=='undefined'&&typeof window.addEventListener==='function'?window:null;
  browserWindow?.addEventListener('online',save);
  return()=>{clearTimeout(timer);browserWindow?.removeEventListener('online',save);};
  window.addEventListener('online',save);
  window.addEventListener('focusout',saveOnBlur);
  return()=>{clearTimeout(timer);window.removeEventListener('online',save);window.removeEventListener('focusout',saveOnBlur);};
 },[profile,services,stylists,clients,loyaltyConfig,extras,onboardingComplete,flush,persistLocal,dirty]);
 useEffect(()=>{
  const saveLocal=()=>persistLocal(latest.current);
  const onVisibility=()=>{if(typeof document==='undefined'||document.visibilityState==='hidden')saveLocal();};
  const onFocusOut=()=>{saveLocal();if(typeof navigator==='undefined'||navigator.onLine!==false)void flush().catch(()=>{});};
  const browserWindow=typeof window!=='undefined'&&typeof window.addEventListener==='function'?window:null;
  const browserDocument=typeof document!=='undefined'&&typeof document.addEventListener==='function'?document:null;
  browserWindow?.addEventListener('pagehide',saveLocal);
  browserDocument?.addEventListener('visibilitychange',onVisibility);
  browserDocument?.addEventListener('focusout',onFocusOut);
  return()=>{browserWindow?.removeEventListener('pagehide',saveLocal);browserDocument?.removeEventListener('visibilitychange',onVisibility);browserDocument?.removeEventListener('focusout',onFocusOut);};
 },[persistLocal,flush]);
 useEffect(()=>{
  if(!dirty||localDraftSaved)return;
  const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
  const browserWindow=typeof window!=='undefined'&&typeof window.addEventListener==='function'?window:null;
  browserWindow?.addEventListener('beforeunload',warn);
  return()=>browserWindow?.removeEventListener('beforeunload',warn);
 },[dirty,localDraftSaved]);
  const refreshBookings=useCallback(async()=>{
    try {
      const {data,error}=await supabase.from('studioflow_bookings').select('*').eq('owner_id',session.user.id).order('created_at',{ascending:false});
      if(error)throw error;
      setBookingRefreshError('');
      setAppointments((data||[]).map((r:any)=>({
        ...r.payload,
        payload:{...r.payload,bookingReference:r.booking_reference||r.payload?.bookingReference||r.id,slotPassCode:r.slot_pass_code||r.payload?.slotPassCode},
        id:r.id||r.payload?.id,
        branchId:r.branch_id||r.payload?.branchId||r.payload?.branch_id,
        branchName:r.payload?.branchName||latest.current.profile.branches?.find((b:any)=>b.id===(r.branch_id||r.payload?.branchId))?.name||'',
        bookingReference:r.booking_reference||r.id,
        slotPassCode:r.slot_pass_code||undefined,
        slotRevision:r.slot_revision||1,
        startsAt:r.starts_at,
        endsAt:r.ends_at,
        status:r.status,
        total_amount:r.total_amount,
        advance_paid:r.advance_paid,
        paid_amount:r.paid_amount,
        remaining_amount:r.remaining_amount,
        payment_status:r.payment_status,
      })));
    } catch {
      setBookingRefreshError('Could not refresh bookings. Please try again.');
    }
  },[session.user.id]);
 useEffect(()=>{
  const channel=supabase.channel(`studioflow-owner-${session.user.id}`)
   .on('postgres_changes',{event:'*',schema:'public',table:'studioflow_bookings',filter:`owner_id=eq.${session.user.id}`},()=>void refreshBookings())
   .on('postgres_changes',{event:'UPDATE',schema:'public',table:'studioflow_accounts',filter:`user_id=eq.${session.user.id}`},event=>{
    const row=event.new as any;
    const pending=queue.current.catch(()=>{}).then(()=>{
     if(!workspaceActive.current||unverifiedBaseline.current||!row||!Number.isFinite(row.revision)||row.revision<=revision.current)return;
     if(!isRecord(row.draft)||!isRecord(row.draft.profile)){setSyncError('The updated workspace profile is incomplete. Your local edits are kept; retry loading.');return;}
     const remote=workspaceSnapshot(row.draft);
     const merged=mergeWorkspace(workspaceSnapshot(JSON.parse(lastSaved.current)),latest.current,remote);
     if(merged.conflicts.length){setSaveConflicts(merged.conflicts);setSync('Sync pending');setSyncError(conflictMessage);return;}
     revision.current=row.revision;lastSaved.current=JSON.stringify(remote);applySnapshot(merged.draft);setSaveConflicts([]);setSyncError('');setSync(sameWorkspace(merged.draft,remote)?'Saved':'Unsaved changes');
    });queue.current=pending;

   }).subscribe();
  return()=>{void supabase.removeChannel(channel);};
 },[session.user.id,refreshBookings,applySnapshot]);
 useEffect(()=>{void refreshBookings();const onFocus=()=>void refreshBookings();window.addEventListener('focus',onFocus);return()=>window.removeEventListener('focus',onFocus);},[refreshBookings]);
 useEffect(()=>{const p=ACCENT_PALETTES[(profile.themeAccentKey as AccentPaletteKey)||'slate'];applyPrimaryAccentCssVar(profile.customAccentColor||p?.primaryHex||'#0f172a',p?.secondaryHex||'#334155');},[profile.customAccentColor,profile.themeAccentKey]);
 const applyTemplate=(id:BusinessTypeId)=>{const t=templates.find(t=>t.id===id)||CATEGORY_TEMPLATES[id];if(!t)return;setServices(servicesForTemplate(services,profile,t));setProfile(p=>({...applyTemplateDesign(p,t),serviceCatalogueInitialized:true}));if(id==='mens_hair_studio'){setStylists(prev=>[...prev,...MENS_STAFF.filter(s=>!prev.some(p=>p.id===s.id)).map(s=>({...s,isTemplateSeed:true}))]);setLoyaltyConfig(structuredClone(MENS_LOYALTY));}else if(!stylists.length)setStylists(t.stylists.map(s=>({...s,isTemplateSeed:true})));else if(id==='beauty_parlour')setStylists(prev=>upgradeLegacyBeautyParlourStylists(prev,'beauty_parlour'));};
 const ironInkSeeded=useRef('');
 useEffect(()=>{if(!onboardingComplete||profile.businessType!=='tattoo_studio')return;const payload:Template12WorkspaceDraft={profile,services,stylists,galleryUrls:extras.gallery||[]};const timer=setTimeout(()=>{void template12Sync.save(payload,async()=>{if(ironInkSeeded.current!==session.user.id){await ensureTemplate12Seeded();ironInkSeeded.current=session.user.id;}return syncIronInkWorkspace(session.user.id,payload.profile,payload.services,payload.stylists,payload.galleryUrls);});},900);return()=>clearTimeout(timer);},[onboardingComplete,profile,services,stylists,extras.gallery,session.user.id,template12Sync.save]);
 const chooseTemplate=(id:BusinessTypeId)=>{applyTemplate(id);setCurrentView('wizard');};
 // Template 13 customizer: opened from the template gallery demo or from this salon's website editor.
 const [archCustomizer,setArchCustomizer]=useState(()=>savedUi.archCustomizer===true&&isArchFlutterTemplate(profile.businessType));
 const [vedaCustomizer,setVedaCustomizer]=useState(()=>savedUi.vedaCustomizer===true&&isVedaTemplate(profile.businessType));
 useEffect(()=>{writeWorkspaceUiState(uiStorageKey,{version:1,currentView,dashboardTab,clientPreview,clientDevice,previewReturnView:previewReturnView.current,archCustomizer,vedaCustomizer});},[uiStorageKey,currentView,dashboardTab,clientPreview,clientDevice,archCustomizer,vedaCustomizer]);
 const pendingCustomizerConfig=useRef<ArchFlutterCustomizerConfig|null>(null);
 const applyCustomizerWorkspace=useCallback((next:CustomizerWorkspace)=>{setProfile(next.profile);setServiceState(next.services);setStylists(next.stylists);setExtras({...DEFAULT_EXTRAS,...next.extras});void flush().catch(()=>{});},[flush]);
 const pendingVedaWorkspace=useRef<MensWorkspace|null>(null);
 const customizeTemplate=(id:BusinessTypeId,config?:ArchFlutterCustomizerConfig,workspace?:MensWorkspace)=>{pendingCustomizerConfig.current=config??null;pendingVedaWorkspace.current=workspace??null;chooseTemplate(id);};
 useEffect(()=>{const workspace=pendingVedaWorkspace.current;if(!workspace||!isVedaTemplate(profile.businessType)&&profile.businessType!=='mens_hair_studio')return;pendingVedaWorkspace.current=null;setProfile(workspace.profile);setServiceState(workspace.services);setStylists(workspace.stylists);if(workspace.loyaltyConfig)setLoyaltyConfig(workspace.loyaltyConfig);void flush().catch(()=>{});},[profile,services,stylists,flush]);
 useEffect(()=>{const config=pendingCustomizerConfig.current;if(!config||!isArchFlutterTemplate(profile.businessType))return;pendingCustomizerConfig.current=null;applyCustomizerWorkspace(applyCustomizerConfig(config,{profile,services,stylists,extras}));},[profile,services,stylists,extras,applyCustomizerWorkspace]);
 const publishing=useRef(false);
 useEffect(()=>{setPublishError('');},[currentView]);
 const publish=async()=>{
  if(publishing.current)throw new Error('Your website is already being published.');
  publishing.current=true;
  try{
    const persisted=await publishSalonWebsite({
      expectedWorkspaceOwnerId:account.user_id,
      profile,
      services,
      getLatestWorkspace:()=>({profile:latest.current.profile,services:latest.current.services}),
      getUser:async()=>{
        const {data,error}=await supabase.auth.getUser();
        if(error)throw error;
        return data.user?{id:data.user.id}:null;
      },
      getWorkspaceOwnerId:async(workspaceId)=>{
        const {data,error}=await supabase.from('studioflow_accounts').select('user_id').eq('user_id',workspaceId).maybeSingle();
        if(error)throw error;
        return data?.user_id??null;
      },
      flush:async()=>{
       for(let attempt=0;attempt<3;attempt++){
        await flush();
        if(!unverifiedBaseline.current&&sameWorkspace(latest.current,JSON.parse(lastSaved.current)))return;
       }
       throw new Error('Your edits are still syncing. Try publishing again after they are saved.');
      },
      publishRpc:async()=>await supabase.rpc('studioflow_publish'),
    });
    // Re-parse at the state boundary so only confirmed database fields can
    // update the customer-visible published status and URL.
    const publishedWebsite=parsePublishedWebsite(persisted);
    setPublished(publishedWebsite);
    setProfile(current=>current.subdomain===publishedWebsite.slug?current:{...current,subdomain:publishedWebsite.slug});
    await runOptionalPublishTracking(async()=>{
      const {error}=await supabase.rpc('studioflow_track_publish');
      if(error)throw error;
    },diagnostics=>console.warn('[StudioFlow] Optional publish referral/onboarding tracking failed',diagnostics));
  }catch(error){
    console.error('[StudioFlow] Publish website failed',publishingErrorDiagnostics(error));
    throw error;
  }finally{publishing.current=false;}
};
 const book=async(apt:Appointment)=>{await flush();if(!published)throw new Error('Publish your salon website before accepting bookings.');const isAura=profile.businessType==='unisex_salon';const isMens=profile.businessType==='mens_hair_studio';const rpc=isMens?'studioflow_mens_book':apt.branchId?(apt.couponCode?'studioflow_branch_coupon_book':'studioflow_branch_book'):(apt.couponCode?(isAura?'studioflow_aura_coupon_book':'studioflow_coupon_book'):'studioflow_book');const {data,error}=await supabase.rpc(rpc,{p_slug:published.slug,p_request:apt});if(error)throw error;await refreshBookings();return (data?.payload||data) as Appointment;};
 const updateAppointments:React.Dispatch<React.SetStateAction<Appointment[]>>=next=>{
  const updated=typeof next==='function'?next(appointments):next;
  const changes=updated.filter(apt=>appointments.some(old=>old.id===apt.id&&old.status!==apt.status));
  if(!changes.length)return;
  setBookingError('');
  void (async()=>{for(const apt of changes){const {error}=await supabase.rpc(apt.status==='completed'?'studioflow_complete_visit':'studioflow_update_booking',apt.status==='completed'?{p_id:apt.id,p_method:apt.posMethod||'cash',p_amount:Math.max(0,apt.servicePrice-(apt.amountPaid||0))}:{p_id:apt.id,p_status:apt.status});if(error)throw error;
    if(apt.status==='cancelled'){const refund=await supabase.functions.invoke('studioflow-payments',{body:{action:'refundBooking',bookingId:apt.id}});if(refund.error)setBookingError('Booking cancelled, but the online-advance refund could not be started. It remains queued for retry — recheck Payments before telling the customer it is refunded.');}
    if(apt.status==='completed')setClients(prev=>prev.map(c=>{if(c.phone!==apt.clientPhone&&c.name.toLowerCase()!==apt.clientName.toLowerCase())return c;const earned=Math.round((loyaltyConfig.pointsPerVisit+Math.round(apt.servicePrice/100*loyaltyConfig.pointsPerHundredSpent))*(loyaltyConfig.tierMultipliers[c.loyaltyTier||'bronze']||1));const lifetime=(c.lifetimePoints||c.points||0)+earned;return {...c,points:(c.points||0)+earned,lifetimePoints:lifetime,loyaltyTier:calculateLoyaltyTier(lifetime,loyaltyConfig.tierThresholds),pointHistory:[{id:`booking-${apt.id}`,date:apt.date,description:`Completed Appointment: ${apt.serviceName}`,pointsChange:earned,type:'spend_earned' as const},...(c.pointHistory||[])]};}));
   }await refreshBookings();})().catch(()=>setBookingError('Could not update the booking. Refresh bookings and try again.'));
 };

 const navigateOwnerModule=(moduleId:number)=>{setCurrentView('owner');const url=new URL(window.location.href);url.searchParams.set('module',String(moduleId));window.history.pushState(null,'',url);window.dispatchEvent(new PopStateEvent('popstate'));};
 const logout=async()=>{
  let keepLocalDraft=false;
  const editorDraftExists=(()=>{try{return Boolean(localStorage.getItem(`${cacheKey}_arch_customizer`)||localStorage.getItem(`${cacheKey}_veda_customizer`));}catch{return false;}})();
  let flushFailed=false;
  try{await flush();}catch{
   flushFailed=true;
   persistLocal(latest.current);
   await localDraftWrite.current.catch(()=>{});
  }
  const indexedRecovery=await readWorkspaceRecovery(session.user.id,cacheKey);
  const localWorkspaceDraft=(()=>{try{return JSON.parse(localStorage.getItem(cacheKey)||'null')?.draft;}catch{return null;}})();
  const hasDeviceRecovery=Boolean(
   isRecord(localWorkspaceDraft)&&sameWorkspace(localWorkspaceDraft,latest.current)
   || indexedRecovery&&isRecord(indexedRecovery.draft)&&sameWorkspace(indexedRecovery.draft,latest.current)
  );
  const hasPendingWork=editorDraftExists||hasDeviceRecovery;
  if(hasPendingWork){
   // OK keeps the local recovery copy; Cancel explicitly discards it and
   // continues logout. Both choices are deliberate and must not trap the user.
   keepLocalDraft=window.confirm('Some changes are not synced. Click OK to sign out and keep the recovery draft on this device. Click Cancel to discard the draft and sign out.');
  }else if(flushFailed){
   if(!window.confirm('The cloud save failed and no device recovery copy is available. Sign out and discard the unsaved changes?'))return;
  }
  const result=await supabase.auth.signOut();
  if(result.error){setBookingError('Could not sign out. Please try again.');return;}
  try{
   localStorage.removeItem(uiStorageKey);
   localStorage.removeItem(marketingDraftKey);
   localStorage.removeItem(`${cacheKey}_wizard_step`);
   localStorage.removeItem(`studioflow_template15_draft_${session.user.id}`);
   if(!keepLocalDraft){
    localStorage.removeItem(cacheKey);
    localStorage.removeItem(`${cacheKey}_conflict`);
    localStorage.removeItem(`${cacheKey}_arch_customizer`);
    localStorage.removeItem(`${cacheKey}_veda_customizer`);
   }
  }catch{}
  if(!keepLocalDraft)await clearWorkspaceRecovery(session.user.id,cacheKey);
  let preserveRecoveryDraft=false;
  try{await flush();}catch{
   let kept=false;
   try{kept=sameWorkspace(JSON.parse(localStorage.getItem(cacheKey)||'null')?.draft,latest.current);}catch{}
   if(!kept){
    const indexedDraft=await readWorkspaceRecoveryDraft(session.user.id);
    kept=Boolean(indexedDraft&&sameWorkspace(indexedDraft.draft,latest.current));
   }
   const warning=kept?'Your latest changes are pending sync. Sign out and keep the draft on this device?':'Your latest changes could not be saved. Sign out and discard them?';
   if(!window.confirm(warning))return;
   preserveRecoveryDraft=kept;
  }
  const result=await supabase.auth.signOut({scope:'local'});
  if(result.error){setBookingError('Could not sign out. Please try again.');return;}
  if(!preserveRecoveryDraft){
   try{localStorage.removeItem(cacheKey);localStorage.removeItem(uiCacheKey);localStorage.removeItem(`${cacheKey}_wizard_progress`);localStorage.removeItem(`${cacheKey}_salon_name`);}catch{}
   await clearWorkspaceRecoveryDraft(session.user.id);
  }
 };
 const templateSyncProblem=profile.businessType==='tattoo_studio'&&['error','draft'].includes(template12Sync.status);
 const notice=recoveryNotice?'A local draft differs from the latest saved website.':syncError||publishError||bookingError||bookingRefreshError||(templateSyncProblem?'Could not sync the tattoo website.': '');
 const visibleNotice=notice&&!dismissedNotices.includes(notice);
 const offline=typeof navigator!=='undefined'&&navigator.onLine===false;
 const status=sync==='Saving…'?'Saving…':dirty?(offline?(localDraftSaved?'Offline – Saved on this device':'Offline – Recovery save pending'):(sync==='Sync pending'?'Sync failed – Retry':localDraftSaved?'Saved on this device · Sync pending':'Unsaved changes')):recoveryNotice?'Local draft available':'Saved';
 return <div id="owner-workspace" data-testid="owner-workspace-shell" data-website-setup={!published&&(currentView==='wizard'||currentView==='preview')?'in-progress':undefined} data-workspace-sync={!dirty&&!recoveryNotice?'saved':'pending'} className="min-h-screen bg-white text-slate-900">
  {!clientPreview&&<><Header brandName={extras.whiteLabel.platformName} currentView={currentView} setCurrentView={view=>view==='dashboard'?openDashboard():setCurrentView(view)} salonName={profile.businessName} canCreateWebsite={canCreateWebsite} websiteUrl={published?websiteLink(published.slug):undefined} onOpenWorkspace={()=>navigateOwnerModule(OWNER_OVERVIEW_MODULE)} onBuildWebsiteClick={()=>{if(canCreateWebsite||currentView==='wizard')setCurrentView('wizard');else navigateOwnerModule(2);}} onPreviewWebsite={openClientPreview} onNavigateModule={navigateOwnerModule} onLogout={logout} userLabel={session.user.user_metadata?.full_name||session.user.email||'Owner'} settings={<>
 const status=sync==='Saving…'?'Saving…':!isOnline?localDraftSaved?'Offline – Saved on this device':'Offline – changes not yet saved':syncError?'Sync failed – Retry':dirty?localDraftSaved?'Draft on this device':'Unsaved changes':recoveryNotice?'Local draft available':'Saved';
 return <div id="owner-workspace" data-testid="owner-workspace-shell" data-workspace-view={currentView} data-website-setup={!published&&(currentView==='wizard'||currentView==='preview')?'in-progress':undefined} data-workspace-sync={!dirty&&!recoveryNotice?'saved':'pending'} className="min-h-screen bg-white text-slate-900">
  <Header brandName={extras.whiteLabel.platformName} currentView={currentView} setCurrentView={view=>view==='dashboard'?openDashboard():setCurrentView(view)} salonName={profile.businessName} published={Boolean(published)} onBuildWebsiteClick={()=>published?navigateOwnerModule(2):setCurrentView('wizard')} onPreviewToggle={toggleDraftPreview} onNavigateModule={navigateOwnerModule} onLogout={logout} userLabel={session.user.user_metadata?.full_name||session.user.email||'Owner'} settings={<>
    <button type="button" className="secondary-action justify-start" onClick={()=>void refreshBookings()}>Refresh bookings</button>
    <div className="px-3 py-1"><BusinessNotificationLink session={session} /></div>
    <a className="secondary-action justify-start" href="/login?security=1">Account security</a>
    <a className="secondary-action justify-start" href="/?recovery=1">Change password</a>
    <div id="owner-app-update-settings" className="empty:hidden" />
  </>} />
  <div className="mx-auto max-w-7xl px-3 sm:px-6">
    <div className="flex min-h-11 flex-wrap items-center justify-end gap-x-3 py-1 text-xs text-slate-600">
      <BookingNotificationInbox key={session.user.id} userId={session.user.id} onNavigate={link=>{
        if(link==='/?module=20')navigateOwnerModule(20);
        else window.location.assign(link);
      }}/>
      {visibleNotice?null:<span role="status">{status}</span>}
      {!visibleNotice&&(recoveryNotice||saveConflicts.length>0)&&<button type="button" className="min-h-11 font-semibold underline" onClick={()=>setDismissedNotices(previous=>previous.filter(item=>item!==notice))}>Review draft</button>}
      {dirty&&sync!=='Saving…'&&<button type="button" data-testid="workspace-save-now" className="min-h-11 rounded-lg px-2 font-semibold text-emerald-800 hover:bg-emerald-50" onClick={()=>void flush().catch(()=>{})}>Save now</button>}
    </div>
    {visibleNotice&&<section className="mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2 text-sm text-amber-950" aria-label="Workspace notification">
      <div className="min-w-0 flex-1 px-1.5 py-1">
        <p role="alert" className="break-words"><span>{notice}</span>{syncError&&!recoveryNotice&&localDraftSaved&&' Your draft is on this device.'}</p>
        {recoveryNotice?<div className="flex flex-wrap gap-2">
          <button type="button" className="min-h-11 font-semibold underline" onClick={()=>{
           const base=isRecord(cached?.base?.profile)?workspaceSnapshot(cached.base):null;
           const message=base?'Keep this device’s edits where they conflict with the saved workspace?':'Replace the current workspace with the draft on this device?';
           if(!window.confirm(message))return;
           const local=workspaceSnapshot(cached.draft);
           applySnapshot(base?mergeWorkspace(base,local,latest.current,'local').draft:local);
           try{localStorage.removeItem(`${cacheKey}_conflict`);}catch{}
           setRecoveryNotice(false);
          }}>Restore local draft</button>
          <button type="button" className="min-h-11 font-semibold underline" onClick={()=>{
           if(!window.confirm('Discard the draft on this device? This cannot be undone.'))return;
           try{
            localStorage.removeItem(`${cacheKey}_conflict`);
            if(!dirty)localStorage.removeItem(cacheKey);
           }catch{}
           setRecoveryNotice(false);
          }}>Discard draft</button>
        </div>:saveConflicts.length>0?<div className="flex flex-wrap gap-3">
          <button type="button" className="min-h-11 font-semibold underline" onClick={()=>void flush('local').catch(()=>{})}>Keep my edits &amp; merge</button>
          <button type="button" className="min-h-11 font-semibold underline" onClick={()=>{if(window.confirm('Replace conflicting local edits with the saved version?'))void flush('remote').catch(()=>{});}}>Use cloud edits &amp; merge</button>
        </div>:(syncError||(!publishError&&!bookingError))&&<button type="button" className="min-h-11 font-semibold underline disabled:no-underline" disabled={sync==='Saving…'} onClick={()=>{
          if(syncError)void flush().catch(()=>{});
          else if(bookingRefreshError)void refreshBookings();
          else void template12Sync.retry();
        }}>{sync==='Saving…'?'Saving…':'Try again'}</button>}
      </div>
      <button type="button" className="min-h-11 min-w-11 rounded-lg text-lg hover:bg-amber-100" aria-label="Dismiss notification" onClick={()=>setDismissedNotices(previous=>[...previous,notice])}>×</button>
    </section>}
  </div>
  </>}
  <AppErrorBoundary resetKey={currentView} onRecover={()=>setCurrentView('owner')}>
  {(currentView==='owner'||(clientPreview&&previewReturnView.current==='owner'))&&<div hidden={clientPreview}><OwnerWorkspace ownerId={account.user_id} defaultOwnerModule={canCreateWebsite?2:OWNER_OVERVIEW_MODULE} clients={clients} setClients={setClients} loyaltyConfig={loyaltyConfig} setLoyaltyConfig={setLoyaltyConfig} profile={profile} setProfile={setProfile} services={services} setServices={setServices} stylists={stylists} setStylists={setStylists} appointments={appointments} extras={extras} setExtras={setExtras} published={published} onPublish={publish} onPublishProblem={setPublishError} sessionEmail={session.user.email||''} templates={templates} onOpenPreview={()=>setCurrentView('preview')} onOpenDashboard={openDashboard} onOpenWizard={()=>setCurrentView('wizard')} onRefreshBookings={refreshBookings} sync={sync} syncError={syncError} /></div>}

  {currentView==='landing'&&<LandingPage setCurrentView={setCurrentView} onSelectCategory={chooseTemplate} onCustomizeTemplate={customizeTemplate} />}
  {(currentView==='wizard'||(clientPreview&&previewReturnView.current==='wizard'))&&<div hidden={clientPreview}><OnboardingWizard profile={profile} setProfile={setProfile} services={services} setServices={setServices} stylists={stylists} setStylists={setStylists} templates={templates} draftNameKey={`${cacheKey}_salon_name`} stepStorageKey={`${cacheKey}_wizard_step`} gallery={extras.gallery} setGallery={gallery=>setExtras(prev=>({...prev,gallery}))} onComplete={()=>{try{localStorage.removeItem(`${cacheKey}_wizard_step`);}catch{}setOnboardingComplete(true);setCurrentView('preview');void markOwnerOnboardingComplete(session.user.id);}} /></div>}
  {currentView==='preview'&&!clientPreview&&<OwnerDraftBookingPreview.Provider value={!published}><div className="max-w-6xl mx-auto px-4 pt-4"><WebsitePublishPanel published={published} onPublish={publish} onPublishProblem={setPublishError} onEdit={()=>canCreateWebsite?setCurrentView('wizard'):navigateOwnerModule(2)} profile={profile} services={services} stylists={stylists}/></div><Suspense fallback={<p role="status" className="p-4 text-center">Loading website preview…</p>}><SalonWebsitePreview onEnterClientPreview={openClientPreview} profile={profile} setProfile={setProfile} services={services} setServices={setServices} stylists={stylists} setStylists={setStylists} gallery={extras.gallery} policies={extras.policies} branding={extras.whiteLabel} loyaltyConfig={loyaltyConfig} onManageDashboard={openDashboard} onAddAppointment={book} onSelectCategory={applyTemplate} onMensLoyaltyChange={setLoyaltyConfig} onOpenCustomizer={isArchFlutterTemplate(profile.businessType)?()=>setArchCustomizer(true):isVedaTemplate(profile.businessType)?()=>setVedaCustomizer(true):undefined} /></Suspense></OwnerDraftBookingPreview.Provider>}
  {currentView==='preview'&&clientPreview&&<OwnerDraftBookingPreview.Provider value>
    <section aria-label="Draft website preview" className="flex min-h-dvh flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b bg-white p-3">
        <button ref={previewBackButton} type="button" className="secondary-action min-h-11" onClick={closeClientPreview}>Back to Editing</button>
        <span role="status" className="text-xs text-slate-600">{status}</span>
        <div className="flex flex-wrap gap-2" aria-label="Preview device">
          {(['desktop','tablet','mobile'] as const).map(mode=><button key={mode} type="button" className="secondary-action min-h-11 capitalize" aria-pressed={mode===clientDevice} onClick={()=>setClientDevice(mode)}>{mode}</button>)}
        </div>
      </div>
      <div className="h-[min(78dvh,60rem)] min-h-64">
        <WebsiteDeviceFrame mode={clientDevice} title="Client-facing salon preview" minHeight={0}>{doc=>
          <Suspense fallback={<p role="status" className="p-4 text-center">Loading website preview…</p>}>
            <SalonWebsitePreview previewDocument={doc} readOnly profile={profile} services={services} stylists={stylists} gallery={extras.gallery} policies={extras.policies} branding={extras.whiteLabel} loyaltyConfig={loyaltyConfig} onAddAppointment={book}/>
          </Suspense>
        }</WebsiteDeviceFrame>
      </div>
    </section>
  </OwnerDraftBookingPreview.Provider>}
  {archCustomizer&&isArchFlutterTemplate(profile.businessType)&&<Suspense fallback={<p role="status" className="p-8 text-center">Loading the Template 13 customizer…</p>}><ArchFlutterCustomizerGate siteId={published?.slug||''} draftStorageKey={`${cacheKey}_arch_customizer`} profile={profile} services={services} stylists={stylists} extras={extras} loyaltyConfig={loyaltyConfig} publishedSlug={published?.slug||null} initialTab="brand" onApply={applyCustomizerWorkspace} onPublish={async()=>{await publish();}} onOpenPayments={()=>{setArchCustomizer(false);setCurrentView('owner');}} onClose={()=>setArchCustomizer(false)} /></Suspense>}
  {vedaCustomizer&&isVedaTemplate(profile.businessType)&&<Suspense fallback={<p role="status" className="p-8 text-center">Loading the Template 14 customizer…</p>}><VedaCustomizerGate siteId={published?.slug||''} draftStorageKey={`${cacheKey}_veda_customizer`} profile={profile} services={services} stylists={stylists} publishedSlug={published?.slug||null} initialTab="launch" onApply={next=>{setProfile(next.profile);setServiceState(next.services);setStylists(next.stylists);void flush().catch(()=>{});}} onPublish={async()=>{await publish();}} onClose={()=>setVedaCustomizer(false)} /></Suspense>}
  {(currentView==='dashboard'||(clientPreview&&previewReturnView.current==='dashboard'))&&<div hidden={clientPreview}><SaaSDashboard draftStorageKey={marketingDraftKey} onTabChange={setDashboardTab} publishedSlug={published?.slug} templates={templates} onPreviewTemplate={id=>{location.assign(`/?template=${encodeURIComponent(id)}`);}} onCustomizeTemplate={id=>customizeTemplate(id)} ownerId={session.user.id} gallery={extras.gallery} setGallery={images=>setExtras(prev=>({...prev,gallery:images}))} initialTab={dashboardTab} profile={profile} setProfile={setProfile} services={services} setServices={setServices} stylists={stylists} setStylists={setStylists} appointments={appointments} setAppointments={updateAppointments} clients={clients} setClients={setClients} loyaltyConfig={loyaltyConfig} setLoyaltyConfig={setLoyaltyConfig} onNavigateToPreview={()=>setCurrentView('preview')} onRefreshBookings={refreshBookings} /></div>}
  {currentView==='owner'&&<OwnerWorkspace ownerId={account.user_id} initialModuleId={savedUiState.module} clients={clients} setClients={setClients} loyaltyConfig={loyaltyConfig} setLoyaltyConfig={setLoyaltyConfig} profile={profile} setProfile={setProfile} services={services} setServices={setServices} stylists={stylists} setStylists={setStylists} appointments={appointments} extras={extras} setExtras={setExtras} published={published} onPublish={publish} onPublishProblem={setPublishError} sessionEmail={session.user.email||''} templates={templates} onOpenPreview={()=>setCurrentView('preview')} onOpenDashboard={openDashboard} onOpenWizard={()=>setCurrentView('wizard')} onRefreshBookings={refreshBookings} sync={sync} syncError={syncError} />}

  {currentView==='landing'&&<LandingPage setCurrentView={setCurrentView} onSelectCategory={chooseTemplate} onCustomizeTemplate={customizeTemplate} />}
  {currentView==='wizard'&&<OnboardingWizard profile={profile} setProfile={setProfile} services={services} setServices={setServices} stylists={stylists} setStylists={setStylists} templates={templates} draftNameKey={`${cacheKey}_salon_name`} progressKey={`${cacheKey}_wizard_progress`} gallery={extras.gallery} setGallery={gallery=>setExtras(prev=>({...prev,gallery}))} onComplete={()=>{try{localStorage.removeItem(`${cacheKey}_wizard_progress`);}catch{}setOnboardingComplete(true);setCurrentView('preview');void markOwnerOnboardingComplete(session.user.id);}} />}
  {currentView==='preview'&&!clientPreview&&<OwnerDraftBookingPreview.Provider value={!published}><div className="max-w-6xl mx-auto px-4 pt-4"><WebsitePublishPanel published={published} onPublish={publish} onPublishProblem={setPublishError} onEdit={()=>published?navigateOwnerModule(2):setCurrentView('wizard')} profile={profile} services={services} stylists={stylists}/></div><Suspense fallback={<p role="status" className="p-4 text-center">Loading website preview…</p>}><SalonWebsitePreview onEnterClientPreview={()=>{setClientPreview(true);}} profile={profile} setProfile={setProfile} services={services} setServices={setServices} stylists={stylists} setStylists={setStylists} gallery={extras.gallery} policies={extras.policies} branding={extras.whiteLabel} loyaltyConfig={loyaltyConfig} onManageDashboard={openDashboard} onAddAppointment={book} onSelectCategory={applyTemplate} onMensLoyaltyChange={setLoyaltyConfig} onOpenCustomizer={isArchFlutterTemplate(profile.businessType)?()=>setArchCustomizer(true):isVedaTemplate(profile.businessType)?()=>setVedaCustomizer(true):undefined} /></Suspense></OwnerDraftBookingPreview.Provider>}
  {currentView==='preview'&&clientPreview&&<OwnerDraftBookingPreview.Provider value={!published}><div className="flex h-[calc(100dvh-13rem)] min-h-[18rem] flex-col sm:h-[calc(100dvh-7.5rem)] sm:min-h-[24rem]"><div className="flex flex-wrap items-center gap-3 border-b bg-white p-3 pb-[calc(.75rem+env(safe-area-inset-bottom))]"><button className="secondary-action min-h-11" onClick={toggleDraftPreview}>Back to Editing</button><span className="text-xs">Draft preview · not published</span><span role="status" className="ml-auto text-xs text-slate-600">{sync==='Saving…'?'Saving draft…':dirty?localDraftSaved?'Draft saved locally · sync pending':'Unsaved changes · syncing…':'Draft saved'}</span><div className="flex flex-wrap gap-2">{(['desktop','tablet','mobile'] as const).map(mode=><button key={mode} className="secondary-action min-h-11 capitalize" aria-pressed={mode===clientDevice} onClick={()=>setClientDevice(mode)}>{mode}</button>)}</div></div><div className="flex-1 min-h-0"><WebsiteDeviceFrame mode={clientDevice} title="Client-facing salon preview">{doc=><SalonWebsitePreview previewDocument={doc} readOnly profile={{...profile,subdomain:published?.slug||''}} services={services} stylists={stylists} gallery={extras.gallery} policies={extras.policies} branding={extras.whiteLabel} loyaltyConfig={loyaltyConfig} onAddAppointment={book}/>}</WebsiteDeviceFrame></div></div></OwnerDraftBookingPreview.Provider>}
  {archCustomizer&&isArchFlutterTemplate(profile.businessType)&&<Suspense fallback={<p role="status" className="p-8 text-center">Loading the Template 13 customizer…</p>}><ArchFlutterCustomizerGate siteId={published?.slug||''} profile={profile} services={services} stylists={stylists} extras={extras} loyaltyConfig={loyaltyConfig} publishedSlug={published?.slug||null} initialTab="brand" onApply={applyCustomizerWorkspace} onPublish={async()=>{await publish();}} onOpenPayments={()=>{setArchCustomizer(false);setCurrentView('owner');}} onClose={()=>setArchCustomizer(false)} /></Suspense>}
  {vedaCustomizer&&isVedaTemplate(profile.businessType)&&<Suspense fallback={<p role="status" className="p-8 text-center">Loading the Template 14 customizer…</p>}><VedaCustomizerGate siteId={published?.slug||''} profile={profile} services={services} stylists={stylists} publishedSlug={published?.slug||null} initialTab="launch" onApply={next=>{setProfile(next.profile);setServiceState(next.services);setStylists(next.stylists);void flush().catch(()=>{});}} onPublish={async()=>{await publish();}} onClose={()=>setVedaCustomizer(false)} /></Suspense>}
  {currentView==='dashboard'&&<SaaSDashboard publishedSlug={published?.slug} templates={templates} onPreviewTemplate={id=>{location.assign(`/?template=${encodeURIComponent(id)}`);}} onCustomizeTemplate={id=>customizeTemplate(id)} ownerId={session.user.id} gallery={extras.gallery} setGallery={images=>setExtras(prev=>({...prev,gallery:images}))} initialTab={dashboardTab} profile={profile} setProfile={setProfile} services={services} setServices={setServices} stylists={stylists} setStylists={setStylists} appointments={appointments} setAppointments={updateAppointments} clients={clients} setClients={setClients} loyaltyConfig={loyaltyConfig} setLoyaltyConfig={setLoyaltyConfig} onNavigateToPreview={()=>setCurrentView('preview')} onRefreshBookings={refreshBookings} />}
  </AppErrorBoundary>
 </div>;
}
function readInitialPublishedSite(slug:string){
 if(typeof document==='undefined')return null;
 const element=document.getElementById('nexora-published-site-data');
 if(!element?.textContent)return null;
 try{
  const payload=JSON.parse(element.textContent);
  return payload?.slug===slug&&payload?.site&&typeof payload.site==='object'?payload.site:null;
 }catch{return null;}
}
export function PublishedWebsite({slug,session,previewComponent}:{key?:React.Key;slug:string;session:Session|null;previewComponent?:React.ComponentType<SalonWebsitePreviewProps>}){
 const customerAccount=useCustomerProfile(session,0);
 const [customerReferralReady,setCustomerReferralReady]=useState(false);
 useEffect(()=>setCustomerReferralReady(true),[]);
 const [showBookings,setShowBookings]=useState(false);
 const [site,setSite]=useState<any>(()=>readInitialPublishedSite(slug));const hasServerRenderedSite=useRef(Boolean(readInitialPublishedSite(slug)));const [error,setError]=useState('');const [retry,setRetry]=useState(0);const [countdown, setCountdown] = useState(0);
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
   if(!data){if(!loaded){const fallback=developmentTemplateForSiteSlug(slug,import.meta.env.DEV);if(fallback){setDevFallbackTemplate(fallback.id);setError('');}else{setDevFallbackTemplate(null);setError('This salon website is not published.');}}return;}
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
  void refresh();const channel=supabase.channel(`public-site-${slug}`).on('postgres_changes',{event:'UPDATE',schema:'public',table:'studioflow_websites',filter:`slug=eq.${slug}`},()=>void refresh()).subscribe();const interval=setInterval(()=>void refresh(),15000);const browserWindow=typeof window!=='undefined'&&typeof window.addEventListener==='function'?window:null;const browserDocument=typeof document!=='undefined'&&typeof document.addEventListener==='function'?document:null;browserWindow?.addEventListener('focus',refresh);browserDocument?.addEventListener('visibilitychange',refresh);return()=>{active=false;void supabase.removeChannel(channel);clearInterval(interval);browserWindow?.removeEventListener('focus',refresh);browserDocument?.removeEventListener('visibilitychange',refresh);};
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
 if(devFallbackTemplate)return <TemplateEntry templateId={devFallbackTemplate}/>;
 if(error)return <main className="p-10"><h1 className="text-2xl font-bold">Website unavailable</h1><p>{error.includes('not published') ? 'The salon owner has not published this website yet.' : error}</p><p className="text-sm text-slate-500 mt-2">Retrying automatically in {countdown} seconds...</p><div className="mt-4 flex flex-col gap-3"><div className="flex gap-3"><button className="primary-action" onClick={()=>{setError('');setSite(null);setRetry(r=>r+1);}}>Try again</button><a className="secondary-action" href="/">Open NEXORA</a></div><details className="mt-4 p-4 border rounded-xl"><summary className="font-semibold cursor-pointer">Need help publishing?</summary><p className="mt-2 text-sm text-slate-600">If you are the salon owner, please sign in to your Salon Workspace, complete the setup, and click the 'Publish' button in the dashboard to make your website live.</p></details></div></main>;
 if(!site)return <Loading text="Loading salon website…" />;
 const book=async(apt:Appointment)=>{if(!session){setAuthMode('signin');throw new Error('Please log in or create a customer account to continue your booking.');}const isAura=site?.profile?.businessType==='unisex_salon';const isMens=site?.profile?.businessType==='mens_hair_studio';const rpc=isMens?'studioflow_mens_book':apt.branchId?(apt.couponCode?'studioflow_branch_coupon_book':'studioflow_branch_book'):(apt.couponCode?(isAura?'studioflow_aura_coupon_book':'studioflow_coupon_book'):'studioflow_book');const {data,error}=await supabase.rpc(rpc,{p_slug:slug,p_request:apt});if(error)throw error;return data?.payload||data;};
 // The SSR payload is already normalized by renderPublishedSalonHtml.
 // Re-normalizing it before hydration can mutate demo flags, reviews, gallery
 // and catalogue defaults, so the first browser tree no longer matches HTML.
 // Use the exact serialized fields for hydration; later live refreshes return
 // the raw public view row and continue through normalizeWorkspace below.
 const PreviewComponent=previewComponent||SalonWebsitePreview;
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
 return <><div className="bg-white border-b px-4 py-2 flex justify-between gap-3 text-xs"><a className="text-violet-600 font-semibold" href={CUSTOMER_APP_PUBLIC_PATH+'?site='+encodeURIComponent(slug)}>Open this salon in Nexora App ↗</a><a className="text-violet-600" href={CUSTOMER_APP_PUBLIC_PATH+'?tab=bookings'}>My Bookings</a></div>{showBookings&&<SalonBookingsDialog profile={{...content.profile,subdomain:slug}} onClose={()=>setShowBookings(false)}/>}{authMode&&<div className="fixed inset-0 z-[100] bg-black/50 p-4 flex items-center justify-center" onClick={()=>setAuthMode(null)}><section role="dialog" aria-modal="true" aria-label="Customer account" className="bg-white text-slate-900 rounded-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto p-4" onClick={e=>e.stopPropagation()}><button className="secondary-action mb-3" onClick={()=>setAuthMode(null)}>Close</button>{session?<Suspense fallback={<p role="status">Loading account settings…</p>}><WebsiteCustomerAccount session={session} account={customerAccount}/></Suspense>:<AuthPage key={authMode} compact customerMode initialMode={authMode} returnSlug={slug} redirectPathOverride={stayOnSitePath}/>}</section></div>}<Suspense fallback={<main role="status">Loading salon website…</main>}><PreviewComponent key={slug} customerSignedIn={customerReferralReady&&!!session} customerName={customerReferralReady?(customerAccount.profile.full_name||session?.user.user_metadata?.full_name||'My account'):'My account'} customerPhotoUrl={customerReferralReady?customerAccount.photoUrl:''} onCustomerSignOut={()=>{void supabase.auth.signOut({scope:'local'});}} onCustomerAccount={mode=>setAuthMode(mode||'signin')} profile={{...content.profile,subdomain:slug}} services={!customerReferralReady&&hasServerRenderedSite.current?content.services:normalizeServices<SalonService>(content.services,'published site services')} stylists={content.stylists} gallery={content.extras.gallery} policies={site.policies} branding={site.branding} loyaltyConfig={site.loyaltyConfig} onAddAppointment={book} readOnly live /></Suspense><TawkPublicWidget slug={slug} /><VoiceAssistantWidget slug={slug} />{customerReferralReady&&<CustomerReferralBridge/>}</>;
}
