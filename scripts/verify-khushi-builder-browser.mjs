import {fieldId} from '../src/lib/builderFieldGuide.ts';
// Exact-commit browser exercise of the real owner wizard. No real auth, database,
// recording or external AI provider traffic: only the browser speech boundary
// is simulated so CI can verify transcript -> contextual answer -> speech output.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { securityHeaders } from '../server/httpSecurityHeadersShared.js';
import { homepageVoiceFrame } from '../worker/homepageVoiceFrame.js';
import { parseDesignFrame } from '../server/designGuideFrame.ts';

// Browser-level delegated microphone policy, with no real provider, audio, or external traffic.
// A parent policy that omits self blocks its child even if the child's origin is explicitly allowed.
export async function verifyKhushiMicrophoneDelegation(browser) {
  const parent='https://nexorasalon.online/';
  const child='https://www.nexorasalon.online/_nexora/builder-voice-frame';
  const context=await browser.newContext({serviceWorkers:'block'});
  try {
    let allowed=false;
    await context.route('**/*',async route=>{
      const url=route.request().url();
      if(url===parent) return route.fulfill({status:200,contentType:'text/html',headers:securityHeaders({allowBuilderVoiceFrame:allowed}),body:'<!doctype html><iframe title="Khushi" src="https://www.nexorasalon.online/_nexora/builder-voice-frame" sandbox="allow-scripts allow-same-origin" allow="microphone https://www.nexorasalon.online https://app.dograh.com"></iframe>'});
      if(url===child){
        const response=await homepageVoiceFrame(new Request(child,{headers:{'Sec-Fetch-Dest':'iframe','Sec-Fetch-Site':'same-site'}}),()=>{throw new Error('public loader must not be used');});
        assert.equal(response.status,200);
        return route.fulfill({status:200,headers:Object.fromEntries(response.headers),body:'<!doctype html><title>Builder microphone policy fixture</title><p>Microphone policy fixture</p>'});
      }
      return route.abort();
    });
    const page=await context.newPage();
    // Normal app-shell routes keep the permission and frame blocked.
    await page.goto(parent);
    assert.equal(await page.evaluate(()=>document.featurePolicy.allowsFeature('microphone')),false);
    // Only the approved Builder shell can delegate to the exact isolated frame.
    allowed=true;
    await page.reload();
    const iframe=page.frameLocator('iframe[title="Khushi"]');
    await iframe.getByText('Microphone policy fixture').waitFor();
    assert.equal(await iframe.getByText('Microphone policy fixture').evaluate(el=>el.ownerDocument.featurePolicy.allowsFeature('microphone')),true,'the isolated Builder frame must actually inherit microphone permission');
    assert.equal(await page.evaluate(()=>document.featurePolicy.allowsFeature('microphone','https://other.example')),false);
    console.log('PASS: actual Chromium microphone permission inheritance for the scoped isolated Builder frame; unrelated origin remains denied.');
  } finally { await context.close(); }
}

