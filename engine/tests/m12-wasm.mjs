import {legacyStatus} from './status-compat.mjs';
// M12 stress cases extend the frozen M10/M11 fixture builders. Gates are
// accumulated, never relaxed or short-circuited after the first failure.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {chaseBlob} from './chase-wasm.mjs';
import {shapingBlob} from './m10-wasm.mjs';
import {membraneBlob} from './m11-wasm.mjs';
import {runPrerollTests} from './preroll-wasm.mjs';
const contract=JSON.parse(fs.readFileSync(process.env.DT_CONTRACT??new URL('../../spec/contract.json',import.meta.url)));
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??new URL('../target/m12-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
const failures=[],results=[];
const loadavg=()=>os.loadavg().map(x=>+x.toFixed(2));
console.log('host load',loadavg());
const gate=(ok,label)=>{if(!ok){failures.push(label);console.error('GATE FAILED:',label);}};
function instance(b,sr=48000){
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(sr,4096),0);
 const memory=e.memory.buffer,s=legacyStatus(e,memory);
 const load=()=>{new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,1),0);};load();
 return {e,s,memory,load};
}
function modern(b,on){const v=new DataView(b.buffer);v.setUint16(4,11,true);v.setFloat32(64+56*4,on,true);return b;}
function dense(on,variant){
 const b=modern(chaseBlob(contract,variant==='unique'?'unique':'dense'),on),v=new DataView(b.buffer);
 v.setFloat32(2368+4*256+4+3*4,1,true);v.setFloat32(2368+4*256+4+35*4,1,true);
 for(let row=0;row<4096;row++)for(let ch=0;ch<16;ch++){
  const o=6720+(row*16+ch)*12;
  b.set([variant==='restore96'?(row===0||row===4095?60:0):48+row%24,5,row%2?255:32,variant==='restore96'?4:row%2?13:14,255,variant==='conditions'&&ch%3===0?0x12:0,row%2?208:48,0,88,255,71,255],o);
  if(variant==='restore96'){b[o+6]=0;b[o+8]=0;b[o+10]=0;}
  if(variant==='transitions'&&row%3===1){b[o+8]=78;b[o+9]=15;b[o+10]=69;b[o+11]=160;}
 }
 return b;
}
function cost(on,variant){
 const b=dense(on,variant),{e,s,memory,load}=instance(b);
 let peakUs=0,totalMs=0,latencyMs=0,launchUs=0;
 // Warm compilation first. The gate is explicitly for compiled preparation.
 for(let trial=0;trial<7;trial++){
  load();e.dt_play_chased(127,63,trial);
  let cpu=0,overrun=0,p=0;const t0=performance.now();
  for(let call=0;call<32;call++){const t=performance.now();e.dt_process(128);const ms=performance.now()-t;cpu+=ms;overrun+=Math.max(0,ms-128/48);p=Math.max(p,ms*1000);assert.equal(s[40],1);}
  const t=performance.now();e.dt_process(128);const launch=performance.now()-t;assert.equal(s[40],2);
  if(trial>=2){peakUs=Math.max(peakUs,p);totalMs=Math.max(totalMs,performance.now()-t0);latencyMs=Math.max(latencyMs,33*128/48+overrun+launch);launchUs=Math.max(launchUs,launch*1000);}
 }
 assert.equal(e.memory.buffer,memory);
 if(variant==='restore96'){
  assert.equal(e.dt_bench_peak_occupancy(),32|(32<<8));
  console.log(`non-preroll launch, noteChase ${on}: 32 voices + 32 steal tails asserted inside launch sample`);
 }
 const r={kind:'preparation',on,variant,peakUs,totalMs,latencyMs,launchUs,load:loadavg()};results.push(r);console.log(JSON.stringify(r));
 gate(peakUs<900,`preparation ${on}/${variant} peak ${peakUs.toFixed(2)} us`);
 gate(totalMs<100&&latencyMs<100,`preparation ${on}/${variant} total ${totalMs.toFixed(2)} ms, callback latency ${latencyMs.toFixed(2)} ms`);
 if(variant==='restore96'&&on){load();e.dt_play_chased(0,1,91);e.dt_process(128);e.dt_process(1);assert.equal(e.dt_bench_occupancy(),32|(32<<8));console.log('96-member restoration: 32 voices + 32 steal tails asserted at launch');}
}
function audio(on,kind,slope=0){
 const b=modern(kind===8?membraneBlob(contract):shapingBlob(contract),on),v=new DataView(b.buffer);
 if(kind===7){const o=2368+6*256,t=contract.instrumentTypes.find(t=>t.id===7);v.setUint32(o,7,true);for(const p of [...contract.instrumentCommonParams,...t.params])v.setFloat32(o+4+p.index*4,t.defaults[p.key]??p.default,true);v.setFloat32(o+4+14*4,1,true);}
 for(const [slot,id,value] of [[4,18,1],[5,35,slope],[6,13,1],[6,21,36],[6,3,1]])v.setFloat32(2368+(slot-1)*256+4+id*4,value,true);
 const {e,s,memory}=instance(b);
 if(kind===7){assert.equal(e.dt_sample_alloc(0,4096,1,48000),0);new Float32Array(memory,e.dt_upload_ptr(),4096).set(Float32Array.from({length:4096},(_,i)=>Math.sin(i*.07)*.1));assert.equal(e.dt_sample_write(0,0,4096),0);assert.equal(e.dt_sample_commit(0),0);}
 e.dt_play(0,0);
 const block=(every=false)=>{for(let i=0;i<128;i++){const slot=kind==='mixed'?[4,5,6][i%3]:kind;e.dt_preview_on(i%16,60,slot,slot===5||slot===8?4:0,32);e.dt_process(1);if(every)assert.equal(e.dt_bench_occupancy(),32|(32<<8));}assert.equal(s[11],32);assert.equal(e.dt_bench_occupancy(),32|(32<<8));};
 for(let i=0;i<64;i++)e.dt_preview_on(i%16,60,5,4,32);
 for(let i=0;i<100;i++)block(true);
 const t=performance.now();for(let i=0;i<1000;i++)block();const meanUs=performance.now()-t;
 assert.equal(e.memory.buffer,memory);const r={kind:'audio',on,voice:kind,slope,meanUs,load:loadavg()};results.push(r);console.log(JSON.stringify(r));gate(meanUs<950,`audio ${on}/${kind}/${slope} mean ${meanUs.toFixed(2)} us`);
}
function preroll(on){
 const make=()=>{
  const b=modern(shapingBlob(contract),on),v=new DataView(b.buffer);
  v.setFloat32(2368+4*256+4+3*4,1,true);v.setFloat32(2368+4*256+4+35*4,1,true);
  for(let row=0;row<4096;row++)for(let ch=0;ch<16;ch++){
   const o=6720+(row*16+ch)*12;b[o+1]=5;b[o+3]=4;
   // A dense chord on the window's first sample guarantees 32 steal tails
   // both with and without restoration; following ticks continue the train.
   b[o]=60;b[o+6]=0;b[o+8]=88;b[o+9]=255;
  }
  return b;
 };
 // First-sample occupancy under actual hidden preroll, at both rates.
 for(const sr of [48000,96000]){const {e,s}=instance(make(),sr);e.dt_play_chased_preroll(2,0,1,16);e.dt_process(128);e.dt_process(128);assert.equal(s[40],1);
  assert.equal(e.dt_bench_peak_occupancy(),32|(32<<8),'actual hidden preroll sample has 32 voices + 32 steal tails');
  console.log(`preroll ${sr} Hz, noteChase ${on}: full occupancy asserted inside hidden sample`);
 }
 try{runPrerollTests(module,contract,make,r=>{
  results.push({kind:'preroll',on,...r});
  gate(r.peakMs<(r.sr===48000?2:1),`preroll ${on}/${r.sr}/${r.rows} peak ${(r.peakMs*1000).toFixed(2)} us`);
 });}catch(error){failures.push(`preroll on=${on}: ${error.message}`);console.error(error.message);}
}
for(const on of [0,1]){
 for(const variant of ['dense','conditions','transitions','unique','restore96'])cost(on,variant);
 for(const slope of [0,1])audio(on,5,slope);
 audio(on,'mixed',1);
 audio(on,7);
 audio(on,8);
 preroll(on);
}
console.log('host load',loadavg());
console.log(JSON.stringify({results,failures},null,2));
fs.writeFileSync(new URL('../target/m12-bench-results.json',import.meta.url),JSON.stringify({results,failures},null,2)+'\n');
if(failures.length)process.exitCode=1;
