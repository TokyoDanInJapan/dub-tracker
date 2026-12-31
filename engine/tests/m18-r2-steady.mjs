// Production-only fine-grained A/B: identical 128-frame calls, interleave 20
// calls per build to bound SMT/frequency drift; no observations are discarded.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {fixture18,eq} from './m18-encoder.mjs';
import {fixture} from './m16-encoder.mjs';
const root=process.env.M18_RESULTS??process.env.TMPDIR+'/m18/round2',paths={m17:process.env.HOME+'/.cache/dub-techno-sep/wasm/m17-915024cc.wasm',r1:process.env.HOME+'/.cache/dub-techno-sep/wasm/m18-186af57b.wasm',r2:process.env.DT_WASM};
const modules=Object.fromEntries(Object.entries(paths).map(([k,p])=>[k,new WebAssembly.Module(fs.readFileSync(p))]));
const uptime=()=>{try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}};
const results=[];
for(let pair=0;pair<5;pair++)for(const width of [0,2]){
 const before=uptime(),busy=Array.from({length:Number(process.env.BUSY??16)},(_,i)=>i),options={n:Number(process.env.N??16),busy,pattern:Number(process.env.PATTERN??0),song:Number(process.env.SONG??0),points:64,voice:'sub',width,oversampling:0},runs=[];
 for(const slots of (process.env.SLOTS??'0,1,4').split(',').map(Number))for(const [build,module] of Object.entries(modules)){
  if(build==='m17'&&slots)continue;const f=fixture18(options);for(const ch of busy)for(let slot=0;slot<slots;slot++)eq(f,ch,slot,{3:933,4:-9,5:5});const b=slots?f.b:fixture(options),e=new WebAssembly.Instance(module,{}).exports;
  assert.equal(e.dt_init(48000,0),0);new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,1),0);e.dt_play(0,0);for(const ch of busy)e.dt_preview_on(ch,33,4,0,32);for(let i=0;i<Number(process.env.WARMUP??1000);i++)e.dt_process(128);runs.push({e,build,slots,times:[]});
 }
 for(let chunk=0;chunk<50;chunk++)for(const r of pair%2?[...runs].reverse():runs)for(let i=0;i<20;i++){const t=performance.now();const code=r.e.dt_process(128);r.times.push((performance.now()-t)*1000);assert.equal(code,0);}
 const after=uptime();for(const r of runs){const row={pair,width,slots:r.slots,build:r.build,before,after,meanUs:r.times.reduce((a,b)=>a+b)/r.times.length,peakUs:Math.max(...r.times)};results.push(row);console.log(JSON.stringify(row));}
 fs.writeFileSync(root+'/'+(process.env.RESULT??'steady')+'.json',JSON.stringify(results,null,2));
}
