import {legacyStatus} from './status-compat.mjs';
// Run after `cargo build --release --target wasm32-unknown-unknown`.
// Uses only Node built-ins; exercises the actual worklet ABI with empty imports.
import fs from 'node:fs';
import os from 'node:os';
console.log(`WASM timing host: load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}; ${os.cpus().length} logical CPUs`);
process.on('exit',()=>console.log(`WASM timing final load: ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`));
import assert from 'node:assert/strict';
import {runChaseTests} from './chase-wasm.mjs';
import {runPrerollTests} from './preroll-wasm.mjs';
const contract = JSON.parse(fs.readFileSync(process.env.DT_CONTRACT ?? new URL('../../spec/contract.json', import.meta.url)));
const bytes = fs.readFileSync(process.env.DT_WASM ?? new URL('../target/wasm32-unknown-unknown/release/dubtracker_engine.wasm', import.meta.url));
const module = new WebAssembly.Module(bytes);
assert.deepEqual(WebAssembly.Module.imports(module), []);
const names = ['abi_version','init','upload_ptr','load_song','play','play_chased','play_chased_preroll','stop','panic','set_loop_pattern','set_live','preview_on','preview_off','process','out_l','out_r','status','status_ack','sample_alloc','sample_write','sample_commit','sample_free'].map(x => `dt_${x}`);
for (const name of names) assert(WebAssembly.Module.exports(module).some(x => x.name === name));
{
  const e=new WebAssembly.Instance(module,{}).exports;
  for(const sr of [8000,22049])assert.equal(e.dt_init(sr,0),-10);
  assert.equal(e.dt_init(22050,0),0);
}
function blob(patterns=1) {
  const offset=5444, buffer=new ArrayBuffer(offset+patterns*64*8*12), v=new DataView(buffer), a=new Uint8Array(buffer);
  a.set([68,85,66,84]);v.setUint16(4,1,true);v.setUint16(6,64,true);v.setUint32(8,buffer.byteLength,true);a[12]=8;a[13]=64;a[14]=6;v.setUint16(16,patterns,true);v.setUint16(18,1,true);v.setFloat32(20,120,true);v.setUint32(28,12345,true);
  for(const p of contract.globalParams)v.setFloat32(64+p.index*4,(p.since??1)<=1?p.default:0,true);
  for(let ch=0;ch<8;ch++)for(const p of contract.channelParams)v.setFloat32(320+ch*128+p.index*4,(p.since??1)<=1?p.default:0,true);
  for(let i=0;i<6;i++) {
    const type=contract.instrumentTypes[i],o=1344+i*256;v.setUint32(o,type.id,true);
    for(const p of [...contract.instrumentCommonParams,...type.params])v.setFloat32(o+4+p.index*4,type.defaults[p.key]??p.default,true);
  }
  for(let i=offset;i<a.length;i+=12){a[i+2]=255;a[i+4]=255;}
  for(let row=0;row<64;row+=4) a.set([48,5,48,0x43,255,0,0,0,83,180,82,120],offset+row*8*12);
  return a;
}
const small=blob(),max=blob(64);
function instance(sr=48000,pool=0,wasmModule=module) {
  const e=new WebAssembly.Instance(wasmModule,{}).exports;
  assert.equal(e.dt_abi_version(),6);assert.equal(e.dt_process(128),-9);
  assert.equal(e.dt_init(NaN,pool),-10);assert.equal(e.dt_init(sr,67108865),-19);assert.equal(e.dt_init(sr,pool),0);assert.equal(e.dt_init(sr,pool),-12);
  const memory=e.memory.buffer, memoryBytes=memory.byteLength, pointers=[e.dt_upload_ptr(),e.dt_out_l(),e.dt_out_r(),e.dt_status()];
  function load(a,mode=1,revision=1){new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),a.length).set(a);assert.equal(e.dt_load_song(a.length,mode,revision),0);assert.equal(e.memory.buffer,memory);}
  load(max);load(small);
  const status=legacyStatus(e,memory);
  assert.equal(status[0],7);assert.equal(status[39],0);
  const l=new Float32Array(memory,e.dt_out_l(),128),r=new Float32Array(memory,e.dt_out_r(),128);
  return {e,load,l,r,status,memory,memoryBytes,pointers};
}
function render(blocks,filterDecay){const x=instance();
  if(filterDecay!==undefined){const a=blob();new DataView(a.buffer).setFloat32(1344+4*256+4+14*4,filterDecay,true);x.load(a);}
  x.e.dt_play(0,0);let offset=0,block=0;const out=new Float32Array(192000*2);
  while(offset<192000){const n=Math.min(blocks[block++%blocks.length],192000-offset);assert.equal(x.e.dt_process(n),0);for(let i=0;i<n;i++){assert(Number.isFinite(x.l[i])&&Math.abs(x.l[i])<=1);out[(offset+i)*2]=x.l[i];out[(offset+i)*2+1]=x.r[i];}offset+=n;assert.equal(x.e.memory.buffer,x.memory);}
  assert(out.some(x=>Math.abs(x)>0.01));assert.equal(x.status[1],192000);assert.equal(x.status[3],1);
  x.e.dt_status_ack();assert.equal(x.status[10],0);assert.equal(x.status[28],0);
  for(let i=0;i<40;i++){x.load(i%2?small:max,0,i+2);x.e.dt_process(128);}
  assert.deepEqual([x.e.dt_upload_ptr(),x.e.dt_out_l(),x.e.dt_out_r(),x.e.dt_status()],x.pointers);
  x.e.dt_panic();x.e.dt_process(128);assert(x.l.every(v=>v===0));assert(x.r.every(v=>v===0));
  return Buffer.from(out.buffer);
}
assert.deepEqual(render([128]),render([1,127,3,79,64,11,128,17]));
assert.deepEqual(render([128],0.005),render([1,127,3,79,64,11,128,17],0.005));
for (const sr of [22050,192000]){const x=instance(sr);x.e.dt_preview_on(0,36,1,0,64);for(let i=0;i<100;i++)x.e.dt_process(128);assert.equal(x.memory,x.e.memory.buffer);assert(x.l.every(Number.isFinite));}
// Match the native calibration fixture: default params, seed 1, one full-volume
// preview, centre pan, unity channel/master gain, dry returns, four seconds.
const levels=[];
for(const [name,instrument,note,chord,target] of [
  ['kick',1,36,0,-6],['sub',4,36,0,-6],['stab m9',5,48,3,-8],
  ['rim',3,60,0,-10],['hat',2,60,0,-12],['atmos',6,60,0,-18],
]) {
  const x=instance(),a=blob(),v=new DataView(a.buffer);
  v.setUint32(28,1,true);
  for(const [index,value] of [[0,1],[20,0],[8,0],[13,0]])v.setFloat32(64+index*4,value,true);
  v.setFloat32(320,1,true);v.setFloat32(324,0,true);
  x.load(a);x.e.dt_preview_on(0,note,instrument,chord,64);
  let peak=0;
  for(let block=0;block<1500;block++){
    assert.equal(x.e.dt_process(128),0);
    for(let i=0;i<128;i++){
      assert(Number.isFinite(x.l[i])&&Number.isFinite(x.r[i]));
      peak=Math.max(peak,Math.abs(x.l[i]),Math.abs(x.r[i]));
    }
  }
  const db=20*Math.log10(peak);levels.push({name,db,target});
  console.log(`wasm ${name}: ${db.toFixed(2)} dBFS (target ${target}, tolerance 2 dB)`);
}
for(const {name,db,target} of levels)assert(Math.abs(db-target)<=2,`${name}: ${db} dBFS`);
console.log(`wasm: ${bytes.length} bytes; no imports; empty-object instantiation; all ${names.length} ABI exports; stable memory/pointers; bit-identical 4s partitions including 5 ms stab filter decay; default peak calibration; 22050/192000 Hz smoke passed; load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);

function samplerBlob(lanes=false) {
  const old=blob(),a=new Uint8Array(old.length+(lanes?8*132:0));a.set(old);
  const v=new DataView(a.buffer),type=contract.instrumentTypes.find(x=>x.id===7);
  a.fill(0,1344,1600);v.setUint32(1344,7,true);
  for(const p of [...contract.instrumentCommonParams,...type.params])v.setFloat32(1348+p.index*4,type.defaults[p.key]??p.default,true);
  v.setFloat32(1348+14*4,1,true);v.setFloat32(1348+4*4,8,true);
  for(let row=0;row<64;row++)for(let ch=0;ch<8;ch++)a.set([60,1,32,0,255,0,0,0,0,0,0,0],5444+(row*8+ch)*12);
  if(lanes) {
    v.setUint16(4,2,true);v.setUint32(8,a.length,true);
    for(let lane=0;lane<8;lane++) {
      const offset=old.length+lane*132;v.setUint16(offset,258+lane*32,true);a[offset+2]=1;
      for(let row=0;row<64;row++)v.setUint16(offset+4+row*2,65535,true);
      v.setUint16(offset+4,0,true);v.setUint16(offset+4+31*2,65534,true);v.setUint16(offset+4+63*2,0,true);
    }
  }
  return a;
}
function promoteV3(a,legacy=false) {
  const v=new DataView(a.buffer);assert.equal(v.getUint16(4,true),2);v.setUint16(4,3,true);
  for(const p of contract.globalParams)if(p.since>2)v.setFloat32(64+p.index*4,legacy?(p.legacy??p.default):p.default,true);
  for(let ch=0;ch<8;ch++)for(const p of contract.channelParams)if(p.since>2)v.setFloat32(320+ch*128+p.index*4,legacy?(p.legacy??p.default):p.default,true);
}
function enableMix(a) {
  promoteV3(a);const v=new DataView(a.buffer);
  for(const [id,value] of [[24,.4],[25,.8],[26,1700],[27,6],[28,3200],[29,-4],[30,2300],[31,.4],[32,1.7],[33,.6],[34,1.5]])v.setFloat32(64+id*4,value,true);
  for(let ch=0;ch<8;ch++)for(const [id,value] of [[4,.35],[5,.3],[6,ch===0?0:.8],[9,.12+ch*.03],[10,.2],[12,ch%3],[14,.3],[15,.7],[16,.5],[17,90],[18,2700],[19,5]])v.setFloat32(320+ch*128+id*4,value,true);
}
function sampleUpload(x,slot,pcm,channels=2) {
  const e=x.e;assert.equal(e.dt_sample_alloc(slot,pcm.length/channels,channels,48000),0);
  const upload=new Float32Array(x.memory,e.dt_upload_ptr(),4096);
  for(let offset=0;offset<pcm.length;offset+=4096) {
    const count=Math.min(4096,pcm.length-offset);upload.set(pcm.subarray(offset,offset+count));
    assert.equal(e.dt_sample_write(slot,offset,count),0);
    assert.equal(e.memory.buffer,x.memory);assert.equal(e.memory.buffer.byteLength,x.memoryBytes);
  }
  assert.equal(e.dt_sample_commit(slot),0);
}
const pcm=Float32Array.from({length:8194},(_,i)=>i%2===0?Math.sin((i>>1)*0.07)*0.2:0);
{
  const x=instance(48000,32768),e=x.e;x.load(samplerBlob());
  for(const slot of [31,32,63])sampleUpload(x,slot,pcm);
  assert.equal(x.status[34],pcm.length*3);assert.equal(x.status[35],0x80000000);assert.equal(x.status[36],0x80000001);assert.equal(x.status[37],32768);
  assert.equal(e.dt_sample_alloc(31,20000,2,48000),-15);
  assert.equal(e.dt_sample_alloc(31,0xffffffff,2,48000),-14);
  assert.equal(e.dt_sample_alloc(31,4097,2,48000),0);
  assert.equal(e.dt_sample_commit(31),-17);
  assert.equal(e.dt_sample_write(31,0,4097),-18);
  assert.equal(e.dt_sample_write(31,1,1),-18);
  const upload=new Float32Array(x.memory,e.dt_upload_ptr(),4096);upload.fill(0);upload[4095]=NaN;
  assert.equal(e.dt_sample_write(31,0,4096),-16);upload[4095]=Infinity;assert.equal(e.dt_sample_write(31,0,4096),-16);
  upload[4095]=0;assert.equal(e.dt_sample_write(31,0,4096),0);
  assert.equal(e.dt_sample_write(31,0,4096),-18);assert.equal(e.dt_sample_commit(31),-17);
  assert.equal(e.dt_sample_write(31,4096,4096),0);assert.equal(e.dt_sample_write(31,8192,2),0);assert.equal(e.dt_sample_commit(31),0);
  assert.equal(e.dt_sample_write(31,0,1),-17);assert.equal(e.dt_sample_commit(31),-17);
  const snapshot=x.status.slice(34,39);e.dt_status_ack();assert.deepEqual(x.status.slice(34,39),snapshot);assert.equal(x.status[9],0);
  for(const slot of [31,32,63]) {assert.equal(e.dt_sample_free(slot),0);assert.equal(e.dt_sample_free(slot),0);assert.equal(e.dt_sample_commit(slot),-17);assert.equal(e.dt_sample_write(slot,0,1),-17);}
  for(const slot of [64,0xffffffff]) {assert.equal(e.dt_sample_alloc(slot,1,1,48000),-14);assert.equal(e.dt_sample_write(slot,0,1),-14);assert.equal(e.dt_sample_commit(slot),-14);assert.equal(e.dt_sample_free(slot),-14);}
  assert.equal(e.memory.buffer,x.memory);assert.deepEqual([e.dt_upload_ptr(),e.dt_out_l(),e.dt_out_r(),e.dt_status()],x.pointers);
}
function samplerRender(blocks) {
  const x=instance(48000,16384),e=x.e;x.load(samplerBlob());sampleUpload(x,0,pcm);
  e.dt_preview_on(0,60,1,0,64);let block=0,frame=0;const out=[];
  for(const [action,end] of [251,337,511,6011,7003,9000].entries()) {
    if(action===1) {assert.equal(e.dt_sample_free(0),0);assert.equal(e.dt_sample_alloc(0,4097,2,48000),0);}
    if(action===2) {sampleUpload(x,0,pcm);e.dt_preview_on(0,60,1,0,64);}
    if(action===3)for(let i=0;i<64;i++)e.dt_preview_on(i%8,60,1,0,64);
    if(action===4)sampleUpload(x,0,pcm);
    if(action===5)e.dt_preview_on(0,60,1,0,64);
    while(frame<end) {
      const n=Math.min(blocks[block++%blocks.length],end-frame);assert.equal(e.dt_process(n),0);
      for(let i=0;i<n;i++)out.push(x.l[i],x.r[i]);frame+=n;
      assert.equal(e.memory.buffer,x.memory);
    }
  }
  // Left-only generated stereo PCM must never bleed into the right side.
  // Disable effects separately below; defaults intentionally exercise sends here.
  assert(out.some(v=>Math.abs(v)>0.001));return Buffer.from(new Float32Array(out).buffer);
}
assert.deepEqual(samplerRender([128]),samplerRender([1,7,83,127,16]));
{
  const x=instance(48000,16384),a=samplerBlob(),v=new DataView(a.buffer);
  v.setFloat32(64+8*4,0,true);v.setFloat32(64+13*4,0,true);x.load(a);sampleUpload(x,0,pcm);x.e.dt_preview_on(0,60,1,0,64);
  for(let i=0;i<8;i++) {x.e.dt_process(128);assert(x.r.every(v=>v===0));assert(x.l.some(v=>Math.abs(v)>0.001));}
}
for(const limiter of [false,true]) {
  const x=instance(48000,16384),e=x.e,a=samplerBlob(true);
  enableMix(a);
  if(limiter)for(const [id,value] of [[46,1],[0,2],[20,0],[22,2]])new DataView(a.buffer).setFloat32(64+id*4,value,true);
  for(let row=0;row<64;row++)for(let ch=0;ch<8;ch++)a.set([0,0,255,0,255,0,0,0,0,0,0,0],5444+(row*8+ch)*12);
  x.load(a);sampleUpload(x,0,Float32Array.from({length:4096},(_,i)=>Math.sin(i*0.07)*0.02));e.dt_play(0,0);
  for(let i=0;i<256;i++){e.dt_preview_on(i%8,60,1,0,32);e.dt_process(1);}
  const upload=new Float32Array(x.memory,e.dt_upload_ptr(),4096);upload.fill(0);
  const blocks=1000,start=performance.now();
  for(let block=0;block<blocks;block++) {
    if(limiter){e.dt_set_live(47,block%2===0?-6:0);e.dt_set_live(48,block%2===0?20:500);}
    assert.equal(e.dt_sample_alloc(1,4096,1,48000),0);assert.equal(e.dt_sample_write(1,0,4096),0);assert.equal(e.dt_sample_commit(1),0);
    for(let i=0;i<128;i++){e.dt_preview_on(i%8,60,1,0,32);assert.equal(e.dt_process(1),0);assert.equal(x.status[11],32);}
  }
  const us=(performance.now()-start)*1000/blocks;
  assert(us<1000,`M7 + M8 CPU gate: ${us.toFixed(2)} us / 128 frames`);
  console.log(`wasm sampler + M8 (limiter=${limiter}): ${us.toFixed(2)} us / 128 frames, ${(us/(128/48000*1e6)*100).toFixed(2)}% of 48 kHz deadline; 32 stereo voices + 32 tails, 8 lanes, effects, 4096-float upload, 128 retriggers; load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
  assert.equal(e.memory.buffer,x.memory);
}
console.log('sampler exports under ABI 3: chunked PCM, failures, high slots, status ack, stereo, partition invariance and stable memory passed');

