import {UpdateNotificationSettings} from '../UpdateNotificationSettings';
import {SalonPolicyCards} from '../SalonPolicyCards';
import {customerToday,validCustomerBirthDate} from '../../lib/customerBirthDate';
import {customerWhatsApp,whatsappNational,validCustomerWhatsApp} from '../../lib/customerWhatsApp';
import {CustomerMarketingPreferences} from '../CustomerMarketingPreferences';
import {bookingReceipt,downloadBookingFile} from './bookingExports';
import React,{useEffect,useRef,useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import {ArrowLeft,Camera,ChevronRight,CalendarDays,MapPin,Heart,Sparkles,Gift,Settings,ShieldCheck,HelpCircle,FileText,LogOut,Pencil,Phone,Navigation,Trash2,Plus,Mail,Sun,Moon,ExternalLink} from 'lucide-react';
import {supabase} from '../../lib/supabase';
import {useCustomerProfile} from './useCustomerProfile';
import {normalizeIndianPhone} from '../../lib/customerIdentity';
import {Salon,Booking,message,findSalonForBooking} from './model';
import {CustomerAvatar,Notice,Empty} from './Parts';
type Address={id:string;label:string;address_line:string;city:string;postal_code:string};
type ProfileAccount=ReturnType<typeof useCustomerProfile>;
type Page='menu'|'edit'|'addresses'|'settings'|'support'|'privacy';
export function CustomerProfilePage({session,account,points,salons,bookings=[],navigate,signIn,chooseAddress,install}:{key?:React.Key;session:Session|null;account:ProfileAccount;points:number;salons:Salon[];bookings?:Booking[];navigate:(tab:'bookings'|'favorites'|'rewards')=>void;signIn:()=>void;chooseAddress:(city:string)=>void;install:React.ReactNode}){
 const [page,setPage]=useState<Page>('menu'),[notice,setNotice]=useState('');
 // Ownership is resolved for the signed-in user only. The public catalogue no
 // longer carries owner_id, and `authenticated` keeps its direct table read,
 // so this check works without republishing anyone's UUID to anon readers.
 const [ownsSalon,setOwnsSalon]=useState(false);
 useEffect(()=>{
  let active=true;
  if(!session?.user.id){setOwnsSalon(false);return;}
  void supabase.from('studioflow_websites').select('slug').eq('owner_id',session.user.id).limit(1)
   .then(({data,error})=>{if(active&&!error)setOwnsSalon(Array.isArray(data)&&data.length>0)});
  return()=>{active=false};
 },[session?.user.id]);const input=useRef<HTMLInputElement>(null);const name=account.profile.full_name||(typeof session?.user.user_metadata?.full_name==='string'?session.user.user_metadata.full_name:'')||'Guest User';
 useEffect(()=>{setPage('menu');setNotice('')},[session?.user.id]);
 const titles:Record<Page,string>={menu:'My Profile',edit:'Edit Profile',addresses:'Saved Addresses',settings:'Preferences & Settings',support:'Help & Support',privacy:'Privacy & Booking Policies'};
 const open=(p:Page)=>{setNotice('');if((p==='edit'||p==='addresses')&&!session){signIn();return;}setPage(p);window.scrollTo(0,0)};
 async function upload(file?:File){if(!file)return;setNotice('');try{await account.uploadPhoto(file);setNotice('Profile photo saved. Your Home and Profile icons have been updated.')}catch(e){setNotice(message(e))}}
 const row=(title:string,Icon:any,action:()=>void,color='')=><button className="cr-profile-menu-row" onClick={action}><Icon size={16} className={color}/><span>{title}</span><ChevronRight size={15}/></button>;
 const completedBookings=bookings.filter(b=>b.status==='completed');
 if(session&&!account.loaded)return <p role="status">Loading your profile…</p>;
 if(session&&account.failed)return <section role="alert"><p>{account.error||'Your profile could not load.'}</p><button className="cr-outline" onClick={()=>void account.reload()}>Retry profile loading</button><button className="cr-outline" onClick={()=>void supabase.auth.signOut()}>Log Out</button></section>;

 return <div className="cr-profile-page">{page!=='menu'&&<header className="cr-profile-page-title"><button className="cr-icon" aria-label="Back to profile" onClick={()=>setPage('menu')}><ArrowLeft size={18}/></button><h1>{titles[page]}</h1></header>}
 {account.missing&&<Notice>No customer profile was found. Edit your profile to complete your account details.</Notice>}{notice&&<Notice>{notice}</Notice>}{account.error&&<Notice>{account.error}<button className="cr-text-button" onClick={()=>void account.reload()}> Retry</button></Notice>}
 {page==='menu'?<><div className="cr-zip-page-title"><h1>Customer Account & Settings</h1><p>Manage your personal details, saved addresses and preferences</p></div><section className="cr-profile-identity"><div className="cr-profile-photo-wrap"><CustomerAvatar src={account.photoUrl} name={name} className="cr-profile-avatar"/><button className="cr-profile-camera" aria-label="Upload profile photo" disabled={account.busy} onClick={()=>session?input.current?.click():signIn()}><Camera size={14}/></button><input ref={input} className="cr-upload-input" type="file" accept="image/jpeg,image/png,image/webp" disabled={account.busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void upload(file)}}/></div><div><h1>{session?name:'Guest User'}</h1><p>{session?session.user.email:'Browse Mode'}</p>{session&&<div className="cr-reference-profile-meta"><span><Phone size={12}/>{account.profile.verified_phone_e164||account.profile.phone||'Add your phone number'}</span><span><Sparkles size={12}/>{points} Nexora Coins</span></div>}{session&&<button className="cr-text-button cr-purple" onClick={()=>open('edit')}><Pencil size={11}/>Edit profile</button>}</div>{account.busy&&<small role="status">Saving…</small>}</section>
 {!session&&<button className="cr-primary cr-wide cr-profile-signin" onClick={signIn}>Sign in / Create customer account</button>}
 <section className="cr-profile-group"><h2>LOYALTY & REWARDS</h2>
 <div className="cr-zip-coin-card">
   <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'8px'}}>
     <span style={{fontWeight:600,display:'flex',alignItems:'center',gap:'6px'}}><Sparkles size={16}/> Loyalty Points Balance</span>
     <span style={{fontSize:'1.25rem',fontWeight:700}}>{points} pts</span>
   </div>
   <p>You have completed <b>{completedBookings.length} salon visits</b> and earned loyalty points from your bookings.</p>
   <button className="cr-outline cr-tiny" style={{background:'rgba(255,255,255,0.2)',color:'#fff',borderColor:'rgba(255,255,255,0.4)',border:'1px solid rgba(255,255,255,0.4)',borderRadius:'8px',padding:'6px 12px',cursor:'pointer'}} onClick={()=>navigate('rewards')}>View Rewards & Redeem →</button>
 </div>
 {row('Booking History',CalendarDays,()=>navigate('bookings'),'cr-purple')}{row('Saved Addresses',MapPin,()=>open('addresses'),'cr-purple')}{row('Favourite Salons',Heart,()=>navigate('favorites'),'cr-red')}{row(`Loyalty & Points (${points} pts)`,Sparkles,()=>navigate('rewards'),'cr-orange')}{row('Refer & Earn',Gift,()=>navigate('rewards'),'cr-teal')}</section>
 <section className="cr-profile-group cr-reference-profile-payments"><h2>PAYMENT & RECEIPTS HISTORY</h2>{!session?<p className="cr-muted">Sign in to see your appointment receipts.</p>:!bookings.length?<p className="cr-muted">Your booking receipts will appear here.</p>:bookings.slice(0,5).map(b=>{const salon=findSalonForBooking(salons,b);return <article key={b.id}><div><h3>{salon?.content?.profile?.businessName||'Salon appointment'}</h3><p>{b.payload?.date} · {b.payload?.demo?'₹0 demo':`Recorded paid: ₹${Number(b.payload?.amountPaid||0).toFixed(2)}`}</p><small>{b.id.slice(0,8).toUpperCase()} · {b.status}</small></div><button className="cr-outline cr-tiny" onClick={()=>downloadBookingFile(bookingReceipt(b,salon),'nexora-'+b.id.slice(0,8)+'-receipt.txt','text/plain;charset=utf-8')}>Download Receipt</button></article>})}</section><section className="cr-profile-group"><h2>PREFERENCES & CONTROLS</h2>{row('Notifications, Language & Settings',Settings,()=>open('settings'))}{ownsSalon&&<a className="cr-profile-menu-row cr-owner-workspace" href="/"><ShieldCheck size={16}/><span>My Salon Dashboard & Monitoring</span><ExternalLink size={14}/></a>}</section>
 {session&&<CustomerMarketingPreferences key={session.user.id} uid={session.user.id}/>}
 <section className="cr-profile-group"><h2>SUPPORT & LEGAL</h2>{row('Help & Support',HelpCircle,()=>open('support'))}{row('Terms of Service & Privacy',FileText,()=>open('privacy'))}</section>
 <div className="cr-profile-install">{install}</div>{session&&<button className="cr-profile-logout" disabled={account.busy} onClick={()=>void supabase.auth.signOut().then(({error})=>{if(error)setNotice(message(error))})}><LogOut size={15}/>Log Out</button>}<p className="cr-profile-version">Nexora · Customer App v1.1</p></>:
 page==='edit'?session?!account.loaded?<p role="status">Loading profile…</p>:<ProfileEditor session={session} account={account} saved={()=>{setPage('menu');setNotice('Profile details saved.')}}/>:<Empty action="Sign in" onAction={signIn}>Sign in to edit your profile.</Empty>:
 page==='addresses'?session?<SavedAddresses uid={session.user.id} choose={chooseAddress}/>:<Empty action="Sign in" onAction={signIn}>Sign in to manage saved addresses.</Empty>:
 page==='settings'?<><UpdateNotificationSettings/>{session&&<section className="cr-panel"><h2>Booking notifications</h2><label className="cr-setting-row"><span>Booking updates & reminders</span><input type="checkbox" aria-label="Booking notifications" checked={account.preferences.notifications_enabled!==false} disabled={account.busy||!account.loaded} onChange={e=>void account.savePreferences({...account.preferences,notifications_enabled:e.target.checked}).then(()=>setNotice('Notification preference saved.')).catch(e=>setNotice(message(e)))}/></label><p className="cr-muted">Controls future booking push notifications. Delivery also needs a registered device with notifications allowed. Background booking push delivery is not enabled yet. App update notifications are controlled separately above.</p></section>}{session&&<CustomerMarketingPreferences key={session.user.id} uid={session.user.id}/>}<section className="cr-panel"><h2>Appearance</h2><p>Choose your app theme. Signed-in preferences stay with your account.</p><label className="cr-setting-row"><span>{account.preferences.theme==='dark'?<Moon size={16}/>:<Sun size={16}/>}Dark Mode</span><input type="checkbox" aria-label="Dark mode" checked={account.preferences.theme==='dark'} disabled={account.busy} onChange={e=>void account.savePreferences({...account.preferences,theme:e.target.checked?'dark':'light'}).catch(e=>setNotice(message(e)))}/></label></section><section className="cr-panel cr-form"><label>Navigation language<select value={account.preferences.language} disabled={account.busy} onChange={e=>void account.savePreferences({...account.preferences,language:e.target.value as 'en'|'hi'}).catch(e=>setNotice(message(e)))}><option value="en">English</option><option value="hi">हिन्दी</option></select></label><p className="cr-muted">Applies to the app greeting and bottom navigation. Salon service names remain as published.</p></section><section className="cr-panel"><h3>Account security</h3>{session && <a className="cr-outline" href="/login?security=1&amp;from=customer">Manage two-step verification</a>}<p>To reset your password, log out and choose Forgot password on the sign-in screen. Passwords are never displayed or sent over WhatsApp.</p></section></>:
 page==='support'?<><section className="cr-panel"><h2>How can we help?</h2><details><summary>Find or change a booking</summary><p>Open My Bookings to view appointment details, choose a new available slot or cancel under the salon’s policy.</p><button className="cr-text-button cr-purple" onClick={()=>navigate('bookings')}>Open My Bookings →</button></details><details><summary>Payment made but booking is pending</summary><p>Open the appointment’s payment screen and recheck payment status. Confirmation follows server verification. Contact your salon with the booking ID if it remains pending.</p></details><details><summary>Profile photo is not showing</summary><p>Upload a JPEG, PNG or WebP photograph up to 10 MB. Nexora optimizes it before saving privately. Keep an internet connection while uploading.</p><button className="cr-text-button cr-purple" onClick={()=>void account.reload()}>Refresh profile photo →</button></details></section><section className="cr-panel"><h3>Contact your salon</h3><p>For appointment, service and cancellation questions, contact the published salon directly.</p>{salons.filter(s=>s.content.profile.phone).map(s=><div className="cr-support-salon" key={s.slug}><span>{s.content.profile.businessName}</span><a className="cr-outline cr-tiny" href={'tel:'+String(s.content.profile.phone).replace(/[^\d+]/g,'')}><Phone size={12}/>Call salon</a></div>)}</section></>:
 <><section className="cr-panel"><h2>Your profile & privacy</h2><p>Your name, phone number, saved addresses, preferences and appointments are stored in the shared Supabase database. Access to customer records is restricted to the signed-in account; salon owners can access appointments at their own salon.</p><p>Profile photographs are saved in private storage and displayed with temporary authorized links. Your profile photo is not added to a public photo gallery.</p><p>Booking and payment require an internet connection. This web app does not enable optional analytics or crash reporting.</p></section><section className="cr-panel"><h2>Booking terms & salon policies</h2><p>Services, prices, appointment availability, cancellation and refund rules are provided by the selected salon. Review them before confirming a booking. Online checkout confirms an eligible appointment after verified payment; pay at venue is available only where offered.</p>{salons.map(s=><details key={s.slug}><summary>{s.content.profile.businessName}</summary><SalonPolicyCards policies={s.content.policies} hours={s.content.profile.bookingRules?.cancellationWindow}/><a className="cr-text-button cr-purple" href={'/?app=1&site='+encodeURIComponent(s.slug)}>View salon & policies →</a></details>)}</section></>}
 </div>
}
function ProfileEditor({session,account,saved}:{session:Session;account:ProfileAccount;saved:()=>void}){
 const [name,setName]=useState(account.profile.full_name||(typeof session.user.user_metadata?.full_name==='string'?session.user.user_metadata.full_name:'')),[phone,setPhone]=useState(account.profile.phone||''),[whatsapp,setWhatsapp]=useState(whatsappNational(account.profile.whatsapp_number||'')),[birthDate,setBirthDate]=useState(account.profile.date_of_birth||''),[error,setError]=useState('');
 async function submit(e:React.FormEvent){e.preventDefault();setError('');if(!whatsapp||!validCustomerWhatsApp(whatsapp)){setError('Enter a valid 10-digit WhatsApp number.');return}if(!birthDate||!validCustomerBirthDate(birthDate)){setError('Enter a valid date of birth.');return}try{await account.saveDetails(name,phone,customerWhatsApp(whatsapp)!,birthDate);saved()}catch(e){setError(message(e))}}
 return <><CustomerPhoneSignIn session={session} account={account}/><form className="cr-panel cr-form" onSubmit={submit}><fieldset disabled={account.busy||!account.loaded} className="cr-form"><label>Full name<input required minLength={2} maxLength={150} value={name} onChange={e=>setName(e.target.value)} autoComplete="name"/></label><label>Contact phone number<input value={phone} onChange={e=>setPhone(e.target.value)} maxLength={30} inputMode="tel" autoComplete="tel"/></label><label>WhatsApp number<div className="cr-whatsapp-input"><span>+91</span><input aria-label="WhatsApp number" required pattern="[1-9][0-9]{9}" maxLength={10} value={whatsapp} onChange={e=>setWhatsapp(e.target.value.replace(/\\D/g,''))} inputMode="tel" autoComplete="tel-national"/></div></label><label>Date of birth<input type="date" required min="1900-01-01" max={customerToday()} value={birthDate} onChange={e=>setBirthDate(e.target.value)} autoComplete="bday"/></label><label>Email<input value={session.user.email||''} readOnly type="email"/></label><p className="cr-muted">Your email is managed securely through sign-in. WhatsApp marketing permission can be changed separately for each salon.</p>{error&&<Notice>{error}</Notice>}<button className="cr-primary cr-wide">{account.busy?'Saving…':'Save profile'}</button></fieldset></form></>
}

