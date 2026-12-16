import React from 'react';import {create,act} from 'react-test-renderer';import assert from 'node:assert/strict';
import {WEBSITE_EDIT_STEPS as steps,OWNER_BUSINESS_TOOLS as tools,ownerModule,adjacentOwnerStep} from '../src/lib/ownerNavigation';
import {OwnerWorkspace} from '../src/components/OwnerWorkspace';
import {INITIAL_SALON_PROFILE} from '../src/mockData';import {DEFAULT_EXTRAS} from '../src/lib/workspaceDefaults';import {DEFAULT_LOYALTY_CONFIG} from '../src/loyaltyData';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
assert.equal(new Set(steps.map(s=>s.id)).size,18);assert.equal(steps[0].id,2);assert.ok(steps.some(s=>s.id===31&&s.label==='SEO & Social Metadata'),'SEO is a distinct guided step');assert.equal(steps.at(-1)?.id,13);
assert.equal(steps.some(s=>tools.some(t=>Number(t.id)===Number(s.id))),false);
for(let i=0;i<steps.length;i++){assert.equal(adjacentOwnerStep(steps[i].id,-1),steps[i-1]?.id??null);assert.equal(adjacentOwnerStep(steps[i].id,1),steps[i+1]?.id??null);assert.equal(ownerModule(String(steps[i].id)),steps[i].id);}
assert.equal(ownerModule('35'),35,'Payroll owns module 35');assert.equal(ownerModule('38'),38,'Subscription & billing has a stable CRM route');
assert.equal(ownerModule('14'),13);assert.equal(ownerModule('15'),6);assert.equal(ownerModule('17'),4);assert.equal(ownerModule('19'),16);assert.equal(ownerModule('bad'),2);assert.equal(ownerModule(null),2);assert.equal(adjacentOwnerStep(20,1),null);
let writes=0,preview=0,publishes=0;const listeners=new Map<string,Set<any>>();
(globalThis as any).location={href:'https://studio.test/?module=2&keep=value',search:'?module=2&keep=value'};
(globalThis as any).history={pushState:(_a:any,_b:any,url:URL)=>{location.href=url.href;location.search=url.search;}};
(globalThis as any).window={
 addEventListener:(n:string,f:any)=>{if(!listeners.has(n))listeners.set(n,new Set());listeners.get(n)!.add(f);},
 removeEventListener:(n:string,f:any)=>{listeners.get(n)?.delete(f);if(!listeners.get(n)?.size)listeners.delete(n);},
 setTimeout,
};
const dispatch=(name:string)=>{for(const listener of [...(listeners.get(name)||[])])listener();};
const update=()=>{writes++;};let ui:any;
const props={profile:INITIAL_SALON_PROFILE,setProfile:update,services:[],setServices:update,stylists:[],setStylists:update,appointments:[],clients:[],setClients:update,loyaltyConfig:DEFAULT_LOYALTY_CONFIG,setLoyaltyConfig:update,extras:DEFAULT_EXTRAS,setExtras:update,published:null,onPublish:async()=>{publishes++;},sessionEmail:'owner@example.com',templates:[],onOpenPreview:()=>{preview++;},onOpenDashboard:()=>{},onOpenWizard:()=>{}};
await act(async()=>{ui=create(<OwnerWorkspace {...props}/>,{createNodeMock:()=>({focus(){},scrollIntoView(){}})});});
const title=()=>ui.root.findByType('h1').children.join('');const byText=(text:string)=>ui.root.findAllByType('button').find((n:any)=>n.children.join('')===text);
assert.equal(title(),'Business details');const nav=ui.root.findByProps({'aria-label':'Website editing steps'});assert.equal(nav.findAllByType('li').length,18);assert.deepEqual(nav.findAll((n:any)=>typeof n.props['data-step-number']==='number').map((n:any)=>String(n.props['data-step-number'])),Array.from({length:18},(_,i)=>String(i+1)));
assert.equal(byText('← Previous step').props.disabled,true);
await act(async()=>byText('Next: Choose template →').props.onClick());assert.equal(title(),'Choose template');assert.equal(new URL(location.href).searchParams.get('module'),'9');assert.equal(new URL(location.href).searchParams.get('keep'),'value');
await act(async()=>byText('← Previous step').props.onClick());assert.equal(title(),'Business details');
const select=ui.root.findByProps({'aria-label':'Choose a section'});await act(async()=>select.props.onChange({target:{value:'27'}}));assert.equal(title(),'About our studio');assert.equal(ui.root.findAllByProps({'aria-label':'Edit About our studio'}).length,1);
await act(async()=>select.props.onChange({target:{value:'11'}}));await act(async()=>byText('Edit About').props.onClick());assert.equal(title(),'About our studio');
location.search='?module=12';await act(async()=>dispatch('popstate'));assert.equal(title(),'Preview website');await act(async()=>byText('Open interactive preview').props.onClick());assert.equal(preview,1);
await act(async()=>select.props.onChange({target:{value:'14'}}));assert.equal(title(),'Publish & live website');assert.equal(ui.root.findAllByProps({'aria-label':'Publish and share website'}).length,1);assert.equal(byText('Back to step 1').props.disabled,undefined);
const payrollOption=select.findAllByType('option').find((option:any)=>String(option.props.value)==='35');
assert.equal(payrollOption?.children.join(''),'Staff Commission & Payroll');
assert.equal(tools.some(tool=>String(tool.label)==='Subscription & billing'),true,'Subscription billing is permanently accessible from owner navigation');
location.search='?module=35';await act(async()=>dispatch('popstate'));assert.equal(title(),'Staff Commission & Payroll');
assert.equal(writes,0,'Navigation must not change profile, services or rewards');assert.equal(publishes,0,'Next must not publish');
await act(async()=>ui.unmount());assert.equal(listeners.has('popstate'),false);console.log('PASS: sequential 1–18, aliases, previous/next, mobile selector, URL preservation, Back handling, About routing and no save/publish side effects.');