// Real cross-origin Chromium frame, exact production Builder entry and character.
// All traffic is intercepted; provider calls and microphone hardware are NOT used.
export async function verifyKhushiLiveCharacterBrowser(browser) {
  const parent='https://nexorasalon.online/login?module=2';
  const child='https://www.nexorasalon.online/_nexora/builder-voice-frame';
  const fixtureJs='https://nexorasalon.online/khushi-browser-fixture.js';
  const parentBody='<!doctype html><iframe id="khushi" title="Khushi" src="'+child+'" sandbox="allow-scripts allow-same-origin" allow="microphone https://www.nexorasalon.online https://app.dograh.com; autoplay https://www.nexorasalon.online https://app.dograh.com" width="64" height="64"></iframe><script src="/khushi-browser-fixture.js"></script>';
  const parentScript=`let generation=0;window.__khushiFrameEvents=[];const frame=document.getElementById('khushi');
    const session=()=>frame.contentWindow.postMessage({type:'khushi-session',session:(++generation).toString(16).padStart(64,'0')},'https://www.nexorasalon.online');
    frame.addEventListener('load',session);
    window.addEventListener('message',e=>{if(e.origin!=='https://www.nexorasalon.online'||e.source!==frame.contentWindow)return;
      window.__khushiFrameEvents.push(e.data.type);if(e.data.type==='khushi-ready'||e.data.type==='khushi-stop')session();});`;
  // Use real Chromium media playback with a silent local synthetic stream. No
  // microphone, external provider, or recorded speech is involved.
  const provider=`let cb,audio,ctx,stream;window.DograhWidget={setContext(data){if(!data.builder_session)throw Error('missing fixture session');},
    start(){ctx=new AudioContext();stream=ctx.createMediaStreamDestination().stream;
      audio=document.createElement('audio');audio.id='dograh-widget-audio';audio.autoplay=true;audio.muted=true;audio.volume=0;audio.srcObject=stream;document.body.appendChild(audio);
      cb('connected');return ctx.resume();},
    end(){audio?.remove();stream?.getTracks().forEach(track=>track.stop());void ctx?.close();cb('idle');return Promise.resolve();},
    onStatusChange(fn){cb=fn;},onCallEnd(){},onError(){}};`;
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
    const context=await browser.newContext({viewport,serviceWorkers:'block'});
    try{
      await context.route('**/*',async route=>{
        const url=route.request().url();
        if(url===parent)return route.fulfill({status:200,contentType:'text/html',headers:securityHeaders({allowBuilderVoiceFrame:true}),body:parentBody});
        if(url===fixtureJs)return route.fulfill({status:200,contentType:'application/javascript',body:parentScript});
        if(url===child){
          const response=await homepageVoiceFrame(new Request(child,{headers:{'Sec-Fetch-Dest':'iframe','Sec-Fetch-Site':'same-site'}}),()=>{throw Error('public loader must not be used');});
          assert.equal(response.status,200);
          return route.fulfill({status:200,headers:Object.fromEntries(response.headers),body:await response.text()});
        }
        if(url.startsWith('https://app.dograh.com/embed/dograh-widget.js?'))return route.fulfill({status:200,contentType:'application/javascript',body:provider});
        return route.abort();
      });
      const page=await context.newPage();
      await page.goto(parent);
      const frame=page.frameLocator('#khushi'),character=frame.locator('#khushi-character');
      await frame.locator('#khushi-character:enabled').waitFor();
      assert.equal(await character.count(),1);
      await character.click();
      await frame.locator('#khushi-character[data-state="active"][data-audio-playing="true"]').waitFor();
      const player=frame.locator('#dograh-widget-audio');
      assert.deepEqual(await player.evaluate(el=>({muted:el.muted,volume:el.volume,paused:el.paused,tracks:el.srcObject.getAudioTracks().length})),{muted:false,volume:1,paused:false,tracks:1});
      await player.evaluate(el=>el.pause());
      await frame.locator('#khushi-character[data-audio-playing="true"]').waitFor();
      assert.equal(await player.evaluate(el=>el.paused),false,'unexpected pause recovers in Chromium');
      await character.click();
      await frame.locator('#khushi-character[data-state="idle"]:enabled').waitFor();
      await character.click();
      await frame.locator('#khushi-character[data-state="active"]').waitFor();
      await page.locator('#khushi').evaluate(el=>el.contentWindow.postMessage({type:'khushi-end',failed:true},'https://www.nexorasalon.online'));
      await frame.locator('#khushi-character[data-state="failed"][data-failure="view"]:enabled').waitFor();
      await character.click();
      await frame.locator('#khushi-character[data-state="active"]').waitFor();
      await page.waitForFunction(()=>window.__khushiFrameEvents.filter(x=>x==='khushi-start').length===3);
      assert.equal(page.url(),parent);
      assert.equal(await page.locator('iframe').count(),1);
      await character.click();
      await frame.locator('#khushi-character[data-state="idle"]:enabled').waitFor();
    }finally{await context.close();}
  }
  console.log('PASS: actual Chromium isolated compact Builder character, one-click start/end/retry on desktop and mobile, no redirect; provider simulated.');
}

