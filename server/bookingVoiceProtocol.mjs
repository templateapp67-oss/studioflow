// Dedicated booking call state. The owner capability is never passed to Dograh.
export const BOOKING_VOICE_TTL = 35_000;
export const BOOKING_VOICE_MAX = 30 * 60_000;
const kinds = new Set(['salon','branch','add_service','remove_service','staff','date','slot','next','back']);
const stages = new Set(['directory','services','slots','review','private','loading']);
const validIds = /^[a-f0-9]{64}$/;
const object = x => x && typeof x === 'object' && !Array.isArray(x);
export const capability = x => typeof x === 'string' && validIds.test(x);
const shortText = (x,max) => typeof x === 'string' && x.length > 0 && x.length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(x);
const only = (x,keys) => Object.keys(x).every(k=>keys.includes(k));
const allowedKinds = {
 directory:['salon'],services:['branch','add_service','remove_service','next'],
 slots:['staff','date','slot','next','back'],review:[],private:[],loading:[]
};
export function parseBookingVoiceView(v) {
 if(!object(v)||!only(v,['stage','salon','status','options','selectedServices','location'])||!stages.has(v.stage)||
  !Array.isArray(v.options)||v.options.length>100||!shortText(v.status,160))return null;
 if(v.salon!==undefined&&!shortText(v.salon,100))return null;
 if(v.selectedServices!==undefined&&(!Array.isArray(v.selectedServices)||v.selectedServices.length>10||!v.selectedServices.every(x=>shortText(x,100))))return null;
 if(v.location!==undefined&&!shortText(v.location,100))return null;
 if(['private','review','loading'].includes(v.stage)&&(v.options.length||v.salon!==undefined||v.selectedServices!==undefined||v.location!==undefined))return null;
 const seen=new Set();
 const options=[];
 for(const o of v.options){
  if(!object(o)||!only(o,['id','kind','label','selected','price'])||typeof o.id!=='string'||!/^o[0-9a-z]{1,8}$/.test(o.id)||
    seen.has(o.id)||!kinds.has(o.kind)||!allowedKinds[v.stage].includes(o.kind)||!shortText(o.label,160)||
    (o.selected!==undefined&&typeof o.selected!=='boolean')||
    (o.price!==undefined&&(o.kind!=='add_service'&&o.kind!=='remove_service'||!Number.isFinite(o.price)||o.price<0||o.price>10_000_000)))return null;
  seen.add(o.id);options.push({...o});
 }
 return {stage:v.stage,status:v.status,...(v.salon===undefined?{}:{salon:v.salon}),...(v.selectedServices===undefined?{}:{selectedServices:v.selectedServices}),...(v.location===undefined?{}:{location:v.location}),options};
}
const rejected=(previous,code='unavailable')=>({next:previous,result:{ok:false,code}});
export function transitionBookingVoice(previous,op,now){
 if(!object(op)||!Number.isFinite(now))return rejected(previous,'invalid_request');
 if(op.kind==='start'){
  if(previous||!capability(op.owner))return rejected(previous);
  const view=parseBookingVoiceView(op.view);
  if(!view)return rejected(previous,'invalid_view');
  return {next:{owner:op.owner,created:now,expires:now+BOOKING_VOICE_TTL,revision:1,view,pending:null,closed:false},result:{ok:true,revision:1}};
 }
 if(!previous||previous.closed||previous.expires<=now||now>=previous.created+BOOKING_VOICE_MAX)return rejected(previous);
 if(op.kind==='read')return {next:previous,result:{ok:true,revision:previous.revision,view:previous.view,pending:!!previous.pending}};
 if(op.kind==='select'){
  if(op.revision!==previous.revision||!previous.view.options.some(o=>o.id===op.option)||previous.pending)return rejected(previous,'refresh_view');
  return {next:{...previous,pending:{revision:op.revision,option:op.option}},result:{ok:true,queued:true,notice:'Selection requested, not yet applied. Read the current view again before claiming it changed.'}};
 }
 if(!capability(op.owner)||op.owner!==previous.owner)return rejected(previous);
 if(op.kind==='close')return {next:{...previous,closed:true,view:null,pending:null,expires:now},result:{ok:true}};
 if(op.kind==='sync'){
  const view=parseBookingVoiceView(op.view);
  if(!view)return rejected(previous,'invalid_view');
  const changed=JSON.stringify(view)!==JSON.stringify(previous.view);
  const revision=changed?previous.revision+1:previous.revision;
  const action=changed?null:previous.pending;
  return {next:{...previous,revision,view,pending:null,expires:Math.min(now+BOOKING_VOICE_TTL,previous.created+BOOKING_VOICE_MAX)},result:{ok:true,revision,action}};
 }
 return rejected(previous,'invalid_request');
}

