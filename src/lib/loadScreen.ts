// Each release gets one automatic recovery; manual recovery always fetches a fresh document.
import { cleanCurrentAuthUrl } from './authNavigation';

const build=typeof __APP_BUILD_ID__!=='undefined'?__APP_BUILD_ID__:import.meta.env?.VITE_SCREEN_BUILD||'development';
export function isChunkLoadError(error:unknown){
 const message=error&&typeof error==='object'&&'message' in error?String(error.message):String(error);
 return /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk .* failed|ChunkLoadError|Unable to preload CSS/i.test(message);
}

function cleanReloadUrl(href:string):URL{
 const url=new URL(cleanCurrentAuthUrl(href));
 url.searchParams.set('__sf_update',build);
 url.searchParams.set('__sf_reload',String(Date.now()));
 return url;
}

function reloadWithCleanUrl(href:string,alwaysReplace:boolean):void{
 const cleaned=cleanCurrentAuthUrl(href);
 if(typeof window.location.replace==='function'&&(alwaysReplace||cleaned!==href)){
  window.location.replace(cleanReloadUrl(href).href);return;
 }
 if(cleaned!==href){
  // Some embedded browsers only expose assign/reload. Never let that fallback
  // carry an auth credential into the next document.
  if(typeof window.location.assign==='function')window.location.assign(cleanReloadUrl(href).href);
  else window.location.href=cleanReloadUrl(href).href;
  return;
 }
 window.location.reload();
}

export function recoverScreen(manual=false):boolean{
 if(typeof window==='undefined'||(!manual&&typeof navigator!=='undefined'&&navigator.onLine===false))return false;
 const key='studioflow_chunk_reload:'+build;
 try{
  if(!manual&&sessionStorage.getItem(key))return false;
  sessionStorage.setItem(key,'1');
  if(window.location.href)reloadWithCleanUrl(window.location.href,true);
  else window.location.reload();
  return true;
 }catch{
  // No automatic loop when browser storage is unavailable. Manual recovery still works.
  if(manual){
   if(window.location.href)reloadWithCleanUrl(window.location.href,false);
   else window.location.reload();
   return true;
  }return false;
 }
}
export function installScreenRecovery(){
 window.addEventListener('vite:preloadError',event=>{if(recoverScreen())event.preventDefault()});
}
export async function loadScreen<T>(loader:()=>Promise<T>):Promise<T>{
 try{return await loader()}catch(error){if(isChunkLoadError(error)&&recoverScreen())return await new Promise<T>(()=>{});throw error;}
}