{
  const x=instance(48000,16777216);
  assert.equal(x.status[37],16777216);sampleUpload(x,0,pcm);x.e.dt_process(128);
  assert.equal(x.e.memory.buffer,x.memory);
}

function mixRender(a,blocks,controls=false) {
  const x=instance(48000,16384),e=x.e;x.load(a);sampleUpload(x,0,pcm);e.dt_play(0,0);
  let frame=0,block=0;const out=new Float32Array(65536*2);
  for(const end of [8193,16007,24000,40003,65536]) {
    while(frame<end) {
      const n=Math.min(blocks[block++%blocks.length],end-frame);assert.equal(e.dt_process(n),0);
      for(let i=0;i<n;i++){out[2*(frame+i)]=x.l[i];out[2*(frame+i)+1]=x.r[i];}
      frame+=n;assert.equal(e.memory.buffer,x.memory);assert.equal(e.memory.buffer.byteLength,x.memoryBytes);
    }
    if(controls){e.dt_set_live(273,end===8193?0:160);e.dt_set_live(23,end===24000?0:1);e.dt_set_live(31,end===40003?1:.3);}
  }
  assert(out.some(v=>Math.abs(v)>.001));assert(out.every(Number.isFinite));return Buffer.from(out.buffer);
}
{
  const old=samplerBlob(true),migrated=samplerBlob(true);promoteV3(migrated,true);
  assert.deepEqual(mixRender(old,[128]),mixRender(migrated,[128]));
  const targets=[...Array.from({length:11},(_,i)=>24+i),...Array.from({length:6},(_,i)=>270+i)];
  for(let start=0;start<targets.length;start+=8) {
    const a=samplerBlob(true),v=new DataView(a.buffer);enableMix(a);
    for(let lane=0;lane<8&&start+lane<targets.length;lane++) {
      const offset=5444+6144+lane*132;v.setUint16(offset,targets[start+lane],true);
      for(let row=0;row<64;row++)v.setUint16(offset+4+row*2,65535,true);
      for(const [row,value] of [[0,0],[1,65534],[3,16000],[7,65534],[15,0]])v.setUint16(offset+4+row*2,value,true);
    }
    assert.deepEqual(mixRender(a,[128],true),mixRender(a,[1,17,127,3,59,64],true));
  }
}
console.log('M8 blob 3: v2 legacy equality; every new eligible lane; exact partitions with live changes; stable wasm memory passed');

