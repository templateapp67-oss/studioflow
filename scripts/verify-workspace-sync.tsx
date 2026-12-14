import React,{Suspense} from 'react';import {act,create} from 'react-test-renderer';import assert from 'node:assert/strict';
import {mergeWorkspace,sameWorkspace,workspaceSnapshot} from '../src/lib/workspaceSync';import {Workspace} from '../src/App';import {INITIAL_SALON_PROFILE} from '../src/mockData';import {supabase} from '../src/lib/supabase';
const base={profile:{name:'Salon',phone:'old'},stylists:[{id:'a',avatarUrl:'old.jpg',role:'Stylist'},{id:'b',avatarUrl:'b.jpg',role:'Stylist'}]};
const local=structuredClone(base);local.stylists[0].avatarUrl='new.jpg';const remote=structuredClone(base);remote.profile.phone='new';remote.stylists[1].role='Senior';
let result=mergeWorkspace(base,local,remote);assert.deepEqual(result.conflicts,[]);assert.equal(result.draft.stylists[0].avatarUrl,'new.jpg');assert.equal(result.draft.stylists[1].role,'Senior');assert.equal(result.draft.profile.phone,'new');
const competing=structuredClone(base);competing.stylists[0].avatarUrl='other.jpg';assert.deepEqual(mergeWorkspace(base,local,competing).conflicts,['stylists.a.avatarUrl']);assert.equal(mergeWorkspace(base,local,competing,'remote').draft.stylists[0].avatarUrl,'other.jpg');assert.equal(mergeWorkspace(base,local,competing,'local').draft.stylists[0].avatarUrl,'new.jpg');
const deleted=structuredClone(base);deleted.stylists.shift();assert.ok(mergeWorkspace(base,local,deleted).conflicts.includes('stylists.a'));assert.equal(mergeWorkspace(base,base,deleted).draft.stylists.length,1);assert.ok(sameWorkspace({a:1,b:2},{b:2,a:1}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;const storage=new Map();(globalThis as any).localStorage={getItem:(k:string)=>storage.get(k)||null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)};(globalThis as any).location={search:'?module=4',href:'https://example.test/?module=4'};
(globalThis as any).window=Object.assign(new EventTarget(),{setInterval,clearInterval});
(globalThis as any).document=Object.assign(new EventTarget(),{visibilityState:'visible',documentElement:{style:{setProperty(){}}}});
let cloud=workspaceSnapshot({profile:INITIAL_SALON_PROFILE,stylists:[{id:'a',name:'Stylist A',role:'Stylist',avatarUrl:'https://example.com/old.jpg',specialties:[],rating:4.8,assignedServices:[]}]});let revision=7,saves=0,failNetwork=false,events:any;let inFlight:any=null,finish:any;
const inboxRows:Array<{id:string,title:string,message:string,link:null,read_at:null}>=[];
let inboxInsert:()=>void;
(supabase as any).channel=()=>{const chain:any={on(_event:any,filter:any,cb:any){
  if(filter.table==='studioflow_accounts')events=cb;
  if(filter.table==='in_app_notifications'&&filter.event==='INSERT'){
    assert.equal(filter.filter,'owner_id=eq.workspace-owner');
    inboxInsert=cb;
  }
  return chain;
},subscribe(){return chain}};return chain};(supabase as any).removeChannel=async()=>{};
(supabase as any).from=(table:string)=>{
  if(table==='in_app_notifications'){
    return {select:(_fields:string,options?:{head?:boolean})=>{
      const query={
        eq:()=>query,order:()=>query,limit:()=>query,is:()=>query,
        abortSignal:async()=>({data:options?.head?null:[...inboxRows],count:inboxRows.length,error:null}),
      };
      return query;
    }};
  }
  return {select:()=>({eq:()=>({order:async()=>({data:[],error:null}),maybeSingle:async()=>({data:null,error:null}),single:async()=>({data:{draft:structuredClone(cloud),revision},error:null})})})};
};
(supabase as any).rpc=async(name:string,args:any)=>{assert.equal(name,'studioflow_save_workspace');saves++;if(failNetwork)return {error:{message:'Network failed'}};if(inFlight)await new Promise(r=>finish=r);if(args.p_revision!==revision)return {error:{message:'Workspace changed in another tab. Reload before saving.',code:'P0001'}};cloud=structuredClone(args.p_draft);revision++;return {data:{draft:structuredClone(cloud),revision},error:null}};
const session:any={user:{id:'workspace-owner',email:INITIAL_SALON_PROFILE.email,user_metadata:{}}};let authSession:any=session;(supabase.auth as any).getSession=async()=>({data:{session:authSession},error:null});const account:any={user_id:session.user.id,draft:structuredClone(cloud),revision,identity:{}};let view:any;
await act(async()=>{view=create(<Suspense fallback={null}><Workspace session={session} account={account} templates={[]}/></Suspense>);await new Promise(resolve=>setTimeout(resolve,30));});
assert.ok(view.root.findByProps({'aria-label':'Notifications'}));
inboxRows.push({id:'test-notification',title:'Appointment confirmed',message:'Your appointment is confirmed.',link:null,read_at:null});
await act(async()=>inboxInsert());
assert.ok(view.root.findByProps({'aria-label':'Notifications, 1 unread'}),'owner inbox updates on a Realtime INSERT without reloading');
const owner=()=>view.root.findByType('owner-workspace');const save=()=>view.root.findAllByType('button').find((b:any)=>b.props.children==='Save now');
// Another tab changes contact details while this tab replaces a stylist photo.
cloud={...cloud,profile:{...cloud.profile,phone:'REMOTE PHONE'}};revision++;
await act(async()=>owner().props.setStylists((rows:any[])=>rows.map(s=>({...s,avatarUrl:'https://example.com/new.jpg'}))));await act(async()=>save().props.onClick());
assert.equal(cloud.stylists[0].avatarUrl,'https://example.com/new.jpg');assert.equal(cloud.profile.phone,'REMOTE PHONE');assert.equal(owner().props.profile.phone,'REMOTE PHONE');assert.equal(saves,2);
// Own/out-of-order realtime acknowledgements cannot roll back revisions or photos.
await act(async()=>events({new:{draft:structuredClone(account.draft),revision:account.revision}}));assert.equal(owner().props.stylists[0].avatarUrl,'https://example.com/new.jpg');
// Competing photo edits require a choice, and a choice merges other remote fields too.
cloud={...cloud,profile:{...cloud.profile,city:'REMOTE CITY'},stylists:cloud.stylists.map(s=>({...s,avatarUrl:'https://example.com/other-tab.jpg'}))};revision++;
await act(async()=>owner().props.setStylists((rows:any[])=>rows.map(s=>({...s,avatarUrl:'https://example.com/local-choice.jpg'}))));await act(async()=>save().props.onClick());assert.equal(cloud.stylists[0].avatarUrl,'https://example.com/other-tab.jpg');assert.ok(view.root.findAllByProps({role:'alert'}).some((a:any)=>a.findAllByType('span').some((span:any)=>span.children.join('').includes('same fields'))));
await act(async()=>view.root.findAllByType('button').find((b:any)=>b.props.children==='Keep my edits & merge').props.onClick());assert.equal(cloud.stylists[0].avatarUrl,'https://example.com/local-choice.jpg');assert.equal(cloud.profile.city,'REMOTE CITY');
// Ordinary failures keep edits available for retry.
failNetwork=true;
await act(async()=>owner().props.setStylists((rows:any[])=>rows.map(s=>({...s,role:'Senior'}))));
await act(async()=>save().props.onClick());
assert.equal(cloud.stylists[0].role,'Stylist');
assert.equal(owner().props.stylists[0].role,'Senior');
assert.equal(view.root.findAllByProps({role:'alert'}).length,1);
assert.match(view.root.findByProps({role:'alert'}).findByType('span').children.join(''),/Could not sync/);
assert.ok(storage.has('studioflow_draft_workspace-owner'),'device copy is retained during a failed save');
await act(async()=>view.root.findByProps({'aria-label':'Dismiss notification'}).props.onClick());
await act(async()=>save().props.onClick());
assert.equal(view.root.findAllByProps({role:'alert'}).length,0,'retrying the same failure does not reopen a dismissed notice');
failNetwork=false;
await act(async()=>save().props.onClick());
assert.equal(cloud.stylists[0].role,'Senior');
assert.equal(save(),undefined,'success hides the save button after the backend confirms');
assert.ok(!storage.has('studioflow_draft_workspace-owner'),'confirmed draft is removed from device storage');
// New local edits made during a save remain pending and are included in the next queued save.
inFlight=true;await act(async()=>owner().props.setStylists((rows:any[])=>rows.map(s=>({...s,avatarUrl:'https://example.com/pending.jpg'}))));let saving:any;await act(async()=>{saving=save().props.onClick();await Promise.resolve()});await act(async()=>owner().props.setStylists((rows:any[])=>rows.map(s=>({...s,role:'Lead'}))));inFlight=false;await act(async()=>{finish();await saving});assert.equal(owner().props.stylists[0].role,'Lead');await act(async()=>save().props.onClick());assert.equal(cloud.stylists[0].role,'Lead');assert.equal(cloud.stylists[0].avatarUrl,'https://example.com/pending.jpg');
const savedCount=saves;authSession=null;await act(async()=>owner().props.setStylists((rows:any[])=>rows.map(s=>({...s,role:'Pending local edit'}))));await act(async()=>save().props.onClick());assert.equal(saves,savedCount);assert.equal(owner().props.stylists[0].role,'Pending local edit');assert.equal(cloud.stylists[0].role,'Lead');
await act(async()=>view.unmount());console.log('PASS: automatic photo-save revision retry, separate-field/staff merge, genuine conflict choices, no revision bypass, stale realtime, network retry, in-flight edits, keyed deletions and JSON property order.');
