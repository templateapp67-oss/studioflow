import { MAX_DESIGN_FRAME_CHARS, MAX_DESIGN_FRAME_EDGE } from '../src/lib/designGuideProtocol.js';

/** Accept only bounded canonical base64 JPEG raster frames. No URLs, SVG, metadata or arbitrary MIME. */
export function parseDesignFrame(raw:unknown):string|null {
 if(typeof raw!=='string'||raw.length<100||raw.length>MAX_DESIGN_FRAME_CHARS||raw.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(raw))return null;
 const b=Buffer.from(raw,'base64');
 if(b.toString('base64')!==raw||b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)return null;
 let pos=2,dimensions=false;
 while(pos+4<b.length){
  if(b[pos++]!==255)return null;
  while(b[pos]===255)pos++;
  const marker=b[pos++];
  if(marker===218)return dimensions&&pos+2<b.length&&b.readUInt16BE(pos)>=6&&pos+b.readUInt16BE(pos)<b.length-2?raw:null;
  if(marker===216||marker===217||marker===0||marker===254||(marker>=225&&marker<=239))return null;
  const len=b.readUInt16BE(pos);if(len<2||pos+len>b.length-2)return null;
  if(marker===224&&(len<16||b.toString('ascii',pos+2,pos+7)!=='JFIF\0'))return null;
  if(marker===192||marker===194){
   if(dimensions||len<11||b[pos+2]!==8)return null;
   const h=b.readUInt16BE(pos+3),w=b.readUInt16BE(pos+5);
   if(!h||!w||h>MAX_DESIGN_FRAME_EDGE||w>MAX_DESIGN_FRAME_EDGE)return null;
   dimensions=true;
  }
  pos+=len;
 }
 return null;
}
