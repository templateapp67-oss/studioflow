import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { homepageVoiceFrame } from '../worker/homepageVoiceFrame.js';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const [source,visualSource,fieldsSource,guideSource,designSource,designProtocol,frameSource,ui,wrapper,headers,bookingSource,bookingRoutes]=await Promise.all([
'server/khushiLiveView.ts','src/lib/visualGuide.ts','src/lib/builderFieldGuide.ts','src/lib/websiteGuide.ts','server/designGuideFrame.ts','src/lib/designGuideProtocol.js','worker/homepageVoiceFrame.js','src/components/LiveDograhBuilder.tsx','src/components/WebsiteScreenGuide.tsx','server/httpSecurityHeadersShared.js','src/lib/bookingVoiceView.ts','server/bookingVoiceView.ts'].map(read));
function moduleInVM(code, bindings={}, env={KHUSHI_DOGRAH_LIVE_ENABLED:'1'}){
 const names=[...code.matchAll(/^export (?:async )?(?:const|function|class)\s+(\w+)/gm)].map(m=>m[1]);
 const cleaned=code.replace(/^import .*;$/gm,'').replace(/^export /gm,'');
 const js=stripTypeScriptTypes(cleaned,{mode:'strip'});
 const context={...bindings,Buffer,JSON,URL,URLSearchParams,createHash,AbortController,setTimeout,clearTimeout,process:{env}};
 vm.createContext(context);vm.runInContext(js+'\nObject.assign(exports,{'+names.join(',')+'});',Object.assign(context,{exports:{}}));
 return context.exports;
}
const visual=moduleInVM(visualSource),fields=moduleInVM(fieldsSource),guide=moduleInVM(guideSource),protocol=moduleInVM(designProtocol),design=moduleInVM(designSource,protocol);
const booking=moduleInVM(bookingSource);
const limiterHits=[];
const live=moduleInVM(source,{...visual,...fields,...guide,...protocol,...design,...booking,asyncHandler:x=>x,rateLimit:({name})=>(_req,res,next)=>{
 limiterHits.push(name);
 if(name==='khushi-live-view-write')return res.status(429).json({error:'fixture write budget exhausted'});
 next();
}});
const fieldId=fields.fieldId('Salon Name');
const view={stage:'business',visual:JSON.stringify([[1,0,0,30,30,0]]),context:JSON.stringify({section:0,fields:[[fieldId,1,0]],focus:1})};
assert.ok(fieldId);
assert.ok(live.parseLiveView(view));
assert.equal(live.parseLiveView({...view,stage:'payment'}),null);
assert.equal(live.parseLiveView({...view,stage:'booking'}),null);
const overview={stage:'workspace',visual:'[]',context:JSON.stringify({section:0,fields:[],focus:0})};
assert.ok(live.parseLiveView(overview));
assert.equal(live.parseLiveView({...view,stage:'workspace'}),null,'never share overview DOM');
assert.equal(live.parseLiveView({...overview,completion:{missing:[],busy:false}}),null,'never share overview status');
assert.equal(live.parseLiveView({...overview,designFrame:'data:image/jpeg;base64,x'}),null,'never share overview images');
const overviewAnswer=live.describeView(overview,'Ab kya karna hai?');
assert.equal(overviewAnswer.section,'Business overview');
assert.match(overviewAnswer.nextAction,/Start website editing · Step 1/);
assert.equal(overviewAnswer.controls.length,0);
assert.equal(overviewAnswer.completionKnown,false);
assert.equal(guide.editorGuideStage(18),undefined,'overview is not an editor capture stage');
assert.match(overviewAnswer.scope,/No business metrics/);
const ownerSource=await read('src/components/OwnerWorkspace.tsx');
assert.match(ownerSource,/active===OWNER_OVERVIEW_MODULE/);
assert.match(ownerSource,/actorRole==='owner' && activeAllowed && \(currentStep\|\|isOverview\) && guideStage/);
assert.match(ownerSource,/visualRoot=\{isOverview\?overviewRoot:visualRoot\}/);
for(const stage of ['payment','booking']){
 const privateView={stage,visual:'[]',context:JSON.stringify({section:0,fields:[],focus:0})};
 assert.ok(live.parseLiveView(privateView));
 assert.equal(live.parseLiveView({...privateView,designFrame:'data:image/jpeg;base64,x'}),null);
 assert.equal(live.describeView(privateView,'What next?').controls.length,0);
 assert.ok(live.describeView(privateView,'What next?').stageAdvice);
}
for(const stage of guide.GUIDE_STAGES){
 const blank={stage,visual:'[]',context:JSON.stringify({section:0,fields:[],focus:0})};
 assert.ok(live.parseLiveView(blank),stage);
 assert.ok(live.describeView(blank,'What next?').stageAdvice,stage);
}
assert.equal(live.parseLiveView({...view,password:'not permitted'}),null);
assert.equal(live.parseLiveView({...view,context:JSON.stringify({section:0,fields:[[fieldId,1,0,'PRIVATE']],focus:1})}),null);
assert.equal(live.parseLiveView({...view,designFrame:'https://example.invalid/image'}),null);
assert.equal(live.liveSessionKey('bad'),null);
assert.notEqual(live.liveSessionKey('a'.repeat(64)),'a'.repeat(64));
const step=(r,op,t)=>live.transitionLiveView(r,op,t);
let state=step(null,{kind:'write',owner:'owner-A',revision:1,view},1000).next;
assert.ok(state);
assert.equal(step(state,{kind:'write',owner:'owner-B',revision:2,view},1100).result.ok,false);
assert.equal(step(state,{kind:'close',owner:'owner-B'},1100).result.ok,false);
assert.equal(step(state,{kind:'read'},1200).result.ok,true);
const next=step(state,{kind:'write',owner:'owner-A',revision:2,view:{...view,stage:'template'}},1300).next;
assert.equal(step(next,{kind:'check',revision:1},1400).result.ok,false);
assert.equal(step(next,{kind:'check',revision:2},1400).result.ok,true);
assert.equal(step(next,{kind:'read'},50000).result.ok,false);
// A delayed durable-object alarm must not let a late heartbeat revive stale consent.
assert.equal(step(next,{kind:'write',owner:'owner-A',revision:3,view},next.expires).result.ok,false);
assert.equal(step(next,{kind:'write',owner:'owner-A',revision:3,view},next.expires+1).result.ok,false);
assert.equal(step(next,{kind:'write',owner:'owner-A',revision:3,view},next.expires-1).result.ok,true);
const closed=step(next,{kind:'close',owner:'owner-A'},1500).next;
assert.equal(closed.view,null);
assert.equal(step(closed,{kind:'read'},1600).result.ok,false);
assert.equal(step(closed,{kind:'write',owner:'owner-A',revision:3,view},1600).result.ok,false);
const description=live.describeView(view,'Mujhe yahan kya naam add karna hai?');
assert.equal(description.controls[0].label,'Salon name');
assert.equal(description.controls[0].state,'empty');
assert.equal(description.nextField,'Salon name');

