// HTTP boundary for first-time customer registration OTP only. No existing
// login, booking, payment, or other WhatsApp endpoint calls this handler.
import {registrationPhone, RegistrationGatewayError} from './openwaRegistration.ts';

type Subject = {kind:'email'|'google'|'phone'|'account';value:string};
type Service = {
  send(phone:string, subject:Subject):Promise<{challengeId:string;expiresIn:number}>;
  verify(phone:string,subject:Subject,id:string,otp:string):Promise<{proof:string}>;
};
type Dependencies = {
  enabled:boolean;
  allowedOrigins:ReadonlySet<string>;
  publicKey:string;
  authenticatedGoogleUid:(token:string)=>Promise<string|null>;
  eligible:(subject:Subject,phone:string)=>Promise<boolean>;
  googleSignInPrecheck?:(email:string,source:string)=>Promise<'signin'|'signup'|'rate_limited'|'unavailable'>;
  complete:(subject:Subject,phone:string,id:string,proof:string,name:string,birthDate:string,preverifiedEmail?:boolean,preverifiedPhone?:boolean,owner?:boolean)=>Promise<boolean>;
  human:(token:string,hostname:string)=>Promise<boolean>;
  service:()=>Promise<Service>;
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES=4096;
const invalid={ok:false,message:'Please check your registration details.'};
const refused={ok:false,message:'WhatsApp verification is unavailable. Please try again later.'};

async function readBody(request:Request):Promise<Record<string,unknown>> {
  if (!request.body || !/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??'')) throw new RegistrationGatewayError('invalid_input');
  const reader=request.body.getReader();
  const parts:Uint8Array[]=[];let total=0;
  try {
    for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_BYTES){await reader.cancel();throw new RegistrationGatewayError('invalid_input');}parts.push(value);}
  } finally {reader.releaseLock();}
  const data=new Uint8Array(total);let cursor=0;for(const p of parts){data.set(p,cursor);cursor+=p.length;}
  try {
    const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error();
    return parsed;
  }catch{throw new RegistrationGatewayError('invalid_input');}
}
export function createRegistrationRequestHandler(deps:Dependencies) {
  return async (request:Request):Promise<Response>=>{
    const origin=request.headers.get('origin')??'';
    const allowed=deps.allowedOrigins.has(origin);
    const headers:Record<string,string>={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'apikey, authorization, content-type, x-client-info'};
    if(allowed)headers['Access-Control-Allow-Origin']=origin;
    const json=(status:number,payload:unknown)=>new Response(JSON.stringify(payload),{status,headers});
    if(!allowed)return json(403,invalid);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(request.method!=='POST')return json(405,invalid);
    if(!deps.enabled)return json(503,refused);
    if(!deps.publicKey||request.headers.get('apikey')!==deps.publicKey)return json(403,invalid);
    try {
      const body=await readBody(request);
      const action=body.action;
      if(action==='google-signin-check'){
        if(Object.keys(body).some(key=>!['action','email','turnstileToken'].includes(key))||
          typeof body.email!=='string'||typeof body.turnstileToken!=='string'||!body.turnstileToken||body.turnstileToken.length>2048)return json(400,invalid);
        const email=body.email.trim().toLowerCase();
        if(email.length>254||!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/).test(email))return json(400,invalid);
        if(await deps.human(body.turnstileToken,new URL(origin).hostname)!==true)return json(403,invalid);
        if(!deps.googleSignInPrecheck)return json(503,refused);
        // Never return an identity, role, contact, reason or raw provider error.
        const path=await deps.googleSignInPrecheck(email,request.headers.get('cf-connecting-ip')??'');
        if(path==='rate_limited')return json(429,{ok:false,message:'Please wait before trying again.'});
        if(path!=='signin'&&path!=='signup')return json(503,refused);
        return json(200,{ok:true,next:path});
      }
      if(action!=='send'&&action!=='verify'&&action!=='complete')return json(400,invalid);
      const kind=body.kind;
      if(kind!=='email'&&kind!=='google'&&kind!=='phone'&&kind!=='account')return json(400,invalid);
      const allowedKeys=new Set(['action','kind','phone',...(kind==='email'?['email']:[]),...(action==='send'?['consent','turnstileToken']:action==='verify'?['challengeId','otp']:['challengeId','proof','name','birthDate','owner',...(kind==='google'?['preverifiedEmail','preverifiedPhone']:[])])]);
      if(Object.keys(body).some(key=>!allowedKeys.has(key)))return json(400,invalid);
      if(typeof body.phone!=='string')return json(400,invalid);
      const phone=registrationPhone(body.phone);
      // Auth getUser is authoritative for Google. A uid supplied by a browser
      // is neither accepted nor used. Only the email intent is anonymous.
      let subject:Subject;
      if(kind==='email') {
        if(typeof body.email!=='string')return json(400,invalid);
        const email=body.email.trim().toLowerCase();
        if(email.length>254||!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/).test(email))return json(400,invalid);
        subject={kind,value:email};
      } else if(kind==='phone'){
        subject={kind,value:phone};
      } else {
        const auth=request.headers.get('authorization')??'';
        if(!auth.startsWith('Bearer ')||auth.length>8192)return json(401,invalid);
        const uid=await deps.authenticatedGoogleUid(auth.slice(7));
        if(!uid||!uuid.test(uid))return json(401,invalid);
        subject={kind,value:uid.toLowerCase()};
      }
      if(action==='send'){
        if(body.consent!==true||typeof body.turnstileToken!=='string'||!body.turnstileToken||body.turnstileToken.length>2048)return json(400,invalid);
        // Turnstile verifies a one-time token on the server for this action and
        // originating hostname; public app key/CORS alone do not stop abuse.
        if(await deps.human(body.turnstileToken,new URL(origin).hostname)!==true)return json(403,invalid);
      } else if(action==='complete'){
        if((kind!=='google'&&kind!=='account')||typeof body.challengeId!=='string'||!uuid.test(body.challengeId)||typeof body.proof!=='string'||!/^[0-9a-f]{64}$/.test(body.proof)||typeof body.name!=='string'||body.name.trim().length<2||body.name.trim().length>150||(body.owner!==true&&(typeof body.birthDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(body.birthDate))))return json(400,invalid);
        if(body.owner!==undefined&&body.owner!==true)return json(400,invalid);
        if(body.owner===true&&(body.birthDate!==undefined||body.preverifiedPhone!==undefined||(kind==='google'&&body.preverifiedEmail!==true)||(kind==='account'&&body.preverifiedEmail!==undefined)))return json(400,invalid);
        if((body.preverifiedEmail!==undefined&&body.preverifiedEmail!==true)||(body.preverifiedPhone!==undefined&&body.preverifiedPhone!==true)||(body.preverifiedEmail===true&&body.preverifiedPhone===true))return json(400,invalid);
        if(await deps.eligible(subject,phone)!==true)return json(503,refused);
        return await deps.complete(subject,phone,body.challengeId,body.proof,body.name.trim(),typeof body.birthDate==='string'?body.birthDate:'',body.preverifiedEmail===true,body.preverifiedPhone===true,body.owner===true)===true?json(200,{ok:true}):json(400,invalid);
      } else if(typeof body.challengeId!=='string'||!uuid.test(body.challengeId)||typeof body.otp!=='string'||!/^\d{6}$/.test(body.otp)){
        return json(400,invalid);
      }
      if(await deps.eligible(subject,phone)!==true)return json(503,refused);
      const service=await deps.service();
      if(action==='send'){
        const sent=await service.send(phone,subject);
        return json(200,{ok:true,challengeId:sent.challengeId,expiresIn:sent.expiresIn});
      }
      const verified=await service.verify(phone,subject,body.challengeId as string,body.otp as string);
      return json(200,{ok:true,proof:verified.proof});
    }catch(error){
      if(error instanceof RegistrationGatewayError){
        if(error.code==='invalid_input')return json(400,invalid);
        if(error.code==='not_verified')return json(400,{ok:false,message:'Invalid or expired code.'});
        if(error.code==='rate_limited')return json(429,{ok:false,message:'Please wait before requesting another code.'});
      }
      return json(503,refused);
    }
  };
}
