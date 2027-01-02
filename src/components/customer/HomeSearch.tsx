import { matchSearch } from '../../lib/search';
import React,{useState,useRef,useEffect} from 'react';
import {Search,SlidersHorizontal,CalendarDays,Clock,Tag,Play} from 'lucide-react';
import {menu,rupees,type Salon} from './model';
export type HomeSearchAction={query:string;today?:boolean;evening?:boolean;offers?:boolean;advanced?:boolean;group?:string};
export function CustomerHomeSearch({salons,loading,error,query,setQuery,search,reels,open,book}:{salons:Salon[];loading:boolean;error:string;query:string;setQuery:(value:string)=>void;search:(action:HomeSearchAction)=>void;reels:()=>void;open?:(salon:Salon)=>void;book?:(salon:Salon,ids?:string[])=>void}){
 useEffect(()=>{
  const focusSearch=(event:KeyboardEvent)=>{
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'&&!event.defaultPrevented&&!document.querySelector('dialog[open],[aria-modal="true"]:not([hidden])')){
      event.preventDefault();container.current?.querySelector('input')?.focus();
    }
  };
  window.addEventListener('keydown',focusSearch);
  return ()=>window.removeEventListener('keydown',focusSearch);
 },[]);
 const [today,setToday]=useState(false),[evening,setEvening]=useState(false),[offers,setOffers]=useState(false);
 const [suggestions,setSuggestions]=useState(false);const container=useRef<HTMLDivElement>(null);
 useEffect(()=>{const close=(event:MouseEvent)=>{if(!container.current?.contains(event.target as Node))setSuggestions(false)};document.addEventListener('mousedown',close);return()=>document.removeEventListener('mousedown',close)},[]);
 const text=query.trim().toLowerCase();const matchingSalons=text?salons.filter(s=>matchSearch(text,s.content.profile.businessName,s.content.profile.city,s.content.profile.address)).slice(0,3):[];
 const matchingServices=text?salons.flatMap(s=>menu(s).filter(service=>matchSearch(text,service.name,service.description,service.category)).map(service=>({salon:s,service}))).slice(0,4):[];
 const popular=[...new Set(salons.flatMap(s=>menu(s).map(service=>service.name).filter(Boolean)))].slice(0,8);
 const run=(override:Partial<HomeSearchAction>={})=>search({query:query.trim(),today,evening,offers,...override});
 return <section className="cr-home-directory" aria-label="Find your salon">{(loading||error)&&<p className="cr-directory-status" role="status"><i className="pending"/>{loading?'Loading salons…':'Live listings temporarily unavailable'}</p>}<h1>Book your next salon visit</h1><p className="cr-directory-intro">Find a service, pick a time and review your booking.</p>
 <div ref={container} className="cr-directory-search-wrap"><form className="cr-directory-search" onSubmit={event=>{event.preventDefault();setSuggestions(false);run()}}><Search size={15}/><input aria-label="Find salons and wellness services" value={query} onFocus={()=>setSuggestions(true)} onKeyDown={event=>{if(event.key==='Escape')setSuggestions(false)}} onChange={event=>{setQuery(event.target.value);setSuggestions(true)}} placeholder="Search services, salons or areas"/><button type="submit">Search</button></form>{suggestions&&text&&<div className="cr-directory-suggestions" aria-label="Search suggestions">{matchingSalons.length>0&&<><h3>Salons</h3>{matchingSalons.map(s=><button key={s.slug} onClick={()=>{setSuggestions(false);open?.(s)}}><span><strong>{s.content.profile.businessName}</strong><small>{s.demoTemplateId?'Template demo · ':''}{s.content.profile.city}</small></span><span>View Menu →</span></button>)}</>}{matchingServices.length>0&&<><h3>Matching Services Offered</h3>{matchingServices.map(({salon,service})=><button key={salon.slug+service.id} onClick={()=>{setSuggestions(false);book?.(salon,[service.id])}}><span><strong>{service.name}</strong><small>At {salon.content.profile.businessName} · {service.durationMinutes} mins</small></span><span>{rupees(service.price)}<small>{salon.demoTemplateId?'View Demo':'Book Slot →'}</small></span></button>)}</>}{!matchingSalons.length&&!matchingServices.length&&<p>No exact match found. Press Search to explore all results.</p>}<button onClick={()=>{setSuggestions(false);run()}}><strong>Explore All Results →</strong></button></div>}</div>
 <div className="cr-directory-shortcuts"><button onClick={()=>run({advanced:true})}><SlidersHorizontal size={13}/>Filters</button><button aria-pressed={today} onClick={()=>{setToday(!today);run({today:!today})}}><CalendarDays size={13}/>Available Today</button><button aria-pressed={evening} onClick={()=>{setEvening(!evening);run({evening:!evening})}}><Clock size={13}/>Evening Slots</button><button aria-pressed={offers} onClick={()=>{setOffers(!offers);run({offers:!offers})}}><Tag size={13}/>Active Offers</button><button onClick={reels}><Play size={13} fill="currentColor"/>Reels</button></div>
 {popular.length>0&&<div className="cr-directory-popular"><span>POPULAR:</span><div tabIndex={0} aria-label="Popular treatments, scroll horizontally">{popular.map(treatment=><button key={treatment} onClick={()=>{setQuery(treatment);run({query:treatment})}}>{treatment}</button>)}</div></div>}
 </section>;
}
