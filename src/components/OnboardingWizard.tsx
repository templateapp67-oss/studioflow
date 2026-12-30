import {builderStepMissing,stepCompletion,completionMessage} from '../lib/builderStepCompletion';
import { WebsiteScreenGuide } from './WebsiteScreenGuide';
import { wizardGuideStage } from '../lib/websiteGuide';
import {ServiceManagement} from './ServiceManagement';
import {servicesForTemplate} from '../lib/serviceCatalogue';
import { applyTemplateDesign } from '../lib/templateSelection';
import { websiteLink } from '../lib/supabase';
import React, { useRef, useState } from 'react';
import { SalonProfile, SalonService, Stylist, BusinessTypeId, CategoryTemplateConfig } from '../types';
import { nexoraName, nexoraCategoryLabel } from './nexora/NexoraBrand';
import { sortTemplatesByPriority, nexoraTemplateMeta } from '../lib/nexoraTemplateCatalogue';
import { CATEGORY_TEMPLATES } from '../categoryTemplates';
import { useOnboardingCopy } from '../lib/useOnboardingCopy';
import { SocialConnectivityStep } from './SocialConnectivityStep';
import { uploadSalonImage } from '../lib/supabase';
import { TeamManagement } from './TeamManagement';
import { VogueNoirEditor } from './vogue-noir/VogueNoirEditor';
import { BodhiTreeEditor } from './bodhi-tree/BodhiTreeEditor';
import { PrismChromaEditor } from './prism-chroma/PrismChromaEditor';
import { IronInkEditor } from './iron-ink/IronInkEditor';
import { ArchFlutterEditor } from './arch-flutter/ArchFlutterEditor';
import { BranchLocationsEditor } from './BranchLocationsEditor';
import { BranchStaffScheduleEditor } from './BranchStaffScheduleEditor';
import { BrandImageField } from './BrandImageField';
import { PhotoGalleryManager } from './PhotoGalleryManager';
import { checkOwnerSignupNames, normalizeOwnerSignupName } from '../lib/ownerSignupNames';

const creationSteps = [
  { id: 3, title: 'Business details' },
  { id: 2, title: 'Website template' },
  { id: 4, title: 'Branding and photos' },
  { id: 5, title: 'Services and prices' },
  { id: 12, title: 'Booking locations' },
  { id: 7, title: 'Team and availability' },
  { id: 8, title: 'Booking rules' },
  { id: 6, title: 'Social links' },
  { id: 9, title: 'Payments' },
  { id: 10, title: 'Website address' },
  { id: 11, title: 'Review' },
];

