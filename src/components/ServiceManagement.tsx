import { matchSearch } from '../lib/search';
import {mensServices, MENS_CATEGORIES} from '../lib/keshkraft';
import {supabase} from '../lib/supabase';
import {getContrastTextColor} from '../themeAccents';
import {isPackage} from '../lib/packageCatalogue';
import {ServiceImageTemplates} from './ServiceImageTemplates';
import {serviceDescriptionSuggestions} from '../lib/serviceDescriptions';
import {ServiceImageCropper} from './ServiceImageCropper';
import {ServiceDescriptionSuggestions} from './ServiceDescriptionSuggestions';
import {ServicePhoto} from './ServicePhoto';
import {uploadServicePhoto,discardServicePhoto,servicePhotoFromUrl} from '../lib/servicePhoto';
import React,{useEffect,useRef,useState} from 'react';
import {Plus,Edit3,Trash2,Clock,Eye,X,Search,Camera} from 'lucide-react';
import type {SalonService,SalonProfile,ServiceMerchandising,ServiceOfferType} from '../types';
import {CATEGORY_TEMPLATES} from '../categoryTemplates';
import {MAX_SERVICES,serviceOrigin,serviceValidation} from '../lib/serviceCatalogue';
import {ServiceSetupFields, type ServiceSetupValues} from './ServiceSetupFields';
import {
 applyTemplateSetupToServices,
 merchandisingNeedsTemplateRefresh,
 prepareServiceSuggestions,
 sanitizeServiceMerchandising,
 templateDisplayName,
 templateServiceSetup,
 templateTitleSuggestions,
 type ServiceSuggestionSet,
} from '../lib/serviceTemplateSetup';

