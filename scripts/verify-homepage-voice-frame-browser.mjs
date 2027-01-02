import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homepageVoiceFrame } from '../worker/homepageVoiceFrame.js';
import { securityHeaders } from '../server/httpSecurityHeadersShared.js';
import { build } from 'esbuild';

// No real provider requests, paid calls, credentials or microphones are used.
export async function verifyHomepageVoiceFrameBrowser(browser) {
 const css=readFileSync('src/styles/nexora-voice-ui.css','utf8');
 const loader=readFileSync('public/dograh-widget-loader.js','utf8');
 const parent='https://nexorasalon.online/';
 const frameURL='https://www.nexorasalon.online/_nexora/voice-frame';
 for(const scenario of ['script-failure','hidden-launcher','frame-blocked','anonymous']){
  const signedIn=scenario!=='anonymous';
  const context=await browser.newContext({viewport:scenario==='frame-blocked'?{width:768,height:1024}:{width:390,height:844}});
  try {
   if(signedIn)await context.addInitScript(()=>{if(location.origin==='https://nexorasalon.online')localStorage.setItem('studioflow_supabase_session','fixture-only-no-real-data')});
   const page=await context.newPage();
   let providerRequests=0;
   let frameRequests=0;
   await context.route('**/*',async route=>{
    const url=route.request().url();
    if(url===parent)return route.fulfill({status:200,headers:{'Content-Type':'text/html',...securityHeaders({allowDograhWidget:true,allowHomepageVoiceFrame:true})},body:'<!doctype html><html><head><link rel="stylesheet" href="/voice-fixture.css"></head><body><main id="public-main-content"><h1 id="public-home-title">NEXORA</h1></main><script defer src="/dograh-widget-loader.js"></script><script defer src="/nexora-voice-ui.js"></script></body></html>'});
    if(url===parent+'voice-fixture.css')return route.fulfill({contentType:'text/css',body:css});
    if(url===frameURL){
     frameRequests++;
     // Playwright fulfills intercepted requests before the network stack can
     // reliably attach Fetch Metadata. Model the two real navigation cases
     // explicitly; the route unit suite separately rejects all other values.
     // The retry must still be a real browser reload, verified by request counts.
     if(scenario==='frame-blocked'&&frameRequests===1)return route.abort('failed');
     const fetchSite=frameRequests===1?'same-site':'same-origin';
     const res=await homepageVoiceFrame(new Request(url,{headers:scenario==='frame-blocked'?{Referer:'https://nexorasalon.online/'}:{'Sec-Fetch-Dest':'iframe','Sec-Fetch-Site':fetchSite}}),async()=>loader);
     assert.equal(res.status,200,`voice frame request ${frameRequests} (${fetchSite}) must be accepted`);
     return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});
    }
    if(url===parent+'dograh-widget-loader.js'||url===parent+'nexora-voice-ui.js')return route.fulfill({contentType:'application/javascript',body:readFileSync('public/'+new URL(url).pathname.slice(1),'utf8')});
    if(url.startsWith('https://app.dograh.com/embed/dograh-widget.js')){
     providerRequests++;
     if(scenario==='script-failure' && providerRequests===1)return route.abort('failed');
     if(scenario==='hidden-launcher' && providerRequests===1)return route.fulfill({contentType:'application/javascript',body:"(()=>{const b=document.createElement('button');b.id='dograh-widget-cta';b.style.display='none';document.body.append(b);window.DograhWidget={setContext(){},onStatusChange(){},onCallEnd(){},onError(){}}})();"});
     return route.fulfill({contentType:'application/javascript',body:`(()=>{const root=document.createElement('div');root.id='dograh-widget-root';const b=document.createElement('button');b.id='dograh-widget-cta';b.textContent='Talk to Nexora';b.onclick=()=>{b.textContent=b.textContent==='Talk to Nexora'?'End call':'Talk to Nexora'};b.style.cssText='position:fixed;right:20px;bottom:20px;background:#10b981;border:0;border-radius:20px;padding:12px;';root.append(b);document.body.append(root);window.DograhWidget={setContext(){},onStatusChange(){},onError(){},onCallEnd(){},start(){},end(){}}})();`});
    }
    return route.abort();
   });
   await page.goto(parent);
   if(signedIn){
    const frame=page.frameLocator('#nexora-home-voice-fallback');
    if(scenario==='frame-blocked'){
      const parentRetry=page.locator('#nexora-home-voice-retry');
      await parentRetry.waitFor();
      for(let i=0;i<30&&!frameRequests;i++)await new Promise(resolve=>setTimeout(resolve,50));
      assert.equal(frameRequests,1);
      assert.equal(await page.locator('#nexora-home-voice-fallback').evaluate(el=>getComputedStyle(el).opacity),'0','blocked frame stays invisible');
      await parentRetry.click();
      await frame.getByRole('button',{name:'Talk to Nexora'}).waitFor();
      await parentRetry.waitFor({state:'hidden'});
      assert.equal(frameRequests,2);assert.equal(providerRequests,1);
      assert.equal(await page.locator('#nexora-home-voice-fallback').evaluate(el=>getComputedStyle(el).opacity),'1');
      continue;
    }
    const retry=frame.getByRole('button',{name:'Voice unavailable · Retry'});
    try{await retry.waitFor({timeout:15000})}catch(error){
     console.error('Voice fixture retry state:',{frameRequests,providerRequests,framePresent:await page.locator('#nexora-home-voice-fallback').count()});
     throw error;
    }
    await retry.click();
    const b=frame.getByRole('button',{name:'Talk to Nexora'});
    await b.waitFor({timeout:10000});
    assert.equal(frameRequests,2,'Retry reloads the isolated frame instead of navigating the homepage');
    assert.equal(providerRequests,2,'Retry actually attempts to load the provider again');
    assert.equal(await page.locator('#dograh-widget').count(),0,'provider script never enters the signed-in parent');
    assert.equal(await frame.locator('#voice-retry').isVisible(),false,'fallback hides only when usable launcher is ready');
    const f=page.frames().find(f=>f.url()===frameURL);
    assert.ok(f);
    const result=await f.evaluate(()=>{let blocked=false;try{void parent.document.body}catch{blocked=true}return {blocked,mic:document.featurePolicy?.allowsFeature('microphone'),auth:localStorage.getItem('studioflow_supabase_session')}});
    assert.equal(result.blocked,true,'frame cannot read parent document');
    assert.equal(result.mic,true,'microphone permission is delegated to the frame');
    assert.equal(result.auth,null,'frame cannot read parent auth storage');
    await b.click();
    await frame.getByRole('button',{name:'End call'}).waitFor();
    await frame.getByRole('button',{name:'End call'}).click();
    await b.waitFor();
   }else{
    await page.getByRole('button',{name:'Talk to Nexora'}).waitFor({timeout:10000});
    assert.equal(await page.locator('#nexora-home-voice-fallback').count(),0,'anonymous native widget has no duplicate frame');
   }
   assert.equal(context.pages().length,1,'never open another tab');
   assert.equal(page.url(),parent);
  }finally{await context.close()}
 }
 await verifyBookingVoiceGuideBrowser(browser,loader);
 await verifyBuilderFrameRecoveryBrowser(browser,loader);
 console.log('PASS: Chromium public homepage mock voice start/end, signed-in isolation, microphone policy and anonymous single launcher; no paid call.');
}

