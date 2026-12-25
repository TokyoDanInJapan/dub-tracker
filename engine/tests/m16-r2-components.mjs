// Same maximum-blob service operations, with diagnostic phase boundaries.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {fixture} from './m16-encoder.mjs';
const wasm=process.env.DT_WASM;const paths={originalDecoder:wasm.replace(/[^/]+$/, 'original-decoder.wasm'),final:wasm};const modules=Object.fromEntries(Object.entries(paths).map(([k,v])=>[k,new WebAssembly.Module(fs.readFileSync(v))]));
const b=fixture({n:64,p:64,o:128,pattern:64,song:64,points:512,busy:Array.from({length:32},(_,i)=>i),dense:true,width:2});
assert.equal(b.length,3830980);
function uptime(){try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}}
const results=[];
for(let pair=0;pair<5;pair++)for(const sr of [48000,96000])for(const mode of [0,1])for(const hidden of [false,true])for(const build of pair%2?['final','originalDecoder']:['originalDecoder','final']){
 const module=modules[build];
 const before=uptime();
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(sr,4096),0);
 const memory=e.memory.buffer;
 const records=[];
 for(let i=0;i<110;i++){
  new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,77),0);
  if(hidden){e.dt_play_chased_preroll(127,63,99,16);e.dt_process(128);}else e.dt_play(0,0);
  if(i%2===0){assert.equal(e.dt_sample_alloc(0,1024,1,sr),0);new Float32Array(memory,e.dt_upload_ptr(),1024).fill(.1);assert.equal(e.dt_sample_write(0,0,1024),0);assert.equal(e.dt_sample_commit(0),0);}
  const t0=performance.now();new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);const t1=performance.now();
  const a=e.dt_bench_decode_load(b.length,mode),t2=performance.now();
  const c=e.dt_bench_apply_load(mode,77),t3=performance.now();
  assert.equal(e.dt_process(128),0);const t4=performance.now();assert.equal(a,0);assert.equal(c,0);
  if(i>=10)records.push({copy:(t1-t0)*1000,decode:(t2-t1)*1000,apply:(t3-t2)*1000,process:(t4-t3)*1000,total:(t4-t0)*1000});
 }
 results.push({pair,build,sr,mode,hidden,before,after:uptime(),records});
}
fs.writeFileSync(process.env.M16_RESULTS+'/components.json',JSON.stringify({paths,results},null,2)+'\n');
