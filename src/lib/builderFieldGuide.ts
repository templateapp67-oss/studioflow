/** Closed vocabulary of first-party builder UI. Only numeric IDs and state flags travel. */
export const FIELDS: readonly (readonly [string,string,string,string])[] = [
  [
    "Salon name",
    "salon name|business name|naam|नाम",
    "Apne salon ka asli naam likhein, jaise Royal Glow Salon.",
    "Enter your salon's actual name, e.g. Royal Glow Salon."
  ],
  [
    "Business Tagline",
    "tagline|टैगलाइन",
    "Ek chhoti line likhein jo aapke salon ki khaasiyat bataye.",
    "Write a short line describing your salon."
  ],
  [
    "Tell customers about your business",
    "about|परिचय|description",
    "Apni services, experience aur speciality ka sachcha parichay likhein.",
    "Describe your services, experience and specialties accurately."
  ],
  [
    "City",
    "city|शहर",
    "Apne salon ka shehar likhein.",
    "Enter your salon's city."
  ],
  [
    "Studio Address",
    "address|पता",
    "Sirf salon ka public business address likhein.",
    "Enter the public business address only."
  ],
  [
    "Custom brand color",
    "color|colour|रंग",
    "Apne brand ka rang choose karein.",
    "Choose your brand colour."
  ],
  [
    "Service name",
    "service name|service ka naam|सेवा",
    "Service ka naam likhein, jaise Haircut.",
    "Enter the service name, e.g. Haircut."
  ],
  [
    "Category",
    "category|कैटेगरी",
    "Service ki sahi category choose karein.",
    "Select the correct service category."
  ],
  [
    "Service description",
    "description|service description",
    "Service mein kya milega, woh likhein.",
    "Describe what the service includes."
  ],
  [
    "Price (INR ₹)",
    "price|rate|कीमत|रेट",
    "Apni verified service ki keemat rupees mein likhein.",
    "Enter your verified service price in rupees."
  ],
  [
    "Duration (minutes)",
    "duration|minute|समय",
    "Service ka duration minutes mein likhein.",
    "Enter the service duration in minutes."
  ],
  [
    "Experience (years)",
    "experience|अनुभव",
    "Staff ka actual experience years mein likhein.",
    "Enter the staff member's actual years of experience."
  ],
  [
    "Photo title",
    "photo title|photo name",
    "Photo ka chhota title likhein.",
    "Enter a short title for the photo."
  ],
  [
    "Location",
    "location|लोकेशन",
    "Sahi salon branch select karein.",
    "Choose the correct salon branch."
  ],
  [
    "Specialist",
    "specialist|staff",
    "Sahi specialist choose karein.",
    "Choose the correct specialist."
  ],
  [
    "Website address (3–63 lowercase letters, numbers or hyphens)",
    "website address|slug|link",
    "Unique website address lowercase letters, numbers ya hyphen mein likhein.",
    "Enter a unique website address using lowercase letters, numbers or hyphens."
  ],
  [
    "Tagline",
    "tagline|टैगलाइन",
    "Salon ki short tagline likhein.",
    "Write a short salon tagline."
  ],
  [
    "Tell customers about your salon, experience and approach to care.",
    "about|परिचय",
    "Salon ka sahi parichay likhein.",
    "Write an accurate salon introduction."
  ],
  [
    "Hero image",
    "hero image|banner",
    "Apni permission wali hero photo select karein.",
    "Select a hero image you have permission to use."
  ],
  [
    "About studio photo",
    "about photo|studio photo",
    "Apni studio photo select karein.",
    "Select your studio photo."
  ],
  [
    "Service category",
    "category|कैटेगरी",
    "Service ki category choose karein.",
    "Choose the service category."
  ],
  [
    "Minimum lead time (hours)",
    "lead time",
    "Booking ke liye minimum notice hours mein set karein.",
    "Set the minimum booking notice in hours."
  ],
  [
    "Upload logo",
    "logo|लोगो",
    "Apna logo upload karein.",
    "Upload your own logo."
  ],
  [
    "Choose template",
    "template|टेम्पलेट",
    "Apne salon ke liye template select karein.",
    "Select a template for your salon."
  ],
  [
    "Back",
    "back|पीछे",
    "Pichhle step par jaane ke liye Back dabayein.",
    "Click Back for the previous step."
  ],
  [
    "Continue / Preview",
    "continue|next|आगे|अगला",
    "Details check karne ke baad Continue ya Preview dabayein.",
    "Check details and click Continue or Preview."
  ],
  [
    "Generate tagline",
    "generate tagline",
    "Tagline suggestion ke liye button dabayein aur result check karein.",
    "Click to suggest a tagline and review the result."
  ],
  [
    "Generate about",
    "generate about",
    "About text ka suggestion banayein aur review karein.",
    "Generate an About suggestion and review it."
  ],
  [
    "Add service",
    "add service",
    "Nayi service add karein aur naam, price aur duration bharein.",
    "Add a service and enter its name, price and duration."
  ],
  [
    "Add staff",
    "add staff",
    "Nayi staff profile create karein.",
    "Create a staff profile."
  ],
  [
    "Save",
    "save|सेव",
    "Details check karke Save dabayein.",
    "Check details and click Save."
  ],
  [
    "Preview",
    "preview|प्रीव्यू",
    "Customer preview check karein.",
    "Review the customer preview."
  ],
  [
    "Publish",
    "publish|पब्लिश",
    "Sab details check karke khud Publish dabayein.",
    "Review all details and click Publish yourself."
  ],
  [
    "Regenerate tagline",
    "regenerate tagline",
    "Tagline ka naya suggestion banayein aur check karein.",
    "Generate and review a new tagline."
  ],
  [
    "Upload service image",
    "service image",
    "Apni service ki permission wali photo upload karein.",
    "Upload a service image you have permission to use."
  ],
  [
    "Upload from your device",
    "upload photo|upload",
    "Apni permission wali photo select karein.",
    "Choose a photo you have permission to use."
  ],
  [
    "Photo Gallery",
    "gallery|गैलरी",
    "Salon ki asli photos add karein.",
    "Add authentic salon photos."
  ],
  [
    "Search your service menu",
    "search service",
    "Service menu mein naam se search karein.",
    "Search the service menu by name."
  ],
  [
    "Service description",
    "service description",
    "Service ka sachcha description likhein.",
    "Enter an accurate service description."
  ]
];
export const SECTIONS: readonly string[] = ["Tell us about your business","Choose a website template","Choose your website aesthetic","Your salon setup is ready to review","Business Services & Custom Service Offerings","Edit staff profile","Edit Stylist Profile","Photo Gallery Manager","Photo Gallery","Gallery categories","Edit gallery photo","Branch locations and hours","Locations & operating hours","Staff branch schedules","Staff availability by location","Edit About our studio","Hero Banner Cover Image","Customize appearance","Operating hours","Business details","Website template","Branding and photos","Services and prices","Booking locations","Team and availability","Social links","Website address","Review","Basic Details"];
export const PLACEHOLDERS=['Service name','Experience in years','Tell customers about your salon, experience and approach to care.','Search your service menu','Bengaluru','560038'] as const;
export function placeholderId(raw:string|null):number {return PLACEHOLDERS.findIndex(p=>p===raw)+1;}
export type BuilderContext = {section:number; fields:[number,number,number][]; focus:number};
export function fieldId(label:string|null|undefined):number {
 return label ? FIELDS.findIndex(f=>f[0].toLowerCase()===label.trim().toLowerCase())+1 : 0;
}
export function parseBuilderContext(raw:unknown,length:number):BuilderContext|null {
 if(typeof raw!=='string'||raw.length>700||length<1||length>24)return null;
 try{
  const v=JSON.parse(raw);
  if(!v||typeof v!=='object'||Object.keys(v).sort().join(',')!=='fields,focus,section'||!Number.isInteger(v.section)||v.section<0||v.section>SECTIONS.length||!Number.isInteger(v.focus)||v.focus<0||v.focus>length||!Array.isArray(v.fields)||v.fields.length!==length)return null;
  if(!v.fields.every((f:unknown)=>Array.isArray(f)&&f.length===3&&f.every(Number.isInteger)&&f[0]>=0&&f[0]<=FIELDS.length&&f[1]>=0&&f[1]<=2&&(f[0]!==0||f[1]===0)&&f[2]>=0&&f[2]<=PLACEHOLDERS.length))return null;
  return v as BuilderContext;
 }catch{return null;}
}
export function isNextGuideQuestion(question:string):boolean {
 return /^(?:next|next step|continue|what next|what should i do next|what do i do now|guide me|ab kya karna hai|ab kya|aage kya|aage kya karein|agla step|अगला|आगे क्या|अब क्या करना है|अब क्या)[?!.।\s]*$/iu.test(question.trim());
}
/** A 'next' command selects a visible empty field, not the last focused box.
 * Navigation is never performed by the assistant; the user reviews and clicks. */
