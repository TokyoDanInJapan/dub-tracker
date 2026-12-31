import {legacyStatus} from './status-compat.mjs';
// Shared v12 subset of M14 stress: eight lanes per scope, neutral new controls.
// The exact same bytes and host calls run on both engines. Full v13 gates stay separate.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {workload} from './m14-encoder.mjs';
import {runPrerollTests} from './preroll-wasm.mjs';
const contract=JSON.parse(fs.readFileSync(new URL('../../spec/contract.json',import.meta.url)));
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM));
const failures=[];
function fixture(voice,dense=false){
 const v13=workload(contract,{pattern:8,song:8,width:0,knock:0,voice,dense});
 const start=6720+64*64*16*12;
 // Exactly eight records per pattern; v12 has no count table.
 const b=Buffer.concat([v13.subarray(0,start),v13.subarray(start+128)]);
 b.writeUInt16LE(12,4);b.writeUInt32LE(b.length,8);
 // M13 requires its unassigned parameter words to be zero.
 for(let ch=0;ch<16;ch++)for(const p of contract.channelParams)if((p.since??1)>12)b.writeFloatLE(0,320+ch*128+p.index*4);
 for(let slot=0;slot<16;slot++){
  const offset=2368+slot*256,t=contract.instrumentTypes.find(t=>t.id===b.readUInt32LE(offset));
  if(t)for(const p of [...contract.instrumentCommonParams,...t.params])if((p.since??1)>12)b.writeFloatLE(0,offset+4+p.index*4);
 }
 // Use the retained sixteen cutoff targets: new width targets do not exist
 // in M13. Preserve the point values, interpolation and control workload.
 for(let p=0;p<64;p++)for(let i=0;i<8;i++)b.writeUInt16LE(258+(i+8)*32,start+(p*8+i)*132);
 let offset=start+64*8*132+4;
 for(let i=0;i<8;i++){b.writeUInt16LE(258+i*32,offset);offset+=8+b.readUInt16LE(offset+4)*4;}
 console.log('SHARED INPUT',voice,dense,b.length,createHash('sha256').update(b).digest('hex'));
 return b;
}
function instance(b,sr=48000){
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(sr,4096),0);
 const memory=e.memory.buffer,s=legacyStatus(e,memory);
 new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,77),0);
 return {e,memory,s};
}
function audio(voice){
 const {e,memory,s}=instance(fixture(voice));e.dt_play(0,0);
 const slots=voice==='kick'?[1]:voice==='stab'?[5]:[1,4,5,6];let serial=0;
 function hit(){const slot=slots[serial%slots.length];e.dt_preview_on(serial++%16,33,slot,slot===5?4:0,32);}
 for(let i=0;i<128;i++){hit();e.dt_process(1);}
 const block=(check=false)=>{
  for(let i=0;i<128;i++){hit();assert.equal(e.dt_process(1),0);if(check)assert.equal(e.dt_bench_occupancy(),32|(32<<8));}
  assert.equal(s[11],32);assert.equal(e.dt_bench_occupancy(),32|(32<<8));
 };
 for(let i=0;i<100;i++)block(true);
 let meanUs=0,peakUs=0;
 for(let i=0;i<1000;i++){const t=performance.now();block();const us=(performance.now()-t)*1000;meanUs+=us/1000;peakUs=Math.max(peakUs,us);}
 assert.equal(e.memory.buffer,memory);
 console.log(JSON.stringify({kind:'audio',voice,meanUs,peakUs,load:os.loadavg()}));
 if(meanUs>=950)failures.push(`${voice} mean ${meanUs}`);
}
for(const voice of ['kick','mixed','stab'])audio(voice);
const b=fixture('preroll',true);
for(const sr of [48000,96000]){const {e,s}=instance(b,sr);e.dt_play_chased_preroll(2,0,1,16);while(s[40]===1)e.dt_process(128);assert.equal(e.dt_bench_peak_occupancy(),32|(32<<8));}
try{runPrerollTests(module,contract,()=>b,r=>console.log(JSON.stringify({kind:'preroll',...r})));}
catch(error){failures.push(error.message);console.error(error.stack);}
console.log(JSON.stringify({failures}));if(failures.length)process.exitCode=1;
