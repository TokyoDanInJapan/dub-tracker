import fs from 'node:fs';
import assert from 'node:assert/strict';
import {workload} from './m14-encoder.mjs';
const c=JSON.parse(fs.readFileSync(new URL('../../spec/contract.json',import.meta.url))),module=new WebAssembly.Module(fs.readFileSync(new URL('../target/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
function render(knock){
 const b=workload(c,{pattern:0,song:0,width:0,oversampling:0}),t=c.instrumentTypes.find(t=>t.id===1);
 b.writeUInt32LE(1,28);for(const p of [...c.instrumentCommonParams,...t.params])b.writeFloatLE(t.defaults[p.key]??p.default,2368+4+p.index*4);b.writeFloatLE(knock,2368+4+18*4);
 for(const [id,v] of [[0,1],[20,0],[22,1],[16,0],[8,0],[13,0],[46,0],[49,0],[54,0]])b.writeFloatLE(v,64+id*4);
 for(const [id,v] of [[0,1],[1,0],[2,18000],[3,0],[4,0],[5,0],[6,0],[10,0],[13,0],[17,0],[19,0]])b.writeFloatLE(v,320+id*4);
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(48000,0),0);new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,1),0);e.dt_preview_on(0,36,1,0,64);
 const out=new Float32Array(2400),left=new Float32Array(e.memory.buffer,e.dt_out_l(),128);for(let f=0;f<2400;f+=128){const n=Math.min(128,2400-f);e.dt_process(n);out.set(left.subarray(0,n),f);}return out;
}
function band(x,lo,hi){let power=0;for(let hz=Math.ceil(lo/20)*20;hz<=hi;hz+=20){let re=0,im=0;for(let i=0;i<x.length;i++){const a=2*Math.PI*hz*i/48000;re+=x[i]*Math.cos(a);im-=x[i]*Math.sin(a);}power+=re*re+im*im;}return power;}
const a=render(0),b=render(.305),trebleDb=10*Math.log10(band(b,600,1500)/band(a,600,1500)),bassDb=10*Math.log10(band(b,90,150)/band(a,90,150));
console.log({knock:.305,trebleDb,bassDb});assert(Math.abs(trebleDb-8)<=.2);assert(Math.abs(bassDb)<.1);
