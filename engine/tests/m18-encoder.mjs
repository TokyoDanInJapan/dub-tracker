import {fixture,channelId} from './m16-encoder.mjs';
import {encode} from './m14-encoder.mjs';
export {channelId};
export const insertId=(ch,slot,i)=>8192+64*ch+16*slot+i;
export function fixture18(options={}) {
 const old=fixture(options),n=old[12],p=old.readUInt16LE(16),o=old.readUInt16LE(18),f=320+128*n,i=f+256*n,h=i+4096,c=(h+128+2*o+3)&~3;
 const b=Buffer.concat([old.subarray(0,f),Buffer.alloc(256*n),old.subarray(f,f+4096),Buffer.alloc(128),old.subarray(f+4096)]);
 b.writeUInt16LE(17,4);b.writeUInt32LE(b.length,8);
 for(let ch=0;ch<n;ch++){b.writeFloatLE(.707,320+ch*128+25*4);b.writeFloatLE(20000,320+ch*128+26*4);}
 return {b,n,p,o,f,i,h,c};
}
export function eq(f,ch,slot,values={}) {
 const off=f.f+ch*256+slot*64;f.b.writeUInt32LE(1,off);
 [1,1,0,1000,0,.707,0,1,0,0,0,0,0,0,0].forEach((v,i)=>f.b.writeFloatLE(values[i]??v,off+4+4*i));
}
export function lanes18(f,kind='hz-q') {
 const count=f.n===1?1:64,targets=Array.from({length:count},(_,j)=>[j%f.n,Math.floor(j/f.n)]);
 const pair=kind==='hz-q'?[3,5]:kind==='mix-db'?[1,4]:[0,2];
 const lanes=scope=>targets.map(([ch,slot],j)=>({target:insertId(ch,slot,pair[scope]),interp:kind==='on-shape'?0:1,points:Array.from({length:64},(_,k)=>[k,1000+((379*(j+scope*64)+7919*k)%62000)])}));
 f.b=encode(f.b.subarray(0,f.c+768*f.n*f.p),Array.from({length:f.p},()=>lanes(0)),lanes(1));f.b.writeUInt16LE(17,4);return f;
}
// Exact neutral v17 upgrade of the frozen v16 demos, independent of web code.
export function neutral17(old) {
 if(old.readUInt16LE(4)!==16)throw Error('neutral17 expects v16');
 const n=old[12],f=320+128*n,b=Buffer.concat([old.subarray(0,f),Buffer.alloc(n*256),old.subarray(f,f+4096),Buffer.alloc(128),old.subarray(f+4096)]);
 b.writeUInt16LE(17,4);b.writeUInt32LE(b.length,8);for(let ch=0;ch<n;ch++)b.writeFloatLE(20000,320+ch*128+26*4);
 const p=b.readUInt16LE(16),o=b.readUInt16LE(18),c=(4544+384*n+2*o+3)&~3,l=c+768*n*p;
 const isShape=id=>id>=256&&id<768?(id-256)%32===12:id>=2048&&id<3584&&(id-2048)%32===12;
 const migrate=off=>{const q=b.readUInt16LE(off);if(q!==65535){const k=Math.floor(Math.fround(Math.fround(q/65534)*2)+.5);b.writeUInt16LE(Math.round(k*65534/5),off);}};
 let cursor=l+((2*p+3)&~3);for(let pat=0;pat<p;pat++)for(let lane=0;lane<b.readUInt16LE(l+2*pat);lane++){if(isShape(b.readUInt16LE(cursor)))for(let row=0;row<64;row++)migrate(cursor+4+2*row);cursor+=132;}
 const count=b.readUInt16LE(cursor);cursor+=4;for(let lane=0;lane<count;lane++){const n=b.readUInt16LE(cursor+4);if(isShape(b.readUInt16LE(cursor)))for(let k=0;k<n;k++)migrate(cursor+10+k*4);cursor+=8+4*n;}assertEnd(cursor,b.length);return b;
}
function assertEnd(a,b){if(a!==b)throw Error(`neutral17 size ${a}/${b}`);}