function CustomerPhoneSignIn({session,account}:{session:Session;account:ProfileAccount}){
 const confirmedPhone=session.user.phone_confirmed_at?session.user.phone||'':'';
 const [phone,setPhone]=useState(confirmedPhone||account.profile.verified_phone_e164||'');
 const [pendingPhone,setPendingPhone]=useState('');
 const [code,setCode]=useState('');
 const [verifying,setVerifying]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 useEffect(()=>{if(confirmedPhone)setPhone(confirmedPhone);},[session.user.id,confirmedPhone]);
 async function requestVerification(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;setError('');setNotice('');
  let normalized:string;try{normalized=normalizeIndianPhone(phone)}catch(cause){setError(message(cause));return;}
  if(session.user.phone_confirmed_at&&session.user.phone===normalized){setNotice('This phone number is already verified for sign-in.');return;}
  setBusy(true);
  try{
   const result=await supabase.auth.updateUser({phone:normalized});
   if(result.error){
    const text=result.error.message||'';
    if(/already|duplicate|unique/i.test(text))throw new Error('This phone number is already linked to another Nexora account. Sign in to that account; accounts are never merged automatically.');
    throw new Error('Could not start phone verification. Confirm that phone authentication and an SMS provider are enabled, then try again.');
   }
   setPendingPhone(normalized);setCode('');setVerifying(true);
   setNotice('A six-digit verification code was requested. Enter the newest code below.');
  }catch(cause){setError(message(cause));}
  finally{setBusy(false);}
 }
 async function verifyPhone(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy||code.length!==6)return;setBusy(true);setError('');setNotice('');
  try{
   const result=await supabase.auth.verifyOtp({phone:pendingPhone,token:code,type:'phone_change'});
   if(result.error)throw result.error;
   setVerifying(false);setCode('');setPhone(pendingPhone);setPendingPhone('');
   await account.reload();
   window.dispatchEvent(new Event('nexora-customer-profile-updated'));
   setNotice('Phone verified. You can now sign in to this same account with this number.');
  }catch(cause){setError(message(cause));}
  finally{setBusy(false);}
 }
 return <section className="cr-panel cr-phone-identity">
  <div className="cr-row"><h2>Phone sign-in</h2>{confirmedPhone?<span className="cr-phone-verified">Verified</span>:<span className="cr-phone-unverified">Not verified</span>}</div>
  <p>Verify a mobile number once to enable phone OTP sign-in to this existing account. Your email, bookings and loyalty balance stay on the same user ID.</p>
  {account.profile.phone_identity_status==='ambiguous'&&<Notice>Your saved contact number appears on multiple legacy customer profiles. It will not be used to identify an account until you verify a number here. No customer records were merged.</Notice>}
  {error&&<Notice>{error}</Notice>}{notice&&<p role="status" className="cr-phone-identity-notice">{notice}</p>}
  {verifying?<form className="cr-form" onSubmit={verifyPhone}><label>Code sent to {pendingPhone}<input value={code} onChange={e=>setCode(e.target.value.replace(/\\D/g,'').slice(0,6))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required disabled={busy}/></label><div className="cr-row"><button type="button" className="cr-outline" disabled={busy} onClick={()=>{setVerifying(false);setCode('');setPendingPhone('');}}>Change number</button><button className="cr-primary" disabled={busy||code.length!==6}>{busy?'Verifying…':'Verify phone'}</button></div></form>:<form className="cr-form" onSubmit={requestVerification}><label>Mobile number<input value={phone} onChange={e=>setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="+91 98765 43210" maxLength={18} required disabled={busy}/></label><button className="cr-primary" disabled={busy||!phone.trim()}>{busy?'Sending code…':confirmedPhone?'Change verified phone':'Verify phone for sign-in'}</button></form>}
 </section>;
}

function SavedAddresses({uid,choose}:{uid:string;choose:(city:string)=>void}){const [addresses,setAddresses]=useState<Address[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[editing,setEditing]=useState<string|null>(null),[label,setLabel]=useState('Home'),[line,setLine]=useState(''),[city,setCity]=useState(''),[postal,setPostal]=useState(''),[deleting,setDeleting]=useState('');async function load(){setLoading(true);const {data,error}=await supabase.from('studioflow_customer_addresses').select('id,label,address_line,city,postal_code').eq('customer_id',uid).order('created_at',{ascending:false}).limit(100);setLoading(false);if(error)setError(message(error));else setAddresses(data||[])}useEffect(()=>{void load()},[uid]);function edit(a?:Address){setEditing(a?.id||'new');setLabel(a?.label||'Home');setLine(a?.address_line||'');setCity(a?.city||'');setPostal(a?.postal_code||'');setError('')}
 async function save(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');const {error}=await supabase.from('studioflow_customer_addresses').upsert({id:editing==='new'?crypto.randomUUID():editing,customer_id:uid,label:label.trim(),address_line:line.trim(),city:city.trim(),postal_code:postal.trim(),updated_at:new Date().toISOString()},{onConflict:'id'});setBusy(false);if(error)setError(message(error));else {setEditing(null);await load()}}
 async function remove(id:string){setBusy(true);const {error}=await supabase.from('studioflow_customer_addresses').delete().eq('customer_id',uid).eq('id',id);setBusy(false);setDeleting('');if(error)setError(message(error));else await load()}
 return <>{error&&<Notice>{error}</Notice>}{editing?<form className="cr-panel cr-form" onSubmit={save}><fieldset><legend>{editing==='new'?'Add address':'Edit address'}</legend><label>Label<input required maxLength={40} value={label} onChange={e=>setLabel(e.target.value)} placeholder="Home / Work"/></label><label>Full address<textarea required minLength={5} maxLength={500} value={line} onChange={e=>setLine(e.target.value)} autoComplete="street-address"/></label><label>City<input required minLength={2} maxLength={100} value={city} onChange={e=>setCity(e.target.value)} autoComplete="address-level2"/></label><label>Postal code<input maxLength={12} value={postal} onChange={e=>setPostal(e.target.value)} autoComplete="postal-code"/></label><div className="cr-row"><button type="button" className="cr-outline" disabled={busy} onClick={()=>setEditing(null)}>Cancel</button><button className="cr-primary" disabled={busy}>{busy?'Saving…':'Save address'}</button></div></fieldset></form>:<button className="cr-primary cr-wide" onClick={()=>edit()}><Plus size={15}/>Add new address</button>}{loading?<p role="status" className="cr-muted">Loading your addresses…</p>:!addresses.length&&!editing?<Empty>No saved addresses yet. Add Home or Work to find salons by city faster.</Empty>:addresses.map(a=><section className="cr-panel" key={a.id}><div className="cr-row"><h3><MapPin size={13}/> {a.label}</h3><div><button className="cr-icon" aria-label={`Edit ${a.label} address`} disabled={busy} onClick={()=>edit(a)}><Pencil size={13}/></button><button className="cr-icon" aria-label={`Delete ${a.label} address`} disabled={busy} onClick={()=>setDeleting(a.id)}><Trash2 size={13}/></button></div></div><p>{a.address_line}<br/>{a.city} {a.postal_code}</p><button className="cr-text-button cr-purple" onClick={()=>choose(a.city)}><Navigation size={12}/> Find salons in this city</button>{deleting===a.id&&<div className="cr-cancel-confirm"><p>Delete this saved address?</p><button className="cr-cancel" disabled={busy} onClick={()=>void remove(a.id)}>Delete address</button><button className="cr-text-button" disabled={busy} onClick={()=>setDeleting('')}>Keep address</button></div>}</section>)}</>}
