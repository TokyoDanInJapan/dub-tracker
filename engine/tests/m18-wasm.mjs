import fs from 'node:fs';
import assert from 'node:assert/strict';
import {fixture18,eq,lanes18,insertId} from './m18-encoder.mjs';
const root=process.env.TMPDIR+'/m18',mod=new WebAssembly.Module(fs.readFileSync(root+'/m18-production.wasm'));
assert.deepEqual(WebAssembly.Module.imports(mod),[]);
const e=new WebAssembly.Instance(mod,{}).exports;assert.equal(e.dt_init(48000,0),0);const memory=e.memory.buffer;
const s=new Uint32Array(memory,e.dt_status(),98);
const load=(b,mode=1,rev=1)=>{new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);return e.dt_load_song(b.length,mode,rev);};
const f=fixture18({n:64,p:64,o:128,busy:[63],voice:'sub'});
for(let ch=0;ch<64;ch++)for(let slot=0;slot<4;slot++)eq(f,ch,slot,{2:3,3:1000,5:12,6:1});
lanes18(f);
assert.equal(load(f.b),0);assert.equal(s[0],7);assert.equal(e.dt_abi_version(),6);
for(let ch=0;ch<64;ch++)e.dt_preview_on(ch,33,4,0,32);
for(let i=0;i<2000;i++){if(i%50===0)for(let ch=0;ch<64;ch++){e.dt_set_live(insertId(ch,0,2),i%6);e.dt_set_live(insertId(ch,0,0),i%100?1:0);}
 assert.equal(e.dt_process(128),0);assert.equal(e.memory.buffer,memory);
 const a=new Float32Array(memory,e.dt_out_l(),128);assert(a.every(Number.isFinite));}
const small=fixture18({n:1});small.b[small.h]=5;[0,5,8,12,17].forEach((v,i)=>small.b[small.h+1+i]=v);
assert.equal(load(small.b,1,2),0);e.dt_preview_on(0,59,5,256,64);e.dt_process(1);assert.equal(s[11],5);
e.dt_panic();e.dt_preview_on(0,59,5,512,64);e.dt_process(1);assert.equal(s[11],0);
small.b[small.h+7]=1;assert.equal(load(small.b,0,3),-12);assert.equal(s[8],2);
assert.equal(memory,e.memory.buffer);
const sizes={};for(const build of ['m17','m18']){const m=new WebAssembly.Module(fs.readFileSync(root+'/'+build+'-production.wasm'));const x=new WebAssembly.Instance(m,{}).exports;x.dt_init(48000,0);sizes[build]=x.memory.buffer.byteLength;}
console.log(JSON.stringify({ok:true,memoryBytes:sizes,delta:sizes.m18-sizes.m17}));
