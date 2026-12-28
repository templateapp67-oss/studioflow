/** Only normalized, numbered control shapes cross the visual-guide boundary. */
export const VISUAL_WIDTH=480, VISUAL_HEIGHT=320, MAX_VISUAL_CONTROLS=24;
export const CONTROL_LABELS=['Button','Text field','Dropdown','Toggle','File chooser','Choose template','Back','Continue / Preview','Tagline','About','Generate tagline','Generate about','Colour picker','Add service','Add staff','Upload logo','Save','Preview','Publish'] as const;
export type VisualControl=[kind:number,x:number,y:number,w:number,h:number,disabled:number];
export type VisualLayout=VisualControl[];
export function parseVisualLayout(raw:unknown):VisualLayout|null {
 if(typeof raw!=='string'||raw.length>1400)return null;
 try {
  const value:unknown=JSON.parse(raw);
  if(!Array.isArray(value)||!value.length||value.length>MAX_VISUAL_CONTROLS)return null;
  if(!value.every(r=>Array.isArray(r)&&r.length===6&&r.every(Number.isInteger)&&r[0]>=0&&r[0]<CONTROL_LABELS.length&&r[1]>=0&&r[2]>=0&&r[3]>=1&&r[4]>=1&&r[1]+r[3]<=VISUAL_WIDTH&&r[2]+r[4]<=VISUAL_HEIGHT&&(r[5]===0||r[5]===1)))return null;
  return value as VisualLayout;
 }catch{return null;}
}
export function validVisualTarget(layout:VisualLayout,target:unknown):target is number {
 return typeof target==='number'&&Number.isInteger(target)&&target>=1&&target<=layout.length&&layout[target-1][5]===0;
}
export function localVisualTarget(layout:VisualLayout,question:string,stage:string):number|null {
 const q=question.toLowerCase();
 const kind=/next|continue|आगे|अगला/.test(q)?7:/back|पीछे/.test(q)?6:/tagline|टैगलाइन/.test(q)?8:/about|परिचय/.test(q)?9:/logo|लोगो/.test(q)?15:/preview|प्रीव्यू/.test(q)?17:/publish|पब्लिश/.test(q)?18:/save|सेव/.test(q)?16:stage==='template'?5:stage==='services'?13:stage==='team'?14:stage==='brand'?15:-1;
 if(kind<0)return null;
 const index=layout.findIndex(r=>r[0]===kind&&r[5]===0);
 return index<0?null:index+1;
}
