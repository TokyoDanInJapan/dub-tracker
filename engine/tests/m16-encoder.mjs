// Independent dense v15 writer. Legacy workload instrument/FX settings are frozen at M15.
import fs from 'node:fs';
import {workload,encode} from './m14-encoder.mjs';
const contract=JSON.parse(fs.readFileSync(process.env.TMPDIR+'/m16/baseline/spec/contract.json'));
export const channelId=(ch,i)=>{for(const [base,first,count,stride] of [[256,0,16,32],[2048,16,48,32]])if(ch>=first&&ch<first+count&&i>=0&&i<32)return base+(ch-first)*stride+i;throw Error('channel ID');};
export function fixture({n=64,p=1,o=1,busy=[],pattern=0,song=0,points=512,width=0,voice='sub',oversampling=1,mode='distinct',dense=false,turnover=false,lanes='expanded',held=true,sampler=false}={}){
 const old=workload(contract,{pattern:lanes==='retained'?pattern:0,song:lanes==='retained'?song:0,points,width,voice,oversampling,mode,dense,turnover});
 const instruments=320+128*n,orders=instruments+4096,cells=(orders+2*o+3)&~3,prefix=Buffer.alloc(cells+p*64*n*12);
 old.copy(prefix,0,0,320);prefix[12]=n;prefix.writeUInt16LE(p,16);prefix.writeUInt16LE(o,18);
 for(let ch=0;ch<n;ch++){for(const s of contract.channelParams)prefix.writeFloatLE(s.default,320+ch*128+s.index*4);if(busy.includes(ch))old.copy(prefix,320+ch*128,320+(ch%16)*128,448+(ch%16)*128);}
 old.copy(prefix,instruments,2368,6464);for(let i=0;i<o;i++)prefix.writeUInt16LE(i%p,orders+2*i);
 const slots=voice==='kick'?[1]:voice==='sub'?[4]:voice==='stab'?[5]:voice==='membrane'?[8]:[1,4,5,8];
 for(let row=0;row<p*64;row++)for(let ch=0;ch<n;ch++){const off=cells+(row*n+ch)*12;prefix[off+2]=255;prefix[off+4]=255;if(dense&&busy.includes(ch)){prefix[off]=33;prefix[off+1]=slots[ch%slots.length];prefix[off+2]=32;}}
 if(sampler){const t=contract.instrumentTypes.find(t=>t.id===7),off=instruments+15*256;prefix.fill(0,off,off+256);prefix.writeUInt32LE(7,off);for(const s of [...contract.instrumentCommonParams,...t.params])prefix.writeFloatLE(t.defaults[s.key]??s.default,off+4+s.index*4);prefix.writeFloatLE(1,off+4+14*4);}
 if(held)for(const slot of [4,5])prefix.writeFloatLE(1,instruments+(slot-1)*256+4+3*4);
 prefix.writeFloatLE(.4,instruments+3*256+4+20*4);
 if(lanes==='retained'){
  // Only used at full legacy dimensions: byte-identical lanes copied from M14.
  if(p!==64||o!==128)throw Error('retained dimensions');
  const b=Buffer.concat([prefix,old.subarray(6720+64*64*16*12)]);b.writeUInt16LE(15,4);b.writeUInt32LE(b.length,8);return b;
 }
 const q=(i,k)=>mode==='constant'?10000+i:mode==='identical'?(k%2?50000:10000):1000+((379*i+7919*k)%62000);
 const ps=Array.from({length:p},(_,pat)=>Array.from({length:pattern},(_,i)=>({target:channelId((i+(turnover?pat%2:0))%n,2),interp:mode==='step'?0:1,points:Array.from({length:64},(_,k)=>[k,q(64+i,k+64*pat)])})));
 const ss=Array.from({length:song},(_,i)=>({target:channelId(i%n,mode==='masked'?2:23),interp:mode==='step'?0:1,points:Array.from({length:points},(_,k)=>[Math.floor(k*o*64/points),q(i,k)])}));
 const b=encode(prefix,ps,ss);b.writeUInt16LE(15,4);return b;
}
