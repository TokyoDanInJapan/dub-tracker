import {legacyStatus} from './status-compat.mjs';
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {audioBlob, runPrerollTests} from './preroll-wasm.mjs';
export function shapingBlob(contract) {
 const b=audioBlob(contract),v=new DataView(b.buffer);v.setUint16(4,9,true);
 for(let ch=0;ch<16;ch++) {
  for(const [id,value] of [[11,ch%2?5:4],[10,.8],[12,2],[20,ch%8+1]])v.setFloat32(320+ch*128+id*4,value,true);
 }
 for(const [slot,id,value] of [[4,11,12],[4,12,-5],[4,13,.09],[4,14,.012],[5,22,12],[5,23,-12],[5,24,.09],[5,25,.012],[3,12,1]])v.setFloat32(2368+(slot-1)*256+4+id*4,value,true);
 for(let row=0;row<4096;row++)for(let ch=0;ch<16;ch++) {
  const off=6720+(row*16+ch)*12;
  b[off]=row%2===0?60:0;b[off+1]=ch===0?4:ch===1?3:5;b[off+3]=3;
  // N followed by fresh chord rows exercises reused and stolen modulation state.
  b[off+8]=row%4===2?78:0;b[off+9]=2;
 }
 return b;
}
export function runM10Tests(module,contract) {
 console.log(`M10 timing host: load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}; ${os.cpus().length} logical CPUs`);
 const results=[];
 for(const kind of [5,7]) {
  const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(48000,4096),0);
  const memory=e.memory.buffer,b=shapingBlob(contract),v=new DataView(b.buffer);
  if(kind===7) {
   const off=2368+6*256,t=contract.instrumentTypes.find(t=>t.id===7);v.setUint32(off,7,true);
   for(const p of [...contract.instrumentCommonParams,...t.params])v.setFloat32(off+4+p.index*4,t.defaults[p.key]??p.default,true);
   v.setFloat32(off+4+14*4,1,true);
   assert.equal(e.dt_sample_alloc(0,4096,1,48000),0);
   new Float32Array(memory,e.dt_upload_ptr(),4096).set(Float32Array.from({length:4096},(_,i)=>Math.sin(i*.07)*.1));
   assert.equal(e.dt_sample_write(0,0,4096),0);assert.equal(e.dt_sample_commit(0),0);
  }
  new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,1),0);e.dt_play(0,0);
  const status=legacyStatus(e,memory);
  const block=()=>{for(let i=0;i<128;i++){e.dt_preview_on(i%16,60,kind,kind===5?3:0,32);assert.equal(e.dt_process(1),0);}assert.equal(status[11],32);};
  for(let i=0;i<100;i++)block();
  const start=performance.now();for(let i=0;i<1000;i++)block();const us=performance.now()-start;
  assert.equal(e.memory.buffer,memory);results.push({kind,us});
  console.log(`M10 ${kind===5?'stab pitch envelopes':'sampler varying rate'}: ${us.toFixed(2)} us / 128 frames; 32 voices + steal tails, synced random volume/pitch, 16 strips, full lanes and FX; gate 900 us; load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
 }
 console.log('M10 enabled-modulation warmed preroll:');
 runPrerollTests(module,contract,shapingBlob);
 console.log(`M10 timing final load: ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
 for(const {kind,us} of results)assert(us<900,`M10 CPU gate kind ${kind}: ${us.toFixed(2)} us`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const contract=JSON.parse(fs.readFileSync(process.env.DT_CONTRACT ?? new URL('../../spec/contract.json',import.meta.url)));
 const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM ?? new URL('../target/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
 runM10Tests(module,contract);
}
