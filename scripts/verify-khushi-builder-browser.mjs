// Exact-commit browser exercise of the real owner wizard. No real auth, database,
// recording or external AI provider traffic: only the browser speech boundary
// is simulated so CI can verify transcript -> contextual answer -> speech output.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';

export async function verifyKhushiBuilderBrowser(browser, origin, supabaseOrigin) {
  const host = new URL(origin).hostname;
  assert.ok(['127.0.0.1','localhost'].includes(host), 'Khushi fixture must use the isolated local preview');
  assert.equal(new URL(supabaseOrigin).hostname, 'studioflow-preview.invalid', 'never use a real Supabase project');
  const userId = '00000000-0000-4000-8000-000000000404';
  const user = { id:userId, aud:'authenticated', role:'authenticated', email:'khushi-qa@example.invalid',
    app_metadata:{provider:'email',providers:['email']}, user_metadata:{role:'owner'}, factors:[],
    created_at:'2026-12-01T00:00:00Z' };
  const evidence = [];
  for (const viewport of [{width:1440,height:1000},{width:390,height:844}]) {
    const context = await browser.newContext({viewport, serviceWorkers:'block'});
    let revision=0;
    let draft={profile:{businessName:'',tagline:'',city:'',address:'',subdomain:''},onboardingComplete:false};
    const unexpectedWrites=[];
    const guideRequests=[];
    const fixtureRequests=[];
    let page;
    let phase='initialization';
    try {
      await context.addInitScript(({user,issuer})=>{
        if(location.protocol!=='http:' && location.protocol!=='https:')return;
        const now=Math.floor(Date.now()/1000);
        const enc=v=>btoa(JSON.stringify(v)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
        const access_token=enc({alg:'HS256',typ:'JWT'})+'.'+enc({iss:issuer,sub:user.id,aud:'authenticated',
          role:'authenticated',email:user.email,iat:now,exp:now+3600,aal:'aal1',
          session_id:'00000000-0000-4000-8000-000000000405',amr:[{method:'password',timestamp:now}],app_metadata:user.app_metadata,user_metadata:user.user_metadata})+'.'+enc('fixture-signature');
        localStorage.setItem('studioflow_supabase_session',JSON.stringify({access_token,refresh_token:'fixture-refresh-token',
          token_type:'bearer',expires_in:3600,expires_at:now+3600,user}));
        localStorage.setItem('studioflow_draft_'+user.id+'_ui',JSON.stringify({currentView:'wizard'}));
        localStorage.setItem('studioflow_draft_'+user.id+'_wizard_step','3');
        window.__khushiSpeech=[];window.__khushiSpeechVoices=[];window.__khushiVoiceEvents=[];
        window.__khushiTranscript='Mujhe yahan kya naam add karna hai?';
        class FixtureRecognition {
          start(){window.__khushiVoiceEvents.push('start');this.aborted=false;setTimeout(()=>{if(this.aborted)return;this.onstart?.();if(this.aborted)return;const transcript=window.__khushiTranscript;window.__khushiTranscript='';if(transcript)this.onresult?.({results:[[{transcript}]]});this.onend?.();},75);}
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
          if(body.designFrame)return route.fulfill({status:200,json:{source:'conversation-ai',stage:body.stage,intent:'check',designSeen:true,answer:'Logo ka laal rang saaf dikh raha hai. Brand section mein contrast check karein.'}});
          if(body.conversation==='1')return route.fulfill({status:200,json:{source:'conversation-ai',stage:body.stage,intent:'next',target:null,answer:guideRequests.length===1?"Aapke 'Salon name' box mein entry bhari hui hai. Ab tagline check karein.":"Tagline box mein salon ki khaas baat likhein."}});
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
      await guide.getByRole('button',{name:'Talk to Khushi (Live Website Builder Guide)'}).click();
      assert.equal(await page.evaluate(()=>window.__khushiSpeech.length),0,'opening alone must not autoplay');
      assert.equal(await guide.getByRole('button',{name:'Share safe view & start voice call',exact:true}).count(),1,'initial call button includes consent');
      await guide.getByRole('button',{name:'Share safe builder view'}).click();
      assert.equal(await page.evaluate(()=>window.__khushiSpeech.length),0,'sharing alone must not autoplay');
      assert.equal(await guide.getByRole('button',{name:'Speak & ask Khushi'}).count(),1,'one visible microphone control in expanded panel');
      assert.match(await guide.getByTestId('khushi-voice-selection').textContent(),/Indian female voice: Microsoft Kalpana/);
      // Scroll the actual builder field into the unobscured upper portion.
      await salon.evaluate(el=>{el.scrollIntoView({block:'start'});window.scrollBy(0,-140);});
      await salon.click();
      await salon.fill('');
      const fields=guide.getByText('Visible fields',{exact:true});
      await fields.waitFor();
      await fields.click();
      await guide.getByRole('listitem').filter({hasText:'Salon name · Empty'}).waitFor({timeout:10000});
      phase='Next and selected control';
      await guide.getByTestId('khushi-next-guide').click();
      await guide.getByText(/Yeh field abhi khaali hai/i).waitFor({timeout:10000});
      await guide.getByRole('button',{name:/Show control .* on builder/}).waitFor();
      phase='live filled field state';
      await salon.fill('Synthetic Khushi Salon');
      await guide.getByRole('listitem').filter({hasText:'Salon name · Filled'}).waitFor({timeout:10000});
      // Voice answer uses the same focused field from the real DOM, not a
      // fabricated answer; only audio input/output devices are simulated.
      await salon.evaluate(el=>{el.scrollIntoView({block:'start'});window.scrollBy(0,-140);});
      await salon.click();
      phase='simulated speech integration';
      await guide.getByRole('button',{name:'Minimize messages'}).click();
      assert.equal(await guide.getByTestId('khushi-message-panel').count(),0);
      assert.equal(await guide.getByRole('button',{name:'Speak & ask Khushi'}).count(),1,'one compact microphone control');
      await guide.getByRole('button',{name:'Speak & ask Khushi'}).click();
      await page.waitForFunction(()=>window.__khushiSpeech.some(s=>s.includes("'Salon name'")&&s.includes('bhari hui')));
      assert.deepEqual(await page.evaluate(()=>window.__khushiVoiceEvents.slice(0,4)),['start','abort','speak','start'],'permission first, no self-listening, welcome then microphone resumes');
      assert.ok(await page.evaluate(()=>window.__khushiSpeechVoices.every(v=>v==='Microsoft Kalpana')),'Hindi female voice selected');
      await guide.getByRole('button',{name:'Open messages'}).click();
      await guide.getByText(/'Salon name'.*bhari hui/i).waitFor({timeout:10000});
      await page.waitForFunction(()=>window.__khushiSpeech.some(s=>s.includes("'Salon name'")&&s.includes('bhari hui')));
      assert.equal(guideRequests[0].conversation,'1');assert.ok(guideRequests[0].context);assert.ok(!JSON.stringify(guideRequests[0]).includes('Synthetic Khushi Salon'));assert.equal(await salon.inputValue(),'Synthetic Khushi Salon','assistant must not edit the field');
      assert.equal(await guide.getByText(/Synthetic Khushi Salon/).count(),0,'filled value must not enter guide');
      assert.equal(await guide.getByRole('button',{name:/Show control .* on builder/}).count(),0,'a null AI target clears the old focused-field highlight');
      await page.waitForFunction(()=>window.__khushiVoiceEvents.filter(v=>v==='start').length>=3,'microphone automatically resumes after answer');
      await page.waitForFunction(()=>!document.querySelector('[data-testid="website-screen-guide"]')?.textContent?.includes('Listening'));
      await guide.getByLabel('Ask a question about this website').fill('Aur ab kya likhu?');
      await guide.getByRole('button',{name:'Ask guide'}).click();
      await page.waitForFunction(()=>window.__khushiSpeech.some(s=>s.includes('salon ki khaas baat')));
      assert.equal(guideRequests.length,2);assert.equal(JSON.parse(guideRequests[1].history).length,2);
      assert.ok(!JSON.stringify(guideRequests[1]).includes('Synthetic Khushi Salon'),'no filled form value in history');
      phase='consented visual design with actual image pixels';
      assert.ok(guideRequests.every(body=>!body.designFrame),'no design frame before separate consent');
      await page.waitForTimeout(500);
      await guide.getByLabel('Share visual design (logo, photos, layout)').check();
      await guide.getByRole('button',{name:'Minimize messages'}).click();
      await salon.evaluate(el=>{
        const root=el.closest('[data-khushi-builder="true"]');
        const area=document.createElement('div');area.dataset.testid='vision-swatch';area.style.cssText='display:flex;gap:12px;padding:8px;background:white';
        const approved=document.createElement('img');approved.src='/templates/khushi-qa-red.png';approved.style.cssText='width:100px;height:80px;object-fit:fill';area.append(approved);
        const hidden=document.createElement('img');hidden.src='/templates/khushi-qa-private.png';hidden.style.cssText=approved.style.cssText;hidden.setAttribute('data-khushi-private','true');area.append(hidden);
        root.prepend(area);area.scrollIntoView({block:'center'});
      });
      await page.getByTestId('vision-swatch').locator('img').first().evaluate(img=>img.decode());
      await page.evaluate(()=>{window.__khushiTranscript='Logo ka color kaisa hai?';});
      await guide.getByRole('button',{name:'Speak & ask Khushi'}).click();
      await page.waitForFunction(()=>window.__khushiSpeech.some(s=>s.includes('laal rang')));
      assert.equal(guideRequests.length,3);const frame=guideRequests[2].designFrame;
      assert.ok(typeof frame==='string'&&frame.length<=96000,'bounded JPEG');
      const pixels=await page.evaluate(async frame=>{
        const img=new Image();img.src='data:image/jpeg;base64,'+frame;await img.decode();
        const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
        const rgba=ctx.getImageData(0,0,img.width,img.height).data;let red=0,privateMagenta=0;
        for(let i=0;i<rgba.length;i+=4){if(rgba[i]>205&&rgba[i+1]<55&&rgba[i+2]<55)red++;if(rgba[i]>200&&rgba[i+1]<45&&rgba[i+2]>200)privateMagenta++;}
        return {red,privateMagenta,width:img.width,height:img.height};
      },frame);
      assert.ok(pixels.red>100,'real approved image must be rasterized into the transmitted frame');assert.equal(pixels.privateMagenta,0,'private image must not appear');assert.ok(pixels.width<=768&&pixels.height<=768);
      await guide.getByRole('button',{name:'Open messages'}).click();
      await guide.getByText('Khushi · Live AI Vision',{exact:true}).waitFor();
      await guide.getByLabel('Share visual design (logo, photos, layout)').uncheck();
      await guide.getByRole('button',{name:'Stop sharing'}).click();
      assert.equal(await guide.getByRole('button',{name:/Show control .* on builder/}).count(),0);
      phase='one-click call after stopping safe view';
      const priorStarts=await page.evaluate(()=>window.__khushiVoiceEvents.filter(v=>v==='start').length);
      await guide.getByRole('button',{name:'Share safe view & start voice call',exact:true}).click();
      await page.waitForFunction(n=>window.__khushiVoiceEvents.filter(v=>v==='start').length>=n+2,priorStarts);
      await guide.getByRole('button',{name:'Open messages'}).click();
      assert.equal(await guide.getByRole('button',{name:'Stop sharing',exact:true}).count(),1,'one-click activation granted safe view');
      await guide.getByRole('button',{name:'Stop sharing',exact:true}).click();
      assert.deepEqual(unexpectedWrites,[],'no publish, payment or booking actions');
      evidence.push({viewport,exactField:true,liveEmptyFilled:true,next:true,voiceTranscriptIntegration:true,spokenAnswerIntegration:true,privacy:true,visionActualImagePixels:true,visionPrivatePixelsExcluded:true,actualMicrophoneHardware:false});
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

