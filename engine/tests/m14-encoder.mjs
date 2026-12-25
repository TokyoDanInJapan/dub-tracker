// Independent v13 encoder for engine tests/gates; never calls the web encoder.
import {shapingBlob} from './m10-wasm.mjs';
export function targets(contract) {
 const all=[...contract.globalParams.map(p=>({...p,id:p.index})),...Array.from({length:16},(_,ch)=>contract.channelParams.map(p=>({...p,id:256+32*ch+p.index}))).flat()].filter(p=>(p.automation??(['lin','exp','bipolar'].includes(p.curve)?'linear':'none'))==='linear');
 return [...all.filter(p=>p.curve==='exp'),...all.filter(p=>p.curve!=='exp')];
}
export function encode(prefix,patterns,songs) {
 const table=Buffer.alloc((patterns.length*2+3)&~3),records=[];
 patterns.forEach((lanes,p)=>{table.writeUInt16LE(lanes.length,p*2);for(const l of lanes){const r=Buffer.alloc(132,255);r.writeUInt16LE(l.target,0);r[2]=l.interp??1;r[3]=0;for(const [pos,value] of l.points)r.writeUInt16LE(value,4+pos*2);records.push(r);}});
 const suffix=Buffer.alloc(4);suffix.writeUInt16LE(songs.length);const sr=[];
 for(const l of songs){const r=Buffer.alloc(8+l.points.length*4);r.writeUInt16LE(l.target,0);r[2]=l.interp??1;r.writeUInt16LE(l.points.length,4);l.points.forEach(([pos,value],i)=>{r.writeUInt16LE(pos,8+i*4);r.writeUInt16LE(value,10+i*4);});sr.push(r);}
 const b=Buffer.concat([prefix,table,...records,suffix,...sr]);b.writeUInt16LE(13,4);b.writeUInt32LE(b.length,8);return b;
}
export function workload(contract,{pattern=64,song=64,mode='distinct',points=512,width=1,voice='mixed',dense=false,turnover=false,oversampling=1,knock=.305,decay=.015}={}) {
 const old=shapingBlob(contract),prefix=Buffer.from(old.subarray(0,6720+64*64*16*12));
 prefix.writeUInt16LE(13,4);prefix.writeFloatLE(1,64+56*4);prefix.writeFloatLE(oversampling,64+54*4);
 for(let ch=0;ch<16;ch++)for(const [id,v] of [[22,width],[23,1000],[24,ch%2?1:30]])prefix.writeFloatLE(v,320+ch*128+id*4);
 for(const [slot,id,v] of [[1,18,knock],[1,19,1000],[1,20,decay],[1,16,.6],[1,17,.4],[1,3,1],[4,19,1],[4,18,.68],[4,3,1],[5,35,1],[5,3,1],[6,13,1],[6,21,36],[6,3,1]])prefix.writeFloatLE(v,2368+(slot-1)*256+4+id*4);
 const membrane=contract.instrumentTypes.find(t=>t.id===8),o=2368+7*256;prefix.writeUInt32LE(8,o);for(const p of [...contract.instrumentCommonParams,...membrane.params])prefix.writeFloatLE(membrane.defaults[p.key]??p.default,o+4+p.index*4);
 for(let row=0;row<4096;row++)for(let ch=0;ch<16;ch++){
  const o=6720+(row*16+ch)*12,slot=voice==='kick'?1:voice==='membrane'?8:voice==='preroll'?(ch<12?5:ch%2?4:1):[1,4,5,6][ch%4];
  prefix[o]=dense?33:0;prefix[o+1]=slot;prefix[o+3]=slot===5?4:0;prefix[o+4]=dense?(ch%3?255:80):255;prefix[o+5]=dense&&ch%5===0?0x12:0;prefix[o+6]=dense&&ch%3===0?(-6&255):0;
  prefix[o+8]=dense?(row%4===1?67:88):0;prefix[o+9]=row%4===1?120:0x32;prefix[o+10]=dense?71:0;prefix[o+11]=12;
 }
 const ts=targets(contract);const exp=ts.filter(p=>p.curve==='exp').length;if(exp!==79)throw Error(`expected 79 exponential targets, got ${exp}`);
 const endpoint=(i,k)=>mode==='identical'?k%2?50000:10000:mode==='constant'?10000+i:1000+(i*379+k*7919)%62000;
 const ps=Array.from({length:64},(_,p)=>Array.from({length:pattern},(_,i)=>({target:ts[(mode==='masked'?i:song+i)+(turnover?p%2:0)].id,interp:mode==='step'?0:1,points:Array.from({length:64},(_,r)=>[r,endpoint(i+song,r+p*64)])})));
 const ss=Array.from({length:song},(_,i)=>({target:ts[i].id,interp:mode==='step'?0:1,points:Array.from({length:points},(_,r)=>[Math.floor(r*8192/points),endpoint(i,r)])}));
 return encode(prefix,ps,ss);
}