// M8 slice 2: pre-slice v3 reserved zeros, articulation, five plate lanes,
// model reversals and a second CPU gate with 32 articulated stab voices.
function slice2Blob() {
  const a=samplerBlob(true),v=new DataView(a.buffer);enableMix(a);
  for(const [id,value] of [[3,1],[4,8],[18,1],[19,36],[20,10],[21,2]])v.setFloat32(1344+4*256+4+id*4,value,true);
  for(let row=0;row<64;row++)for(let ch=0;ch<8;ch++)a.set([0,0,255,0,255,0,0,0,0,0,0,0],5444+(row*8+ch)*12);
  for(const [lane,target] of [36,37,38,39,40,258,290,322].entries())v.setUint16(5444+6144+lane*132,target,true);
  return a;
}
{
  const a=slice2Blob(),b=a.slice(),av=new DataView(a.buffer),bv=new DataView(b.buffer);
  av.setFloat32(64+35*4,0,true);
  for(let id=35;id<=40;id++)bv.setFloat32(64+id*4,0,true);
  for(let id=46;id<=48;id++)bv.setFloat32(64+id*4,0,true);
  for(let id=18;id<=21;id++)bv.setFloat32(1344+4*256+4+id*4,0,true);
  for(let id=18;id<=20;id++)av.setFloat32(1344+4*256+4+id*4,0,true);
  const x=instance(),y=instance();x.load(a);y.load(b);
  for(const z of [x,y])z.e.dt_preview_on(0,48,5,3,64);
  for(let i=0;i<400;i++) {
    x.e.dt_process(128);y.e.dt_process(128);
    assert.deepEqual(new Uint8Array(x.l.buffer,x.l.byteOffset,512),new Uint8Array(y.l.buffer,y.l.byteOffset,512));
    assert.deepEqual(new Uint8Array(x.r.buffer,x.r.byteOffset,512),new Uint8Array(y.r.buffer,y.r.byteOffset,512));
  }
}
function slice2Render(blocks) {
  const x=instance(),a=slice2Blob();x.load(a);x.e.dt_play(0,0);
  const out=[];let frame=0,block=0;
  for(const [index,end] of [7001,7019,7503,17003,26000,40009,65000].entries()) {
    x.e.dt_preview_on(index%8,48,5,3,64);
    while(frame<end) {
      const n=Math.min(blocks[block++%blocks.length],end-frame);
      assert.equal(x.e.dt_process(n),0);
      for(let i=0;i<n;i++)out.push(x.l[i],x.r[i]);frame+=n;
    }
    x.e.dt_set_live(35,index%2);
    assert.equal(x.memory,x.e.memory.buffer);assert.equal(x.memory.byteLength,x.memoryBytes);
  }
  return Buffer.from(new Float32Array(out).buffer);
}
assert.deepEqual(slice2Render([128]),slice2Render([1,17,93,128,3]));
for(const limiter of [false,true]) for(const [name,switchBlocks] of [['legacy',0],['modern',Infinity],['reversals',1],['warm copies',32]]) {
  const x=instance(),a=slice2Blob();
  if(limiter)for(const [id,value] of [[46,1],[0,2],[20,0],[22,2]])new DataView(a.buffer).setFloat32(64+id*4,value,true);
  new DataView(a.buffer).setFloat32(64+35*4,(switchBlocks===Infinity||switchBlocks===1)?1:0,true);
  x.load(a);x.e.dt_play(0,0);
  for(let i=0;i<80;i++){x.e.dt_preview_on(i%8,48,5,3,64);x.e.dt_process(1);}
  const start=performance.now(),blocks=1000;
  for(let block=0;block<blocks;block++) {
    if(limiter){x.e.dt_set_live(47,block%2===0?-6:0);x.e.dt_set_live(48,block%2===0?20:500);}
    if(switchBlocks>0&&switchBlocks!==Infinity)x.e.dt_set_live(35,Math.floor(block/switchBlocks)%2);
    for(let ch=0;ch<8;ch++){x.e.dt_preview_on(ch,48,5,3,64);assert.equal(x.e.dt_process(16),0);}
    assert.equal(x.status[11],32);
  }
  const us=(performance.now()-start)*1000/blocks;
  assert(us<1000,`M8 articulated stabs CPU gate (${name}): ${us.toFixed(2)} us`);
  console.log(`wasm M8 articulated stabs (${name}, limiter=${limiter}): ${us.toFixed(2)} us / 128 frames; 32 voices, steal tails, 8 lanes; load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
  assert.equal(x.memory,x.e.memory.buffer);assert.equal(x.memory.byteLength,x.memoryBytes);
}
console.log('M8 slice 2: pre-slice v3 zeros, articulation and calibrated plate partition invariance, model crossfades and stable memory passed');

// M8 slice 3: active latency, exact delay, enable latch, safety, and partitions.
for(const sr of [22050,44100,48000,192000]) {
  const x=instance(sr),y=instance(sr),a=slice2Blob(),v=new DataView(a.buffer);
  v.setFloat32(64,0.1,true);v.setFloat32(64+20*4,0,true);
  x.load(a);v.setFloat32(64+46*4,1,true);y.load(a);
  const delay=Math.ceil(sr*0.005),reference=Array.from({length:delay},()=>[0,0]);
  assert.equal(y.status[39],delay);
  x.e.dt_preview_on(0,36,5,0,64);y.e.dt_preview_on(0,36,5,0,64);
  for(let i=0;i<delay*3;i++) {
    x.e.dt_process(1);y.e.dt_process(1);reference.push([x.l[0],x.r[0]]);
    assert.deepEqual([y.l[0],y.r[0]],reference[i]);
  }
  assert(reference.some(([l])=>l!==0));
  v.setFloat32(64+46*4,0,true);y.load(a,0,2);y.e.dt_set_live(46,0);y.e.dt_status_ack();
  assert.equal(y.status[39],delay);
  y.e.dt_panic();assert.equal(y.status[39],delay);
  for(let i=0;i<Math.ceil(delay*2/128);i++){y.e.dt_process(128);assert(y.l.every(x=>x===0)&&y.r.every(x=>x===0));}
  y.load(a,1,3);assert.equal(y.status[39],0);
  v.setFloat32(64+46*4,1,true);y.load(a,1,4);assert.equal(y.status[39],delay);
  y.e.dt_process(128);assert(y.l.every(x=>x===0)&&y.r.every(x=>x===0));
  assert.equal(y.memory,y.e.memory.buffer);assert.equal(y.memory.byteLength,y.memoryBytes);
}
function limiterRender(blocks) {
  const x=instance(48000,8192),a=samplerBlob(true),v=new DataView(a.buffer);enableMix(a);
  for(const [id,value] of [[46,1],[47,-6],[48,20],[0,2],[20,0],[22,2],[2,1.1],[7,0]])v.setFloat32(64+id*4,value,true);
  x.load(a);
  const square=Float32Array.from({length:4096},(_,i)=>((i>>5)%2===0?1:-1)*(i%2===0?1:0.5));
  sampleUpload(x,0,square);x.e.dt_play(0,0);
  const out=[];let frame=0,block=0,peak=0;
  const ceiling=Math.fround(10**Math.fround(-6/20));
  for(const [index,end] of [997,3001,7019,12000,23003,48000].entries()) {
    while(frame<end) {
      const n=Math.min(blocks[block++%blocks.length],end-frame);assert.equal(x.e.dt_process(n),0);
      for(let i=0;i<n;i++)for(const value of [x.l[i],x.r[i]]) {
        assert(Number.isFinite(value)&&Math.abs(value)<=ceiling);peak=Math.max(peak,Math.abs(value));out.push(value);
      }
      frame+=n;
    }
    v.setFloat32(64+46*4,index%2,true);x.load(a,0,index+2);x.e.dt_set_live(46,index%2);
    x.e.dt_set_live(48,index%2===0?20:500);x.e.dt_status_ack();assert.equal(x.status[39],240);
    assert.equal(x.memory,x.e.memory.buffer);assert.equal(x.memory.byteLength,x.memoryBytes);
  }
  assert(peak>ceiling*0.99);return Buffer.from(new Float32Array(out).buffer);
}
assert.deepEqual(limiterRender([128]),limiterRender(Array.from({length:128},(_,i)=>i+1)));
console.log('M8 slice 3: exact delay, latched enable, ack/panic/replace latency, square-wave ceiling, partitions and stable memory passed');

// Slice 4: all 32 voices and 32 steal tails are shaped atmos; retrigger after
// note-off to exercise allocation, private RNG seeding and coefficient setup.
function noiseBlob(model=1) {
  const a=slice2Blob(),v=new DataView(a.buffer);
  for(let lane=0;lane<8;lane++)v.setUint16(5444+6144+lane*132,258+lane*32,true);
  for(const [id,value] of [[13,model],[1,0.001],[4,8],[17,1],[18,2],[19,100],[20,20]])v.setFloat32(1344+5*256+4+id*4,value,true);
  v.setFloat32(64+46*4,1,true);
  return a;
}
function noiseRender(blocks,sr) {
  const x=instance(sr),a=noiseBlob(),v=new DataView(a.buffer);x.load(a);x.e.dt_play(0,0);
  const out=[];let frame=0,block=0;
  for(const [index,end] of [997,3001,7019,12000,23003,48000].entries()) {
    while(frame<end) {
      const n=Math.min(blocks[block++%blocks.length],end-frame);assert.equal(x.e.dt_process(n),0);
      for(let i=0;i<n;i++)out.push(x.l[i],x.r[i]);frame+=n;
    }
    for(const [id,value] of [[13,index%2],[14,index%3-1],[15,index%2?20:2000],[16,index%2?18000:500],[19,index%2?100:0]])v.setFloat32(1344+5*256+4+id*4,value,true);
    x.load(a,0,index+2);x.e.dt_preview_on(0,60,6,0,index%2?32:64);
    x.e.dt_set_live(35,index%2);
    assert.equal(x.memory,x.e.memory.buffer);assert.equal(x.memory.byteLength,x.memoryBytes);
  }
  assert(out.every(Number.isFinite));assert(out.some(x=>Math.abs(x)>0.001));
  return Buffer.from(new Float32Array(out).buffer);
}
for(const sr of [22050,44100,48000,192000])assert.deepEqual(noiseRender([128],sr),noiseRender([1,17,93,128,3],sr));
{
  const a=noiseBlob(0),b=a.slice(),v=new DataView(b.buffer);
  for(let id=13;id<=20;id++)v.setFloat32(1344+5*256+4+id*4,0,true);
  const x=instance(),y=instance();x.load(a);y.load(b);
  for(const z of [x,y])z.e.dt_preview_on(0,60,6,0,64);
  for(let i=0;i<400;i++) {x.e.dt_process(128);y.e.dt_process(128);assert.deepEqual(x.l,y.l);assert.deepEqual(x.r,y.r);}
}
// Slice 5: v4 is explicit, including a valid all-zero tap/crossfeed group.
function delayBlob() {
  const a=noiseBlob(),v=new DataView(a.buffer);v.setUint16(4,4,true);
  for(const [id,value] of [[41,1],[42,0.6],[43,3],[44,0.4],[45,0.15]])v.setFloat32(64+id*4,value,true);
  return a;
}
{
  const old=noiseBlob(),a=delayBlob(),v=new DataView(a.buffer);
  v.setFloat32(64+42*4,0,true);v.setFloat32(64+44*4,0,true);
  const x=instance(),y=instance();x.load(old);y.load(a);
  for(const z of [x,y]) {z.e.dt_play(0,0);z.e.dt_preview_on(0,60,6,0,64);}
  for(let i=0;i<600;i++) {
    for(const z of [x,y]) {if(i%37===0)z.e.dt_set_live(1,Math.floor(i/37)%8);if(i%53===0)z.e.dt_set_live(21,Math.floor(i/53)%2);z.e.dt_process(128);}
    assert.deepEqual(x.l,y.l);assert.deepEqual(x.r,y.r);
  }
  for(let id=41;id<=45;id++)v.setFloat32(64+id*4,0,true);
  // Binary encode/decode cycles preserve zero rather than installing legacy c.
  for(const mode of [1,0,1,0])x.load(a,mode);
  function reject(b,code) {
    new Uint8Array(x.memory,x.e.dt_upload_ptr(),b.length).set(b);
    for(const mode of [0,1])assert.equal(x.e.dt_load_song(b.length,mode,99),code);
    assert.equal(x.status[8],1); // appliedRevision
  }
  for(const [id,value,code] of [[41,0.5,-7],[43,8,-7],[42,-0.1,-4],[44,1.1,-4],[45,NaN,-6]]) {
    const b=a.slice();new DataView(b.buffer).setFloat32(64+id*4,value,true);reject(b,code);
  }
  for(const [start,end] of [[64+35*4,64+41*4],[64+46*4,64+49*4],[1344+4*256+4+18*4,1344+4*256+4+22*4],[1344+5*256+4+13*4,1344+5*256+4+21*4]]) {
    const b=a.slice();b.fill(0,start,end);reject(b,-4);
  }
  for(const version of [2,3,4])for(let id=41;id<=45;id++) {
    const b=a.slice(),w=new DataView(b.buffer);w.setUint16(4,version,true);
    w.setUint16(5444+6144,id,true);b[5444+6144+2]=(id===41||id===43)?0:1;
    if(version<4)reject(b,-13);else x.load(b);
  }
}
function delayRender(blocks,sr) {
  const x=instance(sr),a=delayBlob(),v=new DataView(a.buffer);
  for(let lane=0;lane<5;lane++) {
    const o=5444+6144+lane*132,id=41+lane;v.setUint16(o,id,true);a[o+2]=(id===41||id===43)?0:1;
    for(const [row,value] of [[0,32767],[1,65534],[2,0],[3,45000]])v.setUint16(o+4+row*2,value,true);
  }
  x.load(a);x.e.dt_play(0,0);x.e.dt_preview_on(0,60,6,0,64);const out=[];let frame=0,block=0;
  for(const [event,end] of [997,1703,3001,7019,12000,23003,48000].entries()) {
    while(frame<end) {
      const n=Math.min(blocks[block++%blocks.length],end-frame);assert.equal(x.e.dt_process(n),0);
      for(let i=0;i<n;i++)out.push(x.l[i],x.r[i]);frame+=n;
    }
    for(const [id,value] of [[21,event%2],[263,event%2],[41,(event+3)%8],[43,(event+5)%8],[42,event%2?NaN:0.8],[44,0.6],[45,event%2?NaN:0.5]])x.e.dt_set_live(id,value);
    v.setFloat32(20,110+event*20,true);x.load(a,0,event+2);
    assert.equal(x.memory,x.e.memory.buffer);assert.equal(x.memory.byteLength,x.memoryBytes);
  }
  assert(out.every(Number.isFinite));assert(out.some(x=>Math.abs(x)>0.001));return Buffer.from(new Float32Array(out).buffer);
}
for(const sr of [22050,44100,48000,192000])assert.deepEqual(delayRender([128],sr),delayRender([1,17,93,128,3],sr));
console.log('M8 slice 5: v3/v4 exact renders, v4 zeros, malformed loads, since lanes, four-rate tap partitions and stable memory passed');
// Slice 6: versioned glue validation, edit/reset partitions and stable memory.
function glueBlob() {
  const a=delayBlob(),v=new DataView(a.buffer);v.setUint16(4,5,true);
  for(const p of contract.globalParams.filter(p=>p.since===5))v.setFloat32(64+p.index*4,p.default,true);
  v.setFloat32(64+49*4,1,true);return a;
}
{
  const x=instance(),good=glueBlob();x.load(good);
  function reject(a,code) {
    new Uint8Array(x.memory,x.e.dt_upload_ptr(),a.length).set(a);
    for(const mode of [0,1])assert.equal(x.e.dt_load_song(a.length,mode,99),code);
    assert.equal(x.status[8],1);
  }
  for(const p of contract.globalParams.filter(p=>p.since===5)) {
    for(const value of [NaN,Infinity,-Infinity,p.min-1,p.max+1]) {
      const a=good.slice();new DataView(a.buffer).setFloat32(64+p.index*4,value,true);
      reject(a,Number.isFinite(value)?(p.index===49?-7:-4):-6);
    }
    for(const version of [2,3,4,5])for(const interp of [0,1]) {
      const a=good.slice(),v=new DataView(a.buffer);v.setUint16(4,version,true);
      v.setUint16(5444+6144,p.index,true);a[5444+6144+2]=interp;
      if(version<5||p.index===49)reject(a,-13);else x.load(a);
    }
  }
  const zero=good.slice(),z=new DataView(zero.buffer);
  for(const id of [49,50,41,42,43,44,45])z.setFloat32(64+id*4,0,true);
  for(const mode of [1,0,1,0])x.load(zero,mode);
  for(const id of [51,52,53,55])z.setFloat32(64+id*4,0,true);
  reject(zero,-4); // v5 has no reserved-zero glue sentinel.
  for(const version of [1,2,3,4]) {
    let a=version===1?blob():delayBlob();const v=new DataView(a.buffer);v.setUint16(4,version,true);
    for(const p of contract.globalParams.filter(p=>p.since===5))v.setFloat32(64+p.index*4,NaN,true);
    x.load(a); // Older reserved bytes are ignored via since/legacy.
  }
  const old=delayBlob(),neutral=glueBlob(),v=new DataView(neutral.buffer);v.setFloat32(64+49*4,0,true);
  const y=instance();x.load(old);y.load(neutral);
  for(const e of [x.e,y.e]) {e.dt_play(0,0);e.dt_preview_on(0,60,6,0,64);}
  for(let i=0;i<300;i++) {x.e.dt_process(128);y.e.dt_process(128);assert.deepEqual(x.l,y.l);assert.deepEqual(x.r,y.r);}
}
function glueRender(blocks,sr,oversampling=false) {
  const x=instance(sr),a=glueBlob(),v=new DataView(a.buffer);
  if(oversampling) {v.setUint16(4,6,true);v.setFloat32(64+54*4,1,true);}
  for(const [lane,id] of [50,51,52,53,55].entries()) {
    const o=5444+6144+lane*132;v.setUint16(o,id,true);a[o+2]=1;
    for(const [row,value] of [[0,0],[1,65534],[2,0],[3,45000]])v.setUint16(o+4+row*2,value,true);
  }
  x.load(a);x.e.dt_play(0,0);x.e.dt_preview_on(0,60,6,0,64);const out=[];let frame=0,block=0;
  for(const [event,end] of [97,101,107,997,1703,3001,7019,12000,23003,48000].entries()) {
    while(frame<end) {
      const n=Math.min(blocks[block++%blocks.length],end-frame);assert.equal(x.e.dt_process(n),0);
      for(let i=0;i<n;i++) {assert(Number.isFinite(x.l[i])&&Number.isFinite(x.r[i]));out.push(x.l[i],x.r[i]);}frame+=n;
    }
    for(const p of contract.globalParams.filter(p=>p.since===5)) {
      x.e.dt_set_live(p.index,event%3===0?NaN:event%2?p.max:p.min);
      v.setFloat32(64+p.index*4,event%2?p.min:p.max,true);
    }
    if(oversampling) {
      v.setFloat32(64+54*4,event%2,true);
      x.e.dt_set_live(54,event%2);x.e.dt_set_live(20,event%2);
      for(let ch=0;ch<8;ch++)x.e.dt_set_live(269+ch*32,event%2);
    }
    x.load(a,0,event+2);
    if(event===7) {x.e.dt_panic();x.e.dt_play(0,0);x.e.dt_preview_on(0,60,6,0,64);}
    if(event===8) {x.load(a,1);x.e.dt_play(0,0);x.e.dt_preview_on(0,60,6,0,64);}
    assert.equal(x.memory,x.e.memory.buffer);assert.equal(x.memory.byteLength,x.memoryBytes);
  }
  assert(out.some(x=>Math.abs(x)>0.001));return Buffer.from(new Float32Array(out).buffer);
}
for(const sr of [22050,48000,192000])assert.deepEqual(glueRender([128],sr),glueRender([1,17,93,128,3],sr));
console.log('M8 slice 6: v5 validation, legacy bypass, lane versions, 22.05/48/192 kHz edit/reset/ramp partitions and stable memory passed');
for(const sr of [22050,48000,192000])assert.deepEqual(glueRender([128],sr,true),glueRender([1,17,93,128,3],sr,true));
let worstNoiseUs=0, worstDelayUs=0, worstGlueUs=0, worstOversamplingUs=0, worstZeroDriveUs=0;
for(const variant of [0,1,2,3,4])
for(const [name,switchBlocks] of [['legacy',0],['modern',Infinity],['reversals',1],['warm copies',32]]) {
  const taps=variant>=1,glue=variant>=2,oversampling=variant>=3,zeroDrive=variant===4;
  const x=instance(),a=glue?glueBlob():taps?delayBlob():noiseBlob(),v=new DataView(a.buffer);
  if(oversampling) {
    v.setUint16(4,6,true);v.setFloat32(64+54*4,1,true);
    v.setFloat32(64+20*4,zeroDrive?0:0.5,true);
    for(let ch=0;ch<8;ch++)v.setFloat32(320+ch*128+13*4,zeroDrive?0:0.5,true);
  }
  v.setFloat32(64+35*4,switchBlocks===0?0:1,true);x.load(a);x.e.dt_play(0,0);
  function block(index) {
    if(oversampling&&!zeroDrive) {
      x.e.dt_set_live(20,index%2?0.2:0.9);
      for(let ch=0;ch<8;ch++)x.e.dt_set_live(269+ch*32,(index+ch)%2?0.2:0.9);
    }
    if(glue) {
      x.e.dt_set_live(49,index%16===15?0:1);
      x.e.dt_set_live(50,index%2?-30:0);x.e.dt_set_live(51,index%2?4:1);
      x.e.dt_set_live(52,index%2?5:100);x.e.dt_set_live(53,index%2?50:1000);
      x.e.dt_set_live(55,index%2?20:300);
    }
    if(taps) {
      x.e.dt_set_live(41,Math.floor(index/7)%8);x.e.dt_set_live(43,Math.floor(index/11)%8);
      x.e.dt_set_live(21,Math.floor(index/23)%2);x.e.dt_set_live(263,Math.floor(index/13)%2);
      x.e.dt_set_live(45,index%3*0.5);
    }
    if(switchBlocks>0&&switchBlocks!==Infinity)x.e.dt_set_live(35,Math.floor(index/switchBlocks)%2);
    x.e.dt_set_live(47,index%2?-6:0);x.e.dt_set_live(48,index%2?20:500);
    for(let i=0;i<128;i++) {x.e.dt_preview_off(i%8);x.e.dt_preview_on(i%8,60,6,0,64);assert.equal(x.e.dt_process(1),0);}
    assert.equal(x.status[11],32);
  }
  for(let i=0;i<100;i++)block(i);
  const start=performance.now();for(let i=0;i<1000;i++)block(i);
  const us=(performance.now()-start);if(zeroDrive)worstZeroDriveUs=Math.max(worstZeroDriveUs,us);else if(oversampling)worstOversamplingUs=Math.max(worstOversamplingUs,us);else if(glue)worstGlueUs=Math.max(worstGlueUs,us);else if(taps)worstDelayUs=Math.max(worstDelayUs,us);else worstNoiseUs=Math.max(worstNoiseUs,us);
  console.log(`wasm shaped atmos (${name}, limiter, taps=${taps}, glue=${glue}, 2x=${oversampling}, zeroDrive=${zeroDrive}): ${us.toFixed(2)} us / 128 frames; 32 voices + 32 tails, 8 lanes, 128 retriggers; load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
  assert(us<(oversampling?900:800),`shaped atmos CPU gate ${name}: ${us.toFixed(2)} us`);
  assert.equal(x.memory,x.e.memory.buffer);assert.equal(x.memory.byteLength,x.memoryBytes);
}
console.log(`M8 slice 4: reserved migration, four-rate edit/model-switch partitions, memory stability; worst wasm stress ${worstNoiseUs.toFixed(2)} us / block; load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);

console.log(`M8 slice 5: worst warmed wasm stress ${worstDelayUs.toFixed(2)} us / 128 frames (800 us gate); load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);

console.log(`M8 slice 6: worst warmed wasm stress ${worstGlueUs.toFixed(2)} us / 128 frames (800 us gate); load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);

// Slice 7: applied-state lifecycle, legacy bytes, no G54 lanes, fixed memory.
for(const sr of [22050,44100,48000,192000]) {
  const x=instance(sr),a=glueBlob(),v=new DataView(a.buffer);v.setUint16(4,6,true);
  for(const os of [0,1])for(const limiter of [0,1]) {
    v.setFloat32(64+54*4,os,true);v.setFloat32(64+46*4,limiter,true);x.load(a);
    const latency=limiter*Math.ceil(sr*.005)+os*46;assert.equal(x.status[39],latency);
    v.setFloat32(64+54*4,1-os,true);x.load(a,0);x.e.dt_set_live(54,1-os);
    x.e.dt_preview_on(0,48,5,3,64);x.e.dt_process(128);x.e.dt_status_ack();
    assert.equal(x.status[39],latency);
    for(const value of [NaN,Infinity,-1,.5,2]) {
      v.setFloat32(64+54*4,value,true);new Uint8Array(x.memory,x.e.dt_upload_ptr(),a.length).set(a);
      for(const mode of [0,1])assert.equal(x.e.dt_load_song(a.length,mode,99),Number.isFinite(value)?-7:-6);
      assert.equal(x.status[39],latency);
    }
    x.e.dt_panic();assert.equal(x.status[39],latency);
    for(let i=0;i<20;i++)x.e.dt_process(128);
    assert(x.l.every(x=>x===0)&&x.r.every(x=>x===0));
    assert.equal(x.memory,x.e.memory.buffer);
  }
  for(const version of [1,2,3,4,5]) {
    const old=version===1?blob():glueBlob(),w=new DataView(old.buffer);w.setUint16(4,version,true);
    w.setFloat32(64+54*4,NaN,true);w.setFloat32(64+46*4,0,true);x.load(old);assert.equal(x.status[39],0);
  }
  for(const version of [2,3,4,5,6])for(const interp of [0,1]) {
    const lane=glueBlob(),w=new DataView(lane.buffer);w.setUint16(4,version,true);
    w.setUint16(5444+6144,54,true);lane[5444+6144+2]=interp;
    new Uint8Array(x.memory,x.e.dt_upload_ptr(),lane.length).set(lane);
    for(const mode of [0,1])assert.equal(x.e.dt_load_song(lane.length,mode,99),-13);
  }
}
const silent=instance(),silentBlob=glueBlob(),silentView=new DataView(silentBlob.buffer);
silentView.setUint16(4,6,true);silentView.setFloat32(64+54*4,1,true);silent.load(silentBlob);
function silentBlock() {assert.equal(silent.e.dt_process(128),0);}
for(let i=0;i<100;i++)silentBlock();
const silentStart=performance.now();for(let i=0;i<1000;i++)silentBlock();
const silentUs=performance.now()-silentStart;
assert(silentUs<900,`oversampled silence CPU gate: ${silentUs}`);
assert(silent.l.every(x=>x===0)&&silent.r.every(x=>x===0));assert.equal(silent.memory,silent.e.memory.buffer);
console.log(`M8 slice 7: v6/legacy validation, G54 lane rejection, applied latency, edit/reset partitions and stable memory passed`);
console.log(`M8 slice 7 CPU: moving drives ${worstOversamplingUs.toFixed(2)}, zero drives ${worstZeroDriveUs.toFixed(2)}, silence ${silentUs.toFixed(2)} us / 128 frames (900 us gate); load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);

// M9 slice 2: true v7 layout, all strips, upper lanes and fixed memory.
function channels16Blob(patterns=1,orderLength=1) {
  const cells=(6464+2*orderLength+3)&~3, lanes=cells+patterns*64*16*12;
  const a=new Uint8Array(lanes+patterns*8*132),v=new DataView(a.buffer),old=glueBlob();
  a.set(old.subarray(0,320));a[12]=16;v.setUint16(4,7,true);v.setUint32(8,a.length,true);
  v.setUint16(16,patterns,true);v.setUint16(18,orderLength,true);
  v.setFloat32(64+54*4,1,true);v.setFloat32(64+20*4,0.5,true);
  a.set(old.subarray(1344,5440),2368);
  for(let ch=0;ch<16;ch++) {
    a.set(old.subarray(320+(ch%8)*128,320+(ch%8+1)*128),320+ch*128);
    v.setFloat32(320+ch*128+13*4,0.5,true);
  }
  for(let row=0;row<patterns*64;row++)for(let ch=0;ch<16;ch++) {
    const o=cells+(row*16+ch)*12;a[o+2]=255;a[o+4]=255;
    if(row%4===0)a.set([60,6,48,0,255,0,0,0,83,100,82,80],o);
  }
  a.fill(255,lanes);
  for(let p=0;p<patterns;p++)for(let lane=0;lane<8;lane++) {
    const o=lanes+(p*8+lane)*132;v.setUint16(o,258+(lane+8)*32,true);a[o+2]=1;a[o+3]=0;
    v.setUint16(o+4,0,true);v.setUint16(o+6,65534,true);v.setUint16(o+8,0,true);
  }
  return a;
}
{
  const x=instance(48000,4096),a=channels16Blob(),maximum=channels16Blob(64,128);
  assert.equal(maximum.length,860736);x.load(maximum);x.load(a);
  assert.equal(x.e.dt_load_song(1048577,1,99),-3); // No out-of-buffer upload.
  for(const b of [small,small,a,a,small,a])x.load(b);
  x.e.dt_play(0,0);x.e.dt_process(128);
  assert.equal(x.status[10],0xffff);assert(x.status.slice(12,28).every(v=>v!==0));
  const persistent=x.status.slice(30);x.e.dt_status_ack();assert.equal(x.status[10],0);
  assert(x.status.slice(12,30).every(v=>v===0));assert.deepEqual(x.status.slice(30),persistent);
  for(const [b,ch] of [[small,16],[a,8]]) {
    const bad=b.slice();bad[12]=ch;new Uint8Array(x.memory,x.e.dt_upload_ptr(),bad.length).set(bad);
    assert.equal(x.e.dt_load_song(bad.length,1,99),-12);
  }
  const bad=a.slice();new DataView(bad.buffer).setUint16(6468+64*16*12,768,true);
  new Uint8Array(x.memory,x.e.dt_upload_ptr(),bad.length).set(bad);assert.equal(x.e.dt_load_song(bad.length,1,99),-13);
  x.e.dt_set_live(738,1234);x.e.dt_set_live(768,1);x.e.dt_preview_on(15,60,6,0,64);x.e.dt_preview_off(15);
  sampleUpload(x,63,new Float32Array(1024));assert.equal(x.e.dt_sample_free(63),0);
  assert.equal(x.memory,x.e.memory.buffer);assert.equal(x.memory.byteLength,x.memoryBytes);
  assert.deepEqual([x.e.dt_upload_ptr(),x.e.dt_out_l(),x.e.dt_out_r(),x.e.dt_status()],x.pointers);
  console.log(`M9 memory: ${x.memoryBytes} bytes at 48 kHz with 4096 sample floats; 48 status words; upload 1048576; maximum blob ${maximum.length}`);
}
function channels16Render(sr,blocks) {
  const x=instance(sr),a=channels16Blob();x.load(a);x.e.dt_play(0,0);
  const out=[];let frame=0,block=0;
  for(let event=0;event<5;event++) {
    for(let ch=8;ch<16;ch++){x.e.dt_set_live(269+ch*32,event%2?0:0.8);x.e.dt_preview_on(ch,60,6,0,64);}
    const end=(event+1)*4001;
    while(frame<end){const n=Math.min(blocks[block++%blocks.length],end-frame);assert.equal(x.e.dt_process(n),0);for(let i=0;i<n;i++)out.push(x.l[i],x.r[i]);frame+=n;}
    if(event===2)x.load(a,0,event+2);
    assert.equal(x.memory,x.e.memory.buffer);
  }
  assert(out.every(Number.isFinite));assert(out.some(v=>Math.abs(v)>0.001));
  return Buffer.from(new Float32Array(out).buffer);
}
for(const sr of [22050,48000,192000])assert.deepEqual(channels16Render(sr,[128]),channels16Render(sr,[1,17,93,128,3]));
let worst16Us=0;
for(const [name,switchBlocks] of [['legacy',0],['modern',Infinity],['reversals',1],['warm copies',32]]) {
  const x=instance(),a=channels16Blob(),v=new DataView(a.buffer);
  v.setFloat32(64+35*4,switchBlocks===0?0:1,true);x.load(a);x.e.dt_play(0,0);
  function block(index) {
    x.e.dt_set_live(20,index%2?0.2:0.9);
    for(let ch=0;ch<16;ch++)x.e.dt_set_live(269+ch*32,(index+ch)%2?0.2:0.9);
    for(const [id,value] of [[49,index%16===15?0:1],[50,index%2?-30:0],[51,index%2?4:1],[52,index%2?5:100],[53,index%2?50:1000],[55,index%2?20:300],[41,Math.floor(index/7)%8],[43,Math.floor(index/11)%8],[21,Math.floor(index/23)%2],[743,Math.floor(index/13)%2],[45,index%3*0.5],[47,index%2?-6:0],[48,index%2?20:500]])x.e.dt_set_live(id,value);
    if(switchBlocks>0&&switchBlocks!==Infinity)x.e.dt_set_live(35,Math.floor(index/switchBlocks)%2);
    for(let i=0;i<128;i++){x.e.dt_preview_off(i%16);x.e.dt_preview_on(i%16,60,6,0,64);assert.equal(x.e.dt_process(1),0);}
    assert.equal(x.status[11],32);
  }
  for(let i=0;i<100;i++)block(i);
  const start=performance.now();for(let i=0;i<1000;i++)block(i);
  const us=performance.now()-start;worst16Us=Math.max(worst16Us,us);
  console.log(`M9 16 channels (${name}): ${us.toFixed(2)} us / 128 frames; 32 voices + 32 tails, 8 upper lanes, moving drives, 128 retriggers; memory ${x.memoryBytes} bytes; load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
  assert.equal(x.memory,x.e.memory.buffer);assert.equal(x.memory.byteLength,x.memoryBytes);
}
console.log(`M9 worst warmed 16-channel stress: ${worst16Us.toFixed(2)} us / 128 frames (900 us gate); load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
assert(worst16Us<900,`16-channel CPU gate requires review before shipping: ${worst16Us.toFixed(2)} us`);

// M9 slice 4: maximum sparse tables, checked suffix, no memory growth.
function songLaneBlob(patterns=1,full=true,mixed=false) {
  const base=channels16Blob(patterns,128),count=full?8:0;
  const a=new Uint8Array(base.length+4+count*(8+4096*4)),v=new DataView(a.buffer);
  a.set(base);v.setUint16(4,8,true);v.setUint32(8,a.length,true);v.setUint16(base.length,count,true);
  // Disjoint normalized bands and different slopes prevent value sharing even
  // when all sixteen targets use the same exponential cutoff curve.
  const endpoint=(slot,high)=>1000+slot*3900+(high?1000+slot*37:0);
  // All eight pattern ramps remain moving throughout the timed run.
  const cells=(6464+256+3)&~3,lanes=cells+patterns*64*16*12;
  for(let p=0;p<patterns;p++)for(let lane=0;lane<8;lane++)for(let row=0;row<64;row++)
    v.setUint16(lanes+(p*8+lane)*132+4+row*2,endpoint(lane+8,row%2),true);
  let cursor=base.length+4;
  for(let lane=0;lane<count;lane++) {
    // Also exercise different parameter curves (exp, bipolar, lin), without
    // overriding any of the moving drive / effect controls in the DSP stress.
    const parameter=mixed?[2,18,1,3][lane%4]:2;
    v.setUint16(cursor,256+parameter+lane*32,true);a[cursor+2]=1;v.setUint16(cursor+4,4096,true);cursor+=8;
    for(let point=0;point<4096;point++,cursor+=4) {
      v.setUint16(cursor,point*2,true);v.setUint16(cursor+2,endpoint(lane,point%2),true);
    }
  }
  return a;
}
function checkDistinctSongRamps(a,mixed) {
  const v=new DataView(a.buffer),patterns=v.getUint16(16,true);
  const lanes=6720+patterns*64*16*12,suffix=lanes+patterns*8*132;
  assert.equal(v.getUint16(suffix,true),8);
  const descriptors=[];
  for(let lane=0;lane<8;lane++) {
    const o=lanes+lane*132;
    assert.equal(a[o+2],1);
    const points=Array.from({length:64},(_,row)=>v.getUint16(o+4+row*2,true));
    descriptors.push({target:v.getUint16(o,true),points});
  }
  for(let lane=0;lane<8;lane++) {
    const o=suffix+4+lane*(8+4096*4);
    assert.equal(a[o+2],1);assert.equal(v.getUint16(o+4,true),4096);
    const points=Array.from({length:4096},(_,point)=>{
      assert.equal(v.getUint16(o+8+point*4,true),point*2);
      return v.getUint16(o+10+point*4,true);
    });
    descriptors.push({target:v.getUint16(o,true),points});
  }
  assert.equal(new Set(descriptors.map(d=>d.target)).size,16);
  // Decoded endpoints must occupy disjoint bands: no two ramps can have
  // identical prepared from/delta values, independent of curve or row span.
  const bands=descriptors.map(({points})=>{
    assert(points.every((p,i)=>p<65535&&p===points[i%2]));
    assert.notEqual(points[0],points[1]);
    return [Math.min(...points),Math.max(...points)];
  }).sort((a,b)=>a[0]-b[0]);
  for(let i=1;i<bands.length;i++)assert(bands[i-1][1]<bands[i][0]);
  const curves=new Set(descriptors.map(d=>contract.channelParams.find(p=>p.index===(d.target-256)%32).curve));
  assert.equal(curves.size,mixed?3:1);
  if(!mixed)assert(curves.has('exp'));
}
{
  const x=instance(),maximum=songLaneBlob(64),empty=songLaneBlob(1,false);
  assert.equal(maximum.length,991876);
  for(const a of [maximum,maximum,small,small,maximum,empty])x.load(a);
  const suffix=860736;
  for(const [offset,value,error] of [[suffix,9,-13],[suffix+2,1,-13],[suffix+4,65535,-13],[suffix+8,4097,-13],[suffix+12,8192,-13],[suffix+14,65535,-13]]) {
    const bad=maximum.slice();new DataView(bad.buffer).setUint16(offset,value,true);
    new Uint8Array(x.memory,x.e.dt_upload_ptr(),bad.length).set(bad);
    assert.equal(x.e.dt_load_song(bad.length,0,99),error);
  }
  const upload=new Uint8Array(x.memory,x.e.dt_upload_ptr(),maximum.length);
  for(let i=0;i<50;i++)x.load(maximum,0,i);
  let start=performance.now();for(let i=0;i<1000;i++)upload.set(maximum);
  const copyUs=performance.now()-start;
  start=performance.now();for(let i=0;i<1000;i++)assert.equal(x.e.dt_load_song(maximum.length,0,i),0);
  const decodeUs=performance.now()-start;
  start=performance.now();for(let i=0;i<1000;i++)x.load(maximum,0,i);
  const combinedUs=performance.now()-start;
  x.e.dt_play(0,62);for(let i=0;i<100;i++)x.e.dt_process(128);
  const pooled=instance(48000,16777216);
  sampleUpload(pooled,63,new Float32Array(1024));assert.equal(pooled.e.dt_sample_free(63),0);
  assert.equal(pooled.memory,pooled.e.memory.buffer);
  assert.equal(x.memory,x.e.memory.buffer);assert.equal(x.memory.byteLength,x.memoryBytes);
  assert.deepEqual([x.e.dt_upload_ptr(),x.e.dt_out_l(),x.e.dt_out_r(),x.e.dt_status()],x.pointers);
  console.log(`M9 song lanes maximum ${maximum.length} bytes: copy ${copyUs.toFixed(2)} us; decode ${decodeUs.toFixed(2)} us; combined ${combinedUs.toFixed(2)} us; memory ${x.memoryBytes} bytes (no pool), ${pooled.memoryBytes} bytes (default pool); load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
}
// Empty v8 preserves the actual wasm v7 render exactly.
{
  const old=channels16Blob(),next=new Uint8Array(old.length+4);next.set(old);
  const v=new DataView(next.buffer);v.setUint16(4,8,true);v.setUint32(8,next.length,true);
  const x=instance(),y=instance();x.load(old);y.load(next);x.e.dt_play(0,0);y.e.dt_play(0,0);
  for(let i=0;i<1125;i++){x.e.dt_process(128);y.e.dt_process(128);assert.deepEqual(x.l,y.l);assert.deepEqual(x.r,y.r);}
}
let worstSongUs=0;
for(const mixed of [false,true])
for(const [name,switchBlocks] of [['legacy',0],['modern',Infinity],['reversals',1],['warm copies',32]]) {
  const rampCase=mixed?'distinct mixed curves':'distinct exponential';
  const x=instance(),a=songLaneBlob(1,true,mixed),v=new DataView(a.buffer);
  checkDistinctSongRamps(a,mixed);
  v.setFloat32(64+35*4,switchBlocks===0?0:1,true);x.load(a);x.e.dt_play(0,0);
  function block(index) {
    x.e.dt_set_live(20,index%2?0.2:0.9);
    for(let ch=0;ch<16;ch++)x.e.dt_set_live(269+ch*32,(index+ch)%2?0.2:0.9);
    for(const [id,value] of [[49,index%16===15?0:1],[50,index%2?-30:0],[51,index%2?4:1],[52,index%2?5:100],[53,index%2?50:1000],[55,index%2?20:300],[41,Math.floor(index/7)%8],[43,Math.floor(index/11)%8],[21,Math.floor(index/23)%2],[743,Math.floor(index/13)%2],[45,index%3*0.5],[47,index%2?-6:0],[48,index%2?20:500]])x.e.dt_set_live(id,value);
    if(switchBlocks>0&&switchBlocks!==Infinity)x.e.dt_set_live(35,Math.floor(index/switchBlocks)%2);
    for(let i=0;i<128;i++){x.e.dt_preview_off(i%16);x.e.dt_preview_on(i%16,60,6,0,64);assert.equal(x.e.dt_process(1),0);}
    assert.equal(x.status[11],32);
  }
  for(let i=0;i<100;i++)block(i);
  const start=performance.now();for(let i=0;i<1000;i++)block(i);
  const us=performance.now()-start;worstSongUs=Math.max(worstSongUs,us);
  assert.equal(x.memory,x.e.memory.buffer);assert.equal(x.memory.byteLength,x.memoryBytes);
  console.log(`M9 song lanes (${rampCase}, ${name}): ${us.toFixed(2)} us / 128 frames; 16 distinct ramps, 8 full tables, 16-channel DSP stress; load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
}
console.log(`M9 worst warmed song-lane stress: ${worstSongUs.toFixed(2)} us / 128 frames (900 us gate); load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
assert(worstSongUs<900,`song-lane CPU gate: ${worstSongUs.toFixed(2)} us`);

// Optional saved pre-optimization artifact supplies an independent PCM oracle.
// Always retain partition checks, even when no reference artifact is supplied.
const referenceModule=process.env.DT_REFERENCE_WASM
  ?new WebAssembly.Module(fs.readFileSync(process.env.DT_REFERENCE_WASM)):null;
function songLaneRender(sr,blocks,variant,wasmModule=module) {
  const x=instance(sr,0,wasmModule),a=songLaneBlob(1,true,variant==='mixed'),v=new DataView(a.buffer);
  const lanes=6720+64*16*12,suffix=lanes+8*132;
  for(let lane=0;lane<8;lane++) {
    if(variant==='masked')v.setUint16(lanes+lane*132,258+lane*32,true);
    if(variant==='shared') {
      for(let row=0;row<64;row++)v.setUint16(lanes+lane*132+4+row*2,row%2?60000:5000,true);
      for(let point=0;point<4096;point++)v.setUint16(suffix+4+lane*(8+4096*4)+10+point*4,point%2?60000:5000,true);
    }
  }
  x.load(a);x.e.dt_play(0,62);
  const out=new Float32Array(12*8191*2),status=[];
  let frame=0,block=0;
  for(let event=0;event<12;event++) {
    x.e.dt_set_live(35,event%2);
    x.e.dt_set_live(20,event%2?0.2:0.9);
    for(let ch=0;ch<16;ch++) {
      // Exercise phase/RNG continuity across zero-depth and audible LFOs.
      x.e.dt_set_live(265+ch*32,8);x.e.dt_set_live(266+ch*32,event%3?0.3:0);
      x.e.dt_set_live(267+ch*32,event%4);x.e.dt_set_live(268+ch*32,event%3);
      x.e.dt_set_live(269+ch*32,(event+ch)%2?0.2:0.9);
      x.e.dt_set_live(274+ch*32,event%2?1200:4000);
      x.e.dt_set_live(275+ch*32,event%3?3:0);
      x.e.dt_preview_on(ch,60,6,0,64);
    }
    if(event===2)x.e.dt_set_live(258,1234);
    if(event===3)x.e.dt_set_live(258,NaN);
    if(event===5) {v.setUint16(suffix+14,4321,true);x.load(a,0,2);}
    if(event===6)x.e.dt_play(3,0);
    if(event===7)x.e.dt_stop();
    if(event===8)x.e.dt_play(0,0);
    if(event===9)x.e.dt_panic();
    if(event===10) {x.load(a,1,3);x.e.dt_play(0,0);}
    const end=(event+1)*8191;
    while(frame<end) {
      // Include the same retrigger pressure as the timed fixture for one event.
      const n=event===0?1:Math.min(blocks[block++%blocks.length],end-frame);
      if(event===0) {x.e.dt_preview_off(frame%16);x.e.dt_preview_on(frame%16,60,6,0,64);}
      assert.equal(x.e.dt_process(n),0);
      for(let i=0;i<n;i++){out[(frame+i)*2]=x.l[i];out[(frame+i)*2+1]=x.r[i];}
      frame+=n;
    }
    status.push(...x.status);x.e.dt_status_ack();
    assert.equal(x.memory,x.e.memory.buffer);assert.equal(x.memoryBytes,x.memory.byteLength);
  }
  assert(out.every(Number.isFinite));assert(out.some(v=>Math.abs(v)>0.001));
  return {pcm:Buffer.from(out.buffer),status};
}
for(const sr of [22050,48000,192000])for(const variant of ['distinct','mixed','shared','masked']) {
  const actual=songLaneRender(sr,[128],variant);
  assert.deepEqual(actual,songLaneRender(sr,[1,17,93,128,3],variant),`song lanes partitions: ${sr}, ${variant}`);
  if(referenceModule)assert.deepEqual(actual,songLaneRender(sr,[128],variant,referenceModule),`song lanes before/after: ${sr}, ${variant}`);
}
console.log(`M9 song lanes: 12 PCM/status partition cases${referenceModule?' and 12 before/after cases (1179504 frames per render set)':''} bit-identical`);

runChaseTests(module,contract);
runPrerollTests(module,contract);

// M10 retains the same CPU gates with the new modulation enabled.
const {runM10Tests}=await import('./m10-wasm.mjs');
runM10Tests(module,contract);