interface OnboardingWizardProps {
  profile: SalonProfile;
  setProfile: React.Dispatch<React.SetStateAction<SalonProfile>>;
  services: SalonService[];
  setServices: React.Dispatch<React.SetStateAction<SalonService[]>>;
  stylists: Stylist[];
  setStylists: React.Dispatch<React.SetStateAction<Stylist[]>>;
  templates: CategoryTemplateConfig[];
  onComplete: () => void;
  guideEnabled?: boolean;
  draftNameKey?: string;
  stepStorageKey?: string;
  progressKey?: string;
  gallery?: string[];
  setGallery?: (images: string[]) => void;
}

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  profile,
  setProfile,
  services,
  setServices,
  stylists,
  setStylists,
  onComplete,
  guideEnabled = false,
  templates,
  draftNameKey,
  stepStorageKey,
  progressKey,
  gallery,
  setGallery,
}) => {
  const [currentStep, setCurrentStep] = useState(() => {
    try {
      const stored = Number(stepStorageKey ? localStorage.getItem(stepStorageKey) : '');
      if (creationSteps.some(step => step.id === stored)) return stored;
      const saved = progressKey ? Number(localStorage.getItem(progressKey)) : NaN;
      return creationSteps.some(step => step.id === saved) ? saved : 3;
    } catch { return 3; }
  });
  const [photoError, setPhotoError] = useState('');
  const [photoUploading,setPhotoUploading]=useState(false);
  const [draftName, setDraftName] = useState<string|null>(() => {
    try { return draftNameKey ? localStorage.getItem(draftNameKey) : null; }
    catch { return null; }
  });
  const candidate = draftName ?? profile.businessName;
  const [nameError, setNameError] = useState('');
  const [checkingName, setCheckingName] = useState(false);
  const [brandUploading, setBrandUploading] = useState(false);
  const checking = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const visualRoot = useRef<HTMLDivElement>(null);
  const copy = useOnboardingCopy({ ...profile, businessName: candidate }, setProfile, currentStep === 3);
  const stepIndex = creationSteps.findIndex(step => step.id === currentStep);
  const totalSteps = creationSteps.length;
  const guideStage = wizardGuideStage(currentStep);
  const missing=builderStepMissing('wizard',currentStep,{profile,services,stylists,gallery,candidate});
  const completion=stepCompletion(missing,checkingName||brandUploading||photoUploading);
  const continuationBlocked=completion.busy||missing.length>0;

  const changeStep = (step: number) => {
    if (!creationSteps.some(item => item.id === step)) return;
    setCurrentStep(step);
    try { if (stepStorageKey) localStorage.setItem(stepStorageKey, String(step)); } catch {}
    try { if (progressKey) localStorage.setItem(progressKey, String(step)); } catch { /* recovery cache is optional */ }
    heading.current?.focus();
    heading.current?.scrollIntoView?.({ block: 'start' });
  };

  const handleBusinessTypeSelect = (typeId: BusinessTypeId) => {
    const tmpl = templates.find(t => t.id === typeId);
    if (!tmpl) return;

    copy.cancelTagline();
    copy.cancelAbout();
    setServices(servicesForTemplate(services,profile,tmpl));
    setProfile(prev=>({...applyTemplateDesign(prev,tmpl), ...(copy.manualTagline.current ? { tagline: prev.tagline } : {}), serviceCatalogueInitialized:true}));
    // Add your actual team in the next steps; sample identities are not imported.
  };

  const nextStep = async () => {
    if (checking.current || continuationBlocked) return;
    if (currentStep === 3) {
      const businessName = normalizeOwnerSignupName(candidate || '');
      if (!businessName) {
        setNameError('Enter your salon or business name.');
        return;
      }
      checking.current = true;
      setCheckingName(true);
      try {
        if (businessName !== profile.businessName && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          const issues = await checkOwnerSignupNames('', businessName);
          if (issues.salonName) {
            setNameError(issues.salonName);
            return;
          }
        }
        setProfile(prev => ({ ...prev, businessName }));
        setDraftName(null);
        try { if (draftNameKey) localStorage.removeItem(draftNameKey); } catch {}
      } catch {
        setNameError('Could not check your salon name. Please try again.');
        return;
      } finally {
        checking.current = false;
        setCheckingName(false);
      }
    }
    if (stepIndex === totalSteps - 1) onComplete();
    else changeStep(creationSteps[stepIndex+1].id);
  };

  const prevStep = () => {
    if (stepIndex > 0 && !brandUploading) changeStep(creationSteps[stepIndex-1].id);
  };

  return (
    <main className="sf-owner-editor min-h-screen bg-white pb-12 pt-4 text-slate-900 sm:pt-8" data-testid="onboarding-wizard">
      <div className="mx-auto w-full max-w-4xl px-3 sm:px-6">
        {guideEnabled && guideStage && <WebsiteScreenGuide designMedia={[profile.logoUrl||'',profile.coverImageUrl||'',...(profile.photoGallery||[]).map(photo=>photo.url),...services.map(service=>service.imageUrl||''),...(gallery||[])]} visualRoot={visualRoot} stage={guideStage} stepLabel={creationSteps[stepIndex].title} nextStepLabel={creationSteps[stepIndex+1]?.title||"Website preview"} status={checkingName||brandUploading?'busy':currentStep===3&&nameError?'blocked':'ready'} />}
        <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <h1 ref={heading} tabIndex={-1} className="mb-2 text-2xl font-bold outline-none">Create Your Website</h1>
          <p className="mb-2 text-sm font-medium text-slate-700">Step {stepIndex+1} of {totalSteps} · {creationSteps[stepIndex].title}</p>
          <progress className="block h-2 w-full accent-emerald-700" value={stepIndex+1} max={totalSteps} aria-label="Website creation progress" />
        </div>
        <div ref={visualRoot} data-khushi-builder="true" data-khushi-completion={JSON.stringify(completion)} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-8">

          {/* STEP 2: Business Type Grid (Matches Screenshot 2) */}
          {currentStep === 2 && (
            <div className="flex flex-col gap-6 animate-fade-in">
              <div>
                <span className="font-mono-caps text-xs font-bold text-emerald-800 tracking-widest">
                  BUSINESS TYPE
                </span>
                <h2 className="font-display text-3xl font-bold mt-1">Choose a website template</h2>
                <p className="text-gray-600 text-sm mt-1">
                  Your category guides the website layout, service list and AI copy. Visual palettes are chosen separately.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 my-2 sm:max-h-[440px] sm:overflow-y-auto sm:pr-1">
                {sortTemplatesByPriority(templates).map(t => ({ id: t.id, title: nexoraName(t.id, t.shortName), icon: t.icon, paletteName: nexoraCategoryLabel(t.id, t.paletteLabel), aestheticDescription: nexoraTemplateMeta(t.id)?.shortDescription || t.tagline, description: t.about, rank: nexoraTemplateMeta(t.id)?.templateNumber || '' })).map((bt) => {
                  const isSelected = profile.businessType === bt.id;
                  return (
                    <button
                      type="button"
                      key={bt.id}
                      data-template-id={bt.id}
                      data-khushi-control="Choose template" data-testid={`wizard-template-${bt.id}`}
                      aria-pressed={isSelected}
                      onClick={() => handleBusinessTypeSelect(bt.id)}
                      className={`text-left p-4 rounded-xl border-2 cursor-pointer transition-all flex items-start gap-3 relative ${
                        isSelected
                          ? 'border-emerald-700 bg-emerald-700/5 text-emerald-800 font-bold shadow-md'
                          : 'border-gray-200 hover:border-gray-300 text-gray-800'
                      }`}
                    >
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                        isSelected ? 'bg-emerald-700 text-white' : 'bg-gray-100 text-gray-700'
                      }`}>
                        <span className="material-symbols-outlined text-2xl">{bt.icon}</span>
                      </div>
                      <div className="flex flex-col pr-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-900 text-white font-bold">
                            {bt.rank}
                          </span>
                          <span className="font-display text-sm font-bold">{bt.title}</span>
                          <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-normal">
                            {bt.paletteName}
                          </span>
                        </div>
                        <div className="text-xs text-gray-500 line-clamp-2 mt-0.5">
                          {bt.aestheticDescription || bt.description}
                        </div>
                      </div>
                      {isSelected && (
                        <span className="material-symbols-outlined text-emerald-800 text-lg absolute top-3 right-3 fill-1">
                          check_circle
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {profile.businessType === 'bridal_lounge' && (
                <a href="/?template=11" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-3 rounded-xl border border-[#C9A24B]/60 bg-[#FBF4E6] p-2 text-sm font-semibold text-[#5A0F1E] hover:border-[#5A0F1E]">
                  <img src="/templates/11/hero-bride.webp" alt="" width={96} height={54} style={{ borderTopLeftRadius: 999, borderTopRightRadius: 999 }} className="h-14 w-24 object-cover object-top" />
                  Preview Shringaar Royal (11) in a new tab ↗
                </a>
              )}
              {profile.businessType === 'tattoo_studio' && (
                <a href="/?template=12" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-3 rounded-xl border border-[#E11D48]/40 bg-[#141417] p-2 text-sm font-semibold text-white hover:border-[#E11D48]">
                  <img src={CATEGORY_TEMPLATES.tattoo_studio.coverImageUrl} alt="" width="96" height="54" className="h-14 w-24 rounded-lg object-cover" />
                  Preview Template 12 – Iron & Ink ↗
                </a>
              )}
              {profile.businessType === 'lash_brow' && (
                <a href="/?template=13" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-3 rounded-xl border border-[#C9A66B]/50 bg-[#FBF6F1] p-2 text-sm font-semibold text-[#7A4F57] hover:border-[#9A6B73]">
                  <img src="/templates/13/preview.jpg" alt="" width={96} height={54} style={{ borderTopLeftRadius: 999, borderTopRightRadius: 999 }} className="h-14 w-24 object-cover object-top" />
                  Preview Template 13 – Arch &amp; Flutter ↗
                </a>
              )}
              {profile.businessType === 'makeup_studio' && (
                <a href="/?template=08" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-3 rounded-xl border border-gray-200 p-2 text-sm font-semibold text-amber-800 hover:border-amber-600">
                  <img src="/templates/vogue-noir/hero-1.webp" alt="" width="96" height="54" className="h-14 w-24 rounded-lg object-cover" />
                  Preview Vogue Noir (08) in a new tab ↗
                </a>
              )}
            </div>
          )}

          {/* STEP 3: Business Details & Bio (Matches Screenshot 3) */}
          {currentStep === 3 && (
            <div className="flex flex-col gap-6 animate-fade-in">
              <div>
                <span className="font-mono-caps text-xs font-bold text-emerald-800 tracking-widest">
                  SALON INFORMATION
                </span>
                <h2 className="font-display text-3xl font-bold mt-1">Tell us about your business</h2>
                <p className="text-gray-600 text-sm mt-1">
                  Set up your website as a salon or an independent professional. Add only contact details and photos you want customers to see.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 my-2">
                {/* Left: Founder Photo Upload Card */}
                <div className="p-4 rounded-xl border border-gray-200 bg-gray-50 flex flex-col items-center justify-center text-center gap-3">
                  <div className="w-24 h-24 rounded-xl overflow-hidden border-2 border-emerald-700 shadow-md relative group">
                    <img
                      src={profile.ownerPhotoUrl}
                      alt={profile.ownerName}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div>
                    <div className="font-display text-sm font-bold">{profile.ownerName || 'Salon Owner'}</div>
                    <div className="text-xs text-gray-500">{profile.ownerRole || 'Founder'}</div>
                  </div>
                  <label data-khushi-field="Upload public profile photo" data-khushi-status={profile.ownerPhotoUrl?.trim()?'filled':'empty'} className="text-xs font-bold text-emerald-800 cursor-pointer">
                    Upload public profile photo
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={async(e)=>{const file=e.target.files?.[0];if(!file)return;setPhotoUploading(true);try{const url=await uploadSalonImage(file);setProfile(p=>({...p,ownerPhotoUrl:url}));setPhotoError('');}catch(error){setPhotoError(error instanceof Error?error.message:'Photo upload failed');}finally{setPhotoUploading(false);}}} />
                  </label>
                  {photoError&&<p role="alert" className="text-xs text-red-700">{photoError}</p>}
                </div>

                {/* Right: Input fields */}
                <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label htmlFor="wizard-salon-name" className="font-bold text-gray-700">Salon name</label>
                    <input
                      type="text"
                      data-testid="wizard-salon-name" data-khushi-field="Salon name"
                      id="wizard-salon-name"
                      maxLength={120}
                      value={candidate || ''}
                      disabled={checkingName}
                      aria-invalid={Boolean(nameError)}
                      aria-describedby={nameError ? 'wizard-salon-name-error' : undefined}
                      onChange={(e) => {
                        const val = e.target.value;
                        copy.cancelTagline(); copy.cancelAbout();
                        setDraftName(val);
                        setNameError('');
                        try { if (draftNameKey) localStorage.setItem(draftNameKey,val); } catch {}
                      }}
                      className="w-full mt-1 p-2.5 rounded-lg border border-gray-300 bg-gray-50 text-gray-900"
                    />
                    {nameError && <p id="wizard-salon-name-error" role="alert" className="mt-2 text-sm text-rose-700">{nameError}{nameError.includes('already registered') && ' Try including your neighbourhood or speciality.'}</p>}
                  </div>

                  <div>
                    <label htmlFor="wizard-public-owner" className="font-bold text-gray-700">Public owner or artist name</label>
                    <input
                      id="wizard-public-owner" data-khushi-field="Public owner or artist name"
                      type="text"
                      maxLength={80}
                      value={profile.ownerName}
                      onChange={(e) => {
                        const val = e.target.value;
                        copy.cancelAbout();
                        setProfile((prev) => ({ ...prev, ownerName: val }));
                      }}
                      className="w-full mt-1 p-2.5 rounded-lg border border-gray-300 bg-gray-50 text-gray-900"
                    />
                  </div>

                  <div>
                    <label htmlFor="wizard-public-phone" className="font-bold text-gray-700">Public business phone</label>
                    <input
                      id="wizard-public-phone" data-khushi-field="Public business phone"
                      type="tel"
                      value={profile.phone}
                      onChange={(e) => {
                        const val = e.target.value;
                        setProfile((prev) => ({ ...prev, phone: val }));
                      }}
                      className="w-full mt-1 p-2.5 rounded-lg border border-gray-300 bg-gray-50 text-gray-900"
                    />
                  </div>

                  <div>
                    <label htmlFor="wizard-public-whatsapp" className="font-bold text-gray-700">Business WhatsApp for customers</label>
                    <input
                      id="wizard-public-whatsapp" data-khushi-field="Business WhatsApp for customers"
                      type="tel"
                      value={profile.whatsapp}
                      onChange={(e) => {
                        const val = e.target.value;
                        setProfile((prev) => ({ ...prev, whatsapp: val }));
                      }}
                      className="w-full mt-1 p-2.5 rounded-lg border border-gray-300 bg-gray-50 text-gray-900"
                    />
                    <p className="mt-1 text-xs text-gray-500">Customers will contact your salon directly on this number. NEXORA will not receive these chats.</p>
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="wizard-business-email" className="font-bold text-gray-700">Business email (optional)</label>
                    <input
                      id="wizard-business-email" data-khushi-field="Business email (optional)"
                      type="email"
                      maxLength={254}
                      aria-describedby="wizard-business-email-hint"
                      value={profile.email}
                      onChange={e => setProfile(prev => ({ ...prev, email: e.target.value }))}
                      className="w-full mt-1 p-2.5 rounded-lg border border-gray-300 bg-gray-50 text-gray-900"
                    />
                    <p id="wizard-business-email-hint" className="mt-1 text-gray-500">
                      Some templates display this address. Use a business email you are comfortable sharing.
                    </p>
                  </div>

                  <div>
                    <label className="font-bold text-gray-700">City</label>
                    <input
                      type="text"
                      data-khushi-field="City" value={profile.city || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setProfile((prev) => ({ ...prev, city: val }));
                      }}
                      className="w-full mt-1 p-2.5 rounded-lg border border-gray-300 bg-gray-50 text-gray-900"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-gray-700">Studio Address</label>
                    <input
                      type="text"
                      data-khushi-field="Studio Address" value={profile.address || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setProfile((prev) => ({ ...prev, address: val }));
                      }}
                      className="w-full mt-1 p-2.5 rounded-lg border border-gray-300 bg-gray-50 text-gray-900"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <div className="flex justify-between items-center mb-1">
                      <label htmlFor="wizard-tagline" className="font-bold text-gray-700">Business Tagline</label>
                      <button type="button" data-khushi-control="Generate tagline" onClick={copy.regenerateTagline} disabled={!profile.businessName?.trim() || !profile.businessType || copy.taglineStatus === 'loading'} className="text-emerald-800 font-bold hover:underline disabled:opacity-50">Regenerate tagline</button>
                    </div>
                    <input data-khushi-field="Business Tagline" data-khushi-control="Tagline" id="wizard-tagline" type="text" maxLength={160} value={profile.tagline || ''} onChange={e => copy.editTagline(e.target.value)} className="w-full p-2.5 rounded-lg border border-gray-300 bg-gray-50 text-gray-900" />
                    {copy.taglineStatus === 'loading' && <p role="status" className="mt-1 text-gray-600">Generating tagline…</p>}
                    {copy.taglineStatus === 'error' && <p role="alert" className="mt-1 text-red-700">Could not generate a tagline. You can write one or try again.</p>}
                  </div>
                  <div className="sm:col-span-2">
                    <div className="flex justify-between items-center mb-1">
                      <label htmlFor="wizard-about" className="font-bold text-gray-700">Tell customers about your business</label>
                      <button type="button" data-khushi-control="Generate about" onClick={() => void copy.writeAbout()} disabled={copy.aboutStatus === 'loading'} className="text-emerald-800 font-bold text-xs hover:underline disabled:opacity-50">{copy.aboutStatus === 'loading' ? 'Writing…' : 'Write with AI'}</button>
                    </div>
                    <textarea data-khushi-field="Tell customers about your business" data-khushi-control="About" id="wizard-about" rows={5} maxLength={5000} value={profile.about || ''} onChange={e => copy.editAbout(e.target.value)} className="w-full p-2.5 rounded-lg border border-gray-300 bg-gray-50 text-gray-900" />
                    {copy.aboutStatus === 'loading' && <p role="status" className="mt-1 text-gray-600">Writing your description…</p>}
                    {copy.aboutStatus === 'error' && <p role="alert" className="mt-1 text-red-700">Could not write a description. Please try again or write your own.</p>}
                    <p className="mt-1 text-gray-500">AI uses these business details and sends them to Google for generation. Review the draft for accuracy before publishing.</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: Aesthetics & Theme Presets */}
          {currentStep === 4 && (
            <div className="flex flex-col gap-6 animate-fade-in">
              <div>
                <span className="font-mono-caps text-xs font-bold text-emerald-800 tracking-widest">
                  VISUAL STYLE
                </span>
                <h2 className="font-display text-3xl font-bold mt-1">Choose your website aesthetic</h2>
                <p className="text-gray-600 text-sm mt-1">
                  Select a color palette and visual atmosphere. This changes the design, not the AI copy category.
                </p>
              </div>

              <BrandImageField label="Salon logo" logo value={profile.logoUrl || ''} onChange={logoUrl => setProfile(prev => ({ ...prev, logoUrl }))} onBusyChange={setBrandUploading} />
              <label className="flex flex-wrap items-center gap-3 text-sm font-semibold">Custom brand color
                <input className="h-11 w-14" type="color" value={profile.customAccentColor || '#047857'} onChange={event => setProfile(prev => ({ ...prev, customAccentColor:event.target.value }))} />
              </label>
              <PhotoGalleryManager profile={profile} setProfile={setProfile} gallery={gallery} setGallery={setGallery} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-2">
                {[
                  { id: 'luxe_light', name: 'Luxe Light', bg: 'bg-[#f9f9ff]', accent: 'bg-emerald-700', text: 'text-gray-900', desc: 'Clean, elegant, high-contrast rose accent.' },
                  { id: 'champagne_gold', name: 'Champagne Gold', bg: 'bg-[#fbf8f2]', accent: 'bg-[#c59b27]', text: 'text-gray-900', desc: 'Refined, golden warm luxury salon theme.' },
                  { id: 'velvet_rose', name: 'Velvet Rose', bg: 'bg-[#fff5f7]', accent: 'bg-[#d81b60]', text: 'text-gray-900', desc: 'Warm rose tones for high-end boutique salons.' },
                  { id: 'emerald_botanical', name: 'Emerald Botanical', bg: 'bg-[#f2f7f4]', accent: 'bg-[#1b5e20]', text: 'text-gray-900', desc: 'Calming organic green tones for spas & wellness.' }
                ].map((tp) => (
                  <button
                    type="button"
                    key={tp.id}
                    aria-pressed={profile.themePreset === tp.id}
                    onClick={() => setProfile((p) => ({ ...p, themePreset: tp.id as any }))}
                    className={`p-4 text-left rounded-xl border-2 cursor-pointer transition-all flex flex-col gap-3 ${
                      profile.themePreset === tp.id
                        ? 'border-emerald-700 ring-2 ring-emerald-700/30 shadow-md'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex justify-between items-center">
                      <span className="font-display font-bold text-base">{tp.name}</span>
                      {profile.themePreset === tp.id && (
                        <span className="material-symbols-outlined text-emerald-800 text-xl fill-1">
                          check_circle
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500">{tp.desc}</p>
                    <div className={`h-12 w-full rounded-lg ${tp.bg} border border-gray-300 p-2 flex items-center justify-between`}>
                      <span className={`text-xs font-bold ${tp.text}`}>Preview Text</span>
                      <div className={`w-6 h-6 rounded-full ${tp.accent}`} />
                    </div>
                  </button>
                ))}
              </div>

              {profile.businessType === 'makeup_studio' && (
                <VogueNoirEditor profile={profile} setProfile={setProfile} />
              )}
              {profile.businessType === 'massage_wellness' && (
                <BodhiTreeEditor profile={profile} setProfile={setProfile} />
              )}
              {profile.businessType === 'hair_coloring' && (
                <PrismChromaEditor profile={profile} setProfile={setProfile} />
              )}
              {profile.businessType === 'tattoo_studio' && (
                <IronInkEditor profile={profile} setProfile={setProfile} services={services} setServices={setServices} />
              )}
              {profile.businessType === 'lash_brow' && (
                <ArchFlutterEditor profile={profile} setProfile={setProfile} />
              )}
            </div>
          )}

          {/* STEP 5: Shared business service catalogue */}
          {currentStep === 5 && <ServiceManagement services={services} setServices={setServices} profile={profile} primaryAccentColor="#047857"/>}

          {currentStep === 12 && <BranchLocationsEditor profile={profile} setProfile={setProfile} />}

          {currentStep === 6 && (
            <details className="min-w-0 rounded-xl border border-slate-200 px-3">
              <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Connect social accounts (optional)</summary>
              <SocialConnectivityStep profile={profile} setProfile={setProfile} />
            </details>
          )}

          {/* STEP 7-10: Booking Rules, Payments, Domain */}
          {currentStep >= 7 && currentStep <= 10 && (
            <div className="flex flex-col gap-6 animate-fade-in">
              <div>
                <span className="font-mono-caps text-xs font-bold text-emerald-800 tracking-widest">
                  CONFIGURATION
                </span>
                <h2 className="font-display text-3xl font-bold mt-1">
                  {currentStep === 7 && 'Team members & specialists'}
                  {currentStep === 8 && 'Booking & deposit rules'}
                  {currentStep === 9 && 'Payment gateways'}
                  {currentStep === 10 && 'Claim your free domain name'}
                </h2>
                <p className="text-gray-600 text-sm mt-1">
                  {currentStep === 7 ? 'Add, edit and assign your specialists before opening bookings.' : currentStep === 8 ? 'Set your booking deposit and business hours.' : currentStep === 9 ? 'Review the payment options supported by this workspace.' : 'Choose the website address you want to use.'}
                </p>
              </div>

              {currentStep === 8 && (
                <div className="p-5 rounded-2xl border border-gray-200 bg-gray-50 flex flex-col gap-4">
                  <h3 className="font-bold">Mandatory 25% booking advance</h3><p className="text-sm text-gray-600">The platform collects a 25% Razorpay deposit before confirming a booking. The remaining 75% is due at the salon.</p>
                </div>
              )}

              {currentStep === 10 && (
                <div className="p-5 rounded-2xl border border-gray-200 bg-gray-50 flex flex-col gap-3">
                  <label className="font-bold text-xs font-mono-caps text-gray-700">
                    Your Subdomain
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      data-testid="wizard-subdomain"
                      value={profile.subdomain}
                      onChange={(e) => {
                        const val = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
                        setProfile((prev) => ({ ...prev, subdomain: val }));
                      }}
                      className="min-w-0 p-3 rounded-xl border border-gray-300 bg-white text-gray-900 font-mono font-bold text-sm flex-1"
                    />
                    <span className="font-mono text-sm text-gray-500">website slug</span>
                  </div>
                  <div className="text-xs text-gray-500 flex items-center gap-1">
                    <span className="material-symbols-outlined text-sm">check_circle</span>
                    <span>Website link: {websiteLink(profile.subdomain || 'your-salon')}. Available after you publish; each salon needs a unique slug.</span>
                  </div>
                </div>
              )}

              {currentStep === 7 && (
                <div className="space-y-4">
                  <TeamManagement setServices={setServices} businessType={profile.businessType} stylists={stylists} setStylists={setStylists} services={services} primaryAccentColor="#047857" />
                  <BranchStaffScheduleEditor profile={profile} setProfile={setProfile} branches={profile.branches || []} stylists={stylists} setStylists={setStylists}/>
                  <p className="text-xs text-gray-500">Team changes and branch schedules sync to your published website. Remove sample specialists, add your team, then assign each person to the locations where they work.</p>
                </div>
              )}

              {currentStep === 8 && (
                <fieldset className="p-5 rounded-2xl border border-gray-200 space-y-4">
                  <legend className="px-2 font-bold text-sm">Salon opening hours</legend>
                  <p className="text-xs text-gray-500">These hours appear in your website’s location section. Use “Closed” for a day off; individual staff schedules are set in the team step.</p>
                  {([
                    ['workingHoursMonFri', 'Monday – Friday (except Tuesday)', '09:00 AM – 07:00 PM'],
                    ['workingHoursTue', 'Tuesday', '09:00 AM – 07:00 PM'],
                    ['workingHoursSun', 'Sunday', 'Closed'],
                  ] as const).map(([key, label, placeholder]) => (
                    <label key={key} className="block text-sm font-medium">
                      {label}
                      <input value={profile[key] || ''} placeholder={placeholder} onChange={(e) => setProfile(prev => ({ ...prev, [key]: e.target.value }))} className="block mt-1 w-full rounded-lg border border-gray-300 p-3 text-sm" />
                    </label>
                  ))}
                </fieldset>
              )}

              {currentStep === 9 && (
                <div className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-2xl border border-gray-200 p-5 space-y-3">
                      <span className="material-symbols-outlined text-emerald-800">storefront</span>
                      <h3 className="font-bold">Pay at salon</h3>
                      <p className="text-sm text-gray-600">Customers can choose to pay at reception. Accept cash, UPI or card using your own payment facilities.</p>
                      <span className="inline-block rounded-full bg-emerald-50 px-3 py-1 text-xs text-emerald-700 font-bold">Available in booking</span>
                    </div>
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 space-y-3">
                      <span className="material-symbols-outlined text-amber-700">payments</span>
                      <h3 className="font-bold">Online advance payment</h3>
                      <p className="text-sm text-gray-600">A mandatory 25% Razorpay advance confirms each appointment after server verification.</p>
                      <span className="inline-block rounded-full bg-white px-3 py-1 text-xs text-amber-800 font-bold">Gateway not connected</span>
                    </div>
                  </div>
                  <p className="rounded-xl border border-gray-200 p-4 text-sm text-gray-600">No live gateway is connected by this setup step. Connect and verify a payment provider before collecting real online payments.</p>
                  <button type="button" onClick={() => changeStep(8)} className="text-sm font-bold text-emerald-800 underline">Edit deposit rules</button>
                </div>
              )}
            </div>
          )}

          {/* STEP 11 & 12: Realtime Generation Progress */}
          {currentStep === 11 && (
            <div className="space-y-5">
              <div><span className="text-xs font-bold text-emerald-800">FINAL REVIEW</span><h2 className="text-3xl font-bold mt-1">Your salon setup is ready to review</h2><p className="text-sm text-gray-500 mt-2">Confirm your details before creating the website preview.</p></div>
              <dl className="grid sm:grid-cols-2 gap-3">
                {[
                  ['Business', profile.businessName], ['Contact', profile.phone],
                  ['Services', `${services.length} services`], ['Team', `${stylists.length} specialists`],
                  ['Booking deposit', '25% · Platform policy'],
                ].map(([label, value]) => <div key={label} className="border border-gray-200 rounded-xl p-4"><dt className="text-xs text-gray-500">{label}</dt><dd className="font-bold mt-1">{value || 'Not entered'}</dd></div>)}
              </dl>
              <p className="text-xs text-gray-500">Open the preview to check your site as a customer before publishing.</p>
            </div>
          )}

            {missing.length>0&&<p id="wizard-incomplete-fields" role="status" className="mt-4 text-sm text-amber-800">{completionMessage(missing)}{currentStep===11?' Use Back to complete earlier steps.':''}</p>}
            <div className="mt-6 flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                data-khushi-control="Back" onClick={prevStep}
                disabled={stepIndex === 0 || checkingName || brandUploading}
                className="min-h-11 px-4 py-2.5 rounded-lg border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-100 disabled:opacity-30 disabled:pointer-events-none flex items-center gap-1"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-sm">arrow_back</span>
                <span>Back</span>
              </button>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  data-khushi-control="Continue / Preview" data-testid="wizard-continue"
                  onClick={() => void nextStep()}
                  disabled={continuationBlocked}
                  aria-describedby={missing.length?'wizard-incomplete-fields':undefined}
                  className="primary-action disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span>{checkingName ? 'Checking name…' : stepIndex === totalSteps-1 ? 'Preview website' : 'Continue'}</span>
                  <span aria-hidden="true" className="material-symbols-outlined text-sm">arrow_forward</span>
                </button>
              </div>
            </div>
        </div>
      </div>
    </main>
  );
};
