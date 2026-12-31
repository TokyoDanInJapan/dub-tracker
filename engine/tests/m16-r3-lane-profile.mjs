// Frozen M16 ordinary/overload gates, separate from the retained M15 A/B matrix.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {fixture,channelId} from './m16-encoder.mjs';
const base=process.env.TMPDIR+'/m16',root=process.env.M16_RESULTS??base,wasm=process.env.DT_WASM??'target/m16-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm';
const module=new WebAssembly.Module(fs.readFileSync(wasm)),results=[],failures=[],inputs=[];
const sets={A16:Array.from({length:16},(_,i)=>i),B16:Array.from({length:16},(_,i)=>48+i),A32:Array.from({length:32},(_,i)=>i),B32:Array.from({length:32},(_,i)=>32+i),ALL:Array.from({length:64},(_,i)=>i)};
function freeze(label,b){const hash=createHash('sha256').update(b).digest('hex');const path=root+'/gates/'+hash+'.dubt';if(!fs.existsSync(path))fs.writeFileSync(path,b,{flag:'wx'});inputs.push({label,bytes:b.length,sha256:hash});return b;}
fs.mkdirSync(root+'/gates',{recursive:true});
function instance(b,sr=48000){const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(sr,4096),0);const memory=e.memory.buffer,s=new Uint32Array(memory,e.dt_status(),98);const load=(bytes=b,mode=1)=>{new Uint8Array(memory,e.dt_upload_ptr(),bytes.length).set(bytes);return e.dt_load_song(bytes.length,mode,77);};assert.equal(load(),0);return {e,s,memory,load};}
function uptime(){try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}}
function run(label,fn){const before=uptime();let r;try{r=fn();}catch(error){r={error:error.stack,pass:false};}const after=uptime();r={label,...r,before,after,load:os.loadavg()};results.push(r);if(!r.pass)failures.push(label);fs.writeFileSync(root+'/gates-progress.json',JSON.stringify({wasm:createHash('sha256').update(fs.readFileSync(wasm)).digest('hex'),inputs,results,failures},null,2)+'\n');console.log(JSON.stringify(r));}
function audio(label,options,variant='steady'){
 const b=freeze(label,fixture({...options,sampler:variant==='tails'&&!!options.busy?.length})),{e,s,memory}=instance(b),busy=options.busy??[],slots=variant==='tails'&&busy.length?[1,4,5,8,16]:options.voice==='kick'?[1]:options.voice==='stab'?[5]:options.voice==='membrane'?[8]:options.voice==='mixed'?[1,4,5,8]:[4];let serial=0;
 if(variant==='tails'&&busy.length){assert.equal(e.dt_sample_alloc(0,1024,1,48000),0);const samples=new Float32Array(memory,e.dt_upload_ptr(),1024);for(let i=0;i<samples.length;i++)samples[i]=.2*Math.sin(i*.1);assert.equal(e.dt_sample_write(0,0,1024),0);assert.equal(e.dt_sample_commit(0),0);}
 const hit=()=>{const ch=busy[serial%busy.length],slot=slots[serial%slots.length];serial++;e.dt_preview_on(ch,33,slot,options.triadHalf&&busy.indexOf(ch)<8?1:options.chord&&slot===5?4:0,32);};
 if(variant==='tails'&&!busy.length){e.dt_preview_on(0,33,4,0,32);for(let i=0;i<100;i++)e.dt_process(128);e.dt_preview_off(0);for(let i=0;i<16000;i++)e.dt_process(128);}
 if(variant!=='stopped')e.dt_play(0,0);
 if(busy.length)for(let i=0;i<32;i++)hit();
 const block=i=>{if(variant==='tails'&&busy.length){if(i===104)assert.equal(e.dt_sample_free(0),0);if(i%80===0){for(let k=0;k<32;k++)hit();}if(i%80===8)for(const ch of busy)e.dt_preview_off(ch);if(i%80===16||i%80===48)for(const ch of busy){e.dt_set_live(channelId(ch,24),i%80===16?1:30);e.dt_set_live(channelId(ch,23),i%80===16?8000:100);}if(i%160===100)for(const ch of busy)e.dt_set_live(channelId(ch,22),0);if(i%160===140)for(const ch of busy)e.dt_set_live(channelId(ch,22),2);}
  if(variant==='steals'||variant==='overload'){for(let j=0;j<128;j++){hit();assert.equal(e.dt_process(1),0);}assert.equal(e.dt_bench_occupancy(),32|(32<<8));}
  else {if(variant==='percussive')for(let j=0;j<32;j++)hit();assert.equal(e.dt_process(128),0);}
 };
 let maxStrips=0;
 for(let i=0;i<100;i++){block(i);maxStrips=Math.max(maxStrips,e.dt_bench_strip_count());}
 if((variant==='percussive'||variant==='steady'&&['sub','stab'].includes(options.voice))&&busy.length){assert.equal(e.dt_bench_occupancy(),options.triadHalf?32:busy.length);assert.equal(e.dt_bench_strip_count(),busy.length);}
 if(variant==='tails'&&busy.length===64)assert.equal(maxStrips,64);
 if(options.pattern===64&&options.song===64&&options.lanes!=='retained'&&options.mode!=='masked'){assert.equal(e.dt_bench_lane_counts()&255,128);assert.equal(e.dt_bench_lane_counts()>>>8,128);}
 let meanUs=0,peakUs=0;
 for(let i=0;i<1000;i++){const t=performance.now();block(i+100);const us=(performance.now()-t)*1000;meanUs+=us/1000;peakUs=Math.max(peakUs,us);}
 assert.equal(e.memory.buffer,memory);for(const ptr of [e.dt_out_l(),e.dt_out_r()])assert(new Float32Array(memory,ptr,128).every(Number.isFinite));
 return {family:'audio',...options,variant,occupancy:e.dt_bench_occupancy(),strips:e.dt_bench_strip_count(),maxStrips,flags:s[9],meanUs,peakUs,pass:variant==='overload'||meanUs<950};
}
function prefix(label,options,chase){
 const b=fixture({...options,n:64,p:64,o:128,pattern:64,dense:true,turnover:true});b.writeFloatLE(chase,64+56*4);freeze(label,b);const {e,s,memory}=instance(b);let peakUs=0,totalMs=0,scheduledMs=0,cold=[];
 for(let trial=0;trial<20;trial++){const t0=performance.now();assert.equal(e.dt_play_chased(127,63,trial+1),0);let overrun=0,peak=0;for(let i=0;i<32;i++){const t=performance.now();assert.equal(e.dt_process(128),0);const ms=performance.now()-t;assert.equal(s[88],1);peak=Math.max(peak,ms*1000);overrun+=Math.max(0,ms-128/48);}const t=performance.now();assert.equal(e.dt_process(128),0);const launch=performance.now()-t;assert.equal(s[88],2);const total=performance.now()-t0,scheduled=33*128/48+overrun+launch;if(trial<10)cold.push({peakUs:peak,totalMs:total,scheduledMs:scheduled});else{peakUs=Math.max(peakUs,peak);totalMs=Math.max(totalMs,total);scheduledMs=Math.max(scheduledMs,scheduled);}}
 assert.equal(e.memory.buffer,memory);return {family:'prefix',...options,chase,peakUs,totalMs,scheduledMs,cold,pass:peakUs<900&&totalMs<100&&scheduledMs<100};
}
function preroll(label,options,sr,rows,chase){const b=fixture({...options,n:64,p:4,o:4,pattern:64,song:64,points:128,dense:true,width:2});b.writeFloatLE(chase,64+56*4);freeze(label,b);const {e,s,memory}=instance(b,sr);let peakUs=0,cold=[],callbacks=0;for(let trial=0;trial<20;trial++){assert.equal(e.dt_play_chased_preroll(2,0,trial+1,rows),0);let peak=0,n=0;while(s[88]===1){const t=performance.now();assert.equal(e.dt_process(128),0);peak=Math.max(peak,(performance.now()-t)*1000);assert(++n<20000);}callbacks=n;if(trial<10)cold.push(peak);else peakUs=Math.max(peakUs,peak);}assert.equal(memory,e.memory.buffer);return {family:'preroll',...options,sr,rows,chase,peakUs,cold,callbacks,occupancy:e.dt_bench_peak_occupancy(),pass:peakUs<(sr===48000?2000:1000)};}
function service(label,sr,n,kind,mode,hidden){const max=fixture(n===1?{n}: {n,p:64,o:128,pattern:64,song:64,points:512,busy:sets.A32.filter(ch=>ch<n),dense:true,width:2,lanes:n===16?'retained':'expanded'});const b=kind==='maximum'?Buffer.from(max):kind==='invalid-final-record'?Buffer.from(max):kind==='count-change'?fixture({n:n===64?1:64}):fixture({n});freeze(label+'/setup',max);if(kind==='invalid-final-record')b.writeUInt16LE(65535,b.length-2);freeze(label,b);const {e,load,memory}=instance(max,sr);let peakUs=0,copyPeakUs=0,decodePeakUs=0,copyDecodePeakUs=0,audioPeakUs=0,meanUs=0;for(let i=0;i<110;i++){assert.equal(load(max,1),0);if(hidden){e.dt_play_chased_preroll(n===1?0:127,63,99,16);e.dt_process(128);}else e.dt_play(0,0);if(i%2===0){assert.equal(e.dt_sample_alloc(0,1024,1,sr),0);new Float32Array(memory,e.dt_upload_ptr(),1024).fill(.1);assert.equal(e.dt_sample_write(0,0,1024),0);assert.equal(e.dt_sample_commit(0),0);}const t0=performance.now();new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);const tc=performance.now(),code=e.dt_load_song(b.length,mode,77),t1=performance.now();assert.equal(e.dt_process(128),0);const t2=performance.now();assert.equal(code===0,kind!=='invalid-final-record'&&!(kind==='count-change'&&mode===0));if(i>=10){copyPeakUs=Math.max(copyPeakUs,(tc-t0)*1000);decodePeakUs=Math.max(decodePeakUs,(t1-tc)*1000);copyDecodePeakUs=Math.max(copyDecodePeakUs,(t1-t0)*1000);audioPeakUs=Math.max(audioPeakUs,(t2-t1)*1000);peakUs=Math.max(peakUs,(t2-t0)*1000);meanUs+=(t2-t0)*10;}}assert.equal(memory,e.memory.buffer);return {family:'service',sr,n,kind,mode,hidden,bytes:b.length,copyPeakUs,decodePeakUs,copyDecodePeakUs,audioPeakUs,peakUs,meanUs,pass:peakUs<128/sr*1e6};}

for(let i=0;i<8;i++) console.log(JSON.stringify(audio("profile",{n:64,busy:sets.A32,voice:"sub",width:2,pattern:64,song:64,mode:"distinct",points:64})));
