import {legacyStatus} from './status-compat.mjs';
// Focused preparation diagnostic, using the frozen M14 rows and budgets.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {workload} from './m14-encoder.mjs';
const contract=JSON.parse(fs.readFileSync(new URL('../../spec/contract.json',import.meta.url)));
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??new URL('../target/m14-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
const results=[],failures=[];
function gate(ok,label){if(!ok){failures.push(label);console.error('GATE FAILED:',label);}}
function record(r){r.load=os.loadavg();results.push(r);console.log(JSON.stringify(r));}
function instance(b,sr=48000){
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(sr,4096),0);const memory=e.memory.buffer,s=legacyStatus(e,memory);
 const load=(bytes=b,mode=1)=>{new Uint8Array(memory,e.dt_upload_ptr(),bytes.length).set(bytes);return e.dt_load_song(bytes.length,mode,77);};assert.equal(load(),0);
 return {e,s,memory,load};
}
function prefix(options,chase){
 const b=workload(contract,{...options,dense:true,turnover:true});b.writeFloatLE(chase,64+56*4);
 const {e,s,memory}=instance(b);let peakUs=0,totalMs=0,scheduledMs=0,launchUs=0;
 // Warm ten complete traversals; retain every timed traversal thereafter.
 for(let trial=0;trial<20;trial++){
  const t0=performance.now();assert.equal(e.dt_play_chased(127,63,trial+1),0);let overrun=0;
  for(let i=0;i<32;i++){const t=performance.now();assert.equal(e.dt_process(128),0);const ms=performance.now()-t;assert.equal(s[40],1);if(trial>=10){peakUs=Math.max(peakUs,ms*1000);overrun+=Math.max(0,ms-128/48);}}
  const t=performance.now();assert.equal(e.dt_process(128),0);const launch=performance.now()-t;assert.equal(s[40],2);
  if(trial>=10){launchUs=Math.max(launchUs,launch*1000);totalMs=Math.max(totalMs,performance.now()-t0);scheduledMs=Math.max(scheduledMs,33*128/48+overrun+launch);}
 }
 assert.equal(memory,e.memory.buffer);record({family:'prefix',...options,chase,peakUs,totalMs,scheduledMs,launchUs});gate(peakUs<900,`prefix ${JSON.stringify(options)}/${chase} peak ${peakUs}`);gate(totalMs<100&&scheduledMs<100,`prefix 100 ms ${JSON.stringify(options)}/${chase}`);
}
function safe(label,fn){try{fn();}catch(error){failures.push(`${label}: ${error.message}`);console.error(label,error.stack);}}
for(const options of [{pattern:64,song:64,points:512},{pattern:64,song:8,points:4096},{pattern:64,song:64,points:0}])for(const chase of [0,1])safe('prefix',()=>prefix(options,chase));
fs.writeFileSync(new URL('../target/m14-prefix-results.json',import.meta.url),JSON.stringify({results,failures},null,2)+'\n');
console.log(JSON.stringify({failures},null,2));if(failures.length)process.exitCode=1;
