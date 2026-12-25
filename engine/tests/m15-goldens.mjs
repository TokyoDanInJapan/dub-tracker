import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const capture=process.argv.includes('--capture'),root='tests/fixtures/m15/';
if(capture)assert(process.env.DT_WASM);
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??'target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'));
const results=[];
for(const name of ['deep-station','undertow','low-drift','halflight','pale-harbour','sweep']){
 const b=fs.readFileSync(`${root}${name}.dubt`),sweep=name==='sweep';
 const frames=sweep?101*8192:Math.ceil(48000*(b.readUInt16LE(18)*64*60/b.readFloatLE(20)/4+2));
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(48000,0),0);
 const load=mode=>{new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,mode,1),0);};load(1);if(!sweep)e.dt_play(0,0);
 const l=new Float32Array(e.memory.buffer,e.dt_out_l(),128),r=new Float32Array(e.memory.buffer,e.dt_out_r(),128),h=createHash('sha256'),pcm=Buffer.alloc(1024);
 const file=capture?fs.openSync(`${process.env.TMPDIR}/m15/${name}.wasm.f32le`,'wx'):null;
 let f=0;
 while(f<frames){
  if(sweep&&f%8192===0){b.writeFloatLE(f/8192/100,2368+3*256+4+19*4);load(0);if(f===0)e.dt_preview_on(0,27,4,0,64);}
  if(!sweep&&f===frames-96000)e.dt_stop();
  const n=Math.min(128,frames-f,!sweep&&f<frames-96000?frames-96000-f:128);assert.equal(e.dt_process(n),0);
  for(let i=0;i<n;i++){pcm.writeFloatLE(l[i],i*8);pcm.writeFloatLE(r[i],i*8+4);}h.update(pcm.subarray(0,n*8));if(file!==null)fs.writeSync(file,pcm,0,n*8);f+=n;
 }
 if(file!==null)fs.closeSync(file);
 const result={name,frames,sha256:h.digest('hex')};results.push(result);console.log(result);
}
if(capture)fs.writeFileSync(`${root}wasm.json`,JSON.stringify(results,null,2)+'\n',{flag:'wx'});else assert.deepEqual(results,JSON.parse(fs.readFileSync(`${root}wasm.json`)));
