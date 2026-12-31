import {legacyStatus} from './status-compat.mjs';
// Frozen M12 effa102 inputs; capture must explicitly select the pre-change wasm.
import fs from 'node:fs';
import {neutral13} from './m14-neutral.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root=new URL('./fixtures/m13/',import.meta.url),capture=process.argv.includes('--capture');
const contract=JSON.parse(fs.readFileSync(new URL('../../spec/contract.json',import.meta.url)));
if(capture)assert(process.env.DT_WASM,'capture requires an explicit baseline');
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??new URL('../target/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
const neutral=bytes=>neutral13(bytes,contract);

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
const manifest=fs.existsSync(new URL('wasm.json',root))?JSON.parse(fs.readFileSync(new URL('wasm.json',root))):[];
for(const name of process.env.M13_NAMES?process.env.M13_NAMES.split(','):capture?[...Array.from({length:11},(_,i)=>`v${i+1}`),'deep-station','undertow','low-drift','halflight']:manifest.map(x=>x.name)){
 const b=fs.readFileSync(new URL(`${name}.dubt`,root)),events=name==='v9'||name==='v10'||name==='v11';
 const frames=capture?(name.startsWith('v')?393216:Math.ceil(48000*(b.readUInt16LE(18)*64*60/b.readFloatLE(20)/4+2))):manifest.find(x=>x.name===name).frames;
 const sha256=render(b,frames,events);
 if(capture){assert(!manifest.some(x=>x.name===name),'never overwrite a frozen reference');manifest.push({name,frames,sha256});}else{
  assert.equal(sha256,manifest.find(x=>x.name===name).sha256,name);
  const modern=neutral(b);if(modern)assert.equal(render(modern,frames,events),sha256,`${name} neutral v12`);
  if(name.startsWith('v'))assert.equal(render(b,frames,events,[1,37,79,11]),sha256,`${name} partitions`);
 }
 console.log({name,frames,sha256});
}
if(capture)fs.writeFileSync(new URL('wasm.json',root),JSON.stringify(manifest,null,2)+'\n');
