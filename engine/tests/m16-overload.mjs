// Determinism is a functional requirement even where the CPU limit is diagnostic.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fixture} from './m16-encoder.mjs';
const wasm=process.env.DT_WASM??'target/wasm32-unknown-unknown/release/dubtracker_engine.wasm';
const module=new WebAssembly.Module(fs.readFileSync(wasm));
for(const voice of ['mixed','stab','sub']){
 const b=fixture({n:64,busy:Array.from({length:64},(_,i)=>i),voice,width:2,pattern:64,song:64,points:64,dense:true});
 const instances=Array.from({length:2},()=>{
  const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(48000,0),0);
  new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,1),0);e.dt_play(0,0);
  return {e,l:new Float32Array(e.memory.buffer,e.dt_out_l(),1),r:new Float32Array(e.memory.buffer,e.dt_out_r(),1),s:new Uint32Array(e.memory.buffer,e.dt_status(),98)};
 });
 const slots=voice==='mixed'?[1,4,5,8]:voice==='stab'?[5]:[4],h=createHash('sha256'),pcm=Buffer.alloc(8);
 const hit=(serial)=>{const ch=serial%64,slot=slots[serial%slots.length];for(const x of instances)x.e.dt_preview_on(ch,33,slot,voice==='stab'?4:0,32);};
 for(let i=0;i<32;i++)hit(i);
 for(let frame=0;frame<16384;frame++){
  hit(frame+32);for(const x of instances){assert.equal(x.e.dt_process(1),0);assert(Number.isFinite(x.l[0])&&Number.isFinite(x.r[0]));}
  const [a,z]=instances;assert(Object.is(a.l[0],z.l[0])&&Object.is(a.r[0],z.r[0]));assert.deepEqual(a.s,z.s);
  pcm.writeFloatLE(a.l[0],0);pcm.writeFloatLE(a.r[0],4);h.update(pcm);
 }
 const s=instances[0].s;assert.equal(s[11],32);assert.equal(s[10],0xffffffff);assert.equal(s[96],0xffffffff);assert(s[9]&2);
 console.log(JSON.stringify({voice,inputSha256:createHash('sha256').update(b).digest('hex'),frames:16384,pcmSha256:h.digest('hex'),flags:s[9],activeVoices:s[11]}));
}
