// Diagnostic only: repeat the frozen 128-lane prefix or maximum edit input.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {workload} from '../tests/m14-encoder.mjs';
const c=JSON.parse(fs.readFileSync(new URL('../../spec/contract.json',import.meta.url)));
const m=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??new URL('../target/m14-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
const b=workload(c,{dense:true,turnover:true});b.writeFloatLE(Number(process.env.CHASE??0),64+56*4);
const e=new WebAssembly.Instance(m,{}).exports;assert.equal(e.dt_init(48000,0),0);
new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,1),0);
const s=new Uint32Array(e.memory.buffer,e.dt_status(),48),start=performance.now();
for(let trial=0;trial<Number(process.env.TRIALS??200);trial++){
 if(process.env.PROFILE_SERVICE){new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,0,trial),0);}
 else {e.dt_play_chased(127,63,trial);while(s[40]===1)e.dt_process(128);}
}
console.log({chase:process.env.CHASE??0,ms:performance.now()-start});
