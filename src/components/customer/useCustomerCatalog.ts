import {useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';
import {withTimeout} from '../../lib/asyncDeadline';
import {upgradeBeautyParlourTemplate} from '../../lib/roopMahalReference';
import {upgradeNailStudioTemplate} from '../../lib/pinkyNails';
import {upgradeLashBrowCustomerTemplate} from '../../lib/archFlutter';
import {CATEGORY_TEMPLATES} from '../../categoryTemplates';
import {NEXORA_TEMPLATE_META} from '../../lib/nexoraTemplateCatalogue';
import {isSalon,type Salon,type Service,type Stylist} from './model';
import type {Promotion} from '../../lib/promotionStatus';
import {withTemplateDemos} from './templateDemos';
export type CustomerTemplate={id:string;title:string;shortName:string;tagline:string;coverImageUrl:string;defaultCity?:string;themePreset?:string;subCategories?:string[];services?:Service[];stylists?:Stylist[];demoOffer?:Promotion;
 /** NEXORA platform display name — presentation only, never the salon's own brand. */
 displayName?:string;categoryName?:string;templateNumber?:string;priorityRank?:number;};
const bundledTemplates: CustomerTemplate[] = NEXORA_TEMPLATE_META.map(meta => {
 const template = CATEGORY_TEMPLATES[meta.templateId];
 return {
  id: template.id,
  title: template.title,
  shortName: meta.shortName,
  tagline: template.tagline,
  coverImageUrl: template.coverImageUrl,
  displayName: meta.displayName,
  categoryName: meta.categoryName,
  templateNumber: meta.templateNumber,
  priorityRank: meta.priorityRank,
 };
});

const bundledCatalog = {
 salons: withTemplateDemos([], bundledTemplates),
 templates: bundledTemplates,
};

export function useCustomerCatalog(revision:number){
 const [catalog,setCatalog]=useState(bundledCatalog),[loading,setLoading]=useState(true),[error,setError]=useState('');
 useEffect(()=>{
  let active=true,ticket=0,inFlight=false;
  const load=async()=>{
   if(inFlight)return;
   inFlight=true;const request=++ticket;
   try{
    const {data,error}=await withTimeout(supabase.rpc('studioflow_customer_catalog'),15000,'Loading salons');
    if(!active||request!==ticket)return;
    if(error)throw error;
    if(!data||!Array.isArray(data.salons)||!Array.isArray(data.templates))throw new Error('Invalid catalog');
    const syncedTemplates=data.templates.filter((t:any)=>t&&typeof t.id==='string').map((t:CustomerTemplate)=>upgradeLashBrowCustomerTemplate(upgradeNailStudioTemplate(upgradeBeautyParlourTemplate(t)),CATEGORY_TEMPLATES.lash_brow));
    const validSalons=data.salons.filter(isSalon);
    const baseSalons=withTemplateDemos(validSalons,syncedTemplates);
    setError(validSalons.length!==data.salons.length?'Some salon profiles are unavailable. Please refresh or contact the salon owner.':'');
    setCatalog({salons:baseSalons,templates:syncedTemplates});

    // Keep the existing public catalogue contract unchanged. Fetch only the
    // issuer GSTINs as a separate minimal projection and enrich salons already
    // returned by that catalogue; failure must never block customer discovery.
    void withTimeout(
      supabase.rpc('studioflow_customer_catalog_gstins',{p_slugs:validSalons.map(salon=>salon.slug)},{get:true}),
      5000,
      'Loading salon GST registration details',
    ).then(({data:gstins,error:gstinError})=>{
      if(!active||request!==ticket||gstinError||!gstins||typeof gstins!=='object'||Array.isArray(gstins))return;
      setCatalog(current=>({
        ...current,
        salons:current.salons.map(salon=>{
          const gstin=(gstins as Record<string,unknown>)[salon.slug];
          return typeof gstin==='string'&&gstin.trim()
            ? {...salon,content:{...salon.content,profile:{...salon.content.profile,gstin:gstin.trim().toUpperCase()}}}
            : salon;
        }),
      }));
    }).catch(()=>{/* GSTIN is optional metadata; preserve the working catalogue. */});
    const rawSalons:Salon[]=(data.salons as unknown[]).filter(isSalon);
    const validSalons=[...new Map<string,Salon>(rawSalons.map(s=>[s.slug,s])).values()];
    setError(rawSalons.length!==data.salons.length?'Some salon profiles are unavailable. Please refresh or contact the salon owner.':'');
    setCatalog({salons:withTemplateDemos(validSalons,syncedTemplates),templates:syncedTemplates});
   }catch{
    if(active&&request===ticket){
     setError('Live salon listings are unavailable. You can browse template demos with sample services and prices.');
    }
   }
   finally{inFlight=false;if(active&&request===ticket)setLoading(false);}
  };
  void load();const refresh=()=>{if(!document.hidden)void load()};
  const channel=supabase.channel('customer-live-catalog').on('postgres_changes',{event:'*',schema:'public',table:'studioflow_websites'},refresh).on('postgres_changes',{event:'*',schema:'public',table:'studioflow_templates'},refresh).subscribe();
  const timer=setInterval(refresh,30000);window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
  return()=>{active=false;ticket++;clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);void supabase.removeChannel(channel)};
 },[revision]);return{...catalog,loading,error};
}
