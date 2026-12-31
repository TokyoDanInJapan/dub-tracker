// Serial sampling diagnostic and paired focused production measurements.
import fs from 'node:fs';
import inspector from 'node:inspector';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {fixture} from './m16-encoder.mjs';
import {fixture18,eq} from './m18-encoder.mjs';
const root=process.env.TMPDIR+'/m18/round2/'+(process.env.PROFILE_DIR??'');fs.mkdirSync(root,{recursive:true});
const paths={m17:process.env.HOME+'/.cache/dub-techno-sep/wasm/m17-915024cc.wasm',r1:process.env.HOME+'/.cache/dub-techno-sep/wasm/m18-186af57b.wasm'};
if(process.env.DT_WASM)paths.r2=process.env.DT_WASM;
const modules=Object.fromEntries(Object.entries(paths).map(([k,p])=>[k,new WebAssembly.Module(fs.readFileSync(p))]));
const results=[];
const uptime=()=>{try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}};
for(let pair=0;pair<Number(process.env.PAIRS??3);pair++)for(const width of [0,2])for(const slots of (process.env.SLOTS??'0,1,4').split(',').map(Number))for(const build of (pair%2?Object.keys(modules).reverse():Object.keys(modules))){
 if(slots&&build==='m17')continue;
 const before=uptime(),busy=Array.from({length:Number(process.env.BUSY??16)},(_,i)=>i),options={n:Number(process.env.N??16),busy,pattern:Number(process.env.PATTERN??0),song:Number(process.env.SONG??0),points:64,voice:'sub',width,oversampling:0};
 const f=fixture18(options);for(const ch of busy)for(let s=0;s<slots;s++)eq(f,ch,s,{3:933,4:-9,5:5});
 const b=slots?f.b:fixture(options);
 const e=new WebAssembly.Instance(modules[build],{}).exports;assert.equal(e.dt_init(48000,0),0);new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,1),0);e.dt_play(0,0);for(const ch of busy)e.dt_preview_on(ch,33,4,0,32);
 for(let i=0;i<1000;i++)e.dt_process(128);
 let session,post;if(process.env.PROFILE){session=new inspector.Session();session.connect();post=(name,args={})=>new Promise((resolve,reject)=>session.post(name,args,(err,r)=>err?reject(err):resolve(r)));await post('Profiler.enable');await post('Profiler.setSamplingInterval',{interval:100});await post('Profiler.start');}
 const times=[];for(let i=0;i<Number(process.env.BLOCKS??4000);i++){const t=performance.now();e.dt_process(128);times.push((performance.now()-t)*1000);}
 if(session){const {profile}=await post('Profiler.stop');session.disconnect();fs.writeFileSync(`${root}/profile-${build}-${width}-${slots}.json`,JSON.stringify(profile));}
 const after=uptime(),r={pair,width,slots,build,before,after,meanUs:times.reduce((a,b)=>a+b)/times.length,peakUs:Math.max(...times)};results.push(r);console.log(JSON.stringify(r));fs.writeFileSync(root+'/'+(process.env.RESULT??'focused')+'.json',JSON.stringify(results,null,2));
}
