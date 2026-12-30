// Private server-side orchestration. Not a public Edge endpoint, and does not
// activate an account. Callers must validate the registration intent first.
import {createRegistrationGateway, registrationPhone, RegistrationGatewayError} from './openwaRegistration.ts';

type Subject = {kind: 'email'; value: string} | {kind: 'google'|'account'|'phone'; value: string};
type Binding = {phoneKey: string; subjectKey: string; id: string};
type Outcome = 'verified' | 'wrong_code' | 'uncertain';
export interface RegistrationChallengeStore {
  reserve(binding: Binding): Promise<boolean>;
  sent(binding: Binding, success: boolean): Promise<boolean>;
  beginVerify(binding: Binding, operation: string): Promise<boolean>;
  finishVerify(binding: Binding, operation: string, outcome: Outcome, proofHash: string | null): Promise<boolean>;
}
type Gateway = ReturnType<typeof createRegistrationGateway>;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function subjectValue(subject: Subject): string {
  if (!subject || typeof subject.value !== 'string') throw new RegistrationGatewayError('invalid_input');
  if (subject.kind === 'email') {
    const value = subject.value.trim().toLowerCase();
    if (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new RegistrationGatewayError('invalid_input');
    return 'email:' + value;
  }
  // Only a UID obtained from a verified Supabase Auth session may be passed here.
  if(subject.kind==='phone') return 'phone:' + registrationPhone(subject.value);
  if ((subject.kind === 'google'||subject.kind==='account') && uuidPattern.test(subject.value)) return subject.kind+':' + subject.value.toLowerCase();
  throw new RegistrationGatewayError('invalid_input');
}
function toHex(value: ArrayBuffer | Uint8Array): string {
  return Array.from(new Uint8Array(value)).map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
// Server-generated 256-bit secret, separate from provider API key. The private
// DB receives domain-separated HMACs, never raw email, phone, OTP or proof.
export async function createRegistrationChallengeService(secretHex: string, store: RegistrationChallengeStore, gateway: Gateway) {
  if (typeof secretHex !== 'string' || !/^[0-9a-f]{64}$/i.test(secretHex)) throw new RegistrationGatewayError('configuration');
  const keyBytes = Uint8Array.from(secretHex.match(/../g)!, x=>parseInt(x,16));
  const key = await crypto.subtle.importKey('raw',keyBytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const hmac = async (domain: string, value: string) =>
    toHex(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('nexora-registration-v1:'+domain+':'+value)));
  async function bind(phone: string, subject: Subject, id: string): Promise<Binding> {
    if (!uuidPattern.test(id)) throw new RegistrationGatewayError('invalid_input');
    return {phoneKey:await hmac('phone',registrationPhone(phone)),subjectKey:await hmac('subject',subjectValue(subject)),id:id.toLowerCase()};
  }
  async function callStore(action: ()=>Promise<boolean>): Promise<boolean> {
    try { return await action() === true; }
    catch { throw new RegistrationGatewayError('unavailable'); }
  }
  return {
    async send(phone: string, subject: Subject): Promise<{challengeId:string; expiresIn:number}> {
      const id=crypto.randomUUID();
      const binding=await bind(phone,subject,id);
      if (!await callStore(()=>store.reserve(binding))) throw new RegistrationGatewayError('rate_limited');
      let sent=false;
      try { await gateway.send(phone); sent=true; }
      catch (error) {
        await callStore(()=>store.sent(binding,false));
        throw error instanceof RegistrationGatewayError ? error : new RegistrationGatewayError('unavailable');
      }
      if (!sent || !await callStore(()=>store.sent(binding,true))) throw new RegistrationGatewayError('unavailable');
      return {challengeId:id,expiresIn:300};
    },
    async verify(phone: string, subject: Subject, id: string, otp: string): Promise<{proof:string}> {
      if (typeof otp!=='string' || !/^\d{6}$/.test(otp)) throw new RegistrationGatewayError('invalid_input');
      const binding=await bind(phone,subject,id);
      const operation=crypto.randomUUID();
      if (!await callStore(()=>store.beginVerify(binding,operation))) throw new RegistrationGatewayError('not_verified');
      try { await gateway.verify(phone,otp); }
      catch(error) {
        const outcome:Outcome=error instanceof RegistrationGatewayError && error.code==='not_verified'?'wrong_code':'uncertain';
        await callStore(()=>store.finishVerify(binding,operation,outcome,null));
        throw error instanceof RegistrationGatewayError?error:new RegistrationGatewayError('unavailable');
      }
      const proof=toHex(crypto.getRandomValues(new Uint8Array(32)));
      const proofHash=await hmac('proof',proof);
      if (!await callStore(()=>store.finishVerify(binding,operation,'verified',proofHash))) throw new RegistrationGatewayError('unavailable');
      return {proof};
    },
    // Only for the final trusted activation transaction, never a standalone
    // success flag or client-controlled user_metadata authorization.
    async activationBinding(phone:string,subject:Subject,id:string,proof:string) {
      if (typeof proof!=='string'||!/^[0-9a-f]{64}$/.test(proof)) throw new RegistrationGatewayError('invalid_input');
      return {...await bind(phone,subject,id),proofHash:await hmac('proof',proof)};
    }
  };
}
