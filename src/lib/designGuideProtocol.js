/** Shared scope and strict capacity limits for consented redacted design frames. */
export const MAX_DESIGN_FRAME_CHARS=96000;
export const MAX_DESIGN_FRAME_EDGE=768;
export function isDesignGuideStage(stage) {
 return typeof stage==='string'&&['business','template','brand','about','services','team','gallery','sections','seo','offers','loyalty','policies','review','preview','publish'].includes(stage);
}

/** Canvas JPEGs may include an ICC APP2 profile (Chromium). Strip all
 * non-JFIF application metadata and comments before crossing the safe-view
 * boundary. The strict server JPEG validator remains unchanged. */
export function stripDesignJpegMetadata(raw) {
  if(typeof raw!=='string'||raw.length>4_000_000)return null;
  try {
    const bytes=atob(raw);
    const code=i=>bytes.charCodeAt(i);
    if(bytes.length<4||code(0)!==255||code(1)!==216||code(bytes.length-2)!==255||code(bytes.length-1)!==217)return null;
    const parts=[bytes.slice(0,2)];
    let pos=2;
    while(pos+4<bytes.length){
      const start=pos;
      if(code(pos++)!==255)return null;
      while(code(pos)===255)pos++;
      const marker=code(pos++);
      const len=code(pos)*256+code(pos+1);
      if(!Number.isFinite(len)||len<2||pos+len>bytes.length-2)return null;
      if(marker===218){parts.push(bytes.slice(start));return btoa(parts.join(''));}
      if(marker===216||marker===217||marker===0)return null;
      const keepJfif=marker===224&&len>=16&&bytes.slice(pos+2,pos+7)==='JFIF\0';
      if(keepJfif||(!(marker>=224&&marker<=239)&&marker!==254))parts.push(bytes.slice(start,pos+len));
      pos+=len;
    }
  } catch { /* Fail closed for any unexpected encoding. */ }
  return null;
}
