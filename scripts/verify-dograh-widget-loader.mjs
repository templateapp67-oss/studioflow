import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { homepageVoiceFrame } from '../worker/homepageVoiceFrame.js';
import { securityHeaders } from '../server/httpSecurityHeadersShared.js';

const source = readFileSync('public/dograh-widget-loader.js', 'utf8');

class FixedDate extends Date {
  constructor(...args) {
    super(...(args.length ? args : ['2026-12-23T19:00:00.000Z']));
  }
}

function executeLoader({ hostname, existingWidget = false, href, authKeys = [], sessionKeys = [], storageBlocked = false, tenantStorefront = false, publishedSlug = 'my-salon', publishedSite = {} } = {}) {
  const appended = [];
  const created = [];
  const location = new URL(href || `https://${hostname || 'nexorasalon.online'}/#temporary-secret`);
  const document = {
    getElementById(id) {
      if (id === 'nexora-published-site-data' && tenantStorefront) return {textContent:JSON.stringify({slug:publishedSlug,site:publishedSite})};
      return id === 'dograh-widget' && existingWidget ? { id } : null;
    },
    querySelector(selector) {
      assert.equal(selector, 'meta[name="nexora-public-tenant-storefront"][content="true"]');
      return tenantStorefront ? { content: 'true' } : null;
    },
    createElement(tag) {
      const element = {
        tagName: tag.toUpperCase(),
        attributes: {},
        style: {},
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        addEventListener(name, callback) { (this.listeners ||= {})[name] = callback; },
        appendChild(child) {
          (this.children ||= []).push(child);
        },
      };
      created.push(element);
      return element;
    },
    head: {
      appendChild(script) {
        appended.push(script);
      },
    },
    body: {
      appendChild(element) {
        appended.push(element);
      },
    },
  };
  const storage = keys => ({ length: keys.length, key: index => keys[index] });
  const window = { location, localStorage: storage(authKeys), sessionStorage: storage(sessionKeys), setTimeout() { return 1; } };
  if (storageBlocked) Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
  const context = {
    window,
    document,
    Date: FixedDate,
    Intl,
    JSON,
    URLSearchParams,
    TextEncoder,
  };
  vm.runInNewContext(source, context, { filename: 'dograh-widget-loader.js' });
  return { appended, created, window };
}

{
  const { appended, created } = executeLoader({ hostname: 'NEXORASALON.ONLINE' });
  const scripts = created.filter(element => element.id === 'dograh-widget');
  assert.equal(scripts.length, 1, 'the canonical host creates exactly one Dograh script');
  const script = scripts[0];
  assert.equal(script.id, 'dograh-widget');
  const planButton = created.find(element => element.id === 'nexora-plan-assistant-button');
  assert.ok(planButton, 'the dedicated Hindi plan-assistant button is rendered on eligible public pages');
  assert.equal(planButton.type, 'button');
  assert.equal(planButton.disabled, true, 'the custom button waits until the Dograh API is ready');
  assert.match(planButton.textContent, /प्लान जानें/);
  const disclosure = created.find(element => element.id === 'nexora-dograh-disclosure');
  assert.ok(disclosure, 'the widget disclosure is rendered beside the launcher');
  assert.match(disclosure.children[0].textContent, /25% advance.*Confirmation follows verified payment/, 'disclosure states the real secure checkout boundary');
  assert.equal(created.find(element => element.id === 'nexora-ai-book-appointment').attributes.href, '/customer-app?tab=explore&voice_booking=1', 'marketing page opens the real directory');
  assert.equal(script.async, true);
  const widgetUrl = new URL(script.src);
  assert.equal(widgetUrl.origin, 'https://app.dograh.com');
  assert.equal(widgetUrl.pathname, '/embed/dograh-widget.js');
  assert.ok(widgetUrl.searchParams.get('token')?.startsWith('emb_'), 'the public embed token is present without printing it');
  assert.equal(widgetUrl.searchParams.get('environment'), 'production');
  assert.equal(widgetUrl.searchParams.get('apiEndpoint'), 'https://api.dograh.com');

  const context = JSON.parse(script.attributes['data-dograh-context']);
  assert.equal(context.booking_checkout_available,false,'initial public context is informational, before SDK callbacks');
  assert.equal(context.booking_checkout_scope,'platform_information');
  assert.equal(context.page_url, 'https://nexorasalon.online/', 'private query and fragment data must not be sent to Dograh');
  assert.equal(context.today, '2026-12-24', 'the agent receives the India-local date, including the UTC day-boundary case');
  assert.ok(!JSON.stringify(context).includes('private@example.invalid'));
  assert.ok(!JSON.stringify(context).includes('temporary-secret'));
}

