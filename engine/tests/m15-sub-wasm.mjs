// New bias workloads, paired against M14's fixed-bias path with identical timing.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {shapingBlob} from './m10-wasm.mjs';
import {neutral13} from './m14-neutral.mjs';
const contract=JSON.parse(fs.readFileSync(process.env.DT_CONTRACT??'../spec/contract.json'));
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM));
const modern=process.env.DT_AB_ENGINE==='M15',results=[],failures=[];
for(const variant of ['zero','maximum','bias-ramp','both-ramp']) {
 const b=neutral13(shapingBlob(contract),contract);b.writeUInt16LE(modern?14:13,4);
 const offset=2368+3*256+4;
 for(const [id,value] of [[3,1],[8,0],[18,1],[19,.4],[20,modern?(variant==='zero'?0:.4):0]])b.writeFloatLE(value,offset+4*id);
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(48000,0),0);
 const load=mode=>{new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,mode,1),0);};load(1);
 let serial=0;
 const block=check=>{for(let i=0;i<128;i++){e.dt_preview_on(serial++%16,27,4,0,64);assert.equal(e.dt_process(1),0);if(check)assert.equal(e.dt_bench_occupancy(),32|(32<<8));}assert.equal(e.dt_bench_occupancy(),32|(32<<8));};
 for(let i=0;i<96;i++){e.dt_preview_on(i%16,27,4,0,64);e.dt_process(1);}
 const edit=i=>{if(variant.endsWith('ramp')){if(modern)b.writeFloatLE(i%2?.4:0,offset+20*4);if(variant==='both-ramp')b.writeFloatLE(i%2?1:.25,offset+19*4);load(0);}};
 for(let i=0;i<100;i++){edit(i);block(true);}
 let meanUs=0,peakUs=0,editMeanUs=0;
 for(let i=0;i<1000;i++){let t=performance.now();edit(i);editMeanUs+=performance.now()-t;t=performance.now();block(false);const us=(performance.now()-t)*1000;meanUs+=us/1000;peakUs=Math.max(peakUs,us);}
 const r={family:'audio',variant,meanUs,peakUs,editMeanUs};results.push(r);console.log(JSON.stringify(r));
 if(meanUs>=950)failures.push(`${variant}: ${meanUs}`);
}
fs.writeFileSync('target/m15-sub-results.json',JSON.stringify({results,failures},null,2)+'\n');
if(failures.length)process.exitCode=1;
