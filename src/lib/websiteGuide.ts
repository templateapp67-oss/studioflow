/** Only these application-owned screen identifiers leave the guide. No DOM, form values, URL or display capture. */
export const GUIDE_STAGES = ['business','template','brand','about','services','team','gallery','social','location','branches','booking','payment','address','sections','seo','offers','loyalty','policies','review','preview','publish','workspace'] as const;
export type GuideStage = typeof GUIDE_STAGES[number];
export const GUIDE_INTENTS = ['next','check','problem','outside'] as const;
export type GuideIntent = typeof GUIDE_INTENTS[number];
export type GuideStatus = 'ready' | 'busy' | 'blocked' | 'published';
export type GuideLanguage = 'hi' | 'en';

export const KHUSHI_GUIDE_GREETING: Record<GuideLanguage,string> = {
 hi: 'Namaste! Mera naam Khushi hai, main aapki NEXORA AI Assistant hoon. Customer, Growth Partner, Job Post/Search aur Investor enquiries ke liye NEXORA public assistant aapki madad kar sakti hai. Yahan main aapke current NEXORA builder step ke hisaab se guide karti hoon. Jab aap safe builder view share karenge, main uske visible section aur field ke naam dekh kar bhi madad kar sakti hoon. Batayiye, aaj aapko kis kaam mein madad chahiye?',
 en: 'Hello! I am Khushi, your NEXORA AI Assistant. The public assistant helps with Customer, Growth Partner, Job Post/Search and Investor enquiries. Here I guide you through website creation using your current NEXORA builder step. When you share the safe builder view, I can also guide you using its visible section and field labels. How can I help today?'
};
export const KHUSHI_GUIDE_CLOSING: Record<GuideLanguage,string> = {
 hi: "Aapki madad karke bahut accha laga. Mujhe aapse baat karke khushi hui! Namaste!",
 en: 'It was lovely helping you. I enjoyed talking with you! Goodbye!'
};
export function isGuideClosing(question:string):boolean {
 return /^(?:bye|goodbye|thank you|thanks|done|धन्यवाद|अलविदा|शुक्रिया|हो गया|shukriya|dhanyavaad)[.!।\s]*$/iu.test(question.trim());
}
type GuideText = { title: string; en: string; hi: string; checkEn: string; checkHi: string };
export const WEBSITE_GUIDE: Record<GuideStage, GuideText> = {
 workspace:{title:'Business overview',en:'You are in Business overview. Click Start website editing · Step 1 to open Business details, or choose one of the 18 numbered website editing steps. I can guide you through the builder after you open a step.',hi:'Abhi aap Business overview mein hain. Start website editing · Step 1 par click karein; Business details khulega. Ya baayen taraf 18 steps mein se apna section chunein. Main us Builder step par guide karungi.',checkEn:'Only the workspace section identifier is shared here. Business metrics, customer records, payments and account details are not visible to the guide.',checkHi:'Yahan sirf section ka naam share hota hai. Revenue, customer records, payment aur account details mujhe nahi dikhti.'},
 business:{title:'Business details',en:'Enter your salon name, public contact details, city and address. Add a tagline and about text if available. Continue when the required details are complete.',hi:'अपने सैलून का नाम, पब्लिक संपर्क, शहर और पता भरें। Tagline और About भी जोड़ें। जरूरी जानकारी पूरी होने पर Continue दबाएँ।',checkEn:'Check spelling and use only the phone and address you want customers to see.',checkHi:'नाम की स्पेलिंग और ग्राहकों को दिखने वाला फोन व पता जाँचें।'},
 template:{title:'Website template',en:'Choose the design matching your salon business type. Select one template and review the selected design before Continue.',hi:'अपने सैलून की कैटेगरी के हिसाब से 16 में से एक Website Template चुनें। चुना हुआ डिजाइन देखकर Continue दबाएँ।',checkEn:'Choose by your actual business type, not just the sample photos.',checkHi:'सिर्फ सैंपल फोटो नहीं, अपने वास्तविक बिजनेस के अनुसार टेम्पलेट चुनें।'},
 brand:{title:'Branding, logo and appearance',en:'Use the branding fields to upload your logo and hero image, choose a colour and review the design. Wait for any upload to finish.',hi:'Branding में Logo और Hero Image अपलोड करें, अपना ब्रांड कलर चुनें और डिजाइन देखें। Upload पूरा होने दें।',checkEn:'Use images you own or have permission to publish; check legibility on mobile.',checkHi:'अपनी या अनुमति वाली फोटो लगाएँ और मोबाइल पर लोगो व टेक्स्ट जाँचें।'},
 about:{title:'About our studio',en:'Write a short, factual description of your salon and add an authorised owner or studio photo. Save your edits before leaving.',hi:'About our studio में अपने सैलून की सही जानकारी लिखें और अनुमति वाली फोटो लगाएँ। आगे बढ़ने से पहले बदलाव सेव करें।',checkEn:'Verify experience and claims; never publish sample identities as real staff.',checkHi:'अनुभव व दावों को जाँचें; सैंपल पहचान को वास्तविक स्टाफ न दिखाएँ।'},
 services:{title:'Services and prices',en:'Open Service Management. Add or edit services, category, duration, description and actual INR price. Remove unused sample items; then continue.',hi:'Service Management में अपनी सर्विस, कैटेगरी, समय, विवरण और वास्तविक कीमत जोड़ें। बेकार सैंपल सर्विस हटाकर आगे बढ़ें।',checkEn:'Confirm prices and durations. Clinic fees that are not verified must stay unquoted.',checkHi:'कीमत और समय जाँचें। क्लिनिक की अपुष्ट फीस को सही कीमत के रूप में न दिखाएँ।'},
 team:{title:'Team and availability',en:'Add your real professionals with public profile details, assigned services and working schedules. Configure branch schedules where needed.',hi:'अपने वास्तविक स्टाफ के पब्लिक प्रोफाइल, फोटो, सर्विस और काम के समय जोड़ें। जरूरत पर ब्रांच शेड्यूल सेट करें।',checkEn:'Review staff availability and permissions. Do not expose private staff contact or payroll information.',checkHi:'स्टाफ उपलब्धता और अनुमति जाँचें। निजी फोन या सैलरी पब्लिक न करें।'},
 gallery:{title:'Photo gallery',en:'Upload or replace authorised salon photos and review the gallery and before/after pairs. Wait for uploads to finish.',hi:'Gallery में अपनी अनुमति वाली फोटो अपलोड या बदलें। Before/After फोटो जाँचें और Upload पूरा होने दें।',checkEn:'Remove stock/demo images that misrepresent your business.',checkHi:'ऐसी सैंपल फोटो हटाएँ जो आपके बिजनेस की गलत जानकारी देती हैं।'},
 social:{title:'Social links and videos',en:'Enter your official business social links and any published videos you want customers to see. Leave unknown links blank.',hi:'अपने बिजनेस के ऑफिशियल सोशल लिंक और वीडियो जोड़ें। गलत या अनजान लिंक खाली छोड़ें।',checkEn:'Open and verify each official business link before publishing.',checkHi:'पब्लिश करने से पहले सभी बिजनेस लिंक जाँचें।'},
 location:{title:'Location and opening hours',en:'Set the salon address, map location and actual opening hours. Mark closed days accurately; do not assume defaults are correct.',hi:'सैलून का पता, मैप लोकेशन और सही खुलने-बंद होने का समय सेट करें। छुट्टी वाले दिन Closed रखें।',checkEn:'Check map pin and hours against the real salon schedule.',checkHi:'मैप पिन और समय वास्तविक सैलून शेड्यूल के अनुसार जाँचें।'},
 branches:{title:'Booking locations',en:'Add your real booking locations and enable only operating branches. Check branch addresses and hours before continuing.',hi:'Booking Locations में अपनी वास्तविक ब्रांच जोड़ें। सिर्फ चालू ब्रांच को एक्टिव रखें और उनका पता व समय जाँचें।',checkEn:'Keep inactive branches out of live booking and review assigned staff.',checkHi:'बंद ब्रांच को लाइव बुकिंग से हटाएँ और स्टाफ असाइनमेंट जाँचें।'},
 booking:{title:'Booking rules',en:'Review the published booking rules, opening hours and booking lead time. The assisted online checkout uses a 25% advance and 75% balance at the salon.',hi:'Booking Rules में समय और अग्रिम बुकिंग के नियम जाँचें। AI-assisted ऑनलाइन बुकिंग में 25% एडवांस और 75% सैलून में देय है।',checkEn:'A slot is not confirmed until the server verifies the booking/payment.',checkHi:'सर्वर बुकिंग और भुगतान सत्यापित करे तभी पुष्टि मानें।'},
 payment:{title:'Payments',en:'Review available payment options. This setup screen does not connect a live gateway. Connect and verify a provider in the authorised payments settings before accepting real payments.',hi:'Payment Gateway के विकल्प देखें। इस स्टेप से लाइव गेटवे कनेक्ट नहीं होता। वास्तविक पेमेंट लेने से पहले अधिकृत सेटिंग में गेटवे कनेक्ट और सत्यापित करें।',checkEn:'Never speak or paste OTP, UPI PIN, card details, or API keys into the guide.',checkHi:'OTP, UPI PIN, कार्ड या API Key गाइड में कभी न बोलें और न डालें।'},
 address:{title:'Website address',en:'Choose your unique website address using lowercase letters, numbers and hyphens. Review the address before completing setup.',hi:'Website Address में छोटे अंग्रेजी अक्षर, नंबर और हाइफन से अपना यूनिक वेबसाइट नाम चुनें। आगे बढ़ने से पहले जाँचें।',checkEn:'The final published link is only confirmed after the website is published.',checkHi:'असली लाइव लिंक वेबसाइट पब्लिश होने के बाद ही कन्फर्म होगा।'},
 sections:{title:'Sections, navigation and reviews',en:'Review the visible website sections, menu links, headings, language and genuine review settings. Hide sections you do not use.',hi:'Website Sections में मेन्यू, हेडिंग, भाषा और रिव्यू सेटिंग जाँचें। गैरजरूरी सेक्शन बंद करें।',checkEn:'Do not show fabricated reviews or broken links.',checkHi:'नकली रिव्यू और टूटे लिंक पब्लिश न करें।'},
 seo:{title:'SEO and social metadata',en:'Set an accurate page title, description and social share image. Review your public information before saving.',hi:'SEO में सही पेज टाइटल, डिस्क्रिप्शन और शेयर फोटो सेट करके सेव करें।',checkEn:'Avoid misleading claims and location keywords unrelated to your salon.',checkHi:'गलत दावे या गैर-संबंधित शहरों के नाम न जोड़ें।'},
 offers:{title:'Promotions and offers',en:'Create or edit genuine offers and their applicable service, price and terms. Review the offer before publishing.',hi:'अपनी वास्तविक ऑफर, संबंधित सर्विस, कीमत और नियम सेट करें। पब्लिश करने से पहले जाँचें।',checkEn:'Do not announce an unverified discount or expired offer.',checkHi:'अपुष्ट डिस्काउंट या खत्म हो चुके ऑफर न दिखाएँ।'},
 loyalty:{title:'Loyalty and rewards',en:'Review loyalty settings, reward thresholds and active benefits. Save only the rules your salon actually offers.',hi:'Loyalty में पॉइंट, रिवॉर्ड और चालू फायदे सेट करें। वही नियम सेव करें जो सैलून वास्तव में देता है।',checkEn:'Check reward conditions before advertising them.',checkHi:'रिवॉर्ड का प्रचार करने से पहले उसके नियम जाँचें।'},
 policies:{title:'Salon policies',en:'Review cancellation, privacy and salon policy text and save your actual approved terms.',hi:'कैंसलेशन, प्राइवेसी और सैलून पॉलिसी पढ़कर अपने अनुमोदित नियम सेव करें।',checkEn:'If a policy is uncertain, verify it before publishing.',checkHi:'किसी पॉलिसी पर संदेह हो तो पब्लिश करने से पहले सत्यापित करें।'},
 review:{title:'Final review',en:'Review business details, real service prices, staff, photos and booking rules. Fix missing fields and open the website preview.',hi:'बिजनेस जानकारी, वास्तविक कीमतें, स्टाफ, फोटो और बुकिंग नियम जाँचें। अधूरी चीजें पूरी करके Preview Website खोलें।',checkEn:'Use the checklist; do not skip missing requirements.',checkHi:'चेकलिस्ट देखें और अधूरी जरूरी जानकारी न छोड़ें।'},
 preview:{title:'Website preview',en:'Inspect your customer-facing design on desktop and mobile. Check the service list, contacts and booking links. Return to editing if something is incorrect.',hi:'Desktop और Mobile Preview पर डिजाइन, सर्विस, संपर्क और बुकिंग लिंक जाँचें। गलती मिले तो Back to Editing करें।',checkEn:'A preview is not a live published site and does not prove payment readiness.',checkHi:'Preview लाइव वेबसाइट या पेमेंट तैयार होने का प्रमाण नहीं है।'},
 publish:{title:'Publish and live website',en:'Check the Publishing Checklist and wait for saves. When ready, use Create My Website or Publish latest changes yourself. Open the returned live link to verify the result.',hi:'Publishing Checklist और Save Status जाँचें। सब तैयार हो तो खुद Create My Website या Publish latest changes दबाएँ। फिर लाइव लिंक खोलकर देखें।',checkEn:'The guide cannot publish, pay, change fields or certify deployment on your behalf.',checkHi:'गाइड आपकी ओर से पब्लिश, पेमेंट, बदलाव या लाइव होने की पुष्टि नहीं कर सकता।'},
};
const WIZARD: Record<number, GuideStage> = {3:'business',2:'template',4:'brand',5:'services',12:'branches',7:'team',8:'booking',6:'social',9:'payment',10:'address',11:'review'};
const EDITOR: Record<number, GuideStage> = {2:'business',9:'template',10:'brand',27:'about',3:'services',4:'team',5:'gallery',6:'social',7:'location',8:'booking',16:'sections',31:'seo',28:'offers',29:'loyalty',23:'policies',11:'review',12:'preview',13:'publish'};
export const wizardGuideStage = (step: number): GuideStage | undefined => WIZARD[step];
export const editorGuideStage = (step: number): GuideStage | undefined => EDITOR[step];
export function isGuideStage(value: unknown): value is GuideStage { return typeof value === 'string' && GUIDE_STAGES.includes(value as GuideStage); }
export function isGuideIntent(value: unknown): value is GuideIntent { return typeof value === 'string' && GUIDE_INTENTS.includes(value as GuideIntent); }
export function guideAnswer(stage: GuideStage, intent: GuideIntent, lang: GuideLanguage, current: GuideStage, status: GuideStatus = 'ready'): string {
 const hi = lang === 'hi';
 if(intent === 'outside') return hi ? 'मैं सिर्फ NEXORA वेबसाइट बिल्डर की मदद कर सकता हूँ। दूसरे ऐप, ब्राउज़र टैब या डेस्कटॉप की स्क्रीन नहीं देख सकता।' : 'I can only guide the NEXORA website builder. I cannot see other tabs, apps or your desktop.';
 const item = WEBSITE_GUIDE[stage];
 const prefix = stage === current ? '' : hi ? 'आप अभी ' + WEBSITE_GUIDE[current].title + ' में हैं। ' + item.title + ' के लिए संबंधित स्टेप खोलें। ' : 'You are on ' + WEBSITE_GUIDE[current].title + '. Open ' + item.title + ' for these instructions. ';
 const state = stage !== current ? '' : status === 'busy' ? (hi ? 'अभी प्रक्रिया चल रही है। पूरा होने तक प्रतीक्षा करें। ' : 'An operation is in progress. Wait for it to finish. ') : status === 'published' && stage === 'publish' ? (hi ? 'आपके workspace में प्रकाशित वेबसाइट लिंक मौजूद है; लिंक खोलकर लाइव स्थिति जाँचें। ' : 'Your workspace has a published website link; open it to verify the live status. ') : status === 'blocked' ? (hi ? 'इस स्क्रीन पर रुकावट है। दिखाई दे रहा मैसेज जाँचें और जरूरी जानकारी पूरी करें। ' : 'This screen has a blocker. Check the visible message and complete the required information. ') : '';
 return prefix + state + (intent === 'check' ? (hi?item.checkHi:item.checkEn) : (hi?item.hi:item.en) + (intent === 'problem' ? ' ' + (hi?item.checkHi:item.checkEn) : ''));
}
export function localGuideIntent(question: string, current: GuideStage): {stage: GuideStage; intent: GuideIntent} {
 const q=question.toLowerCase();
 if(/other (tab|app|website)|desktop|gmail|whatsapp chat|दूसर[ाेी].*(टैब|ऐप|वेबसाइट)|डेस्कटॉप स्क्रीन/.test(q)) return {stage:current,intent:'outside'};
 const targets: [RegExp, GuideStage][] = [[/publish|live link|पब्लिश|लाइव/, 'publish'],[/logo|brand|colour|color|लोगो|कलर/,'brand'],[/template|design|टेम्पलेट|डिजाइन/,'template'],[/price|service|सर्विस|कीमत|रेट/,'services'],[/payment|gateway|पेमेंट|भुगतान/,'payment'],[/booking|deposit|बुकिंग|एडवांस/,'booking'],[/staff|team|स्टाफ|टीम/,'team'],[/photo|gallery|फोटो|गैलरी/,'gallery'],[/domain|website address|डोमेन/,'address'],[/preview|प्रीव्यू/,'preview'],[/location|hours|पता|समय/,'location']];
 const stage=targets.find(([re])=>re.test(q))?.[1]||current;
 const intent=/error|fail|not working|अटक|गलती|एरर|नहीं हो/.test(q)?'problem':/check|verify|why|क्या सही|जाँच|क्यों/.test(q)?'check':'next';
 return {stage,intent};
}
/** Do not submit obvious credentials, account numbers, links or contact data in a guide question. */
export function safeGuideQuestion(value: unknown): string {
 if(typeof value !== 'string') return '';
 const q=value.trim();
 if(!q || q.length>240 || /[\u0000-\u001f\u007f]|https?:\/\/|www\.|\b\d{6,}\b|(?:\d[\s-]*){8,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:api.?key|password|passcode|otp|upi.?pin|card.?number|secret|token|पासवर्ड|ओटीपी|पिन)(?:\s*[:=]|\s+\S+)/i.test(q))return '';
 return q;
}

/** Session-only bounded conversation history. */
export type GuideTurn = {role:'user'|'assistant'; text:string};
export function parseGuideHistory(raw:unknown):GuideTurn[]|null {
 if(raw===undefined)return [];
 if(typeof raw!=='string'||raw.length>1600)return null;
 try{
   const turns:unknown=JSON.parse(raw);
   if(!Array.isArray(turns)||turns.length>4)return null;
   const result:GuideTurn[]=[];
   for(const turn of turns){
     if(!turn||typeof turn!=='object'||Object.keys(turn).length!==2||!['user','assistant'].includes(turn.role)||!safeGuideQuestion(turn.text))return null;
     result.push({role:turn.role,text:safeGuideQuestion(turn.text)});
   }
   return result;
 }catch{return null;}
}
export function safeConversationAnswer(value:unknown):string {
 if(typeof value!=='string')return '';
 return safeGuideQuestion(value.replace(/\s+/g,' ').trim());
}

