import {legacyStatus} from './status-compat.mjs';
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {shapingBlob} from './m10-wasm.mjs';
import {runPrerollTests} from './preroll-wasm.mjs';
export function membraneBlob(contract) {
 const b=shapingBlob(contract),v=new DataView(b.buffer);v.setUint16(4,10,true);
 const t=contract.instrumentTypes.find(t=>t.id===8),o=2368+7*256;v.setUint32(o,8,true);
 for(const p of [...contract.instrumentCommonParams,...t.params])v.setFloat32(o+4+p.index*4,t.defaults[p.key]??p.default,true);
 for(const [i,value] of [[22,12],[23,-5],[24,0],[25,.012],[26,3],[27,0],[28,.01]])v.setFloat32(o+4+i*4,value,true);
 for(let ch=0;ch<16;ch++)v.setFloat32(320+ch*128+21*4,(ch%5)/4,true);
 for(let row=0;row<4096;row++)for(let ch=0;ch<16;ch++)b[6720+(row*16+ch)*12+1]=8;
 return b;
}
export function runM11Tests(module,contract) {
console.log(`M11 host: load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}; ${os.cpus().length} logical CPUs`);
const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(48000,0),0);
assert.equal(typeof e.dt_bench_membrane_occupancy,'function','build with --features bench-internals into target/m11-bench');
const b=membraneBlob(contract),memory=e.memory.buffer;
new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,1),0);e.dt_play(0,0);
const status=legacyStatus(e,memory);
const block=(validateEverySample=false)=>{
 for(let i=0;i<128;i++){
  e.dt_preview_on(i%16,48,8,3,32);assert.equal(e.dt_process(1),0);
  if(validateEverySample)assert.equal(e.dt_bench_membrane_occupancy(),32|(32<<8),'32 actual membrane voices + 32 active steal tails');
 }
 assert.equal(status[11],32);
 assert.equal(e.dt_bench_membrane_occupancy(),32|(32<<8));
};
for(let i=0;i<64;i++)e.dt_preview_on(i%16,48,8,3,32);
// Exhaustive occupancy validation during warm-up; timed checks at each block
// boundary, matching M10's placement of status assertions.
for(let i=0;i<100;i++)block(true);
const start=performance.now();for(let i=0;i<1000;i++)block();const us=performance.now()-start;
assert.equal(e.memory.buffer,memory);
console.log(`M11 membrane: ${us.toFixed(2)} us / 128 frames; 32 voices + 32 tails asserted (every warm-up sample / every timed block), six audible modes, strike, moving envelope/bounce, synced phase/pitch/volume, 16 strips, full lanes and FX; gate 950 us; load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
let failed=false;
try{runPrerollTests(module,contract,membraneBlob);}catch(error){failed=true;console.error(error);}
assert(us<950,`M11 membrane CPU gate: ${us.toFixed(2)} us`);
assert(!failed,'M11 preroll gate failed (see measurements above)');

}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
const contract=JSON.parse(fs.readFileSync(process.env.DT_CONTRACT??new URL('../../spec/contract.json',import.meta.url)));
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??new URL('../target/m11-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
runM11Tests(module,contract);
}
