import React,{useState} from 'react';
import {supabase} from '../lib/supabase';
import {NEXORA_PUBLIC_ORIGIN} from '../lib/publicSeo';

/** Path on our own origin that receives a device-connection token. */
export const NOTIFICATION_CONNECT_PATH='/notifications/';

/**
 * Build the device-connection link for a freshly issued token.
 *
 * `nexora_create_notification_link()` returns a one-time 64-character hex
 * secret. It must travel to **our** origin: the previous implementation sent
 * owners to `https://nexora-beauty-network.templateapp67.chatgpt.site/…`, a
 * retired preview deployment that no longer serves the product, so every
 * "Connect notifications" click abandoned the workspace for a dead host.
 *
 * Same-origin by default keeps preview and production deployments on whichever
 * host the owner is actually using; the canonical origin is only the fallback
 * when there is no browser location to read.
 */
export function notificationConnectUrl(token:string,origin?:string):string{
 const base=origin||(typeof window!=='undefined'&&window.location?.origin)||NEXORA_PUBLIC_ORIGIN;
 return `${base.replace(/\/+$/,'')}${NOTIFICATION_CONNECT_PATH}#connect=${token}`;
}

export function BusinessNotificationLink(){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const connect=async()=>{setBusy(true);setError('');try{const {data,error}=await supabase.rpc('nexora_create_notification_link');if(error)throw error;if(typeof data!=='string'||!/^[a-f0-9]{64}$/.test(data))throw new Error('A secure connection link could not be created.');location.assign(notificationConnectUrl(data));}catch(e){setError(e instanceof Error?e.message:'Could not connect notifications');setBusy(false);}};
 return <span className="inline-flex items-center"><button type="button" className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg font-semibold text-xs transition-all cursor-pointer disabled:opacity-50" disabled={busy} onClick={()=>void connect()}>{busy?'Opening…':'Connect Nexora notifications'}</button>{error&&<span role="alert" className="block text-red-700 text-xs ml-2">{error}</span>}</span>;
}