{
  const { appended, created } = executeLoader({ hostname: 'preview.nexorasalon.vercel.app' });
  assert.equal(created.filter(element => element.id === 'dograh-widget').length, 0, 'preview hosts must not create the Dograh script');
}

{
  const { appended, created } = executeLoader({ hostname: 'nexorasalon.online.evil.example' });
  assert.equal(created.filter(element => element.id === 'dograh-widget').length, 0, 'hostname suffix lookalikes must not load the widget');
}

{
  const { appended, created } = executeLoader({ hostname: 'nexorasalon.online', existingWidget: true });
  assert.equal(created.filter(element => element.id === 'dograh-widget').length, 0, 'an existing Dograh script must prevent duplicate injection');
}

{
  const { created, window } = executeLoader({ href: 'https://nexorasalon.online/pricing' });
  const script = created.find(element => element.id === 'dograh-widget');
  const button = created.find(element => element.id === 'nexora-plan-assistant-button');
  let statusListener;
  let starts = 0;
  let ends = 0;
  window.DograhWidget = {
    onStatusChange(callback) { statusListener = callback; },
    onError() {},
    start() { starts += 1; },
    end() { ends += 1; },
  };
  script.listeners.load();
  assert.equal(button.disabled, false, 'button enables after Dograh API is ready');
  button.listeners.click();
  assert.equal(starts, 1, 'first click starts the voice assistant');
  statusListener('connecting');
  button.listeners.click();
  assert.equal(ends, 1, 'click while connecting ends the voice session');
  statusListener('connected');
  button.listeners.click();
  assert.equal(ends, 2, 'click while connected ends the voice session');
  statusListener('failed');
  button.listeners.click();
  assert.equal(starts, 2, 'click after failure retries the voice session');
}

for (const path of [
  '/pricing',
  '/salon-os',
  '/about',
  '/salon-onboarding',
  '/salon-growth',
  '/partner-rewards',
  '/growth-partner-rewards',
  '/privacy',
]) {
  const { created } = executeLoader({ href: `https://nexorasalon.online${path}` });
  assert.equal(created.filter(element => element.id === 'dograh-widget').length, 1, `public marketing route ${path} must include the website assistant`);
  assert.ok(created.some(element => element.id === 'nexora-plan-assistant-button'), `public marketing route ${path} must show the dedicated assistant button`);
}

for (const href of [
  'https://nexorasalon.online/#access_token=private',
  'https://nexorasalon.online/#error=private',
  'https://nexorasalon.online/?owner=1',
  'https://nexorasalon.online/?site=private',
  'https://nexorasalon.online/?app=customer',
  'https://nexorasalon.online/owner',
  'http://nexorasalon.online/',
]) {
  assert.equal(executeLoader({ href }).created.filter(element => element.id === 'dograh-widget').length, 0, 'private or non-public document must not load Dograh');
}

for (const href of [
  'https://nexorasalon.online/?utm_source=google&utm_campaign=winter',
  'https://nexorasalon.online/?ref=partner-123',
]) {
  assert.equal(executeLoader({ href }).created.filter(element => element.id === 'dograh-widget').length, 1, 'public campaign and referral URLs must retain the widget');
}

for (const options of [
  { authKeys: ['studioflow_supabase_session'] },
  { authKeys: ['sb-example-auth-token.0'] },
  { sessionKeys: ['studioflow_supabase_session-code-verifier'] },
  { storageBlocked: true },
]) {
  assert.equal(executeLoader(options).created.filter(element => element.id === 'dograh-widget').length, 0, 'auth state or unknown storage must prevent Dograh');
}

