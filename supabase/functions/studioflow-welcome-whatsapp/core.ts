import { formatIstDate, formatIstTime } from '../_shared/bookingConfirmationEmail.ts';

export const ACCOUNT_CONFIRMATION_TEMPLATE = 'nexora_account_confirmation';

export type WelcomeJob = {
  customer_id: string;
  phone: string;
  name: string;
  referral_code: string;
  registration?: { created_at: string; date_of_birth: string };
};

export function welcomeTemplate(job: WelcomeJob, name: string, language: string) {
  const base = 'https://nexora-one-white-label.templateapp67.chatgpt.site/';
  const phone = job.phone.replace(/\D/g, '');
  let values = [job.name, job.customer_id, base + '?app=1&auth=signin',
    base + '?app=1&auth=signup&customer_ref=' + encodeURIComponent(job.referral_code)];

  if (name === ACCOUNT_CONFIRMATION_TEMPLATE) {
    const customerName = job.name.replace(/\s+/g, ' ').trim();
    const birth = job.registration?.date_of_birth ?? '';
    const birthDate = /^\d{4}-\d{2}-\d{2}$/.test(birth) ? formatIstDate(birth) : undefined;
    const registrationDate = formatIstDate(job.registration?.created_at);
    const registrationTime = formatIstTime(job.registration?.created_at);
    const referralCode = job.referral_code.trim().toUpperCase();
    if (!customerName || !/^91\d{10}$/.test(phone) || !birthDate || !registrationDate || !registrationTime ||
        !/^[A-Z0-9-]{6,32}$/.test(referralCode)) return null;
    const referralUrl = new URL('https://nexorasalon.online/customer-app');
    referralUrl.searchParams.set('auth', 'signup');
    referralUrl.searchParams.set('customer_ref', referralCode);
    values = [customerName, customerName, job.customer_id, `+${phone}`, birthDate, registrationDate,
      `${registrationTime} IST`, 'Active', referralCode, referralUrl.href];
  }

  return { messaging_product: 'whatsapp', to: phone, type: 'template', template: {
    name, language: { code: language }, components: [{ type: 'body', parameters: values.map(text => ({ type: 'text', text })) }],
  } };
}
export async function sendWelcome(job:WelcomeJob,config:{token:string;phoneId:string;version:string;template:string;language:string},http:typeof fetch=fetch){
 const request=welcomeTemplate(job,config.template,config.language);
 if(!request)return {status:'failed',id:null,error:'account_template_registration_missing'};
 try{const response=await http(`https://graph.facebook.com/${config.version}/${config.phoneId}/messages`,{method:'POST',headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(12000)});const data=await response.json().catch(()=>null);const id=data?.messages?.[0]?.id;
 if(response.ok&&typeof id==='string')return {status:'accepted',id,error:null};
 if(response.ok)return {status:'unknown',id:null,error:'provider_ack_missing'};
 // Explicit throttling is safe to retry; ambiguous transport failures never retry automatically.
 return {status:response.status===429?'retry':'failed',id:null,error:'provider_http_'+response.status+'_code_'+String(data?.error?.code||'unknown').replace(/[^\dA-Za-z_]/g,'').slice(0,20)};
 }catch{return {status:'unknown',id:null,error:'ambiguous_transport_failure'}}
}
