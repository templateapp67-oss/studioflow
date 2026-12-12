import React from 'react';
import {act,create} from 'react-test-renderer';
import assert from 'node:assert/strict';
import {OwnerWorkspace} from '../src/components/OwnerWorkspace';
import {CATEGORY_TEMPLATES} from '../src/categoryTemplates';
import {INITIAL_SALON_PROFILE} from '../src/mockData';
import {DEFAULT_EXTRAS} from '../src/lib/workspaceDefaults';
import {applyTemplateDesign} from '../src/lib/templateSelection';
import {canAccessModule, STAFF_ACCESS_ROLES} from '../src/lib/staffPermissions';
import {ownerModule,OWNER_BUSINESS_TOOLS,EXPENSES_MODULE,SALON_COMMERCE_MODULE} from '../src/lib/ownerNavigation';
assert.equal(new Set(OWNER_BUSINESS_TOOLS.map(({id})=>id)).size,OWNER_BUSINESS_TOOLS.length,'Owner business tool IDs must be unique.');
assert.equal(ownerModule('36'),36,'The established AI Phone Receptionist route keeps module 36.');
assert.equal(ownerModule('37'),37,'Manual Staff Attendance uses its own module ID.');
assert.equal(canAccessModule('owner',36),true);
assert.equal(canAccessModule('owner',37),true);
for(const role of STAFF_ACCESS_ROLES){
 assert.equal(canAccessModule(role,36),false,`AI Phone Receptionist must remain owner-only: ${role}`);
 assert.equal(canAccessModule(role,37),false,`Staff Attendance must remain owner-only: ${role}`);
 assert.equal(canAccessModule(role,EXPENSES_MODULE),false,`Expenses must remain owner-only: ${role}`);
 assert.equal(canAccessModule(role,SALON_COMMERCE_MODULE),false,`Salon commerce must remain owner-only: ${role}`);
}
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
(globalThis as any).location={search:'',href:'https://owner.test/',origin:'https://owner.test'};
(globalThis as any).history={pushState(){},replaceState(){}};
(globalThis as any).window={setTimeout:()=>0,addEventListener(){},removeEventListener(){}};
const text=(node:any):string=>typeof node==='string'?node:(node?.children||[]).map(text).join(' ');
for(const template of Object.values(CATEGORY_TEMPLATES)){
 let view:any;const profile=applyTemplateDesign(INITIAL_SALON_PROFILE,template);
 const props={profile,setProfile:()=>{},services:template.services,setServices:()=>{},stylists:template.stylists,setStylists:()=>{},appointments:[],extras:DEFAULT_EXTRAS,setExtras:()=>{},published:null,onPublish:async()=>{},sessionEmail:'owner@example.com',templates:Object.values(CATEGORY_TEMPLATES),onOpenPreview:()=>{},onOpenDashboard:()=>{},onOpenWizard:()=>{}};
 await act(async()=>{view=create(<OwnerWorkspace {...props}/>)});
 const steps=view.root.findByProps({'aria-label':'Website editing steps'}).findAllByType('button');
 const tools=view.root.findByProps({'aria-label':'Business tools'}).findAllByType('button');
 const isAura = template.id === 'unisex_salon';
 // This accountless fixture has no verified plan, so expenses are hidden.
 const expectedTools = isAura ? 16 : 15;
 const buttons=[...steps,...tools];assert.equal(steps.length,18,template.id);assert.equal(tools.length,expectedTools,template.id);assert.equal(buttons.length,18+expectedTools,template.id);assert.ok(tools.some((b:any)=>b.props.title==='Branches & inventory'),template.id);
 assert.ok(tools.some((b:any)=>b.props.title==='WhatsApp Booking & Payments'),template.id);
 assert.ok(tools.some((b:any)=>b.props.title==='Staff Attendance'),template.id);
 assert.ok(tools.some((b:any)=>b.props.title==='Salon credit & memberships'),template.id);
 assert.equal(tools.some((b:any)=>b.props.title==='Expense management'),false,template.id);
 assert.ok(tools.some((b:any)=>b.props.title==='Staff Commission & Payroll'),template.id);
 assert.equal(tools.filter((b:any)=>b.props.title==='AI Phone Receptionist').length,1,template.id);
 assert.equal(tools.some((b:any)=>b.props.title==='My Plan & Billing'),false,template.id);
 assert.equal(tools.some((b:any)=>b.props.title==='Template 03 Content Management'),isAura,template.id);
 assert.ok(buttons.every((b:any)=>typeof b.props.onClick==='function'));
 await act(async()=>buttons.find((b:any)=>b.props.title==='3. Logo, colours & hero').props.onClick());
 assert.ok(text(view.toJSON()).includes('Hero Banner Cover Image'),template.id);
 await act(async()=>buttons.find((b:any)=>b.props.title==='Platform branding').props.onClick());
 assert.ok(text(view.toJSON()).includes('Branding & white-label settings'),template.id);
 await act(async()=>view.unmount());
}
(globalThis as any).location.search='?module=4';
const template=Object.values(CATEGORY_TEMPLATES)[0];let team:any;
await act(async()=>{team=create(<OwnerWorkspace profile={INITIAL_SALON_PROFILE} setProfile={()=>{}} services={template.services} setServices={()=>{}} stylists={template.stylists} setStylists={()=>{}} appointments={[]} extras={DEFAULT_EXTRAS} setExtras={()=>{}} published={null} onPublish={async()=>{}} sessionEmail="owner@example.com" templates={Object.values(CATEGORY_TEMPLATES)} onOpenPreview={()=>{}} onOpenDashboard={()=>{}} onOpenWizard={()=>{}}/>);});
assert.ok(team.root.findAll((n:any)=>n.props['aria-current']==='page').some((n:any)=>n.props.title==='6. Team & specialists'));
await act(async()=>team.unmount());
console.log('PASS: all 14 templates expose 18 guided steps + 15 business tools (16 for Aura) before expense plan verification, including Attendance, Payroll, AI Phone Receptionist and Salon commerce; hero upload controls and branding; owner module link opens Team step 06.');