// Regression: an empty upload is a field, not an unknown action. Public
// contact labels and presence bits are recognizable, not their actual values.
const businessLabels=['Salon name','Upload public profile photo','Public owner or artist name','Public business phone','Business WhatsApp for customers','Business email (optional)','Continue / Preview'];
const businessView={stage:'business',visual:JSON.stringify(businessLabels.map((_,i)=>[1,i*10,0,10,20,0])),
 context:JSON.stringify({section:1,fields:businessLabels.map((name,i)=>[fields.fieldId(name),i===0?2:i===6?0:1,0]),focus:1})};
assert.ok(live.parseLiveView(businessView));
const blanks=live.describeView(businessView,'Kaunse fields blank hain?');
assert.deepEqual(Array.from(blanks.emptyFields,x=>x.label),businessLabels.slice(1,6));
assert.equal(blanks.emptyFields[0].optional,false);
assert.equal(blanks.emptyFields[4].optional,true);
assert.deepEqual(Array.from(blanks.filledFields),['Salon name']);
assert.equal(blanks.nextField,'Upload public profile photo');
assert.match(blanks.nextAction,/Upload public profile photo/);
assert.equal(live.describeView(businessView,'Image box khaali hai?').targetField,'Upload public profile photo');
assert.match(live.describeView(businessView,'Image box khaali hai?').fieldAdvice,/khaali/);
assert.equal(live.describeView(businessView,'Naam daal diya. Ab kya karna hai?').nextField,'Upload public profile photo');
assert.equal(live.describeView(businessView,'WhatsApp number ka box?').targetField,'Business WhatsApp for customers');
assert.equal(fields.needsDesignVision('Image box khaali hai?'),false);
assert.equal(fields.needsDesignVision("What is next?"),false);
assert.equal(fields.needsDesignVision('Logo ka color kaisa hai?'),true);
assert.match(blanks.scope,/off screen/);
const allFilled={...businessView,completion:{missing:[],busy:false},context:JSON.stringify({section:1,fields:businessLabels.map((name,i)=>[fields.fieldId(name),i===6?0:2,0]),focus:1})};
assert.equal(live.describeView(allFilled,'Next').nextField,'Continue / Preview');