export async function verifyKhushiBuilderBrowser(browser, origin, supabaseOrigin) {
  const host = new URL(origin).hostname;
  assert.ok(['127.0.0.1','localhost'].includes(host), 'Khushi fixture must use the isolated local preview');
  assert.equal(new URL(supabaseOrigin).hostname, 'studioflow-preview.invalid', 'never use a real Supabase project');
  const userId = '00000000-0000-4000-8000-000000000404';
  const user = { id:userId, aud:'authenticated', role:'authenticated', email:'khushi-qa@example.invalid',
    app_metadata:{provider:'email',providers:['email']}, user_metadata:{role:'owner'}, factors:[],
    created_at:'2026-12-01T00:00:00Z' };
  await verifyKhushiMicrophoneDelegation(browser);
  await verifyKhushiLiveCharacterBrowser(browser);
  const evidence = [];
  for (const viewport of [{width:1440,height:1000},{width:390,height:844}]) {
    const context = await browser.newContext({viewport, serviceWorkers:'block', reducedMotion:'reduce'});
    let revision=0;
    let draft={profile:{businessName:'',tagline:'',city:'',address:'',subdomain:'',ownerPhotoUrl:'',ownerName:'',phone:'',whatsapp:'',email:''},onboardingComplete:false};
    const unexpectedWrites=[];
    const guideRequests=[];
    const fixtureRequests=[];
    let page;
    let phase='initialization';
    try {
      await context.addInitScript(({user,issuer})=>{
        if(location.protocol!=='http:' && location.protocol!=='https:')return;
        localStorage.setItem('nexora.analytics-consent.v1', 'rejected');
        const now=Math.floor(Date.now()/1000);
        const enc=v=>btoa(JSON.stringify(v)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
        const access_token=enc({alg:'HS256',typ:'JWT'})+'.'+enc({iss:issuer,sub:user.id,aud:'authenticated',
          role:'authenticated',email:user.email,iat:now,exp:now+3600,aal:'aal1',
          session_id:'00000000-0000-4000-8000-000000000405',amr:[{method:'password',timestamp:now}],app_metadata:user.app_metadata,user_metadata:user.user_metadata})+'.'+enc('fixture-signature');
        localStorage.setItem('studioflow_supabase_session',JSON.stringify({access_token,refresh_token:'fixture-refresh-token',
          token_type:'bearer',expires_in:3600,expires_at:now+3600,user}));
        if(location.pathname==='/login'){
          localStorage.removeItem('studioflow_draft_'+user.id);
          localStorage.removeItem('studioflow_draft_'+user.id+'_conflict');
          localStorage.setItem('studioflow_draft_'+user.id+'_ui',JSON.stringify({currentView:'owner',view:'owner'}));
        }else localStorage.setItem('studioflow_draft_'+user.id+'_ui',JSON.stringify({currentView:'wizard'}));
        localStorage.setItem('studioflow_draft_'+user.id+'_wizard_step','3');
        window.__khushiSpeech=[];window.__khushiSpeechVoices=[];window.__khushiVoiceEvents=[];
        window.__khushiTranscript='Mujhe yahan kya naam add karna hai?';
        class FixtureRecognition {
          start(){window.__khushiFeed=null;window.__khushiVoiceEvents.push('start');this.aborted=false;setTimeout(()=>{if(this.aborted)return;this.onstart?.();if(this.aborted)return;const transcript=window.__khushiTranscript;window.__khushiTranscript='';if(transcript){this.onresult?.({results:[[{transcript}]]});this.onend?.();}else window.__khushiFeed=(text)=>{if(!this.aborted){window.__khushiFeed=null;this.onresult?.({results:[[{transcript:text}]]});this.onend?.();}};},75);}
          abort(){this.aborted=true;window.__khushiVoiceEvents.push('abort');}
        }
        Object.defineProperty(window,'SpeechRecognition',{value:FixtureRecognition,configurable:true});
        Object.defineProperty(window,'webkitSpeechRecognition',{value:FixtureRecognition,configurable:true});
        Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class {constructor(text){this.text=text;}},configurable:true});
        Object.defineProperty(window.speechSynthesis,'getVoices',{value:()=>[{name:'Microsoft Ravi',lang:'en-IN'},{name:'Microsoft Heera',lang:'en-IN'},{name:'Microsoft Kalpana',lang:'hi-IN'}],configurable:true});
        Object.defineProperty(window.speechSynthesis,'speak',{value:utterance=>{window.__khushiSpeech.push(utterance.text);window.__khushiSpeechVoices.push(utterance.voice?.name);window.__khushiVoiceEvents.push('speak');setTimeout(()=>utterance.onend?.(),0);},configurable:true});
        Object.defineProperty(window.speechSynthesis,'cancel',{value:()=>{},configurable:true});
      },{user,issuer:supabaseOrigin+'/auth/v1'});
      await context.route('**/*',async route=>{
        const request=route.request(),url=new URL(request.url()),method=request.method();
        if(url.origin===supabaseOrigin){
          fixtureRequests.push(method+' '+url.pathname);
          const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true',
            'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'apikey, authorization, content-type, x-client-info, x-supabase-api-version, accept, accept-profile, content-profile, range, prefer','content-type':'application/json'};
          const reply=body=>route.fulfill({status:200,headers,body:JSON.stringify(body)});
          if(method==='OPTIONS')return route.fulfill({status:204,headers});
          if(url.pathname==='/auth/v1/user')return reply(user);
          if(url.pathname.startsWith('/storage/v1/object/studioflow-media/')&&method==='POST')return reply({Key:url.pathname.slice('/storage/v1/object/'.length)});
          if(url.pathname==='/rest/v1/rpc/studioflow_owner_signup_name_availability')return reply({full_name_taken:false,salon_name_taken:false});
          if(url.pathname==='/auth/v1/factors/assurance/aal')return reply({currentLevel:'aal1',nextLevel:'aal1'});
          if(url.pathname==='/rest/v1/rpc/studioflow_ensure_account')return reply({user_id:userId,revision,draft});
          if(url.pathname==='/rest/v1/rpc/studioflow_save_workspace'){
            draft=request.postDataJSON().p_draft;revision++;return reply({revision,draft});
          }
          if(url.pathname==='/rest/v1/studioflow_accounts'&&method==='GET')return reply({user_id:userId,revision,draft});
          if(url.pathname==='/rest/v1/profiles'&&method==='GET'){
            const row={id:userId,full_name:'',salon_name:'',onboarding_completed:false};
            return reply((request.headers().accept||'').includes('application/vnd.pgrst.object+json')?row:[row]);
          }
          if(url.pathname==='/rest/v1/studioflow_websites'&&method==='GET')return reply((request.headers().accept||'').includes('application/vnd.pgrst.object+json')?null:[]);
          if(method==='GET')return reply((request.headers().accept||'').includes('application/vnd.pgrst.object+json')?null:[]);
          // Other RPCs may be requested by workspace boot; nothing is forwarded.
          if(url.pathname.startsWith('/rest/v1/rpc/')&&method==='POST'){
            if(/studioflow_(?:publish$|track_publish$|reserve|create_booking|update_booking|complete_visit|create_payment|create_deposit)/i.test(url.pathname))unexpectedWrites.push(url.pathname);
            return reply(null);
          }
          return route.abort();
        }
        if(url.origin!==origin)return route.abort();
        // The exact built app and its real security headers are served by Node.
        // No authenticated API request is sent to a real backend in this test.
        if(url.pathname==='/templates/khushi-qa-red.png'||url.pathname==='/templates/khushi-qa-private.png')return route.fulfill({status:200,contentType:'image/png',body:Buffer.from(url.pathname.endsWith('red.png')?'iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAIklEQVR4nGP8KiLCQA3ARBVTRg0aNWjUoFGDRg0aNYgiAABIrwFN2KsbyQAAAABJRU5ErkJggg==':'iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAIklEQVR4nGN8zfCagRqAiSqmjBo0atCoQaMGjRo0ahBFAAA4vwIGVVg7GAAAAABJRU5ErkJggg==','base64')});
        if(url.pathname==='/api/website-guide'&&method==='POST'){
          const body=request.postDataJSON();guideRequests.push(body);
          if(body.designFrame&&/logo ka color/i.test(body.question))return route.fulfill({status:200,json:{source:'conversation-ai',stage:body.stage,intent:'check',designSeen:true,answer:'Logo ka laal rang saaf dikh raha hai. Brand section mein contrast check karein.'}});
          if(body.conversation==='1')return route.fulfill({status:200,json:{source:'conversation-ai',stage:body.stage,intent:'next',target:null,designSeen:Boolean(body.designFrame),answer:guideRequests.length===1?"Aapke 'Salon name' box mein entry bhari hui hai. Ab tagline check karein.":"Tagline box mein salon ki khaas baat likhein."}});
          return route.fulfill({status:200,json:{source:'local'}});
        }
        if(url.pathname.startsWith('/api/')&&url.pathname!=='/api/health'){
          if(/publish|payment|checkout|deposit/i.test(url.pathname)&&method!=='GET')unexpectedWrites.push(url.pathname);
          return route.fulfill({status:200,json:{source:'local'}});
        }
        return route.continue();
      });
      page=await context.newPage();
      phase='authenticated voice opt-in document';
      const response=await page.goto(origin+'/?khushiVoice=1',{waitUntil:'domcontentloaded'});
      assert.equal(response?.status(),200);
      const policy=response.headers()['permissions-policy']||'';
      assert.match(policy,/microphone=\(self\)/,'voice opt-in must permit only first-party microphone');
      assert.doesNotMatch(policy,/microphone=\([^)]*dograh/);
      const guide=page.getByTestId('website-screen-guide');
      const salon=page.getByTestId('wizard-salon-name');
      phase='synthetic owner session and workspace bootstrap';
      const shell=page.getByTestId('owner-workspace-shell');
      await shell.waitFor({timeout:30000});
      assert.equal(await shell.getAttribute('data-workspace-view'),'wizard','voice opt-in must resume the saved builder wizard');
      phase='real business details field';
      await salon.waitFor({timeout:15000});
      assert.equal(await guide.count(),1,'one assistant inside the real wizard');
      phase='single launcher and safe view';
      assert.equal(await guide.getByTestId('khushi-message-panel').count(),0);
      assert.equal(await page.evaluate(()=>window.__khushiSpeech.length),0,'no autoplay');
      const launcher=guide.getByTestId('khushi-launcher');
      const bounds=await launcher.boundingBox();assert.ok(bounds);
      await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await page.mouse.down();await page.mouse.move(bounds.x-90,bounds.y-90,{steps:5});await page.mouse.up();
      assert.ok((await launcher.boundingBox()).y<bounds.y-40,'launcher moves');
      assert.equal(await guide.getByRole('button').count(),1,'one character only');
      assert.ok(bounds.width<=60&&bounds.height<=60,'compact assistant');
      assert.equal(await page.evaluate(()=>window.__khushiVoiceEvents.length),0,'drag does not start a call');
      // Put approved artwork and a private swatch on the visible Builder root.
      await salon.fill('Synthetic Khushi Salon');
      await salon.evaluate(el=>{
        const root=el.closest('[data-khushi-builder="true"]');
        const area=document.createElement('div');area.dataset.testid='vision-swatch';area.style.cssText='display:flex;gap:12px;padding:8px;background:white';
        const approved=document.createElement('img');approved.src='/templates/khushi-qa-red.png';approved.style.cssText='width:100px;height:80px;object-fit:fill';area.append(approved);
        const hidden=document.createElement('img');hidden.src='/templates/khushi-qa-private.png';hidden.style.cssText=approved.style.cssText;hidden.setAttribute('data-khushi-private','true');area.append(hidden);
        root.prepend(area);
      });
      await page.getByTestId('vision-swatch').locator('img').first().evaluate(img=>img.decode());
      await salon.evaluate(el=>{el.scrollIntoView({block:'center',behavior:'instant'});});
      await salon.click();
      phase='one click welcome, field awareness and live voice';
      assert.match(await launcher.getAttribute('aria-label'),/share only approved visible NEXORA builder/);
      await launcher.click();
      await page.waitForFunction(()=>window.__khushiSpeech.some(s=>s.includes("'Salon name'")&&s.includes('bhari hui')));
      assert.deepEqual(await page.evaluate(()=>window.__khushiVoiceEvents.slice(0,4)),['start','abort','speak','start'],'permission first, welcome then listening');
      assert.ok(await page.evaluate(()=>window.__khushiSpeechVoices.every(v=>v==='Microsoft Kalpana')));
      assert.equal(guideRequests[0].conversation,'1');assert.ok(guideRequests[0].context);
      assert.ok(JSON.parse(guideRequests[0].context).fields.some(f=>f[0]===1&&f[1]===2),'live filled Salon name status');
      assert.ok(!JSON.stringify(guideRequests[0]).includes('Synthetic Khushi Salon'));
      assert.equal(await salon.inputValue(),'Synthetic Khushi Salon','no automatic edits');
      await page.waitForFunction(()=>typeof window.__khushiFeed==='function');
      await salon.fill('');
      await salon.click();
      await page.evaluate(()=>window.__khushiFeed('Aur ab kya likhu?'));
      await page.waitForFunction(()=>window.__khushiSpeech.some(s=>s.includes('Continue mat karein')&&s.includes('Salon name')));
      assert.equal(guideRequests.length,2);assert.equal(JSON.parse(guideRequests[1].history).length,2);
      assert.ok(JSON.parse(guideRequests[1].context).fields.some(f=>f[0]===1&&f[1]===1),'live empty field status');
      phase='automatic approved design vision from same single call';
      await page.getByTestId('vision-swatch').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      await page.waitForFunction(()=>window.__khushiVoiceEvents.filter(v=>v==='start').length>=4&&typeof window.__khushiFeed==='function');
      await page.evaluate(()=>window.__khushiFeed('Logo ka color kaisa hai?'));
      await page.waitForFunction(()=>window.__khushiSpeech.some(s=>s.includes('laal rang')));
      assert.equal(guideRequests.length,3);const frame=guideRequests[2].designFrame;assert.equal(parseDesignFrame(frame),frame,'actual Chromium JPEG must pass the strict server validator without metadata');
      assert.ok(typeof frame==='string'&&frame.length<=96000,'bounded JPEG');
      const pixels=await page.evaluate(async frame=>{
        const img=new Image();img.src='data:image/jpeg;base64,'+frame;await img.decode();
        const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
        const rgba=ctx.getImageData(0,0,img.width,img.height).data;let red=0,privateMagenta=0;
        for(let i=0;i<rgba.length;i+=4){if(rgba[i]>205&&rgba[i+1]<55&&rgba[i+2]<55)red++;if(rgba[i]>200&&rgba[i+1]<45&&rgba[i+2]>200)privateMagenta++;}
        return {red,privateMagenta,width:img.width,height:img.height};
      },frame);
      assert.ok(pixels.red>100,'real approved image must be rasterized into the transmitted frame');assert.equal(pixels.privateMagenta,0,'private image must not appear');assert.ok(pixels.width<=768&&pixels.height<=768);
      assert.equal(await guide.getAttribute('data-design-seen'),'true','AI acknowledged the actual design frame');
      assert.equal(await guide.getByTestId('khushi-message-panel').count(),0,'no message panel at any point');
      assert.equal(await guide.getByRole('button').count(),1,'one character throughout call');
      await launcher.click();assert.equal(await launcher.getAttribute('aria-pressed'),'false','same character stops voice and sharing');
      const afterStop=guideRequests.length;
      await page.waitForTimeout(350);
      assert.equal(guideRequests.length,afterStop,'no request after stop');
      phase='public photo and contact status in real wizard';
      // Each control is scrolled into view, including on a narrow mobile viewport.
      for(const [label,selector,state] of [
        ['Upload public profile photo','label[data-khushi-field="Upload public profile photo"]',1],
        ['Public business phone','#wizard-public-phone',2],
        ['Business WhatsApp for customers','#wizard-public-whatsapp',1],
        ['Business email (optional)','#wizard-business-email',2],
        ['Public owner or artist name','#wizard-public-owner',1],
      ]){
        const control=page.locator(selector);await control.scrollIntoViewIfNeeded();
        if(label==='Public business phone')await control.fill('9876543210');
        else if(label==='Business email (optional)')await control.fill('private-value@example.invalid');
        else if(label!=='Upload public profile photo')await control.fill('');
        await control.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        const before=guideRequests.length;
        await launcher.click();
        await page.waitForFunction(()=>typeof window.__khushiFeed==='function'&&document.querySelector('[data-testid="website-screen-guide"]')?.getAttribute('data-voice-state')==='listening');
        await page.evaluate(()=>window.__khushiFeed('Which fields are blank?'));
        for(let tries=0;guideRequests.length===before&&tries<100;tries++)await page.waitForTimeout(100);
        // The conversation may start with a welcome request; inspect the latest
        // request for the real visible control's closed catalog ID and status.
        const fieldRequest=guideRequests.slice(before).at(-1);
        assert.ok(fieldRequest?.context,label+' must be captured');
        assert.ok(JSON.parse(fieldRequest.context).fields.some(f=>f[0]===fieldId(label)&&f[1]===state),label+' exact live status');
        assert.doesNotMatch(JSON.stringify(fieldRequest),/9876543210|private-value@example\.invalid/);
        await page.waitForFunction(()=>typeof window.__khushiFeed==='function');
        await launcher.click();
        await page.waitForFunction(()=>document.querySelector('[data-testid="khushi-launcher"]')?.getAttribute('aria-pressed')==='false');
      }
      phase='actual whole-step Continue gate';
      const next=page.getByTestId('wizard-continue');
      await next.scrollIntoViewIfNeeded();
      assert.equal(await next.isDisabled(),true,'Continue is disabled while required fields are missing above the fold');
      await salon.fill('Synthetic Khushi Salon');
      await page.locator('#wizard-public-owner').fill('Synthetic owner');
      await page.locator('#wizard-public-phone').fill('9876543210');
      await page.locator('#wizard-public-whatsapp').fill('9876543210');
      await page.locator('#wizard-business-email').fill('');
      await page.locator('[data-khushi-field="City"]').fill('Jaipur');
      await page.locator('[data-khushi-field="Studio Address"]').fill('Synthetic street');
      await page.locator('#wizard-tagline').fill('Synthetic tagline');
      await page.locator('#wizard-about').fill('Synthetic studio description');
      assert.equal(await next.isDisabled(),true,'empty photo alone blocks Continue');
      const file=page.locator('label[data-khushi-field="Upload public profile photo"] input[type="file"]');
      await file.setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAIklEQVR4nGP8KiLCQA3ARBVTRg0aNWjUoFGDRg0aNYgiAABIrwFN2KsbyQAAAABJRU5ErkJggg==','base64')});
      await page.waitForFunction(()=>document.querySelector('label[data-khushi-field="Upload public profile photo"]')?.getAttribute('data-khushi-status')==='filled');
      await page.waitForFunction(()=>!document.querySelector('[data-testid="wizard-continue"]')?.disabled);
      await page.locator('#wizard-tagline').fill('   ');
      assert.equal(await next.isDisabled(),true,'whitespace does not satisfy the completion gate');
      await page.locator('#wizard-tagline').fill('Synthetic tagline');
      await page.waitForFunction(()=>!document.querySelector('[data-testid="wizard-continue"]')?.disabled);
      await next.click();
      await page.getByRole('heading',{name:'Choose a website template'}).waitFor();
      phase='plain login owner overview and Builder entry';
      draft={...draft,onboardingComplete:true,profile:{...draft.profile,subdomain:'qa-khushi-salon'}};
      revision++;
      await page.goto(origin+'/login',{waitUntil:'domcontentloaded'});
      await page.getByRole('heading',{name:'Business overview',exact:true}).waitFor({timeout:30000});
      // The section wraps a fixed-position character and has zero layout height.
      // Require the actual interactive character to be visible, not its wrapper.
      await guide.getByTestId('khushi-launcher').waitFor({state:'visible'});
      assert.equal(await guide.count(),1,'plain login overview has one assistant');
      assert.equal(await guide.getByTestId('khushi-launcher').count(),1,'exactly one visible character on plain login');
      assert.equal(await page.locator('[data-khushi-builder="true"]').count(),1,'only approved overview navigation boundary');
      assert.equal(await page.locator('[data-khushi-builder="true"]').getByText('Revenue collected',{exact:true}).count(),0,'overview metrics are outside the approved root');
      await page.getByRole('button',{name:'Start website editing · Step 1',exact:true}).click();
      await page.getByRole('heading',{name:'Business details',exact:true}).first().waitFor();
      assert.equal(new URL(page.url()).searchParams.get('module'),'2');
      await guide.getByTestId('khushi-launcher').waitFor({state:'visible'});
      assert.equal(await guide.count(),1,'the same single assistant is available on Builder module 2');
      await page.goto(origin+'/login?module=1',{waitUntil:'domcontentloaded'});
      await page.getByRole('heading',{name:'Account & login',exact:true}).first().waitFor({timeout:30000});
      assert.equal(await guide.count(),0,'account credentials screen has no Builder voice launcher');
      assert.deepEqual(unexpectedWrites,[],'no publish, payment or booking actions');
      evidence.push({viewport,exactField:true,liveEmptyFilled:true,next:true,voiceTranscriptIntegration:true,spokenAnswerIntegration:true,privacy:true,visionActualImagePixels:true,visionPrivatePixelsExcluded:true,actualMicrophoneHardware:false,plainLoginOverview:true,overviewMetricsExcluded:true,accountScreenExcluded:true});
    } catch(error) {
      const state=page?await page.evaluate(()=>({path:location.pathname,root:Boolean(document.getElementById('root')),view:document.querySelector('[data-testid="owner-workspace-shell"]')?.getAttribute('data-workspace-view')||null,wizard:Boolean(document.querySelector('[data-testid="onboarding-wizard"]')),heading:[...document.querySelectorAll('h1,h2')].slice(0,4).map(e=>e.textContent?.slice(0,100)),alerts:[...document.querySelectorAll('[role="alert"],[role="status"]')].slice(0,4).map(e=>e.textContent?.slice(0,100))})).catch(()=>null):null;
      console.error('[KHUSHI_BROWSER_FAILURE]',JSON.stringify({viewport,phase,state,fixtureRequests:[...new Set(fixtureRequests)].slice(0,30)}));
      throw error;
    } finally { await context.close(); }
  }
  mkdirSync('test-results/qa',{recursive:true});
  writeFileSync('test-results/qa/khushi-builder-browser.json',JSON.stringify({status:'PASS',evidence},null,2));
  console.log('PASS: Khushi real owner wizard on desktop and mobile; exact live field, empty/filled status, Next, speech transcript and spoken answer integration, no external backend write. Actual redacted artwork pixels were tested with a simulated provider. Hardware microphone and acoustic speech are not tested.');
}