export function nextFieldTarget(context:BuilderContext,enabled:(index:number)=>boolean):number|null {
 const choices=context.fields.flatMap(([id,status],i)=>id&&status===1&&enabled(i+1)?[i+1]:[]);
 if(choices.length)return choices.find(i=>i>context.focus)??choices[0];
 // If no empty fields are visible, suggest a relevant action only if visible.
 for(const label of ['Continue / Preview','Save','Preview','Choose template','Upload logo','Add service','Add staff']){
  const index=context.fields.findIndex(([id],i)=>id===fieldId(label)&&enabled(i+1));
  if(index>=0)return index+1;
 }
 return null;
}
export function fieldTarget(context:BuilderContext,question:string,enabled:(index:number)=>boolean):number|null{
 if(isNextGuideQuestion(question))return nextFieldTarget(context,enabled);
 const q=question.toLowerCase();
 const matches=context.fields.flatMap(([id],i)=>id&&enabled(i+1)&&FIELDS[id-1][1].split('|').some(alias=>q.includes(alias))?[i+1]:[]);
 if(matches.length===1)return matches[0];
 if(context.focus&&context.fields[context.focus-1]?.[0]&&enabled(context.focus)&&(matches.includes(context.focus)||(!matches.length&&/\b(?:this|here|box|field|yahan|yahaan|isme|yeh|ye)\b|यहाँ|यह|इसमें|इस बॉक्स/iu.test(q))))return context.focus;
 return null;
}
export function fieldAnswer(context:BuilderContext,target:number,stageTitle:string,language:'hi'|'en'):string|null {
 const f=context.fields[target-1];if(!f?.[0])return null;
 const [label,,hi,en]=FIELDS[f[0]-1];
 const section=SECTIONS[context.section-1]||stageTitle;
 return language==='hi'? `Abhi aap '${section}' section mein hain. '${label}' par ${hi} ${f[1]===1?'Yeh field abhi khaali hai. ':f[1]===2?'Yeh field bhari hui hai; details check karein. ':''}Phir builder mein agla field ya Continue dekhein.` : `You are in '${section}'. '${label}': ${en} ${f[1]===1?'This field is empty. ':f[1]===2?'This field is filled; review it. ':''}Then move to the next field or Continue.`;
}