for(const label of ['Choose template','Logo, colours & hero','About our studio','Services & packages','Team & specialists','Photo gallery','Socials, videos & reels','Location & hours','Booking rules','Sections, menu & reviews','SEO & Social Metadata','Promotions & offers','Loyalty & rewards','Salon policies','Content review','Preview website','Publish & live website']){
 const field=fields.fieldId('Next: '+label);assert.ok(field,label);
 const editorView={...view,completion:{missing:[],busy:false},context:JSON.stringify({section:0,fields:[[field,0,0]],focus:0})};
 assert.equal(live.describeView(editorView,'Ab kya karna hai?').nextField,'Next: '+label);
}
// A visible enabled Next button is not proof that the whole page is complete.
const footerOnly={...view,context:JSON.stringify({section:1,fields:[[fields.fieldId('Continue / Preview'),0,0]],focus:0})};
assert.equal(live.describeView(footerOnly,'Next').nextField,null);
const belowFold={...footerOnly,completion:{missing:[fields.fieldId('Upload public profile photo'),fields.fieldId('City')],busy:false}};
assert.equal(live.describeView(belowFold,'Next').stepReady,false);
assert.equal(live.describeView(belowFold,'Next').nextField,'Upload public profile photo');
assert.match(live.describeView(belowFold,'Next').nextAction,/Continue mat karein/);
assert.match(live.describeView(belowFold,'Next').nextAction,/scroll/);
assert.match(live.describeView(belowFold,'Next').nextAction,/Upload public profile photo.*City/);
assert.match(live.describeView({...belowFold,completion:{missing:[],busy:false},visual:'[]',context:JSON.stringify({section:0,fields:[],focus:0})},'Next').nextAction,/scroll/);
assert.deepEqual(Array.from(live.describeView(belowFold,'Next').missingRequiredFields),['Upload public profile photo','City']);
assert.equal(live.describeView({...footerOnly,completion:{missing:[],busy:false}},'Next').nextField,'Continue / Preview');
const completedWithNonRequiredBlank={...footerOnly,completion:{missing:[],busy:false},visual:JSON.stringify([[1,0,0,20,20,0],[0,30,0,20,20,0]]),context:JSON.stringify({section:1,fields:[[fieldId,1,0],[fields.fieldId('Continue / Preview'),0,0]],focus:1})};
assert.equal(live.describeView(completedWithNonRequiredBlank,'Next').nextField,'Continue / Preview','completion wins over a blank non-required control');
const publishPreview={stage:'publish',visual:'[]',context:JSON.stringify({section:0,fields:[],focus:0}),completion:{missing:[],busy:false}};
assert.match(live.describeView(publishPreview,'Next').nextAction,/Create My Website/);
assert.match(live.describeView({...publishPreview,completion:{missing:[fieldId],busy:false}},'Next').nextAction,/Continue mat karein/);
assert.match(live.describeView({...publishPreview,completion:{missing:[],busy:true}},'Next').nextAction,/wait/);
assert.match(live.describeView({stage:'payment',visual:'[]',context:JSON.stringify({section:0,fields:[],focus:0})},'Next').nextAction,/private/);
assert.equal(live.describeView({...footerOnly,completion:{missing:[],busy:true}},'Next').stepReady,false);
assert.equal(live.parseLiveView({...footerOnly,completion:{missing:[],busy:false,secret:'invalid'}}),null);
assert.equal(live.parseLiveView({...footerOnly,stage:'payment',visual:'[]',context:JSON.stringify({section:0,fields:[],focus:0}),completion:{missing:[],busy:false}}),null);
// Exercise actual editor completion and live guidance together for all 18 steps.
const navigation=moduleInVM(await read('src/lib/ownerNavigation.ts'));
const publishing=moduleInVM(await read('src/lib/publishing.ts'));
const completion=moduleInVM(await read('src/lib/builderStepCompletion.ts'),{...fields,...publishing});
const goodProfile={businessName:'Example Salon',ownerName:'Example Owner',subdomain:'example-salon',phone:'9876543210',whatsapp:'9876543210',email:'',tagline:'Example',about:'Example',ownerPhotoUrl:'/photo.jpg',logoUrl:'/logo.jpg',coverImageUrl:'/hero.jpg',serviceCatalogueInitialized:true,photoGallery:[{url:'/gallery.jpg'}],city:'Jaipur',address:'Example street',workingHoursMonFri:'10-18',workingHoursTue:'Closed',workingHoursSun:'Closed'};
const good={profile:goodProfile,services:[{name:'Haircut',category:'Hair',durationMinutes:30,price:200}],stylists:[{id:'staff-qa',name:'Example Staff',role:'Stylist',isTemplateSeed:false}]};
const blanksByStep={
 2:{profile:{...goodProfile,subdomain:'',businessName:'',ownerName:'',phone:'',tagline:''}},
 9:{profile:{...goodProfile,serviceCatalogueInitialized:false}},
 10:{profile:{...goodProfile,logoUrl:'',coverImageUrl:''}},
 27:{profile:{...goodProfile,about:'',ownerPhotoUrl:''}},
 3:{services:[{name:'',category:'',durationMinutes:0,price:-1}]},
 4:{stylists:[]},5:{profile:{...goodProfile,photoGallery:[]}},
 7:{profile:{...goodProfile,city:'',address:'',workingHoursTue:'',workingHoursMonFri:'',workingHoursSun:''}},
 8:{profile:{...goodProfile,whatsapp:''}},
 11:{profile:{...goodProfile,ownerPhotoUrl:'',logoUrl:''}},
 12:{profile:{...goodProfile,about:'',heroImageUrl:'',coverImageUrl:''}},
 13:{services:[],stylists:[]}
};
assert.equal(navigation.WEBSITE_EDIT_STEPS.length,18);
for(const [i,stepInfo] of navigation.WEBSITE_EDIT_STEPS.entries()){
 const stage=guide.editorGuideStage(stepInfo.id);
 const following=navigation.WEBSITE_EDIT_STEPS[i+1];
 const nextLabel=following?'Next: '+following.label:'Publish';
 const nextId=fields.fieldId(nextLabel);
 assert.ok(nextId,nextLabel);
 const valid=completion.builderStepMissing('editor',stepInfo.id,good);
 assert.equal(valid.length,0,stepInfo.label);
 const base={stage,visual:JSON.stringify([[1,0,0,30,30,0]]),context:JSON.stringify({section:0,fields:[[nextId,0,0]],focus:0})};
 if(stage==='booking'){
  // Booking is intentionally stage-only; no booking DOM or private values leave the browser.
  const privateStage={stage,visual:'[]',context:JSON.stringify({section:0,fields:[],focus:0})};
  assert.ok(live.parseLiveView(privateStage));assert.equal(live.describeView(privateStage,'Next').stepReady,false);
  assert.ok(completion.builderStepMissing('editor',stepInfo.id,{...good,...blanksByStep[stepInfo.id]}).length>0);
  continue;
 }
 const status=completion.stepCompletion(valid);
 const ready=live.describeView({...base,completion:status},'Next');
 assert.equal(ready.stepReady,true,stepInfo.label);
 if(following)assert.equal(ready.nextField,nextLabel,stepInfo.label);
 if(blanksByStep[stepInfo.id]){
  const missing=completion.builderStepMissing('editor',stepInfo.id,{...good,...blanksByStep[stepInfo.id]});
  assert.ok(missing.length,stepInfo.label);
  const state=completion.stepCompletion(missing);
  assert.equal(state.busy,false,stepInfo.label);
  const blocked=live.describeView({...base,completion:state},'Next');
  assert.equal(blocked.stepReady,false,stepInfo.label);
  assert.deepEqual(Array.from(blocked.missingRequiredFields),Array.from(missing));
  for(const label of missing)assert.ok(blocked.nextAction.includes(label),stepInfo.label+': '+label);
  assert.match(blocked.nextAction,/Continue mat karein/);
  if(['review','preview','publish'].includes(stage))assert.match(blocked.nextAction,/pichhle Builder section/);
 }
}
console.log('PASS: all 18 editor step contracts; required field list and next transition, optional fields, restricted booking scope (offline).');

