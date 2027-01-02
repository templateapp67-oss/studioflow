import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseVisualLayout, validVisualTarget, localVisualTarget, VISUAL_WIDTH, VISUAL_HEIGHT } from '../src/lib/visualGuide.ts';
import { renderVisualLayout } from '../server/visualGuidePng.ts';
import { inflateSync } from 'node:zlib';
import { validateBody, WEBSITE_GUIDE_SCHEMA } from '../server/httpValidation.ts';
import { KHUSHI_GUIDE_GREETING, KHUSHI_GUIDE_CLOSING, isGuideClosing, GUIDE_STAGES, WEBSITE_GUIDE, wizardGuideStage, editorGuideStage, guideAnswer, localGuideIntent, safeGuideQuestion, isGuideStage, isGuideIntent } from '../src/lib/websiteGuide.ts';

for(const lang of ['hi','en']) {
 assert.match(KHUSHI_GUIDE_GREETING[lang], /Khushi/);
 for(const role of ['Customer','Growth Partner','Job Post/Search','Investor']) assert.ok(KHUSHI_GUIDE_GREETING[lang].includes(role));
 assert.doesNotMatch(KHUSHI_GUIDE_GREETING[lang], /Mujhe aapse baat karke khushi hui/);
}
assert.equal(KHUSHI_GUIDE_CLOSING.hi, "Aapki madad karke bahut accha laga. Mujhe aapse baat karke khushi hui! Namaste!");
for(const end of ['bye','thank you','done','धन्यवाद','thanks!']) assert.equal(isGuideClosing(end),true);
for(const next of ['done, what next?','thank you, logo kaise lagaye?']) assert.equal(isGuideClosing(next),false);
const read=path=>readFileSync(new URL('../'+path, import.meta.url),'utf8');
const wizard=read('src/components/OnboardingWizard.tsx');
const owner=read('src/components/OwnerWorkspace.tsx');
const app=read('src/App.tsx');
const navigation=read('src/lib/ownerNavigation.ts');
const component=read('src/components/WebsiteScreenGuide.tsx');
const server=read('server.ts');
const validator=read('server/httpValidation.ts');
const wizardSteps=[...wizard.match(/const creationSteps = \[([\s\S]*?)\];/)[1].matchAll(/id:\s*(\d+)/g)].map(m=>Number(m[1]));
const editorSteps=[...navigation.match(/export const WEBSITE_EDIT_STEPS = \[([\s\S]*?)\] as const/)[1].matchAll(/id:\s*(\d+)/g)].map(m=>Number(m[1]));
assert.equal(wizardSteps.length,11);
assert.equal(editorSteps.length,18);
for(const step of wizardSteps)assert.ok(isGuideStage(wizardGuideStage(step)), 'wizard stage '+step);
for(const step of editorSteps)assert.ok(isGuideStage(editorGuideStage(step)), 'editor stage '+step);
for(const step of [1,18,20,21,26,35,36,37,38,39])assert.equal(editorGuideStage(step),undefined,'private account/business module excluded');
for(const stage of GUIDE_STAGES){
 assert.ok(WEBSITE_GUIDE[stage].title);
 for(const language of ['hi','en']){
  assert.ok(guideAnswer(stage,'next',language,stage).length>20);
  assert.ok(guideAnswer(stage,'check',language,stage).length>10);
 }
}
assert.equal(localGuideIntent('How do I choose a template?', 'business').stage,'template');
assert.equal(localGuideIntent('show me another app on desktop','business').intent,'outside');
assert.equal(localGuideIntent('पेमेंट एरर','business').stage,'payment');
assert.equal(localGuideIntent('पेमेंट एरर','business').intent,'problem');
assert.match(guideAnswer('publish','next','en','publish','busy'),/in progress/);
assert.match(guideAnswer('brand','next','en','services'),/You are on Services and prices/);
assert.match(guideAnswer('business','outside','en','business'),/cannot see other tabs/);
for(const secret of ['OTP: 1234','password=abc','1234567890123456','name@domain.com','https://example.com','token: secret','0123456789','a'.repeat(241)])assert.equal(safeGuideQuestion(secret),'');
assert.equal(safeGuideQuestion('Logo कैसे लगाएँ?'),'Logo कैसे लगाएँ?');
assert.equal(isGuideStage('account'),false);
assert.equal(isGuideIntent('execute'),false);
const sanitized=validateBody({stage:'brand',question:'Logo help',screenshot:'private',formValues:{phone:'private'},url:'private'},WEBSITE_GUIDE_SCHEMA,2048);
assert.equal(sanitized.ok,true);
assert.deepEqual(sanitized.data,{stage:'brand',question:'Logo help'});
assert.equal(validateBody({stage:'account',question:'help'},WEBSITE_GUIDE_SCHEMA,2048).ok,false);
assert.equal(validateBody({stage:'workspace',question:'help'},WEBSITE_GUIDE_SCHEMA,2048).ok,true);
assert.match(server,/Business overview shares only navigation guidance/);
assert.equal(validateBody({stage:'brand',question:{secret:'bad'}},WEBSITE_GUIDE_SCHEMA,2048).ok,false);
assert.equal(validateBody({stage:'brand',question:'x'.repeat(2100)},WEBSITE_GUIDE_SCHEMA,2048).status,413);
assert.doesNotMatch(component,/getDisplayMedia|getUserMedia|html2canvas|captureStream|chrome\.tabs|querySelector|localStorage|sessionStorage|innerText|innerHTML|postMessage|contentDocument|window\.open\(/,'no capture, DOM scraping, storage, tab access or automatic navigation');
assert.match(component,/JSON\.stringify\(\{stage,question:text\}\)/,'only step and explicit question leave the browser');
assert.match(component,/visibilitychange/);
assert.match(component,/document\.visibilityState==='hidden'/);
assert.match(component,/controller\.abort\(\)/);
assert.match(component,/mic\.abort\(\)/);
assert.match(component,/permissionsPolicy/,'existing microphone deny policy must be honored');
assert.match(wizard,/guideEnabled && guideStage && <WebsiteScreenGuide/);
assert.match(owner,/guideEnabled && actorRole==='owner' && activeAllowed && \(currentStep\|\|isOverview\) && guideStage/);
assert.match(app,/guideEnabled=\{!clientPreview&&!archCustomizer&&!vedaCustomizer\}/);
assert.match(app,/<WebsiteScreenGuide stage="publish"/);
assert.equal((app.match(/<WebsiteScreenGuide /g)||[]).length,1,'only one preview guide');
assert.match(server,/app\.post\("\/api\/website-guide", strictBody\(WEBSITE_GUIDE_SCHEMA, \{ maxBytes: 112 \* 1024 \}\), requireSignedIn, aiLimiters\.websiteGuide/);
assert.match(server,/isGuideStage\(value\.stage\) && isGuideIntent\(value\.intent\)/);
assert.match(validator,/export const WEBSITE_GUIDE_SCHEMA/);
console.log('PASS: 11 onboarding screens, 18 editor screens, owner-only wiring, scoped context, safe local fallback, authenticated bounded AI classification and capture-free privacy boundary.');

const layout=[[7,10,20,80,30,0],[0,20,60,80,30,1]];
const serialized=JSON.stringify(layout);
assert.deepEqual(parseVisualLayout(serialized),layout);
assert.equal(validVisualTarget(layout,1),true);
for(const target of [0,2,3,'1',null,1.5])assert.equal(validVisualTarget(layout,target),false);
assert.equal(localVisualTarget(layout,'continue','brand'),1);
for(const bad of ['{"image":"data:image/png;base64,abc"}','[[0,0,0,10,10,0,"private"]]', '[[99,0,0,10,10,0]]','[[0,-1,0,10,10,0]]','[[0,479,0,10,10,0]]','[[0,0,0,1,1,2]]','[[0,0,0,1,1,"0"]]','[]',JSON.stringify(Array(25).fill(layout[0]))])assert.equal(parseVisualLayout(bad),null);
assert.equal(validateBody({stage:'brand',question:'help',visual:serialized},WEBSITE_GUIDE_SCHEMA,2048).ok,true);
assert.equal(validateBody({stage:'brand',question:'help',visual:{screenshot:'private'}},WEBSITE_GUIDE_SCHEMA,2048).ok,false);
const image=renderVisualLayout(layout);
assert.deepEqual([...image.subarray(0,8)],[137,80,78,71,13,10,26,10]);
assert.equal(image.readUInt32BE(16),VISUAL_WIDTH);
assert.equal(image.readUInt32BE(20),VISUAL_HEIGHT);
const idat=image.indexOf(Buffer.from('IDAT'));
assert.equal(inflateSync(image.subarray(idat+4,idat+4+image.readUInt32BE(idat-4))).length,(VISUAL_WIDTH*3+1)*VISUAL_HEIGHT);
const capture=read('src/lib/captureBuilder.ts');
assert.match(capture,/root\.querySelectorAll/);
assert.match(capture,/root\.dataset\.khushiBuilder/);
assert.doesNotMatch(capture,/innerText|innerHTML|\.src\b|\.href\b|getDisplayMedia|querySelectorAll\(.*iframe/);
assert.equal((capture.match(/\.value\b/g)||[]).length,1,'only boolean emptiness check');
assert.match(capture,/el\.value\.trim\(\)\.length\?2:1/);
assert.match(capture,/PRIVATE\.test/);
assert.match(capture,/data-khushi-private/);
assert.match(component,/share only approved visible NEXORA builder/);
assert.match(component,/End Khushi voice and safe builder sharing/);
assert.match(component,/visual:JSON\.stringify\(shared\)/);
assert.match(component,/stage!=='payment'&&stage!=='booking'/);
assert.match(wizard,/ref=\{visualRoot\} data-khushi-builder="true"/);
assert.match(owner,/ref=\{visualRoot\} data-khushi-builder=\{currentStep\?'true':undefined\}/);
assert.match(server,/parseVisualLayout\(input\.visual\)/);
assert.match(server,/inlineData:\{mimeType:'image\/png',data:renderVisualLayout\(visual\)/);
assert.match(server,/validVisualTarget\(visual,value\.target\)/);
assert.match(component,/Talk to Khushi/);
assert.match(component,/MutationObserver/);
assert.match(component,/addEventListener\('scroll'/);
assert.match(component,/fieldAnswer\(semantic/);
assert.match(server,/parseBuilderContext\(input\.context/);
console.log('PASS: opt-in visual control map, bounded numeric protocol, generated PNG image, private-stage exclusion and validated control selection.');

import { FIELDS, fieldId, parseBuilderContext, fieldTarget, fieldAnswer, nextFieldTarget, isNextGuideQuestion } from '../src/lib/builderFieldGuide.ts';
const ctx={section:1,fields:[[fieldId('Salon name'),1,0],[fieldId('Business Tagline'),2,0]],focus:1};
assert.deepEqual(parseBuilderContext(JSON.stringify(ctx),2),ctx);
assert.equal(fieldTarget(ctx,'Mujhe yahan kya naam add karna hai?',()=>true),1);
assert.match(fieldAnswer(ctx,1,'Business details','hi'),/Tell us about your business.*Salon name.*Royal Glow Salon.*khaali/);
assert.match(fieldAnswer(ctx,2,'Business details','en'),/Business Tagline.*filled/);
for(const bad of [{...ctx,secret:'test'},{...ctx,focus:3},{...ctx,fields:[[1,1,0,'private'],[2,2,0]]},{...ctx,fields:[[999,1,0],[2,2,0]]},{...ctx,fields:[[0,1,0],[2,2,0]]}])assert.equal(parseBuilderContext(JSON.stringify(bad),2),null);
assert.equal(fieldId('private customer name'),0);
assert.ok(FIELDS.length>20);
console.log('PASS: bounded live metadata, exact Hindi/English field guidance and no arbitrary field content.');

// Live guidance selects the real next empty control, then a visible navigation action.
const live={section:1,fields:[[fieldId('Salon name'),2,0],[fieldId('Business Tagline'),1,0],[fieldId('Continue / Preview'),0,0]],focus:1};
assert.equal(nextFieldTarget(live,()=>true),2);
assert.equal(fieldTarget(live,'next',()=>true),2);
assert.equal(fieldTarget(live,'What is this box?',()=>true),1);
assert.equal(fieldTarget(live,'unrelated query',()=>true),null);
assert.equal(nextFieldTarget({...live,fields:[[fieldId('Salon name'),2,0],[fieldId('Business Tagline'),2,0],[fieldId('Continue / Preview'),0,0]]},()=>true,true),3);
assert.equal(nextFieldTarget(live,i=>i===3,true),3);
assert.equal(nextFieldTarget(live,i=>i===3),null);
assert.equal(nextFieldTarget({...live,fields:[[fieldId('Publish'),0,0]],focus:0},()=>true),null);
for(const q of ['next','Next step','ab kya karna hai?','आगे क्या'])assert.ok(isNextGuideQuestion(q));
for(const secret of ['OTP is 1234','password abc','api key abc'])assert.equal(safeGuideQuestion(secret),'');
assert.match(component,/isNextGuideQuestion\(text\)/);
assert.match(component,/ask\(transcript,true\)/);
assert.match(component,/pulseTarget\(highlighted.current\)/);
assert.match(wizard,/nextStepLabel=/);
assert.match(owner,/nextStepLabel=/);
import {isKhushiBuilderVoiceRequest,securityHeaders} from '../server/httpSecurityHeadersShared.js';
assert.equal(isKhushiBuilderVoiceRequest('/?khushiVoice=1','nexorasalon.online','GET'),true);
for(const path of ['/','/?khushiVoice=0','/?khushiVoice=1&app=1','/?site=demo&khushiVoice=1','/login?khushiVoice=1','/?khushiVoice=1&khushiVoice=1'])assert.equal(isKhushiBuilderVoiceRequest(path,'nexorasalon.online'),false);
assert.equal(isKhushiBuilderVoiceRequest('/?khushiVoice=1','other.example'),false);
assert.equal(isKhushiBuilderVoiceRequest('/?khushiVoice=1','nexorasalon.online','POST'),false);
const voicePolicy=Object.values(securityHeaders({allowMicrophone:true})).join(' ');
assert.match(voicePolicy,/microphone=\(self\)/);
assert.doesNotMatch(voicePolicy,/microphone=\(self "https:\/\/app\.dograh\.com"\)/);
console.log('PASS: ordered live Next guidance, privacy filter, voice opt-in scope, exact field targeting and no auto-publish.');

import {parseGuideHistory,safeConversationAnswer} from '../src/lib/websiteGuide.ts';
assert.deepEqual(parseGuideHistory(JSON.stringify([{role:'user',text:'Kaunsa field?'},{role:'assistant',text:'Salon name box.'}])),[{role:'user',text:'Kaunsa field?'},{role:'assistant',text:'Salon name box.'}]);
for(const value of ['{"role":"user"}','[{"role":"system","text":"test"}]','[{"role":"user","text":"OTP: 1234"}]','[{"role":"user","text":"help","extra":"data"}]'])assert.equal(parseGuideHistory(value),null);
assert.equal(safeConversationAnswer('Salon name box.'),'Salon name box.');assert.equal(safeConversationAnswer('OTP: 1234'),'');
assert.match(component,/onPointerMove=\{dragMove\}/);assert.doesNotMatch(component,/khushi-message-panel|Open messages|Minimize messages|Share safe builder view/);assert.match(component,/conversation-ai/);assert.match(server,/safeConversationAnswer\(value.answer\)/);
console.log('PASS: bounded conversation protocol, movable launcher and provider answer path.');

import {isDesignGuideStage,MAX_DESIGN_FRAME_CHARS,stripDesignJpegMetadata} from '../src/lib/designGuideProtocol.js';
import {parseDesignFrame} from '../server/designGuideFrame.ts';
assert.equal(isDesignGuideStage('brand'),true);assert.equal(isDesignGuideStage('publish'),true);for(const stage of ['booking','payment','location','social','account'])assert.equal(isDesignGuideStage(stage),false);
for(const bad of [null,{},'https://example.com/a.jpg','data:image/jpeg;base64,aaa','a'.repeat(MAX_DESIGN_FRAME_CHARS+4),Buffer.from('<svg></svg>').toString('base64')])assert.equal(parseDesignFrame(bad),null);
assert.match(server,/parseDesignFrame\(input.designFrame\)/);assert.match(server,/inlineData:\{mimeType:'image\/jpeg',data:design\}/);assert.match(component,/designConsent&&visualRoot/);assert.match(component,/captureBuilderDesign\(visualRoot.current,snap,designMedia,controller.signal\)/);
const vision=read('src/lib/builderVision.ts');assert.doesNotMatch(vision,/getDisplayMedia|getUserMedia|contentDocument|innerHTML|innerText|captureStream|\.value\b/);assert.match(vision,/root\.dataset\.khushiBuilder/);assert.match(vision,/data-khushi-private/);assert.match(vision,/ctx.drawImage\(img/);assert.match(vision,/img.crossOrigin='anonymous'/);assert.match(app,/ref=\{previewGuideRoot\} data-khushi-builder="true"/);
console.log('PASS: consented visual raster protocol, restricted scopes, first-party rendered-media capture, no tab or raw input capture.');

const jpegFixture='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAYACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDlqKKK+dP2QKKKKACiiigAooooA//Z';
assert.equal(parseDesignFrame(jpegFixture),jpegFixture);const badDimensions=Buffer.from(jpegFixture,'base64');const marker=badDimensions.indexOf(Buffer.from([255,192]));assert.ok(marker>0);badDimensions.writeUInt16BE(769,marker+5);assert.equal(parseDesignFrame(badDimensions.toString('base64')),null);
const extraMetadata=Buffer.concat([Buffer.from(jpegFixture,'base64').subarray(0,2),Buffer.from([255,225,0,4,0,0]),Buffer.from(jpegFixture,'base64').subarray(2)]);assert.equal(parseDesignFrame(extraMetadata.toString('base64')),null);
const iccMetadata=Buffer.concat([Buffer.from(jpegFixture,'base64').subarray(0,2),Buffer.from([255,226,0,8,73,67,67,0,1,1]),Buffer.from(jpegFixture,'base64').subarray(2)]);assert.equal(parseDesignFrame(iccMetadata.toString('base64')),null);assert.equal(stripDesignJpegMetadata(iccMetadata.toString('base64')),jpegFixture);assert.equal(parseDesignFrame(stripDesignJpegMetadata(extraMetadata.toString('base64'))),jpegFixture);assert.equal(stripDesignJpegMetadata('not a jpeg'),null);
assert.equal(validateBody({stage:'brand',question:'Logo?',designFrame:jpegFixture,conversation:'1'},WEBSITE_GUIDE_SCHEMA,112*1024).ok,true);

// A reply and its highlight are atomic: accept the provider's validated control, including null.
assert.match(component,/selected=shared&&'target' in value&&validVisualTarget\(shared,value.target\)\?value.target:null/);
assert.doesNotMatch(component,/selected=selected\?\?\(shared&&'target' in value/);
assert.match(vision,/await Promise\.all[\s\S]*?signal.aborted\|\|isDocumentHidden\(\)/,'visibility is rechecked after asynchronous image reads');
console.log('PASS: post-await privacy guard and answer/highlight consistency.');

assert.match(component,/function indianFemaleVoice/);
assert.match(component,/utterance\.voice=selected/);
assert.match(component,/mic\.onstart=\(\)=>/);
assert.match(component,/startMic\(true,true,true\)/);
assert.match(component,/if\(!shareVisual\(\)\)/,'one-click call grants scoped field sharing before recognition');
assert.match(component,/setDesignConsent\(canDesign\)/);
assert.doesNotMatch(component,/window\.confirm|window\.location\.assign|setExpanded/,'no reload or extra panel');
assert.match(component,/beginVoice\(\)/);
assert.match(component,/h-14 w-14/);
console.log('PASS: explicit voice call, mic permission before welcome, selected Indian female voice and compact voice controls.');

// Whole-page checks are model based, not a scan of just the viewport.
// The CLI suite is launched by plain Node; use the installed TS loader for
// the application module's extensionless TypeScript imports, not runner flags.
const {tsImport}=await import('tsx/esm/api');
const {builderStepMissing,stepCompletion}=await tsImport('../src/lib/builderStepCompletion.ts',import.meta.url);
const profile={businessName:'Salon',ownerPhotoUrl:'/templates/photo.png',ownerName:'Owner',phone:'9876543210',whatsapp:'9876543210',email:'',city:'Jaipur',address:'Test street',tagline:'Tagline',about:'Story',logoUrl:'/templates/logo.png',photoGallery:[{url:'/templates/gallery.png'}],subdomain:'salon-test',serviceCatalogueInitialized:true};
const data={profile,services:[],stylists:[]};
assert.deepEqual(builderStepMissing('wizard',3,data),[]);
assert.deepEqual(builderStepMissing('wizard',3,{...data,profile:{...profile,ownerPhotoUrl:'',tagline:'   '}}),['Upload public profile photo','Business Tagline']);
assert.deepEqual(builderStepMissing('wizard',3,{...data,profile:{...profile,email:'invalid'}}),['Business email (optional)']);
assert.deepEqual(builderStepMissing('wizard',3,{...data,candidate:' '}),['Salon name']);
assert.deepEqual(builderStepMissing('wizard',4,data),[]);
assert.ok(builderStepMissing('wizard',5,data).includes('Add service'));
assert.ok(builderStepMissing('wizard',7,data).includes('Add staff'));
assert.ok(builderStepMissing('wizard',11,data).includes('Add service'),'restored review cannot bypass required earlier steps');
assert.equal(stepCompletion(['Upload public profile photo']).missing[0],fieldId('Upload public profile photo'));
assert.equal(stepCompletion(['unknown label']).busy,true,'unmapped requirement fails closed');
assert.deepEqual(builderStepMissing('wizard',6,data),[],'optional social links do not block onboarding');
assert.deepEqual(builderStepMissing('wizard',9,data),[],'payment access is not forced or invented');
console.log('PASS: whole-step completion, photo and content checks, optional email, restored review safety and fail-closed status.');

