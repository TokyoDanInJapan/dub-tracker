// Frozen M14 workload matrix. Keep all measurements, including failed gates.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {workload} from '../tests/m14-encoder.mjs';
import {runPrerollTests} from './m14-r4-preroll.mjs';
const contract=JSON.parse(fs.readFileSync(new URL('../../spec/contract.json',import.meta.url)));
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??new URL('../target/m14-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
const results=[],failures=[];
function gate(ok,label){if(!ok){failures.push(label);console.error('GATE FAILED:',label);}}
function record(r){r.load=os.loadavg();results.push(r);console.log(JSON.stringify(r));}
function instance(b,sr=48000){
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(sr,4096),0);const memory=e.memory.buffer,s=new Uint32Array(memory,e.dt_status(),48);
 const load=(bytes=b,mode=1)=>{new Uint8Array(memory,e.dt_upload_ptr(),bytes.length).set(bytes);return e.dt_load_song(bytes.length,mode,77);};assert.equal(load(),0);
 return {e,s,memory,load};
}
function audio(options,variant='normal'){
 const b=workload(contract,options),{e,memory,load}=instance(b),kind=options.voice??'mixed',steals=variant==='steals',edits=variant==='edits',rows=variant==='rows';
 if(rows){b.writeFloatLE(240,20);assert.equal(load(b),0);}
 e.dt_play(rows?127:0,rows?62:0);
 const slots=kind==='kick'?[1]:kind==='membrane'?[8]:kind==='stab'?[5]:[1,4,5,6];let serial=0;
 function hit(){const slot=slots[serial%slots.length];if(options.scale)e.dt_bench_preview_scaled(serial++%16,33,slot,slot===5?4:0,32,options.scale);else e.dt_preview_on(serial++%16,33,slot,slot===5?4:0,32);}
 for(let i=0;i<128;i++){hit();e.dt_process(1);}
 // Normal worklet calls restore held voices at each block; one-frame stress
 // separately maintains all 32 steal tails throughout all 128 samples.
 const block=(check=false)=>{
  if(steals){for(let i=0;i<128;i++){hit();assert.equal(e.dt_process(1),0);if(check){assert.equal(e.dt_bench_occupancy(),32|(32<<8));if(kind==='kick')assert.equal(e.dt_bench_kick_occupancy(),32|(32<<8));}}}
  else {for(let i=0;i<32;i++)hit();assert.equal(e.dt_process(128),0);}
  if(steals){assert.equal(e.dt_bench_occupancy(),32|(32<<8));if(kind==='kick')assert.equal(e.dt_bench_kick_occupancy(),32|(32<<8));}
 };
 const count=(options.mode==='masked'?Math.max(options.pattern??64,options.song??64):(options.pattern??64)+(options.song??64));
 const edit=i=>{
  if(rows&&i%128===0){e.dt_set_loop_pattern(i%256===0?1:0);e.dt_play(i%256===0?0:127,62);}
  if(!edits)return;
  for(let ch=0;ch<16;ch++){e.dt_set_live(278+32*ch,i%4===0?0:i%2?1:2);e.dt_set_live(279+32*ch,i%2?100:8000);e.dt_set_live(280+32*ch,i%2?1:30);e.dt_set_live(257+32*ch,(i%101)/50-1);}
  if(kind==='kick'){b.writeFloatLE(i%2?1:.305,2368+4+18*4);b.writeFloatLE(i%2?.002:.1,2368+4+20*4);assert.equal(load(b,0),0);}
 };
 for(let i=0;i<100;i++){edit(i);block(true);}
 if(!rows){assert.equal(e.dt_bench_lane_counts()&255,count);if(count===128&&options.mode!=='masked')assert.equal(e.dt_bench_lane_counts()>>>8,79);}
 let meanUs=0,peakUs=0,editMeanUs=0;
 for(let i=0;i<1000;i++){
  let t=performance.now();edit(i);editMeanUs+=(performance.now()-t);
  t=performance.now();block();const dt=(performance.now()-t)*1000;meanUs+=dt/1000;peakUs=Math.max(peakUs,dt);
 }
 assert.equal(e.memory.buffer,memory);
 record({family:'audio',variant,...options,effectiveLanes:e.dt_bench_lane_counts()&255,exponentialLanes:e.dt_bench_lane_counts()>>>8,meanUs,peakUs,editMeanUs});gate(meanUs<950,`audio ${JSON.stringify(options)}/${variant}: ${meanUs} us`);
}
function tails(oversampling) {
 const b=workload(contract,{pattern:0,song:0,width:2,voice:'kick',oversampling}),{e,memory}=instance(b);
 let sum=0,peakUs=0;
 for(let i=0;i<1100;i++){
  const t=performance.now();
  const phase=i%400;
  if(phase===0){for(let ch=0;ch<16;ch++){e.dt_set_live(278+ch*32,2);e.dt_set_live(280+ch*32,30);e.dt_preview_on(ch,36,1,0,64);}}
  if(phase===8)for(let ch=0;ch<16;ch++)e.dt_preview_off(ch);
  if(phase===100)for(let ch=0;ch<16;ch++)e.dt_set_live(278+ch*32,0);
  if(phase===300)for(let ch=0;ch<16;ch++){e.dt_set_live(280+ch*32,1);e.dt_set_live(279+ch*32,8000);}
  e.dt_process(128);const us=(performance.now()-t)*1000;if(i>=100){sum+=us/1000;peakUs=Math.max(peakUs,us);}
 }
 assert.equal(memory,e.memory.buffer);record({family:'width-release-tails-settled-zero',oversampling,meanUs:sum,peakUs});gate(sum<950,`width tails ${oversampling}: ${sum}`);
}
function prefix(options,chase){
 const b=workload(contract,{...options,dense:true,turnover:true});b.writeFloatLE(chase,64+56*4);
 const {e,s,memory}=instance(b);let peakUs=0,totalMs=0,scheduledMs=0,launchUs=0;
 // Warm ten complete traversals; retain every timed traversal thereafter.
 for(let trial=0;trial<20;trial++){
  const t0=performance.now();assert.equal(e.dt_play_chased(127,63,trial+1),0);let overrun=0;
  for(let i=0;i<32;i++){const t=performance.now();assert.equal(e.dt_process(128),0);const ms=performance.now()-t;assert.equal(s[40],1);if(trial>=10){peakUs=Math.max(peakUs,ms*1000);overrun+=Math.max(0,ms-128/48);}}
  const t=performance.now();assert.equal(e.dt_process(128),0);const launch=performance.now()-t;assert.equal(s[40],2);
  if(trial>=10){launchUs=Math.max(launchUs,launch*1000);totalMs=Math.max(totalMs,performance.now()-t0);scheduledMs=Math.max(scheduledMs,33*128/48+overrun+launch);}
 }
 assert.equal(memory,e.memory.buffer);record({family:'prefix',...options,chase,peakUs,totalMs,scheduledMs,launchUs});gate(peakUs<900,`prefix ${JSON.stringify(options)}/${chase} peak ${peakUs}`);gate(totalMs<100&&scheduledMs<100,`prefix 100 ms ${JSON.stringify(options)}/${chase}`);
}
function service(sr){
 const max=workload(contract,{dense:true}),sparse=workload(contract,{pattern:0,song:0}),legacy=fs.readFileSync(new URL('../tests/fixtures/m13/v1.dubt',import.meta.url));
 const bad=Buffer.from(max);bad[bad.length-1]=255;bad[bad.length-2]=255;
 const {e,load,memory}=instance(max,sr);e.dt_play(0,0);
 for(const hidden of [false,true])for(const mode of [0,1])for(const [label,b,rejected] of [['maximum',max,false],['sparse',sparse,false],['legacy',legacy,false],['last-record-rejected',bad,true]]){
  let copyDecodePeakUs=0,audioPeakUs=0,servicePeakUs=0,meanUs=0;
  for(let i=0;i<110;i++){
   assert.equal(load(max,1),0);if(hidden){e.dt_play_chased_preroll(127,63,99,16);e.dt_process(128);}else e.dt_play(0,0);
   // Sample upload interleave shares the same area and stays serial.
   if(i%2===0){assert.equal(e.dt_sample_alloc(0,1024,1,sr),0);new Float32Array(memory,e.dt_upload_ptr(),1024).fill(.1);assert.equal(e.dt_sample_write(0,0,1024),0);assert.equal(e.dt_sample_commit(0),0);}
   const t0=performance.now(),code=load(b,mode),t1=performance.now();assert.equal(e.dt_process(128),0);const t2=performance.now();
   if(rejected)assert.notEqual(code,0);else assert.equal(code,0);
   if(i>=10){copyDecodePeakUs=Math.max(copyDecodePeakUs,(t1-t0)*1000);audioPeakUs=Math.max(audioPeakUs,(t2-t1)*1000);servicePeakUs=Math.max(servicePeakUs,(t2-t0)*1000);meanUs+=(t2-t0)*10;}
  }
  record({family:'service',sr,hidden,mode,blob:label,bytes:b.length,copyDecodePeakUs,audioPeakUs,servicePeakUs,meanUs,deadlineUs:128/sr*1e6});gate(servicePeakUs<128/sr*1e6,`service ${sr}/${hidden}/${mode}/${label}: ${servicePeakUs}`);
 }
}
function safe(label,fn){try{fn();}catch(error){failures.push(`${label}: ${error.message}`);console.error(label,error.stack);}}
console.log('M14 gate start',new Date().toISOString(),os.loadavg());
for(const [pattern,song] of [[0,0],[8,8],[64,0],[0,64],[64,64]])safe('scaling',()=>audio({pattern,song,width:0}));
for(const mode of ['identical','constant','step','masked'])safe(mode,()=>audio({pattern:64,song:64,mode,width:0}));
for(const width of [1,2])for(const oversampling of [0,1])safe('width',()=>audio({pattern:64,song:64,width,oversampling},'edits'));
for(const knock of [.305,1])for(const decay of [.002,.1])for(const scale of [.0625,15.9375])safe('knock extremes',()=>audio({pattern:0,song:0,width:0,voice:'kick',knock,decay,scale},'steals'));
for(const voice of ['kick','mixed','stab','membrane'])for(const variant of ['normal','steals'])safe('combined',()=>audio({pattern:64,song:64,width:2,voice},variant));
for(const os of [0,1])safe('tails',()=>tails(os));
safe('knock live',()=>audio({pattern:64,song:64,width:1,voice:'kick'},'edits'));
safe('boundaries',()=>audio({pattern:64,song:64,width:2,dense:true,turnover:true},'rows'));
for(const options of [{pattern:64,song:64,points:512},{pattern:64,song:8,points:4096},{pattern:64,song:64,points:0}])for(const chase of [0,1])safe('prefix',()=>prefix(options,chase));
safe('preroll occupancy',()=>{for(const sr of [48000,96000]){const {e,s}=instance(workload(contract,{dense:true,voice:'preroll'}),sr);e.dt_play_chased_preroll(2,0,1,16);while(s[40]===1)e.dt_process(128);assert.equal(e.dt_bench_peak_occupancy(),32|(32<<8));record({family:'preroll-occupancy',sr,peak:e.dt_bench_peak_occupancy()});}});
safe('preroll',()=>runPrerollTests(module,contract,()=>workload(contract,{dense:true,voice:'preroll'}),r=>{record({family:'preroll',...r});gate(r.peakMs<(r.sr===48000?2:1),`preroll ${r.sr}/${r.rows}: ${r.peakMs}`);}));
for(const sr of [48000,96000])safe('service',()=>service(sr));
fs.writeFileSync(new URL('../target/m14-r4-full-trace.json',import.meta.url),JSON.stringify({results,failures},null,2)+'\n');
console.log(JSON.stringify({failures},null,2));if(failures.length)process.exitCode=1;

await new Promise(setImmediate);
await new Promise(setImmediate);
