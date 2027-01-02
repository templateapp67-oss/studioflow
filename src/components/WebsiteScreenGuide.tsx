import { LiveDograhBuilder } from './LiveDograhBuilder';
import { useCallback, useEffect, useRef, useState, type RefObject, type PointerEvent as ReactPointerEvent } from 'react';
import { supabase } from '../lib/supabase';
import { KHUSHI_GUIDE_CLOSING, isGuideClosing, WEBSITE_GUIDE, guideAnswer, isGuideIntent, isGuideStage, localGuideIntent, safeGuideQuestion, safeConversationAnswer, type GuideTurn, type GuideStage, type GuideStatus, type GuideLanguage } from '../lib/websiteGuide';

import { fieldTarget, fieldAnswer, isNextGuideQuestion, parseStepCompletion, stepReady, FIELDS, isAdvanceField } from '../lib/builderFieldGuide';
import { snapshotBuilder } from '../lib/captureBuilder';
import { captureBuilderDesign } from '../lib/builderVision';
import { isDesignGuideStage } from '../lib/designGuideProtocol.js';
import { CONTROL_LABELS, localVisualTarget, validVisualTarget } from '../lib/visualGuide';

type Recognition = {
 lang: string; continuous: boolean; interimResults: boolean;
 onresult: ((event: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void) | null;
 onstart: (() => void) | null; onerror: ((event: {error?: string}) => void) | null; onend: (() => void) | null;
 start(): void; abort(): void;
};
type RecognitionWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

// Voice gender is not exposed by browser APIs. Match known female Indian voices.
function indianFemaleVoice(voices: SpeechSynthesisVoice[], language: GuideLanguage) {
  const candidates=voices.filter(v=>/^(hi|en)[-_]IN$/i.test(v.lang)&&/\b(kalpana|swara|heera|neerja|aarohi|aashi|ananya|aditi|raveena|veena|female)\b/i.test(v.name));
  const preferred=language==='hi'?'hi-IN':'en-IN';
  return candidates.find(v=>v.lang.replace('_','-').toLowerCase()===preferred.toLowerCase())||candidates[0]||null;
}
/** First-party guidance; visual sharing is opt-in and limited to redacted builder control geometry. */
function LocalFixtureWebsiteScreenGuide({stage, status = 'ready', visualRoot, stepLabel, nextStepLabel, designMedia=[]}: {stage: GuideStage; status?: GuideStatus; visualRoot?: RefObject<HTMLDivElement|null>; stepLabel?:string; nextStepLabel?:string; designMedia?:readonly string[]}) {
 const [open,setOpen]=useState(false);
 const active=useRef(false);
 const [position,setPosition]=useState<{left:number;top:number}|null>(null);
 const drag=useRef<{x:number;y:number;left:number;top:number;moved:boolean}|null>(null);
 const suppressClick=useRef(false);
 const history=useRef<GuideTurn[]>([]);
 const [talking,setTalking]=useState(false);
  const utteranceRef=useRef<SpeechSynthesisUtterance|null>(null);
 const voiceSession=useRef(false);
 const resumeTimer=useRef<number|null>(null);
 const resumeMic=useRef<()=>void>(()=>{});
 const clampPosition=(left:number,top:number)=>({left:Math.max(8,Math.min(window.innerWidth-60,left)),top:Math.max(8,Math.min(window.innerHeight-60,top))});
 function dragStart(e:ReactPointerEvent<HTMLButtonElement>){
   if(e.button!==0)return;
   const rect=e.currentTarget.getBoundingClientRect();
   drag.current={x:e.clientX,y:e.clientY,left:rect.left,top:rect.top,moved:false};
   suppressClick.current=false;e.currentTarget.setPointerCapture(e.pointerId);
 }
 function dragMove(e:ReactPointerEvent<HTMLButtonElement>){
   const d=drag.current;if(!d)return;
   const dx=e.clientX-d.x,dy=e.clientY-d.y;
   if(Math.hypot(dx,dy)>5)d.moved=true;
   if(d.moved)setPosition(clampPosition(d.left+dx,d.top+dy));
 }
 function dragEnd(){suppressClick.current=Boolean(drag.current?.moved);drag.current=null;}
 useEffect(()=>{const resize=()=>setPosition(p=>p?clampPosition(p.left,p.top):null);window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);},[]);
 const [language]=useState<GuideLanguage>('hi');
 const [question,setQuestion]=useState('');
 const [answer,setAnswer]=useState('');
 const [source,setSource]=useState<'ai'|'local'|'visual-ai'|'conversation-ai'>('local');
 const [voice,setVoice]=useState(false);
 const [sharing,setSharing]=useState(false);
 const [designConsent,setDesignConsent]=useState(false);
 const [designSeen,setDesignSeen]=useState(false);

 const focused=useRef<HTMLElement|null>(null);
 const highlighted=useRef<HTMLElement|null>(null);
 const pending=useRef<string|null>(null);
 const [listening,setListening]=useState(false);
 const [micAvailable,setMicAvailable]=useState(false);
 const [micPolicyBlocked,setMicPolicyBlocked]=useState(false);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');

 const visualElements=useRef<HTMLElement[]>([]);
 const canShare=Boolean(visualRoot&&stage!=='payment'&&stage!=='booking');
 const canDesign=canShare&&isDesignGuideStage(stage);
 const currentTitle=stepLabel||WEBSITE_GUIDE[stage].title;
 function readCompletion(){
   try{return parseStepCompletion(JSON.parse(visualRoot?.current?.dataset.khushiCompletion||'null'))}catch{return null}
 }
 function completionAdvice(){
   const c=readCompletion();
   if(stepReady(c))return '';
   const labels=c?.missing.map(id=>FIELDS[id-1][0])??[];
   const label=labels[0];
   const list=labels.map(name=>"'"+name+"'").join(', ');
   if(language==='hi')return label?`Abhi Continue mat karein. Yeh fields poore ya sahi karein: ${list}. Pehle '${label}' par kaam karein.`:c?.busy?'Abhi upload ya save poora hone ka wait karein.':'Poore step ki completion confirm nahi hai. Pehle fields check karein.';
   return label?`Do not Continue yet. Complete or correct these fields: ${list}. Start with '${label}'.`:c?.busy?'Wait for the upload or save to finish.':'Review the entire step before continuing.';
 }
 const onward=nextStepLabel&&stepReady(readCompletion())?(language==='hi'?` Sab zaroori details check karke agle step '${nextStepLabel}' par jaayein.`:` After reviewing the required details, go to the next step: '${nextStepLabel}'.`):'';
 function clearVisual(){setDesignSeen(false);visualElements.current=[];highlighted.current=null;focused.current=null;}
 function refreshVisual(){
   if(stage==='workspace'||!canShare||!visualRoot?.current||isHidden())return null;
   const snap=snapshotBuilder(visualRoot.current,focused.current);
   visualElements.current=snap.elements;
   return snap;
 }
 function shareVisual(){
   if(!canShare||!visualRoot?.current||isHidden())return false;
   setSharing(true);setNotice('');
   const snap=refreshVisual();
   if(stage!=='workspace'&&!snap?.layout.length){setNotice(language==='hi'?'Builder ke fields tak scroll karein, safe view apne aap update hoga.':'Scroll to the builder fields; the safe view updates automatically.');}
   const queued=pending.current;pending.current=null;
   if(queued&&snap){
      const chosen=fieldTarget(snap.context,queued,i=>validVisualTarget(snap.layout,i),stepReady(readCompletion()));
      const message=chosen?fieldAnswer(snap.context,chosen,currentTitle,language):null;
      if(chosen&&message){highlighted.current=snap.elements[chosen-1];pulseTarget(highlighted.current);setAnswer(message);setSource('local');}
      else {setQuestion(queued);setAnswer(language==='hi'?'Safe view chalu hai. Jis field ke baare mein poochna hai us par click karein, phir bolkar poochhein.':'Safe view is on. Click the field you need help with, then ask aloud.');}
   }
   return true;
 }
 useEffect(()=>{
   if(stage==='workspace'||!open||!sharing||!canShare||!visualRoot?.current)return;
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
 const request=useRef<AbortController|null>(null);
 const recognition=useRef<Recognition|null>(null);
 const speaking=useRef(false);
 const greeted=useRef(false);
 const isHidden=()=>document.visibilityState==='hidden';
 const epoch=useRef(0);
 const next=completionAdvice()||guideAnswer(stage,'next',language,stage,status)+onward;
 const stop=useCallback(()=>{
   epoch.current += 1;
    voiceSession.current=false;if(resumeTimer.current!==null){window.clearTimeout(resumeTimer.current);resumeTimer.current=null;}
   request.current?.abort(); request.current=null;
   const mic=recognition.current; recognition.current=null;
   if(mic){mic.onstart=null;mic.onresult=null;mic.onerror=null;mic.onend=null;try{mic.abort();}catch{/* already stopped */}}
   utteranceRef.current=null;if(speaking.current&&typeof window!=='undefined'&&'speechSynthesis' in window){window.speechSynthesis.cancel();speaking.current=false;}setTalking(false);
  },[]);
  const queueListening=useCallback(()=>{
    if(!voiceSession.current)return;
    if(resumeTimer.current!==null)window.clearTimeout(resumeTimer.current);
    resumeTimer.current=window.setTimeout(()=>{resumeTimer.current=null;if(voiceSession.current)resumeMic.current();},250);
  },[]);
  const speak=useCallback((text:string,resume=false)=>{
    if(typeof window==='undefined'||document.visibilityState==='hidden')return;
    if(!('speechSynthesis' in window)||typeof SpeechSynthesisUtterance==='undefined'){if(resume)queueListening();return;}
    utteranceRef.current=null;
    if(speaking.current)window.speechSynthesis.cancel();
    const utterance=new SpeechSynthesisUtterance(text);
    utterance.lang=language==='hi'?'hi-IN':'en-IN';
    const selected=indianFemaleVoice(window.speechSynthesis.getVoices(),language);
    if(selected){utterance.voice=selected;utterance.lang=selected.lang;}
    utterance.rate=0.96;utterance.pitch=1;utteranceRef.current=utterance;
    const finish=()=>{if(utteranceRef.current!==utterance)return;utteranceRef.current=null;speaking.current=false;setTalking(false);if(resume)queueListening();};
    utterance.onend=finish;utterance.onerror=finish;
    speaking.current=true;setTalking(true);
    try{window.speechSynthesis.speak(utterance);}catch{finish();}
  },[language,queueListening]);
 // Switch steps without requiring a second click. Cancel stale audio/requests
 // and resume only an explicitly active, still-safe session.
 useEffect(()=>{
   const continueCall=active.current&&canShare;
   stop();clearVisual();pending.current=null;setBusy(false);setListening(false);setAnswer('');setQuestion('');setNotice('');setSource('local');
   if(continueCall){setSharing(true);setDesignConsent(canDesign);voiceSession.current=true;queueListening();}
   else {active.current=false;setOpen(false);setSharing(false);setDesignConsent(false);history.current=[];setVoice(false);}
 },[stage,canShare,canDesign,stop,queueListening]);
 useEffect(()=>{
   const policy=(document as Document & {permissionsPolicy?:{allowsFeature(name:string):boolean};featurePolicy?:{allowsFeature(name:string):boolean}}).permissionsPolicy || (document as Document & {featurePolicy?:{allowsFeature(name:string):boolean}}).featurePolicy;
   const browser=window as RecognitionWindow;
   const supported=Boolean(browser.SpeechRecognition||browser.webkitSpeechRecognition);
   setMicAvailable(supported&&policy?.allowsFeature('microphone')!==false);
   setMicPolicyBlocked(supported&&policy?.allowsFeature('microphone')===false);
   const visibility=()=>{
     if(document.visibilityState==='hidden'){
       active.current=false;greeted.current=false;history.current=[];stop();clearVisual();setSharing(false);setDesignConsent(false);pending.current=null;setOpen(false);setVoice(false);setBusy(false);setListening(false);setQuestion('');setAnswer('');
     }
   };
   document.addEventListener('visibilitychange',visibility);
   return ()=>{document.removeEventListener('visibilitychange',visibility);stop();};
 },[stop]);
 function close(){
   active.current=false;greeted.current=false;history.current=[];stop();clearVisual();setSharing(false);setDesignConsent(false);pending.current=null;setOpen(false);setVoice(false);setBusy(false);setListening(false);setQuestion('');setAnswer('');setNotice('');
 }
 async function ask(requestedQuestion=question,fromVoice=false){
   if(!active.current||!open||busy||(listening&&!fromVoice)||document.visibilityState==='hidden')return;
   const text=safeGuideQuestion(requestedQuestion);
   if(!text){if(fromVoice)queueListening();setNotice('Ask a short website-building question. Do not include private details, OTPs, URLs or credentials.');return;}
   if(isGuideClosing(text)){active.current=false;voiceSession.current=false;history.current=[];clearVisual();setSharing(false);setDesignConsent(false);pending.current=null;setOpen(false);setQuestion('');setNotice('');setAnswer(KHUSHI_GUIDE_CLOSING[language]);setSource('local');if(voice||fromVoice)speak(KHUSHI_GUIDE_CLOSING[language]);return;}
   if(canShare&&!sharing)return;
   if(stage==='workspace'){const intent=localGuideIntent(text,stage).intent;const message=guideAnswer(stage,intent,language,stage,status);setAnswer(message);setSource('local');if(voice||fromVoice)speak(message,fromVoice);return;}
   setNotice('');setQuestion('');highlighted.current=null;setBusy(true);
   request.current?.abort();const controller=new AbortController();request.current=controller;
   const id=++epoch.current;
   let result=localGuideIntent(text,stage), mode:'ai'|'local'|'visual-ai'|'conversation-ai'='local';
    const live=voice||fromVoice||designConsent||!isNextGuideQuestion(text);
    let conversationalAnswer='';
    let frameReceived=false;
   const snap=canShare&&sharing?refreshVisual():null;
   const shared=snap?.layout.length?snap.layout:null;
   const semantic=shared?snap!.context:null;
   const exactTarget=shared&&semantic&&result.intent!=='outside'?fieldTarget(semantic,text,i=>validVisualTarget(shared,i),stepReady(readCompletion())):null;
   // Known fields are answered immediately from the current live snapshot, not guessed by a remote model.
   if(!live&&exactTarget&&semantic&&snap&&status==='ready'){
      const directAnswer=fieldAnswer(semantic,exactTarget,currentTitle,language);
      if(directAnswer){highlighted.current=snap.elements[exactTarget-1];pulseTarget(highlighted.current);setAnswer(directAnswer);setSource('local');setBusy(false);request.current=null;if(voice)speak(directAnswer);return;}
   }
   if(!live&&isNextGuideQuestion(text)&&sharing&&result.intent!=='outside'){
      const message=completionAdvice()||(!shared?(language==='hi'?'Builder ke fields tak scroll karein. ':'Scroll to the builder fields. '):(language==='hi'?'Jo fields abhi dikh rahe hain unhe check karein. Baaki fields tak scroll karein; sab zaroori details poori hone par Continue dabayein. ':'Review the visible fields and scroll to check the remaining fields. Press Continue only after required details are complete. '))+next;
      setAnswer(message);setSource('local');setBusy(false);request.current=null;if(voice)speak(message);return;
   }
   let selected=exactTarget??(shared&&result.stage===stage&&result.intent!=='outside'?localVisualTarget(shared,text,stage):null);
   const timer=window.setTimeout(()=>controller.abort(),14000);
   try{
     if(result.intent!=='outside'){
       const {data}=await supabase.auth.getSession();
       if(epoch.current!==id)return;
       if(!controller.signal.aborted&&data.session?.access_token){
         const frame=live&&canDesign&&sharing&&designConsent&&visualRoot?.current?await captureBuilderDesign(visualRoot.current,snap,designMedia,controller.signal):null;
         if(epoch.current!==id||isHidden())return;
         if(controller.signal.aborted)throw new Error('Builder guide request timed out');
         setDesignSeen(false);
         const response=await fetch('/api/website-guide',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},cache:'no-store',signal:controller.signal,body:shared?JSON.stringify({stage,question:text,visual:JSON.stringify(shared),context:JSON.stringify(semantic),...(live?{conversation:'1',language,history:JSON.stringify(history.current)}:{}),...(frame?{designFrame:frame.jpeg}:{})}):frame?JSON.stringify({stage,question:text,conversation:'1',language,history:JSON.stringify(history.current),designFrame:frame.jpeg}):JSON.stringify({stage,question:text})});
         if(response.ok){
           const value:unknown=await response.json();
           if(value&&typeof value==='object'&&'stage' in value&&'intent' in value&&isGuideStage(value.stage)&&isGuideIntent(value.intent)){
             result={stage:value.stage,intent:value.intent};mode='source' in value&&value.source==='ai'?'ai':'local';
              if(live&&(shared||frame)&&'source' in value&&value.source==='conversation-ai'&&'answer' in value){conversationalAnswer=safeConversationAnswer(value.answer);if(conversationalAnswer){mode='conversation-ai';frameReceived=Boolean(frame&&'designSeen' in value&&value.designSeen===true);selected=shared&&'target' in value&&validVisualTarget(shared,value.target)?value.target:null;}}
             if(shared&&'source' in value&&value.source==='visual-ai'){mode='visual-ai';selected=selected??('target' in value&&validVisualTarget(shared,value.target)?value.target:null);}
           }
         }
       }
     }
   }catch{/* Same safe local screen guidance works if AI is unavailable. */}
   finally{window.clearTimeout(timer);if(request.current===controller)request.current=null;}
   if(epoch.current!==id||isHidden())return;
   const safeTarget=(result.stage===stage||exactTarget!==null)&&result.intent!=='outside'&&status==='ready'&&(!selected||!semantic||stepReady(readCompletion())||!isAdvanceField(semantic.fields[selected-1]?.[0]||0))?selected:null;
   highlighted.current=safeTarget&&snap?snap.elements[safeTarget-1]:null;
   const currentIndex=highlighted.current?visualElements.current.indexOf(highlighted.current):-1;
   if(currentIndex>=0)pulseTarget(highlighted.current);
   const hint=safeTarget&&shared?(language==='hi'?' सुरक्षित व्यू में कंट्रोल '+safeTarget+' देखें: ':' In the safe view, look for control '+safeTarget+': ')+CONTROL_LABELS[shared[safeTarget-1][0]]+'.':'';
   const message=(safeTarget&&semantic?fieldAnswer(semantic,safeTarget,currentTitle,language):null)||(sharing&&result.intent!=='outside'&&result.stage===stage&&!safeTarget?(language==='hi'?'Jis field ke baare mein poochna hai, us par click karein aur phir bolkar poochhein. Main uska exact naam bataungi. ':'Click the field you need help with, then ask again so I can name it. ')+guideAnswer(stage,result.intent,language,stage,status):guideAnswer(result.stage,result.intent,language,stage,status)+hint);
   if(live&&conversationalAnswer){
      if(isNextGuideQuestion(text)&&completionAdvice())conversationalAnswer=completionAdvice();
      history.current=[...history.current,{role:'user' as const,text},{role:'assistant' as const,text:conversationalAnswer}].slice(-4);
      setAnswer(conversationalAnswer);setDesignSeen(frameReceived);setSource('conversation-ai');setBusy(false);if(voice||fromVoice)speak(conversationalAnswer,true);return;
    }
    setAnswer(message);setSource(mode);setBusy(false);
    if(live&&result.intent!=='outside'){voiceSession.current=false;active.current=false;setOpen(false);setSharing(false);setDesignConsent(false);history.current=[];setNotice('Live AI connect nahi hua. Dobara Khushi par tap karein.');return;}
    if(voice||fromVoice)speak(message,fromVoice);
 }
 
  function beginVoice(){
    if(active.current||open||speaking.current){close();return;}
    if(!micAvailable){setNotice(micPolicyBlocked?'Is page par microphone allow nahi hai. Builder ko normal login se kholein.':'Microphone unavailable. Browser microphone check karein.');return;}
    if(!canShare||isHidden()||busy)return;
    // One deliberate click starts microphone plus approved builder-only vision.
    // The launcher's accessible name and hover/focus hint explain this scope.
    if(!shareVisual()){setNotice('Builder view unavailable.');return;}
    active.current=true;setOpen(true);setDesignConsent(canDesign);setVoice(true);
    startMic(true,true,true);
  }
 function startMic(_minimize=true,greetOnStart=false,newlyShared=false){
   if(!micAvailable||!active.current||(!sharing&&!newlyShared)||!canShare||listening||recognition.current||busy||document.visibilityState==='hidden')return;
   if(resumeTimer.current!==null){window.clearTimeout(resumeTimer.current);resumeTimer.current=null;}
   const browser=window as RecognitionWindow;
   const Constructor=browser.SpeechRecognition||browser.webkitSpeechRecognition;
   if(!Constructor){setNotice('Voice input is not supported in this browser.');return;}
   if(speaking.current&&'speechSynthesis' in window){utteranceRef.current=null;window.speechSynthesis.cancel();speaking.current=false;setTalking(false);}
   try{
     const mic=new Constructor();recognition.current=mic;
     let transcript='';
     mic.lang=language==='hi'?'hi-IN':'en-IN';mic.continuous=false;mic.interimResults=false;
     mic.onstart=()=>{
       if(recognition.current!==mic||isHidden())return;
       setNotice('');
       if(!greetOnStart){setListening(true);return;}
       recognition.current=null;mic.onstart=null;mic.onresult=null;mic.onerror=null;mic.onend=null;
       try{mic.abort();}catch{/* already stopped */}
       setListening(false);greeted.current=true;
       speak(language==='hi'?'नमस्ते! नेक्सोरा सैलून ओएस में आपका स्वागत है। मैं खुशी हूँ। बोलिए, वेबसाइट बनाने में आपको क्या मदद चाहिए?':'Welcome to NEXORA SalonOS! I am Khushi. How can I help you build your website?',true);
     };
     mic.onresult=(event)=>{if(recognition.current===mic&&document.visibilityState!=='hidden'){transcript=(event.results[0]?.[0]?.transcript||'').slice(0,240);setQuestion(transcript);}};
     mic.onerror=(event)=>{if(recognition.current===mic){recognition.current=null;voiceSession.current=false;active.current=false;setOpen(false);setSharing(false);setDesignConsent(false);setListening(false);const reason=event.error;setNotice(reason==='not-allowed'||reason==='service-not-allowed'?'Mic permission: Chrome site settings → Microphone → Allow, then tap mic.':reason==='no-speech'?'Awaaz nahi mili. Khushi par tap karke phir boliye.':reason==='audio-capture'?'Microphone nahi mila. Connected mic check karein.':reason==='network'?'Voice connection interrupted. Tap Khushi to retry.':'Mic chalu nahi hua. Tap Khushi to retry.');}};
     mic.onend=()=>{if(recognition.current===mic){recognition.current=null;setListening(false);if(transcript&&document.visibilityState!=='hidden')void ask(transcript,true);else {voiceSession.current=false;active.current=false;setOpen(false);setSharing(false);setDesignConsent(false);setNotice('Awaaz nahi mili. Khushi par phir tap karein.');}}};
     setNotice('');voiceSession.current=true;setVoice(true);mic.start();
   }catch{recognition.current=null;voiceSession.current=false;active.current=false;setOpen(false);setSharing(false);setDesignConsent(false);setListening(false);setNotice('Mic chalu nahi hua. Tap Khushi to retry.');}
 }
 useEffect(()=>{resumeMic.current=()=>startMic(false);});
 // No message panel, no guide settings, no secondary control, no reload.
 if(!canShare)return null;
 const state=listening?'listening':talking?'speaking':busy?'thinking':open?'connecting':'idle';
 return <section aria-label="Khushi" data-testid="website-screen-guide" data-voice-state={state} data-ai-source={source} data-design-seen={designSeen?'true':'false'}>
   <div className="group fixed z-50" style={position?{left:position.left,top:position.top}:{right:12,bottom:16}}>
     <button type="button" data-testid="khushi-launcher" aria-pressed={open}
       aria-label={open?'End Khushi voice and safe builder sharing':'Talk to Khushi — start microphone and share only approved visible NEXORA builder fields and design'}
       title={open?'End call and sharing':'Talk to Khushi · microphone + safe builder view (no other tabs or private values) · drag to move'}
       className={'relative flex h-14 w-14 select-none touch-none items-center justify-center rounded-full border-2 shadow-lg transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 '+(listening?'border-emerald-300 bg-emerald-600':talking?'border-violet-300 bg-violet-700':busy?'border-amber-300 bg-indigo-800':'border-indigo-200 bg-indigo-800')}
       onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd}
       onClick={()=>{if(suppressClick.current){suppressClick.current=false;return;}beginVoice();}}>
       <span aria-hidden="true" className={'pointer-events-none absolute inset-0 rounded-full border-2 border-white/60 '+(open?'motion-safe:animate-pulse':'')}/>
       <span aria-hidden="true" className="relative flex h-9 w-10 items-center justify-center rounded-[45%] bg-white shadow-inner">
         <span className="absolute left-2 top-2.5 h-2 w-1.5 rounded-full bg-indigo-900"/><span className="absolute right-2 top-2.5 h-2 w-1.5 rounded-full bg-indigo-900"/>
         <span className={'absolute bottom-2 rounded-full bg-indigo-800 '+(talking?'h-3 w-3 motion-safe:animate-pulse':listening?'h-2 w-2':'h-1.5 w-3')}/>
       </span>
     </button>
     {!notice&&!open&&<span className="pointer-events-none absolute bottom-full right-0 mb-2 hidden w-40 rounded-md bg-slate-900 p-2 text-[11px] text-white group-hover:block group-focus-within:block">Tap to talk · mic + approved NEXORA Builder view only</span>}
     {notice&&<span role="status" className="pointer-events-none absolute bottom-full right-0 mb-2 w-40 rounded-md bg-slate-900 p-2 text-[11px] text-white shadow">{notice}</span>}
   </div>
   <span className="sr-only" role="status" aria-live="polite">{state}{answer?' · '+answer:''}</span>
 </section>;
}

/** The offline legacy fixture stays isolated from the actual production provider. */
export function WebsiteScreenGuide(props:Parameters<typeof LocalFixtureWebsiteScreenGuide>[0]) {
 if(typeof window!=='undefined' && window.location.origin==='https://nexorasalon.online') return <LiveDograhBuilder {...props}/>;
 return <LocalFixtureWebsiteScreenGuide {...props}/>;
}

