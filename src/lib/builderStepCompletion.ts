import type {SalonProfile, SalonService, Stylist} from '../types';
import {fieldId, type StepCompletion} from './builderFieldGuide';
import {hasRealPublishingStaff} from './publishing';

type Inputs={profile:SalonProfile;services:SalonService[];stylists:Stylist[];gallery?:readonly string[];candidate?:string};
const present=(v:unknown)=>typeof v==='string'&&v.trim().length>0;
const slug=(v:string)=>/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(v||'');
const email=(v:string)=>!present(v)||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const phone=(v:string)=>{const digits=(v||'').replace(/[\s()+-]/g,'');return /^\d{7,15}$/.test(digits);};

/** Whole-step validation uses the local workspace model, not viewport geometry.
 * Return static public field labels only; never transmit actual input values. */
export function builderStepMissing(mode:'wizard'|'editor',step:number,{profile:p,services,stylists,gallery=[],candidate}:Inputs):string[]{
 const missing:string[]=[];
 const check=(label:string,ok:boolean)=>{if(!ok&&!missing.includes(label))missing.push(label);};
 const serviceCheck=()=>{
  check('Add service',services.length>0);
  check('Service name',services.every(s=>present(s.name)));
  check('Category',services.every(s=>present(s.category)));
  check('Duration (minutes)',services.every(s=>Number.isFinite(s.durationMinutes)&&s.durationMinutes>0));
  // Clinics can truthfully list fees as on request; never force a fabricated price.
  check('Price (INR ₹)',services.every(s=>s.price===null?p.businessType==='skincare_clinic':Number.isFinite(s.price)&&s.price>=0));
 };
 const galleryCheck=()=>check('Photo Gallery',Boolean(gallery.some(present)||p.photoGallery?.some(photo=>present(photo.url))));
 const teamCheck=()=>check('Add staff',hasRealPublishingStaff(stylists));
 const hoursCheck=()=>{
  check('Monday – Friday (except Tuesday)',present(p.workingHoursMonFri));
  check('Tuesday',present(p.workingHoursTue));
  check('Sunday',present(p.workingHoursSun));
 };
 if(mode==='wizard'){
  switch(step){
   case 3:
    check('Salon name',present(candidate??p.businessName));
    check('Upload public profile photo',present(p.ownerPhotoUrl));
    check('Public owner or artist name',present(p.ownerName));
    check('Public business phone',phone(p.phone));
    check('Business WhatsApp for customers',phone(p.whatsapp));
    check('Business email (optional)',email(p.email));
    check('City',present(p.city));
    check('Studio Address',present(p.address));
    check('Business Tagline',present(p.tagline));
    check('Tell customers about your business',present(p.about));
    break;
   case 2: check('Choose template',Boolean(p.serviceCatalogueInitialized)); break;
   case 4: check('Upload Logo (Max 5 MB)',present(p.logoUrl));galleryCheck();break;
   case 5: serviceCheck();break;
   case 12:{
    const branches=(p.branches||[]).filter(b=>b.isActive);
    check('Booking locations',branches.length>0&&branches.every(b=>present(b.name)&&present(b.city)&&present(b.address)));
    check('Location opening hours',branches.length>0&&branches.every(b=>b.operatingHours?.some(h=>h.enabled&&present(h.fromTime)&&present(h.toTime))));
    break;
   }
   case 7: teamCheck();break;
   case 8: hoursCheck();break;
   case 10: check('Website address (3–63 lowercase letters, numbers or hyphens)',slug(p.subdomain));break;
   case 11:
    // Restored drafts may jump directly to review; do not bypass earlier stages.
    for(const id of [3,2,4,5,12,7,8,10])for(const label of builderStepMissing('wizard',id,{profile:p,services,stylists,gallery}))check(label,false);
    break;
  }
 }else{
  switch(step){
   case 2:
    check('Website address (3–63 lowercase letters, numbers or hyphens)',slug(p.subdomain));
    check('Salon name',present(p.businessName));check('Owner name',present(p.ownerName));check('Business email',email(p.email));check('Phone',phone(p.phone));check('Tagline',present(p.tagline));break;
   case 9:check('Choose template',Boolean(p.serviceCatalogueInitialized));break;
   case 10:check('Upload Logo (Max 5 MB)',present(p.logoUrl));check('Hero image',present(p.coverImageUrl));break;
   case 27:check('Tell customers about your business',present(p.about));check('Upload Studio Photo (Max 5 MB)',present(p.ownerPhotoUrl));break;
   case 3:serviceCheck();break;
   case 4:teamCheck();break;
   case 5:galleryCheck();break;
   case 7:check('City',present(p.city));check('Studio Address',present(p.address));hoursCheck();break;
   case 8:check('Your salon WhatsApp number (customers contact you here)',phone(p.whatsapp));break;
   case 11: case 12: case 13:
    // Direct sidebar navigation and restored drafts must not make final review
    // look complete when an earlier required editor field is still missing.
    for(const id of [2,9,10,27,3,4,5,7,8])for(const label of builderStepMissing('editor',id,{profile:p,services,stylists,gallery}))check(label,false);
    break;
  }
 }
 return missing;
}
export function stepCompletion(missing:readonly string[],busy=false):StepCompletion{
 const ids=missing.map(fieldId);
 // Unknown labels must fail closed rather than falsely mark the page complete.
 return {missing:ids.filter(Boolean),busy:busy||ids.some(id=>id===0)};
}
export function completionMessage(missing:readonly string[]):string{
 return missing.length?'Complete or correct these fields before continuing: '+missing.join(', ')+'.':'';
}