interface ServiceManagementProps {
 services:SalonService[];
 setServices:React.Dispatch<React.SetStateAction<SalonService[]>>;
 primaryAccentColor:string;
 profile?:SalonProfile;
 onNavigateToPreview?:()=>void;
 /** Existing salon policies, reused verbatim by the Terms generator when saved. */
 policies?:{cancellation?:string;lateArrival?:string;refund?:string};
}
type ServiceForm={name:string;category:string;description:string;price:string;duration:string;popular:boolean;showDuration:boolean;imageUrl:string;imagePath:string;branchIds:string[];clinicDemoData:boolean;clinicServiceApproved:boolean;clinicPriceVerified:boolean;clinicPublicationStatus:'draft'|'published'|'unpublished';clinicFeeStatus:'unverified'|'verified'|'on_request'};
export function ServiceManagement({services,setServices,primaryAccentColor,profile,onNavigateToPreview,policies}:ServiceManagementProps){
 const template=CATEGORY_TEMPLATES[profile?.businessType||'hair_salon'];
 const isMens=profile?.businessType==='mens_hair_studio';
 const categories=isMens?[...MENS_CATEGORIES]:Array.from(new Set([...template.subCategories,...services.map(service=>service.category)].filter(Boolean)));
 const [offering,setOffering]=useState<'all'|'services'|'packages'>(()=>typeof location!=='undefined'&&new URLSearchParams(location.search).get('offerings')==='packages'?'packages':'all');
 const [search,setSearch]=useState(''),[category,setCategory]=useState('All'),[editing,setEditing]=useState<string|null|undefined>(undefined),[remove,setRemove]=useState<string|null>(null),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [customNew,setCustomNew]=useState(false);const [feeTouched,setFeeTouched]=useState(false);
 const [form,setForm]=useState<ServiceForm>({name:'',category:'',description:'',price:'',duration:'45',popular:false,showDuration:true,imageUrl:'',imagePath:'',branchIds:[],clinicDemoData:false,clinicServiceApproved:false,clinicPriceVerified:false,clinicPublicationStatus:'draft',clinicFeeStatus:'unverified'});
 const activeTemplateId=profile?.businessType||'hair_salon';
 const [branchOptions,setBranchOptions]=useState<Array<{id:string;name:string;city?:string}>>([]);
 const [branchMap,setBranchMap]=useState<Record<string,string[]>>({});
 // Use the authenticated owner read model rather than the public branch
 // listing: owners must be able to configure branches before publication.
 useEffect(()=>{
  let active=true;
  void Promise.all([
   supabase.rpc('studioflow_owner_crm_branch_options'),
   supabase.rpc('studioflow_owner_service_branch_map')
  ]).then(([branchesResult,mapResult])=>{
   if(!active)return;
   const branchPayload=branchesResult.data as any;
   if(!branchesResult.error&&branchPayload?.isOwner===true&&Array.isArray(branchPayload.branches)){
    setBranchOptions(branchPayload.branches
     .filter((item:any)=>item&&typeof item.id==='string'&&typeof item.name==='string')
     .map((item:any)=>({id:item.id,name:item.name,city:typeof item.city==='string'?item.city:''})));
   }
   if(!mapResult.error&&Array.isArray(mapResult.data)){
    const next:Record<string,string[]>={};
    for(const item of mapResult.data as any[])if(item&&typeof item.serviceId==='string'&&Array.isArray(item.branchIds))next[item.serviceId]=item.branchIds.filter((id:any)=>typeof id==='string');
    setBranchMap(next);
   }
  }).catch(()=>{});
  return()=>{active=false};
 },[]);
 useEffect(()=>{
  if(!Object.keys(branchMap).length)return;
  setServices(previous=>{
   let changed=false;
   const next=previous.map(item=>{
    const assigned=branchMap[item.id];
    if(!assigned)return item;
    if(JSON.stringify(item.branchIds||[])===JSON.stringify(assigned))return item;
    changed=true;
    return {...item,branchIds:assigned};
   });
   return changed?next:previous;
  });
 },[branchMap,services,setServices]);

 const EMPTY_SETUP:ServiceSetupValues={badges:[],offerType:'none',offerDetails:'',terms:'',tags:[]};
 const [setupValues,setSetupValues]=useState<ServiceSetupValues>(EMPTY_SETUP);
 const [setupEdited,setSetupEdited]=useState<ServiceMerchandising['edited']>({});
 const [suggestions,setSuggestions]=useState<ServiceSuggestionSet|undefined>(undefined);
 const [customTitle,setCustomTitle]=useState(false);
 const [templateNotice,setTemplateNotice]=useState('');
 const prepare=(service:{name:string;category:string;price:number|null;durationMinutes:number;popular?:boolean},previous?:ServiceMerchandising,description='')=>prepareServiceSuggestions({templateId:activeTemplateId,service:{...service,description},previous,policies,cancellationWindow:profile?.bookingRules?.cancellationWindow,requireDeposit:profile?.requireDeposit,depositPercentage:profile?.depositPercentage});
 const resetMerchandising=(service?:SalonService)=>{
  const saved=sanitizeServiceMerchandising(service?.merchandising);
  const prepared=prepare({name:service?.name||'',category:service?.category||'',price:service?.price??null,durationMinutes:service?.durationMinutes||45,popular:!!service?.popular},saved,service?.description||'');
  // Terms are prepared automatically; an owner-saved version always wins.
  setSetupValues({badges:saved?.badges||[],offerType:saved?.offerType||'none',offerDetails:saved?.offerDetails||'',terms:saved?.terms||prepared.terms,tags:saved?.tags||[]});
  setSetupEdited(saved?.edited||{});
  setCustomTitle(false);
  setTemplateNotice(service&&merchandisingNeedsTemplateRefresh(service,activeTemplateId)?`This service was prepared for another template. ${templateDisplayName(activeTemplateId)} suggestions are loaded — use “Regenerate suggestions” to refresh badges, offer and terms.`:'');
  setSuggestions(prepared);
 };
 const patchSetup=(patch:Partial<ServiceSetupValues>,editedKeys:(keyof ServiceMerchandising['edited'])[]=[])=>setSetupValues(previous=>({...previous,...patch,...(editedKeys.length?{}:{})}));
 const markEdited=(...keys:(keyof ServiceMerchandising['edited'])[])=>setSetupEdited(previous=>{const next={...previous};for(const key of keys)next[key]=true;return next;});
 const regenerateSuggestions=()=>{
  const prepared=prepare({name:form.name,category:form.category,price:form.price.trim()?Number(form.price):null,durationMinutes:Number(form.duration)||45,popular:form.popular},{templateId:activeTemplateId,badges:setupValues.badges,offerType:setupValues.offerType,offerDetails:setupValues.offerDetails,tags:setupValues.tags,terms:setupValues.terms,suggestions:{badges:suggestions?.badges||[],offerType:suggestions?.offerType||'none',offerDetails:suggestions?.offerDetails||'',description:suggestions?.description||'',terms:suggestions?.terms||'',generatedAt:new Date().toISOString()},edited:setupEdited},form.description);
  setSuggestions(prepared);
  setSetupValues(previous=>({badges:setupEdited.badges?previous.badges:prepared.badges,offerType:setupEdited.offerType?previous.offerType:prepared.offerType,offerDetails:setupEdited.offerDetails?previous.offerDetails:prepared.offerDetails,terms:setupEdited.terms?previous.terms:prepared.terms,tags:prepared.tags}));
  if(!setupEdited.description)setForm(previous=>({...previous,description:prepared.description}));
  setTemplateNotice(`Suggestions regenerated for ${templateDisplayName(activeTemplateId)}. Fields you edited were kept.`);
 };
 const [selectedImageTemplate,setSelectedImageTemplate]=useState('');const [cropping,setCropping]=useState(false);const [uploading,setUploading]=useState(false);const [photoUrl,setPhotoUrl]=useState('');const uploadVersion=useRef(0),newUploads=useRef<string[]>([]);
 const dialog=useRef<HTMLElement>(null),opener=useRef<HTMLElement|null>(null);
 const close=(keepPath='')=>{uploadVersion.current++;setUploading(false);setCropping(false);for(const path of newUploads.current)if(path!==keepPath)void discardServicePhoto(path);newUploads.current=[];setEditing(undefined);opener.current?.focus();};
 useEffect(()=>()=>{uploadVersion.current++;for(const path of newUploads.current)void discardServicePhoto(path);},[]);
 useEffect(()=>{
  if(editing===undefined)return;
  dialog.current?.querySelector<HTMLElement>('select,input')?.focus();
  const keys=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();close();}
   if(event.key==='Tab'){
    const nodes=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,textarea,select')||[]) as HTMLElement[],first=nodes[0],last=nodes[nodes.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
   }
  };
  document.addEventListener('keydown',keys);return()=>document.removeEventListener('keydown',keys);
 },[editing]);
 const open=(service?:SalonService)=>{
  opener.current=document.activeElement as HTMLElement;
  setEditing(service?.id||null);setCustomNew(false);setFeeTouched(false);setSelectedImageTemplate('');setCropping(false);setError('');setPhotoUrl('');resetMerchandising(service);
  setForm(service?{name:service.name,category:service.category,description:service.description,price:service.price===null?'':String(service.price),duration:String(service.durationMinutes),popular:!!service.popular,showDuration:service.showDuration!==false,imageUrl:service.imageUrl||'',imagePath:service.imagePath||'',branchIds:service.branchIds||branchMap[service.id]||[],clinicDemoData:service.clinicDemoData===true,clinicServiceApproved:service.clinicServiceApproved===true,clinicPriceVerified:service.clinicPriceVerified===true,clinicPublicationStatus:service.clinicPublicationStatus||'draft',clinicFeeStatus:service.clinicFeeStatus||'unverified'}:{name:'',category:'',description:'',price:'',duration:'45',popular:false,showDuration:true,imageUrl:'',imagePath:'',branchIds:[],clinicDemoData:false,clinicServiceApproved:false,clinicPriceVerified:false,clinicPublicationStatus:'draft',clinicFeeStatus:'unverified'});
 };
 const adding=editing===null;
 const serviceNames=Array.from(new Set(template.services.map(item=>item.name)));
 const recommendedCategory=template.services.find(item=>item.name===form.name)?.category||'';
 const relatedCategories=form.name?Array.from(new Set([recommendedCategory,...template.subCategories,...template.services.map(item=>item.category)].filter(Boolean))):[];
 const descriptionOptions=serviceDescriptionSuggestions(form.name,form.category);
 const chooseService=(name:string)=>{
  const selected=template.services.find(item=>item.name===name);
  setSelectedImageTemplate('');setError('');
  const prepared=prepare({name:selected?.name||'',category:selected?.category||'',price:selected?.price??null,durationMinutes:selected?.durationMinutes||45,popular:!!selected?.popular});
  setSetupValues({...EMPTY_SETUP,terms:prepared.terms});setSetupEdited({});setTemplateNotice('');
  setSuggestions(prepared);
  setForm(previous=>({...previous,name:selected?.name||'',category:selected?.category||'',description:'',price:selected?String(selected.price):'', duration:selected?String(selected.durationMinutes):'45',popular:!!selected?.popular,imageUrl:selected?.imageUrl||'',imagePath:'',clinicDemoData:profile?.businessType==='skincare_clinic'&&!!selected?.clinicDemoData,clinicServiceApproved:false,clinicPriceVerified:false,clinicPublicationStatus:'draft',clinicFeeStatus:'unverified'}));
 };
 // The selected template's own title library is offered as a pickable title.
 const chooseLibraryTitle=(title:string,category:string)=>{
  const prepared=prepare({name:title,category,price:null,durationMinutes:45,popular:false});
  setSelectedImageTemplate('');setError('');setCustomTitle(true);setSetupValues({...EMPTY_SETUP,terms:prepared.terms});setSetupEdited({});setTemplateNotice('');
  setSuggestions(prepared);
  setForm(previous=>({...previous,name:title,category,description:prepared.description,price:'',duration:'45',popular:false,imageUrl:'',imagePath:'',...(profile?.businessType==='skincare_clinic'?{clinicDemoData:false,clinicServiceApproved:false,clinicPriceVerified:false,clinicPublicationStatus:'draft' as const,clinicFeeStatus:'unverified' as const}:{})}));
 };
 const chooseCustomTitle=()=>{setSelectedImageTemplate('');setError('');setCustomTitle(true);setSetupValues({...EMPTY_SETUP});setSetupEdited({});setSuggestions(undefined);setTemplateNotice('');setForm(previous=>({...previous,name:'',category:'',description:'',price:'',duration:'45',imageUrl:'',imagePath:'',...(profile?.businessType==='skincare_clinic'?{clinicDemoData:false,clinicServiceApproved:false,clinicPriceVerified:false,clinicPublicationStatus:'draft' as const,clinicFeeStatus:'unverified' as const}:{})}));};
 const patch=<K extends keyof ServiceForm>(key:K,value:ServiceForm[K])=>{const changed=value!==form[key];if(key==='description'&&changed)markEdited('description');if(profile?.businessType==='skincare_clinic' && ['price','duration','name','category','description'].includes(key) && changed)setFeeTouched(true);setForm(previous=>({...previous,[key]:value,...(profile?.businessType==='skincare_clinic' && ['price','name','category'].includes(key) && changed ? {clinicDemoData:false} : {}),...(profile?.businessType==='skincare_clinic' && (key==='price'||key==='duration') && value!==previous[key] ? {clinicPriceVerified:false,clinicFeeStatus:'unverified' as const} : {}),...(profile?.businessType==='skincare_clinic' && (key==='name'||key==='category'||key==='description') && value!==previous[key] ? {clinicServiceApproved:false,clinicPriceVerified:false,clinicPublicationStatus:'draft' as const,clinicFeeStatus:'unverified' as const} : {})}));};
 const upload=async(file?:File,url?:string,templateId='')=>{
  if((!file&&!url)||uploading)return;const version=++uploadVersion.current;setUploading(true);setError('');
  try{
   const source=file||await servicePhotoFromUrl(url!);
   if(version!==uploadVersion.current)return;
   const photo=await uploadServicePhoto(source);
   if(version!==uploadVersion.current){void discardServicePhoto(photo.imagePath);return;}
   newUploads.current.push(photo.imagePath);setSelectedImageTemplate(templateId);setForm(previous=>({...previous,...photo,...(profile?.businessType==='skincare_clinic'?{clinicServiceApproved:false,clinicPublicationStatus:'draft' as const}:{})}));return true;
  }catch(cause){if(version===uploadVersion.current)setError(cause instanceof Error?cause.message:'Service photo upload failed.');}
  finally{if(version===uploadVersion.current)setUploading(false);}
 };
 const save=(event:React.FormEvent)=>{
  event.preventDefault();if(uploading||cropping)return;
  const descriptionAccepted=!!form.description.trim()&&(descriptionOptions.some(option=>option.text===form.description)||form.description===suggestions?.description);
  if(adding&&!customNew&&!customTitle&&(!serviceNames.includes(form.name)||!relatedCategories.includes(form.category)||!descriptionAccepted)){setError('Select a template service, its category and one description before saving.');return;}
  if(adding&&!customNew&&customTitle&&(!form.name.trim()||!form.category.trim()||!form.description.trim())){setError('Enter a service title, its category and a description before saving.');return;}
  const previous=services.find(item=>item.id===editing);
  const preserveLegacyFee=profile?.businessType==='skincare_clinic' && previous?.clinicPriceVerified===true && !previous.clinicFeeStatus && !feeTouched;
  const merchandising:ServiceMerchandising={templateId:activeTemplateId,badges:setupValues.badges,offerType:setupValues.offerType,offerDetails:setupValues.offerDetails.trim(),tags:setupValues.tags,terms:setupValues.terms.trim(),suggestions:{badges:suggestions?.badges||[],offerType:suggestions?.offerType||'none',offerDetails:suggestions?.offerDetails||'',description:suggestions?.description||'',terms:suggestions?.terms||'',generatedAt:suggestions?.generatedAt||new Date().toISOString()},edited:setupEdited};
  const service:SalonService={...(isMens?{mensTemplateId:'mens_hair_studio' as const}:{}),id:editing||`srv-${crypto.randomUUID()}`,name:form.name.trim(),category:form.category.trim(),description:form.description.trim(),price:form.price.trim()?Number(form.price):null,durationMinutes:Number(form.duration),icon:services.find(item=>item.id===editing)?.icon||template.services.find(item=>item.name===form.name&&item.category===form.category)?.icon||'spa',popular:form.popular,showDuration:form.showDuration,imageUrl:form.imageUrl,imagePath:form.imagePath,branchIds:form.branchIds,origin:'custom',merchandising,...(profile?.businessType==='skincare_clinic'?{clinicDemoData:form.clinicDemoData&&!(form.clinicServiceApproved&&form.clinicFeeStatus==='verified'),clinicServiceApproved:form.clinicServiceApproved,clinicPublicationStatus:form.clinicPublicationStatus,clinicFeeStatus:preserveLegacyFee?undefined:form.clinicFeeStatus,clinicPriceVerified:preserveLegacyFee||form.clinicFeeStatus==='verified'}:{})};
  if(profile?.businessType==='skincare_clinic' && previous?.clinicServiceApproved && form.clinicServiceApproved && (previous.name!==service.name||previous.category!==service.category||previous.description!==service.description||(previous.imageUrl||'')!==(service.imageUrl||'')||(previous.imagePath||'')!==(service.imagePath||''))){setError('Save the changed details as unverified first, then verify them in a separate save.');return;}
  if(profile?.businessType==='skincare_clinic' && previous?.clinicFeeStatus==='verified' && form.clinicFeeStatus==='verified' && (previous.price!==service.price||previous.durationMinutes!==service.durationMinutes)){setError('Save the changed fee as unverified first, then verify it in a separate save.');return;}
  const duplicate=profile?.businessType==='skincare_clinic'&&services.some(item=>item.id!==editing&&item.name.trim().toLocaleLowerCase()===service.name.toLocaleLowerCase());
  const issue=serviceValidation(service,profile?.businessType==='skincare_clinic' && form.clinicFeeStatus!=='verified')||(form.clinicPublicationStatus==='published'&&!form.clinicServiceApproved?'Verify service details before publication.':form.clinicFeeStatus==='verified'&&service.price===null?'Verify the service and enter its confirmed fee.':duplicate?'A service with this name already exists. Edit the existing service instead.':!form.price.trim()&&profile?.businessType!=='skincare_clinic'?'Enter a price.':!form.duration.trim()?'Enter a duration.':!editing&&services.length>=MAX_SERVICES?'You can add up to 500 services.':'');
  if(issue){setError(issue);return;}
  if(isMens&&!mensServices([service]).length){setError('Only men’s haircuts and men’s hair colour services are allowed. Choose one of the two approved categories.');return;}
  setServices(previous=>editing?previous.map(item=>{
   if(item.id!==editing)return item;
   const changedIdentity=item.name!==service.name||item.category!==service.category||item.description!==service.description;
   const changedFee=item.price!==service.price||item.durationMinutes!==service.durationMinutes;
   // A service edited under a different template must not retain stale clinic confirmations.
   const priorClinicConfirmation=item.clinicServiceApproved!==undefined||item.clinicPriceVerified!==undefined;
   const invalidate=profile?.businessType!=='skincare_clinic'&&priorClinicConfirmation&&changedIdentity?{clinicServiceApproved:false,clinicPriceVerified:false}:profile?.businessType!=='skincare_clinic'&&priorClinicConfirmation&&changedFee?{clinicPriceVerified:false}:{};
   return {...item,...service,...invalidate};
  }):[...previous,service]);
  setCategory('All');setSearch('');setNotice(`${service.name} ${editing?'updated':'added'}. Changes are queued for cloud save.`);close(form.imagePath);
 };
 const templateSetupMeta=templateServiceSetup(activeTemplateId);
 const titleLibrary=templateTitleSuggestions(activeTemplateId).filter(item=>item.source==='library');
 const toggleBadge=(badge:string)=>{markEdited('badges');setSetupValues(previous=>{const active=previous.badges.includes(badge);return {...previous,badges:active?previous.badges.filter(item=>item!==badge):[...previous.badges,badge].slice(0,6)};});};
 const changeOfferType=(type:ServiceOfferType)=>{markEdited('offerType');setSetupValues(previous=>({...previous,offerType:type,...(type==='none'?{offerDetails:''}:{})}));};
 const changeOfferDetails=(value:string)=>{markEdited('offerDetails');setSetupValues(previous=>({...previous,offerDetails:value}));};
 const changeTerms=(value:string)=>{markEdited('terms');setSetupValues(previous=>({...previous,terms:value}));};
 const useSuggestedTerms=()=>{if(!suggestions)return;setSetupValues(previous=>({...previous,terms:suggestions.terms,offerType:setupEdited.offerType?previous.offerType:suggestions.offerType}));};
 const useSuggestedDescription=()=>{if(!suggestions)return;setForm(previous=>({...previous,description:suggestions.description}));};
 const confirmationLabels=(suggestions?.termsNeedsConfirmation||[]).map(key=>key==='cancellation'?'cancellation policy':key==='lateArrival'?'late-arrival policy':key==='refund'?'advance/refund policy':key==='package'?'package usage':'offer validity');
 const applyTemplateSetup=()=>{
  const result=applyTemplateSetupToServices(services,activeTemplateId,{policies,cancellationWindow:profile?.bookingRules?.cancellationWindow,requireDeposit:profile?.requireDeposit,depositPercentage:profile?.depositPercentage});
  setServices(result.services);
  setNotice(result.updated?`${templateDisplayName(activeTemplateId)} setup prepared for ${result.updated} service(s). Names, categories, prices, durations and staff were not changed — open a service to review and save.`:`Every service already has ${templateDisplayName(activeTemplateId)} copy. Open a service to regenerate its suggestions.`);
 };
 const filtered=(isMens?mensServices(services):services).filter(service=>(offering==='all'||(offering==='packages'?isPackage(service):!isPackage(service)))&&(category==='All'||service.category===category)&&matchSearch(search,service.name,service.description,service.category));
 return <section id="services-management-section" className="service-editor" style={{'--service-accent':primaryAccentColor,'--service-accent-text':getContrastTextColor(primaryAccentColor)} as React.CSSProperties}>
  <header className="service-editor-header"><div><p className="eyebrow">Your business catalogue</p><h2>Business Services & Custom Service Offerings</h2><p>{isMens?'Men-only studio: add and edit haircut or hair colour services, INR prices, durations and descriptions. New photos stay behind the male-only review gate in Customize.':<>Edit every treatment name, description, category, INR demo price, duration, image and clinic publication setting. Template 07 includes editable sample services and fees so the website is complete before clinic-specific details are confirmed. Sample data is not bookable or represented as verified; replace and review it before publishing.</>}</p></div><div className="service-editor-actions">{onNavigateToPreview&&<button type="button" className="secondary-action" onClick={onNavigateToPreview}><Eye size={16}/>Preview menu</button>}<button type="button" data-testid="services-add-btn" className="primary-action" onClick={()=>open()} disabled={services.length>=MAX_SERVICES}><Plus size={16}/>Add service</button></div></header>
  {notice&&<p className="service-editor-notice" role="status">{notice}</p>}
  <div className="service-setup-banner"><p><strong>{templateDisplayName(activeTemplateId)}</strong> · service titles, badges, offer types, descriptions and Terms &amp; Conditions are prepared from this template only. {templateSetupMeta.salonType}.</p><button type="button" className="secondary-action" onClick={applyTemplateSetup}>Apply this template’s setup to my services</button></div>
  <div className="service-editor-categories" role="group" aria-label="Offering type"><button type="button" aria-pressed={offering==='all'} onClick={()=>{setOffering('all');setCategory('All');setSearch('');}}>All offerings</button><button type="button" aria-pressed={offering==='services'} onClick={()=>{setOffering('services');setCategory('All');setSearch('');}}>Services</button>{!isMens&&<button type="button" aria-pressed={offering==='packages'} onClick={()=>{setOffering('packages');setCategory('All');setSearch('');}}>Packages &amp; Signature Rituals ({services.filter(isPackage).length})</button>}</div>
  {offering==='packages'&&<p className="muted text-sm">Five starter packages are included for each template. Edit any package to update its name, category, description, price, duration or photo. Remove a package to delete it permanently from your saved menu.</p>}
  <div className="service-editor-filters"><label><Search size={16}/><span className="sr-only">Search services</span><input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search your service menu"/></label><span>{services.length} / {MAX_SERVICES} services</span></div>
  <div className="service-editor-categories" aria-label="Filter services by category">{['All',...(isMens?[...MENS_CATEGORIES]:Array.from(new Set(services.map(service=>service.category))))].map(item=><button type="button" key={item} aria-pressed={category===item} onClick={()=>setCategory(item)}>{item}</button>)}</div>
  {!filtered.length&&<div className="service-editor-empty"><h3>{services.length?'No matching services':'Build your service menu'}</h3><p>{services.length?'Try another category or search.':'Add a service to set your own name, description, category, price and duration.'}</p>{services.length?<button className="secondary-action" onClick={()=>{setCategory('All');setSearch('');}}>Clear filters</button>:<button className="primary-action" onClick={()=>open()}>Add your first service</button>}</div>}
  <div className="service-editor-grid">{filtered.map(service=><article key={service.id} className="service-editor-card" data-service-id={service.id}><div className="service-editor-card-top"><span>{service.category}</span><small>{serviceOrigin(service)==='custom'?'Custom offering':'Template starter'}</small></div><ServicePhoto service={service} type={profile?.businessType} className="service-editor-image"/><h3>{service.name}</h3>{service.description&&<p>{service.description}</p>}<div className="service-editor-price"><strong>{service.price===null?'Fee not set':`₹${service.price.toLocaleString('en-IN')}`}</strong><span><Clock size={14}/>{service.durationMinutes} min</span></div><div className="service-editor-options">{profile?.businessType==='skincare_clinic'&&<small>{service.clinicDemoData ? 'Editable demo · not clinic-confirmed' : service.clinicServiceApproved ? (service.clinicFeeStatus==='verified' && service.clinicPriceVerified ? 'Clinic service & fee confirmed' : 'Clinic service confirmed · fee not confirmed') : 'Draft · clinic service not confirmed'}</small>}<label><input type="checkbox" checked={!!service.popular} onChange={()=>setServices(previous=>previous.map(item=>item.id===service.id?{...item,popular:!item.popular,origin:'custom'}:item))}/>Featured service</label><label><input type="checkbox" checked={service.showDuration!==false} onChange={()=>setServices(previous=>previous.map(item=>item.id===service.id?{...item,showDuration:item.showDuration===false,origin:'custom'}:item))}/>Show duration on website</label></div><div className="service-editor-actions">{remove===service.id?<><p>Remove this service?</p><button type="button" className="service-remove" onClick={()=>{setServices(previous=>previous.filter(item=>item.id!==service.id));setRemove(null);setCategory('All');setNotice(`${service.name} removed. Changes are queued for cloud save.`);}}>Confirm removal</button><button type="button" className="secondary-action" onClick={()=>setRemove(null)}>Cancel</button></>:<><button type="button" className="secondary-action" aria-label={`Edit ${service.name}`} onClick={()=>open(service)}><Edit3 size={15}/>Edit</button><button type="button" className="service-remove" aria-label={`Remove ${service.name}`} onClick={()=>setRemove(service.id)}><Trash2 size={15}/>Remove</button></>}</div></article>)}</div>
  {editing!==undefined&&<div className="service-editor-backdrop" onClick={event=>{if(event.target===event.currentTarget)close();}}><section ref={dialog} className="service-editor-dialog" role="dialog" aria-modal="true" aria-labelledby="service-form-title"><header><h3 id="service-form-title">{editing?'Edit service':'Add service'}</h3><button type="button" className="secondary-action" aria-label="Close service editor" onClick={()=>close()}><X size={20}/></button></header><form onSubmit={save}>{adding&&profile?.businessType==='skincare_clinic'&&<button type="button" className="secondary-action" onClick={()=>{setCustomNew(!customNew);setForm(previous=>({...previous,name:'',category:'',description:'',price:'',clinicDemoData:false,clinicServiceApproved:false,clinicPriceVerified:false,clinicPublicationStatus:'draft',clinicFeeStatus:'unverified'}));}}>{customNew?'Choose a template service':'Add a custom clinic service'}</button>}{adding&&!customNew&&!customTitle?<>
   <label>Service name<select required aria-label="Service name" value={form.name} disabled={uploading||cropping} onChange={event=>chooseService(event.target.value)}><option value="">Select a service</option>{serviceNames.map(name=><option key={name} value={name}>{name}</option>)}</select><small>{template.shortName} · The template fills a sample description, image, duration and INR price. These editable demo values are not verified clinic fees or bookable services.</small></label>
   <div className="service-setup-titles" role="group" aria-label={`Template ${templateSetupMeta.templateNumber} title suggestions`}>
    <span>Template {templateSetupMeta.templateNumber} title suggestions</span>
    {titleLibrary.map(item=><button key={`${item.title}|${item.category}`} type="button" className="service-setup-chip" disabled={uploading||cropping} onClick={()=>chooseLibraryTitle(item.title,item.category)}>{item.title}</button>)}
    <button type="button" className="secondary-action" disabled={uploading||cropping} onClick={chooseCustomTitle}>Type a custom title</button>
   </div>
   <label>Category<select required aria-label="Service category" value={form.category} disabled={!form.name||uploading||cropping} onChange={event=>{const value=event.target.value;setError('');setForm(previous=>({...previous,category:value,description:'',clinicServiceApproved:false,clinicPriceVerified:false,clinicPublicationStatus:'draft',clinicFeeStatus:'unverified'}));}}><option value="">Select category</option>{relatedCategories.map(item=><option key={item} value={item}>{item}{item===recommendedCategory?' (Recommended)':''}</option>)}</select><small>Choose from your selected template’s categories. The recommended category is selected automatically; you can change it.</small></label>
   {form.name?<>
     <ServiceSetupFields templateId={activeTemplateId} values={setupValues} suggestedBadges={suggestions?.badges||[]} suggestedOfferType={suggestions?.offerType||'none'} suggestedTerms={suggestions?.terms||''} suggestedDescription={suggestions?.description||''} needsConfirmation={confirmationLabels} edited={setupEdited} disabled={uploading||cropping} onToggleBadge={toggleBadge} onOfferType={changeOfferType} onOfferDetails={changeOfferDetails} onTerms={changeTerms} onUseSuggestedTerms={useSuggestedTerms} onUseSuggestedDescription={useSuggestedDescription} onRegenerate={regenerateSuggestions} descriptionField={<fieldset className="service-description-choices"><legend>Description · Choose one</legend>{form.name&&form.category?descriptionOptions.map((option,index)=><label key={option.label} className="service-description-choice"><input type="radio" name="new-service-description" required value={option.text} checked={form.description===option.text} onChange={()=>patch('description',option.text)}/><span><strong>{index+1}. {option.label}</strong><span>{option.text}</span></span></label>):<small>Select a service to see three ready descriptions.</small>}{suggestions?.description&&<div className="service-setup-template-description"><strong>Template {templateSetupMeta.templateNumber} suggestion</strong><p>{suggestions.description}</p><button type="button" className="secondary-action" aria-pressed={form.description===suggestions.description} onClick={useSuggestedDescription}>{form.description===suggestions.description?'Selected':'Use template description'}</button></div>}</fieldset>}/>
   </>:<small>Select a title to load this template’s badges, offer types, description and Terms &amp; Conditions.</small>}
  </>:<>
   {templateNotice&&<p className="service-editor-notice" role="status">{templateNotice}</p>}
   <label>Service name<input required maxLength={160} list="business-service-titles" value={form.name} onChange={event=>patch('name',event.target.value)}/><small>{templateDisplayName(activeTemplateId)} suggestions are listed in the dropdown; you can also type your own title. Existing names are never renamed automatically.</small><datalist id="business-service-titles">{templateTitleSuggestions(activeTemplateId).map(item=><option key={`${item.title}|${item.category}`} value={item.title}>{item.category}</option>)}</datalist></label>
   <label>Category<input required maxLength={100} list="business-service-categories" value={form.category} onChange={event=>patch('category',event.target.value)}/><small>Choose a suggestion or type your own category.</small><datalist id="business-service-categories">{categories.map(item=><option key={item} value={item}/>)}</datalist></label>
   <ServiceSetupFields templateId={activeTemplateId} values={setupValues} suggestedBadges={suggestions?.badges||[]} suggestedOfferType={suggestions?.offerType||'none'} suggestedTerms={suggestions?.terms||''} suggestedDescription={suggestions?.description||''} needsConfirmation={confirmationLabels} edited={setupEdited} disabled={uploading||cropping} onToggleBadge={toggleBadge} onOfferType={changeOfferType} onOfferDetails={changeOfferDetails} onTerms={changeTerms} onUseSuggestedTerms={useSuggestedTerms} onUseSuggestedDescription={useSuggestedDescription} onRegenerate={regenerateSuggestions} descriptionField={<><label>Service description<textarea rows={4} maxLength={2000} value={form.description} onChange={event=>patch('description',event.target.value)}/></label><ServiceDescriptionSuggestions name={form.name} category={form.category} value={form.description} onSelect={text=>patch('description',text)}/></>}/>
  </>}
<div className="service-editor-form-row"><label>Price (INR ₹){profile?.businessType==='skincare_clinic'&&form.clinicDemoData?' · demonstration value':''}<input type="number" required={profile?.businessType!=='skincare_clinic'||form.clinicFeeStatus==='verified'} min={0} max={10000000} step="0.01" value={form.price} onChange={event=>patch('price',event.target.value)}/></label><label>Duration (minutes)<input type="number" required min={1} max={720} step="1" value={form.duration} onChange={event=>patch('duration',event.target.value)}/></label></div>{branchOptions.length>0&&<fieldset className="service-editor-confirmation"><legend>Branch availability</legend><p>Choose where customers can book this service. Existing services with no branch selection remain available at every branch.</p>
 <label><input type="checkbox" checked={form.branchIds.length===0} onChange={()=>patch('branchIds',[])}/> Available at all active branches</label>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">{branchOptions.map(item=><label key={item.id}><input type="checkbox" checked={form.branchIds.length===0||form.branchIds.includes(item.id)} onChange={event=>{const selected=new Set(form.branchIds.length?form.branchIds:branchOptions.map(branch=>branch.id));if(event.target.checked)selected.add(item.id);else selected.delete(item.id);if(!selected.size){setError('A service must be offered at at least one branch.');return;}patch('branchIds',selected.size===branchOptions.length?[]:Array.from(selected));}}/> {item.name}{item.city?' · '+item.city:''}</label>)}</div>
 </fieldset>}{profile?.businessType==='skincare_clinic'&&<fieldset className="service-editor-confirmation"><legend>Clinic review and publication</legend><p>Template examples can be edited and saved now. Set service verification, website availability and fee verification independently before publishing; demonstration prices never enable booking or checkout.</p><label>Service verification<select aria-label="Service verification" value={form.clinicServiceApproved?'verified':'unverified'} onChange={e=>setForm(previous=>({...previous,clinicServiceApproved:e.target.value==='verified',...(e.target.value!=='verified'?{clinicPublicationStatus:'draft' as const}:{})}))}><option value="unverified">Unverified</option><option value="verified">Verified</option></select></label><label>Website availability / publication<select aria-label="Publication status" value={form.clinicPublicationStatus} onChange={e=>patch('clinicPublicationStatus',e.target.value as ServiceForm['clinicPublicationStatus'])}><option value="draft">Draft</option><option value="published" disabled={!form.clinicServiceApproved}>Published</option><option value="unpublished">Unpublished</option></select></label><label>Fee verification<select aria-label="Fee verification" value={form.clinicFeeStatus} onChange={e=>{const status=e.target.value as ServiceForm['clinicFeeStatus'];setFeeTouched(true);setForm(previous=>({...previous,clinicFeeStatus:status,clinicPriceVerified:status==='verified',...(status==='on_request'?{price:''}:{})}));}}><option value="unverified">Unverified</option><option value="verified">Verified fixed fee</option><option value="on_request">Price on request</option></select></label><small>Changing the fee or service details requires reconfirmation. A blank fee is not a free service. Saves use the existing workspace sync; the database migration is required before saving blank fees.</small>{editing&&services.find(s=>s.id===editing)?.clinicServiceVerifiedAt&&<small>Service verified by {services.find(s=>s.id===editing)?.clinicServiceVerifiedBy} on {services.find(s=>s.id===editing)?.clinicServiceVerifiedAt}</small>}{editing&&services.find(s=>s.id===editing)?.clinicFeeVerifiedAt&&<small>Fee verified by {services.find(s=>s.id===editing)?.clinicFeeVerifiedBy} on {services.find(s=>s.id===editing)?.clinicFeeVerifiedAt}</small>}</fieldset>}<fieldset className="service-editor-photo"><legend>Service / package image</legend><ServiceImageTemplates key={`${form.name}|${form.category}|${form.description}`} name={form.name} category={form.category} description={form.description} type={profile?.businessType||'hair_salon'} enabled={!!(form.name&&form.category&&form.description.trim())} disabled={uploading||cropping} selected={selectedImageTemplate} onBusyChange={setUploading} onChoose={photo=>{setSelectedImageTemplate(photo.imageUrl);setForm(previous=>({...previous,...photo,...(profile?.businessType==='skincare_clinic'?{clinicServiceApproved:false,clinicPublicationStatus:'draft' as const}:{})}));}}/>{form.imageUrl&&<div className="service-editor-image"><img src={form.imageUrl} alt="Service photo preview" width={600} height={400}/></div>}<div className="service-editor-actions">{form.imageUrl&&<button type="button" className="secondary-action" disabled={uploading||cropping} onClick={()=>setCropping(true)}>Crop &amp; Adjust</button>}<label className="service-editor-upload"><Camera size={18}/>{uploading?'Resizing & uploading…':form.imageUrl?'Replace photo':'Upload photo'}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Upload service image" disabled={uploading||cropping} onChange={event=>{void upload(event.target.files?.[0]);event.target.value='';}}/></label>{form.imageUrl&&<button type="button" className="service-remove" disabled={uploading||cropping} onClick={()=>{setSelectedImageTemplate('');setForm(previous=>({...previous,imageUrl:'',imagePath:'',...(profile?.businessType==='skincare_clinic'?{clinicServiceApproved:false,clinicPublicationStatus:'draft' as const}:{})}));}}>Remove photo</button>}</div>{cropping&&form.imageUrl&&<ServiceImageCropper src={form.imageUrl} onApply={file=>upload(file)} onCancel={()=>setCropping(false)}/>}<label>Image URL<input type="url" placeholder="https://…" value={photoUrl} disabled={uploading||cropping} onChange={e=>setPhotoUrl(e.target.value)}/></label><button type="button" className="secondary-action" disabled={uploading||cropping||!photoUrl.trim()} onClick={()=>void upload(undefined,photoUrl.trim())}>Import &amp; replace from URL</button><small>JPG, PNG or WebP · Up to 20 MB · Auto resize · 3:2 card frame. URL images are copied to your salon storage. If the host blocks import, download the image and upload it instead. Removing a custom photo restores category photography.</small>{uploading&&<p role="status">Optimizing and uploading your photo…</p>}</fieldset><label className="service-editor-check"><input type="checkbox" checked={form.popular} onChange={event=>patch('popular',event.target.checked)}/>Feature this service</label><label className="service-editor-check"><input type="checkbox" checked={form.showDuration} onChange={event=>patch('showDuration',event.target.checked)}/>Show duration on website</label>{error&&<p role="alert" className="service-editor-error">{error}</p>}<footer><button type="button" className="secondary-action" onClick={()=>close()}>Cancel</button><button type="submit" data-testid="service-dialog-submit" className="primary-action" disabled={uploading||cropping}>{editing?'Save changes':'Add to service menu'}</button></footer></form></section></div>}
 </section>;
}
