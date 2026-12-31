import {legacyStatus} from './status-compat.mjs';
// Enabled M13 audio costs. All measured callbacks retained, including ramps.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {shapingBlob} from './m10-wasm.mjs';
import {runPrerollTests} from './preroll-wasm.mjs';
const contract=JSON.parse(fs.readFileSync(process.env.DT_CONTRACT??new URL('../../spec/contract.json',import.meta.url)));
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??new URL('../target/m13-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
const prerollOnly=process.argv.includes('--preroll-only');
const results=prerollOnly?JSON.parse(fs.readFileSync(new URL('../target/m13-audio-results.json',import.meta.url))):[],failures=[];
const loadavg=()=>os.loadavg().map(x=>+x.toFixed(2));
const gate=(ok,label)=>{if(!ok){failures.push(label);console.error('GATE FAILED:',label);}};
function fixture(on){
 const b=shapingBlob(contract),v=new DataView(b.buffer);
 v.setUint16(4,12,true);v.setFloat32(64+56*4,on,true);
 for(const [slot,id,value] of [[1,16,.6],[1,17,.4],[1,3,1],[4,8,0],[4,3,1],[4,18,.68],[4,19,1],[5,35,1],[6,13,1],[6,21,36],[6,3,1]])v.setFloat32(2368+(slot-1)*256+4+id*4,value,true);
 return b;
}
function instance(b,sr=48000){
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(sr,4096),0);
 const memory=e.memory.buffer,s=legacyStatus(e,memory);
 const load=(mode=1)=>{new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,mode,1),0);};load();
 return {e,s,memory,load};
}
function audio(on,kind){
 const b=fixture(on),v=new DataView(b.buffer);
 // The preview train supplies one hit every sample. Retain the full control/
 // lane/FX workload, but avoid scheduled same-frame hits releasing a just-created
 // monophonic preview at envelope zero before it renders (temporarily 31 voices).
 for(let row=0;row<4096;row++)for(let ch=0;ch<16;ch++)b[6720+(row*16+ch)*12]=0;
 const {e,s,memory,load}=instance(b);
 const ramp=kind==='ramp'||kind==='mixed-ramp';
 const slots=kind.startsWith('mixed')?[1,4,5,6]:[kind==='kick'?1:4];
 e.dt_play(0,0);
 // Render priming hits so monophonic replacement releases a nonzero envelope.
 // Every measured voice and tail belongs to the enabled workload.
 for(let i=0;i<96;i++){const slot=slots[i%slots.length];e.dt_preview_on(i%16,33,slot,slot===5?4:0,32);e.dt_process(1);}
 let serial=0;
 const block=(check=false)=>{
  for(let i=0;i<128;i++){
   const slot=slots[serial++%slots.length];e.dt_preview_on(i%16,33,slot,slot===5?4:0,32);e.dt_process(1);
   if(check)assert.equal(e.dt_bench_occupancy(),32|(32<<8));
  }
  assert.equal(s[11],32);assert.equal(e.dt_bench_occupancy(),32|(32<<8));
 };
 const edit=i=>{if(ramp){v.setFloat32(2368+3*256+4+19*4,i%2?.25:1,true);load(0);}};
 for(let i=0;i<100;i++){edit(i);block(true);}
 let audioMs=0,editMs=0,peakUs=0;
 for(let i=0;i<1000;i++){
  let t=performance.now();edit(i);editMs+=performance.now()-t;
  t=performance.now();block();const ms=performance.now()-t;audioMs+=ms;peakUs=Math.max(peakUs,ms*1000);
 }
 assert.equal(e.memory.buffer,memory);
 const r={kind:'audio',on,voice:kind,meanUs:audioMs,peakUs,editMeanUs:editMs,load:loadavg()};results.push(r);console.log(JSON.stringify(r));
 gate(audioMs<950,`audio ${on}/${kind} mean ${audioMs.toFixed(2)} us`);
}
function preroll(on){
 const make=()=>{
  const b=fixture(on);
  // Like M12, sustain the chord members so chase restores the full load.
  new DataView(b.buffer).setFloat32(2368+4*256+4+3*4,1,true);
  for(let row=0;row<4096;row++)for(let ch=0;ch<16;ch++){
   const o=6720+(row*16+ch)*12,slot=ch<12?5:ch%2?4:1;
   b[o]=33;b[o+1]=slot;b[o+3]=slot===5?4:0;b[o+6]=0;b[o+8]=88;b[o+9]=255;
  }
  return b;
 };
 for(const sr of [48000,96000]){
  const {e,s}=instance(make(),sr);e.dt_play_chased_preroll(2,0,1,16);e.dt_process(128);e.dt_process(128);
  assert.equal(s[40],1);assert.equal(e.dt_bench_peak_occupancy(),32|(32<<8));
  console.log(`M13 hidden preroll ${sr}/${on}: 32 voices + 32 steal tails asserted`);
 }
 try{runPrerollTests(module,contract,make,r=>{
  results.push({kind:'preroll',on,...r});
  gate(r.peakMs<(r.sr===48000?2:1),`preroll ${on}/${r.sr}/${r.rows} peak ${(r.peakMs*1000).toFixed(2)} us`);
 });}catch(error){failures.push(error.message);console.error(error.stack);}
}
console.log('M13 loaded-machine benchmark; quiet-machine confirmation deferred to Claude. Host load',loadavg());
for(const on of [0,1]){
 if(!prerollOnly)for(const kind of ['kick','sub','ramp','mixed','mixed-ramp'])audio(on,kind);
 preroll(on);
}
console.log(JSON.stringify({results,failures},null,2));
fs.writeFileSync(new URL('../target/m13-bench-results.json',import.meta.url),JSON.stringify({results,failures},null,2)+'\n');
if(failures.length)process.exitCode=1;