const { BranchStaffScheduleEditor } = await import('../src/components/BranchStaffScheduleEditor');
const { supabase } = await import('../src/lib/supabase');
const ownerId='owner-with-legacy-location';
const branchId='canonical-location';
const existing={...template.stylists[0],isTemplateSeed:false,branchSchedules:[{branchId:'other-location',schedule:[]}]};
const seed={...template.stylists[1],isTemplateSeed:true};
(supabase as any).from=(table:string)=>{
 assert.equal(table,'branches');
 const query={select:()=>query,eq:(column:string,value:unknown)=>{
   if(column==='site_id')assert.equal(value,ownerId);
   return query;
 },order:()=>query,then:(resolve:any)=>Promise.resolve({data:[{id:branchId,name:'Legacy live location',is_active:true}],error:null}).then(resolve)};
 return query;
};
const legacySeed=CATEGORY_TEMPLATES.tattoo_studio.stylists[0];
let saved=[existing,seed,{...legacySeed}];
let editor:any;
await act(async()=>{editor=create(<BranchStaffScheduleEditor ownerId={ownerId} stylists={saved} setStylists={(update:any)=>{saved=update(saved);}}/>);});
assert.ok(text(editor.toJSON()).includes('Legacy live location'));
assert.equal(editor.root.findAllByType('option').some((option:any)=>[seed.id,legacySeed.id].includes(option.props.value)),false);
const monday=editor.root.findAllByType('input').find((input:any)=>input.props.type==='checkbox');
await act(async()=>monday.props.onChange({target:{checked:true}}));
const submit=()=>editor.root.findByType('form');
assert.ok(editor.root.findByProps({type:'submit'}).props.disabled,'Times require explicit entry');
await act(async()=>{
 editor.root.findByProps({'aria-label':'Monday start'}).props.onChange({target:{value:'10:00'}});
 editor.root.findByProps({'aria-label':'Monday end'}).props.onChange({target:{value:'18:00'}});
});
assert.equal(saved[0],existing,'Nothing is written before owner submits');
await act(async()=>submit().props.onSubmit({preventDefault(){}}));
assert.deepEqual(saved[0].branchSchedules?.[1].schedule[0],{day:'Monday',enabled:true,fromTime:'10:00',toTime:'18:00'});
assert.equal(saved[0].branchSchedules?.[1].branchId,branchId);
assert.deepEqual(saved[0].branchSchedules?.[0],existing.branchSchedules[0]);
assert.equal(saved[1],seed);
assert.deepEqual(saved[2],legacySeed);
await act(async()=>editor.unmount());
console.log('PASS: owner can save an explicit schedule against a legacy location’s canonical ID without changing other locations or demo staff.');
