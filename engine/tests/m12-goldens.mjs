import {legacyStatus} from './status-compat.mjs';
// Capture only from the isolated git HEAD engine and web under target/m12-baseline.
// Verification reads immutable blobs/hashes, never the changing web demos.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {shapingBlob} from './m10-wasm.mjs';
const root=new URL('./fixtures/m12/',import.meta.url),capture=process.argv.includes('--capture');
const contract=JSON.parse(fs.readFileSync(new URL(capture?'../target/m12-baseline/spec/contract.json':'../../spec/contract.json',import.meta.url)));
const module=new WebAssembly.Module(fs.readFileSync(new URL(capture?'../target/m12-baseline/engine/target/wasm32-unknown-unknown/release/dubtracker_engine.wasm':'../target/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
if(capture){
 for(let v=1;v<=8;v++)fs.copyFileSync(new URL(v<=6?`./fixtures/m9/v${v}.dubt`:v===7?'./fixtures/song-lanes/v7.dubt':'./fixtures/m10/v8-lfo-lanes.dubt',import.meta.url),new URL(`v${v}.dubt`,root));
 const b=shapingBlob(contract),v=new DataView(b.buffer);v.setFloat32(24,.41,true);
 v.setFloat32(2368+3*256+4+8*4,.2,true);
 for(let row=0;row<4096;row++)for(let ch=0;ch<16;ch++){
  const o=6720+(row*16+ch)*12;
  b[o+2]=row%4===2?255:48;
  if(row%8===4){b[o+8]=88;b[o+9]=3;}
  if(row%8===6){b[o+8]=78;b[o+9]=2;b[o+2]=24;}
 }
 fs.writeFileSync(new URL('v9.dubt',root),b);
 v.setUint16(4,10,true);
 for(let ch=0;ch<16;ch++)v.setFloat32(320+ch*128+21*4,(ch%5)/4,true);
 const t=contract.instrumentTypes.find(t=>t.id===8),o=2368+7*256;v.setUint32(o,8,true);
 for(const p of [...contract.instrumentCommonParams,...t.params])v.setFloat32(o+4+p.index*4,t.defaults[p.key]??p.default,true);
 for(let row=0;row<4096;row++)for(let ch=0;ch<16;ch++)if(ch%3===2)b[6720+(row*16+ch)*12+1]=8;
 fs.writeFileSync(new URL('v10.dubt',root),b);
 const {DEMOS}=await import('../target/m12-baseline/web/src/model/demos.ts');
 const {encodeSong}=await import('../target/m12-baseline/web/src/model/encode.ts');
 for(const d of DEMOS)fs.writeFileSync(new URL(`${d.key}.dubt`,root),new Uint8Array(encodeSong(d.make())));
}
function neutral(bytes){
 const b=Buffer.from(bytes),version=b.readUInt16LE(4),channels=b[12],inst=channels===8?1344:2368;
 for(const p of contract.globalParams)if((p.since??1)>version)b.writeFloatLE(p.legacy??p.default,64+p.index*4);
 for(let ch=0;ch<channels;ch++)for(const p of contract.channelParams)if((p.since??1)>version)b.writeFloatLE(p.legacy??p.default,320+ch*128+p.index*4);
 for(let i=0;i<16;i++){
  const o=inst+i*256,t=contract.instrumentTypes.find(t=>t.id===b.readUInt32LE(o));
  if(t)for(const p of [...contract.instrumentCommonParams,...t.params])if((p.since??1)>version)b.writeFloatLE(p.legacy??p.default,o+4+p.index*4);
 }
 // v1..6 have the old channel count/layout; promote through the existing decoder
 // by keeping their version (neutral fields still verified via native migration).
 if(version<7)return null;
 const patterns=b.readUInt16LE(16),orders=b.readUInt16LE(18),cells=(6464+orders*2+3)&~3,lanes=cells+patterns*64*16*12;
 const migrate=(target,offset)=>{if(version<=8&&target>=256&&(target-256)%32===11){const q=b.readUInt16LE(offset);if(q!==65535)b.writeUInt16LE(Math.round(Math.floor(3*q/65534+.5)*65534/5),offset);}};
 for(let p=0;p<patterns*8;p++){const o=lanes+p*132;for(let r=0;r<64;r++)migrate(b.readUInt16LE(o),o+4+r*2);}
 let o=lanes+patterns*8*132;
 if(version===7){const out=Buffer.concat([b,Buffer.alloc(4)]);out.writeUInt16LE(11,4);out.writeUInt32LE(out.length,8);return out;}
 const n=b.readUInt16LE(o);o+=4;for(let i=0;i<n;i++){const target=b.readUInt16LE(o),n=b.readUInt16LE(o+4);o+=8;for(let j=0;j<n;j++,o+=4)migrate(target,o+2);}
 b.writeUInt16LE(11,4);return b;
}
function render(bytes,frames,events=false,parts=[128]){
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(48000,0),0);
 const load=(mode)=>{new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),bytes.length).set(bytes);assert.equal(e.dt_load_song(bytes.length,mode,1),0);};
 load(1);e.dt_play(0,0);
 const l=new Float32Array(e.memory.buffer,e.dt_out_l(),128),r=new Float32Array(e.memory.buffer,e.dt_out_r(),128),h=createHash('sha256');
 // Interleaved bytes make the hash independent of callback partitioning.
 const pcm=Buffer.alloc(128*8);
 const status=legacyStatus(e,e.memory.buffer);
 let f=0,block=0;
 while(f<frames){
  if(events&&f%8192===0){const event=f/8192;
   for(let ch=0;ch<16;ch++){e.dt_set_live(266+32*ch,event%3?.7:0);e.dt_set_live(276+32*ch,event%9);}
   if(event%11===1)for(let i=0;i<64;i++)e.dt_preview_on(i%16,48+i%24,5,3,48);
   if(event%11===2)for(let ch=0;ch<16;ch++)e.dt_preview_off(ch);
   if(event===4)load(0);
   if(event===6)e.dt_play(0,63);
   if(event===8)e.dt_play_chased(1,17,17);
   if(event===12)e.dt_play_chased_preroll(1,16,18,16);
   if(event===32)e.dt_stop();if(event===33)e.dt_play(0,0);
  }
  // Preparation is callback-count bounded, so keep its host callback schedule
  // fixed while varying every ordinary audio callback. Otherwise launch time
  // (and therefore wall-clock PCM) intentionally differs even on HEAD.
  const n=Math.min(status[40]===1?128:parts[block++%parts.length],frames-f,events?8192-f%8192:128);
  assert.equal(e.dt_process(n),0);for(let i=0;i<n;i++){pcm.writeFloatLE(l[i],i*8);pcm.writeFloatLE(r[i],i*8+4);}h.update(pcm.subarray(0,n*8));f+=n;
 }
 return h.digest('hex');
}
const manifest=capture?[]:JSON.parse(fs.readFileSync(new URL('wasm.json',root)));
for(const name of capture?[...Array.from({length:10},(_,i)=>`v${i+1}`),'deep-station','undertow','low-drift','halflight']:manifest.map(x=>x.name)){
 const b=fs.readFileSync(new URL(`${name}.dubt`,root)),events=name==='v9'||name==='v10';
 const frames=capture?(name.startsWith('v')?393216:Math.ceil(48000*(b.readUInt16LE(18)*64*60/b.readFloatLE(20)/4+2))):manifest.find(x=>x.name===name).frames;
 const sha256=render(b,frames,events);
 if(capture)manifest.push({name,frames,sha256});else{
  assert.equal(sha256,manifest.find(x=>x.name===name).sha256,name);
  const modern=neutral(b);if(modern)assert.equal(render(modern,frames,events),sha256,`${name} neutral v11`);
  if(name.startsWith('v'))assert.equal(render(b,frames,events,[1,37,79,11]),sha256,`${name} partitions`);
 }
 console.log({name,frames,sha256});
}
if(capture)fs.writeFileSync(new URL('wasm.json',root),JSON.stringify(manifest,null,2)+'\n');
