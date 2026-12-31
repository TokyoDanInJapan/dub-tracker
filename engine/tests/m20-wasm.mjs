// Functional checks and relative CPU measurements only: deliberately no absolute gates.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {loadavg} from 'node:os';
import {fixture19} from './m19-encoder.mjs';
import {fixture} from './m16-encoder.mjs';
const candidate=process.env.DT_WASM??'target/wasm32-unknown-unknown/release/dubtracker_engine.wasm';
const moduleAt=path=>new WebAssembly.Module(fs.readFileSync(path));
const B=moduleAt(candidate);
const threadCpu=process.argv.includes('--thread-cpu');
if(threadCpu)assert.equal(typeof process.threadCpuUsage,'function');
function blob({version=19,unison=2,sweep=0,delay=0,noise=0,slope,kind='stab'}={}) {
 const f=fixture19({n:16,busy:[0],voice:kind,oversampling:0});
 f.b.writeUInt16LE(version,4);
 for(let slot=0;slot<16;slot++)if(f.b.readUInt32LE(f.i+slot*256)===5){
  if(slope!==undefined)f.b.writeFloatLE(slope,f.i+slot*256+4+35*4);
  if(noise>0)f.b.writeFloatLE(0.1,f.i+slot*256+4+17*4);
  (version<19?[0,0,0,0,0]:[unison,sweep,delay,0.3,noise]).forEach((v,i)=>f.b.writeFloatLE(v,f.i+slot*256+4+(36+i)*4));
 }
 return f.b;
}
function start(module,bytes,voices=4,kind='stab') {
 const e=new WebAssembly.Instance(module,{}).exports;
 assert.equal(e.dt_init(48000,0),0);
 new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),bytes.length).set(bytes);
 assert.equal(e.dt_load_song(bytes.length,1,1),0);
 if(kind==='sub')e.dt_preview_on(0,45,4,0,64);
 else for(let ch=0;ch<voices/4;ch++)e.dt_preview_on(ch,45,5,2,48);
 return e;
}
if(process.argv.includes('--compat')) {
 const baseline=process.argv[process.argv.indexOf('--compat')+1],A=moduleAt(baseline);
 for(let version=1;version<=18;version++) {
  let bytes;
  if(version<=11)bytes=fs.readFileSync(`tests/fixtures/m13/v${version}.dubt`);
  else if(version===12)bytes=fs.readFileSync('tests/fixtures/m14/v12-kick-tail.dubt');
  else if(version<=14)bytes=fs.readFileSync('tests/fixtures/m15/deep-station.dubt');
  else if(version<=16)bytes=fixture({n:16,busy:[0],voice:'stab',oversampling:0});
  else {bytes=blob({version:18});if(version===17)bytes[15]=0;}
  bytes.writeUInt16LE(version,4);
  if(version===16)for(let ch=0;ch<16;ch++)bytes.writeFloatLE(.707,320+128*ch+25*4);
  // Main's formerly reserved words must be zero; the candidate decodes legacy values.
  const inst=version<=6?1344:version<=16?2368:6464;
  for(let slot=0;slot<16;slot++)if(bytes.readUInt32LE(inst+256*slot)===5)bytes.fill(0,inst+256*slot+4+36*4,inst+256*slot+4+41*4);
  const a=start(A,bytes),b=start(B,bytes);
  const al=new Uint32Array(a.memory.buffer,a.dt_out_l(),128),ar=new Uint32Array(a.memory.buffer,a.dt_out_r(),128);
  const bl=new Uint32Array(b.memory.buffer,b.dt_out_l(),128),br=new Uint32Array(b.memory.buffer,b.dt_out_r(),128);
  a.dt_play(0,0);b.dt_play(0,0);
  for(let block=0;block<1024;block++) {
   if(block%128===0)for(const e of [a,b]){e.dt_preview_on(0,45+block%7,5,2,48);e.dt_set_live(266,.25);e.dt_set_live(267,.4);}
   assert.equal(a.dt_process(128),0);assert.equal(b.dt_process(128),0);
   for(let i=0;i<128;i++){assert.equal(al[i],bl[i],`v${version} first L sample ${block*128+i}`);assert.equal(ar[i],br[i],`v${version} first R sample ${block*128+i}`);}
  }
  console.log(`v${version}: 131072 stereo samples bit-identical to main`);
 }
} else if(!process.argv.includes('--bench')) {
 assert.equal(WebAssembly.Module.imports(B).length,0);
 for(const sr of [22050,44100,48000,96000,192000]) {
  const e=new WebAssembly.Instance(B,{}).exports;assert.equal(e.dt_init(sr,1024),0);
  const memory=e.memory.buffer;assert.equal(e.dt_process(128),0);assert.equal(e.memory.buffer,memory);
 }
 function pcm(options,parts) {
  const e=start(B,blob(options)),memory=e.memory.buffer,hash=createHash('sha256');
  const l=new Float32Array(memory,e.dt_out_l(),128),r=new Float32Array(memory,e.dt_out_r(),128),buf=Buffer.alloc(1024);
  let f=0,block=0;
  while(f<65536){const n=Math.min(parts[block++%parts.length],65536-f);assert.equal(e.dt_process(n),0);for(let i=0;i<n;i++){assert(Number.isFinite(l[i])&&Number.isFinite(r[i]));buf.writeFloatLE(l[i],8*i);buf.writeFloatLE(r[i],8*i+4);}hash.update(buf.subarray(0,8*n));f+=n;}
  assert.equal(e.memory.buffer,memory);return hash.digest('hex');
 }
 const neutral=pcm({version:18},[128]);assert.equal(pcm({},[1,37,79,11]),neutral);
 for(const unison of [2,3,4,5,6,7,8])for(const sweep of [-24,0,24]) {
  const options={unison,sweep,delay:0.1,noise:20},a=pcm(options,[128]);
  assert.equal(pcm(options,[1,37,79,11]),a,JSON.stringify(options));assert.notEqual(a,neutral);
 }
 console.log('PASS: v18/v19 neutral and 21 enabled unison/sweep/noise deterministic partition/memory cases');
} else {
 const baseline=process.argv[process.argv.indexOf('--bench')+1];assert(baseline);
 const A=moduleAt(baseline);
 const cases=[{name:'silence',voices:0},{name:'sub',voices:1,kind:'sub'},
 {name:'stab4',voices:4},{name:'stab32',voices:32},{name:'stab4-retrigger',voices:4,retrigger:true}];
 if(process.argv.includes('--svf-only'))cases.splice(0,cases.length,
  {name:'stab4-svf',voices:4,slope:0},{name:'stab32-svf',voices:32,slope:0},
  {name:'stab4-retrigger-svf',voices:4,retrigger:true,slope:0});
 const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
 console.log(JSON.stringify({type:'artifacts',metric:threadCpu?'foreground-thread-cpu':'wall',baseline,baselineSha:hash(baseline),candidate,candidateSha:hash(candidate),load:loadavg()}));
 function run(module,c,version,unison=2,blocks=1500) {
  const e=start(module,blob({version,unison,kind:c.kind,slope:c.slope}),c.voices,c.kind),memory=e.memory.buffer;
  if(threadCpu)globalThis.gc?.();
  for(let i=0;i<500;i++)e.dt_process(128);
  const cpu=threadCpu?process.threadCpuUsage():null;
  const t=performance.now();
  for(let i=0;i<blocks;i++) {if(c.retrigger&&i%64===0)e.dt_preview_on(0,45,5,2,48);e.dt_process(128);}
  const wall=(performance.now()-t)*1000/blocks;
  const elapsed=threadCpu?process.threadCpuUsage(cpu):null;
  const us=threadCpu?(elapsed.user+elapsed.system)/blocks:wall;
  assert.equal(e.memory.buffer,memory);
  assert.equal(e.dt_process(1),0);
  const status=new Uint32Array(memory,e.dt_status(),98);
  if(c.retrigger)assert(status[11]>=4&&status[11]<=32);else assert.equal(status[11],c.voices);
  return us;
 }
 if(process.argv.includes('--steady')) {
  const keep=[];
  const prepare=(module,c,version,unison=2)=>{
   const e=start(module,blob({version,unison,kind:c.kind,slope:c.slope}),c.voices,c.kind);keep.push(e);
   return e;
  };
  const blocks=4096;
  const interleave=globalThis.process.argv.includes('--interleave');
  const process=(e,c,count=blocks)=>{for(let i=0;i<count;i++){if(c.retrigger&&i%64===0)e.dt_preview_on(0,45,5,2,48);e.dt_process(128);}};
  const measure=(e,c,count=blocks)=>{
   const cpu=globalThis.process.threadCpuUsage();process(e,c,count);
   const elapsed=globalThis.process.threadCpuUsage(cpu);
   const status=new Uint32Array(e.memory.buffer,e.dt_status(),98);
   if(c.retrigger)assert(status[11]>=4&&status[11]<=32);else assert.equal(status[11],c.voices);
   return (elapsed.user+elapsed.system)/count;
  };
  // Alternate eight adjacent 512-block windows when host frequency/load is unstable.
  // Each side still measures 4096 blocks; preserve every pair without trimming.
  const paired=(a1,b1,c,pair)=>{
   let a=0,b=0;const windows=interleave?8:1,count=blocks/windows;
   for(let window=0;window<windows;window++){
    if((pair+window)%2===0){a+=measure(a1,c,count);b+=measure(b1,c,count);}
    else{b+=measure(b1,c,count);a+=measure(a1,c,count);}
   }
   return [a/windows,b/windows];
  };
  for(const c of cases){
   const a1=prepare(A,c,18),a2=prepare(A,c,18),b1=prepare(B,c,19);
   globalThis.gc?.();for(const e of [a1,a2,b1])process(e,c);
   for(let pair=0;pair<5;pair++){
    if(pair<3){const [a,b]=paired(a1,a2,c,pair);
     console.log(JSON.stringify({type:'AA',case:c.name,pair,a,b,ratio:b/a,load:loadavg()}));}
    const [a,b]=paired(a1,b1,c,pair);
    console.log(JSON.stringify({type:'AB',case:c.name,pair,a,b,ratio:b/a,load:loadavg()}));
   }
  }
  const c={name:'stab4',voices:4,slope:globalThis.process.argv.includes('--svf-only')?0:undefined},a1=prepare(B,c,19),b1=prepare(B,c,19,7);
  globalThis.gc?.();process(a1,c);process(b1,c);
  for(let pair=0;pair<5;pair++){
   const [a,b]=paired(a1,b1,c,pair);
   console.log(JSON.stringify({type:'unison7',case:c.name,pair,a,b,ratio:b/a,load:loadavg()}));
  }
 } else {
 for(const c of cases)for(const type of ['AA','AB'])for(let pair=0;pair<(type==='AA'?3:5);pair++) {
  let a,b;
  if(pair%2===0){a=run(A,c,18);b=run(type==='AA'?A:B,c,type==='AA'?18:19);}
  else {b=run(type==='AA'?A:B,c,type==='AA'?18:19);a=run(A,c,18);}
  console.log(JSON.stringify({type,case:c.name,pair,a,b,ratio:b/a,load:loadavg()}));
 }
 const c={name:'stab4',voices:4,slope:globalThis.process.argv.includes('--svf-only')?0:undefined};
 for(let pair=0;pair<5;pair++) {
  let a,b;if(pair%2===0){a=run(B,c,19);b=run(B,c,19,7);}else{b=run(B,c,19,7);a=run(B,c,19);}
  console.log(JSON.stringify({type:'unison7',case:c.name,pair,a,b,ratio:b/a,load:loadavg()}));
 }
}
}
