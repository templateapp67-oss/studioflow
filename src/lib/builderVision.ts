import { FIELDS, SECTIONS, type BuilderContext } from './builderFieldGuide';
import { CONTROL_LABELS, VISUAL_WIDTH, VISUAL_HEIGHT, type VisualLayout } from './visualGuide';

/** A redacted visual rendering of the visible first-party builder, not a tab/desktop screenshot.
 * Only explicitly approved public design assets may contribute actual image pixels.
 * All free-text values, editable content, external frames and private areas remain excluded. */
import { MAX_DESIGN_FRAME_CHARS, MAX_DESIGN_FRAME_EDGE, stripDesignJpegMetadata } from './designGuideProtocol.js';
const PRIVATE = /password|passcode|otp|secret|token|credential|api.?key|payment|checkout|booking|bank|upi|qr.?code|contact|phone|whatsapp|email|invoice|receipt|customer.?data/i;
const EXCLUDED='[data-khushi-private],[hidden],[aria-hidden="true"],[inert],iframe,video,canvas,svg,object,embed,script,style,[contenteditable="true"],[role="dialog"],[role="alertdialog"],input,textarea,select';
const SAFE_IMAGE=/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i;
type Rect={left:number;top:number;right:number;bottom:number};
type Snapshot={layout:VisualLayout;context:BuilderContext;elements:HTMLElement[]};
type Frame={jpeg:string;images:number;omitted:number};
const clip=(a:Rect,b:Rect):Rect=>({left:Math.max(a.left,b.left),top:Math.max(a.top,b.top),right:Math.min(a.right,b.right),bottom:Math.min(a.bottom,b.bottom)});
const area=(a:Rect)=>Math.max(0,a.right-a.left)*Math.max(0,a.bottom-a.top);
function approvedUrl(value:string,approved:Set<string>):string|null {
 if(!value)return null;
 if(SAFE_IMAGE.test(value))return value.length<=2800000&&approved.has(value)?value:null;
 try{
   const u=new URL(value,window.location.origin);
   if(u.username||u.password||u.search||u.hash)return null;
   // Bundled template artwork is public, first-party and immutable by the form.
   if(u.origin===window.location.origin&&/^\/templates\/[a-z0-9/_-]+\.(?:png|jpe?g|webp|avif)$/i.test(u.pathname))return u.href;
   // Uploaded public media must be explicitly selected for the draft and CORS readable.
   if(!approved.has(u.href))return null;
   if(u.origin===window.location.origin&&/^\/(?:assets|images|uploads|templates)\/[a-z0-9/_.-]+\.(?:png|jpe?g|webp|avif)$/i.test(u.pathname))return u.href;
   if(u.protocol==='https:'&&u.hostname.endsWith('.supabase.co')&&/^\/storage\/v1\/object\/public\/[a-z0-9/_.%-]+$/i.test(u.pathname))return u.href;
 }catch{/* unsupported URL */}
 return null;
}
function privateElement(el:HTMLElement,root:HTMLElement):boolean {
 for(let p:HTMLElement|null=el;p&&p!==root;p=p.parentElement){
  if(p.matches(EXCLUDED)||PRIVATE.test([p.id,p.getAttribute('name'),p.getAttribute('aria-label'),p.getAttribute('alt'),p.getAttribute('data-section'),typeof p.className==='string'?p.className:''].join(' ')))return true;
 }
 return false;
}
function visibleRect(el:HTMLElement,root:HTMLElement,view:Rect):Rect|null {
 const style=getComputedStyle(el);
 if(style.visibility!=='visible'||style.display==='none'||Number(style.opacity)===0)return null;
 let r=clip(el.getBoundingClientRect(),view);
 for(let parent=el.parentElement;parent&&parent!==root;parent=parent.parentElement){
  const css=getComputedStyle(parent);
  if(/auto|scroll|hidden|clip/.test(css.overflowX)||/auto|scroll|hidden|clip/.test(css.overflowY))r=clip(r,parent.getBoundingClientRect());
 }
 if(area(r)<16)return null;
 const hit=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);
 return hit&&(el.contains(hit)||hit===el)?r:null;
}
function loadReadableImage(url:string,signal:AbortSignal):Promise<HTMLImageElement|null>{
 return new Promise(resolve=>{
  if(signal.aborted){resolve(null);return;}
  const img=new Image();let done=false;
  const finish=(value:HTMLImageElement|null)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);img.onload=null;img.onerror=null;if(!value)img.removeAttribute('src');resolve(value);};
  const cancel=()=>finish(null);
  const timer=window.setTimeout(cancel,1200);
  signal.addEventListener('abort',cancel,{once:true});
  img.crossOrigin='anonymous';img.onload=()=>finish(img);img.onerror=cancel;img.src=url;
 });
}
function readable(img:HTMLImageElement):boolean {
 try{const c=document.createElement('canvas');c.width=1;c.height=1;const ctx=c.getContext('2d');if(!ctx||!img.naturalWidth)return false;ctx.drawImage(img,0,0,1,1);ctx.getImageData(0,0,1,1);return true;}catch{return false;}
}
// Read through a function so TypeScript does not retain a stale visibility narrowing across await.
function isDocumentHidden():boolean { return document.visibilityState==='hidden'; }
export async function captureBuilderDesign(root:HTMLDivElement,snapshot:Snapshot|null,media:readonly string[],signal:AbortSignal):Promise<Frame|null>{
 if(signal.aborted||isDocumentHidden()||!root.isConnected||root.dataset.khushiBuilder!=='true'||root.closest('[hidden],[inert]'))return null;
 const view=clip(root.getBoundingClientRect(),{left:0,top:0,right:window.innerWidth,bottom:window.innerHeight});
 if(area(view)<100)return null;
 const initialScrollX=window.scrollX,initialScrollY=window.scrollY;
 const width=view.right-view.left,height=view.bottom-view.top,scale=Math.min(MAX_DESIGN_FRAME_EDGE/width,MAX_DESIGN_FRAME_EDGE/height,1);
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
 const ctx=canvas.getContext('2d');if(!ctx)return null;
 ctx.scale(scale,scale);ctx.translate(-view.left,-view.top);ctx.fillStyle='#ffffff';ctx.fillRect(view.left,view.top,width,height);
 const approved=new Set<string>();
 for(const src of media.slice(0,64)){if(!src)continue;try{approved.add(SAFE_IMAGE.test(src)?src:new URL(src,window.location.origin).href);}catch{/* ignore */}}
 const boxes:{el:HTMLElement;bounds:Rect;image?:string;style:CSSStyleDeclaration}[]=[];
 const nodes=[root,...Array.from(root.querySelectorAll<HTMLElement>('div,section,article,header,main,nav,aside,figure,img,h1,h2,h3,h4,p,label,button,a,span,li'))].slice(0,1800);
 let omitted=0;
 for(const el of nodes){
  if(privateElement(el,root))continue;
  const bounds=visibleRect(el,root,view);if(!bounds)continue;
  const style=getComputedStyle(el);
  let candidate='';
  if(el instanceof HTMLImageElement)candidate=el.currentSrc||el.src;
  else {const match=style.backgroundImage.match(/^url\(["']?(.*?)["']?\)$/);candidate=match?.[1]||'';}
  const image=candidate?approvedUrl(candidate,approved):null;
  if(candidate&&!image)omitted++;
  boxes.push({el,bounds,style,image:image||undefined});
 }
 const urls=[...new Set(boxes.flatMap(b=>b.image?[b.image]:[]))].slice(0,12);
 const loaded=new Map<string,HTMLImageElement>();
 await Promise.all(urls.map(async url=>{const img=await loadReadableImage(url,signal);if(img&&readable(img))loaded.set(url,img);}));
 if(signal.aborted||isDocumentHidden()||!root.isConnected||window.scrollX!==initialScrollX||window.scrollY!==initialScrollY)return null;
 let images=0;
 for(const {el,bounds:r,style,image} of boxes){
  const x=r.left,y=r.top,w=r.right-x,h=r.bottom-y;
  if(!el.isConnected||privateElement(el,root))continue;
  ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
  if(style.backgroundColor!=='rgba(0, 0, 0, 0)'&&style.backgroundColor!=='transparent'){ctx.fillStyle=style.backgroundColor;ctx.fillRect(x,y,w,h);}
  if(parseFloat(style.borderTopWidth)>0){ctx.strokeStyle=style.borderTopColor;ctx.lineWidth=Math.min(3,parseFloat(style.borderTopWidth));ctx.strokeRect(x,y,w,h);}
  if(image){
   const img=loaded.get(image);
   if(img){
    // Draw actual image pixels using the displayed element's fitted size, clipped to its visible bounds.
    const rect=el.getBoundingClientRect(),iw=img.naturalWidth,ih=img.naturalHeight;
    const fit=el instanceof HTMLImageElement?style.objectFit:style.backgroundSize;
    const factor=fit==='contain'?Math.min(rect.width/iw,rect.height/ih):Math.max(rect.width/iw,rect.height/ih);
    const dw=iw*factor,dh=ih*factor;
    if(fit==='fill')ctx.drawImage(img,rect.left,rect.top,rect.width,rect.height);
    else ctx.drawImage(img,rect.left+(rect.width-dw)/2,rect.top+(rect.height-dh)/2,dw,dh);
    images++;
   }else{omitted++;ctx.fillStyle='#dbe3e8';ctx.fillRect(x,y,w,h);}
  }
  // Never render arbitrary DOM text; only fixed section catalog entries. Actual text values are redacted.
  if(/^H[1-4]$/.test(el.tagName)){
   const heading=SECTIONS.find(s=>s===el.textContent?.trim());
   ctx.fillStyle=style.color;ctx.font=style.fontWeight+' '+Math.min(28,Math.max(10,parseFloat(style.fontSize)||14))+'px sans-serif';
   ctx.fillText(heading||'Website heading',x+3,y+Math.min(h-2,Math.max(12,parseFloat(style.fontSize)||14)),Math.max(1,w-6));
  }
  if(el.matches('[role="alert"],[aria-invalid="true"]')){ctx.strokeStyle='#b91c1c';ctx.lineWidth=2;ctx.strokeRect(x,y,w,h);}
  ctx.restore();
 }
 for(let i=0;i<(snapshot?.layout.length||0);i++){
  const [kind,x,y,w,h]=snapshot!.layout[i];
  const r={left:view.left+x/VISUAL_WIDTH*width,top:view.top+y/VISUAL_HEIGHT*height,right:view.left+(x+w)/VISUAL_WIDTH*width,bottom:view.top+(y+h)/VISUAL_HEIGHT*height};
  const label=snapshot!.context.fields[i]?.[0]?FIELDS[snapshot!.context.fields[i][0]-1][0]:CONTROL_LABELS[kind];
  ctx.fillStyle='#e2e8f0';ctx.fillRect(r.left,r.top,r.right-r.left,r.bottom-r.top);ctx.strokeStyle='#64748b';ctx.lineWidth=1;ctx.strokeRect(r.left,r.top,r.right-r.left,r.bottom-r.top);
  ctx.font='12px sans-serif';ctx.fillStyle='#0f172a';ctx.fillText(String(i+1)+' '+label,r.left+3,r.top+Math.min(14,r.bottom-r.top-1),Math.max(1,r.right-r.left-6));
 }
 if(!images&&!boxes.length&&!snapshot?.layout.length)return null;
 try{
   for(const quality of [.76,.58,.38,.24]){
    const jpeg=stripDesignJpegMetadata(canvas.toDataURL('image/jpeg',quality).split(',')[1]||'');
    if(jpeg&&jpeg.length<=MAX_DESIGN_FRAME_CHARS)return {jpeg,images,omitted};
   }
 }catch{/* tainted or unsupported rendering: never send */}
 return null;
}
