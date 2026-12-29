import { useCallback, useEffect, useRef, useState, type RefObject, type PointerEvent as ReactPointerEvent } from 'react';
import { Mic, X, Minus, Maximize2, MessageCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { KHUSHI_GUIDE_CLOSING, isGuideClosing, WEBSITE_GUIDE, guideAnswer, isGuideIntent, isGuideStage, localGuideIntent, safeGuideQuestion, safeConversationAnswer, type GuideTurn, type GuideStage, type GuideStatus, type GuideLanguage } from '../lib/websiteGuide';

import { FIELDS, SECTIONS, PLACEHOLDERS, fieldTarget, fieldAnswer, isNextGuideQuestion, type BuilderContext } from '../lib/builderFieldGuide';
import { snapshotBuilder } from '../lib/captureBuilder';
import { captureBuilderDesign } from '../lib/builderVision';
import { isDesignGuideStage } from '../lib/designGuideProtocol.js';
import { CONTROL_LABELS, VISUAL_WIDTH, VISUAL_HEIGHT, localVisualTarget, validVisualTarget, type VisualLayout } from '../lib/visualGuide';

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
export function WebsiteScreenGuide({stage, status = 'ready', visualRoot, stepLabel, nextStepLabel, designMedia=[]}: {stage: GuideStage; status?: GuideStatus; visualRoot?: RefObject<HTMLDivElement|null>; stepLabel?:string; nextStepLabel?:string; designMedia?:readonly string[]}) {
 const [open,setOpen]=useState(false);
 const [expanded,setExpanded]=useState(false);
 const [large,setLarge]=useState(false);
 const [position,setPosition]=useState<{left:number;top:number}|null>(null);
 const drag=useRef<{x:number;y:number;left:number;top:number;moved:boolean}|null>(null);
 const suppressClick=useRef(false);
 const history=useRef<GuideTurn[]>([]);
 const [talking,setTalking]=useState(false);
  const [voiceName,setVoiceName]=useState('');
  const utteranceRef=useRef<SpeechSynthesisUtterance|null>(null);
 const voiceSession=useRef(false);
 const resumeTimer=useRef<number|null>(null);
 const resumeMic=useRef<()=>void>(()=>{});
 const clampPosition=(left:number,top:number)=>({left:Math.max(8,Math.min(window.innerWidth-156,left)),top:Math.max(8,Math.min(window.innerHeight-160,top))});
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
 const [language,setLanguage]=useState<GuideLanguage>('hi');
 const [question,setQuestion]=useState('');
 const [answer,setAnswer]=useState('');
 const [source,setSource]=useState<'ai'|'local'|'visual-ai'|'conversation-ai'>('local');
 const [voice,setVoice]=useState(false);
 const [sharing,setSharing]=useState(false);
 const [designConsent,setDesignConsent]=useState(false);
 const [designSeen,setDesignSeen]=useState(false);
 const [designStatus,setDesignStatus]=useState('');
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
 const canDesign=canShare&&isDesignGuideStage(stage);
 const currentTitle=stepLabel||WEBSITE_GUIDE[stage].title;
 const onward=nextStepLabel?(language==='hi'?` Sab zaroori details check karke agle step '${nextStepLabel}' par jaayein.`:` After reviewing the required details, go to the next step: '${nextStepLabel}'.`):'';
 function clearVisual(){setDesignSeen(false);setDesignStatus('');setVisual(null);setContext(null);setTarget(null);visualElements.current=[];highlighted.current=null;focused.current=null;}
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
   if(!canShare||!visualRoot?.current||isHidden())return false;
   setSharing(true);setNotice('');
   const snap=refreshVisual();
   if(!snap?.layout.length){visualRoot.current.scrollIntoView({block:'start',behavior:'smooth'});setNotice(language==='hi'?'Builder ke fields tak scroll karein, safe view apne aap update hoga.':'Scroll to the builder fields; the safe view updates automatically.');}
   const queued=pending.current;pending.current=null;
   if(queued&&snap){
      const chosen=fieldTarget(snap.context,queued,i=>validVisualTarget(snap.layout,i));
      const message=chosen?fieldAnswer(snap.context,chosen,currentTitle,language):null;
      if(chosen&&message){highlighted.current=snap.elements[chosen-1];pulseTarget(highlighted.current);setTarget(chosen);setAnswer(message);setSource('local');}
      else {setQuestion(queued);setAnswer(language==='hi'?'Safe view chalu hai. Jis field ke baare mein poochna hai us par click karein, phir Ask dabayein.':'Safe view is on. Click the field you need help with, then press Ask.');}
   }
   return true;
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
    if(selected){utterance.voice=selected;utterance.lang=selected.lang;setVoiceName(selected.name);}else setVoiceName('');
    utterance.rate=0.96;utterance.pitch=1;utteranceRef.current=utterance;
    const finish=()=>{if(utteranceRef.current!==utterance)return;utteranceRef.current=null;speaking.current=false;setTalking(false);if(resume)queueListening();};
    utterance.onend=finish;utterance.onerror=finish;
    speaking.current=true;setTalking(true);
    try{window.speechSynthesis.speak(utterance);}catch{finish();}
  },[language,queueListening]);
  useEffect(()=>{
    if(!('speechSynthesis' in window))return;
    const update=()=>setVoiceName(indianFemaleVoice(window.speechSynthesis.getVoices(),language)?.name||'');
    update();window.speechSynthesis.addEventListener('voiceschanged',update);
    return ()=>window.speechSynthesis.removeEventListener('voiceschanged',update);
  },[language]);


 // Cancel stale responses or spoken instructions whenever the actual step changes.
 useEffect(()=>{
   stop();clearVisual();pending.current=null;if(!canShare||!open){setSharing(false);setDesignConsent(false);}else if(!canDesign)setDesignConsent(false);setBusy(false);setListening(false);setAnswer('');setQuestion('');setNotice('');setSource('local');
   if(!canShare){history.current=[];setVoice(false);}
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
       greeted.current=false;history.current=[];stop();clearVisual();setSharing(false);setDesignConsent(false);pending.current=null;setOpen(false);setExpanded(false);setVoice(false);setBusy(false);setListening(false);setQuestion('');setAnswer('');
     }
   };
   document.addEventListener('visibilitychange',visibility);
   return ()=>{document.removeEventListener('visibilitychange',visibility);stop();};
 },[stop]);
 function close(){
   greeted.current=false;history.current=[];stop();clearVisual();setSharing(false);setDesignConsent(false);pending.current=null;setOpen(false);setExpanded(false);setVoice(false);setBusy(false);setListening(false);setQuestion('');setAnswer('');setNotice('');
 }
 async function ask(requestedQuestion=question,fromVoice=false){
   if(!open||busy||(listening&&!fromVoice)||document.visibilityState==='hidden')return;
   const text=safeGuideQuestion(requestedQuestion);
   if(!text){if(fromVoice)voiceSession.current=false;setNotice('Ask a short website-building question. Do not include private details, OTPs, URLs or credentials.');return;}
   if(isGuideClosing(text)){voiceSession.current=false;history.current=[];clearVisual();setSharing(false);setDesignConsent(false);pending.current=null;setQuestion('');setNotice('');setAnswer(KHUSHI_GUIDE_CLOSING[language]);setSource('local');if(voice||fromVoice)speak(KHUSHI_GUIDE_CLOSING[language]);return;}
   if(canShare&&!sharing&&localGuideIntent(text,stage).intent!=='outside'){
     pending.current=text;const message=language==='hi'?'Pehle Share safe builder view chalu karein, phir main isi screen ke exact field ka naam bataungi.':'Turn on Share safe builder view so I can identify the exact field on this screen.';
     setAnswer(message);setSource('local');if(voice)speak(message);return;
   }
   setNotice('');setQuestion('');setTarget(null);highlighted.current=null;setBusy(true);
   request.current?.abort();const controller=new AbortController();request.current=controller;
   const id=++epoch.current;
   let result=localGuideIntent(text,stage), mode:'ai'|'local'|'visual-ai'|'conversation-ai'='local';
    const live=voice||fromVoice||designConsent||!isNextGuideQuestion(text);
    let conversationalAnswer='';
    let frameReceived=false;
   const snap=canShare&&sharing?refreshVisual():null;
   const shared=snap?.layout.length?snap.layout:null;
   const semantic=shared?snap!.context:null;
   const exactTarget=shared&&semantic&&result.intent!=='outside'?fieldTarget(semantic,text,i=>validVisualTarget(shared,i)):null;
   // Known fields are answered immediately from the current live snapshot, not guessed by a remote model.
   if(!live&&exactTarget&&semantic&&snap&&status==='ready'){
      const directAnswer=fieldAnswer(semantic,exactTarget,currentTitle,language);
      if(directAnswer){highlighted.current=snap.elements[exactTarget-1];pulseTarget(highlighted.current);setTarget(exactTarget);setAnswer(directAnswer);setSource('local');setBusy(false);request.current=null;if(voice)speak(directAnswer);return;}
   }
   if(!live&&isNextGuideQuestion(text)&&sharing&&result.intent!=='outside'){
      const message=(!shared?(language==='hi'?'Builder ke fields tak scroll karein. ':'Scroll to the builder fields. '):(language==='hi'?'Jo fields abhi dikh rahe hain unhe check karein. Baaki fields tak scroll karein; sab zaroori details poori hone par Continue dabayein. ':'Review the visible fields and scroll to check the remaining fields. Press Continue only after required details are complete. '))+next;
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
         setDesignSeen(false);setDesignStatus(designConsent?(frame?`${frame.images} visible image${frame.images===1?'':'s'} included${frame.omitted?'; some images were unavailable':''}.`:'Design frame unavailable; field guidance only.'):'');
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
   const safeTarget=(result.stage===stage||exactTarget!==null)&&result.intent!=='outside'&&status==='ready'?selected:null;
   highlighted.current=safeTarget&&snap?snap.elements[safeTarget-1]:null;
   const currentIndex=highlighted.current?visualElements.current.indexOf(highlighted.current):-1;
   if(currentIndex>=0)pulseTarget(highlighted.current);
   setTarget(currentIndex>=0?currentIndex+1:null);
   const hint=safeTarget&&shared?(language==='hi'?' सुरक्षित व्यू में कंट्रोल '+safeTarget+' देखें: ':' In the safe view, look for control '+safeTarget+': ')+CONTROL_LABELS[shared[safeTarget-1][0]]+'.':'';
   const message=(safeTarget&&semantic?fieldAnswer(semantic,safeTarget,currentTitle,language):null)||(sharing&&result.intent!=='outside'&&result.stage===stage&&!safeTarget?(language==='hi'?'Jis field ke baare mein poochna hai, us par click karein aur phir Ask karein. Main uska exact naam bataungi. ':'Click the field you need help with, then ask again so I can name it. ')+guideAnswer(stage,result.intent,language,stage,status):guideAnswer(result.stage,result.intent,language,stage,status)+hint);
   if(live&&conversationalAnswer){
      history.current=[...history.current,{role:'user' as const,text},{role:'assistant' as const,text:conversationalAnswer}].slice(-4);
      setAnswer(conversationalAnswer);setDesignSeen(frameReceived);setSource('conversation-ai');setBusy(false);if(voice||fromVoice)speak(conversationalAnswer,true);return;
    }
    setAnswer(message);setSource(mode);setBusy(false);
    if(live&&result.intent!=='outside'){voiceSession.current=false;setExpanded(true);setNotice(language==='hi'?'Live AI abhi connect nahi hai. Neeche sirf built-in help hai. Dobara mic dabakar try karein.':'Live AI is unavailable. The text below is offline help only. Tap the microphone to retry.');return;}
    if(voice||fromVoice)speak(message,fromVoice);
 }
 
  function beginVoice(){
    if(listening||recognition.current){stop();setListening(false);setBusy(false);setNotice('');return;}
    if(!micAvailable){setExpanded(true);setNotice('Microphone access unavailable. Enable builder voice or use a supported browser.');return;}
    if(busy||!canShare||isHidden())return;
    // The expanded button expressly grants safe field sharing and starts the call.
    // The minimized control must first expose these consent terms.
    if(!sharing&&!expanded){setExpanded(true);return;}
    const newlyShared=!sharing;
    if(newlyShared&&!shareVisual()){setNotice('Builder view unavailable. Reopen the builder and try again.');return;}
    // Start recognition within the consent click. React may not yet have
    // committed sharing=true; a fresh grant always greets, then resumes
    // from the next render's current sharing state.
    startMic(true,newlyShared||!greeted.current,newlyShared);
  }
 function startMic(minimize=true,greetOnStart=false,newlyShared=false){
   if(!micAvailable||!open||(!sharing&&!newlyShared)||!canShare||listening||recognition.current||busy||document.visibilityState==='hidden')return;
   if(resumeTimer.current!==null){window.clearTimeout(resumeTimer.current);resumeTimer.current=null;}
   const browser=window as RecognitionWindow;
   const Constructor=browser.SpeechRecognition||browser.webkitSpeechRecognition;
   if(!Constructor){setNotice('Voice input is not supported in this browser. Type your question instead.');return;}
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
     mic.onerror=(event)=>{if(recognition.current===mic){recognition.current=null;voiceSession.current=false;setListening(false);const reason=event.error;setNotice(reason==='not-allowed'||reason==='service-not-allowed'?'Mic permission: Chrome site settings → Microphone → Allow, then tap mic.':reason==='no-speech'?'Awaaz nahi mili. Mic dabakar phir boliye.':reason==='audio-capture'?'Microphone nahi mila. Connected mic check karein.':reason==='network'?'Voice connection interrupted. Tap mic to retry.':'Mic chalu nahi hua. Tap mic to retry or type.');}};
     mic.onend=()=>{if(recognition.current===mic){recognition.current=null;setListening(false);if(transcript&&document.visibilityState!=='hidden')void ask(transcript,true);else {voiceSession.current=false;setNotice('Awaaz nahi mili. Mic dabakar phir boliye.');}}};
     setNotice('Connecting microphone…');voiceSession.current=true;setVoice(true);if(minimize)setExpanded(false);mic.start();
   }catch{recognition.current=null;voiceSession.current=false;setListening(false);setNotice('Mic chalu nahi hua. Tap mic to retry or type.');}
 }
 useEffect(()=>{resumeMic.current=()=>startMic(false);});
 function enableBuilderVoice(){
   // This is an explicit user action: save edits before changing documents. The new route only permits self microphone.
   if(canShare&&window.confirm(language==='hi'?'Pehle apne changes Save kar lein. Voice access chalu karne ke liye Builder dobara kholna hai. Continue?':'Save your changes first. Reopen the builder with first-party voice access?'))window.location.assign('/?khushiVoice=1');
 }
 return <section aria-label="Nexora website screen guide" data-testid="website-screen-guide">
    <div className="fixed z-50 flex flex-col items-center gap-1" style={position?{left:position.left,top:position.top}:{right:12,bottom:16}}>
      <button type="button" data-testid="khushi-launcher" className="relative flex h-[76px] w-[76px] select-none touch-none flex-col items-center justify-center rounded-full border-2 border-indigo-200 bg-gradient-to-br from-indigo-700 to-violet-900 text-white shadow-lg focus-visible:ring-4 focus-visible:ring-indigo-300" aria-expanded={expanded} aria-label="Talk to Khushi (Live Website Builder Guide)" title="Khushi AI Voice Guide — drag to move, tap to talk" onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd} onClick={()=>{if(suppressClick.current){suppressClick.current=false;return;}if(!open){setOpen(true);setExpanded(true);}else setExpanded(!expanded);}}>
        <span className={'pointer-events-none absolute inset-1 rounded-full border border-white/50 '+(listening||talking?'animate-pulse':'')}/>
        <span className="flex items-center gap-1" aria-hidden="true"><span className={'h-3 w-1 rounded-full bg-violet-200 '+(listening||talking?'animate-pulse':'')}/><Mic size={25}/><span className={'h-4 w-1 rounded-full bg-violet-200 '+(listening||talking?'animate-pulse':'')}/></span><span className="text-[11px] font-bold leading-tight">Khushi AI</span><span className="text-[9px] leading-tight">Voice guide</span>
      </button>
      {open&&!expanded&&<div className="flex items-center gap-1 rounded-full border bg-white p-1 shadow-md">
        <button type="button" disabled={busy} aria-label={listening?'Stop microphone':sharing?'Speak & ask Khushi':'Open voice call consent'} title={listening?'Stop microphone':sharing?'Speak & ask Khushi':'Open voice call consent'} className={'flex items-center gap-1 rounded-full px-2 py-2 text-xs font-semibold '+(listening?'bg-emerald-100 text-emerald-900':'bg-indigo-100 text-indigo-900')} onClick={beginVoice}><Mic size={17}/>{listening?'Stop':talking?'Speak now':sharing?'Talk':'Start'}</button>
        <button type="button" aria-label="Open messages" title="Open messages" className="rounded-full p-2 text-indigo-800" onClick={()=>setExpanded(true)}><MessageCircle size={17}/></button>
        <button type="button" aria-label="End guide" title="End guide" className="rounded-full p-2 text-slate-600" onClick={close}><X size={16}/></button>
      </div>}
      {open&&(listening||talking||busy)&&<span className="rounded-full bg-slate-900 px-2 py-1 text-[10px] text-white" role="status">{listening?'Listening — boliye':talking?'Speaking':'Thinking'}</span>}
      {open&&!expanded&&notice&&<button type="button" className="max-w-[140px] rounded-lg border bg-white p-1 text-[10px] text-slate-800 shadow" onClick={()=>setExpanded(true)}>{notice}</button>}
    </div>
    {open&&expanded&&<div data-testid="khushi-message-panel" className={'fixed z-40 bottom-28 right-3 left-3 sm:left-auto overflow-y-auto rounded-2xl border border-indigo-200 bg-white shadow-xl text-slate-900 '+(large?'sm:w-[430px] max-h-[62dvh]':'sm:w-[320px] max-h-[44dvh]')}>
    <header className="sticky top-0 z-10 border-b bg-white"><div className="flex items-center justify-between gap-2 px-3 py-2"><strong className="text-sm">Khushi · NEXORA</strong><div className="flex gap-1"><button type="button" className="p-2" aria-label={large?'Smaller messages':'Larger messages'} onClick={()=>setLarge(!large)}><Maximize2 size={16}/></button><button type="button" className="p-2" aria-label="Minimize messages" onClick={()=>setExpanded(false)}><Minus size={18}/></button><button type="button" className="p-2" aria-label="Close guide" onClick={close}><X size={18}/></button></div></div>
    <div className="px-3 pb-2">
      {micPolicyBlocked&&canShare?<button type="button" className="min-h-10 w-full rounded-lg bg-indigo-700 px-2 text-xs font-semibold text-white" onClick={enableBuilderVoice}>Enable builder voice (save first, reload)</button>:<button type="button" aria-label={listening?'Stop microphone':sharing?'Speak & ask Khushi':'Share safe view & start voice call'} disabled={busy||!canShare||!micAvailable} className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-indigo-700 px-2 text-sm font-semibold text-white disabled:opacity-50" onClick={beginVoice}><Mic size={18}/>{listening?'Stop microphone':talking?'Interrupt & speak':sharing?'Start voice call':'Share safe view & start voice call'}</button>}
      {!sharing&&canShare&&<p className="mt-1 text-xs text-slate-600">Builder ke field labels aur empty/filled status hi share honge. Passwords, entered values, desktop aur dusre tabs nahi.</p>}
      {notice&&<p className="mt-1 text-xs text-slate-700" role="status">{notice}</p>}
      {!micAvailable&&!micPolicyBlocked&&<p className="mt-1 text-xs text-slate-600">Voice input unavailable. Use Chrome or type.</p>}
    </div></header>
    <div className="space-y-3 p-3">
      <p className="text-xs text-slate-600">Boliye aur website banwayein. Khushi sirf NEXORA Builder ke approved fields dekh sakti hai.</p>
     <p className="text-sm font-semibold" data-testid="khushi-current-section">{currentTitle}{nextStepLabel?' · Next: '+nextStepLabel:''}</p>
     {canShare&&<div className="space-y-2 rounded-xl border border-indigo-200 bg-white p-3" data-testid="khushi-visual-guide">
       <p className="text-sm font-semibold">Safe builder view / सुरक्षित स्क्रीन गाइड</p>
       <p className="text-xs text-slate-600">Only field labels and empty/filled status by default. Optional design vision includes approved visible logo/photos and layout; never desktop, other tabs or entered form values.</p>
       <div className="flex flex-wrap gap-2">
         <button type="button" disabled={busy} className="min-h-11 rounded-lg bg-indigo-700 px-3 text-xs font-semibold text-white disabled:opacity-50" onClick={shareVisual}>{sharing?'Refresh safe view':'Share safe builder view'}</button>
         {sharing&&<button type="button" className="min-h-11 rounded-lg border px-3 text-xs font-semibold" onClick={()=>{history.current=[];stop();clearVisual();setSharing(false);setDesignConsent(false);pending.current=null;setBusy(false);setListening(false);setAnswer('');setNotice('Safe view sharing stopped.');}}>Stop sharing</button>}
       </div>
       {sharing&&canDesign&&<div className="rounded-lg border bg-slate-50 p-2 text-xs"><label className="flex items-center gap-2"><input type="checkbox" checked={designConsent} onChange={e=>{if(!e.target.checked){stop();setListening(false);setBusy(false);setDesignSeen(false);setDesignStatus('');setAnswer('');setSource('local');history.current=[];}setDesignConsent(e.target.checked);}}/> Share visual design (logo, photos, layout)</label><p className="mt-1 text-slate-600">Only approved Builder artwork is sent to AI with your question. Do not share artwork containing payment QR codes or private customer data. Turn off any time.</p>{designStatus&&<p role="status" className="mt-1">{designStatus}</p>}</div>}
        {visual&&<><div className="relative overflow-hidden rounded-lg border bg-slate-100 max-w-[240px]" style={{aspectRatio:'3 / 2'}} aria-label="Redacted map of builder controls">
         {visual.map(([kind,x,y,w,h,disabled],i)=><div key={i} title={context?.fields[i]?.[0]?FIELDS[context.fields[i][0]-1][0]:CONTROL_LABELS[kind]} className={'absolute rounded-sm border '+(target===i+1?'border-indigo-800 bg-indigo-200 ring-2 ring-indigo-600':disabled?'border-slate-400 bg-slate-200':'border-indigo-400 bg-indigo-100')} style={{left:x/VISUAL_WIDTH*100+'%',top:y/VISUAL_HEIGHT*100+'%',width:w/VISUAL_WIDTH*100+'%',height:h/VISUAL_HEIGHT*100+'%'}}><span className="absolute left-0 top-0 rounded bg-indigo-900 px-0.5 text-[9px] font-bold leading-3 text-white">{i+1}</span></div>)}
       </div><p className="text-xs text-slate-600" role="status">{visual.length} visible controls · Live safe view. Sent only when you ask a question.</p>
       {context&&<details className="text-xs text-slate-700"><summary>Visible fields</summary><div><strong>{SECTIONS[context.section-1]||WEBSITE_GUIDE[stage].title}</strong><ul className="mt-1 list-disc pl-4">{context.fields.map(([id,state,placeholder],i)=>id?<li key={i}>{FIELDS[id-1][0]}{placeholder?' · '+PLACEHOLDERS[placeholder-1]:''}{state===1?' · Empty':state===2?' · Filled':''}</li>:null)}</ul></div></details>}
       {target!==null&&<button type="button" className="min-h-11 rounded-lg border border-indigo-600 px-3 text-xs font-semibold text-indigo-800" onClick={showTarget}>Show control {target} on builder</button>}</>}
     </div>}
     <div className="flex flex-wrap items-center gap-2">
       <label className="text-xs font-semibold">Language <select aria-label="Guide language" className="rounded-lg border bg-white p-2" value={language} onChange={e=>setLanguage(e.target.value==='en'?'en':'hi')}><option value="hi">हिन्दी / Hinglish</option><option value="en">English</option></select></label>
       
       <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={voice} onChange={e=>{setVoice(e.target.checked);if(!e.target.checked){stop();setListening(false);setBusy(false);}}}/> Speak replies</label>
     </div>
     <p className="text-xs text-slate-600" data-testid="khushi-voice-selection">{voiceName?'Indian female voice: '+voiceName:'Indian female voice not installed; browser default voice. Add a Hindi (India) female speech voice in device settings.'}</p>
      <div className="text-xs text-slate-600" data-testid="website-guide-current">{currentTitle}</div>
     <button type="button" disabled={busy||listening} className="min-h-11 w-full rounded-lg bg-indigo-700 px-4 text-sm font-semibold text-white disabled:opacity-50" data-testid="khushi-next-guide" onClick={()=>void ask('next')}>Next — Khushi, ab kya karna hai?</button>
     <form className="space-y-2" onSubmit={e=>{e.preventDefault();void ask();}}>
       <label className="block text-xs font-semibold" htmlFor="website-guide-question">Ask a question about this website</label>
       <textarea id="website-guide-question" rows={2} maxLength={240} value={question} onChange={e=>setQuestion(e.target.value)} className="w-full rounded-xl border bg-white p-3 text-sm" placeholder="अभी क्या करना है? / What should I do now?" />
       <p className="text-xs text-slate-600">Live AI receives your question and approved field context. Never share passwords, OTPs or payment details.</p>
       <div className="flex flex-wrap gap-2">
         <button type="submit" disabled={busy||listening||!question.trim()} className="min-h-11 rounded-lg bg-indigo-700 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy?'Thinking…':'Ask guide'}</button>
       </div>
     </form>
     {answer&&<div className="rounded-xl bg-white p-3 text-sm leading-relaxed" aria-live="polite"><p className="mb-2 text-xs font-semibold text-indigo-800">{source==='conversation-ai'?(designSeen?'Khushi · Live AI Vision':'Khushi · Live AI'):source==='visual-ai'?'AI visual-map guidance':source==='ai'?'AI-selected website guidance':'Built-in website guidance'}</p>{answer}<button type="button" className="mt-2 block text-xs font-semibold text-indigo-800 underline" onClick={()=>speak(answer)}>Listen to answer</button></div>}
   </div></div>}
  </section>;
}

