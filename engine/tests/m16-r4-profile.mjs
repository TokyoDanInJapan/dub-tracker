// Replay exactly one recorded hidden-render callback from its pre-call wasm
// memory. Snapshot restoration is outside the callback timer. Profiling is a
// serial diagnostic and cannot be used as an acceptance timing.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import inspector from 'node:inspector';
import {performance} from 'node:perf_hooks';
import {fixture} from './m16-encoder.mjs';
import {legacyStatus} from './status-compat.mjs';
const root=process.env.M16_RESULTS;
fs.mkdirSync(root,{recursive:true});
const busy=Number(process.env.M16_BUSY??16),sr=Number(process.env.M16_SR??48000),rows=32,chase=1;
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM));
const e=new WebAssembly.Instance(module,{}).exports;e.dt_init(sr,4096);
const memory=e.memory.buffer,status=legacyStatus(e,memory);
const b=fixture({n:64,p:64,o:128,pattern:64,song:64,points:512,busy:Array.from({length:busy},(_,i)=>i),dense:true,width:2,voice:'sub'});
b.writeFloatLE(chase,64+56*4);
for(let row=0;row<4096;row++)for(let ch=0;ch<busy;ch++){const off=12864+(row*64+ch)*12;b[off+6]=row%2?208:0;b[off+10]=71;b[off+11]=80;}
const load=(mode=1)=>{new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);if(e.dt_load_song(b.length,mode,99)!==0)throw Error('load');};
const tick=()=>{e.dt_process(128);e.dt_status_ack();};
const left=new Float32Array(memory,e.dt_out_l(),128),right=new Float32Array(memory,e.dt_out_r(),128);
const hiddenTick=()=>{
 assert.equal(e.dt_process(128),0);
 if(status[40]===1){
  assert.equal(status[3],0);assert.equal(status[10],0);assert.equal(status[11],0);
  assert(left.every(v=>Object.is(v,0))&&right.every(v=>Object.is(v,0)));
  assert(status.slice(12,30).every(v=>v===0));
 }
 e.dt_status_ack();
};
load();e.dt_play_chased_preroll(2,0,123,rows);while(status[40]===1)tick();
e.dt_stop();load();e.dt_play_chased_preroll(2,0,123,rows);tick();
for(let i=0;i<8;i++)tick();
load(0);e.dt_set_live(738,4321);tick();
e.dt_sample_alloc(0,1024,1,sr);new Uint8Array(memory,e.dt_upload_ptr(),4096).fill(0);e.dt_sample_write(0,0,1024);e.dt_sample_commit(0);tick();
for(const cancel of [()=>e.dt_panic(),()=>load(),()=>e.dt_play(0,40),()=>e.dt_play_chased_preroll(2,0,124,rows)]){e.dt_play_chased_preroll(0,rows,123,rows);tick();cancel();tick();}
e.dt_stop();e.dt_play_chased_preroll(2,0,123,rows);
// A first untimed traversal discovers the worst render callback. Restore the
// pre-traversal snapshot and replay to its ordinal without intermediate copies.
const start=Buffer.from(new Uint8Array(memory)),times=[];
let call=0;
while(status[40]===1){const remaining=status[47],t=performance.now();hiddenTick();times.push({call,remaining,ms:performance.now()-t,launched:status[40]===2});call++;}
const observedWorst=times.filter(r=>r.call>1&&!r.launched).sort((a,b)=>b.ms-a.ms)[0];
const worst=process.env.M16_CALLBACK ? times[Number(process.env.M16_CALLBACK)] : observedWorst;
new Uint8Array(memory).set(start);for(let i=0;i<worst.call;i++)tick();
const snapshot=Buffer.from(new Uint8Array(memory)),session=new inspector.Session();session.connect();
const post=(name,args={})=>new Promise((resolve,reject)=>session.post(name,args,(err,r)=>err?reject(err):resolve(r)));
await post('Profiler.enable');await post('Profiler.setSamplingInterval',{interval:100});await post('Profiler.start');
const repetitions=1000,measure=[];
for(let i=0;i<repetitions;i++){new Uint8Array(memory).set(snapshot);const t=performance.now();hiddenTick();measure.push((performance.now()-t)*1000);}
const {profile}=await post('Profiler.stop');session.disconnect();
fs.writeFileSync(root+'/profile.cpuprofile',JSON.stringify(profile));
fs.writeFileSync(root+'/callback.json',JSON.stringify({busy,sr,rows,chase,worst,observedWorst,times,measure,repetitions},null,2));
console.log(JSON.stringify({busy,sr,worst,repetitions}));
