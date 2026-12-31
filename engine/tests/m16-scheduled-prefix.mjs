import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import {fixture} from './m16-encoder.mjs';
const base=process.env.TMPDIR+'/m16',root=process.env.M16_RESULTS??base,module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??'target/m16-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm')),results=[];
const wait=new Int32Array(new SharedArrayBuffer(4));
function uptime(){try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}}
for(const busyCount of [16,32])for(const [song,points] of [[64,512],[8,4096],[64,0]])for(const chase of [0,1]){
 const b=fixture({n:64,p:64,o:128,pattern:64,song,points,dense:true,turnover:true,busy:Array.from({length:busyCount},(_,i)=>i),voice:'sub',width:2});b.writeFloatLE(chase,64+56*4);const sha256=createHash('sha256').update(b).digest('hex');const path=root+'/gates/'+sha256+'.dubt';if(!fs.existsSync(path))fs.writeFileSync(path,b,{flag:'wx'});
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(48000,0),0);new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,1),0);const s=new Uint32Array(e.memory.buffer,e.dt_status(),98),before=uptime(),trials=[];
 for(let trial=0;trial<20;trial++){const start=performance.now();assert.equal(e.dt_play_chased(127,63,trial),0);let peakUs=0,launchUs=0;for(let i=0;i<33;i++){const deadline=start+(i+1)*128/48;let remain=deadline-performance.now();while(remain>0){Atomics.wait(wait,0,0,remain);remain=deadline-performance.now();}const t=performance.now();assert.equal(e.dt_process(128),0);const elapsed=(performance.now()-t)*1000;if(i<32)peakUs=Math.max(peakUs,elapsed);else launchUs=elapsed;}assert.equal(s[88],2);trials.push({peakUs,launchUs,totalMs:performance.now()-start});}
 const warmed=trials.slice(10),peakUs=Math.max(...warmed.map(r=>r.peakUs)),totalMs=Math.max(...warmed.map(r=>r.totalMs));const r={family:'scheduled-prefix',busyCount,song,points,chase,sha256,peakUs,totalMs,trials,before,after:uptime(),pass:peakUs<900&&totalMs<100};results.push(r);console.log(JSON.stringify(r));fs.writeFileSync(root+'/scheduled-prefix.json',JSON.stringify(results,null,2)+'\n');
}
if(results.some(r=>!r.pass))process.exitCode=1;
