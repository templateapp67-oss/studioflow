import { deflateSync } from 'node:zlib';
import type { VisualLayout } from '../src/lib/visualGuide.js';
const W=480,H=320;
const digits=['111101101101111','010110010010111','111001111100111','111001111001111','101101111001001','111100111001111','111100111101111','111001001001001','111101111101111','111101111001111'];
function chunk(type:string,data:Buffer):Buffer{
 const name=Buffer.from(type), payload=Buffer.concat([name,data]);let crc=0xffffffff;
 for(const byte of payload){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 const head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);
 return Buffer.concat([head,payload,tail]);
}
/** Raster generated on the server; never accepts screenshots or user-provided images. */
export function renderVisualLayout(layout:VisualLayout):Buffer {
 const stride=W*3+1,raw=Buffer.alloc(stride*H,245);
 for(let y=0;y<H;y++)raw[y*stride]=0;
 function rect(x:number,y:number,w:number,h:number,r:number,g:number,b:number){
  for(let yy=Math.max(0,y);yy<Math.min(H,y+h);yy++)for(let xx=Math.max(0,x);xx<Math.min(W,x+w);xx++){const p=yy*stride+1+xx*3;raw[p]=r;raw[p+1]=g;raw[p+2]=b;}
 }
 for(const [kind,x,y,w,h,disabled] of layout){rect(x,y,w,h,disabled?150:54,disabled?150:77,disabled?150:125);rect(x+1,y+1,Math.max(0,w-2),Math.max(0,h-2),kind===0?195:224,kind===0?210:232,245);}
 layout.forEach(([,x,y],i)=>{const num=String(i+1);const nx=Math.min(x,W-20),ny=Math.min(y,H-14);rect(nx,ny,20,14,25,39,87);[...num].forEach((d,j)=>{const glyph=digits[Number(d)];for(let p=0;p<15;p++)if(glyph[p]==='1')rect(nx+2+j*8+(p%3)*2,ny+2+Math.floor(p/3)*2,2,2,255,255,255);});});
 const header=Buffer.alloc(13);header.writeUInt32BE(W);header.writeUInt32BE(H,4);header[8]=8;header[9]=2;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
