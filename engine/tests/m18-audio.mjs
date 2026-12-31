// Absolute new-feature gates. Retained A/B matrices live in scripts/m18-*.py.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fixture18,eq,lanes18,channelId,insertId} from './m18-encoder.mjs';
const root=process.env.TMPDIR+'/m18',module=new WebAssembly.Module(fs.readFileSync(root+'/m18-bench.wasm'));
const uptime=()=>{try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}};
const cases=[];
for(const [n,set,busy] of [[16,'A16',16],[64,'B16',16],[64,'A32',32],[64,'B32',32]]) {
 for(const slots of [0,1,4])for(const shape of slots?[0,3,4]:[0])cases.push({label:`eq/${n}/${set}/${slots}/${shape}`,n,set,busy,slots,shape});
 for(const kind of ['hz-q','mix-db','on-shape'])cases.push({label:`lanes/${n}/${set}/${kind}`,n,set,busy,slots:n===16?4:1,shape:0,lanes:kind});
 for(const ms of [1,30])cases.push({label:`width/${n}/${set}/${ms}`,n,set,busy,slots:0,top:150,ms});
 for(const shape of [0,3,4,5])cases.push({label:`lfo/${n}/${set}/${shape}`,n,set,busy,slots:0,lfo:shape});
 cases.push({label:`transitions/${n}/${set}`,n,set,busy,slots:4,shape:3,transition:true});
}
for(const n of [1,16,64])for(const lanes of [false,true])cases.push({label:`off/${n}/${lanes}`,n,set:'A16',busy:0,slots:4,off:true,lanes:lanes?'hz-q':false});
for(const slots of [1,4])cases.push({label:`tails/all64/${slots}`,n:64,set:'A32',busy:32,slots,shape:3,all:true});
for(const c of [...cases]) {
 if(c.top)cases.push({...c,label:c.label+'/bypass',top:20000});
 if(c.n===64 && c.set==='A32' && (c.label.startsWith('eq/')||c.top||(c.lfo===3||c.lfo===0)||c.transition))cases.push({...c,label:c.label+'/96k',sr:96000});
 if(c.label.startsWith('eq/'))cases.push({...c,label:c.label+'/os0',oversampling:0});
}
const results=[];
fs.mkdirSync(root+'/new-inputs',{recursive:true});
for(const c of cases) {
 const before=uptime();console.log('BEFORE',c.label,before);
 const busy=Array.from({length:c.busy},(_,i)=>i+(c.set==='B16'?48:c.set==='B32'?32:0));
 const f=fixture18({n:c.n,busy,voice:'sub',width:c.top?1:2,oversampling:c.oversampling??1});
 const channels=c.all||c.off||c.lanes?Array.from({length:c.n},(_,i)=>i):busy;
 for(const ch of channels)for(let slot=0;slot<c.slots;slot++)eq(f,ch,slot,{0:c.off?0:1,2:c.shape??0,3:c.shape?1000:933,4:-9,5:c.shape?.707:5,6:c.shape?1:0});
 for(const ch of busy) {
  if(c.top)for(const [i,v] of [[23,100],[24,c.ms],[26,c.top]])f.b.writeFloatLE(v,320+ch*128+i*4);
  if(c.lfo!==undefined)for(const [i,v] of [[10,.6],[11,4],[12,c.lfo],[16,1]])f.b.writeFloatLE(v,320+ch*128+i*4);
 }
 if(c.lanes)lanes18(f,c.lanes);
 const hash=createHash('sha256').update(f.b).digest('hex');fs.writeFileSync(root+'/new-inputs/'+hash+'.dubt',f.b);
 const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(c.sr??48000,0),0);const memory=e.memory.buffer;
 new Uint8Array(memory,e.dt_upload_ptr(),f.b.length).set(f.b);assert.equal(e.dt_load_song(f.b.length,1,1),0);e.dt_play(0,0);
 for(const ch of busy)e.dt_preview_on(ch,33,4,0,32);
 let serial=0;
 const block=i=>{
  if(c.transition)for(const ch of channels)for(let slot=0;slot<c.slots;slot++)for(const [j,v] of [[0,i%4?1:0],[1,i%2?1:.2],[2,i%6],[3,i%2?20:20000],[5,i%2?.3:12],[6,i%2]])e.dt_set_live(insertId(ch,slot,j),v);
  if(c.all)for(let j=0;j<16;j++)e.dt_preview_on((serial++)%64,33,4,0,32);
  assert.equal(e.dt_process(128),0);
 };
 const cold=[];for(let i=0;i<100;i++){const t=performance.now();block(i);cold.push((performance.now()-t)*1000);}
 const occupancy=e.dt_bench_occupancy(),times=[];let minStrips=64,maxStrips=0;let peak=0;const l=new Float32Array(memory,e.dt_out_l(),128),r=new Float32Array(memory,e.dt_out_r(),128);
 for(let i=0;i<1000;i++){const t=performance.now();block(i);times.push((performance.now()-t)*1000);const strips=e.dt_bench_strip_count();minStrips=Math.min(minStrips,strips);maxStrips=Math.max(maxStrips,strips);for(let j=0;j<128;j++){assert(Number.isFinite(l[j])&&Number.isFinite(r[j]));peak=Math.max(peak,Math.abs(l[j]),Math.abs(r[j]));}}
 assert.equal(memory,e.memory.buffer);const meanUs=times.reduce((a,b)=>a+b,0)/times.length,peakUs=Math.max(...times),after=uptime();
 if(!c.all)assert.equal(occupancy&255,c.busy);else assert.equal(maxStrips,64);
 const result={...c,hash,occupancy,minStrips,maxStrips,endOccupancy:e.dt_bench_occupancy(),meanUs,peakUs,peak,before,after,pass:c.sr===96000?peakUs<128/96000*1e6:meanUs<950,cold,times};results.push(result);console.log(JSON.stringify({...result,cold:undefined,times:undefined}));
 fs.writeFileSync(root+'/cpu-new.json',JSON.stringify(results)+'\n');
}
