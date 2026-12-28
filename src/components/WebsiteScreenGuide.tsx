import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Volume2, X, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { KHUSHI_GUIDE_GREETING, KHUSHI_GUIDE_CLOSING, isGuideClosing, WEBSITE_GUIDE, guideAnswer, isGuideIntent, isGuideStage, localGuideIntent, safeGuideQuestion, type GuideStage, type GuideStatus, type GuideLanguage } from '../lib/websiteGuide';

type Recognition = {
 lang: string; continuous: boolean; interimResults: boolean;
 onresult: ((event: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void) | null;
 onerror: (() => void) | null; onend: (() => void) | null;
 start(): void; abort(): void;
};
type RecognitionWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

/** First-party assistive UI. Its only screen input is a typed application step + status.
 * It never observes the DOM, captures pixels, reads fields, navigates or performs an action.
 */
export function WebsiteScreenGuide({stage, status = 'ready'}: {stage: GuideStage; status?: GuideStatus}) {
 const [open,setOpen]=useState(false);
 const [language,setLanguage]=useState<GuideLanguage>('hi');
 const [question,setQuestion]=useState('');
 const [answer,setAnswer]=useState('');
 const [source,setSource]=useState<'ai'|'local'>('local');
 const [voice,setVoice]=useState(false);
 const [listening,setListening]=useState(false);
 const [micAvailable,setMicAvailable]=useState(false);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const request=useRef<AbortController|null>(null);
 const recognition=useRef<Recognition|null>(null);
 const speaking=useRef(false);
 const greeted=useRef(false);
 const isHidden=()=>document.visibilityState==='hidden';
 const epoch=useRef(0);
 const next=guideAnswer(stage,'next',language,stage,status);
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
   stop();setBusy(false);setListening(false);setAnswer('');setQuestion('');setNotice('');setSource('local');
   if(open&&voice) speak(next);
   return stop;
 },[stage,language,open,stop]); // Voice/status updates do not interrupt a spoken answer.
 useEffect(()=>{
   const policy=(document as Document & {permissionsPolicy?:{allowsFeature(name:string):boolean};featurePolicy?:{allowsFeature(name:string):boolean}}).permissionsPolicy || (document as Document & {featurePolicy?:{allowsFeature(name:string):boolean}}).featurePolicy;
   const browser=window as RecognitionWindow;
   setMicAvailable(Boolean((browser.SpeechRecognition||browser.webkitSpeechRecognition)&&policy?.allowsFeature('microphone')!==false));
   const visibility=()=>{
     if(document.visibilityState==='hidden'){
       greeted.current=false;stop();setOpen(false);setVoice(false);setBusy(false);setListening(false);setQuestion('');setAnswer('');
     }
   };
   document.addEventListener('visibilitychange',visibility);
   return ()=>{document.removeEventListener('visibilitychange',visibility);stop();};
 },[stop]);
 function close(){
   greeted.current=false;stop();setOpen(false);setVoice(false);setBusy(false);setListening(false);setQuestion('');setAnswer('');setNotice('');
 }
 async function ask(){
   if(!open||busy||listening||document.visibilityState==='hidden')return;
   const text=safeGuideQuestion(question);
   if(!text){setNotice('Ask a short website-building question. Do not include private details, OTPs, URLs or credentials.');return;}
   if(isGuideClosing(text)){setQuestion('');setNotice('');setAnswer(KHUSHI_GUIDE_CLOSING[language]);setSource('local');if(voice)speak(KHUSHI_GUIDE_CLOSING[language]);return;}
   setNotice('');setQuestion('');setBusy(true);
   request.current?.abort();const controller=new AbortController();request.current=controller;
   const id=++epoch.current;
   let result=localGuideIntent(text,stage), mode:'ai'|'local'='local';
   const timer=window.setTimeout(()=>controller.abort(),10000);
   try{
     if(result.intent!=='outside'){
       const {data}=await supabase.auth.getSession();
       if(epoch.current!==id)return;
       if(!controller.signal.aborted&&data.session?.access_token){
         const response=await fetch('/api/website-guide',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},cache:'no-store',signal:controller.signal,body:JSON.stringify({stage,question:text})});
         if(response.ok){
           const value:unknown=await response.json();
           if(value&&typeof value==='object'&&'stage' in value&&'intent' in value&&isGuideStage(value.stage)&&isGuideIntent(value.intent)){
             result={stage:value.stage,intent:value.intent};mode='source' in value&&value.source==='ai'?'ai':'local';
           }
         }
       }
     }
   }catch{/* Same safe local screen guidance works if AI is unavailable. */}
   finally{window.clearTimeout(timer);if(request.current===controller)request.current=null;}
   if(epoch.current!==id||isHidden())return;
   const message=guideAnswer(result.stage,result.intent,language,stage,status);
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
     mic.lang=language==='hi'?'hi-IN':'en-IN';mic.continuous=false;mic.interimResults=false;
     mic.onresult=(event)=>{if(recognition.current===mic&&document.visibilityState!=='hidden')setQuestion((event.results[0]?.[0]?.transcript||'').slice(0,240));};
     mic.onerror=()=>{if(recognition.current===mic){recognition.current=null;setListening(false);setNotice('Microphone unavailable. Please type your question.');}};
     mic.onend=()=>{if(recognition.current===mic){recognition.current=null;setListening(false);}};
     setNotice('');setListening(true);mic.start();
   }catch{recognition.current=null;setListening(false);setNotice('Microphone unavailable. Please type your question.');}
 }
 return <section className="my-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 text-slate-900" aria-label="Nexora website screen guide" data-testid="website-screen-guide">
   <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 p-3">
     <div className="flex items-center gap-2"><ShieldCheck size={18} className="text-indigo-700"/><div><strong className="text-sm">Khushi · NEXORA AI Website Guide</strong><p className="text-xs text-slate-600">Current screen: {WEBSITE_GUIDE[stage].title}</p></div></div>
     <button type="button" className="min-h-11 rounded-lg bg-indigo-700 px-3 text-sm font-semibold text-white" aria-expanded={open} onClick={()=>open?close():setOpen(true)}>{open?'Close guide':'Guide me'}</button>
   </div>
   {open&&<div className="space-y-3 border-t border-indigo-200 p-3">
     <p className="text-xs text-slate-600">Only the current Nexora builder step is visible to this guide. No screen sharing, screenshots, other tabs, desktop or filled form values. You control every edit and publish.</p>
     <p className="text-sm leading-relaxed">{KHUSHI_GUIDE_GREETING[language]}</p>
     <div className="flex flex-wrap items-center gap-2">
       <label className="text-xs font-semibold">Language <select aria-label="Guide language" className="rounded-lg border bg-white p-2" value={language} onChange={e=>setLanguage(e.target.value==='en'?'en':'hi')}><option value="hi">हिन्दी / Hinglish</option><option value="en">English</option></select></label>
       <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-white px-3 text-xs font-semibold" onClick={speakGuide}><Volume2 size={16}/> Listen</button>
       <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={voice} onChange={e=>{setVoice(e.target.checked);if(e.target.checked)speakGuide();else if(speaking.current&&'speechSynthesis' in window){window.speechSynthesis.cancel();speaking.current=false;}}}/> Speak next steps and answers</label>
     </div>
     <div className="rounded-xl border border-indigo-100 bg-white p-3 text-sm leading-relaxed" aria-live="polite" data-testid="website-guide-current">{next}</div>
     <form className="space-y-2" onSubmit={e=>{e.preventDefault();void ask();}}>
       <label className="block text-xs font-semibold" htmlFor="website-guide-question">Ask a question about this website</label>
       <textarea id="website-guide-question" rows={2} maxLength={240} value={question} onChange={e=>setQuestion(e.target.value)} className="w-full rounded-xl border bg-white p-3 text-sm" placeholder="अभी क्या करना है? / What should I do now?" />
       <p className="text-xs text-slate-600">Ask sends only your question and the step name to the Nexora AI service when configured. If microphone access is available, voice input uses your browser's speech recognition; review the text before sending. Otherwise type your question. Never share passwords, OTPs or payment details.</p>
       <div className="flex flex-wrap gap-2">
         {micAvailable&&<button type="button" disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-white px-3 text-sm" onClick={()=>{if(listening){const mic=recognition.current;recognition.current=null;try{mic?.abort();}catch{}setListening(false);}else startMic();}}>{listening?<X size={16}/>:<Mic size={16}/>} {listening?'Stop microphone':'Speak question'}</button>}
         <button type="submit" disabled={busy||listening||!question.trim()} className="min-h-11 rounded-lg bg-indigo-700 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy?'Thinking…':'Ask guide'}</button>
       </div>
     </form>
     {notice&&<p className="text-sm text-amber-900" role="status">{notice}</p>}
     {answer&&<div className="rounded-xl bg-white p-3 text-sm leading-relaxed" aria-live="polite"><p className="mb-2 text-xs font-semibold text-indigo-800">{source==='ai'?'AI-selected website guidance':'Built-in website guidance'}</p>{answer}<button type="button" className="mt-2 block text-xs font-semibold text-indigo-800 underline" onClick={()=>speak(answer)}>Listen to answer</button></div>}
   </div>}
 </section>;
}
