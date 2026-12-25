// Production timing + exact PCM. Diagnostic mode separately verifies occupancy.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fixture19,resize18,eq} from './m19-encoder.mjs';
import {fixture18,lanes18,insertId} from './m18-encoder.mjs';
const root=process.env.TMPDIR+'/m19',module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM));
const contract=JSON.parse(fs.readFileSync(root+'/baseline/spec/contract.json'));
function record(b,offset,kind){b.fill(0,offset,offset+256);b.writeUInt32LE(kind,offset);const type=contract.instrumentTypes.find(t=>t.id===kind);for(const p of [...contract.instrumentCommonParams,...type.params])b.writeFloatLE(type.defaults[p.key]??p.default,offset+4+4*p.index);}
const diagnostic=process.argv.includes('--diagnostic'),pairs=diagnostic?1:5;
const output=process.env.M19_GATE_DIR??root;fs.mkdirSync(output,{recursive:true});
const results=[],uptime=()=>{try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}};
const hash=b=>createHash('sha256').update(b).digest('hex');
fs.mkdirSync(root+'/gates-inputs',{recursive:true});
function wireBlob(b){if(!process.env.M19_AA)return b;assert.equal(b[15],16);b=Buffer.from(b);b.writeUInt16LE(17,4);b[15]=0;return b;}
function instance(b,sr=48000){b=wireBlob(b);fs.writeFileSync(root+'/gates-inputs/'+hash(b)+'.dubt',b);const e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(sr,4096),0);const memory=e.memory.buffer,s=new Uint32Array(memory,e.dt_status(),98);const load=(v=b,mode=1,rev=1)=>{new Uint8Array(memory,e.dt_upload_ptr(),v.length).set(v);return e.dt_load_song(v.length,mode,rev);};assert.equal(load(),0);return {e,s,memory,load};}
function run(label,pair,m,fn){const before=uptime();const value=fn();const after=uptime(),r={label,pair,m,...value,before,after};results.push(r);console.log(JSON.stringify({...r,times:undefined,cold:undefined,samples:undefined}));fs.writeFileSync(output+`/gates-${process.argv[2]}${diagnostic?'-diagnostic':''}.json`,JSON.stringify(results));return r;}
function pcm(e,h,n=128){for(const side of ['dt_out_l','dt_out_r']){const v=new Float32Array(e.memory.buffer,e[side](),n);assert(v.every(Number.isFinite));h.update(Buffer.from(v.buffer,v.byteOffset,v.byteLength));}}
function average(a){return a.reduce((a,b)=>a+b)/a.length;}
const mode=process.argv[2];
if(mode==='padding'||mode==='high'){
 const cases=[];
 if(mode==='padding')for(const n of [16,64])for(const inserts of [false,true])for(const variant of ['stopped','empty','sub16','sub32','stab32','mixed','steals'])for(const width of [0,2])for(const oversampling of [0,1])cases.push({n,inserts,variant,width,oversampling});
 else for(const inserts of [false,true])for(const kind of [1,2,3,4,5,6,7,8])for(const oversampling of [0,1])cases.push({n:64,inserts,variant:'rotate',width:2,kind,oversampling});
 for(let pair=0;pair<pairs;pair++)for(const c of cases){if(process.env.M19_GATE_LABELS&&!new RegExp(process.env.M19_GATE_LABELS).test(JSON.stringify(c)))continue;let reference;for(const m of mode==='high'?[64,64]:process.env.M19_AA?[16,16]:(pair%2?[64,16]:[16,64])){
  const r=run(JSON.stringify(c),pair,m,()=>{
   const count=c.variant==='sub16'?16:c.variant==='stab32'&&c.n===16?16:['stopped','empty'].includes(c.variant)?0:Math.min(32,c.n),busy=Array.from({length:count},(_,i)=>i),f=fixture19({n:c.n,busy,voice:c.variant==='stab32'?'stab':'sub',width:c.width,oversampling:c.oversampling},m);
   if(c.inserts)for(let ch=0;ch<c.n;ch++)eq(f,ch,0,{3:933,4:-9,5:5});
   if(mode==='high'){
    const contract=JSON.parse(fs.readFileSync(root+'/baseline/spec/contract.json')),type=contract.instrumentTypes.find(t=>t.id===c.kind);
    for(let slot=1;slot<=64;slot++){const off=f.i+256*(slot-1);f.b.fill(0,off,off+256);f.b.writeUInt32LE(c.kind,off);for(const p of [...contract.instrumentCommonParams,...type.params])f.b.writeFloatLE(type.defaults[p.key]??p.default,off+4+4*p.index);}
   }
   const {e,memory,s}=instance(f.b),h=createHash('sha256');
   if(c.kind===7){assert.equal(e.dt_sample_alloc(0,1024,1,48000),0);new Float32Array(memory,e.dt_upload_ptr(),1024).fill(.1);assert.equal(e.dt_sample_write(0,0,1024),0);assert.equal(e.dt_sample_commit(0),0);}
   if(c.variant!=='stopped')e.dt_play(0,0);let serial=0;
   const hit=()=>{const ch=busy[serial%busy.length],slot=mode==='high'?1+(serial%64):c.variant==='stab32'?5:c.variant==='mixed'?[1,4,5,8][serial%4]:4;serial++;e.dt_preview_on(ch,33,slot,c.variant==='stab32'&&c.n===16&&ch<8?1:mode==='high'&&[5,8].includes(c.kind)?15:0,32);};
   const coldTriggerUs=[];for(let i=0;i<count;i++){const t=performance.now();hit();coldTriggerUs.push((performance.now()-t)*1000);}
   const block=()=>{if(c.variant==='steals'){for(let j=0;j<128;j++){hit();assert.equal(e.dt_process(1),0);}}else{if(c.variant==='mixed'||mode==='high')for(let j=0;j<32;j++)hit();assert.equal(e.dt_process(128),0);}};
   const cold=[],times=[];for(let i=0;i<1100;i++){const t=performance.now();block();const us=(performance.now()-t)*1000;(i<100?cold:times).push(us);pcm(e,h);}
   assert.equal(memory,e.memory.buffer);const occupancy=diagnostic?e.dt_bench_occupancy():null;
   if(diagnostic&&['sub16','sub32','stab32'].includes(c.variant))assert.equal(occupancy&255,c.variant==='stab32'?32:count);
   if(diagnostic&&c.variant==='steals')assert.equal(occupancy,32|(32<<8));
   if(diagnostic&&mode==='high'){assert.equal(occupancy&255,32);assert(((occupancy>>>8)&255)<=32);}
   assert.equal(s[9]&8,0);return {input:hash(wireBlob(f.b)),meanUs:average(times),peakUs:Math.max(...times),cold,times,coldTriggerUs,pcm:h.digest('hex'),occupancy};
  });if(reference)assert.equal(r.pcm,reference);else reference=r.pcm;
 }}
}else if(mode==='service'){
 function maximum(m=64,small=false,empty=false){const f=fixture18({n:64,p:small?1:64,o:small?1:128,pattern:small?0:64,song:small?0:64,points:512,busy:Array.from({length:32},(_,i)=>i),dense:true,width:2});for(let ch=0;ch<64;ch++)for(let slot=0;slot<4;slot++)eq(f,ch,slot,{4:-9});for(let chord=0;chord<16;chord++)f.b.set([6,0,4,7,12,16,19,0],f.h+8*chord);let b=m===0?f.b:resize18(f.b,m);for(let slot=1;slot<=(empty?16:m||16);slot++){const kind=1+(slot-1)%8;record(b,f.i+256*(slot-1),kind);if(kind===4||kind===5)b.writeFloatLE(1,f.i+256*(slot-1)+4+3*4);}if(m===1){const cells=(448+384*64+256+2*(small?1:128)+3)&~3;for(let o=cells;o<cells+768*64*(small?1:64);o+=12)if(b[o+1])b[o+1]=1;}return b;}
 for(const sr of [48000,96000])for(const variant of ['v17','v18-16','v18-64','empty-extra','small-bank','last-instrument','last-param','last-chord','last-cell','last-lane','count16-edit','count16-replace','count1-edit','count1-replace','from16-edit','from16-replace','from1-edit','from1-replace'])run(`${sr}/${variant}`,0,64,()=>{
  const max=maximum(64),base=maximum(variant==='v17'?0:variant==='v18-16'||variant.startsWith('from16')?16:variant.startsWith('from1')?1:64),target=variant==='small-bank'?maximum(64,true):variant.startsWith('count16')?maximum(16):variant.startsWith('count1')?maximum(1):variant==='empty-extra'?maximum(64,false,true):variant.startsWith('from')?maximum(64):Buffer.from(base);
  assert.equal(max.length,3859780);if(variant==='v17')assert.equal(base.length,3847492);
  let expected=0;const i=24896,h=41280,cells=41664;
  if(variant==='last-instrument'){target.writeUInt32LE(255,i+63*256);expected=-7;}
  if(variant==='last-param'){target.writeFloatLE(NaN,i+64*256-4);expected=-6;}
  if(variant==='last-chord'){target[h+127]=1;expected=-12;}
  if(variant==='last-cell'){target[cells+3145728-11]=65;expected=-8;}
  if(variant==='last-lane'){target.writeUInt16LE(65535,target.length-2);expected=-13;}
  if(variant.endsWith('-edit'))expected=-12;
  const mode=variant.endsWith('-replace')?1:0,{e,memory,load,s}=instance(base,sr),times=[],cold=[],copy=[],decode=[],audio=[];
  for(let t=0;t<110;t++){assert.equal(load(base,1,1),0);e.dt_play(0,0);const a=performance.now();new Uint8Array(memory,e.dt_upload_ptr(),target.length).set(target);const b=performance.now();const code=e.dt_load_song(target.length,mode,2),d=performance.now();assert.equal(e.dt_process(128),0);const end=performance.now();assert.equal(code,expected);assert.equal(s[8],expected?1:2);(t<10?cold:times).push((end-a)*1000);if(t>=10){copy.push((b-a)*1000);decode.push((d-b)*1000);audio.push((end-d)*1000);}assert.equal(memory,e.memory.buffer);}
  return {bytes:target.length,input:hash(target),cold,times,meanUs:average(times),peakUs:Math.max(...times),copyMeanUs:average(copy),decodeMeanUs:average(decode),audioMeanUs:average(audio),pass:Math.max(...times)<128/sr*1e6};
 });
}else if(mode==='starts'){
 for(let pair=0;pair<pairs;pair++)for(const n of [16,64])for(const inserts of [false,true])for(const sr of [48000,96000])for(const rows of [0,16,32]){if(process.env.M19_GATE_LABELS&&!new RegExp(process.env.M19_GATE_LABELS).test(`${n}/${inserts}/${sr}/${rows}`))continue;let reference;for(const m of process.env.M19_AA?[16,16]:pair%2?[64,16]:[16,64]){
  const r=run(`${n}/${inserts}/${sr}/${rows}`,pair,m,()=>{
   const f=fixture18({n,p:64,o:128,pattern:64,song:64,points:512,lanes:n===16?'retained':'expanded',busy:Array.from({length:16},(_,i)=>i),dense:true,voice:'sub',width:2});
   if(inserts){
    for(let ch=0;ch<n;ch++){for(let slot=0;slot<(n===16?4:1);slot++)eq(f,ch,slot,{4:-9});f.b.writeFloatLE(150,320+128*ch+26*4);f.b.writeFloatLE(3+ch%3,320+128*ch+12*4);f.b.writeFloatLE(.6,320+128*ch+10*4);}
    let cursor=f.c+768*n*64+128;
    for(let pat=0;pat<64;pat++)for(let lane=0;lane<64;lane++){if(lane<32)f.b.writeUInt16LE(insertId(lane%n,Math.floor(lane/n),3),cursor);cursor+=132;}
    cursor+=4;for(let lane=0;lane<64;lane++){if(lane<32)f.b.writeUInt16LE(insertId(lane%n,Math.floor(lane/n),5),cursor);cursor+=8+512*4;}
    assert.equal(cursor,f.b.length);
    f.b.set([6,0,4,7,12,16,19,0],f.h);for(let row=0;row<4096;row++)f.b[f.c+row*n*12+7]=2;
   }
   const b=resize18(f.b,m),{e,memory,s}=instance(b,sr),samples=[],h=createHash('sha256');
   for(let trial=0;trial<20;trial++){const requestStart=performance.now();assert.equal(e.dt_play_chased_preroll(127,63,trial+1,rows),0);const requestUs=(performance.now()-requestStart)*1000;let callbacks=0,peakUs=0,totalUs=0,prefixUs=0,prefixPeakUs=0,hiddenUs=0,hiddenPeakUs=0,hiddenCallbacks=0,overrunUs=0;while(s[88]===1){const t=performance.now();assert.equal(e.dt_process(128),0);const us=(performance.now()-t)*1000;peakUs=Math.max(peakUs,us);totalUs+=us;overrunUs+=Math.max(0,us-128/sr*1e6);if(callbacks<32){prefixUs+=us;prefixPeakUs=Math.max(prefixPeakUs,us);}else if(s[88]===1){hiddenUs+=us;hiddenPeakUs=Math.max(hiddenPeakUs,us);hiddenCallbacks++;}assert(++callbacks<20000);}const wallUs=(performance.now()-requestStart)*1000;samples.push({callbacks,peakUs,totalUs,wallUs,requestUs,prefixUs,prefixPeakUs,hiddenUs,hiddenPeakUs,hiddenCallbacks,scheduledMs:callbacks*128/sr*1000+(overrunUs+requestUs)/1000,launchFrame:s[92]+s[93]*4294967296});pcm(e,h);for(let k=0;k<32;k++){e.dt_process(128);pcm(e,h);}}
   assert.equal(memory,e.memory.buffer);assert.equal(s[9]&8,0);return {input:hash(wireBlob(b)),samples,wallMeanUs:average(samples.slice(10).map(v=>v.wallUs)),wallPeakUs:Math.max(...samples.slice(10).map(v=>v.wallUs)),requestPeakUs:Math.max(...samples.slice(10).map(v=>v.requestUs)),meanUs:average(samples.slice(10).map(v=>v.totalUs/v.callbacks)),totalUs:average(samples.slice(10).map(v=>v.totalUs)),prefixMeanUs:average(samples.slice(10).map(v=>v.prefixUs/32)),prefixPeakUs:Math.max(...samples.slice(10).map(v=>v.prefixPeakUs)),hiddenMeanUs:average(samples.slice(10).map(v=>v.hiddenUs/Math.max(1,v.hiddenCallbacks))),hiddenPeakUs:Math.max(...samples.slice(10).map(v=>v.hiddenPeakUs)),scheduledMs:Math.max(...samples.slice(10).map(v=>v.scheduledMs)),peakUs:Math.max(...samples.slice(10).map(v=>v.peakUs)),pcm:h.digest('hex')};
  });if(reference){assert.equal(r.pcm,reference.pcm);for(let i=0;i<r.samples.length;i++){assert.equal(r.samples[i].callbacks,reference.samples[i].callbacks);assert.equal(r.samples[i].launchFrame,reference.samples[i].launchFrame);}}else reference=r;
 }}
}else throw Error(mode);

fs.writeFileSync(output+`/gates-${mode}${diagnostic?'-diagnostic':''}-complete.json`,JSON.stringify({cases:results.length,wasm:process.env.DT_WASM}));
