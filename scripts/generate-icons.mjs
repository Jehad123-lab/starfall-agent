// Generates Starfall PWA icons (PNG) at build time so the repo stays text-only.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
const crcTable = Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
const crc32=b=>{let c=0xffffffff;for(const x of b)c=crcTable[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0};
const chunk=(type,data)=>{const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const body=Buffer.concat([Buffer.from(type),data]);const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(body));return Buffer.concat([len,body,crc])};
function png(size, maskable=false){
  const raw=Buffer.alloc(size*(size*4+1));
  for(let y=0;y<size;y++){const row=y*(size*4+1);raw[row]=0;
    for(let x=0;x<size;x++){const i=row+1+x*4;const cx=x/size-.5,cy=y/size-.5;
      // dark Shade-DS background, warm star: distance to a 4-point star shape
      let r=18,g=19,b=21;
      const d=Math.abs(cx)+Math.abs(cy), core=Math.hypot(cx,cy);
      const star=(Math.abs(cx)<0.035&&Math.abs(cy)<0.34)||(Math.abs(cy)<0.035&&Math.abs(cx)<0.34)||core<0.09;
      const glow=core<0.42;
      if(glow){const t=1-core/0.42;r+=Math.round(60*t);g+=Math.round(38*t);b+=Math.round(18*t)}
      if(star&&!(maskable&&d>0.42)){r=255;g=214;b=165}
      raw[i]=r;raw[i+1]=g;raw[i+2]=b;raw[i+3]=255;
    }}
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(size,0);ihdr.writeUInt32BE(size,4);ihdr[8]=8;ihdr[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}
mkdirSync(new URL('../public/icons/',import.meta.url),{recursive:true});
const out=(n,s,m)=>writeFileSync(new URL(`../public/icons/${n}`,import.meta.url),png(s,m));
out('icon-192.png',192);out('icon-512.png',512);out('maskable-512.png',512,true);out('apple-touch-icon.png',180);
console.log('icons generated');