{
  const { created } = executeLoader({ href: 'https://nexorasalon.online/my-salon', tenantStorefront: true });
  assert.equal(created.filter(element => element.id === 'dograh-widget').length, 1, 'published tenant SSR marker enables the widget on a public salon page');
  assert.equal(created.find(element => element.id === 'nexora-ai-book-appointment').attributes.href, '/customer-app?site=my-salon&voice_booking=1', 'published salon opens its own secure booking checkout');
}
{
  const { created } = executeLoader({ href: 'https://nexorasalon.online/customer-app?tab=bookings', tenantStorefront: true });
  assert.equal(created.filter(element => element.id === 'dograh-widget').length, 0, 'customer routes remain excluded even if a marker is present');
}
{
  const { created } = executeLoader({ href: 'https://nexorasalon.online/my-salon', tenantStorefront: true, publishedSlug: 'https://evil.example' });
  assert.equal(created.find(element => element.id === 'nexora-ai-book-appointment').attributes.href, '/customer-app?tab=explore&voice_booking=1', 'invalid SSR slug cannot redirect off-site');
}
// Exercise every currently supported published template with a distinct salon, not demo or account data.
const templateIds = [...readFileSync('src/types.ts', 'utf8').match(/export type BusinessTypeId =([\s\S]*?);/)[1].matchAll(/'([a-z_]+)'/g)].map(match => match[1]);
assert.equal(templateIds.length, 16, 'every current website template is covered');
for (const [index, businessType] of templateIds.entries()) {
  const slug = 'salon-' + index;
  const site = {
    profile: {businessType, businessName: 'Unique salon ' + index, city: 'Jaipur', address: 'Published Road', workingHoursMonFri: '10am–6pm', phone: '+91 90000 00000', email: 'private-account@example.invalid', ownerName: 'Private owner', branches: [{id:'branch-1', name:'Main branch', address:'Branch road', city:'Jaipur', isActive:true, operatingHours:[{day:'Monday',enabled:true,fromTime:'10:00',toTime:'18:00'}]}, {id:'branch-2',name:'Inactive branch',isActive:false}]},
    services: [{id:'svc',name:'Unique treatment ' + index,price:500+index,durationMinutes:40,branchIds:['branch-1'],clinicServiceApproved:true,clinicPublicationStatus:'published',clinicFeeStatus:'verified',clinicPriceVerified:true}, {id:'hidden',name:'Hidden service',mensHidden:true,price:100}, {id:'demo',name:'Demo sample',clinicDemoData:true,price:999}],
    stylists:[{name:'Sample staff',isTemplateSeed:true,phone:'SECRET_PHONE',commissionRate:25},{name:'Published professional',role:'Stylist',phone:'SECRET_PHONE',commissionRate:25}], clients:[{name:'Private client'}], booking:{token:'PRIVATE_BOOKING'}
  };
  const {created} = executeLoader({href:'https://nexorasalon.online/?site='+slug,tenantStorefront:true,publishedSlug:slug,publishedSite:site});
  const script = created.find(element=>element.id==='dograh-widget');
  const context = JSON.parse(script.attributes['data-dograh-context']);
  assert.equal(context.salon_slug,slug);
  assert.equal(context.booking_checkout_available,true,'published tenant retains secure manual checkout guidance');
  assert.equal(context.booking_checkout_scope,'published_salon');
  assert.equal(context.salon_display_name,'Unique salon '+index);
  assert.equal(JSON.parse(context.salon_details).category,businessType);
  assert.deepEqual(JSON.parse(context.salon_services_1), [['Unique treatment '+index,500+index,40,'Main branch']]);
  assert.match(context.salon_branches,/Main branch/);
  assert.deepEqual(JSON.parse(context.salon_team),[['Published professional','Stylist']]);
  assert.doesNotMatch(JSON.stringify(context),/Private owner|private-account|Sample staff|SECRET_PHONE|Private client|PRIVATE_BOOKING|Hidden service|Demo sample|Inactive branch/);
  assert.equal(created.find(element=>element.id==='nexora-ai-book-appointment').attributes.href,'/customer-app?site='+slug+'&voice_booking=1');
  assert.match(created.find(element=>element.id==='nexora-plan-assistant-button').textContent,/रिसेप्शनिस्ट/);
}
{
  const publishedSite={profile:{businessType:'skincare_clinic',businessName:'Clinic'},services:[{id:'unknown',name:'Consultation',price:1000,clinicServiceApproved:true,clinicPublicationStatus:'published',clinicFeeStatus:'unverified'}, {id:'draft',name:'Unapproved treatment',price:2000}]};
  const {created}=executeLoader({href:'https://nexorasalon.online/?site=clinic',tenantStorefront:true,publishedSlug:'clinic',publishedSite});
  const data=JSON.parse(created.find(e=>e.id==='dograh-widget').attributes['data-dograh-context']);
  assert.deepEqual(JSON.parse(data.salon_services_1),[['Consultation',null,null]]);
  assert.doesNotMatch(JSON.stringify(data),/Unapproved treatment/);
  assert.deepEqual(JSON.parse(data.salon_details).listed_hours,[]);
}
{
  const publishedSite={profile:{businessName:'Big salon'},services:Array.from({length:250},(_,i)=>({id:String(i),name:'सेवा '.repeat(20)+i,price:500,durationMinutes:20}))};
  const {created}=executeLoader({href:'https://nexorasalon.online/?site=big',tenantStorefront:true,publishedSlug:'big',publishedSite});
  const data=JSON.parse(created.find(e=>e.id==='dograh-widget').attributes['data-dograh-context']);
  assert.equal(data.salon_list_partial,true);
  assert.ok(new TextEncoder().encode(JSON.stringify(data)).length < 8192,'Dograh conversation context stays within its total byte limit');
  for(const key of ['salon_services_1','salon_services_2','salon_services_3','salon_branches'])assert.ok(data[key].length<2000,'Dograh per-variable length remains bounded');
}
console.log('PASS: Dograh loader is canonical-host-only, public-tenant-scoped, idempotent, preview-isolated and does not forward URL query or fragment data.');

