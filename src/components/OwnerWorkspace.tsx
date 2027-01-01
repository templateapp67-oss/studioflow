import {builderStepMissing,stepCompletion,completionMessage} from '../lib/builderStepCompletion';
import { WebsiteScreenGuide } from './WebsiteScreenGuide';
import { editorGuideStage } from '../lib/websiteGuide';
import { SalonNameInput } from './SalonNameInput';
import {ClinicEnquiries} from './dermacure/ClinicEnquiries';
import {AcademyEnquiriesPanel} from './vogue-noir/AcademyEnquiriesPanel';
import {ZiyaAdminPanel} from './ziya/ZiyaAdminPanel';
import {VogueNoirEditor} from './vogue-noir/VogueNoirEditor';
import {BodhiTreeEditor} from './bodhi-tree/BodhiTreeEditor';
import {PrismChromaEditor} from './prism-chroma/PrismChromaEditor';
import {IronInkEditor} from './iron-ink/IronInkEditor';
import {upgradeLegacyMakeupStudioStylists} from '../lib/vogueNoir';
import {clinicPriceIsVerified,clinicPublicServices} from '../lib/dermacureContent';
import {SalonPolicyEditor} from './SalonPolicyEditor';
import {AddOnEditor,ComparisonEditor} from './ConversionEditors';
import {LoyaltyManagement} from './LoyaltyManagement';
import type {ClientRecord,LoyaltyConfig} from '../types';
import {WEBSITE_EDIT_STEPS,OWNER_BUSINESS_TOOLS,ownerModule,adjacentOwnerStep} from '../lib/ownerNavigation';
import {canAccessModule,can,ROLE_SHORT_LABELS,normalizeAccessRole,STAFF_ACCESS_ROLES,ROLE_PREVIEW_KEY,defaultModuleFor} from '../lib/staffPermissions';
import type {StaffAccessRole} from '../types';
import {ContentReviewGuide} from './ContentReviewGuide';
import {AboutStudioEditor} from './AboutStudioEditor';
import {BrandIdentityPrompt} from './BrandIdentityPrompt';
import {brandIdentityContext} from '../lib/brandIdentityPrompt';
import type {CampaignAd} from '../lib/campaignBanner';
import {PhotoGalleryManager} from './PhotoGalleryManager';
import {OwnerCustomerContacts} from './OwnerCustomerContacts';
import { SalonCRM } from './SalonCRM';
import { OwnerBookingDetails } from './OwnerBookingDetails';
import { StaffAttendancePanel } from './StaffAttendancePanel';
import { StaffAccessPanel } from './staff/StaffAccessPanel';
import { HeroBannerEditor } from './HeroBannerEditor';
import {BrandImageField} from './BrandImageField';
import { WebsiteContentManager } from './WebsiteContentManager';
import { EnvironmentDiagnostic } from './EnvironmentDiagnostic';
import { PromoStudio } from './PromoStudio';
import {servicesForTemplate} from '../lib/serviceCatalogue';
import { applyTemplateDesign } from '../lib/templateSelection';
import { patchOwnerCopy } from '../lib/copyProvenance';
import { upgradeLegacyBeautyParlourStylists } from '../lib/roopMahalReference';
import { CATEGORY_TEMPLATES } from '../categoryTemplates';
import { SocialConnectivityStep } from './SocialConnectivityStep';
import { SeoSettingsManager } from './SeoSettingsManager';
import { type Extras } from '../lib/workspaceDefaults';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Appointment, BusinessTypeId, SalonProfile, SalonService, Stylist } from '../types';
import { ServiceManagement } from './ServiceManagement';
import { TeamManagement } from './TeamManagement';
import { BranchManagementPanel } from './BranchManagementPanel';
import { BranchStaffScheduleEditor } from './BranchStaffScheduleEditor';
import { BranchLocationsEditor } from './BranchLocationsEditor';
import { InteractiveMapSetup } from './InteractiveMapSetup';
import { ReferralPanel } from './ReferralPanel';
import { WebsitePublishPanel } from './WebsitePublishPanel';
import { AuraContentManager } from './aura/AuraContentManager';
import { AuraPromotionsAdmin } from './aura/AuraPromotionsAdmin';
import { OwnerPosPanel } from './OwnerPosPanel';
import { OwnerBookingInvoicesPanel } from './OwnerBookingInvoicesPanel';
import { OwnerPlanBilling } from './OwnerPlanBilling';
import { OwnerExpensesPanel } from './OwnerExpensesPanel';
import { isBillingInterval, isPricingPlanId } from '../lib/nexoraPricing';
import { StaffPayroll } from './StaffPayroll';
import { bookingRemainingDue, collectBookingBalance, isPartialAdvancePaid, partialAdvanceBadgeText } from '../lib/platformPayments';
import type { CategoryTemplateConfig } from '../types';
import { nexoraName, nexoraCategoryLabel } from './nexora/NexoraBrand';
import { sortTemplatesByPriority, nexoraTemplateMeta } from '../lib/nexoraTemplateCatalogue';
import { SalonWhatsAppHub } from './SalonWhatsAppHub';
import { NexoraWhatsAppPanel } from './NexoraWhatsAppPanel';
import PhoneReceptionistPanel from './PhoneReceptionistPanel';
import { publishingUserMessage, isPublishingReady, normalizeWebsiteSlug, hasRealPublishingStaff } from '../lib/publishing';
import {SkeletonGrid, SkeletonTable, SkeletonCard, useSkeletonVisibility} from './loaders/NexoraLoaders';

type Props = {
  profile: SalonProfile;
  setProfile: React.Dispatch<React.SetStateAction<SalonProfile>>;
  services: SalonService[];
  setServices: React.Dispatch<React.SetStateAction<SalonService[]>>;
  stylists: Stylist[];
  setStylists: React.Dispatch<React.SetStateAction<Stylist[]>>;
  ownerId?: string;
  appointments: Appointment[];
  bookingsLoading?: boolean;
  bookingsError?: string;
  clients: ClientRecord[];
  setClients: React.Dispatch<React.SetStateAction<ClientRecord[]>>;
  loyaltyConfig: LoyaltyConfig;
  setLoyaltyConfig: React.Dispatch<React.SetStateAction<LoyaltyConfig>>;
  extras: Extras;
  setExtras: React.Dispatch<React.SetStateAction<Extras>>;
  published: { slug: string; published_at: string } | null;
  onPublish: () => Promise<void>;
  onPublishProblem?: (message: string) => void;
  sessionEmail: string;
  templates: CategoryTemplateConfig[];
  onOpenPreview: () => void;
  onOpenDashboard: (section?:string) => void;
  onOpenWizard: () => void;
  onRefreshBookings?: () => Promise<void>|void;
  sync: string;
  syncError: string;
  /**
   * Who is using this workspace. The salon owner (`'owner'`, the default)
   * always has full access. A staff `StaffAccessRole` only sees the
   * modules its permissions allow (see `src/lib/staffPermissions.ts`).
   */
  accessRole?: StaffAccessRole | 'owner';
  defaultOwnerModule?: number;
  /** Owner-only workspace section restored from the device's saved UI state. */
  initialModuleId?: number | null;
  guideEnabled?: boolean;
};

