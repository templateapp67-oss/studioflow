import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { homepageVoiceFrame } from '../worker/homepageVoiceFrame.js';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const [source,visualSource,fieldsSource,guideSource,designSource,designProtocol,frameSource,ui,wrapper,headers]=await Promise.all([
'server/khushiLiveView.ts','src/lib/visualGuide.ts','src/lib/builderFieldGuide.ts','src/lib/websiteGuide.ts','server/designGuideFrame.ts','src/lib/designGuideProtocol.js','worker/homepageVoiceFrame.js','src/components/LiveDograhBuilder.tsx','src/components/WebsiteScreenGuide.tsx','server/httpSecurityHeadersShared.js'].map(read));
function moduleInVM(code, bindings={}){
 const names=[...code.matchAll(/^export (?:async )?(?:const|function|class)\s+(\w+)/gm)].map(m=>m[1]);
 const cleaned=code.replace(/^import .*;$/gm,'').replace(/^export /gm,'');
 const js=stripTypeScriptTypes(cleaned,{mode:'strip'});
 const context={...bindings,Buffer,JSON,URL,URLSearchParams,createHash,process:{env:{}}};
 vm.createContext(context);vm.runInContext(js+'\nObject.assign(exports,{'+names.join(',')+'});',Object.assign(context,{exports:{}}));
 return context.exports;
}
const visual=moduleInVM(visualSource),fields=moduleInVM(fieldsSource),guide=moduleInVM(guideSource),protocol=moduleInVM(designProtocol),design=moduleInVM(designSource,protocol);
const live=moduleInVM(source,{...visual,...fields,...guide,...protocol,...design,asyncHandler:x=>x,rateLimit:()=>()=>{}});
const fieldId=fields.fieldId('Salon Name');
const view={stage:'business',visual:JSON.stringify([[1,0,0,30,30,0]]),context:JSON.stringify({section:0,fields:[[fieldId,1,0]],focus:1})};
assert.ok(fieldId);
assert.ok(live.parseLiveView(view));
assert.equal(live.parseLiveView({...view,stage:'payment'}),null);
assert.equal(live.parseLiveView({...view,stage:'booking'}),null);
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
const closed=step(next,{kind:'close',owner:'owner-A'},1500).next;
assert.equal(closed.view,null);
assert.equal(step(closed,{kind:'read'},1600).result.ok,false);
assert.equal(step(closed,{kind:'write',owner:'owner-A',revision:3,view},1600).result.ok,false);
const description=live.describeView(view,'Mujhe yahan kya naam add karna hai?');
assert.equal(description.controls[0].label,'Salon name');
assert.equal(description.controls[0].state,'empty');
assert.equal(description.nextField,'Salon name');
const publicResult=JSON.stringify(description);
assert.ok(!publicResult.includes('owner-A')&&!publicResult.includes('designFrame'));
assert.match(frameSource,/\/\_nexora\/builder-voice-frame/);
assert.match(frameSource,/api\.setContext/);
assert.match(frameSource,/api\.start\(\)/);
assert.match(frameSource,/api\?\.end\(\)/);
assert.match(ui,/captureBuilderDesign/);
assert.match(ui,/snapshotBuilder/);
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
function frameHarness({failLoad=false, rejectStart=false}={}){
 const events=[],listeners={},parent={},timers=new Map();let timerId=0,reloads=0,provider;
 const element=()=>({dataset:{},disabled:true,handlers:{},addEventListener(n,fn){this.handlers[n]=fn;},setAttribute(n,v){this[n]=v;},setPointerCapture(){}});
 const button=element();
 let statusCb,endCb,calls=0,ends=0;
 const api={setContext(ctx){events.push({type:'context',session:ctx.builder_session});},start(){calls++;return rejectStart?Promise.reject(new Error('fixture failed')):undefined;},end(){ends++;},onStatusChange(fn){statusCb=fn;},onCallEnd(fn){endCb=fn;},onError(){}};
 const win={parent:{...parent,postMessage(msg){events.push(msg);}},DograhWidget:api,location:{reload(){reloads++;}},addEventListener(n,fn){listeners[n]=fn;}};
 const doc={getElementById(){return button;},createElement(){provider=element();return provider;},head:{appendChild(el){el.handlers[failLoad?'error':'load']();}}};
 const context={window:win,document:doc,Promise,Math,JSON,setTimeout(fn){timers.set(++timerId,fn);return timerId;},clearTimeout(id){timers.delete(id);}};
 const code=builderHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
 vm.runInNewContext(code,context);
 const assign=(session='a'.repeat(64))=>listeners.message({origin:'https://nexorasalon.online',source:win.parent,data:{type:'khushi-session',session}});
 assign();
 return {button,events,assign,click(){button.handlers.click();},status(s){statusCb(s);},callEnd(){endCb();},timeout(){for(const fn of [...timers.values()])fn();},counts(){return {calls,ends,reloads};}};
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
assert.equal(failure.events.filter(e=>e.type==='khushi-stop').length,1);
failure.assign('b'.repeat(64));assert.equal(failure.button.disabled,false);
const hung=frameHarness();hung.click();hung.timeout();
assert.equal(hung.button.dataset.state,'failed');
assert.equal(hung.counts().ends,1);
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
const policy=security.securityHeaders({allowBuilderVoiceFrame:true});
assert.ok(policy['Permissions-Policy'].includes('microphone=(self "https://www.nexorasalon.online" "https://app.dograh.com")'));
assert.match(policy['Content-Security-Policy'],/frame-src[^;]+https:\/\/www\.nexorasalon\.online/);
assert.doesNotMatch(policy['Content-Security-Policy'].split(';').find(s=>s.includes('script-src ')),/app\.dograh\.com/);
console.log('PASS: live Dograh scoped session, exact safe fields, fresh revisions, expiry, cross-owner rejection, stop/replay guard and isolated character/call wiring (provider not contacted).');