async function verifyBookingVoiceGuideBrowser(browser,loader) {
 const parent='https://nexorasalon.online/customer-app?tab=explore';
 const defaultCustomerEntry='https://nexorasalon.online/customer-app';
 const filteredEntry=parent+'&city=Jaipur';
 // The full CustomerApp must mount the component on the bare default Home tab too.
 const customerApp=readFileSync('src/components/CustomerApp.tsx','utf8');
 assert.ok(customerApp.split('<nav className="cr-bottom-nav"')[1]?.includes("(tab==='home'||tab==='explore')&&!slug&&!demo&&!auth&&!flow&&!locationOpen&&!linkedBooking&&<BookingVoiceGuide key={'voice-'+tab} tab={tab} hindi={hindi}/>"),'Home and Explore must mount the guarded guide inside the real bottom nav');
 const frameURL='https://www.nexorasalon.online/_nexora/booking-voice-frame';
 const bundle=await build({stdin:{contents:"import React from 'react'; import { createRoot } from 'react-dom/client'; import { BookingVoiceGuide } from './src/components/BookingVoiceGuide'; const tab=new URLSearchParams(location.search).get('tab')||'home'; const button=(label)=>React.createElement('button',{key:label},React.createElement('span',{'aria-hidden':true},'·'),label); createRoot(document.getElementById('root')).render(React.createElement(React.Fragment,null,button('Home'),button('Book'),(tab==='home'||tab==='explore')?React.createElement(BookingVoiceGuide,{key:'voice-'+tab,tab}):null,button('My Bookings'),button('Profile')));",resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,format:'iife',define:{'process.env.NODE_ENV':'"production"'}});
 const context=await browser.newContext({viewport:{width:390,height:844}});
 try {
  const page=await context.newPage();
  let frameRequests=0,providerRequests=0; const writes=[],closed=[];
  await context.route('**/*',async route=>{
   const url=route.request().url();
   const fixtureHtml='<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/booking-voice-fixture.css"></head><body><div class="cr-app cr-zip-ui cr-dark"><main class="cr-main"><section class="cr-home-directory"><div class="cr-directory-search">Search <input value="PRIVATE_INPUT"></div></section><section class="cr-explore"><div class="cr-explore-search">Search <input value="PRIVATE_INPUT"></div><div class="cr-explore-views"><button aria-pressed="true">List</button><button>Map View</button></div></section><div class="booking-scroll-fixture">Salon listings</div></main><nav id="root" class="cr-bottom-nav" aria-label="Customer app navigation"></nav></div><script src="/booking-voice-fixture.js"></script></body></html>';
   if(url==='https://nexorasalon.online/booking-voice-fixture.css')return route.fulfill({contentType:'text/css',body:['src/components/customer-app.css','src/components/customer/booking-first.css','src/components/customer/zip-ui.css','src/components/customer/reference-layout.css','src/components/customer/touch-targets.css'].map(path=>readFileSync(path,'utf8')).join('\n')+'\n.booking-scroll-fixture{min-height:2200px}'});
   if(url===parent||url===defaultCustomerEntry)return route.fulfill({status:200,headers:{'Content-Type':'text/html',...securityHeaders({allowBookingVoiceFrame:true})},body:fixtureHtml});
   if(url===filteredEntry||url==='https://nexorasalon.online/customer-app?tab=profile')return route.fulfill({status:200,headers:{'Content-Type':'text/html',...securityHeaders()},body:fixtureHtml});
   if(url==='https://nexorasalon.online/booking-voice-fixture.js')return route.fulfill({contentType:'application/javascript',body:bundle.outputFiles[0].text});
   if(url==='https://nexorasalon.online/api/booking-voice/view'){const data=route.request().postDataJSON();writes.push(data);assert.ok(/^[a-f0-9]{64}$/.test(data.session)&&/^[a-f0-9]{64}$/.test(data.writer));assert.notEqual(data.session,data.writer);assert.equal(JSON.stringify(data).includes('PRIVATE_INPUT'),false);return route.fulfill({json:{ok:true}});}
   if(url==='https://nexorasalon.online/api/booking-voice/close'){closed.push(route.request().postDataJSON());return route.fulfill({json:{ok:true}});}
   if(url===frameURL){
    frameRequests++;
    if(frameRequests===1)return route.abort('failed');
    const res=await homepageVoiceFrame(new Request(url,{headers:{Referer:'https://nexorasalon.online/'}}),async()=>loader);
    assert.equal(res.status,200);
    return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});
   }
   if(url.startsWith('https://app.dograh.com/embed/dograh-widget.js')){
    providerRequests++;
    return route.fulfill({contentType:'application/javascript',body:"(()=>{const b=document.createElement('button');b.id='dograh-widget-cta';b.textContent='Talk to Khushi';b.onclick=()=>b.textContent='End call';document.body.append(b);let notify=()=>{};window.DograhWidget={setContext(){},start(){notify('connected')},end(){notify('idle')},onStatusChange(fn){notify=fn},onError(){},onCallEnd(){}}})();"});
   }
   return route.abort();
  });
  await page.goto(defaultCustomerEntry);
  const launcher=page.getByRole('button',{name:'AI Booking Guide',exact:true});
  await launcher.waitFor();
  assert.equal(await launcher.count(),1);
  const nav=page.getByRole('navigation',{name:'Customer app navigation'});
  const assertNavGuide=async()=>{
   assert.equal(await launcher.evaluate(el=>el.parentElement.matches('nav.cr-bottom-nav')),true,'guide is part of bottom navigation');
   assert.equal(await nav.getByRole('button').count(),5,'exactly five navigation items');
   const initial=await launcher.boundingBox();
   const bar=await nav.boundingBox();
   assert.ok(initial&&bar&&initial.width>=44&&initial.height>=44);
   assert.ok(initial.y>=bar.y&&initial.y+initial.height<=bar.y+bar.height,'voice launcher stays inside bottom navigation');
   assert.ok(initial.x>=0&&initial.x+initial.width<=page.viewportSize().width,'voice launcher fits viewport');
   await page.evaluate(()=>window.scrollTo(0,1000));
   assert.ok(await page.evaluate(()=>scrollY)>0,'fixture actually scrolls');
   const scrolled=await launcher.boundingBox();
   assert.ok(scrolled&&Math.abs(scrolled.y-initial.y)<1&&Math.abs(scrolled.x-initial.x)<1,'voice launcher remains visible while scrolling');
   await page.evaluate(()=>window.scrollTo(0,0));
  };
  await assertNavGuide();
  assert.equal(frameRequests,0,'no iframe/provider until deliberate click');
  await launcher.click();
  await page.locator('iframe[title="NEXORA booking voice assistant"]').waitFor();
  const retry=page.getByRole('button',{name:'Retry Khushi booking voice'});
  await retry.waitFor();
  for(let i=0;i<30&&!frameRequests;i++)await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(frameRequests,1);
  assert.equal(await page.locator('iframe[title="NEXORA booking voice assistant"]').evaluate(el=>getComputedStyle(el).opacity),'0');
  await retry.click();
  await retry.waitFor({state:'hidden'});
  const panel=await page.locator('iframe[title="NEXORA booking voice assistant"]').boundingBox();
  const closeButton=await page.getByRole('button',{name:'Close AI Booking Guide'}).boundingBox();
  assert.ok(panel&&closeButton&&panel.y>=0&&panel.y+panel.height<=closeButton.y,'voice panel opens upwards without covering launcher');
  const frame=page.frameLocator('iframe[title="NEXORA booking voice assistant"]');
  await frame.locator('#khushi-character:not([disabled])').waitFor();
  assert.equal(panel.width,64);assert.equal(panel.height,64);
  const child=page.frames().find(f=>f.url()===frameURL);
  const safe=await child.evaluate(()=>{let blocked=false;try{void parent.document.body}catch{blocked=true}return {blocked,mic:document.featurePolicy?.allowsFeature('microphone'),context:JSON.parse(document.getElementById('dograh-widget').getAttribute('data-dograh-context'))}});
  assert.equal(safe.blocked,true);assert.equal(safe.mic,true);
  assert.equal(safe.context.booking_checkout_available,false);
  assert.equal(safe.context.page_url,defaultCustomerEntry);
  assert.equal(safe.context.booking_checkout_scope,'booking_directory');
  assert.equal(safe.context.booking_session,writes[0].session);
  assert.equal(Object.keys(safe.context).includes('writer'),false);
  assert.equal(writes[0].view.tab,'home');
  assert.ok(writes[0].view.controls.includes('home_search'));
  assert.ok(!JSON.stringify(safe.context).includes('PRIVATE_INPUT'));
  assert.equal(await page.locator('#dograh-widget').count(),0);
  const character=frame.locator('#khushi-character');
  await character.click();
  await frame.locator('#khushi-character[data-state="active"]').waitFor();
  const beforeDrag=await character.boundingBox();
  await page.mouse.move(beforeDrag.x+beforeDrag.width/2,beforeDrag.y+beforeDrag.height/2);
  await page.mouse.down();await page.mouse.move(beforeDrag.x-95,beforeDrag.y-75,{steps:8});await page.mouse.up();
  await page.waitForFunction(x=>document.querySelector('iframe[title="NEXORA booking voice assistant"]').getBoundingClientRect().left<x-20,panel.x);
  const moved=await page.locator('iframe[title="NEXORA booking voice assistant"]').boundingBox();
  assert.equal(moved.width,64);assert.equal(moved.height,64);
  assert.ok(moved.x>=0&&moved.y>=0&&moved.y+moved.height<=closeButton.y);
  await page.getByRole('button',{name:'Book',exact:true}).click();
  await page.getByRole('button',{name:'Map View',exact:true}).click();
  await frame.locator('#khushi-character[data-state="active"]').waitFor();
  await page.getByRole('button',{name:'Close AI Booking Guide'}).click();
  assert.equal(await page.locator('iframe[title="NEXORA booking voice assistant"]').count(),0);
  assert.equal(providerRequests,1);
  await page.waitForFunction(()=>!document.querySelector('iframe[title="NEXORA booking voice assistant"]'));
  for(let i=0;i<20&&!closed.length;i++)await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(closed[0]?.session,writes[0].session,'close revokes current capability');
  await page.setViewportSize({width:868,height:631});
  await page.goto(parent);
  await launcher.waitFor();
  await assertNavGuide();
  assert.equal(await launcher.count(),1,'standard Book tab also shows exactly one guide');
  assert.equal(providerRequests,1,'navigation alone never starts a second provider session');
  await page.goto(filteredEntry);
  await launcher.waitFor();
  await assertNavGuide();
  assert.equal(frameRequests,2,'filtered URL has no frame before deliberate click');
  await launcher.click();
  await page.waitForURL(parent);
  await page.getByRole('button',{name:'Close AI Booking Guide'}).waitFor();
  await page.frameLocator('iframe[title="NEXORA booking voice assistant"]').locator('#khushi-character:not([disabled])').waitFor();
  const tablet=await page.locator('iframe[title="NEXORA booking voice assistant"]').boundingBox();assert.equal(tablet.width,64);assert.equal(tablet.height,64);
  await page.setViewportSize({width:1440,height:900});
  await page.waitForFunction(()=>{const r=document.querySelector('iframe[title="NEXORA booking voice assistant"]').getBoundingClientRect();return r.width===64&&r.height===64&&r.right<=innerWidth&&r.bottom<=document.querySelector('nav').getBoundingClientRect().top});
  await page.setViewportSize({width:320,height:568});
  await page.waitForFunction(()=>{const r=document.querySelector('iframe[title="NEXORA booking voice assistant"]').getBoundingClientRect();return r.right<=innerWidth&&r.bottom<=document.querySelector('nav').getBoundingClientRect().top});
  assert.equal(providerRequests,2,'unsafe document reloads clean route and opens a single voice frame');
  assert.equal(writes.at(-1).view.tab,'explore');
  assert.ok(writes.at(-1).view.controls.includes('explore_search'));
  assert.notEqual(writes.at(-1).session,writes[0].session);
  const smallFrame=page.locator('iframe[title="NEXORA booking voice assistant"]');
  const small=await smallFrame.boundingBox();
  const cdp=await context.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  const touchX=Math.round(small.x+32), touchY=Math.round(small.y+32);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touchX,y:touchY}]});
  for(let i=1;i<=6;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:touchX-i*10,y:touchY-i*10}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.waitForFunction(x=>document.querySelector('iframe[title="NEXORA booking voice assistant"]').getBoundingClientRect().left<x-20,small.x);
  await cdp.detach();
  await page.getByRole('button',{name:'Close AI Booking Guide'}).click();
  await page.goto(parent.replace('explore','profile'));
  await page.waitForLoadState('load');
  assert.equal(await page.getByRole('button',{name:'AI Booking Guide',exact:true}).count(),0);
  console.log('PASS: bottom-navigation Home and Book voice launcher, filtered route recovery, click-to-load, isolated microphone, public-only context, close and private profile exclusion.');
 } finally { await context.close(); }
}

