// New-path costs compared with the identical M16 legacy workload.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {fixture,channelId} from './m16-encoder.mjs';
const root=process.env.TMPDIR+'/m17';
const modules=Object.fromEntries(['m16','m17'].map(b=>[b,new WebAssembly.Module(fs.readFileSync(root+'/'+b+'-bench.wasm'))]));
const uptime=()=>{try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}};
const results=[];
for(let pair=0;pair<5;pair++)for(const kind of ['eqQ-default','eqQ-4','eqQ-ramp','toneDecay-0','toneDecay-0.08'])for(const build of pair%2?['m17','m16']:['m16','m17']){
 const before=uptime();console.log('BEFORE',pair,kind,build,before);
 const rim=kind.startsWith('toneDecay'),busy=Array.from({length:32},(_,i)=>i);
 const b=fixture({n:64,busy,voice:'sub'}),instruments=320+64*128;
 if(build==='m17'){
  b.writeUInt16LE(16,4);
  for(let ch=0;ch<64;ch++)b.writeFloatLE(kind==='eqQ-4'?4:.707,320+ch*128+25*4);
  if(kind==='toneDecay-0.08')b.writeFloatLE(.08,instruments+2*256+4+15*4);
 }
 if(rim){b.writeFloatLE(1,instruments+2*256+4+3*4);b.writeFloatLE(520,instruments+2*256+4+9*4);b.writeFloatLE(8,instruments+2*256+4+11*4);}
 else for(const ch of busy){b.writeFloatLE(933,320+ch*128+18*4);b.writeFloatLE(-9,320+ch*128+19*4);}
 const e=new WebAssembly.Instance(modules[build],{}).exports;assert.equal(e.dt_init(48000,0),0);
 new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,1),0);
 const slot=rim?3:4;
 for(let i=0;i<96;i++){e.dt_preview_on(i%32,60,slot,0,32);e.dt_process(1);}
 let meanUs=0,peakUs=0;
 const block=i=>{
  if(kind==='eqQ-ramp'&&build==='m17')for(const ch of busy)e.dt_set_live(channelId(ch,25),i%2?4:.707);
  for(let j=0;j<128;j++){e.dt_preview_on(j%32,60,slot,0,32);e.dt_process(1);}
 };
 for(let i=0;i<100;i++)block(i);
 assert.equal(e.dt_bench_occupancy(),32|(32<<8));
 for(let i=0;i<1000;i++){const t=performance.now();block(i);const us=(performance.now()-t)*1000;meanUs+=us/1000;peakUs=Math.max(peakUs,us);}
 assert.equal(e.dt_bench_occupancy(),32|(32<<8));
 const after=uptime();console.log('AFTER',pair,kind,build,after);
 results.push({pair,kind,build,meanUs,peakUs,before,after,occupancy:e.dt_bench_occupancy()});
 fs.writeFileSync(root+'/cpu-new.json',JSON.stringify(results,null,2)+'\n');
}
