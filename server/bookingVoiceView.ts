import type { Express,RequestHandler } from 'express';
import { createHash } from 'node:crypto';
import { asyncHandler } from './httpSafety.js';
import { rateLimit } from './rateLimit.js';
import { type LiveStore } from './khushiLiveView.js';
import { parseBookingView,describeBookingView } from '../src/lib/bookingVoiceView.js';
const token=/^[a-f0-9]{64}$/;
export const bookingVoiceKey=(session:unknown)=>typeof session==='string'&&token.test(session)?createHash('sha256').update('booking:'+session).digest('hex'):null;
const ownerKey=(writer:unknown)=>typeof writer==='string'&&token.test(writer)?createHash('sha256').update('booking-writer:'+writer).digest('hex'):null;
const unavailable={status:'unavailable',instruction:'No current approved booking directory view. Do not claim to see the screen. Ask which public section is open.'};
const exact=(body:unknown,allowed:string[])=>Boolean(body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===allowed.length&&Object.keys(body).every(k=>allowed.includes(k)));
export function registerBookingVoiceRoutes(app:Express,store:LiveStore|undefined){
  const writeLimit=rateLimit({name:'booking-voice-view-write',windowMs:60_000,max:40});
  const closeLimit=rateLimit({name:'booking-voice-view-close',windowMs:60_000,max:20});
  const readLimit=rateLimit({name:'booking-voice-view-read',windowMs:60_000,max:120});
  const origin:RequestHandler=(req,res,next)=>{
    res.setHeader('Cache-Control','no-store');
    if(req.get('Origin')!=='https://nexorasalon.online'||req.get('Sec-Fetch-Site')!=='same-origin'||!req.is('application/json'))return res.status(403).json({ok:false});
    next();
  };
  app.post('/api/booking-voice/view',origin,writeLimit,asyncHandler(async(req,res)=>{
    const body=req.body,key=bookingVoiceKey(body?.session),owner=ownerKey(body?.writer),view=parseBookingView(body?.view);
    if(!exact(body,['session','writer','revision','view'])||!key||!owner||!view||!Number.isSafeInteger(body.revision)||body.revision<1)return res.status(400).json({ok:false});
    if(!store)return res.status(503).json({ok:false});
    const result=await store(key,{kind:'write',owner,revision:body.revision,view});
    return res.status(result.ok?200:409).json({ok:result.ok});
  }));
  app.post('/api/booking-voice/close',origin,closeLimit,asyncHandler(async(req,res)=>{
    const body=req.body,key=bookingVoiceKey(body?.session),owner=ownerKey(body?.writer);
    if(!exact(body,['session','writer'])||!key||!owner)return res.status(400).json({ok:false});
    if(!store)return res.status(503).json({ok:false});
    const result=await store(key,{kind:'close',owner});
    return res.status(result.ok?200:404).json({ok:result.ok});
  }));
  app.post('/api/booking-voice/tool',readLimit,asyncHandler(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    const body=req.body,key=bookingVoiceKey(body?.session);
    if(!exact(body,['session','operation'])||!key||body.operation!=='read'||!store)return res.json(unavailable);
    const result=await store(key,{kind:'read'}),record=result.record,view=parseBookingView(record?.view);
    if(!result.ok||!record||!view||!(await store(key,{kind:'check',revision:record.revision})).ok)return res.json(unavailable);
    return res.json(describeBookingView(view));
  }));
}
