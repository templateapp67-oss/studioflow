const aliases:Record<string,string> = {
  'बाल':'hair','baal':'hair','कटिंग':'cutting','हेयर':'hair','कट':'cut','सैलून':'salon','सलून':'salon',
  'दाम':'pricing','कीमत':'pricing',keemat:'pricing',kimat:'pricing',price:'pricing',plans:'plan','प्लान':'plan',
  'बुकिंग':'booking','अपॉइंटमेंट':'appointment','सेवा':'service','सेवाएं':'service','ग्राहक':'customer',
  'स्टाफ':'staff','बिल':'bill','पेमेंट':'payment','वेबसाइट':'website','टेम्पलेट':'template',
  'मेकअप':'makeup','मालिश':'massage','फेशियल':'facial','दाढ़ी':'beard','नौकरी':'job',
  'मदद':'help',madad:'help','फ्री':'free',muft:'free','मुफ्त':'free','ओटीपी':'otp','आवाज़':'voice',
  'व्हाट्सएप':'whatsapp','रिपोर्ट':'report','खर्च':'expense','ऑफर':'offer'
};
export function words(value:string) {
  return value.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];
}
function tokens(value:string) {
  return words(value).map(word=>Object.hasOwn(aliases,word)?aliases[word]:word);
}
// Restrict typo suggestions to long, alphabetic public labels. Never guess an ID or a phone number.
function oneEdit(a:string,b:string) {
  if(!/^[a-z]{5,}$/.test(a)||!/^[a-z]+$/.test(b)||Math.abs(a.length-b.length)>1)return false;
  let i=0;
  while(i<a.length&&a[i]===b[i])i++;
  if(a.length===b.length)return a.slice(i+1)===b.slice(i+1) ||
    (a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
  return a.length>b.length?a.slice(i+1)===b.slice(i):a.slice(i)===b.slice(i+1);
}
export function matchSearch(query:string, ...fields:unknown[]) {
  const q=query.trim();
  if(!q)return true;
  const raw=fields.join(' ').toLowerCase();
  if(raw.includes(q.toLowerCase()))return true;
  if(/^[+\d ()-]+$/.test(q)) {
    const digits=q.replace(/\D/g,'');
    return !!digits&&fields.some(field=>String(field).replace(/\D/g,'').includes(digits));
  }
  const terms=tokens(q);
  if(!terms.length)return false;
  const text=tokens(raw).join(' ');
  return terms.every(term=>text.includes(term));
}
export type SearchItem={title:string;group:string;keywords?:string;href?:string;select?:()=>void};
export function ranked(items:SearchItem[],query:string) {
  const q=query.trim();
  if(!q)return items;
  const terms=tokens(q);
  return items.map(item=>{
    const label=item.title.toLowerCase();
    const score=label===q.toLowerCase()?0:label.startsWith(q.toLowerCase())?1:
      matchSearch(q,label)?2:matchSearch(q,label,item.group,item.keywords)?3:
      terms.length&&terms.every(t=>tokens(label).some(w=>w.includes(t)||oneEdit(t,w)))?4:5;
    return {item,score};
  }).filter(x=>x.score<5).sort((a,b)=>a.score-b.score).map(x=>x.item);
}
