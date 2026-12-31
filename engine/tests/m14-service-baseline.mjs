// Same copy + decode + next-render service gate as m14-wasm.mjs, largest v12.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {workload,targets} from './m14-encoder.mjs';
const contract=JSON.parse(fs.readFileSync(new URL('../../spec/contract.json',import.meta.url)));
const modern=workload(contract,{pattern:8,song:8,points:4096,dense:true});
const offset=6720+64*64*16*12;
const b=Buffer.concat([modern.subarray(0,offset),modern.subarray(offset+128)]);
b.writeUInt16LE(12,4);b.writeUInt32LE(b.length,8);
for(let ch=0;ch<16;ch++)b.fill(0,320+ch*128+22*4,320+ch*128+25*4);
b.fill(0,2368+4+18*4,2368+4+21*4);
const ts=targets(contract).filter(p=>(p.since??1)<=12);
for(let p=0;p<64;p++)for(let i=0;i<8;i++)b.writeUInt16LE(ts[8+i].id,offset+(p*8+i)*132);
for(let i=0;i<8;i++)b.writeUInt16LE(ts[i].id,offset+64*8*132+4+i*(8+4096*4));
assert.equal(b.length,991876);
console.log('Maximum v12 input',b.length,createHash('sha256').update(b).digest('hex'));
const path=process.env.DT_WASM??new URL('../target/m13-base/target/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url);
const bytes=fs.readFileSync(path),module=new WebAssembly.Module(bytes);
console.log('Service baseline wasm',String(path),createHash('sha256').update(bytes).digest('hex'),os.loadavg());
let failed=false;
for(const sr of [48000,96000]){
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(sr,4096),0);
 const memory=e.memory.buffer;
 const load=(mode)=>{new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);return e.dt_load_song(b.length,mode,77);};
 assert.equal(load(1),0);e.dt_play(0,0);
 for(const hidden of [false,true])for(const mode of [0,1]){
  let copyDecodePeakUs=0,audioPeakUs=0,servicePeakUs=0,meanUs=0,copyMeanUs=0,decodeMeanUs=0;
  for(let i=0;i<110;i++){
   assert.equal(load(1),0);if(hidden){e.dt_play_chased_preroll(127,63,99,16);e.dt_process(128);}else e.dt_play(0,0);
   if(i%2===0){assert.equal(e.dt_sample_alloc(0,1024,1,sr),0);new Float32Array(memory,e.dt_upload_ptr(),1024).fill(.1);assert.equal(e.dt_sample_write(0,0,1024),0);assert.equal(e.dt_sample_commit(0),0);}
   const t0=performance.now();new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);const tc=performance.now();
   const code=e.dt_load_song(b.length,mode,77),t1=performance.now();assert.equal(e.dt_process(128),0);const t2=performance.now();assert.equal(code,0);
   if(i>=10){copyDecodePeakUs=Math.max(copyDecodePeakUs,(t1-t0)*1000);audioPeakUs=Math.max(audioPeakUs,(t2-t1)*1000);servicePeakUs=Math.max(servicePeakUs,(t2-t0)*1000);meanUs+=(t2-t0)*10;copyMeanUs+=(tc-t0)*10;decodeMeanUs+=(t1-tc)*10;}
  }
  assert.equal(memory,e.memory.buffer);
  const deadlineUs=128/sr*1e6;console.log(JSON.stringify({family:'service-v12',sr,hidden,mode,bytes:b.length,copyDecodePeakUs,audioPeakUs,servicePeakUs,meanUs,copyMeanUs,decodeMeanUs,deadlineUs,load:os.loadavg()}));
  if(servicePeakUs>=deadlineUs){failed=true;console.error(`GATE FAILED: v12 service ${sr}/${hidden}/${mode}: ${servicePeakUs}`);}
 }
}
if(failed)process.exitCode=1;