const uiSource = readFileSync('public/nexora-voice-ui.js', 'utf8');
const uiCss = readFileSync('src/styles/nexora-voice-ui.css', 'utf8');
function executeUi({tenant=false, eligible=true, homepage=false, native=false, href='https://nexorasalon.online/'}={}) {
 const elements=new Map(), observers=new Map(), timers=[];
 const make=(id, text='')=>{const e={id,textContent:text,attributes:{},hidden:false,removed:false,setAttribute(n,v){this.attributes[n]=v},getAttribute(n){return this.attributes[n]},addEventListener(){},remove(){this.removed=true}};elements.set(id,e);return e};
 const button=make('nexora-plan-assistant-button','प्लान जानें'), disclosure=make('nexora-dograh-disclosure');
 disclosure.firstElementChild={textContent:'Existing booking help'};
 const error=make('nexora-dograh-error');
 const booking=make('nexora-ai-book-appointment','Find a salon & book');
 booking.setAttribute('href',tenant?'/customer-app?site=salon&voice_booking=1':'/customer-app?tab=explore&voice_booking=1');
 const root=make('root');
 if(eligible)make('dograh-widget');
 if(native)make('dograh-widget-cta');
 if(homepage){make('public-home-title');make('public-main-content');}
 if(tenant)make('nexora-published-site-data',JSON.stringify({slug:'salon'}));
 let scope=null;
 const window={location:new URL(href),DograhWidget:{setContext(x){scope=x}},setTimeout(cb){timers.push(cb)},clearTimeout(){}};
 const document={documentElement:root,querySelector(){return tenant?{}:null},getElementById:id=>elements.get(id)||null,createElement:()=>make('new'),body:{appendChild(e){elements.set(e.id,e)}}};
 class MutationObserver{constructor(cb){this.cb=cb}observe(el){observers.set(el,this.cb)}}
 vm.runInNewContext(uiSource,{window,document,MutationObserver,URLSearchParams,JSON,encodeURIComponent});
 return {button,disclosure,error,booking,root,status:elements.get('nexora-voice-status'),fallback:elements.get('nexora-home-voice-fallback'),scope,observers,elements,document,timers};
}
{
 const a=executeUi();
 assert.equal(a.button.removed,true,'duplicate launcher is removed');
 assert.equal(a.disclosure.removed,true,'marketing booking panel is removed');
 assert.equal(a.status.hidden,true,'no default error warning');
 assert.equal(a.scope.booking_checkout_scope,'platform_information');
 assert.equal(a.scope.booking_checkout_available,false);
 a.error.textContent='Microphone access blocked/unavailable. Chrome Site Settings';
 a.observers.get(a.error)();
 assert.match(a.status.textContent,/allow microphone access.*Retry/);
 assert.doesNotMatch(a.status.textContent,/Chrome Site Settings|25%/);
 assert.equal(a.status.hidden,false);
 a.button.textContent='कनेक्ट हो रहा है…';a.observers.get(a.button)();
 assert.equal(a.status.hidden,true,'retry clears the message');
}
{
 const a=executeUi({tenant:true});
 assert.equal(a.button.removed,true);
 assert.equal(a.disclosure.removed,false,'tenant secure booking link retained');
 assert.equal(a.root.attributes['data-nexora-voice-tenant'],'true');
 assert.equal(a.booking.textContent,'Book appointment');
 assert.equal(a.scope,null,'tenant context unchanged');
}
assert.equal(executeUi({eligible:false}).status,undefined,'private/preview surfaces without bootstrap are untouched');

