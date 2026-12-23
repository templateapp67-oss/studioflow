import PeekRating,{REVIEW_RATING_LABELS} from './PeekRating';
import {tenClientExperiences} from '../lib/demoWebsiteContent';
import {filterAureliaReviews} from '../lib/aureliaReviewDisplay';
import type {BusinessTypeId} from '../types';
import {ReviewCarousel} from './ReviewCarousel';
import {uploadReviewPhoto} from '../lib/reviewPhoto';
import {reviewTemplates} from '../lib/reviewTemplates';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Camera,Quote,Star,X} from 'lucide-react';
import type {Testimonial} from '../templateData';
import {supabase} from '../lib/supabase';
import {filterSalonReviews,RATING_FILTER_OPTIONS,RECENCY_FILTER_OPTIONS,RECENCY_SORT_OPTIONS,type RatingFilterValue,type RecencyFilterValue,type RecencySortValue} from '../lib/reviewFilters';
export interface CustomerReview {id:string;name:string;rating:number;comment:string;serviceName:string;imageUrl?:string;avatarUrl?:string;customerPhotoUrl?:string;photoUrl?:string;location?:string;city?:string;date:string;verified:boolean;isMine?:boolean;isOwnerReview?:boolean;isDemo?:boolean;}
type Props={authenticOnly?:boolean;businessType?:BusinessTypeId;slug:string;fallbackReviews:Testimonial[];signedIn?:boolean;onLogin:()=>void;services:string[];templateName?:string;location?:string};
export function CustomerReviewPanel({authenticOnly=false,businessType='hair_salon',slug,fallbackReviews,signedIn,onLogin,services,templateName}:Props){
 const [reviews,setReviews]=useState<CustomerReview[]>([]),[own,setOwn]=useState<CustomerReview|null>(null),[canReview,setCanReview]=useState(false),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [name,setName]=useState(''),[rating,setRating]=useState(5),[comment,setComment]=useState(''),[service,setService]=useState(''),[image,setImage]=useState('');
 const [ratingFilter,setRatingFilter]=useState<RatingFilterValue>('all');
 const [recencyFilter,setRecencyFilter]=useState<RecencyFilterValue>('all');
 const [recencySort,setRecencySort]=useState<RecencySortValue>('newest');
 const [selectedTemplate,setSelectedTemplate]=useState<string|null>(null);const reviewInput=useRef<HTMLTextAreaElement>(null);const reviewPanelAnchor=useRef<HTMLDivElement|null>(null);
 const reviewDataLoaded=useRef(false);const reviewFetchInFlight=useRef<{slug:string;promise:Promise<any>}|null>(null);const componentActive=useRef(true);const currentSlug=useRef(slug);currentSlug.current=slug;
 const templates=reviewTemplates(service);
 const changeService=(next:string)=>{if(selectedTemplate){const draft=reviewTemplates(next).find(t=>t.id===selectedTemplate);if(draft)setComment(draft.text);else{setComment('');setSelectedTemplate(null);}}setService(next);};
 const chooseTemplate=(id:string)=>{const draft=templates.find(t=>t.id===id);if(draft){setSelectedTemplate(id);setComment(draft.text);}};
 const writeOwn=()=>{if(selectedTemplate)setComment('');setSelectedTemplate(null);reviewInput.current?.focus();};
 const accept=useCallback((data:any)=>{reviewDataLoaded.current=true;setReviews(data?.reviews||[]);setOwn(data?.ownReview||null);setCanReview(!!data?.canReview);},[]);
 useEffect(()=>{componentActive.current=true;return()=>{componentActive.current=false;};},[]);
 const refresh=useCallback(async()=>{
  if(!slug)return null;
  if(reviewFetchInFlight.current?.slug===slug)return reviewFetchInFlight.current.promise;
  const request=(async()=>{
   setLoading(true);
   try{
    const result=await supabase.rpc('studioflow_list_reviews',{p_slug:slug});
    if(!componentActive.current||currentSlug.current!==slug)return null;
    if(result.error){setError('Could not load customer reviews. Please try again.');return null;}
    accept(result.data);setError('');return result.data;
   }catch{
    if(componentActive.current&&currentSlug.current===slug)setError('Could not load customer reviews. Please try again.');
    return null;
   }finally{
    if(componentActive.current&&currentSlug.current===slug)setLoading(false);
   }
  })();
  reviewFetchInFlight.current={slug,promise:request};
  try{return await request;}
  finally{if(reviewFetchInFlight.current?.promise===request)reviewFetchInFlight.current=null;}
 },[slug,accept]);
 useEffect(()=>{
  if(!slug)return;
  let active=true,started=false;
  let observer:IntersectionObserver|undefined;
  let fallbackTimer:ReturnType<typeof setTimeout>|undefined;
  let pollTimer:ReturnType<typeof setInterval>|undefined;
  reviewDataLoaded.current=false;
  const refreshIfActive=()=>{if(active)void refresh();};
  const focus=()=>{if(started&&!document.hidden)refreshIfActive();};
  const start=()=>{
   if(!active||started)return;
   started=true;
   if(!reviewDataLoaded.current)refreshIfActive();
   window.addEventListener('focus',focus);
   pollTimer=setInterval(()=>{if(!document.hidden)refreshIfActive();},60000);
  };
  const anchor=reviewPanelAnchor.current?.closest('section')||reviewPanelAnchor.current;
  if(anchor&&'IntersectionObserver' in window){
   observer=new IntersectionObserver(entries=>{
    if(entries.some(entry=>entry.isIntersecting)){observer?.disconnect();start();}
   },{rootMargin:'350px 0px'});
   observer.observe(anchor);
  }else{
   fallbackTimer=setTimeout(start,1200);
  }
  return()=>{
   active=false;
   observer?.disconnect();
   if(fallbackTimer)clearTimeout(fallbackTimer);
   if(pollTimer)clearInterval(pollTimer);
   window.removeEventListener('focus',focus);
  };
 },[slug,signedIn,refresh]);
 useEffect(()=>{if(!open)return;const previous=document.activeElement as HTMLElement|null;const dialog=document.querySelector<HTMLElement>('[aria-label="Write a customer review"]');const keyboard=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy)setOpen(false);if(e.key==='Tab'&&dialog){const fields=Array.from(dialog.querySelectorAll<HTMLElement>('input:not(:disabled),select:not(:disabled),textarea:not(:disabled),button:not(:disabled)'));const first=fields[0],last=fields.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}};document.addEventListener('keydown',keyboard);return()=>{document.removeEventListener('keydown',keyboard);previous?.focus();};},[open,busy]);
 const start=async()=>{setError('');setNotice('');if(!signedIn){onLogin();return;}if(!slug){setError('Publish the salon website before collecting reviews.');return;}let eligible=canReview,existing=own;if(!reviewDataLoaded.current){const data=await refresh();if(!data)return;eligible=!!data.canReview;existing=data.ownReview||null;}if(!eligible){setError('Complete an appointment at this salon before submitting a review.');return;}setSelectedTemplate(null);setName(existing?.name||'');setRating(existing?.rating||5);setComment(existing?.comment||'');setService(existing?.serviceName||'');setImage(existing?.imageUrl||'');setOpen(true);};
 const upload=async(file?:File)=>{if(!file)return;setBusy(true);setError('');try{setImage(await uploadReviewPhoto(file));}catch(e){setError(e instanceof Error?e.message:'Photo upload failed.');}finally{setBusy(false);}};
 const submit=async(e:React.FormEvent)=>{e.preventDefault();if(!canReview||busy)return;if(name.trim().length<2||comment.trim().length<10){setError('Enter your name and a review of at least 10 characters.');return;}setBusy(true);setError('');try{const result=await supabase.rpc('studioflow_submit_review',{p_slug:slug,p_name:name.trim(),p_rating:rating,p_comment:comment.trim(),p_service_name:service,p_image_url:image||null});if(result.error)throw result.error;accept(result.data);setOpen(false);setNotice('Thank you! Your review is now visible on this salon website.');}catch(e){setError(e instanceof Error?e.message:(e as any)?.message||'Review could not save. Please try again.');}finally{setBusy(false);}};
 const isRoopMahal=businessType==='beauty_parlour';
 const isPinkyNails=businessType==='nail_studio';
 const isAurelia=businessType==='aurelia_beauty_parlour';
 const [brokenMedia,setBrokenMedia]=useState<string[]>([]);
 const markBroken=(url?:string)=>{if(url)setBrokenMedia(prev=>prev.includes(url)?prev:[...prev,url]);};
 const rawCombined=[...reviews.map(r=>({...r,isCustomer:true})),...fallbackReviews];
 const dedupedActual=isAurelia
  ? filterAureliaReviews(rawCombined)
  : (()=>{
   const seenIds=new Set<string>(),seenComments=new Set<string>();
   return rawCombined.filter(item=>{
    const commentText=typeof item?.comment==='string'?item.comment.trim():'';
    if((isRoopMahal||isPinkyNails)&&!commentText)return false;
    const key=commentText.toLowerCase();
    if((item.id&&seenIds.has(item.id))||(key&&seenComments.has(key)))return false;
    if(item.id)seenIds.add(item.id);
    if(key)seenComments.add(key);
    return true;
   });
  })();
 const allCards=isAurelia
  ? dedupedActual
  : authenticOnly?dedupedActual.filter(r=>!(r as { isDemo?: boolean }).isDemo):(isRoopMahal||isPinkyNails)?dedupedActual:tenClientExperiences(businessType,rawCombined);
 const cards=filterSalonReviews(allCards,{rating:ratingFilter,recency:recencyFilter,sort:recencySort});
 const aureliaReviewCards=isAurelia&&cards.length>0?<div className="sf-aurelia-reviews-grid">{cards.map(r=>{const name=(r.name||'Guest').trim()||'Guest';const reviewDetails=r as CustomerReview;const avatar=(reviewDetails.avatarUrl||reviewDetails.customerPhotoUrl||reviewDetails.photoUrl||'').trim();const showAvatar=Boolean(avatar)&&!brokenMedia.includes(avatar);const serviceName=(r.serviceName||'').trim()||'Studio experience';const city=(reviewDetails.location||reviewDetails.city||'').trim()||'Location not shared';const safeRating=typeof r.rating==='number'&&Number.isFinite(r.rating)?Math.max(1,Math.min(5,Math.round(r.rating))):5;const cardTemplateName=(templateName||'NEXORA Aurelia Beauty Parlour').trim();return <article key={r.id} className="sf-aurelia-review-card"><div className="sf-aurelia-review-stars" role="img" aria-label={`${safeRating} out of 5 stars`}>{[1,2,3,4,5].map(star=><Star key={star} size={15} fill={star<=safeRating?'currentColor':'none'}/>)}</div><blockquote>“{r.comment.trim()}”</blockquote><div className="sf-aurelia-review-details">{showAvatar?<img className="sf-aurelia-review-avatar" src={avatar} alt={`${name} profile`} loading="lazy" onError={()=>markBroken(avatar)}/>:<span className="sf-aurelia-review-avatar sf-aurelia-review-initial" aria-label={`${name} profile`}>{name.charAt(0).toUpperCase()}</span>}<div className="sf-aurelia-review-byline"><strong>{name}</strong><div className="sf-aurelia-review-tags"><span>Booked: {serviceName}</span><span>{city}</span><span className="sf-aurelia-template-tag">Template: {cardTemplateName}</span></div></div></div></article>;})}</div>:null;
 return <><div ref={reviewPanelAnchor} className="sf-review-actions"><p>{isRoopMahal?'Share your experience with Roop Mahal.':isPinkyNails?'Share your experience with Pinky Nails Studio.':isAurelia?'Share your experience with '+(templateName||'NEXORA Aurelia Beauty Parlour')+'.':'Share your experience with this studio.'}</p><button className="sf-button sf-button-small" disabled={loading||(!slug&&!!signedIn)} onClick={start}>{own?'Edit my review':'Write a review'}<Star size={14}/></button></div>{allCards.length>0&&<div className="sf-review-filters" role="group" aria-label="Filter salon reviews by rating and recency" style={{display:'flex',flexWrap:'wrap',gap:'8px',alignItems:'center',margin:'10px 0 14px',fontSize:'11px'}}><label style={{display:'inline-flex',alignItems:'center',gap:'4px'}}>Rating: <select aria-label="Filter website reviews by rating" value={String(ratingFilter)} onChange={e=>setRatingFilter(e.target.value as RatingFilterValue)} style={{padding:'3px 6px',borderRadius:'6px',border:'1px solid #cbd5e1',background:'#fff',fontSize:'11px'}}>{RATING_FILTER_OPTIONS.map(opt=><option key={String(opt.value)} value={String(opt.value)}>{opt.label}</option>)}</select></label><label style={{display:'inline-flex',alignItems:'center',gap:'4px'}}>Recency: <select aria-label="Filter website reviews by recency" value={String(recencyFilter)} onChange={e=>setRecencyFilter(e.target.value as RecencyFilterValue)} style={{padding:'3px 6px',borderRadius:'6px',border:'1px solid #cbd5e1',background:'#fff',fontSize:'11px'}}>{RECENCY_FILTER_OPTIONS.map(opt=><option key={String(opt.value)} value={String(opt.value)}>{opt.label}</option>)}</select></label><label style={{display:'inline-flex',alignItems:'center',gap:'4px'}}>Sort: <select aria-label="Sort website reviews" value={recencySort} onChange={e=>setRecencySort(e.target.value as RecencySortValue)} style={{padding:'3px 6px',borderRadius:'6px',border:'1px solid #cbd5e1',background:'#fff',fontSize:'11px'}}>{RECENCY_SORT_OPTIONS.map(opt=><option key={opt.value} value={opt.value}>{opt.label}</option>)}</select></label>{(ratingFilter!=='all'||recencyFilter!=='all')&&<button type="button" style={{background:'none',border:'none',color:'#d90072',cursor:'pointer',padding:'2px 4px',textDecoration:'underline',fontSize:'11px'}} onClick={()=>{setRatingFilter('all');setRecencyFilter('all');setRecencySort('newest');}}>Reset filters</button>}</div>}{notice&&<p className="sf-review-notice" role="status">{notice}</p>}{error&&!open&&<p className="sf-review-error" role="alert">{error}</p>}{isRoopMahal?(cards.length>0?<div className="sf-rm-reviews-grid">{cards.map(r=>{const mediaSrc=(r.imageUrl||(r as any).reviewImageUrl||'').trim();const showMedia=Boolean(mediaSrc)&&!brokenMedia.includes(mediaSrc);const avatarSrc=((r as any).avatarUrl||'').trim();const showAvatar=Boolean(avatarSrc)&&!brokenMedia.includes(avatarSrc);const authorName=r.name?.trim()||'';const validRating=typeof r.rating==='number'&&Number.isFinite(r.rating)&&r.rating>=1&&r.rating<=5;const metaParts=[r.serviceName?.trim(),(r as any).location?.trim(),r.date&&r.date!=='Demo'?r.date.trim():''].filter(Boolean);const showAuthorRow=Boolean(showAvatar||authorName||metaParts.length>0);return <article key={r.id} className="sf-review-card sf-rm-review-card"><div className="sf-rm-review-head"><span className="sf-rm-quote-badge" aria-hidden="true"><Quote size={17}/></span><div className="sf-rm-review-meta">{validRating&&<span className="sf-review-stars" aria-label={`${r.rating} out of 5 stars`}>{Array.from({length:Math.max(1,Math.min(5,Math.round(r.rating)))}).map((_,i)=><Star key={i} size={14} fill="currentColor"/>)}</span>}<span className="sf-category-label">{r.isDemo?'Demo testimonial':(r as any).isCustomer?((r as any).isOwnerReview?'Owner update':r.verified?'Verified visit':'Customer review'):(r.verified?'Verified client':'Client experience')}</span></div></div>{showMedia&&<a className="sf-review-media" href={mediaSrc} target="_blank" rel="noreferrer"><img className="sf-review-photo" src={mediaSrc} alt={authorName?`Photo shared with ${authorName}'s review`:'Customer review photo'} loading="lazy" width={400} height={300} onError={()=>markBroken(mediaSrc)}/></a>}<blockquote aria-label={authorName?`Review by ${authorName}`:'Customer review'}>“{r.comment.trim()}”</blockquote>{showAuthorRow&&<div className="sf-review-author">{showAvatar&&<img src={avatarSrc} alt="" loading="lazy" onError={()=>markBroken(avatarSrc)}/>}<div>{authorName&&<strong>{authorName}</strong>}{metaParts.length>0&&<small>{metaParts.join(' · ')}</small>}</div></div>}</article>;})}</div>:null):isPinkyNails?(cards.length>0?<div className="sf-pn-reviews-grid">{cards.map(r=>{const mediaSrc=(r.imageUrl||(r as any).reviewImageUrl||'').trim();const showMedia=Boolean(mediaSrc)&&!brokenMedia.includes(mediaSrc);const avatarSrc=((r as any).avatarUrl||'').trim();const showAvatar=Boolean(avatarSrc)&&!brokenMedia.includes(avatarSrc);const authorName=r.name?.trim()||'';const validRating=typeof r.rating==='number'&&Number.isFinite(r.rating)&&r.rating>=1&&r.rating<=5;const metaParts=[r.serviceName?.trim(),(r as any).location?.trim(),r.date&&r.date!=='Demo'?r.date.trim():''].filter(Boolean);const showAuthorRow=Boolean(showAvatar||authorName||metaParts.length>0);return <article key={r.id} className="sf-review-card sf-pn-review-card"><div className="sf-pn-review-head"><span className="sf-pn-quote-badge" aria-hidden="true"><Quote size={16}/></span><div className="sf-pn-review-meta">{validRating&&<span className="sf-review-stars" aria-label={`${r.rating} out of 5 stars`}>{Array.from({length:Math.max(1,Math.min(5,Math.round(r.rating)))}).map((_,i)=><Star key={i} size={13} fill="currentColor"/>)}</span>}<span className="sf-category-label">{r.isDemo?'Demo testimonial':(r as any).isCustomer?((r as any).isOwnerReview?'Owner update':r.verified?'Verified visit':'Customer review'):(r.verified?'Verified client':'Client experience')}</span></div></div>{showMedia&&<a className="sf-review-media" href={mediaSrc} target="_blank" rel="noreferrer"><img className="sf-review-photo" src={mediaSrc} alt={authorName?`Photo shared with ${authorName}'s review`:'Customer review photo'} loading="lazy" width={400} height={300} onError={()=>markBroken(mediaSrc)}/></a>}<blockquote aria-label={authorName?`Review by ${authorName}`:'Customer review'}>“{r.comment.trim()}”</blockquote>{showAuthorRow&&<div className="sf-review-author">{showAvatar&&<img src={avatarSrc} alt="" loading="lazy" onError={()=>markBroken(avatarSrc)}/>}<div>{authorName&&<strong>{authorName}</strong>}{metaParts.length>0&&<small>{metaParts.join(' · ')}</small>}</div></div>}</article>;})}</div>:null):isAurelia?(aureliaReviewCards):<ReviewCarousel items={cards} formOpen={open}/>}{!cards.length&&<p className="sf-empty">{allCards.length?'No reviews match the selected rating and recency filters.':'Be the first customer to share an experience with this studio.'}</p>}
 {open&&<div className="sf-review-backdrop"><section className="sf-review-dialog" role="dialog" aria-modal="true" aria-label="Write a customer review"><div className="sf-card-top"><h3>{own?'Edit your review':'Write a review'}</h3><button aria-label="Close review form" disabled={busy} onClick={()=>setOpen(false)}><X size={20}/></button></div><p>Your name, rating, review and optional photo will be public. Completed customer bookings receive a verified visit tag. Posts by the salon owner are labelled Owner update.</p><form onSubmit={submit}><label>Your name<input autoFocus required minLength={2} maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label><fieldset><legend>Your rating</legend><div className="peek-rating-field"><PeekRating value={rating} onChange={setRating} labels={REVIEW_RATING_LABELS} size={32} activeColor="#ffb627" idleColor="#64748b" tipColor="#0b0a1f" disabled={busy} allowClear={false} ariaLabel="Your rating"/><span className="peek-rating-score">{rating} / 5 · {REVIEW_RATING_LABELS[rating-1]}</span></div></fieldset><label>Service (optional)<select aria-label="Review service (optional)" value={service} onChange={e=>changeService(e.target.value)}><option value="">General studio experience</option>{Array.from(new Set(services)).map(value=><option key={value}>{value}</option>)}</select></label><fieldset className="sf-review-templates"><legend>Review templates {service&&<span>· {service}</span>}</legend><p>Choose a draft and edit it to match your experience, or write your own. Your rating stays as you selected it.</p>{templates.length?<div className="sf-review-template-list">{templates.map((template,index)=><button type="button" key={template.id} aria-pressed={selectedTemplate===template.id} onClick={()=>chooseTemplate(template.id)}><strong>{index+1}. {template.label}</strong><span>{template.text}</span><small>{selectedTemplate===template.id?'Selected · Edit below':'Use this template'}</small></button>)}</div>:<p className="sf-review-template-hint">Select a service to see its 5 review templates.</p>}<button type="button" className="sf-write-own" onClick={writeOwn}>Write my own review</button></fieldset><label>Your review<textarea ref={reviewInput} required minLength={10} maxLength={2000} rows={4} value={comment} onChange={e=>{setComment(e.target.value);setSelectedTemplate(null);}}/><small>{comment.length} / 2000</small></label><label className="sf-review-upload"><Camera size={18}/>{busy?'Uploading / saving…':'Add review photo (JPG, PNG, WebP · Auto resize)'}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>{const pending=upload(e.target.files?.[0]);e.target.value='';return pending;}}/></label>{image&&<div className="sf-review-upload-preview"><img src={image} alt="Your review photo preview"/><button type="button" disabled={busy} onClick={()=>setImage('')}>Remove photo</button></div>}{error&&<p className="sf-review-error" role="alert">{error}</p>}<button type="submit" disabled={busy} className="sf-button">{busy?'Saving…':own?'Update review':'Submit review'}</button></form></section></div>}
 </>;
}
