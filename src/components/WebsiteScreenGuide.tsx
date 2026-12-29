import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Mic, Volume2, X, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { KHUSHI_GUIDE_GREETING, KHUSHI_GUIDE_CLOSING, isGuideClosing, WEBSITE_GUIDE, guideAnswer, isGuideIntent, isGuideStage, localGuideIntent, safeGuideQuestion, type GuideStage, type GuideStatus, type GuideLanguage } from '../lib/websiteGuide';

import { FIELDS, SECTIONS, PLACEHOLDERS, fieldTarget, fieldAnswer, isNextGuideQuestion, type BuilderContext } from '../lib/builderFieldGuide';
import { snapshotBuilder } from '../lib/captureBuilder';
import { CONTROL_LABELS, VISUAL_WIDTH, VISUAL_HEIGHT, localVisualTarget, validVisualTarget, type VisualLayout } from '../lib/visualGuide';

type Recognition = {
 lang: string; continuous: boolean; interimResults: boolean;
 onresult: ((event: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void) | null;
 onerror: (() => void) | null; onend: (() => void) | null;
 start(): void; abort(): void;
};
type RecognitionWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

/** First-party guidance; visual sharing is opt-in and limited to redacted builder control geometry. */
export function WebsiteScreenGuide({stage, status = 'ready', visualRoot, stepLabel, nextStepLabel}: {stage: GuideStage; status?: GuideStatus; visualRoot?: RefObject<HTMLDivElement|null>; stepLabel?:string; nextStepLabel?:string}) {
 const [open,setOpen]=useState(false);
 const [language,setLanguage]=useState<GuideLanguage>('hi');
 const [question,setQuestion]=useState('');
 const [answer,setAnswer]=useState('');
 const [source,setSource]=useState<'ai'|'local'|'visual-ai'>('local');
 const [voice,setVoice]=useState(false);
 const [sharing,setSharing]=useState(false);
 const [context,setContext]=useState<BuilderContext|null>(null);
 const focused=useRef<HTMLElement|null>(null);
 const highlighted=useRef<HTMLElement|null>(null);
 const pending=useRef<string|null>(null);
 const [listening,setListening]=useState(false);
 const [micAvailable,setMicAvailable]=useState(false);
 const [micPolicyBlocked,setMicPolicyBlocked]=useState(false);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [visual,setVisual]=useState<VisualLayout|null>(null);
 const [target,setTarget]=useState<number|null>(null);
 const visualElements=useRef<HTMLElement[]>([]);
 const canShare=Boolean(visualRoot&&stage!=='payment'&&stage!=='booking');
 const currentTitle=stepLabel||WEBSITE_GUIDE[stage].title;
 const onward=nextStepLabel?(language==='hi'?` Sab zaroori details check karke agle step '${nextStepLabel}' par jaayein.`:` After reviewing the required details, go to the next step: '${nextStepLabel}'.`):'';
 function clearVisual(){setVisual(null);setContext(null);setTarget(null);visualElements.current=[];highlighted.current=null;focused.current=null;}
 function refreshVisual(){
   if(!canShare||!visualRoot?.current||isHidden())return null;
   const snap=snapshotBuilder(visualRoot.current,focused.current);
   visualElements.current=snap.elements;
   setVisual(old=>JSON.stringify(old)===JSON.stringify(snap.layout)?old:snap.layout);
   setContext(old=>JSON.stringify(old)===JSON.stringify(snap.context)?old:snap.context);
   const index=highlighted.current?snap.elements.indexOf(highlighted.current):-1;
   setTarget(index>=0?index+1:null);
   return snap;
 }
 function shareVisual(){
   if(!canShare||!visualRoot?.current||isHidden())return;
   setSharing(true);setNotice('');
   const snap=refreshVisual();
   if(!snap?.layout.length){visualRoot.current.scrollIntoView({block:'start',behavior:'smooth'});setNotice(language==='hi'?'Builder ke fields tak scroll karein, safe view apne aap update hoga.':'Scroll to the builder fields; the safe view updates automatically.');}
   const queued=pending.current;pending.current=null;
   if(queued&&snap){
      const chosen=fieldTarget(snap.context,queued,i=>validVisualTarget(snap.layout,i));
      const message=chosen?fieldAnswer(snap.context,chosen,currentTitle,language):null;
      if(chosen&&message){highlighted.current=snap.elements[chosen-1];pulseTarget(highlighted.current);setTarget(chosen);setAnswer(message);setSource('local');if(voice)speak(message);}
      else {setQuestion(queued);setAnswer(language==='hi'?'Safe view chalu hai. Jis field ke baare mein poochna hai us par click karein, phir Ask dabayein.':'Safe view is on. Click the field you need help with, then press Ask.');}
   }
 }
 useEffect(()=>{
   if(!open||!sharing||!canShare||!visualRoot?.current)return;
   const root=visualRoot.current;
   let frame=0;
   const schedule=()=>{if(frame)return;frame=requestAnimationFrame(()=>{frame=0;refreshVisual();});};
   const interact=(event:Event)=>{const el=event.target;if(el instanceof HTMLElement){const control=el.closest<HTMLElement>('input,textarea,select,button,[role="button"],[role="switch"]');if(control&&root.contains(control))focused.current=control;}schedule();};
   const observer=new MutationObserver(schedule);observer.observe(root,{subtree:true,childList:true,attributes:true,characterData:true});
   const resize=new ResizeObserver(schedule);resize.observe(root);
   for(const event of ['input','change','click','focusin'])root.addEventListener(event,interact);
   window.addEventListener('scroll',schedule,true);window.addEventListener('resize',schedule);
   schedule();
   return ()=>{observer.disconnect();resize.disconnect();if(frame)cancelAnimationFrame(frame);for(const event of ['input','change','click','focusin'])root.removeEventListener(event,interact);window.removeEventListener('scroll',schedule,true);window.removeEventListener('resize',schedule);};
 },[open,sharing,canShare,stage,visualRoot]);
 function pulseTarget(el:HTMLElement|null|undefined){
   if(el?.isConnected)el.animate?.([{outline:'3px solid #4f46e5',outlineOffset:'3px'},{outline:'3px solid #4f46e5',outlineOffset:'3px'},{outline:'none'}],{duration:2400});
 }
 function showTarget(){
   const el=highlighted.current;
   if(!el||!el.isConnected||!visualRoot?.current?.contains(el)||isHidden()){setNotice('The builder changed. Refresh the safe view and ask again.');return;}
   el.scrollIntoView({block:'center',behavior:'smooth'});
   pulseTarget(el);
 }
 const request=useRef<AbortController|null>(null);
 const recognition=useRef<Recognition|null>(null);
 const speaking=useRef(false);
 const greeted=useRef(false);
 const isHidden=()=>document.visibilityState==='hidden';
 const epoch=useRef(0);
 const next=guideAnswer(stage,'next',language,stage,status)+onward;
 const stop=useCallback(()=>{
   epoch.current += 1;
   request.current?.abort(); request.current=null;
   const mic=recognition.current; recognition.current=null;
   if(mic){mic.onresult=null;mic.onerror=null;mic.onend=null;try{mic.abort();}catch{/* already stopped */}}
   if(speaking.current&&typeof window!=='undefined'&&'speechSynthesis' in window){window.speechSynthesis.cancel();speaking.current=false;}
 },[]);
 const speak=useCallback((text:string)=>{
   if(typeof window==='undefined'||document.visibilityState==='hidden'||!('speechSynthesis' in window)||typeof SpeechSynthesisUtterance==='undefined')return;
   if(speaking.current)window.speechSynthesis.cancel();
   const utterance=new SpeechSynthesisUtterance(text);
   utterance.lang=language==='hi'?'hi-IN':'en-IN';
   utterance.onend=utterance.onerror=()=>{speaking.current=false;};
   speaking.current=true;
   window.speechSynthesis.speak(utterance);
 },[language]);
 // Cancel stale responses or spoken instructions whenever the actual step changes.
 useEffect(()=>{
   stop();clearVisual();pending.current=null;if(!canShare||!open)setSharing(false);setBusy(false);setListening(false);setAnswer('');setQuestion('');setNotice('');setSource('local');
   if(open&&voice){const message=greeted.current?next:KHUSHI_GUIDE_GREETING[language]+' '+next;greeted.current=true;speak(message);}
   return stop;
 },[stage,language,open,stop,canShare]); // Voice/status updates do not interrupt a spoken answer.
 useEffect(()=>{
   const policy=(document as Document & {permissionsPolicy?:{allowsFeature(name:string):boolean};featurePolicy?:{allowsFeature(name:string):boolean}}).permissionsPolicy || (document as Document & {featurePolicy?:{allowsFeature(name:string):boolean}}).featurePolicy;
   const browser=window as RecognitionWindow;
   const supported=Boolean(browser.SpeechRecognition||browser.webkitSpeechRecognition);
   setMicAvailable(supported&&policy?.allowsFeature('microphone')!==false);
   setMicPolicyBlocked(supported&&policy?.allowsFeature('microphone')===false);
   const visibility=()=>{
     if(document.visibilityState==='hidden'){
       greeted.current=false;stop();clearVisual();setSharing(false);pending.current=null;setOpen(false);setVoice(false);setBusy(false);setListening(false);setQuestion('');setAnswer('');
     }
   };
   document.addEventListener('visibilitychange',visibility);
   return ()=>{document.removeEventListener('visibilitychange',visibility);stop();};
 },[stop]);
 function close(){
   greeted.current=false;stop();clearVisual();setSharing(false);pending.current=null;setOpen(false);setVoice(false);setBusy(false);setListening(false);setQuestion('');setAnswer('');setNotice('');
 }
 async function ask(requestedQuestion=question,fromVoice=false){
   if(!open||busy||(listening&&!fromVoice)||document.visibilityState==='hidden')return;
   const text=safeGuideQuestion(requestedQuestion);
   if(!text){setNotice('Ask a short website-building question. Do not include private details, OTPs, URLs or credentials.');return;}
   if(isGuideClosing(text)){clearVisual();setSharing(false);pending.current=null;setQuestion('');setNotice('');setAnswer(KHUSHI_GUIDE_CLOSING[language]);setSource('local');if(voice)speak(KHUSHI_GUIDE_CLOSING[language]);return;}
   if(canShare&&!sharing&&localGuideIntent(text,stage).intent!=='outside'){
     pending.current=text;const message=language==='hi'?'Pehle Share safe builder view chalu karein, phir main isi screen ke exact field ka naam bataungi.':'Turn on Share safe builder view so I can identify the exact field on this screen.';
     setAnswer(message);setSource('local');if(voice)speak(message);return;
   }
   setNotice('');setQuestion('');setTarget(null);highlighted.current=null;setBusy(true);
   request.current?.abort();const controller=new AbortController();request.current=controller;
   const id=++epoch.current;
   let result=localGuideIntent(text,stage), mode:'ai'|'local'|'visual-ai'='local';
   const snap=canShare&&sharing?refreshVisual():null;
   const shared=snap?.layout.length?snap.layout:null;
   const semantic=shared?snap!.context:null;
   const exactTarget=shared&&semantic&&result.intent!=='outside'?fieldTarget(semantic,text,i=>validVisualTarget(shared,i)):null;
   // Known fields are answered immediately from the current live snapshot, not guessed by a remote model.
   if(exactTarget&&semantic&&snap&&status==='ready'){
      const directAnswer=fieldAnswer(semantic,exactTarget,currentTitle,language);
      if(directAnswer){highlighted.current=snap.elements[exactTarget-1];pulseTarget(highlighted.current);setTarget(exactTarget);setAnswer(directAnswer);setSource('local');setBusy(false);request.current=null;if(voice)speak(directAnswer);return;}
   }
   if(isNextGuideQuestion(text)&&sharing&&result.intent!=='outside'){
      const message=(!shared?(language==='hi'?'Builder ke fields tak scroll karein. ':'Scroll to the builder fields. '):(language==='hi'?'Jo fields abhi dikh rahe hain unhe check karein. Baaki fields tak scroll karein; sab zaroori details poori hone par Continue dabayein. ':'Review the visible fields and scroll to check the remaining fields. Press Continue only after required details are complete. '))+next;
      setAnswer(message);setSource('local');setBusy(false);request.current=null;if(voice)speak(message);return;
   }
   let selected=exactTarget??(shared&&result.stage===stage&&result.intent!=='outside'?localVisualTarget(shared,text,stage):null);
   const timer=window.setTimeout(()=>controller.abort(),10000);
   try{
     if(result.intent!=='outside'){
       const {data}=await supabase.auth.getSession();
       if(epoch.current!==id)return;
       if(!controller.signal.aborted&&data.session?.access_token){
         const response=await fetch('/api/website-guide',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},cache:'no-store',signal:controller.signal,body:shared?JSON.stringify({stage,question:text,visual:JSON.stringify(shared),context:JSON.stringify(semantic)}):JSON.stringify({stage,question:text})});
         if(response.ok){
           const value:unknown=await response.json();
           if(value&&typeof value==='object'&&'stage' in value&&'intent' in value&&isGuideStage(value.stage)&&isGuideIntent(value.intent)){
             result={stage:value.stage,intent:value.intent};mode='source' in value&&value.source==='ai'?'ai':'local';
             if(shared&&'source' in value&&value.source==='visual-ai'){mode='visual-ai';selected=selected??('target' in value&&validVisualTarget(shared,value.target)?value.target:null);}
           }
         }
       }
     }
   }catch{/* Same safe local screen guidance works if AI is unavailable. */}
   finally{window.clearTimeout(timer);if(request.current===controller)request.current=null;}
   if(epoch.current!==id||isHidden())return;
   const safeTarget=(result.stage===stage||exactTarget!==null)&&result.intent!=='outside'&&status==='ready'?selected:null;
   highlighted.current=safeTarget&&snap?snap.elements[safeTarget-1]:null;
   const currentIndex=highlighted.current?visualElements.current.indexOf(highlighted.current):-1;
   if(currentIndex>=0)pulseTarget(highlighted.current);
   setTarget(currentIndex>=0?currentIndex+1:null);
   const hint=safeTarget&&shared?(language==='hi'?' सुरक्षित व्यू में कंट्रोल '+safeTarget+' देखें: ':' In the safe view, look for control '+safeTarget+': ')+CONTROL_LABELS[shared[safeTarget-1][0]]+'.':'';
   const message=(safeTarget&&semantic?fieldAnswer(semantic,safeTarget,currentTitle,language):null)||(sharing&&result.intent!=='outside'&&result.stage===stage&&!safeTarget?(language==='hi'?'Jis field ke baare mein poochna hai, us par click karein aur phir Ask karein. Main uska exact naam bataungi. ':'Click the field you need help with, then ask again so I can name it. ')+guideAnswer(stage,result.intent,language,stage,status):guideAnswer(result.stage,result.intent,language,stage,status)+hint);
   setAnswer(message);setSource(mode);setBusy(false);
   if(voice)speak(message);
 }
 function speakGuide(){const message=greeted.current?next:KHUSHI_GUIDE_GREETING[language]+' '+next;greeted.current=true;speak(message);}
 function startMic(){
   if(!micAvailable||!open||listening||busy||document.visibilityState==='hidden')return;
   const browser=window as RecognitionWindow;
   const Constructor=browser.SpeechRecognition||browser.webkitSpeechRecognition;
   if(!Constructor){setNotice('Voice input is not supported in this browser. Type your question instead.');return;}
   if(speaking.current&&'speechSynthesis' in window){window.speechSynthesis.cancel();speaking.current=false;}
   try{
     const mic=new Constructor();recognition.current=mic;
     let transcript='';
     mic.lang=language==='hi'?'hi-IN':'en-IN';mic.continuous=false;mic.interimResults=false;
     mic.onresult=(event)=>{if(recognition.current===mic&&document.visibilityState!=='hidden'){transcript=(event.results[0]?.[0]?.transcript||'').slice(0,240);setQuestion(transcript);}};
     mic.onerror=()=>{if(recognition.current===mic){recognition.current=null;setListening(false);setNotice('Voice input is unavailable. You can type your question and listen to Khushi’s answer.');}};
     mic.onend=()=>{if(recognition.current===mic){recognition.current=null;setListening(false);if(transcript&&document.visibilityState!=='hidden')void ask(transcript,true);}};
     setNotice('');setListening(true);mic.start();
   }catch{recognition.current=null;setListening(false);setNotice('Microphone unavailable. Please type your question.');}
 }
 function enableBuilderVoice(){
   // This is an explicit user action: save edits before changing documents. The new route only permits self microphone.
   if(canShare&&window.confirm(language==='hi'?'Pehle apne changes Save kar lein. Voice access chalu karne ke liye Builder dobara kholna hai. Continue?':'Save your changes first. Reopen the builder with first-party voice access?'))window.location.assign('/?khushiVoice=1');
 }
 return <section className={open?'fixed z-40 bottom-3 right-3 left-3 sm:left-auto sm:w-[390px] max-h-[48dvh] sm:max-h-[76dvh] overflow-y-auto rounded-2xl border border-indigo-200 bg-white shadow-xl text-slate-900':'my-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 text-slate-900'} aria-label="Nexora website screen guide" data-testid="website-screen-guide">
   <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 p-3">
     <div className="flex items-center gap-2"><ShieldCheck size={18} className="text-indigo-700"/><div><strong className="text-sm">Khushi · NEXORA AI Website Guide</strong><p className="text-xs text-slate-600">Boliye aur apni poori salon website step-by-step banwayein.</p></div></div>
     <button type="button" className="min-h-11 rounded-lg bg-indigo-700 px-3 text-sm font-semibold text-white" aria-expanded={open} onClick={()=>{if(open)close();else{setOpen(true);setVoice(true);}}} title="Boliye aur apni poori salon website step-by-step banwayein.">{open?'Close guide':<span className="inline-flex items-center gap-2"><Mic size={18}/> Talk to Khushi (Live Website Builder Guide)</span>}</button>
   </div>
   {open&&<div className="space-y-3 border-t border-indigo-200 p-3">
     <p className="text-xs text-slate-600">Khushi can guide this step. You may share a safe live view of the current NEXORA builder controls and approved field labels only. No screen screenshots, other tabs, desktop, images or filled form values. You control every edit and publish.</p>
     <p className="text-sm font-semibold" data-testid="khushi-current-section">{currentTitle}{nextStepLabel?' · Next: '+nextStepLabel:''}</p>
     {canShare&&<div className="space-y-2 rounded-xl border border-indigo-200 bg-white p-3" data-testid="khushi-visual-guide">
       <p className="text-sm font-semibold">Safe builder view / सुरक्षित स्क्रीन गाइड</p>
       <p className="text-xs text-slate-600">Only approved labels, visible controls and empty/filled status. Updates automatically as you scroll, click or edit. No screenshots or entered values. Sharing ends when you close the guide, leave the tab or enter a restricted step.</p>
       <div className="flex flex-wrap gap-2">
         <button type="button" disabled={busy} className="min-h-11 rounded-lg bg-indigo-700 px-3 text-xs font-semibold text-white disabled:opacity-50" onClick={shareVisual}>{sharing?'Refresh safe view':'Share safe builder view'}</button>
         {sharing&&<button type="button" className="min-h-11 rounded-lg border px-3 text-xs font-semibold" onClick={()=>{stop();clearVisual();setSharing(false);pending.current=null;setBusy(false);setListening(false);setAnswer('');setNotice('Safe view sharing stopped.');}}>Stop sharing</button>}
       </div>
       {visual&&<><div className="relative overflow-hidden rounded-lg border bg-slate-100 max-w-[240px]" style={{aspectRatio:'3 / 2'}} aria-label="Redacted map of builder controls">
         {visual.map(([kind,x,y,w,h,disabled],i)=><div key={i} title={context?.fields[i]?.[0]?FIELDS[context.fields[i][0]-1][0]:CONTROL_LABELS[kind]} className={'absolute rounded-sm border '+(target===i+1?'border-indigo-800 bg-indigo-200 ring-2 ring-indigo-600':disabled?'border-slate-400 bg-slate-200':'border-indigo-400 bg-indigo-100')} style={{left:x/VISUAL_WIDTH*100+'%',top:y/VISUAL_HEIGHT*100+'%',width:w/VISUAL_WIDTH*100+'%',height:h/VISUAL_HEIGHT*100+'%'}}><span className="absolute left-0 top-0 rounded bg-indigo-900 px-0.5 text-[9px] font-bold leading-3 text-white">{i+1}</span></div>)}
       </div><p className="text-xs text-slate-600" role="status">{visual.length} visible controls · Live safe view. Sent only when you ask a question.</p>
       {context&&<details className="text-xs text-slate-700"><summary>Visible fields</summary><div><strong>{SECTIONS[context.section-1]||WEBSITE_GUIDE[stage].title}</strong><ul className="mt-1 list-disc pl-4">{context.fields.map(([id,state,placeholder],i)=>id?<li key={i}>{FIELDS[id-1][0]}{placeholder?' · '+PLACEHOLDERS[placeholder-1]:''}{state===1?' · Empty':state===2?' · Filled':''}</li>:null)}</ul></div></details>}
       {target!==null&&<button type="button" className="min-h-11 rounded-lg border border-indigo-600 px-3 text-xs font-semibold text-indigo-800" onClick={showTarget}>Show control {target} on builder</button>}</>}
     </div>}
     <div className="flex flex-wrap items-center gap-2">
       <label className="text-xs font-semibold">Language <select aria-label="Guide language" className="rounded-lg border bg-white p-2" value={language} onChange={e=>setLanguage(e.target.value==='en'?'en':'hi')}><option value="hi">हिन्दी / Hinglish</option><option value="en">English</option></select></label>
       <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-white px-3 text-xs font-semibold" onClick={speakGuide}><Volume2 size={16}/> Listen</button>
       <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={voice} onChange={e=>{setVoice(e.target.checked);if(e.target.checked)speakGuide();else if(speaking.current&&'speechSynthesis' in window){window.speechSynthesis.cancel();speaking.current=false;}}}/> Speak next steps and answers</label>
     </div>
     <div className="rounded-xl border border-indigo-100 bg-white p-3 text-sm leading-relaxed" aria-live="polite" data-testid="website-guide-current">{next}</div>
     <button type="button" disabled={busy||listening} className="min-h-11 w-full rounded-lg bg-indigo-700 px-4 text-sm font-semibold text-white disabled:opacity-50" data-testid="khushi-next-guide" onClick={()=>void ask('next')}>Next — Khushi, ab kya karna hai?</button>
     <form className="space-y-2" onSubmit={e=>{e.preventDefault();void ask();}}>
       <label className="block text-xs font-semibold" htmlFor="website-guide-question">Ask a question about this website</label>
       <textarea id="website-guide-question" rows={2} maxLength={240} value={question} onChange={e=>setQuestion(e.target.value)} className="w-full rounded-xl border bg-white p-3 text-sm" placeholder="अभी क्या करना है? / What should I do now?" />
       <p className="text-xs text-slate-600">Ask sends your question, current step, and the safe map only if you have shared it, to the Nexora AI service when configured. Speak & ask submits the recognized text when speech input stops. Use typed questions if voice is unavailable. Never share passwords, OTPs or payment details.</p>
       <div className="flex flex-wrap gap-2">
         {micPolicyBlocked&&canShare&&<button type="button" className="min-h-11 rounded-lg border bg-white px-3 text-sm" onClick={enableBuilderVoice}>Enable builder voice (save first, reload)</button>}
         {micAvailable&&canShare&&<button type="button" disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-white px-3 text-sm" onClick={()=>{if(listening){const mic=recognition.current;recognition.current=null;try{mic?.abort();}catch{}setListening(false);}else startMic();}}>{listening?<X size={16}/>:<Mic size={16}/>} {listening?'Stop microphone':'Speak & ask Khushi'}</button>}
         <button type="submit" disabled={busy||listening||!question.trim()} className="min-h-11 rounded-lg bg-indigo-700 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy?'Thinking…':'Ask guide'}</button>
       </div>
     </form>
     {notice&&<p className="text-sm text-amber-900" role="status">{notice}</p>}
     {answer&&<div className="rounded-xl bg-white p-3 text-sm leading-relaxed" aria-live="polite"><p className="mb-2 text-xs font-semibold text-indigo-800">{source==='visual-ai'?'AI visual-map guidance':source==='ai'?'AI-selected website guidance':'Built-in website guidance'}</p>{answer}<button type="button" className="mt-2 block text-xs font-semibold text-indigo-800 underline" onClick={()=>speak(answer)}>Listen to answer</button></div>}
   </div>}
 </section>;
}