// Vision-only provider failure must not change the live voice model or leak data.
const models=['gemini-3.1-flash-lite','gemini-3.8-flash'];
const color='Large red rectangle, white background. Logo ko clear rakhein.';
let calls=[];
const recovered=await live.resolveVisionAdvice(async(model)=>{
 calls.push(model);if(model===models[0])throw Object.assign(new Error('private provider detail'),{status:503});
 return {text:color};
},models,50);
assert.equal(recovered.status,'seen');assert.equal(recovered.advice,color);assert.deepEqual(calls,models);
calls=[];
const denied=await live.resolveVisionAdvice(async(model)=>{calls.push(model);throw Object.assign(new Error('denied'),{status:403});},models,50);
assert.equal(denied.status,'provider_denied');assert.equal(calls.length,1);
let cancelled=false;
const afterTimeout=await live.resolveVisionAdvice((model,signal)=>model===models[0]?new Promise((_r,_j)=>signal.addEventListener('abort',()=>{cancelled=true;})):Promise.resolve({text:color}),models,10);
assert.equal(cancelled,true);assert.equal(afterTimeout.status,'seen');
const afterEmpty=await live.resolveVisionAdvice(async(model)=>({text:model===models[0]?'':color}),models,50);
assert.equal(afterEmpty.status,'seen');
const unsafe=await live.resolveVisionAdvice(async()=>({text:'Password: private123'}),models,50);
assert.equal(unsafe.status,'empty_response');assert.equal(unsafe.advice,null);
// Drive the real HTTP read handler with a deterministic provider adapter only.
// Assert the single response carries current field, actual approved image advice,
// and no capability/owner/pixels. Changing steps during inference suppresses it.
const handlers=new Map(),middlewares=new Map();const app={get(){},post(path,...fns){handlers.set(path,fns.at(-1));middlewares.set(path,fns.at(-2));}};
const jpegFixture='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAYACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDlqKKK+dP2QKKKKACiiigAooooA//Z';
const imageView={...view,designFrame:jpegFixture};
assert.ok(live.parseLiveView(imageView));
let current=step(null,{kind:'write',owner:'owner-A',revision:1,view:imageView},1000).next;
const adapter=async(_view,_question,_description)=>{assert.equal(_view.designFrame,jpegFixture);return live.resolveVisionAdvice(async(model)=>({text:model===models[0]?'':color}),models,50);};
const store=async(_key,op)=>{const result=step(current,op,1400);current=result.next;return result.result;};
live.registerKhushiLiveRoutes(app,()=>{},store,adapter);
let output;
const response={locals:{authUser:{id:'owner-A'}},setHeader(){},status(code){this.statusCode=code;return this;},json(value){output=value;return this;}};
await handlers.get('/api/khushi-live-view/read')({body:{session:'a'.repeat(64),question:'What color is my logo and what field is next?'}},response);
assert.equal(output.status,'current');assert.equal(output.controls[0].label,'Salon name');assert.equal(output.designSeen,true);assert.equal(output.designAdvice,color);
assert.ok(!JSON.stringify(output).includes('owner-A')&&!JSON.stringify(output).includes('designFrame')&&!JSON.stringify(output).includes('a'.repeat(64)));
// A blank field query must not wait for an unnecessary image-model call.
current=step(null,{kind:'write',owner:'owner-A',revision:1,view:{...businessView,designFrame:jpegFixture}},1000).next;
live.registerKhushiLiveRoutes(app,()=>{},store,async()=>{throw new Error('field status must not invoke vision');});
await handlers.get('/api/khushi-live-view/read')({body:{session:'a'.repeat(64),question:'Image box khaali hai?'}},response);
assert.equal(output.status,'current');assert.equal(output.designStatus,'not_needed');
assert.equal(output.targetField,'Upload public profile photo');assert.match(output.fieldAdvice,/khaali/);
assert.match(output.instruction,/authoritative screen facts/);
current=step(null,{kind:'write',owner:'owner-A',revision:1,view:overview},1000).next;
live.registerKhushiLiveRoutes(app,()=>{},store,async()=>{throw new Error('overview never invokes vision');});
await handlers.get('/api/khushi-live-view/read')({body:{session:'a'.repeat(64),question:'What can you see on my screen?'}},response);
assert.equal(output.status,'current');assert.equal(output.section,'Business overview');
assert.equal(output.designSeen,false);assert.equal(output.designStatus,'not_needed');
assert.match(output.instruction,/Start website editing/);
assert.match(output.instruction,/Do not claim to see business metrics/);

current=step(null,{kind:'write',owner:'owner-A',revision:1,view:imageView},1000).next;
live.registerKhushiLiveRoutes(app,()=>{},store,async()=>{current=next;return {status:'seen',advice:color};});
await handlers.get('/api/khushi-live-view/read')({body:{session:'a'.repeat(64),question:'What color?'}},response);
assert.equal(output.status,'unavailable');assert.equal(output.designAdvice,undefined);

// The separate close budget remains available after ordinary writes are throttled.
const endpoint='/api/khushi-live-view';
const closeReq={body:{session:'a'.repeat(64),close:true}};
const writeReq={body:{session:'a'.repeat(64),revision:3,view}};
let passed=false;
await middlewares.get(endpoint)(writeReq,response,()=>{passed=true;});
assert.equal(passed,false);assert.equal(response.statusCode,429);
await middlewares.get(endpoint)(closeReq,response,()=>{passed=true;});
assert.equal(passed,true);
assert.deepEqual(limiterHits.slice(-2),['khushi-live-view-write','khushi-live-view-close']);
await handlers.get(endpoint)(closeReq,response);
assert.equal(output.ok,true);assert.equal(current.closed,true);assert.equal(current.view,null);
assert.equal(step(current,{kind:'read'},1500).result.ok,false);
passed=false;await middlewares.get(endpoint)({body:{...closeReq.body,view}},response,()=>{passed=true;});
assert.equal(passed,false,'malformed close cannot use the separate close budget');
assert.equal(limiterHits.at(-1),'khushi-live-view-write');
// A runtime kill switch must reject new views, but still permit authenticated revocation.
const disabledLive=moduleInVM(source,{...visual,...fields,...guide,...protocol,...design,...booking,asyncHandler:x=>x,rateLimit:()=>()=>{}},{});
current=step(null,{kind:'write',owner:'owner-A',revision:1,view},1000).next;
disabledLive.registerKhushiLiveRoutes(app,()=>{},store,adapter);
await handlers.get(endpoint)(writeReq,response);
assert.equal(response.statusCode,503);
assert.equal(current.closed,false);
await handlers.get(endpoint)(closeReq,response);
assert.equal(response.statusCode,200);assert.equal(current.closed,true);assert.equal(current.view,null);