{
 const a=executeUi({eligible:false,homepage:true});
 assert.ok(a.fallback,'a public homepage remains able to launch voice even if the provider script was suppressed');
 assert.equal(a.fallback.attributes.src,'https://www.nexorasalon.online/_nexora/voice-frame');
 assert.equal(a.fallback.attributes.href,undefined,'never open another page');
 assert.equal(a.fallback.attributes.sandbox,'allow-scripts allow-same-origin');
 assert.match(a.fallback.attributes.allow,/microphone https:\/\/www\.nexorasalon\.online/);
 assert.equal(a.fallback.attributes.referrerpolicy,'origin');
 assert.equal(a.fallback.attributes['data-frame-ready'],'false','hide an unconfirmed iframe');
 assert.ok(a.elements.get('nexora-home-voice-retry'),'parent retry remains visible');
 assert.equal(a.status,undefined,'fallback does not initialize vendor script or call controls');
 const update=a.observers.get(a.document.body);
 update();
 assert.equal(a.elements.get('nexora-home-voice-fallback'),a.fallback,'fallback is idempotent');
 a.elements.delete('public-home-title');
 update();
 assert.equal(a.fallback.removed,true,'leaving the public homepage removes the fallback');
}
assert.ok(executeUi({homepage:true,eligible:false,href:'https://nexorasalon.online/?utm_source=facebook'}).fallback);
for(const options of [
 {homepage:false}, {homepage:true,tenant:true},
 {homepage:true,href:'https://nexorasalon.online/?app=1'},
 {homepage:true,href:'https://nexorasalon.online/#access_token=private'},
 {homepage:true,href:'https://nexorasalon.online/login'},
 {homepage:true,href:'https://nexorasalon.online.evil.example/'},
 {homepage:true,href:'http://nexorasalon.online/'}
])assert.equal(executeUi(options).fallback,undefined,'no fallback on private or unrelated documents');
assert.equal(executeUi({homepage:true,native:true}).fallback,undefined,'existing native widget retains ownership');
{
 const a=executeUi({homepage:true});
 assert.equal(a.fallback,undefined,'wait for the native widget first');
 a.timers[0]();
 assert.ok(a.elements.get('nexora-home-voice-fallback'),'timeout selects the isolated voice frame');
}
assert.match(uiCss,/body:has\(#nexora-home-voice-fallback\) #dograh-widget-root/,'late native widget stays hidden');
assert.doesNotMatch(uiSource,/app\.dograh\.com\/share|_blank|window\.open/,'no hosted share-page navigation');
{
 const frameUrl='https://www.nexorasalon.online/_nexora/voice-frame';
 const reqHeaders={'Sec-Fetch-Dest':'iframe','Sec-Fetch-Site':'same-site'};
 const response=await homepageVoiceFrame(new Request(frameUrl,{headers:reqHeaders}),async()=>source);
 assert.equal(response.status,200);
 const retryHeaders={...reqHeaders,'Sec-Fetch-Site':'same-origin'};
 const retryResponse=await homepageVoiceFrame(new Request(frameUrl,{headers:retryHeaders}),async()=>source);
 assert.equal(retryResponse.status,200,'same-origin iframe retry remains available');
 assert.equal(retryResponse.headers.get('Content-Security-Policy'),response.headers.get('Content-Security-Policy'),'retry preserves exact frame ancestor and CSP');
 for(const site of ['cross-site','none',''])assert.equal(homepageVoiceFrame(new Request(frameUrl,{headers:{...reqHeaders,'Sec-Fetch-Site':site}})).status,404,'unrelated initiators rejected');
 assert.equal(homepageVoiceFrame(new Request(frameUrl,{headers:{...retryHeaders,'Sec-Fetch-Dest':'document'}})).status,404,'top-level same-origin navigation rejected');
 const html=await response.text();
 const originalEmbed=source.match(/widgetScript\.src = '([^']+)'/)[1];
 assert.ok(html.includes(new URL(originalEmbed).href),'same published Dograh embed, no new provider');
 assert.equal((await homepageVoiceFrame(new Request(frameUrl,{headers:reqHeaders}),async()=>'' )).status,503,'missing provider config fails closed');
 assert.ok(html.includes('platform_information'));
 assert.doesNotMatch(html,/localStorage|sessionStorage|parent\.document|app\.dograh\.com\/share/);
 assert.match(response.headers.get('Content-Security-Policy'),/frame-ancestors https:\/\/nexorasalon\.online/);
 assert.match(response.headers.get('Permissions-Policy'),/microphone=\(self/);
 assert.equal(response.headers.get('Cache-Control'),'no-store');
 assert.equal(homepageVoiceFrame(new Request(frameUrl)).status,404);
 for(const path of ['/_nexora/voice-frame','/_nexora/builder-voice-frame','/_nexora/booking-voice-frame']){
   const target='https://www.nexorasalon.online'+path;
   // Old embedded browsers may omit either or both Fetch Metadata headers.
   for(const headers of [{Referer:'https://nexorasalon.online/'},{Referer:'https://nexorasalon.online/','Sec-Fetch-Dest':'iframe'},{Referer:'https://nexorasalon.online/','Sec-Fetch-Site':'same-site'}]){
     const legacy=await homepageVoiceFrame(new Request(target,{headers}),async()=>source);
     assert.equal(legacy.status,200);
     assert.match(legacy.headers.get('Content-Security-Policy'),/frame-ancestors https:\/\/nexorasalon\.online/);
     assert.equal(legacy.headers.get('Referrer-Policy'),'no-referrer');
   }
   for(const headers of [{Referer:'https://attacker.invalid/'},{Referer:'https://nexorasalon.online.evil.invalid/'},{Referer:'https://nexorasalon.online/login?token=private'},{Referer:'https://nexorasalon.online/','Sec-Fetch-Site':'cross-site'},{Referer:'https://nexorasalon.online/','Sec-Fetch-Dest':'document'}])assert.equal(homepageVoiceFrame(new Request(target,{headers}),async()=>source).status,404);
 }
 assert.equal(homepageVoiceFrame(new Request(frameUrl+'?token=private',{headers:reqHeaders})).status,404);
 assert.equal(homepageVoiceFrame(new Request(frameUrl,{method:'POST',headers:reqHeaders})).status,404);
 assert.equal(homepageVoiceFrame(new Request('https://www.nexorasalon.online/login')),null,'canonical routing remains unchanged elsewhere');
 assert.equal(homepageVoiceFrame(new Request('https://nexorasalon.online/_nexora/voice-frame')),null);
 const parent=securityHeaders({allowDograhWidget:true,allowHomepageVoiceFrame:true});
 assert.match(parent['Permissions-Policy'],/microphone=\(self "https:\/\/app\.dograh\.com" "https:\/\/www\.nexorasalon\.online"\)/);
 assert.match(parent['Content-Security-Policy'],/frame-src[^;]*https:\/\/www\.nexorasalon\.online/);
 assert.doesNotMatch(securityHeaders()['Content-Security-Policy'],/www\.nexorasalon\.online/);
 assert.ok(securityHeaders()['Permissions-Policy'].includes('microphone=()'));
}
console.log('PASS: one in-page voice launcher, original provider, isolated frame, strict scope, no external navigation.');

assert.match(uiCss,/#nexora-plan-assistant-button,[\s\S]*display: none !important/);
assert.doesNotMatch(uiSource,/getDisplayMedia|getUserMedia|api\.start\(|api\.end\(|emb_[A-Za-z0-9_-]+/,'adapter does not access media or credentials');
const appShell=readFileSync('index.html','utf8'),renderer=readFileSync('server/storefrontRenderer.tsx','utf8');
for(const file of [appShell,renderer])assert.ok(file.indexOf('dograh-widget-loader.js')<file.indexOf('nexora-voice-ui.js'),'UI adapter follows original bootstrap');
console.log('PASS: single native launcher, no marketing booking popup, scoped tenant checkout and recoverable microphone notice.');

const entry=readFileSync('src/main.tsx','utf8');
assert.ok(entry.includes("import './styles/nexora-voice-ui.css'"),'voice CSS must be bundled by Vite into the hashed entry stylesheet');
assert.doesNotMatch(appShell,/href="\/nexora-voice-ui\.css/,'no standalone stylesheet may replace the prerendered Vite entry stylesheet');
const prerender=readFileSync('scripts/prerender-public.tsx','utf8');
assert.ok(prerender.includes('const voiceScripts ='),'prerender must reuse the same-origin voice bootstraps from the built shell');
assert.equal((prerender.match(/\$\{voiceScripts\}/g)||[]).length,4,'salon-os, pricing, privacy and ecosystem documents include the same two voice scripts');
console.log('PASS: bundled voice CSS and prerendered public voice script wiring.');


