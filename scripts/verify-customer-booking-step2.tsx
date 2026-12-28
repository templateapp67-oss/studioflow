import React from 'react';
import assert from 'node:assert/strict';
import {act,create} from 'react-test-renderer';
import {CustomerBookingFlow} from '../src/components/customer/BookingFlow';
import {supabase} from '../src/lib/supabase';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;

const services=[
  {id:'service-face',name:'Full Face Organic Threading',category:'Skin',price:250,durationMinutes:25},
  {id:'service-brow',name:'Brow Shaping',category:'Beard',price:0,durationMinutes:20},
];
const stylists=[{id:'stylist-1',name:'Asha',role:'Senior Professional',avatarUrl:'',specialties:[],assignedServices:[]}];
const branch={id:'branch-qa',name:'Jaipur Main',city:'Jaipur',address:'QA address',isActive:true};
const salon:any={
  slug:'qa-time-slots',
  content:{
    profile:{businessName:'NEXORA QA Salon',city:'Jaipur',branches:[branch]},
    services,
    stylists,
  },
};

const rpcCalls:any[]=[];
let slotRows:any[]=[{time:'10:30',label:'10:30 AM',available:true,stylistId:'stylist-1'}];
let slotFailure='';
const originalRpc=supabase.rpc;
const originalInvoke=(supabase.functions as any).invoke;

(supabase as any).rpc=async(name:string,args:any)=>{
  rpcCalls.push({name,args});
  if(name==='studioflow_public_branches')return {data:[branch],error:null};
  if(name==='studioflow_branch_specialists')return {data:{published:true,specialistIds:['stylist-1']},error:null};
  if(name==='studioflow_booking_specialists')return {data:{published:true,specialistIds:['stylist-1']},error:null};
  if(name==='studioflow_branch_android_slots'||name==='studioflow_android_slots'){
    if(slotFailure)return {data:null,error:{message:slotFailure}};
    return {data:slotRows,error:null};
  }
  return {data:null,error:null};
};
(supabase.functions as any).invoke=async()=>({data:{webCheckout:{online:true,venue:true,mode:'test'}},error:null});

const tick=()=>new Promise(resolve=>setTimeout(resolve,15));
const treeText=(node:any):string=>{
  if(node==null)return '';
  if(typeof node==='string'||typeof node==='number')return String(node);
  if(Array.isArray(node))return node.map(treeText).join(' ');
  return node.children?node.children.map(treeText).join(' '):'';
};
function allText(ui:any){return treeText(ui.toJSON());}
function button(ui:any,label:string){
  const found=ui.root.findAllByType('button').find((item:any)=>treeText(item).includes(label));
  assert.ok(found,'Expected a visible button containing: '+label);
  return found;
}
async function click(ui:any,label:string){
  const target=button(ui,label);
  await act(async()=>{target.props.onClick();await tick();await tick();});
}
async function mount(initialStylist='any',initialBranchId='branch-qa',initialIds=['service-face','service-brow']){
  let ui:any;
  await act(async()=>{
    ui=create(<CustomerBookingFlow
      salon={salon}
      initialIds={initialIds}
      initialStylist={initialStylist}
      initialBranchId={initialBranchId}
      session={null}
      close={()=>{}}
      onCreated={()=>{}}
      onConfirmed={()=>{}}
    />);
    await tick();await tick();await tick();
  });
  return ui;
}
async function unmount(ui:any){await act(async()=>{ui.unmount();await tick();});}

