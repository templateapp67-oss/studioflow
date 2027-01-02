import { CONTROL_LABELS, MAX_VISUAL_CONTROLS, VISUAL_WIDTH, VISUAL_HEIGHT, type VisualLayout } from './visualGuide';
import { fieldId, placeholderId, SECTIONS, type BuilderContext } from './builderFieldGuide';
const PRIVATE = /password|passcode|otp|secret|token|credential|api.?key|pin\b|payment|bank|card|upi|phone|whatsapp|email|contact/i;
// These explicit first-party public contact fields expose only a presence bit.
const PUBLIC_CONTACTS=new Set(['Public business phone','Business WhatsApp for customers','Business email (optional)','Business email','Phone','Your salon WhatsApp number (customers contact you here)']);
const HARD_PRIVATE=/password|passcode|otp|secret|token|credential|api.?key|pin\b|payment|bank|card|upi/i;
const SAFE_TYPES=new Set(['text','number','search','url','date','time','color','file','checkbox','radio','range','button','submit','reset']);
/** Capture only first-party geometry and closed catalog IDs. No raw text, values or pixels. */
export function snapshotBuilder(root:HTMLDivElement, focused?:HTMLElement|null):{layout:VisualLayout; elements:HTMLElement[]; context:BuilderContext} {
 const layout:VisualLayout=[], elements:HTMLElement[]=[];
 const context:BuilderContext={section:0,fields:[],focus:0};
 if(!root.isConnected||root.dataset.khushiBuilder!=='true')return {layout,elements,context};
 const r=root.getBoundingClientRect();
 const left=Math.max(0,r.left),top=Math.max(0,r.top),right=Math.min(window.innerWidth,r.right),bottom=Math.min(window.innerHeight,r.bottom);
 if(right<=left||bottom<=top)return {layout,elements,context};
 for(const heading of root.querySelectorAll<HTMLElement>('h1,h2,h3,h4')){
  if(heading.closest('[data-khushi-private],[hidden],[aria-hidden="true"],[inert]'))continue;
  const box=heading.getBoundingClientRect();
  if(box.top>=bottom||box.right<=left||box.left>=right||window.getComputedStyle(heading).visibility!=='visible'||box.height<1)continue;
  const id=SECTIONS.indexOf(heading.textContent?.trim()||'')+1;
  if(id){context.section=id;if(box.bottom>top)break;}
 }
 for(const el of root.querySelectorAll<HTMLElement>('button,input,select,textarea,label[data-khushi-status],[role="button"],[role="switch"]')){
  if(layout.length>=MAX_VISUAL_CONTROLS)break;
  if(el.closest('[data-khushi-private], [hidden], [aria-hidden="true"], [inert]'))continue;
  const input=el instanceof HTMLInputElement;
  const publicContact=input&&PUBLIC_CONTACTS.has(el.dataset.khushiField||'')&&['text','tel','email'].includes(el.type);
  if(input&&(!(SAFE_TYPES.has(el.type)||publicContact)||el.hasAttribute('autocomplete')))continue;
  const metadata=[el.id,el.getAttribute('name'),el.getAttribute('aria-label'),el.getAttribute('placeholder')].join(' ');
  if(el.closest('[contenteditable="true"]')||(HARD_PRIVATE.test(metadata)||(!publicContact&&PRIVATE.test(metadata))))continue;
  const style=window.getComputedStyle(el);
  if(style.display==='none'||style.visibility!=='visible'||style.opacity==='0')continue;
  const b=el.getBoundingClientRect();
  let l=Math.max(left,b.left),t=Math.max(top,b.top),rr=Math.min(right,b.right),bb=Math.min(bottom,b.bottom);
  for(let parent=el.parentElement;parent&&parent!==root;parent=parent.parentElement){
   const css=window.getComputedStyle(parent), bounds=parent.getBoundingClientRect();
   if(/auto|scroll|hidden|clip/.test(css.overflowX)){l=Math.max(l,bounds.left);rr=Math.min(rr,bounds.right);}
   if(/auto|scroll|hidden|clip/.test(css.overflowY)){t=Math.max(t,bounds.top);bb=Math.min(bb,bounds.bottom);}
  }
  if(rr-l<5||bb-t<5)continue;
  const hit=document.elementFromPoint((l+rr)/2,(t+bb)/2);
  if(hit&&!el.contains(hit))continue;
  // Match static first-party UI strings locally against a closed catalog. No raw label or placeholder is retained.
  const formControl=el instanceof HTMLInputElement||el instanceof HTMLTextAreaElement||el instanceof HTMLSelectElement;
  const labels=formControl?Array.from(el.labels||[]).map(label=>label.querySelector('.field-label')?.textContent||label.textContent):[];
  const candidates=[el.dataset.khushiField,el.dataset.khushiControl,el.getAttribute('aria-label'),...labels,el.previousElementSibling?.tagName==='LABEL'?el.previousElementSibling.textContent:null,el.getAttribute('placeholder'),!formControl?el.textContent:null];
  if(candidates.some(label=>label&&(HARD_PRIVATE.test(label)||(!publicContact&&PRIVATE.test(label)))))continue;
  const id=candidates.map(fieldId).find(Boolean)||0;
  // One bit of status only for known non-sensitive controls. Never copy, log or serialize their value.
  const state=id&&el instanceof HTMLLabelElement&&el.dataset.khushiStatus?(el.dataset.khushiStatus==='empty'?1:el.dataset.khushiStatus==='filled'?2:0):id&&formControl?(el instanceof HTMLInputElement&&['checkbox','radio'].includes(el.type)?(el.checked?2:1):el.value.trim().length?2:1):0;
  const marked=CONTROL_LABELS.findIndex(label=>label===el.dataset.khushiControl);
  const kind=marked>=0?marked:input?(el.type==='file'?4:el.type==='color'?12:el.type==='checkbox'||el.type==='radio'?3:1):el.tagName==='TEXTAREA'?1:el.tagName==='SELECT'?2:el.getAttribute('role')==='switch'?3:0;
  const x=Math.floor((l-left)/(right-left)*VISUAL_WIDTH),y=Math.floor((t-top)/(bottom-top)*VISUAL_HEIGHT);
  const w=Math.min(VISUAL_WIDTH-x,Math.max(1,Math.ceil((rr-left)/(right-left)*VISUAL_WIDTH)-x)),h=Math.min(VISUAL_HEIGHT-y,Math.max(1,Math.ceil((bb-top)/(bottom-top)*VISUAL_HEIGHT)-y));
  layout.push([kind,x,y,w,h,el.matches(':disabled,[aria-disabled="true"]')?1:0]);elements.push(el);context.fields.push([id,state,formControl&&!publicContact?placeholderId(el.getAttribute('placeholder')):0]);if(el===focused)context.focus=layout.length;
 }
 return {layout,elements,context};
}
