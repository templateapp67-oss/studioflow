import { CONTROL_LABELS, MAX_VISUAL_CONTROLS, VISUAL_WIDTH, VISUAL_HEIGHT, type VisualLayout } from './visualGuide';
const SAFE_TYPES=new Set(['text','number','search','url','date','time','color','file','checkbox','radio','range','button','submit','reset']);
/** Capture geometry only, scoped to a first-party builder root. No content, values or pixels. */
export function snapshotBuilder(root:HTMLDivElement):{layout:VisualLayout; elements:HTMLElement[]} {
 const layout:VisualLayout=[], elements:HTMLElement[]=[];
 if(!root.isConnected||root.dataset.khushiBuilder!=='true')return {layout,elements};
 const r=root.getBoundingClientRect();
 const left=r.left,top=r.top,right=r.right,bottom=r.bottom;
 if(right<=left||bottom<=top)return {layout,elements};
 for(const el of root.querySelectorAll<HTMLElement>('button,input,select,textarea,[role="button"],[role="switch"]')){
  if(layout.length>=MAX_VISUAL_CONTROLS)break;
  if(el.closest('[data-khushi-private], [hidden], [aria-hidden="true"], [inert]'))continue;
  const input=el instanceof HTMLInputElement;
  if(input&&(!SAFE_TYPES.has(el.type)||el.hasAttribute('autocomplete')))continue;
  const style=window.getComputedStyle(el);
  if(style.display==='none'||style.visibility!=='visible'||style.opacity==='0')continue;
  const b=el.getBoundingClientRect();
  const l=Math.max(left,b.left),t=Math.max(top,b.top),rr=Math.min(right,b.right),bb=Math.min(bottom,b.bottom);
  if(rr-l<5||bb-t<5)continue;
  // Only hard-coded marker names are recognized; never read a label, placeholder or value.
  const marked=CONTROL_LABELS.findIndex(label=>label===el.dataset.khushiControl);
  const kind=marked>=0?marked:input?(el.type==='file'?4:el.type==='color'?12:el.type==='checkbox'||el.type==='radio'?3:1):el.tagName==='TEXTAREA'?1:el.tagName==='SELECT'?2:el.getAttribute('role')==='switch'?3:0;
  const x=Math.floor((l-left)/(right-left)*VISUAL_WIDTH),y=Math.floor((t-top)/(bottom-top)*VISUAL_HEIGHT);
  const w=Math.min(VISUAL_WIDTH-x,Math.max(1,Math.ceil((rr-left)/(right-left)*VISUAL_WIDTH)-x)),h=Math.min(VISUAL_HEIGHT-y,Math.max(1,Math.ceil((bb-top)/(bottom-top)*VISUAL_HEIGHT)-y));
  layout.push([kind,x,y,w,h,el.matches(':disabled,[aria-disabled="true"]')?1:0]);elements.push(el);
 }
 return {layout,elements};
}
