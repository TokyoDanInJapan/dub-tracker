import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {neutral13} from './m14-neutral.mjs';
const contract=JSON.parse(fs.readFileSync('../spec/contract.json'));
const module=new WebAssembly.Module(fs.readFileSync('target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'));
assert.deepEqual(WebAssembly.Module.imports(module),[]);
const base=neutral13(fs.readFileSync('tests/fixtures/m15/sweep.dubt'),contract),offset=2368+3*256+4;
for(const [id,value] of [[3,1],[9,.3],[10,900],[18,1],[19,.4]])base.writeFloatLE(value,offset+id*4);
base.writeFloatLE(0,320+13*4);
function render(version,bias){
 const b=Buffer.from(base);b.writeUInt16LE(version,4);b.writeFloatLE(bias,offset+20*4);
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(48000,0),0);
 new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);
 const code=e.dt_load_song(b.length,1,1);
 if(version===14&&(!Number.isFinite(bias)||bias<0||bias>.4)){assert.notEqual(code,0);return null;}
 assert.equal(code,0);e.dt_preview_on(0,27,4,0,64);
 const l=new Float32Array(e.memory.buffer,e.dt_out_l(),128),r=new Float32Array(e.memory.buffer,e.dt_out_r(),128),pcm=Buffer.alloc(1024),h=createHash('sha256');
 for(let block=0;block<128;block++){assert.equal(e.dt_process(128),0);for(let i=0;i<128;i++){pcm.writeFloatLE(l[i],i*8);pcm.writeFloatLE(r[i],i*8+4);}h.update(pcm);}
 return h.digest('hex');
}
const reference=render(14,.2);
for(const b of [0,.1,.2,.3,.4,NaN,Infinity,-1,1])assert.equal(render(13,b),reference);
const hashes=[0,.1,.2,.3,.4].map(b=>render(14,b));assert.equal(new Set(hashes).size,5);
for(const b of [NaN,Infinity,-1,1])render(14,b);
console.log('M15 wasm: v13 reserved slots ignored, v14 bias honored/validated, v14 0.2 PCM identical to v13; import-free');