const Field = ({ label, value, onChange, type = 'text', guideField }: { guideField?: string; label: string; value: string | number; onChange: (value: string) => void; type?: string }) => <label className="block"><span className="field-label">{label}</span><input data-khushi-field={guideField} type={type} value={value} onChange={(e) => onChange(e.target.value)} className="workspace-input" /></label>;
const Toggle = ({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (checked: boolean) => void; hint?: string }) => <label className="workspace-toggle"><span><strong>{label}</strong>{hint && <small>{hint}</small>}</span><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /></label>;
const Metric = ({ icon, label, value }: { icon: string; label: string; value: string }) => <article className="metric-card"><span className="material-symbols-outlined">{icon}</span><small>{label}</small><strong>{value}</strong></article>;
const Nav = ({id,label,icon,active,onClick,number}:{key?:React.Key;id:number;label:string;icon:string;active:number;onClick:(id:number)=>void;number?:number}) => (
  <button 
    type="button" 
    onClick={()=>onClick(id)} 
    aria-current={active===id?'page':undefined} 
    title={`${number?`${number}. `:''}${label}`} 
    className={`w-full flex items-center gap-2.5 px-3 py-2 my-0.5 rounded-xl text-xs font-semibold text-left transition-all cursor-pointer ${
      active===id 
        ? 'bg-gradient-to-r from-pink-600 to-rose-600 text-white shadow-md font-bold' 
        : 'text-slate-300 hover:text-white hover:bg-slate-800'
    }`}
  >
    {number && (
      <span data-step-number={number} className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 ${
        active===id ? 'bg-white text-rose-700' : 'bg-slate-800 text-slate-400 border border-slate-700'
      }`}>
        {number}
      </span>
    )}
    <span className="material-symbols-outlined text-base shrink-0" aria-hidden="true">{icon}</span>
    <span className="truncate font-semibold text-xs tracking-tight">{label}</span>
  </button>
);

const ActionPage = ({ eyebrow, title, text, icon, action, onAction, secondary, onSecondary }: { eyebrow: string; title: string; text: string; icon: string; action: string; onAction: () => void; secondary?: string; onSecondary?: () => void }) => <section className="workspace-card action-page"><div className="action-icon"><span className="material-symbols-outlined">{icon}</span></div><p className="eyebrow">{eyebrow}</p><h2>{title}</h2><p className="muted">{text}</p><div className="action-buttons"><button className="primary-action" onClick={onAction}>{action}</button>{secondary && <button className="secondary-action" onClick={onSecondary}>{secondary}</button>}</div></section>;

export const OwnerWorkspace: React.FC<Props> = ({ profile, setProfile, services, setServices, stylists, setStylists, ownerId, appointments, bookingsLoading = false, bookingsError = '', clients, setClients, loyaltyConfig, setLoyaltyConfig, extras, setExtras, published, onPublish, onPublishProblem, sessionEmail, templates, onOpenPreview, onOpenDashboard, onRefreshBookings, syncError, accessRole = 'owner', defaultOwnerModule = 2, initialModuleId, guideEnabled = false }) => {
  const skeletonBookingsLoading=useSkeletonVisibility(bookingsLoading);
  const readLocationModule = useCallback(() => {
    const requested = new URLSearchParams(location.search).get('module');
    // No explicit ?module: staff land on their own operational home instead
    // of opening the website editor they may not have permission for.
    if (requested !== null) return ownerModule(requested);
    return accessRole === 'owner' ? (initialModuleId == null ? defaultOwnerModule : ownerModule(String(initialModuleId))) : defaultModuleFor(accessRole);
  }, [accessRole, defaultOwnerModule, initialModuleId]);
  const [active, setActive] = useState(readLocationModule);
  useEffect(()=>{
    if (accessRole !== 'owner' || !ownerId) return;
    try {
      const key = `studioflow_workspace_ui_${ownerId}`;
      const previous = JSON.parse(localStorage.getItem(key) || '{}');
      localStorage.setItem(key, JSON.stringify({ ...previous, view: 'owner', module: active, savedAt: Date.now() }));
    } catch { /* UI state is a convenience; workspace content is saved separately. */ }
  }, [ownerId, accessRole, active]);
  const headingRef=useRef<HTMLHeadingElement>(null);
  const visualRoot=useRef<HTMLDivElement>(null);
  const navigate=(id:number)=>{const next=ownerModule(String(id));setActive(next);const url=new URL(location.href);url.searchParams.set('module',String(next));history.pushState(null,'',url);};
  useEffect(()=>{const back=()=>setActive(readLocationModule());window.addEventListener('popstate',back);return()=>window.removeEventListener('popstate',back);},[readLocationModule]);
  useEffect(()=>{headingRef.current?.focus({preventScroll:true});headingRef.current?.scrollIntoView({block:'start'});},[active]);
  const [notice, setNotice] = useState('');
  const [headerPublishing, setHeaderPublishing] = useState(false);
  const [headerPublishError, setHeaderPublishError] = useState('');
  const headerPublishBusy = useRef(false);
  // "View as role" lets the salon owner audit exactly what each App Access
  // Role can reach. Real staff sessions pass their role in through the
  // `accessRole` prop instead and cannot change it here.
  const [previewRole, setPreviewRole] = useState<StaffAccessRole | 'owner'>(() => {
    if (accessRole !== 'owner') return accessRole;
    const fromUrl = new URLSearchParams(location.search).get('asRole');
    if (fromUrl && (STAFF_ACCESS_ROLES as readonly string[]).includes(fromUrl)) return fromUrl as StaffAccessRole;
    try {
      const stored = localStorage.getItem(ROLE_PREVIEW_KEY);
      if (stored && (STAFF_ACCESS_ROLES as readonly string[]).includes(stored)) return stored as StaffAccessRole;
    } catch { /* private mode — ignore */ }
    return 'owner';
  });
  const actorRole: StaffAccessRole | 'owner' = accessRole === 'owner' ? previewRole : accessRole;
  const [billingConfirmationVisible, setBillingConfirmationVisible] = useState(() => new URLSearchParams(location.search).get('subscription_confirmed') === '1');
  const [billingRouteVersion, setBillingRouteVersion] = useState(0);
  const switchRole = (next: StaffAccessRole | 'owner') => {
    if (accessRole !== 'owner') return;
    setPreviewRole(next);
    try {
      if (next === 'owner') localStorage.removeItem(ROLE_PREVIEW_KEY);
      else localStorage.setItem(ROLE_PREVIEW_KEY, next);
    } catch { /* private mode — ignore */ }
    if (!canAccessModule(next, active)) navigate(defaultModuleFor(next));
  };
  // Billing confirmation routes have state beyond the active owner module.
  // Keep that state in a separate listener so navigation stays composable with
  // the module-level Back/Forward handler.
  useEffect(()=>{const back=()=>{const params=new URLSearchParams(location.search);setBillingConfirmationVisible(params.get('subscription_confirmed')==='1');setBillingRouteVersion(value=>value+1);};window.addEventListener('popstate',back);return()=>window.removeEventListener('popstate',back);},[]);
  const [campaignAd,setCampaignAd]=useState<CampaignAd|null>(null);
  const [settlingId,setSettlingId]=useState('');
  const [settleError,setSettleError]=useState('');
  const accent = profile.customAccentColor || '#a21caf';
  // Cancelled bookings (including refunded online advances) are not collected
  // revenue — match the SaaSDashboard convention. amountPaid is already net of
  // processed refunds, so partial refunds on live bookings stay accurate too.
  const collectableAppointments = appointments.filter((item) => item.status !== 'cancelled');
  const revenue = collectableAppointments.reduce((sum, item) => sum + (item.amountPaid || 0), 0);
  const completion = useMemo(() => Math.round(([profile.businessName, profile.phone, profile.email, profile.address, profile.coverImageUrl, services.length, stylists.length].filter(Boolean).length / 7) * 100), [profile, services.length, stylists.length]);
  const flash = (message: string) => { setNotice(message); window.setTimeout(() => setNotice(''), 2600); };
  const handleMarkBalancePaid = async (apt: Appointment) => {
    const due = bookingRemainingDue(apt);
    if (due <= 0 || settlingId) return;
    setSettlingId(apt.id);
    setSettleError('');
    try {
      await collectBookingBalance(apt.id, 'cash', due);
      await onRefreshBookings?.();
      flash(`Balance of ₹${due.toLocaleString('en-IN', { maximumFractionDigits: 2 })} marked paid.`);
    } catch (err) {
      setSettleError(err instanceof Error ? err.message : 'Could not settle remaining balance.');
    } finally {
      setSettlingId('');
    }
  };
  const handleHeaderPublish = async () => {
    if (headerPublishBusy.current || (!isPublishingReady(profile, services) || (!published && !hasRealPublishingStaff(stylists)))) return;
    headerPublishBusy.current = true;
    setHeaderPublishing(true);
    setHeaderPublishError('');
    onPublishProblem?.('');
    try {
      await onPublish();
      flash('Website published successfully.');
    } catch (error) {
      const message=publishingUserMessage(error);
      if(onPublishProblem)onPublishProblem(message);
      else setHeaderPublishError(message);
    } finally {
      headerPublishBusy.current = false;
      setHeaderPublishing(false);
    }
  };
  const saveExtras = (next: Extras) => setExtras(next);
  const patchProfile = (key: keyof SalonProfile, value: unknown) => setProfile((prev) => key === 'tagline' || key === 'about' ? patchOwnerCopy(prev, { [key]: String(value ?? '') }) : ({ ...prev, [key]: value }));
  const chooseTemplate = (id: BusinessTypeId) => { const template = templates.find(t => t.id === id) || CATEGORY_TEMPLATES[id]; if (!template) return; setServices(servicesForTemplate(services,profile,template)); setProfile((prev) => ({...applyTemplateDesign(prev, template),serviceCatalogueInitialized:true})); if(!stylists.length)setStylists(template.stylists.map(staff=>({...staff,isTemplateSeed:true}))); else if(id==='beauty_parlour')setStylists(prev=>upgradeLegacyBeautyParlourStylists(prev,'beauty_parlour')); else if(id==='makeup_studio')setStylists(prev=>upgradeLegacyMakeupStudioStylists(prev,'makeup_studio')); flash(`${template.shortName} template applied`); };


  const renderContent = () => {
    if (active === 36 && actorRole === 'owner') return <PhoneReceptionistPanel profile={profile} publishedSlug={published?.slug || profile.subdomain} />;
    if (active === 37 && actorRole === 'owner') return <StaffAttendancePanel profile={profile} stylists={stylists}/>;
    if (active === 38 && actorRole === 'owner') {
      const params = new URLSearchParams(location.search);
      const confirmedPlan = params.get('confirmed_plan');
      const billingInterval = params.get('billing_interval');
      const receiptPlan = isPricingPlanId(confirmedPlan) ? confirmedPlan : 'standard';
      const receiptInterval = isBillingInterval(billingInterval) ? billingInterval : 'annual';
      const confirmingPayment = billingConfirmationVisible;
      const dismissBillingConfirmation = () => {
        const url = new URL(location.href);
        ['subscription_confirmed', 'confirmed_plan', 'billing_interval', 'subscription_order_id', 'subscription_payment_id'].forEach(key => url.searchParams.delete(key));
        window.location.assign(`${url.pathname}${url.search}${url.hash}`);
      };
      return <OwnerPlanBilling key={`owner-billing:${billingRouteVersion}:${location.search}`} planId={receiptPlan} interval={receiptInterval} showCheckoutControls={false} showPostPaymentConfirmation={confirmingPayment} onDismissConfirmation={dismissBillingConfirmation} onSubscriptionActivated={() => setBillingConfirmationVisible(new URLSearchParams(location.search).get('subscription_confirmed') === '1')} onBack={() => { window.location.assign('/pricing#comparison'); }} />;
    }
    if (active === 39 && actorRole === 'owner') return <OwnerExpensesPanel />;
    if (active === 35 && actorRole === 'owner') return <StaffPayroll />;
    if (active === 34) return <div className="stack">{ownerId && <SalonWhatsAppHub key={ownerId} owner={ownerId} clients={clients} refresh={onRefreshBookings} />}<NexoraWhatsAppPanel onBookingsChanged={onRefreshBookings} portalUrl={import.meta.env.VITE_NEXORA_WHATSAPP_PORTAL}/></div>;
    if (active === 33) return profile.businessType === 'unisex_salon'
      ? <div className="stack space-y-6"><AuraContentManager profile={profile} onSaved={() => flash('Template 03 content saved to Supabase')}/><AuraPromotionsAdmin profile={profile} services={services}/></div>
      : <section className="workspace-card"><p className="eyebrow">Template 03</p><h2>Aura content management</h2><p className="muted">Choose Aura Unisex Salon & Wellness Lounge in “Choose template” to edit its 19 website sections. Other templates are unchanged.</p></section>;
    if (active === 30) return <section className="workspace-card"><EnvironmentDiagnostic profile={profile}/></section>;
    if (active === 32) return <BranchManagementPanel profile={profile} setProfile={setProfile}/>;
    if (active === 27) return <section className="workspace-card"><AboutStudioEditor profile={profile} setProfile={setProfile}/></section>;
    if (active === 28) {
      const promoStudio = <PromoStudio profile={profile} setProfile={setProfile} services={services} onAdReady={setCampaignAd}/>;
      if (profile.businessType === 'hair_salon') return <div className="stack space-y-6"><ZiyaAdminPanel profile={profile} services={services} initialSubTab="promotions"/>{promoStudio}</div>;
      // Template 03: full Supabase-backed offer management, no source edits needed.
      if (profile.businessType === 'unisex_salon') return <div className="stack space-y-6"><AuraPromotionsAdmin profile={profile} services={services}/>{promoStudio}</div>;
      return promoStudio;
    }
    if (active === 29) return profile.businessType==='hair_salon'?<div className="stack space-y-6"><ZiyaAdminPanel profile={profile} services={services} initialSubTab="loyalty"/></div>:<LoyaltyManagement clients={clients} setClients={setClients} loyaltyConfig={loyaltyConfig} setLoyaltyConfig={setLoyaltyConfig} profile={profile} primaryAccentColor={accent} onNavigateToPreview={onOpenPreview}/>;
    if (active === 16) return <WebsiteContentManager services={services} showAbout={false} showGallery={false} profile={profile} setProfile={setProfile} gallery={extras.gallery} setGallery={gallery=>setExtras(prev=>({...prev,gallery}))}/>;
    if (active === 31) return <SeoSettingsManager profile={profile} setProfile={setProfile} publishedSlug={published?.slug}/>;
    if(active===26)return <SalonCRM profile={profile}/>;
    if (active === 22) return <div className="stack"><PromoStudio profile={profile} setProfile={setProfile} services={services} onAdReady={setCampaignAd}/><OwnerCustomerContacts profile={profile} ad={campaignAd}/></div>;
    if (active === 1) return <section className="workspace-card"><p className="eyebrow">Secure owner access</p><h2>Signed in</h2><p className="muted">{sessionEmail}</p><p>Your profile and dashboard are saved to your Supabase account.</p></section>;
    if (active === 2) return <section className="workspace-card"><p className="eyebrow">Website editor</p><h2>Business details</h2><div className="form-grid"><Field label="Website address (3–63 lowercase letters, numbers or hyphens)" value={profile.subdomain} onChange={(v) => patchProfile('subdomain', normalizeWebsiteSlug(v))} /><SalonNameInput name={profile.businessName} onCommit={name => patchProfile('businessName', name)} /><Field label="Owner name" guideField="Owner name" value={profile.ownerName} onChange={(v) => patchProfile('ownerName', v)} /><Field label="Business email" guideField="Business email" value={profile.email} onChange={(v) => patchProfile('email', v)} /><Field label="Phone" guideField="Phone" value={profile.phone} onChange={(v) => patchProfile('phone', v)} /><Field label="Tagline" value={profile.tagline} onChange={(v) => patchProfile('tagline', v)} /></div><p className="muted mt-4">Salon ki story aur owner photo ke liye next steps mein About our studio kholein.</p></section>;
    if (active === 3) return <div className="stack"><AddOnEditor profile={profile} setProfile={setProfile} services={services}/><ServiceManagement services={services} setServices={setServices} primaryAccentColor={accent} profile={profile} onNavigateToPreview={onOpenPreview} /></div>;
    if (active === 4) return <div className="stack"><TeamManagement setServices={setServices} businessType={profile.businessType} stylists={stylists} setStylists={setStylists} services={services} primaryAccentColor={accent} onNavigateToPreview={onOpenPreview} /><StaffAccessPanel stylists={stylists} profile={profile} ownerEmail={sessionEmail} />{profile.businessType==='tattoo_studio'&&actorRole==='owner'&&<section className="workspace-card"><h3>Tattoo request availability</h3><p>Manage artist hours for the separate unpaid tattoo request calendar.</p><button type="button" onClick={()=>onOpenDashboard('iron_ink')}>Open Iron Ink artist availability</button></section>}<BranchStaffScheduleEditor ownerId={ownerId} profile={profile} setProfile={setProfile} branches={profile.branches} stylists={stylists} setStylists={setStylists} onLocationSetup={canAccessModule(actorRole,7)?()=>navigate(7):undefined}/></div>;
    if (active === 5) return <section className="workspace-card"><PhotoGalleryManager profile={profile} setProfile={setProfile} gallery={extras.gallery} setGallery={gallery=>setExtras(prev=>({...prev,gallery}))}/><ComparisonEditor profile={profile} setProfile={setProfile}/></section>;
    if (active === 6) return <SocialConnectivityStep profile={profile} setProfile={setProfile} onContinue={onOpenPreview}/>;
    if (active === 7) return <div className="stack"><InteractiveMapSetup profile={profile} setProfile={setProfile} themePrimaryColor={accent} /><section className="workspace-card"><h2>Operating hours</h2><div className="form-grid three"><Field label="Mon–Fri (except Tuesday)" value={profile.workingHoursMonFri || ''} onChange={(v) => patchProfile('workingHoursMonFri', v)} /><Field label="Tuesday" value={profile.workingHoursTue || ''} onChange={(v) => patchProfile('workingHoursTue', v)} /><Field label="Sunday" value={profile.workingHoursSun || '11:00 AM – 6:00 PM'} onChange={(v) => patchProfile('workingHoursSun', v)} /></div></section><BranchLocationsEditor profile={profile} setProfile={setProfile}/></div>;
    if (active === 8) return <section className="workspace-card"><p className="eyebrow">Website editor</p><h2>Contact & booking rules</h2><div className="form-grid"><Field label="Your salon WhatsApp number (customers contact you here)" guideField="Your salon WhatsApp number (customers contact you here)" value={profile.whatsapp} onChange={(v) => patchProfile('whatsapp', v)} /><Field label="Minimum lead time (hours)" value={extras.bookingLeadHours} type="number" onChange={(v) => saveExtras({ ...extras, bookingLeadHours: Number(v) })} /><p className="p-4 rounded-xl bg-emerald-50 text-sm"><strong>Platform policy: mandatory 25% advance.</strong><br/>Razorpay payment verification confirms the appointment. Balance is due at the salon.</p></div><p className="muted mt-3">Customers who tap WhatsApp Booking on your website will message this number directly. Use your salon’s own WhatsApp number; an Indian 10-digit mobile number is accepted.</p></section>;
    if (active === 9) return <section className="workspace-card"><p className="eyebrow">Website editor</p><h2>Choose a template</h2><div className="template-grid">{sortTemplatesByPriority(templates).map((template) => ({ id: template.id, title: nexoraName(template.id, template.shortName), icon: template.icon, paletteName: nexoraCategoryLabel(template.id, template.paletteLabel), number: nexoraTemplateMeta(template.id)?.templateNumber || '' })).map((item) => <button key={item.id} onClick={() => chooseTemplate(item.id)} aria-pressed={profile.businessType === item.id} className={profile.businessType === item.id ? 'template-card selected' : 'template-card'}><span className="material-symbols-outlined">{item.icon}</span><strong><span className="font-mono text-[10px] text-slate-400 mr-1">{item.number}</span>{item.title}</strong><small>{item.paletteName}</small></button>)}</div></section>;
    if (active === 10) return <div className="stack"><HeroBannerEditor profile={profile} setProfile={setProfile}/><section className="workspace-card"><p className="eyebrow">Website editor</p><h2>Customize appearance</h2><BrandIdentityPrompt profile={profile}/><div className="form-grid"><BrandImageField label="Brand logo" logo value={profile.logoUrl || ''} onChange={(v) => patchProfile('logoUrl', v)} /><BrandImageField label="Website favicon" logo uploadName="Favicon" hint="Use a square PNG, ideally 256 × 256 px. Shown in your published website’s browser tab. If empty, your salon logo is used." value={extras.whiteLabel.faviconUrl || ''} onChange={faviconUrl => setExtras(prev => ({...prev, whiteLabel: {...prev.whiteLabel, faviconUrl}}))} /><label><span className="field-label">Brand accent</span><input className="color-input" type="color" value={brandIdentityContext(profile).primary} onChange={(e) => patchProfile('customAccentColor', e.target.value)} /></label></div></section>{profile.businessType==='makeup_studio'&&<VogueNoirEditor profile={profile} setProfile={setProfile}/>}{profile.businessType==='massage_wellness'&&<BodhiTreeEditor profile={profile} setProfile={setProfile}/>}{profile.businessType==='hair_coloring'&&<PrismChromaEditor profile={profile} setProfile={setProfile}/ >}{profile.businessType==='tattoo_studio'&&<IronInkEditor profile={profile} setProfile={setProfile} services={services} setServices={setServices} loyaltyConfig={loyaltyConfig} setLoyaltyConfig={setLoyaltyConfig}/>}</div>;
    if (active === 11) return <ContentReviewGuide profile={profile} services={services} stylists={stylists} onNavigate={navigate} onPreview={onOpenPreview} onAddAbout={() => { if (!profile.about?.trim()) patchProfile('about', `Welcome to ${profile.businessName || 'our salon'}, where thoughtful care and expert technique come together. Explore our signature services and book a time that works for you.`); }}/>;
    if (active === 12) return <ActionPage eyebrow="Website editor" title="Preview your website" text="Review the customer experience on desktop and mobile before publishing." icon="preview" action="Open interactive preview" onAction={onOpenPreview} />;
    if (active === 13) return <WebsitePublishPanel published={published} onPublish={onPublish} onPublishProblem={onPublishProblem} profile={profile} services={services} stylists={stylists} />;
    if (active === 18) return <section>{bookingsLoading?(skeletonBookingsLoading?<SkeletonGrid count={4} variant="metric" label="Loading owner overview metrics"/>:<p role="status" className="sr-only">Loading owner overview metrics</p>):bookingsError?<div className="workspace-card" role="alert"><p className="text-sm text-red-700">{bookingsError}</p><button type="button" className="secondary-action mt-3" onClick={()=>void onRefreshBookings?.()}>Retry bookings</button></div>:<div className="metric-grid"><Metric icon="payments" label="Revenue collected" value={`₹${revenue.toLocaleString('en-IN')}`} /><Metric icon="event_available" label="Bookings" value={String(appointments.length)} /><Metric icon="groups" label="Team members" value={String(stylists.length)} /><Metric icon="fact_check" label="Setup complete" value={`${completion}%`} /></div>}<div className="workspace-card intro-card"><div><p className="eyebrow">Business control centre</p><h2>Good to see you, {profile.ownerName.split(' ')[0]}</h2><p className="muted">Your website, bookings and brand are managed from one white-label workspace.</p></div><button className="primary-action" onClick={()=>onOpenDashboard()}>Open detailed dashboard</button></div><WebsitePublishPanel published={published} onPublish={onPublish} onPublishProblem={onPublishProblem} profile={profile} services={services} stylists={stylists} /></section>;

    if (active === 20) return <section className="stack space-y-4">{accessRole !== 'owner' && ownerId && <SalonWhatsAppHub key={ownerId} owner={ownerId} desk />}<section className="workspace-card"><p className="eyebrow">Business tools</p><h2>Bookings & calendar</h2><button className="primary-action" onClick={()=>onOpenDashboard('demo')}>₹0 Demo Bookings — View customer tests</button></section>{profile.businessType==='skincare_clinic'&&<ClinicEnquiries/>}{profile.businessType==='makeup_studio'&&<AcademyEnquiriesPanel/>}{profile.businessType==='hair_salon'&&<ZiyaAdminPanel profile={profile} services={services} initialSubTab="enquiries"/>}<OwnerPosPanel slug={published?.slug||profile.subdomain} services={profile.businessType==='skincare_clinic'?clinicPublicServices(profile,services).filter(clinicPriceIsVerified):services} stylists={stylists} appointments={appointments} branches={profile.branches||[]} onChanged={async()=>{await onRefreshBookings?.();}}/>{accessRole==='owner'&&(skeletonBookingsLoading?<SkeletonCard image={false} lines={3}/>:!bookingsError&&<OwnerBookingInvoicesPanel appointments={appointments} profile={profile}/>)}{settleError&&<p role="alert" className="text-sm text-red-700">{settleError}</p>}{bookingsLoading
      ? (skeletonBookingsLoading?<SkeletonTable rows={5} columns={6} label="Loading owner appointments" />:<p role="status" className="sr-only">Loading owner appointments</p>)
      : bookingsError
        ? <section className="workspace-card" role="alert"><p className="text-sm text-red-700">{bookingsError}</p><button type="button" className="secondary-action mt-3" onClick={()=>void onRefreshBookings?.()}>Retry bookings</button></section>
        : appointments.length===0
          ? <section className="workspace-card"><p className="muted">No appointments yet. Your real customer bookings will appear here when they are received.</p></section>
          : <div className="workspace-card table-wrap"><table><thead><tr><th>Client</th><th>Service</th><th>Date & time</th><th>Team</th><th>Status</th><th>Paid</th></tr></thead><tbody>{appointments.map((item) => {const due=bookingRemainingDue(item);const partialPaid=isPartialAdvancePaid(item);return <tr key={item.id}><td><strong>{item.clientName}</strong><small>{item.clientPhone}</small><OwnerBookingDetails appointment={item} ownerId={ownerId}/></td><td>{item.serviceName}</td><td>{item.date}<small>{item.time}</small></td><td>{item.stylistName}<small>{item.branchName||'Salon'}</small></td><td><span className={`status ${item.status}`}>{item.status}</span></td><td><div>₹{Number(item.amountPaid||0).toLocaleString('en-IN')} / ₹{Number(item.servicePrice||0).toLocaleString('en-IN')}</div>{partialPaid&&<span className="inline-block mt-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">{partialAdvanceBadgeText(due)}</span>}{(item.status==='confirmed'||item.status==='completed')&&due>0&&<div className="mt-1.5"><button type="button" className="secondary-action text-xs" disabled={!!settlingId} onClick={()=>void handleMarkBalancePaid(item)}>{settlingId===item.id?'Saving…':`Mark Balance Paid (₹${due.toLocaleString('en-IN',{maximumFractionDigits:2})})`}</button></div>}</td></tr>;})}</tbody></table></div>}</section>;
    if (active === 21) return <section>
      {bookingsError&&!bookingsLoading&&<div role="alert" className="workspace-card text-sm text-red-700">{bookingsError} <button type="button" className="underline" onClick={()=>void onRefreshBookings?.()}>Retry bookings</button></div>}
      {bookingsLoading
        ? (skeletonBookingsLoading?<SkeletonGrid count={4} variant="metric" label="Loading revenue metrics"/>:<p role="status" className="sr-only">Loading revenue metrics</p>)
        : !bookingsError&&<div className="metric-grid">
          <Metric icon="account_balance_wallet" label="Collected" value={`₹${revenue.toLocaleString('en-IN')}`} />
          <Metric icon="receipt_long" label="Average ticket" value={`₹${collectableAppointments.length ? Math.round(revenue / collectableAppointments.length).toLocaleString('en-IN') : 0}`} />
          <Metric icon="pending_actions" label="Pending value" value={`₹${collectableAppointments.filter((a) => a.paymentStatus !== 'paid_full' && a.payment_status !== 'paid_full').reduce((s, a) => s + bookingRemainingDue(a), 0).toLocaleString('en-IN')}`} />
          <Metric icon="trending_up" label="Paid bookings" value={`${collectableAppointments.filter((a) => a.amountPaid > 0).length}`} />
        </div>}
      {bookingsLoading
        ? <SkeletonCard image={false} lines={3}/>
        : !bookingsError&&<section className="workspace-card revenue-panel">
          <h2>Revenue mix</h2>
          {['paid_full', 'partial_paid', 'pay_at_salon'].map((status) => {
            const count = appointments.filter((a) => status === 'partial_paid' ? isPartialAdvancePaid(a) : status === 'paid_full' ? (a.payment_status === 'paid_full' || a.paymentStatus === 'paid_full') : (!isPartialAdvancePaid(a) && a.payment_status !== 'paid_full' && a.paymentStatus !== 'paid_full')).length;
            return <div className="revenue-row" key={status}>
              <span>{status.replaceAll('_', ' ')}</span>
              <div><i style={{ width: `${appointments.length ? Math.max(8, count / appointments.length * 100) : 0}%` }} /></div>
              <strong>{count}</strong>
            </div>;
          })}
        </section>}
      <OwnerPosPanel slug={published?.slug||profile.subdomain} services={profile.businessType==='skincare_clinic'?clinicPublicServices(profile,services).filter(clinicPriceIsVerified):services} stylists={stylists} appointments={appointments} branches={profile.branches||[]} onChanged={async()=>{await onRefreshBookings?.();}}/>
    </section>;
    
    if (active === 23) return <SalonPolicyEditor extras={extras} setExtras={setExtras}/>;
    if (active === 24) return <ReferralPanel />;
    return <section className="workspace-card"><span className="premium-pill">Platform branding</span><h2 className="premium-title">Branding & white-label settings</h2><p className="muted">Replace the NEXORA platform identity with your own brand across the owner portal and customer experience.</p><div className="form-grid"><Field label="Platform name" value={extras.whiteLabel.platformName} onChange={(v) => saveExtras({ ...extras, whiteLabel: { ...extras.whiteLabel, platformName: v } })} /><Field label="Support email" value={extras.whiteLabel.supportEmail} onChange={(v) => saveExtras({ ...extras, whiteLabel: { ...extras.whiteLabel, supportEmail: v } })} /><Field label="Custom domain" value={extras.whiteLabel.customDomain} onChange={(v) => saveExtras({ ...extras, whiteLabel: { ...extras.whiteLabel, customDomain: v } })} /><BrandImageField label="Website favicon" logo uploadName="Favicon" hint="Use a square PNG, ideally 256 × 256 px. Shown in your published website’s browser tab. If empty, your salon logo is used." value={extras.whiteLabel.faviconUrl || ''} onChange={faviconUrl => setExtras(prev => ({...prev, whiteLabel: {...prev.whiteLabel, faviconUrl}}))} /><Toggle label="Show “Powered by NEXORA”" hint="Keep this off for a completely white-label customer experience." checked={extras.whiteLabel.poweredBy} onChange={(v) => saveExtras({ ...extras, whiteLabel: { ...extras.whiteLabel, poweredBy: v } })} /></div><button className="primary-action save-brand" onClick={() => flash('Branding changes queued for Supabase save')}>Save branding</button></section>;
  };

  const stepIndex=WEBSITE_EDIT_STEPS.findIndex(step=>step.id===active);
  const currentStep=WEBSITE_EDIT_STEPS[stepIndex];
  const guideStage=editorGuideStage(active);
  // Role-level gating: staff roles only see modules their permissions allow.
  // The owner ('owner') sees everything, exactly as before.
  const visibleSteps=WEBSITE_EDIT_STEPS.filter(step=>canAccessModule(actorRole,step.id));
  const visibleBusinessTools=OWNER_BUSINESS_TOOLS.filter(tool=>(tool.id!==33||profile.businessType==='unisex_salon')&&canAccessModule(actorRole,tool.id));
  const activeAllowed=canAccessModule(actorRole,active);

  const currentLabel=currentStep?.label||OWNER_BUSINESS_TOOLS.find(tool=>tool.id===active)?.label||'Owner workspace';
  // A blocked module must not leak its name in the header either.
  const headerLabel=activeAllowed?currentLabel:'Permission required';
  // Previous/next walk only the steps this role may open, so a restricted
  // role is never pushed onto a module it has no permission for.
  const visibleStepIndex=visibleSteps.findIndex(step=>step.id===active);
  const previous=visibleStepIndex>0?visibleSteps[visibleStepIndex-1].id:null;
  const next=visibleStepIndex>=0&&visibleStepIndex<visibleSteps.length-1?visibleSteps[visibleStepIndex+1].id:null;
  const missing=actorRole==='owner'&&currentStep&&activeAllowed?builderStepMissing('editor',active,{profile,services,stylists,gallery:extras.gallery}):[];
  const completionStatus=stepCompletion(missing,headerPublishing);
  const continuationBlocked=completionStatus.busy||missing.length>0;
  const stepControls=<div className="flex flex-wrap items-center gap-3"><button type="button" className="px-4 py-2 text-xs font-bold bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 rounded-xl transition-all cursor-pointer disabled:opacity-40" disabled={previous===null} onClick={()=>previous!==null&&navigate(previous)}>← Previous step</button>{next!==null?<button data-khushi-field={`Next: ${visibleSteps[visibleStepIndex+1].label}`} type="button" className="px-4 py-2 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white rounded-xl shadow-xs transition-all cursor-pointer" disabled={continuationBlocked} aria-describedby={missing.length?'editor-incomplete-fields':undefined} onClick={()=>{if(!continuationBlocked)navigate(next);}}>Next: {visibleSteps[visibleStepIndex+1].label} →</button>:<button type="button" className="px-4 py-2 text-xs font-bold bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 rounded-xl transition-all cursor-pointer" onClick={()=>navigate(visibleSteps[0]?.id??active)}>Back to step 1</button>}</div>;
  const stepCountLabel=visibleStepIndex>=0?`Step ${visibleStepIndex+1} / ${visibleSteps.length}`:'Business tools';
  const firstAllowedModule=defaultModuleFor(actorRole);
  // Publishing the live website is a Manager-level action.
  const canPublish=can(actorRole==='owner'?'Manager (Full Access)':actorRole,'publish_website') && isPublishingReady(profile, services) && (Boolean(published) || hasRealPublishingStaff(stylists));

  return <>
  <main className="sf-owner-editor min-h-screen bg-white text-slate-900 flex flex-col antialiased">
    {/* Main Container */}
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
      {/* Flex-Based Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3.5 p-4 bg-white border border-slate-200/80 rounded-2xl shadow-2xs">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <strong className="text-slate-900 font-extrabold text-sm sm:text-base flex items-center gap-1.5 mr-2">
            <span className="material-symbols-outlined text-base text-pink-600">tune</span>
            <span>{headerLabel}</span>
          </strong>
          <span className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider ${
            published ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-amber-100 text-amber-800 border border-amber-200'
          }`}>
            {published ? 'Published' : 'Draft'}
          </span>
          {actorRole !== 'owner' ? (
            <span className="px-2.5 py-1 rounded-full bg-purple-50 text-purple-700 font-semibold border border-purple-200 text-[11px]" title="Your App Access Role controls which sections you can open">
              Role: {ROLE_SHORT_LABELS[normalizeAccessRole(actorRole)]}
            </span>
          ) : null}
          {accessRole === 'owner' && (
            <label className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-slate-500">
              <span>View as</span>
              <select
                aria-label="Preview the workspace as a staff role"
                value={previewRole}
                onChange={(e) => switchRole(e.target.value === 'owner' ? 'owner' : normalizeAccessRole(e.target.value))}
                className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-slate-800 cursor-pointer"
              >
                <option value="owner">Owner (full access)</option>
                {STAFF_ACCESS_ROLES.map(role => <option key={role} value={role}>{ROLE_SHORT_LABELS[role]}</option>)}
              </select>
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPublish && (
            <button
              type="button"
              disabled={headerPublishing}
              className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer active:scale-95"
              onClick={() => void handleHeaderPublish()}
            >
              {headerPublishing ? 'Publishing…' : 'Publish Website'}
            </button>
          )}
          <button
            type="button"
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold transition-all cursor-pointer active:scale-95"
            onClick={onOpenPreview}
          >
            Preview Site
          </button>
        </div>
      </div>

      {/* Grid Layout Container */}
      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[18.5rem_minmax(0,1fr)] gap-6 items-start">
        {/* Sidebar */}
        <aside className="sticky top-4 overflow-y-auto p-4 bg-slate-900 text-slate-100 border border-slate-800 rounded-2xl hidden lg:block no-scrollbar shadow-sm">
          <div className="p-3 mb-4 rounded-xl bg-slate-800/40 border border-slate-800 text-xs text-slate-300 leading-relaxed">
            <strong className="block text-slate-100 font-bold mb-1">Edit your website</strong>
            <p>1 se {visibleSteps.length} tak ek-ek step edit karein. Kisi bhi step par seedha ja sakte hain.</p>
          </div>

          <nav aria-label="Website editing steps" className="space-y-0.5">
            <ol>{visibleSteps.map((step,index)=><li key={step.id}><Nav {...step} number={index+1} active={active} onClick={navigate}/></li>)}</ol>
          </nav>

          <details className="mt-6 pt-4 border-t border-slate-800 group" open={stepIndex<0||undefined}>
            <summary className="cursor-pointer text-xs font-bold text-slate-400 hover:text-slate-200 py-2 flex items-center justify-between">
              <span>Business tools · bookings & more</span>
              <span className="material-symbols-outlined text-sm group-open:rotate-180 transition-transform">expand_more</span>
            </summary>
            <nav aria-label="Business tools" className="mt-2 space-y-0.5">
              {visibleBusinessTools.map(tool=><Nav key={tool.id} {...tool} active={active} onClick={navigate}/>)}
            </nav>
          </details>
          {actorRole === 'owner' && (
            <a href="/owner/security-center" className="mt-4 flex items-center gap-2.5 rounded-xl border border-sky-800 bg-sky-950/50 px-3 py-2.5 text-xs font-bold text-sky-200 hover:bg-sky-900/70">
              <span className="material-symbols-outlined text-base" aria-hidden="true">shield</span>
              Security Center
            </a>
          )}

        </aside>

        {/* Mobile Section Dropdown Selector */}
        <div className="lg:hidden p-4 bg-slate-900 text-white rounded-2xl border border-slate-800">
          <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Choose a section</label>
          <select 
            aria-label="Choose a section"
            value={active} 
            onChange={e=>navigate(Number(e.target.value))}
            className="w-full bg-slate-800 text-white border border-slate-700 rounded-xl p-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-pink-500"
          >
            <optgroup label="Edit website — in order">{visibleSteps.map((step,index)=><option key={step.id} value={step.id}>{index+1}. {step.label}</option>)}</optgroup>
            <optgroup label="Business tools">{visibleBusinessTools.map(tool=><option key={tool.id} value={tool.id}>{tool.label}</option>)}</optgroup>
          </select>
        </div>

        {actorRole === 'owner' && (
          <a href="/owner/security-center" className="lg:hidden inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-bold text-sky-900">
            <span className="material-symbols-outlined text-base" aria-hidden="true">shield</span>
            Security Center
          </a>
        )}

        {/* Main Content Area */}
        <div className="min-w-0 space-y-6">
          {notice && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 text-xs font-semibold flex items-center gap-2 shadow-xs" role="status">
              <span className="material-symbols-outlined text-base text-emerald-600">check_circle</span>
              <span>{notice}</span>
            </div>
          )}
          {headerPublishError && (
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-red-900 text-xs font-semibold flex items-center justify-between gap-3 shadow-xs" role="alert">
              <span>{headerPublishError}</span>
              <button
                type="button"
                className="text-red-700 hover:text-red-950 font-bold underline shrink-0 cursor-pointer"
                onClick={() => setHeaderPublishError('')}
              >
                Dismiss
              </button>
            </div>
          )}

          <section className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-xs" aria-label="Current editing step">
            <span className="text-[11px] font-mono font-bold text-pink-600 uppercase tracking-wider block mb-1">
              {currentStep ? stepCountLabel : 'Business tools'}
            </span>
            <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-extrabold text-slate-900 tracking-tight outline-none">
              {headerLabel}
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              {activeAllowed ? (currentStep?.hint || 'Roz ke salon operations yahan manage karein. Website edit karne ke liye numbered steps use karein.') : 'Your App Access Role does not include this section. Choose another section from the menu, or ask the salon owner to update your role.'}
            </p>
            {currentStep ? (
              <p className="text-xs text-slate-500 mt-3 pt-3 border-t border-slate-100 font-medium">
                Next se sirf section badlega. Upar workspace ka save status check karein; Publish alag step hai.
              </p>
            ) : (
              <button 
                type="button" 
                className="mt-4 px-4 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl border border-slate-200 transition-all cursor-pointer" 
                onClick={()=>navigate(visibleSteps[0]?.id??active)}
              >
                Start website editing · Step 1
              </button>
            )}
          </section>

          {guideEnabled && actorRole==='owner' && activeAllowed && currentStep && guideStage && <WebsiteScreenGuide designMedia={[profile.logoUrl||'',profile.coverImageUrl||'',...(profile.photoGallery||[]).map(photo=>photo.url),...services.map(service=>service.imageUrl||''),...(extras.gallery||[])]} visualRoot={visualRoot} stage={guideStage} stepLabel={currentStep.label} nextStepLabel={WEBSITE_EDIT_STEPS[stepIndex+1]?.label} status={headerPublishing?'busy':headerPublishError||syncError?'blocked':published&&active===13?'published':'ready'} />}

          {activeAllowed ? (
            <div key={active} ref={visualRoot} data-khushi-builder="true" data-khushi-completion={JSON.stringify(completionStatus)} className="min-w-0">
              {renderContent()}
              {currentStep && (
                <footer className="pt-6 border-t border-slate-200 mt-8 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <p className="text-xs font-semibold text-slate-500">{stepCountLabel} · {headerLabel}</p>
                  {stepControls}
                </footer>
              )}
              {currentStep&&missing.length>0&&(<p id="editor-incomplete-fields" role="status" className="text-sm mt-2 text-amber-800">{completionMessage(missing)}</p>
              )}
            </div>
          ) : (
            <section className="workspace-card" role="alert">
              <p className="eyebrow">Permission required</p>
              <h2>You don't have access to this section</h2>
              <p className="muted">
                Your App Access Role ({ROLE_SHORT_LABELS[normalizeAccessRole(actorRole)]}) does not include this area.
                Ask the salon owner to change your role if you need it.
              </p>
              <button type="button" className="primary-action" onClick={()=>navigate(firstAllowedModule)}>Go to my workspace</button>
            </section>
          )}

          {!activeAllowed && currentStep && (
            <footer className="pt-6 border-t border-slate-200 mt-8 flex flex-col sm:flex-row items-center justify-between gap-4">
              <p className="text-xs font-semibold text-slate-500">
                {stepCountLabel} · {headerLabel}
              </p>
              {stepControls}
            </footer>
          )}
        </div>
      </div>
    </div>
  </main>
  </>;
};