/** Test the actual Builder launcher/hook, not just a standalone iframe. Auth and
 * screen capture are mocked; no real accounts, network or paid calls. */
async function verifyBuilderFrameRecoveryBrowser(browser,loader){
 const parent='https://nexorasalon.online/login?module=2';
 const frameURL='https://www.nexorasalon.online/_nexora/builder-voice-frame';
 const stubs={
  supabase:"export const supabase={auth:{getSession:async()=>({data:{session:{access_token:'fixture-token',user:{id:'fixture-owner'}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}}",
  captureBuilder:"export const snapshotBuilder=()=>({visual:'[]',context:'{}'});",
  builderFieldGuide:"export const parseStepCompletion=()=>null;",
  builderVision:"export const captureBuilderDesign=async()=>null;",
  designGuideProtocol:"export const isDesignGuideStage=()=>false;"
 };
 const bundle=await build({stdin:{contents:"import React,{useRef} from 'react';import {createRoot} from 'react-dom/client';import {LiveDograhBuilder} from './src/components/LiveDograhBuilder';function App(){const root=useRef(null);return React.createElement('main',{ref:root},React.createElement('button',null,'Booking control'),React.createElement(LiveDograhBuilder,{stage:'business',visualRoot:root}));}createRoot(document.getElementById('root')).render(React.createElement(App));",resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,format:'iife',define:{'process.env.NODE_ENV':'"production"'},jsx:'automatic',plugins:[{name:'builder-recovery-fixture',setup(plugin){
  plugin.onResolve({filter:/^\.\.\/lib\/(supabase|captureBuilder|builderFieldGuide|builderVision|designGuideProtocol\.js)$/},args=>({path:args.path.split('/').at(-1).replace(/\.js$/,''),namespace:'fixture'}));
  plugin.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:stubs[args.path],loader:'js'}));
 }}]});
 for(const viewport of [{width:390,height:844},{width:768,height:1024}]){
  const context=await browser.newContext({viewport,hasTouch:true});let requests=0,providers=0;
  try{
   const page=await context.newPage();
   await context.route('**/*',async route=>{
    const url=route.request().url();
    if(url===parent)return route.fulfill({status:200,headers:{'Content-Type':'text/html',...securityHeaders({allowBuilderVoiceFrame:true})},body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><link rel="stylesheet" href="/builder-recovery.css"><script src="/builder-recovery.js"></script>'});
    if(url==='https://nexorasalon.online/builder-recovery.css')return route.fulfill({contentType:'text/css',body:'.fixed{position:fixed}.z-50{z-index:50}'});
    if(url==='https://nexorasalon.online/builder-recovery.js')return route.fulfill({contentType:'application/javascript',body:bundle.outputFiles[0].text});
    if(url==='https://nexorasalon.online/api/khushi-live-view/status')return route.fulfill({json:{available:true}});
    if(url===frameURL){
     if(++requests===1)return route.abort('failed');
     const response=await homepageVoiceFrame(new Request(url,{headers:{Referer:'https://nexorasalon.online/'}}),async()=>loader);
     assert.equal(response.status,200);
     return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
    }
    if(url.startsWith('https://app.dograh.com/embed/dograh-widget.js')){
     providers++;
     return route.fulfill({contentType:'application/javascript',body:"window.DograhWidget={setContext(){},start(){},end(){},onStatusChange(){},onCallEnd(){},onError(){}}"});
    }
    return route.abort();
   });
   await page.goto(parent);
   const widget=page.getByTestId('khushi-dograh-live');
   const iframe=widget.locator('iframe');
   await iframe.waitFor({state:'attached'});
   // Allow the first (blocked) request to reach the fixture before retry.
   for(let i=0;i<30&&!requests;i++)await new Promise(resolve=>setTimeout(resolve,50));
   assert.equal(requests,1);
   const retry=widget.getByRole('button',{name:'Retry Khushi voice'});
   await retry.waitFor();
   assert.equal(await iframe.evaluate(el=>getComputedStyle(el).opacity),'0');
   await page.getByRole('button',{name:'Booking control'}).click();
   await retry.click();
   await retry.waitFor({state:'hidden'});
   await widget.frameLocator('iframe').locator('#khushi-character:not([disabled])').waitFor();
   const rect=await iframe.boundingBox();
   assert.ok(rect&&rect.width===64&&rect.height===64&&rect.x>=0&&rect.y>=0&&rect.x+rect.width<=viewport.width&&rect.y+rect.height<=viewport.height);
   assert.equal(requests,2);assert.equal(providers,1);
  }finally{await context.close();}
 }
 console.log('PASS: actual Builder launcher on phone/tablet, blocked frame hidden and retry restores the isolated character.');
}
