import { BookingNotificationInbox } from './BookingNotificationInbox';
import {requestedBookingId} from '../lib/bookingDeepLink';
import {CustomerLocationDialog} from './customer/LocationDialog';
import {DirectoryHeader} from './customer/DirectoryHeader';
import {CustomerRewards} from './customer/Rewards';
export {CustomerRewards} from './customer/Rewards';
import {CustomerFavorites} from './customer/Favorites';
import {CustomerHomeSearch,type HomeSearchAction} from './customer/HomeSearch';
import {istDate} from './customer/model';
import {CustomerExplore} from './customer/Explore';
import {TemplateDemoSalon} from './customer/TemplateDemoSalon';
import {DEMO_TEMPLATE_PREFIX} from './customer/templateDemos';
import { AppInstallSection } from './AppInstallSection';
import { CUSTOMER_APP_INSTALL_ROUTE, CUSTOMER_APP_PUBLIC_PATH } from '../lib/customerApp';
import { applyNoIndexMetadata } from '../lib/publicSeo';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import {Compass,Download,Home,CalendarDays,Heart,User,Gift,Sparkles,Bell,MapPin,ChevronDown,Moon,Sun,Globe2,Share2,X,Navigation} from 'lucide-react';
import {supabase} from '../lib/supabase';
import {clearPendingBookingFlow,consumePendingBookingFlow,hasAuthErrorParams} from '../lib/authEntry';
import {canInstallCustomerApp,installCustomerApp} from '../lib/customerPwa';
import {customerReferralLink,isCustomerInviteEntry} from '../lib/customerReferral';
import {customerToday,validCustomerBirthDate} from '../lib/customerBirthDate';
import {customerWhatsApp,validCustomerWhatsApp,whatsappNational} from '../lib/customerWhatsApp';
import {clearGoogleOAuthIntent,isNewGoogleAccount,readGoogleOAuthIntent} from '../lib/googleOAuth';
import {CustomerEmailSignIn} from './customer/EmailSignIn';
import {CustomerHome} from './customer/Home';
import {CustomerSalon} from './customer/Salon';
import {CustomerBookingFlow,useCustomerDialog} from './customer/BookingFlow';
import {CustomerAppointments} from './customer/Appointments';
import {Salon,Booking,Service,menu,message,shareLink,salonLink,distanceFrom} from './customer/model';
import {Notice,Empty,CustomerAvatar} from './customer/Parts';
import {useCustomerProfile} from './customer/useCustomerProfile';
import {useCustomerCatalog} from './customer/useCustomerCatalog';
import {CustomerProfilePage} from './customer/Profile';
import './customer-app.css';
import './customer/booking-first.css';
import './customer/zip-ui.css';
import './customer/reference-layout.css';
import './customer/touch-targets.css';
type Tab='explore'|'home'|'bookings'|'favorites'|'rewards'|'profile';
export function CustomerInstall({iconOnly=false}:{iconOnly?:boolean}){
 const [ready,setReady]=useState(canInstallCustomerApp),[help,setHelp]=useState(false),[installed,setInstalled]=useState(()=>window.matchMedia('(display-mode: standalone)').matches);
 useEffect(()=>{const media=window.matchMedia('(display-mode: standalone)');const update=()=>{setReady(canInstallCustomerApp());setInstalled(media.matches)};window.addEventListener('nexora-install-change',update);media.addEventListener('change',update);return()=>{window.removeEventListener('nexora-install-change',update);media.removeEventListener('change',update)}},[]);
 if(installed)return null;
 return <div className="cr-install"><button className={iconOnly?'cr-icon':'cr-outline'} aria-label="Install Nexora app" onClick={()=>{if(ready)void installCustomerApp().catch(()=>setHelp(true));else setHelp(v=>!v)}}><Download size={16}/>{!iconOnly&&'Install Nexora App'}</button>{help&&<div className="cr-install-help" role="status"><button className="cr-icon" aria-label="Close install instructions" onClick={()=>setHelp(false)}><X size={14}/></button>Open this link directly in Android Chrome. Tap ⋮ → <b>Add to Home screen</b> → <b>Install</b>. If the install prompt isn’t ready, browse for a moment and try again.</div>}</div>
}
export function CustomerApp({session}:{session:Session|null}){
 const [linkedBooking,setLinkedBooking]=useState(()=>requestedBookingId(location.search));
 const [tab,setTab]=useState<Tab>(()=>{const value=new URLSearchParams(location.search).get('tab');return ['explore','bookings','favorites','rewards','profile'].includes(value||'')?value as Tab:'home'}),[revision,setRevision]=useState(0),[query,setQuery]=useState(()=>new URLSearchParams(location.search).get('city')||''),[auth,setAuth]=useState(()=>!session&&(isCustomerInviteEntry()||new URLSearchParams(location.search).has('customer_ref')||new URLSearchParams(location.search).has('booking')||['signup','signin','forgot'].includes(new URLSearchParams(location.search).get('auth')||'')||hasAuthErrorParams(location.search||'',location.hash||''))),[locationOpen,setLocationOpen]=useState(false),[point,setPoint]=useState<[number,number]|null>(null),[locationLabel,setLocationLabel]=useState('Choose location'),[notice,setNotice]=useState(''),[dark,setDark]=useState(false),[slug,setSlug]=useState(()=>new URLSearchParams(location.search).get('site')||''),[flow,setFlow]=useState<{salon:Salon;ids?:string[];stylist?:string;date?:string;slot?:import('./customer/model').Slot;branchId?:string;notes?:string;stage?:'select'|'summary';marketplace?:boolean;existing?:Booking}|null>(null),[userData,setUserData]=useState<{uid:string;favorites:string[];bookings:Booking[];rewards:any[]}>({uid:'',favorites:[],bookings:[],rewards:[]}),[accountLoading,setAccountLoading]=useState(false),[accountError,setAccountError]=useState(''),[saving,setSaving]=useState(false),[referral,setReferral]=useState('');
 const demo=new URLSearchParams(location.search).get('demo')==='1';
 const installGuide=new URLSearchParams(location.search).get('install')==='1';
 const {salons,templates,loading,error}=useCustomerCatalog(revision);
 const account=useCustomerProfile(session,revision);
 const googleIntent=session?readGoogleOAuthIntent():null;
 const needsGoogleProfileCompletion=Boolean(session&&googleIntent?.role==='customer'&&googleIntent.mode==='signup'&&isNewGoogleAccount(googleIntent,session.user.created_at)&&account.loaded&&!account.failed&&(!account.profile.full_name||!account.profile.date_of_birth||!account.profile.whatsapp_number));
 useEffect(()=>{if(account.loaded)setDark(account.preferences.theme==='dark')},[account.loaded,account.preferences.theme,session?.user.id]);
 const req=useRef(0),uid=session?.user.id||'',mine=userData.uid===uid?userData:{uid,favorites:[],bookings:[],rewards:[]};
 const refresh=useCallback(()=>setRevision(n=>n+1),[]);
 useEffect(()=>{const onRewardsUpdated=()=>refresh();window.addEventListener('nexora-customer-rewards-updated',onRewardsUpdated);return()=>window.removeEventListener('nexora-customer-rewards-updated',onRewardsUpdated)},[refresh]);
 useEffect(()=>{if(!uid||flow||!salons.length||!account.loaded||account.failed)return;const draft=consumePendingBookingFlow(demo);if(!draft)return;const target=salons.find(s=>s.slug===draft.salonSlug&&!s.demoTemplateId);if(!target)return;setFlow({salon:target,ids:draft.ids,stylist:draft.stylist,date:draft.date||undefined,slot:draft.slot||undefined,branchId:draft.branchId||undefined,notes:draft.notes||undefined,marketplace:draft.marketplace,stage:draft.slot?'summary':'select'});},[uid,flow,salons,demo,account.loaded,account.failed]);
 useEffect(()=>{const pop=()=>{const params=new URLSearchParams(location.search);setSlug(params.get('site')||'');setLinkedBooking(requestedBookingId(location.search));const t=params.get('tab')||'home';setTab(['home','explore','bookings','favorites','rewards','profile'].includes(t)?t as Tab:'home');setFlow(null)};window.addEventListener('popstate',pop);return()=>window.removeEventListener('popstate',pop)},[]);
 useEffect(()=>{applyNoIndexMetadata();},[]);
 useEffect(()=>{document.title=slug?(salons.find(s=>s.slug===slug)?.content.profile.businessName||'Nexora salon'):tab==='explore'?'Explore & Discover Salons — Nexora':'Nexora — Your salon, your time';},[slug,salons,tab]);
 useEffect(()=>{const ticket=++req.current;setAccountError('');setReferral('');if(!uid){setUserData({uid:'',favorites:[],bookings:[],rewards:[]});setAccountLoading(false);return;}setAuth(false);setAccountLoading(true);void Promise.all([supabase.from('studioflow_android_favorites').select('salon_slug').eq('customer_id',uid),demo?supabase.from('studioflow_demo_bookings').select('id,owner_id,status,payload').eq('customer_id',uid).order('created_at',{ascending:false}):supabase.from('studioflow_bookings').select('*').eq('customer_id',uid).order('starts_at',{ascending:false}),supabase.rpc('studioflow_android_rewards')]).then(([f,b,r])=>{if(ticket!==req.current)return;setAccountLoading(false);if(f.error||b.error||r.error)setAccountError('Some account data could not load. Refresh to retry.');setUserData({uid,favorites:(f.data||[]).map(x=>x.salon_slug),bookings:(b.data||[]) as Booking[],rewards:r.data||[]});});return()=>{req.current++}},[uid,revision,demo]);
 useEffect(()=>{if(!uid)return;const focus=()=>refresh();const channel=supabase.channel('customer-app-'+uid).on('postgres_changes',{event:'*',schema:'public',table:demo?'studioflow_demo_bookings':'studioflow_bookings',filter:`customer_id=eq.${uid}`},focus).subscribe();window.addEventListener('focus',focus);const timer=setInterval(()=>{if(document.visibilityState==='visible')refresh()},demo?15000:30000);return()=>{if(timer)clearInterval(timer);window.removeEventListener('focus',focus);void supabase.removeChannel(channel)}},[uid,refresh,demo]);
 useEffect(()=>{let active=true;if(uid&&tab==='rewards')void supabase.rpc('studioflow_android_referral').then(({data,error})=>{if(active){if(error)setNotice('Referral code could not load. Please retry.');else setReferral(data||'')}});return()=>{active=false}},[uid,tab,revision]);
 function open(s:Salon){const url=new URL(location.href);url.pathname=CUSTOMER_APP_PUBLIC_PATH;url.searchParams.delete('app');url.searchParams.set('site',s.slug);url.searchParams.delete('install');history.pushState(null,'',url.pathname+url.search+url.hash);setSlug(s.slug);setNotice('');window.scrollTo(0,0)}
 function navigate(t:Tab){const url=new URL(location.href);url.searchParams.delete('booking');setLinkedBooking('');url.pathname=CUSTOMER_APP_PUBLIC_PATH;url.searchParams.delete('app');url.searchParams.delete('site');url.searchParams.delete('install');if(t==='home')url.searchParams.delete('tab');else url.searchParams.set('tab',t);history.pushState(null,'',url.pathname+url.search+url.hash);setSlug('');setTab(t);setNotice('');setAuth(false);window.scrollTo(0,0)}
 function searchDirectory(action:HomeSearchAction){const url=new URL(location.href);for(const key of [...url.searchParams.keys()])if(key.startsWith('e_'))url.searchParams.delete(key);if(action.query)url.searchParams.set('e_query',action.query);if(action.today||action.evening)url.searchParams.set('e_day',istDate());if(action.evening)url.searchParams.set('e_period','evening');if(action.offers)url.searchParams.set('e_deals','active');if(action.advanced)url.searchParams.set('e_advanced','1');if(action.group)url.searchParams.set('e_group',action.group);history.replaceState(null,'',url.pathname+url.search+url.hash);navigate('explore')}
 function showReels(){setQuery('');requestAnimationFrame(()=>document.getElementById('customer-salon-stories')?.scrollIntoView({behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'}))}
 async function favorite(s:string){if(salons.find(x=>x.slug===s)?.demoTemplateId){setNotice('Template demos are previews. Save your favorites when an original salon is published.');return;}if(!session){setAuth(true);return;}if(saving)return;setSaving(true);try{const on=mine.favorites.includes(s);const result=on?await supabase.from('studioflow_android_favorites').delete().eq('customer_id',session.user.id).eq('salon_slug',s):await supabase.rpc('studioflow_android_favorite',{p_slug:s});if(result.error)throw result.error;setUserData(d=>({...d,favorites:on?d.favorites.filter(x=>x!==s):[...d.favorites,s]}));}catch(e){setNotice(message(e))}finally{setSaving(false)}}
 function book(s:Salon,ids?:string[],stylist?:string,date?:string,slot?:import('./customer/model').Slot,marketplace=false){if(s.demoTemplateId){open(s);return;}setFlow({salon:s,ids,stylist,date,slot,marketplace});setNotice('')}
 function nearby(){if(!navigator.geolocation){setNotice('Location unavailable. Search by city or area.');return;}setNotice('Finding your approximate location…');navigator.geolocation.getCurrentPosition(p=>{const pt:[number,number]=[p.coords.latitude,p.coords.longitude];setPoint(pt);setQuery('');setLocationOpen(false);const closest=[...salons].sort((a,b)=>distanceFrom(pt,a)-distanceFrom(pt,b))[0];setLocationLabel(closest&&Number.isFinite(distanceFrom(pt,closest))?closest.content.profile.city||'Near you':'Near you');setNotice('Sorted by distance where published salon coordinates are available.');},()=>setNotice('Location unavailable. Search your city or area instead.'),{enableHighAccuracy:false,timeout:12000,maximumAge:300000})}
 const sorted=point?[...salons].sort((a,b)=>distanceFrom(point,a)-distanceFrom(point,b)):salons;
 const selected=salons.find(s=>s.slug===slug)||(slug.startsWith(DEMO_TEMPLATE_PREFIX)?salons.find(s=>!s.demoTemplateId&&s.content.profile.businessType===slug.slice(DEMO_TEMPLATE_PREFIX.length)):undefined),points=mine.rewards.reduce((n,r)=>n+Number(r.points||0),0),active=mine.bookings.filter(b=>b.status==='confirmed'||b.status==='pending'&&new Date(b.hold_expires_at||0).getTime()>Date.now()).length;
 const fullName=account.profile.full_name||(typeof session?.user.user_metadata?.full_name==='string'?session.user.user_metadata.full_name:'');
 const name=fullName.split(' ')[0]||'Guest';
 const hindi=account.preferences.language==='hi';
 const share=()=>shareLink(customerReferralLink(referral),'Nexora',referral?`Discover your next salon. My referral code: ${referral}`:undefined).then(text=>{if(text)setNotice(text)}).catch(e=>{if(e.name!=='AbortError')setNotice('Copy this page’s link from your browser to share.')});
 if(needsGoogleProfileCompletion)return <GoogleCustomerProfileCompletion account={account} initialName={account.profile.full_name||googleIntent?.fullName||String(session?.user.user_metadata?.full_name||'')} initialBirthDate={account.profile.date_of_birth||googleIntent?.dateOfBirth||''} initialWhatsApp={account.profile.whatsapp_number||googleIntent?.whatsappNumber||''}/>;
 if(session&&account.loaded&&account.failed)return <div className="cr-app cr-zip-ui"><main className="cr-main" style={{maxWidth:560,margin:'0 auto',padding:'32px 20px'}}><h1 className="text-2xl font-bold mb-3">Could not load your customer profile</h1><p role="alert" className="mb-4">{account.error||'Please check your connection and try again.'}</p><button className="cr-outline" onClick={()=>void account.reload()}>Retry</button></main></div>;

 return <div className={'cr-app cr-zip-ui '+(dark?'cr-dark':'')+(tab==='explore'&&!slug?' cr-explore-active':'')} >
 {demo&&<div className="cr-demo-banner"><strong>₹0 DEMO MODE</strong><span>Practice only · no payment · no real appointment</span><a href="/customer-app">Exit demo</a></div>}
 {slug?loading&&!selected?<Empty>Loading salon…</Empty>:selected?.demoTemplateId?<TemplateDemoSalon key={selected.slug} salon={selected} back={()=>navigate(tab)}/>:selected?<CustomerSalon key={selected.slug} salon={selected} salons={salons.filter(s=>!s.demoTemplateId)} saved={mine.favorites.includes(selected.slug)} savedSlugs={mine.favorites} back={()=>navigate(tab)} save={s=>void favorite(s||selected.slug)} open={open} book={book} signedIn={!!session} customerName={fullName} onSignIn={()=>setAuth(true)}/>:<Empty action="Back to salons" onAction={()=>navigate('home')}>{error||'This salon is no longer published.'}</Empty>:<><DirectoryHeader sync={loading?'loading':error?'error':'live'} name={name} photo={account.photoUrl} points={points} active={active} locationLabel={locationLabel} locationOpen={locationOpen} dark={dark} busy={account.busy} hindi={hindi} home={()=>navigate('home')} profile={()=>navigate('profile')} rewards={()=>navigate('rewards')} bookings={()=>navigate('bookings')} location={()=>setLocationOpen(v=>!v)} theme={()=>void account.savePreferences({...account.preferences,theme:dark?'light':'dark'}).catch(e=>setNotice(message(e)))} install={<CustomerInstall iconOnly/>} notifications={uid&&!demo?<BookingNotificationInbox key={uid} userId={uid} iconOnly/>:undefined}>{locationOpen&&<CustomerLocationDialog initial={locationLabel==='Choose location'?'':locationLabel} cities={[...new Set<string>(salons.map(s=>String(s.content.profile.city||'').trim()).filter(Boolean))].sort()} close={()=>setLocationOpen(false)} nearby={nearby} choose={city=>{setQuery(city);setLocationLabel(city);setPoint(null);setLocationOpen(false);navigate('home')}}/>}</DirectoryHeader>
 <main className="cr-main">{tab==='home'&&!slug&&<CustomerHomeSearch salons={salons} loading={loading} error={error} query={query} setQuery={setQuery} search={searchDirectory} reels={showReels} open={open} book={book}/>}{notice&&<Notice>{notice}<button className="cr-notice-close" aria-label="Dismiss message" onClick={()=>setNotice('')}>×</button></Notice>}{tab==='explore'?<CustomerExplore salons={salons} loading={loading} error={error} refresh={refresh} favorites={mine.favorites} save={s=>void favorite(s)} open={open} book={(s,ids,stylist,date,slot)=>book(s,ids,stylist,date,slot,true)} point={point} nearby={nearby}/>:tab==='home'?<>
   {error&&<Notice>{error} <button className="cr-text-button" onClick={refresh}>Retry live salons</button></Notice>}
   <CustomerHome point={point} explore={()=>navigate('explore')} templates={templates} salons={sorted} favorites={mine.favorites} bookings={mine.bookings} savedOnly={false} query={query} setQuery={setQuery} open={open} book={book} save={s=>void favorite(s)} refresh={refresh}/>
   {tab==='home'&&!slug&&(installGuide?<AppInstallSection installControl={<CustomerInstall/>}/>:<a className="cr-install-announcement" href={CUSTOMER_APP_INSTALL_ROUTE}><Download size={18}/><span><b>Install Nexora on your phone</b><small>Search salons & book from your home screen</small></span><b>Get App →</b></a>)}
  </>:tab==='favorites'?(error?<Empty action="Retry" onAction={refresh}>Saved salon listings are unavailable. Please try again.</Empty>:loading?<p className="cr-loading" role="status">Loading saved salons…</p>:<CustomerFavorites salons={sorted} favorites={mine.favorites} open={open} book={book} save={s=>void favorite(s)} explore={()=>navigate('explore')} signedIn={!!session} signIn={()=>setAuth(true)}/>)
 :tab==='bookings'?<CustomerAppointments key={uid||'guest'} linkedBooking={linkedBooking} bookings={mine.bookings} salons={salons} loading={accountLoading} error={accountError} refresh={refresh} signedIn={!!session} signIn={()=>setAuth(true)} rebook={(s,b)=>book(s,(b.payload?.serviceItems||[]).map((x:Service)=>x.id).concat(b.payload?.serviceItems?.length?[]:[b.payload?.serviceId]).filter(Boolean))} pay={(s,b)=>setFlow({salon:s,existing:b,ids:(b.payload?.serviceItems||[]).map((x:Service)=>x.id)})}/>:tab==='rewards'?<CustomerRewards uid={uid} onChanged={refresh} points={points} rewards={mine.rewards} referral={referral} signedIn={!!session} error={accountError} signIn={()=>setAuth(true)} share={()=>void share()}/>:<CustomerProfilePage bookings={mine.bookings} key={uid||'guest'} session={session} account={account} points={points} salons={salons} navigate={navigate} signIn={()=>setAuth(true)} chooseAddress={city=>{setQuery(city);setLocationLabel(city);setPoint(null);navigate('home')}} install={<CustomerInstall/>}/>}</main>
 <nav className="cr-bottom-nav" aria-label="Customer app navigation">{([['home','Home',Home],['explore','Book',Compass],['bookings','My Bookings',CalendarDays],['profile','Profile',User]] as const).map(([key,label,Icon])=><button key={key} data-tab={key} aria-current={tab===key?'page':undefined} onClick={()=>navigate(key)}><span>{key==='profile'&&account.photoUrl?<CustomerAvatar src={account.photoUrl} name={name} className="cr-footer-avatar"/>:<Icon size={21}/>} {key==='bookings'&&active>0&&<i>{active}</i>}</span>{hindi?({home:'होम',explore:'बुक',bookings:'मेरी बुकिंग',profile:'प्रोफ़ाइल'}[key]):label}</button>)}</nav></>}
 {auth&&<CustomerAuth close={()=>setAuth(false)}/>} {flow&&<CustomerBookingFlow demo={demo} key={flow.salon.slug+(flow.existing?.id||'new')} salon={flow.salon} initialIds={flow.ids} initialStylist={flow.stylist} initialDate={flow.date} initialSlot={flow.slot} initialBranchId={flow.branchId} initialNotes={flow.notes} initialStage={flow.stage} marketplace={flow.marketplace} session={session} customerProfile={account.profile} existing={flow.existing} close={()=>{clearPendingBookingFlow();setFlow(null)}} onCreated={()=>{clearPendingBookingFlow();refresh()}} onConfirmed={()=>{clearPendingBookingFlow();setFlow(null);navigate('bookings');refresh();setNotice(demo?'₹0 demo booking saved. No payment or real appointment created.':'Your appointment is confirmed.')}}/>}
 </div>
}
function CustomerAuth({close}:{close:()=>void}){
 const ref=useCustomerDialog(close);
 const params=new URLSearchParams(location.search);
 const explicitMode=params.get('auth');
 const accountForm=explicitMode==='signup'||params.has('customer_ref')?'signup'
  :explicitMode==='forgot'||hasAuthErrorParams(location.search||'',location.hash||'')?'signin':null;
 return <div className="cr-overlay">
  <section className="cr-booking-dialog cr-auth-dialog" ref={ref as React.RefObject<HTMLDivElement>} role="dialog" aria-modal="true" aria-label="Customer account">
   <header className="cr-dialog-header"><h2>Your Customer Account</h2><button className="cr-icon" aria-label="Close sign in" onClick={close}><X size={16}/></button></header>
   <div className="cr-dialog-content"><CustomerEmailSignIn initialAccountForm={accountForm}/></div>
  </section>
 </div>;
}

function GoogleCustomerProfileCompletion({account,initialName,initialBirthDate,initialWhatsApp}:{account:ReturnType<typeof useCustomerProfile>;initialName:string;initialBirthDate:string;initialWhatsApp:string}){
 const [name,setName]=useState(initialName);
 const [birthDate,setBirthDate]=useState(initialBirthDate);
 const [whatsapp,setWhatsApp]=useState(whatsappNational(initialWhatsApp));
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const save=async(event:React.FormEvent<HTMLFormElement>)=>{
  event.preventDefault();setError('');
  if(name.trim().length<2){setError('Enter your full name.');return;}
  if(!birthDate||!validCustomerBirthDate(birthDate)){setError('Enter a valid date of birth from 1900 through today.');return;}
  if(!whatsapp||!validCustomerWhatsApp(whatsapp)){setError('Enter a valid 10-digit WhatsApp number.');return;}
  const wa=customerWhatsApp(whatsapp)||'';setBusy(true);
  try{await account.saveDetails(name.trim(),account.profile.phone||wa,wa,birthDate);await account.reload();clearGoogleOAuthIntent();}
  catch(cause){setError(message(cause));}
  finally{setBusy(false);}
 };
 return <div className="cr-app cr-zip-ui"><main className="cr-main" style={{maxWidth:560,margin:'0 auto',padding:'32px 20px'}}><p className="text-xs font-bold tracking-widest text-violet-700 mb-2">NEXORA CUSTOMER ACCOUNT</p><h1 className="text-3xl font-bold mb-2">One last step</h1><p className="mb-6 text-slate-600">Complete your Google sign-up profile. These details are used for customer account and rewards features.</p><form onSubmit={event=>void save(event)} className="space-y-4 rounded-2xl bg-white p-5 shadow-sm"><label className="block text-sm font-semibold">Full name<input required minLength={2} maxLength={150} autoComplete="name" value={name} onChange={event=>setName(event.target.value)} style={{display:'block',width:'100%',marginTop:6,border:'1px solid #cbd5e1',borderRadius:12,padding:12}}/></label><label className="block text-sm font-semibold">Date of birth<input required type="date" min="1900-01-01" max={customerToday()} autoComplete="bday" value={birthDate} onChange={event=>setBirthDate(event.target.value)} style={{display:'block',width:'100%',marginTop:6,border:'1px solid #cbd5e1',borderRadius:12,padding:12}}/></label><label className="block text-sm font-semibold">WhatsApp number<div style={{display:'flex',gap:8,marginTop:6,alignItems:'center'}}><span style={{border:'1px solid #cbd5e1',borderRadius:12,padding:12,background:'#f8fafc'}}>+91</span><input required inputMode="numeric" autoComplete="tel-national" placeholder="10-digit WhatsApp number" value={whatsapp} onChange={event=>setWhatsApp(whatsappNational(event.target.value))} style={{minWidth:0,flex:1,border:'1px solid #cbd5e1',borderRadius:12,padding:12}}/></div></label>{error&&<p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}<button type="submit" disabled={busy||account.busy} className="cr-primary" style={{width:'100%',padding:14,borderRadius:12,fontWeight:700,opacity:busy||account.busy?0.6:1}}>{busy||account.busy?'Saving…':'Save and continue'}</button></form></main></div>;
}
