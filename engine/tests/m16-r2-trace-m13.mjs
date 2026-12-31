// Same retained M13 callback bodies, isolated for stall diagnostics.
// V8 trace intervals and the callback clock share the host monotonic clock.
import {createTracing} from 'node:trace_events';
const traceDir=process.env.TMPDIR+'/m16/round2/traces/'+Date.now();
fs.mkdirSync(traceDir,{recursive:true});process.chdir(traceDir);
const tracing=createTracing({categories:['v8','disabled-by-default-v8.compile']});tracing.enable();
const clockLo=Number(process.hrtime.bigint())/1000,performanceMs=performance.now(),clockHi=Number(process.hrtime.bigint())/1000;
console.log(JSON.stringify({diagnostic:'clock-map',load:os.loadavg(),traceDir,performanceMs,hrtimeUs:(clockLo+clockHi)/2,uncertaintyUs:(clockHi-clockLo)/2}));
import {legacyStatus} from './status-compat.mjs';
// Enabled M13 audio costs. All measured callbacks retained, including ramps.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {shapingBlob} from './m10-wasm.mjs';
import {runPrerollTests} from './m16-r2-preroll.mjs';
const contract=JSON.parse(fs.readFileSync(process.env.DT_CONTRACT??new URL('../../spec/contract.json',import.meta.url)));
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??new URL('../target/m13-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
const failures=[];const gate=(ok,label)=>{if(!ok){failures.push(label);console.error('GATE FAILED:',label);}};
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
  console.log(JSON.stringify({family:'preroll',on,...r}));
  gate(r.peakMs<(r.sr===48000?2:1),`preroll ${on}/${r.sr}/${r.rows} peak ${(r.peakMs*1000).toFixed(2)} us`);
 });}catch(error){failures.push(error.message);console.error(error.stack);}
}
preroll(Number(process.env.M16_TRACE_ON??0));
await new Promise(setImmediate);await new Promise(setImmediate);tracing.disable();
if(failures.length)process.exitCode=1;

console.log(JSON.stringify({diagnostic:'trace-end',load:os.loadavg()}));