// Successful branch query: date, professional selector, selected service IDs,
// server-derived duration, and returned slots must all reach the visible modal.
rpcCalls.length=0;slotFailure='';slotRows=[{time:'10:30',label:'10:30 AM',available:true,stylistId:'stylist-1',branchId:'branch-qa'}];
let ui=await mount();
assert.match(allText(ui),/Full Face Organic Threading, Brow Shaping/);
assert.match(allText(ui),/45 min/,'the selected service summary includes the combined duration');
assert.ok(ui.root.findByProps({'aria-label':'Choose appointment date'}),'date choices are mounted inside Step 2');
assert.ok(ui.root.findByProps({'aria-label':'Choose another appointment date'}),'the native date selector is visible and accessible');
assert.ok(button(ui,'Any Available'),'Any available professional remains available as a filter');
assert.ok(button(ui,'10:30 AM'),'the returned time slot is rendered');
assert.ok(button(ui,'Back to Services'),'the Step 2 footer always provides a route back to Services');
assert.equal(ui.root.findAll((node:any)=>node.props.className?.includes?.('cr-time-slot-dialog')).length,1,'the modal has an explicit time-slot layout class');
const branchCall=rpcCalls.find(call=>call.name==='studioflow_branch_android_slots');
assert.ok(branchCall,'selected branch uses the branch-aware slot RPC');
assert.deepEqual(branchCall.args.p_services,['service-face','service-brow']);
assert.equal(branchCall.args.p_slug,'qa-time-slots');
assert.equal(branchCall.args.p_branch,'branch-qa');
assert.equal(branchCall.args.p_stylist,'any');
assert.match(branchCall.args.p_date,/^\d{4}-\d{2}-\d{2}$/);
await click(ui,'10:30 AM');
const continueButton=button(ui,'Continue →');
assert.equal(continueButton.props.disabled,false,'Continue becomes available only after selecting and validating a live slot');
await click(ui,'Back to Services');
assert.match(allText(ui),/Select Services/,'Back to Services renders Step 1, rather than leaving an empty panel');
assert.equal(ui.root.findAllByProps({'aria-label':'Choose appointment date'}).length,0,'the inactive time-slot panel is not left mounted as a hidden blank panel');
await unmount(ui);

// Zero-slot response: clear empty-state copy, date changes, specialist fallback,
// retry and Find next available date must all remain available in the modal.
rpcCalls.length=0;slotRows=[];slotFailure='';
ui=await mount('stylist-1');
assert.match(allText(ui),/No slots available for this date\/stylist/);
assert.ok(button(ui,'Find next available date'));
assert.ok(button(ui,'Use Any available professional'));
assert.ok(button(ui,'Retry availability'));
const dateInput=ui.root.findByProps({'aria-label':'Choose another appointment date'});
const changedDate='2027-01-02';
await act(async()=>{dateInput.props.onChange({target:{value:changedDate}});await tick();await tick();});
const changedDateCall=rpcCalls.filter(call=>call.name==='studioflow_branch_android_slots').at(-1);
assert.equal(changedDateCall.args.p_date,changedDate,'date selection refetches slots for the selected date');
await click(ui,'Use Any available professional');
const anyCall=rpcCalls.filter(call=>call.name==='studioflow_branch_android_slots').at(-1);
assert.equal(anyCall.args.p_stylist,'any','the fallback switches the query to Any Available');
await unmount(ui);

// Failed slot RPC: error, Retry, Any Available and next-date actions must be
// visible together. Retrying after recovery must replace the error with slots.
rpcCalls.length=0;slotRows=[{time:'11:00',label:'11:00 AM',available:true,stylistId:'stylist-1',branchId:'branch-qa'}];slotFailure='Slot RPC temporarily unavailable';
ui=await mount('stylist-1');
assert.match(allText(ui),/Slot RPC temporarily unavailable/);
assert.ok(button(ui,'Retry availability'));
assert.ok(button(ui,'Find next available date'),'next-date search remains visible during an API error');
assert.ok(button(ui,'Use Any available professional'),'professional fallback remains visible during an API error');
slotFailure='';
await click(ui,'Retry availability');
assert.ok(button(ui,'11:00 AM'),'Retry recovers and renders the returned slots');
await unmount(ui);

// A stale professional ID must not leave the slot area in an endless skeleton.
rpcCalls.length=0;slotFailure='';slotRows=[{time:'12:00',label:'12:00 PM',available:true,stylistId:'stylist-1',branchId:'branch-qa'}];
ui=await mount('deleted-stylist-id');
assert.match(allText(ui),/selected professional is no longer available/i);
assert.ok(button(ui,'Use Any available professional'));
assert.equal(ui.root.findAllByProps({'aria-label':'Checking available time slots'}).length,0,'invalid stylist selection never shows an endless loading skeleton');
await click(ui,'Use Any available professional');
assert.ok(button(ui,'12:00 PM'));
await unmount(ui);

(supabase as any).rpc=originalRpc;
(supabase.functions as any).invoke=originalInvoke;
console.log('PASS: customer Step 2 date/stylist/slot UI, branch/service/date RPC arguments, server-derived multi-service duration, live slot selection, empty/error/retry/next-date fallback, stale-professional recovery, and Back to Services.');
