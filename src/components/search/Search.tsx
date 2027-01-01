import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Search,X,ArrowRight} from 'lucide-react';
import {ranked,words,type SearchItem} from '../../lib/search';

type FieldProps={label:string;value:string;onChange:(value:string)=>void;count?:number};
export function SearchField({label,value,onChange,count}:FieldProps) {
  const input=useRef<HTMLInputElement>(null);
  return <div className="nx-find">
    <div className="nx-find-field">
      <Search size={18} aria-hidden/>
      <input type="search" ref={input} aria-label={label} placeholder={label} autoComplete="off" maxLength={120}
        value={value} onChange={e=>onChange(e.target.value)}
        onKeyDown={e=>{
          if(e.key==='Enter')e.preventDefault();
          if(e.key==='Escape'&&value){e.preventDefault();e.stopPropagation();onChange('')}
        }}/>
      {value&&<button type="button" aria-label="Clear search" onClick={()=>{onChange('');input.current?.focus()}}><X size={17}/></button>}
    </div>
    {count!==undefined&&<div role="status">{value.trim()?(count?count+' result'+(count===1?'':'s'):'No matches. Try another search.') : ''}</div>}
  </div>
}

function Highlight({title,query}:{title:string;query:string}) {
  const parts=words(query);
  if(!parts.length)return <>{title}</>;
  return <>{title.split(new RegExp('('+parts.join('|')+')','giu')).map((part,i)=>i%2?<mark key={i}>{part}</mark>:part)}</>;
}

export function SearchExpand({label,items,loadItems,iconOnly=false}:{label:string;items?:SearchItem[];loadItems?:()=>Promise<SearchItem[]>;iconOnly?:boolean}) {
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [active,setActive]=useState(0);
  const [loaded,setLoaded]=useState<SearchItem[]|null>(null);
  const [loadError,setLoadError]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const results=open?ranked(items??loaded??[],query):[];
  const loading=Boolean(loadItems&&!loaded&&!loadError);
  useEffect(()=>{
    if(!open||!loadItems||loaded)return;
    let current=true;
    setLoadError(false);
    void loadItems().then(value=>{if(current)setLoaded(value)},()=>{if(current)setLoadError(true)});
    return ()=>{current=false};
  },[open,loadItems,loaded]);
  const close=()=>{dialog.current?.close();setOpen(false);setQuery('');setActive(0);trigger.current?.focus()};
  useEffect(()=>{
    const shortcut=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!e.defaultPrevented&&!document.querySelector('dialog[open],[aria-modal="true"]:not([hidden])')){
        e.preventDefault();setOpen(true);
      }
    };
    if(typeof window==='undefined')return;
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[]);
  useEffect(()=>{
    if(!open)return;
    const el=dialog.current!;
    el.showModal();el.querySelector('input')?.focus();
    const old=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return ()=>{el.close();document.body.style.overflow=old};
  },[open]);
  return <>
    <button ref={trigger} type="button" className="nx-find-trigger" aria-label={label} title={label+' (Ctrl + K)'} aria-haspopup="dialog"
      aria-expanded={open} onClick={()=>setOpen(true)}><Search size={19} aria-hidden/>{!iconOnly&&label}</button>
    {open&&createPortal(<dialog className="nx-find-dialog" ref={dialog} aria-label={label}
      onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
      <div className="nx-find-body" onKeyDown={e=>{
        if(!(e.target instanceof HTMLInputElement)||!results.length)return;
        if(e.key==='Enter'){e.preventDefault();(list.current?.children[active] as HTMLElement)?.click()}
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){
          e.preventDefault();
          const next=(active+(e.key==='ArrowDown'?1:-1)+results.length)%results.length;
          setActive(next);list.current?.children[next]?.scrollIntoView({block:'nearest'});
        }
      }}>
        <div className="nx-find-heading"><strong>{label}</strong><button type="button" aria-label="Close search" onClick={close}><X size={20}/></button></div>
        <SearchField label={label} value={query} onChange={v=>{setQuery(v);setActive(0);if(list.current)list.current.scrollTop=0}}/>
        <div role="status">{loading?'Loading search…':loadError?'Search could not load. Close and try again.':query.trim()?results.length?results.length+' results. '+(results[active]?.title||''):'No matches. Check the spelling or try fewer words.':'Browse destinations'}</div>
        <div className="nx-find-list" ref={list}>{results.map((item,i)=>{
          const content=<><span><small>{item.group}</small><Highlight title={item.title} query={query}/></span><ArrowRight size={16} aria-hidden/></>;
          const props={'data-current':i===active,onFocus:()=>setActive(i),onClick:()=>{close();item.select?.()}};
          return item.href?<a key={item.href+i} href={item.href} {...props}>{content}</a>:<button key={item.title+i} type="button" {...props}>{content}</button>
        })}</div>
      </div>
    </dialog>,document.body)}
  </>;
}
