import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {fixture18,eq,insertId} from './m18-encoder.mjs';
const root=process.env.TMPDIR+'/m18',module=new WebAssembly.Module(fs.readFileSync(root+'/m18-bench.wasm')),results=[];
const uptime=()=>{try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}};
function fixture(n=64,p=64,o=128,song=64,points=512,busy=32){const f=fixture18({n,p,o,pattern:Math.min(n,64),song,points,busy:Array.from({length:Math.min(n,busy)},(_,i)=>i),voice:'sub',width:2,dense:true});for(let ch=0;ch<n;ch++){eq(f,ch,0,{3:933,4:-9,5:5});f.b.writeFloatLE(150,320+ch*128+26*4);f.b.writeFloatLE(.6,320+ch*128+10*4);f.b.writeFloatLE(3,320+ch*128+12*4);}
 let cursor=f.c+768*n*p+((p*2+3)&~3);for(let pat=0;pat<p;pat++)for(let ch=0;ch<Math.min(n,64);ch++){f.b.writeUInt16LE(insertId(ch,0,3),cursor);cursor+=132;}
 cursor+=4;for(let l=0;l<song;l++){f.b.writeUInt16LE(insertId(l%n,0,5),cursor);cursor+=8+points*4;}return f.b;}
function instance(b,sr){const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(sr,0),0);const memory=e.memory.buffer,s=new Uint32Array(memory,e.dt_status(),98);const load=(x=b,mode=1,rev=1)=>{new Uint8Array(memory,e.dt_upload_ptr(),x.length).set(x);return e.dt_load_song(x.length,mode,rev);};assert.equal(load(),0);return {e,memory,s,load};}
function run(label,fn){const before=uptime();console.log('BEFORE',label,before);let r;try{r=fn();}catch(error){r={pass:false,error:error.stack};}const after=uptime();results.push({label,...r,before,after});console.log(JSON.stringify(results.at(-1)));fs.writeFileSync(root+'/cpu-services.json',JSON.stringify(results)+'\n');}
for(const sr of [48000,96000])for(const n of [1,16,64])for(const variant of ['same-type','type-edit','invalid-final','maximum-small-maximum'])run(`service/${sr}/${n}/${variant}`,()=>{
 const max=fixture(n,64,128,Math.min(n,64),512),small=fixture(n,1,1,0,0),b=Buffer.from(max);if(n===64)assert.equal(max.length,3847492);
 if(variant==='invalid-final')b.writeUInt16LE(65535,b.length-2);
 if(variant==='type-edit'){// A spare slot has no lanes; add it atomically.
  const f={b,f:320+128*n};for(let ch=0;ch<n;ch++)eq(f,ch,3,{2:3,6:1});
 }
 const {e,memory,load,s}=instance(max,sr),times=[],cold=[];
 for(let i=0;i<110;i++){
  assert.equal(load(max,1,1),0);e.dt_play(0,0);
  const target=variant==='maximum-small-maximum'&&i%2===0?small:b;
  const t=performance.now();const code=load(target,0,2);assert.equal(e.dt_process(128),0);const us=(performance.now()-t)*1000;
  assert.equal(code,variant==='invalid-final'?-13:0);assert.equal(s[8],variant==='invalid-final'?1:2);
  (i<10?cold:times).push(us);assert.equal(memory,e.memory.buffer);
 }
 const peakUs=Math.max(...times),meanUs=times.reduce((a,b)=>a+b)/times.length;return {bytes:max.length,cold,times,peakUs,meanUs,pass:peakUs<128/sr*1e6};
});
for(const busy of [16,32])for(const [song,points] of [[64,512],[8,4096],[64,0]])for(const chase of [0,1])run(`prefix/${busy}/${song}/${points}/${chase}`,()=>{
 const b=fixture(64,64,128,song,points,busy);b.writeFloatLE(chase,64+56*4);const {e,memory,s}=instance(b,48000);let peakUs=0,totalMs=0;const samples=[];
 for(let i=0;i<20;i++){const t0=performance.now();assert.equal(e.dt_play_chased(127,63,i+1),0);let peak=0,callbacks=0;while(s[88]===1){const t=performance.now();e.dt_process(128);peak=Math.max(peak,(performance.now()-t)*1000);assert(++callbacks<10000);}const total=performance.now()-t0;samples.push({peakUs:peak,totalMs:total,callbacks});if(i>=10){peakUs=Math.max(peakUs,peak);totalMs=Math.max(totalMs,total);}}
 assert.equal(memory,e.memory.buffer);return {peakUs,totalMs,samples,pass:peakUs<900&&totalMs<100};
});
for(const busy of [16,32])for(const sr of [48000,96000])for(const rows of [16,32])run(`preroll/${busy}/${sr}/${rows}`,()=>{
 const b=fixture(64,4,4,64,128,busy),{e,memory,s}=instance(b,sr),samples=[];let peakUs=0;
 for(let i=0;i<20;i++){assert.equal(e.dt_play_chased_preroll(2,0,i+1,rows),0);let peak=0,callbacks=0;while(s[88]===1){const t=performance.now();e.dt_process(128);peak=Math.max(peak,(performance.now()-t)*1000);assert(++callbacks<10000);}samples.push({peakUs:peak,callbacks});if(i>=10)peakUs=Math.max(peakUs,peak);}
 assert.equal(memory,e.memory.buffer);return {peakUs,samples,pass:peakUs<(sr===48000?2000:1000)};
});