const publicResult=JSON.stringify(description);
assert.ok(!publicResult.includes('owner-A')&&!publicResult.includes('designFrame'));
assert.match(frameSource,/\/\_nexora\/builder-voice-frame/);
assert.match(frameSource,/api\.setContext/);
assert.match(frameSource,/api\.start\(\)/);
assert.match(frameSource,/api\?\.end\(\)/);
assert.match(ui,/captureBuilderDesign/);
assert.match(ui,/snapshotBuilder/);
assert.match(ui,/if\(!data\|\|\(authOwner\.current&&ownerChanged\)\)stopRef\.current\(\);[\s\S]*?auth\.current=nextToken/);
assert.match(ui,/if\(!voiceReady\.current\|\|!session\.current/);
// Run the actual first React effect in isolation with controlled auth, network,
// and scheduler. No provider, real account, microphone or DB requests.
async function readinessFixture(){
 const start=ui.indexOf('  useEffect(()=>{');
 const end=ui.indexOf('  useEffect(()=>{',start+1);
 assert.ok(start>=0&&end>start);
 const effect=stripTypeScriptTypes(ui.slice(start,end),{mode:'strip'});
 const ref=current=>({current});
 const auth=ref(''),authOwner=ref(''),session=ref(''),voiceReady=ref(false),retryVoice=ref(()=>{});
 const timers=new Map(),requests=[],revoked=[],states=[];
 let initialResolve,authCallback,cleanup,nextId=0,sessionIds=0,unsubscribed=false;
 const initial=new Promise(resolve=>{initialResolve=resolve;});
 const ctx={allowed:true,auth,authOwner,session,voiceReady,retryVoice,
   useEffect(fn){cleanup=fn();},
   supabase:{auth:{getSession:()=>initial,onAuthStateChange(fn){authCallback=fn;return {data:{subscription:{unsubscribe(){unsubscribed=true;}}}};}}},
   ENDPOINT:'/api/khushi-live-view',AbortController,AbortSignal,
   setTimeout(fn,delay){const id=++nextId;timers.set(id,{fn,delay});return id;},
   clearTimeout(id){timers.delete(id);},
   fetch(url,options){return new Promise((resolve,reject)=>requests.push({url,options,resolve,reject}));},
   randomSession:()=>String(++sessionIds),setAvailable(v){states.push(v);},setNotice(){},
   stopRef:ref(()=>revoked.push(auth.current))};
 vm.runInNewContext(effect,ctx);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const run=(delay)=>{const item=[...timers].find(([,t])=>t.delay===delay);assert.ok(item,'expected readiness timer '+delay);timers.delete(item[0]);item[1].fn();};
 const respond=(request,available,ok=true)=>request.resolve({ok,json:async()=>({available})});
 const login=(id,token)=>authCallback('SIGNED_IN',{user:{id},access_token:token});
 // A session delivered after launch must activate the character; an older
 // getSession result must not overwrite a newer auth event.
 login('owner-A','token-A');
 initialResolve({data:{session:null}});await flush();
 run(0);assert.equal(requests[0].options.headers.Authorization,'Bearer token-A');
 respond(requests[0],false,false);await flush();
 assert.equal(voiceReady.current,false);
 run(1000);respond(requests[1],true);await flush();
 assert.equal(voiceReady.current,true);assert.equal(states.at(-1),true);
 const liveSession=session.current;
 login('owner-A','token-A-refresh');await flush();
 assert.equal(session.current,liveSession,'token refresh must not rotate an active call');
 assert.equal(timers.size,0);
 login('owner-B','token-B');assert.equal(revoked.at(-1),'token-A-refresh');assert.equal(voiceReady.current,false);
 run(0);
 // A stale response from a previous owner cannot enable the iframe.
 login('owner-C','token-C');assert.equal(requests[2].options.signal.aborted,true);
 respond(requests[2],true);await flush();assert.equal(voiceReady.current,false);
 run(0);requests[3].reject(new Error('temporary outage'));await flush();
 retryVoice.current();run(0);respond(requests[4],true);await flush();
 assert.equal(voiceReady.current,true);
 authCallback('SIGNED_OUT',null);
 assert.equal(revoked.at(-1),'token-C');assert.equal(voiceReady.current,false);
 cleanup();assert.equal(unsubscribed,true);assert.equal(timers.size,0);
}
await readinessFixture();
// Exercise the actual upload effect while asynchronous image capture overlaps
// a change. Old image/field state must never be sent as the current view.
async function uploadFreshnessFixture(){
 const first=ui.indexOf('  useEffect(()=>{');
 const second=ui.indexOf('  useEffect(()=>{',first+1);
 const third=ui.indexOf('  useEffect(()=>{',second+1);
 const end=ui.indexOf('  if(!allowed)return null;',third);
 assert.ok(third>second&&end>third);
 const effect=stripTypeScriptTypes(ui.slice(third,end),{mode:'strip'});
 const ref=current=>({current}),timers=new Map(),writes=[],failed=[];
 const root={dataset:{khushiCompletion:JSON.stringify({missing:[fieldId],busy:false})},addEventListener(){},removeEventListener(){}};
 const visualRoot=ref(root),latest=ref({stage:'brand',status:'ready',visualRoot,designMedia:[]});
 let mutation,cleanup,resolveDesign,state=1,clock=10_000,timerId=0,failWrite=false,transientWrite=false,rejectWrite=false;
 const inFlight=ref(null);
 const ctx={allowed:true,available:true,stage:'brand',visualRoot,latest,
   useEffect(fn){cleanup=fn();},active:ref(true),session:ref('a'.repeat(64)),revision:ref(0),last:ref(''),
   inFlight,lastWriteAt:ref(0),lastStage:ref('brand'),focused:ref(null),tickRef:ref(()=>{}),auth:ref('fixture-auth'),
   window:{addEventListener(){},removeEventListener(){}},document:{visibilityState:'visible'},
   HTMLElement:class {},MutationObserver:class{constructor(fn){mutation=fn;}observe(){}disconnect(){}},
   AbortController,AbortSignal,Date:{now:()=>clock},ENDPOINT:'/api/khushi-live-view',
   setTimeout(fn,delay){timers.set(++timerId,{fn,delay});return timerId;},clearTimeout(id){timers.delete(id);},
   setInterval(){return 1;},clearInterval(){},
   snapshotBuilder:()=>({layout:[[1,0,0,30,30,0]],context:{section:0,fields:[[fieldId,state,0]],focus:0}}),
   parseStepCompletion:fields.parseStepCompletion,isDesignGuideStage:()=>true,
   captureBuilderDesign:()=>new Promise(resolve=>{resolveDesign=resolve;}),
   fetch(_url,options){writes.push(JSON.parse(options.body));if(transientWrite){transientWrite=false;return Promise.resolve({ok:false,status:503});}return rejectWrite?Promise.resolve({ok:false,status:400}):failWrite?Promise.reject(new Error('fixture timeout')):Promise.resolve({ok:true});},
   setNotice(){},stopRef:ref(failure=>failed.push(failure))};
 vm.runInNewContext(effect,ctx);
 assert.ok(resolveDesign,'active design capture started');
 state=2;latest.current.status='busy';root.dataset.khushiCompletion=JSON.stringify({missing:[],busy:false});mutation();
 resolveDesign({jpeg:'old-pixels'});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(writes.length,1);
 assert.equal(writes[0].view.designFrame,undefined);
 assert.equal(JSON.parse(writes[0].view.context).fields[0][1],2);
 assert.equal(writes[0].view.completion.busy,true);
 clock+=2000;latest.current.status='ready';
 const pending=[...timers.entries()][0];assert.ok(pending);timers.delete(pending[0]);pending[1].fn();
 resolveDesign({jpeg:'new-pixels'});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(writes[1].view.designFrame,'new-pixels');assert.equal(writes[1].view.completion.busy,false);
 clock+=2000;transientWrite=true;ctx.tickRef.current();resolveDesign({jpeg:'current-pixels'});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(writes[2],writes[3],'retry the exact same safe snapshot and revision');
 assert.deepEqual(failed,[],'a transient gateway error must not end the call');
 clock+=2000;rejectWrite=true;ctx.tickRef.current();resolveDesign({jpeg:'rejected-pixels'});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(writes.length,5,'permanently rejected snapshots must not be retried');
 assert.deepEqual(failed,[true]);assert.equal(inFlight.current,null);
 clock+=2000;rejectWrite=false;failWrite=true;ctx.tickRef.current();resolveDesign({jpeg:'network-failure'});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(writes.length,7,'network failure gets exactly one bounded retry');
 assert.deepEqual(failed,[true,true]);assert.equal(inFlight.current,null);
 cleanup();
}
await uploadFreshnessFixture();
const appSource=await read('src/App.tsx');
assert.match(appSource,/ref=\{previewGuideRoot\}[^>]*data-khushi-completion=\{JSON\.stringify\(stepCompletion\(builderStepMissing\(previewGuideMode\.current/);
assert.match(appSource,/previewGuideMode\.current='wizard';setCurrentView\('preview'\)/);
assert.match(appSource,/previewGuideMode\.current='editor';setCurrentView\('preview'\)/);
assert.match(ui,/window\.addEventListener\('resize',clampPosition\)/);
assert.match(ui,/else if\(stageChanged\)return;/);
assert.match(ui,/e\.origin!==FRAME_ORIGIN\|\|e\.source!==frame\.current/);
assert.doesNotMatch(ui,/getDisplayMedia|SpeechRecognition|speechSynthesis|window\.open\(/);
assert.match(wrapper,/https:\/\/nexorasalon\.online'\) return <LiveDograhBuilder/);
const request=path=>new Request('https://www.nexorasalon.online'+path,{headers:{'Sec-Fetch-Dest':'iframe','Sec-Fetch-Site':'same-site'}});
let publicReads=0;
const fixture='https://app.dograh.com/embed/dograh-widget.js?token=emb_fixture_public&environment=production&apiEndpoint=https://api.dograh.com';
const loader=()=>{publicReads++;return "widgetScript.src = '"+fixture+"'";};
const builderResponse=await homepageVoiceFrame(request('/_nexora/builder-voice-frame'),loader);
assert.equal(builderResponse.status,200);
assert.equal(publicReads,0);
const builderHtml=await builderResponse.text();
assert.match(builderHtml,/id="khushi-character"/);
assert.match(builderHtml,/emb_i-qEKudjrA_mUMGrpc0rp4y6gv9WgrjoHs43cqChK3c/);
assert.doesNotMatch(builderHtml,/emb_fixture_public|app\.dograh\.com\/share\//);
assert.match(builderResponse.headers.get('Content-Security-Policy'),/frame-ancestors https:\/\/nexorasalon\.online/);

 // Execute the exact iframe script with the documented Dograh headless interface.
 // This catches asynchronous start rejection, stop/retry and failed script load,
 // without sending provider traffic or weakening origin/session verification.
function frameHarness({failLoad=false, hangLoad=false, rejectStart=false, microphoneError=false}={}){
 const events=[],listeners={},docListeners={},parent={},timers=new Map();let timerId=0,reloads=0,provider,remoteAudio=null;
 const element=()=>({dataset:{},disabled:true,handlers:{},addEventListener(n,fn){this.handlers[n]=fn;},setAttribute(n,v){this[n]=v;},setPointerCapture(){}});
 const button=element();
 let statusCb,endCb,errorCb,calls=0,ends=0;
 const api={setContext(ctx){events.push({type:'context',session:ctx.builder_session});},start(){calls++;return rejectStart?Promise.reject(Object.assign(new Error('private fixture detail'),{name:microphoneError?'NotAllowedError':'Error'})):undefined;},end(){ends++;},onStatusChange(fn){statusCb=fn;},onCallEnd(fn){endCb=fn;},onError(fn){errorCb=fn;}};
 const win={parent:{...parent,postMessage(msg){events.push(msg);}},DograhWidget:api,location:{reload(){reloads++;}},addEventListener(n,fn){listeners[n]=fn;}};
 const doc={getElementById(id){return id==='khushi-character'?button:remoteAudio;},addEventListener(n,fn){docListeners[n]=fn;},createElement(){provider=element();return provider;},head:{appendChild(el){if(!hangLoad)el.handlers[failLoad?'error':'load']();}}};
 const context={window:win,document:doc,Promise,Math,JSON,setTimeout(fn,delay){timers.set(++timerId,{fn,delay});return timerId;},clearTimeout(id){timers.delete(id);}};
 const code=builderHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
 vm.runInNewContext(code,context);
 const assign=(session='a'.repeat(64))=>listeners.message({origin:'https://nexorasalon.online',source:win.parent,data:{type:'khushi-session',session}});
 assign();
 return {button,events,assign,failView(){listeners.message({origin:'https://nexorasalon.online',source:win.parent,data:{type:'khushi-end',failed:true}});},click(){button.handlers.click();},status(s,subtext){statusCb(s,undefined,subtext);},error(e){errorCb(e);},audio(a){remoteAudio=a;docListeners.loadedmetadata({target:a});},playing(){docListeners.playing({target:remoteAudio});},pause(){docListeners.pause({target:remoteAudio});},callEnd(){endCb();},timeout(){for(const [id,{fn}] of [...timers]){timers.delete(id);fn();}},audioTick(){for(const [id,{fn,delay}] of [...timers])if(delay===500){timers.delete(id);fn();}},counts(){return {calls,ends,reloads};}};
}
const normal=frameHarness();
normal.click();
assert.equal(normal.button.dataset.state,'connecting');
assert.equal(normal.events.find(e=>e.type==='context').session,'a'.repeat(64));
normal.status('connected');
assert.equal(normal.button.dataset.state,'active');
normal.click();
assert.equal(normal.button.disabled,true,'do not reuse a stopped session before the parent rotates it');
assert.equal(normal.counts().ends,1);
normal.assign('b'.repeat(64));normal.click();normal.status('connected');normal.callEnd();
assert.equal(normal.counts().ends,1,'provider teardown must not recursively call end');
const failure=frameHarness({rejectStart:true});
failure.click();await Promise.resolve();await Promise.resolve();
assert.equal(failure.button.dataset.state,'failed');
assert.equal(failure.button.dataset.failure,'provider');
assert.ok(!JSON.stringify(failure.events).includes('private fixture detail'));
assert.equal(failure.events.filter(e=>e.type==='khushi-stop').length,1);
failure.assign('b'.repeat(64));assert.equal(failure.button.disabled,false);
const mic=frameHarness({rejectStart:true,microphoneError:true});mic.click();await Promise.resolve();await Promise.resolve();
assert.equal(mic.button.dataset.failure,'microphone');assert.equal(mic.events.at(-1).reason,'microphone');
const wrappedMic=frameHarness();wrappedMic.click();wrappedMic.status('failed','No microphone found. Please connect a microphone and try again.');
assert.equal(wrappedMic.button.dataset.failure,'microphone');
assert.equal(wrappedMic.events.at(-1).reason,'microphone');
const wrappedCallback=frameHarness();wrappedCallback.click();wrappedCallback.status('failed');wrappedCallback.error(new Error('Microphone permission denied. Please allow microphone access to start the call.'));
assert.equal(wrappedCallback.button.dataset.failure,'microphone');
assert.equal(wrappedCallback.events.at(-1).reason,'microphone');
assert.ok(!JSON.stringify(wrappedCallback.events).includes('Please allow microphone'));
// A connected WebRTC status is not enough: exercise the actual scoped player.
const flushAudio=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
const makeAudio=(options={})=>{
 const audio={srcObject:{getAudioTracks:()=>[{readyState:'live',enabled:true,muted:false}]},paused:true,muted:false,volume:1,readyState:4,plays:0,
  play(){this.plays++;this.paused=false;return Promise.resolve();},...options};
 return audio;
};
const audioFixture=frameHarness();audioFixture.click();
assert.equal(audioFixture.button.dataset.audioPlaying,undefined);
assert.match(audioFixture.button.title,/Connecting/);
audioFixture.status('connected');
const firstAudio=makeAudio({muted:true,volume:0});
audioFixture.audio(firstAudio);await flushAudio();
assert.equal(firstAudio.muted,false,'restore the headless player from mute');
assert.equal(firstAudio.volume,1,'restore zero-volume player');
assert.equal(firstAudio.plays,1);
audioFixture.playing();assert.equal(audioFixture.button.dataset.audioPlaying,'true');
firstAudio.paused=true;audioFixture.pause();assert.equal(audioFixture.button.dataset.audioPlaying,undefined);
await flushAudio();audioFixture.playing();assert.equal(firstAudio.plays,2,'recover an unexpected pause');
const replacement=makeAudio();audioFixture.audio(replacement);await flushAudio();
assert.equal(replacement.plays,1,'negotiate playback for a replacement remote stream');
audioFixture.playing();audioFixture.click();assert.equal(audioFixture.button.dataset.audioPlaying,undefined);
const audioFailure=frameHarness();audioFailure.click();audioFailure.status('connected');
audioFailure.audio(makeAudio({play(){return Promise.reject(Object.assign(new Error('private playback fixture'),{name:'NotAllowedError'}));}}));
await flushAudio();
assert.equal(audioFailure.button.dataset.failure,'playback');assert.equal(audioFailure.events.at(-1).reason,'playback');
assert.ok(!JSON.stringify(audioFailure.events).includes('private playback fixture'));
const noAudio=frameHarness();noAudio.click();noAudio.status('connected');
noAudio.audio(makeAudio({srcObject:{getAudioTracks:()=>[]},paused:false}));
assert.equal(noAudio.button.dataset.audioPlaying,undefined,'empty stream must not animate the mouth');
for(let i=0;i<24;i++)noAudio.audioTick();
assert.equal(noAudio.button.dataset.failure,'noAudio','connected call without media must explain failure');
assert.equal(noAudio.counts().ends,1);noAudio.assign('b'.repeat(64));assert.equal(noAudio.button.disabled,false);
const retry=frameHarness();retry.click();retry.status('connected');
const delayed=makeAudio({play(){this.plays++;if(this.plays===1)return Promise.reject(new Error('temporary media interruption'));this.paused=false;return Promise.resolve();}});
retry.audio(delayed);await flushAudio();retry.audioTick();await flushAudio();retry.playing();
assert.equal(delayed.plays,2,'transient playback error can recover without a new call');
assert.equal(retry.button.dataset.audioPlaying,'true');retry.click();
const providerFailed=frameHarness();providerFailed.click();providerFailed.status('failed');
assert.equal(providerFailed.counts().ends,1,'provider failure must release the previous call before retry');
const hung=frameHarness();hung.click();hung.timeout();
assert.equal(hung.button.dataset.state,'failed');assert.equal(hung.button.dataset.failure,'timeout');
assert.equal(hung.counts().ends,1);
const loading=frameHarness({hangLoad:true});assert.equal(loading.button.disabled,true);
loading.timeout();assert.equal(loading.button.disabled,false);assert.equal(loading.button.dataset.state,'failed');loading.click();assert.equal(loading.counts().reloads,1);
const viewFailed=frameHarness();viewFailed.click();viewFailed.status('connected');viewFailed.failView();
assert.equal(viewFailed.button.dataset.state,'failed');assert.equal(viewFailed.button.dataset.failure,'view');viewFailed.assign('b'.repeat(64));assert.equal(viewFailed.button.disabled,false);
const offline=frameHarness({failLoad:true});
assert.equal(offline.button.disabled,false);
offline.click();assert.equal(offline.counts().reloads,1);
assert.match(source,/maxOutputTokens:512/);
assert.match(source,/thinkingLevel:ThinkingLevel\.LOW/);
assert.match(source,/designStatus:design\.status/);
assert.match(source,/visionConfigured:Boolean\(process\.env\.GEMINI_API_KEY\)/);

const homepageResponse=await homepageVoiceFrame(request('/_nexora/voice-frame'),loader);
assert.equal(homepageResponse.status,200);
assert.equal(publicReads,1);
assert.match(await homepageResponse.text(),/emb_fixture_public/);
const direct=homepageVoiceFrame(new Request('https://www.nexorasalon.online/_nexora/builder-voice-frame'),loader);
assert.equal(direct.status,404);
const security=moduleInVM(headers);
assert.equal(security.isBuilderVoiceFrameRequest('/?token=secret','nexorasalon.online'),false);
assert.equal(security.isBuilderVoiceFrameRequest('/?site=salon','nexorasalon.online'),false);
assert.equal(security.isBuilderVoiceFrameRequest('/?panel=website','nexorasalon.online'),true);
assert.equal(security.isBuilderVoiceFrameRequest('/login?module=2','nexorasalon.online'),true);
assert.equal(security.isBuilderVoiceFrameRequest('/login?module=2&token=secret','nexorasalon.online'),false);
const policy=security.securityHeaders({allowBuilderVoiceFrame:true});
assert.ok(policy['Permissions-Policy'].includes('microphone=(self "https://www.nexorasalon.online" "https://app.dograh.com")'));
assert.match(policy['Content-Security-Policy'],/frame-src[^;]+https:\/\/www\.nexorasalon\.online/);
assert.doesNotMatch(policy['Content-Security-Policy'].split(';').find(s=>s.includes('script-src ')),/app\.dograh\.com/);
console.log('PASS: live Dograh scoped session, exact safe fields, fresh revisions, expiry, cross-owner rejection, stop/replay guard and isolated character/call wiring (provider not contacted).');


// Dedicated booking directory capability: no builder view, selections, input values,
// other sessions or expired/revoked data ever come back through the tool.
const bookingApi=moduleInVM(bookingRoutes,{...booking,asyncHandler:x=>x,rateLimit:()=> (_req,_res,next)=>next()});
const bookingView={scope:'booking_directory',tab:'explore',controls:['explore_search','date','slot','sort'],view:'list'};
assert.ok(booking.parseBookingView(bookingView));
for(const bad of [{...bookingView,controls:['PRIVATE_PHONE']},{...bookingView,controls:['home_search']},{...bookingView,controls:['date','date']},{...bookingView,customerName:'private'}, {...bookingView,tab:'profile'}])assert.equal(booking.parseBookingView(bad),null);
assert.notEqual(bookingApi.bookingVoiceKey('a'.repeat(64)),live.liveSessionKey('a'.repeat(64)));
const records=new Map(),bookingHandlers=new Map(),bookingMiddleware=new Map();
let bookingNow=10000;
const bookingStore=async(key,op)=>{const result=step(records.get(key)||null,op,bookingNow);records.set(key,result.next);return result.result;};
bookingApi.registerBookingVoiceRoutes({post(path,...fns){bookingHandlers.set(path,fns.at(-1));bookingMiddleware.set(path,fns[0]);}},bookingStore);
const session='a'.repeat(64),writer='b'.repeat(64),write={session,writer,revision:1,view:bookingView};
const send=(path,body)=>bookingHandlers.get(path)({body},response);
const readBooking=()=>send('/api/booking-voice/tool',{session,operation:'read'});
await readBooking();assert.equal(output.status,'unavailable');
let allowed=false;
bookingMiddleware.get('/api/booking-voice/view')({get:k=>k==='Origin'?'https://attacker.invalid':'same-origin',is:()=>true},response,()=>{allowed=true;});assert.equal(allowed,false);assert.equal(response.statusCode,403);
bookingMiddleware.get('/api/booking-voice/view')({get:k=>k==='Origin'?'https://nexorasalon.online':'same-origin',is:()=>true},response,()=>{allowed=true;});assert.equal(allowed,true);
await send('/api/booking-voice/view',write);assert.equal(output.ok,true);
await readBooking();assert.equal(output.status,'current');assert.match(output.section,/Explore & Discover Salons/);assert.ok(output.visibleControls.some(x=>x.includes('Slot:')));
assert.ok(!JSON.stringify(output).includes(session)&&!JSON.stringify(output).includes(writer));
await send('/api/booking-voice/tool',{session,operation:'select'});assert.equal(output.status,'unavailable');
await send('/api/booking-voice/view',{...write,writer:'c'.repeat(64),revision:2});assert.equal(output.ok,false);
await send('/api/booking-voice/view',{...write,revision:2,view:{...bookingView,view:'map',controls:['explore_views']}});assert.equal(output.ok,true);
await readBooking();assert.equal(output.view,'map');assert.equal(output.visibleControls.length,1);
await send('/api/booking-voice/tool',{session:'d'.repeat(64),operation:'read'});assert.equal(output.status,'unavailable');
await send('/api/booking-voice/close',{session,writer:'c'.repeat(64)});assert.equal(output.ok,false);
await send('/api/booking-voice/close',{session,writer});assert.equal(output.ok,true);
await readBooking();assert.equal(output.status,'unavailable');
await send('/api/booking-voice/view',{...write,revision:3});assert.equal(output.ok,false);
const fresh='e'.repeat(64);
await send('/api/booking-voice/view',{...write,session:fresh});assert.equal(output.ok,true);
bookingNow+=live.LIVE_VIEW_TTL_MS+1;
await send('/api/booking-voice/tool',{session:fresh,operation:'read'});assert.equal(output.status,'unavailable');
const bookingResponse=await homepageVoiceFrame(request('/_nexora/booking-voice-frame'),async()=>{throw Error('Booking must never load homepage embed');});
assert.equal(bookingResponse.status,200);const bookingHtml=await bookingResponse.text();
assert.match(bookingHtml,/nexora-booking-session/);assert.match(bookingHtml,/booking_session:data.session/);assert.doesNotMatch(bookingHtml,/emb_fixture_public/);
console.log('PASS: dedicated booking provider, fixed public labels, key isolation, origin, read-only tool, revisions, revoke, replay and expiry.');

// Exercise the real viewport capture against a finite synthetic DOM. No text or
// input value getters are permitted; unknown modals fail closed.
const publicRect={width:200,height:30,top:10,left:10,right:210,bottom:40};
const makeElement=(attrs={})=>({getBoundingClientRect:()=>publicRect,matches:selector=>attrs.advanced&&selector.includes('Advanced Salon Filters'),get value(){throw Error('private input read');},get textContent(){throw Error('private text read');}});
const domNodes=new Map([['.cr-explore',makeElement()],['.cr-main .cr-explore-search',makeElement()],['.cr-main .cr-explore-filter-row > div:nth-child(2)',makeElement()]]);
let dialogs=[];
const dom={visibilityState:'visible',defaultView:{location:{origin:'https://nexorasalon.online',pathname:'/customer-app',search:'?tab=explore&e_query=PRIVATE',hash:''},innerWidth:390,innerHeight:844,getComputedStyle:()=>({display:'block',visibility:'visible'})},querySelector:s=>domNodes.get(s)||null,querySelectorAll:()=>dialogs};
let snapshot=booking.captureBookingView(dom,'explore');
assert.ok(snapshot.controls.includes('explore_search')&&snapshot.controls.includes('slot'));
assert.doesNotMatch(JSON.stringify(snapshot),/PRIVATE/);
domNodes.set('.cr-explore-views button:nth-child(2)[aria-pressed="true"]',makeElement());
assert.equal(booking.captureBookingView(dom,'explore').view,'map');
dialogs=[makeElement()];assert.equal(booking.captureBookingView(dom,'explore'),null);
dialogs=[makeElement({advanced:true})];assert.equal(JSON.stringify(booking.captureBookingView(dom,'explore').controls),JSON.stringify(['advanced']));
dialogs=[];dom.defaultView.location.search='?tab=profile';assert.equal(booking.captureBookingView(dom,'explore'),null);
console.log('PASS: booking viewport snapshot, filters, no text/value getters, private dialog exclusion and advanced-filter-only context.');
