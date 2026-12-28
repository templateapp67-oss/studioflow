import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
assert.match(owner,/guideEnabled && actorRole==='owner' && activeAllowed && currentStep && guideStage/);
assert.match(app,/guideEnabled=\{!clientPreview&&!archCustomizer&&!vedaCustomizer\}/);
assert.match(app,/<WebsiteScreenGuide stage="publish"/);
assert.match(app,/<WebsiteScreenGuide stage="preview"/);
assert.match(server,/app\.post\("\/api\/website-guide", strictBody\(WEBSITE_GUIDE_SCHEMA, \{ maxBytes: 2048 \}\), requireSignedIn, aiLimiters\.websiteGuide/);
assert.match(server,/isGuideStage\(value\.stage\) && isGuideIntent\(value\.intent\)/);
assert.match(validator,/export const WEBSITE_GUIDE_SCHEMA/);
console.log('PASS: 11 onboarding screens, 18 editor screens, owner-only wiring, scoped context, safe local fallback, authenticated bounded AI classification and capture-free privacy boundary.');
