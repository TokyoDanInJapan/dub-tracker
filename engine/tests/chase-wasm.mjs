import {legacyStatus} from './status-compat.mjs';
// Actual wasm per-call peaks, independent of the render warmed-mean gates.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

export function chaseBlob(contract, variant='dense') {
  const cells=6720, patterns=64, lanes=cells+patterns*64*16*12;
  const suffix=lanes+patterns*8*132;
  const a=new Uint8Array(suffix+4+8*(8+4096*4)),v=new DataView(a.buffer);
  a.set([68,85,66,84]);v.setUint16(4,8,true);v.setUint16(6,64,true);
  v.setUint32(8,a.length,true);a[12]=16;a[13]=64;a[14]=16;
  v.setUint16(16,64,true);v.setUint16(18,128,true);
  v.setFloat32(20,123.456,true);v.setFloat32(24,.371,true);v.setUint32(28,12345,true);
  for(const p of contract.globalParams)v.setFloat32(64+p.index*4,p.default,true);
  for(let ch=0;ch<16;ch++)for(const p of contract.channelParams)v.setFloat32(320+ch*128+p.index*4,p.default,true);
  for(let i=0;i<6;i++) {
    const t=contract.instrumentTypes[i],o=2368+i*256;v.setUint32(o,t.id,true);
    for(const p of [...contract.instrumentCommonParams,...t.params])v.setFloat32(o+4+p.index*4,t.defaults[p.key]??p.default,true);
  }
  for(let i=0;i<128;i++)v.setUint16(6464+i*2,i%64,true);
  for(let row=0;row<64*64;row++)for(let ch=0;ch<16;ch++) {
    // Notes fail, but inheritance and both effect commands still apply.
    a.set([60,ch%6+1,48,0,0,0,0,0,...(variant==='slides'?[67,80,76,0x12]:[83,80,70,100])],cells+(row*16+ch)*12);
  }
  a.fill(255,lanes,suffix);
  for(let p=0;p<64;p++)for(let l=0;l<8;l++) {
    const o=lanes+(p*8+l)*132;v.setUint16(o,258+(l+8)*32,true);a[o+2]=1;a[o+3]=0;
    for(let r=0;r<64;r++)if(variant!=='sparse'||r===0||r===63)v.setUint16(o+4+r*2,variant==='unique'?(p*64+r+l*4096)%65535:32000+l*2000+(r%2)*1000,true);
  }
  v.setUint16(suffix,8,true);
  for(let l=0;l<8;l++) {
    const o=suffix+4+l*(8+4096*4);v.setUint16(o,258+l*32,true);a[o+2]=1;v.setUint16(o+4,4096,true);
    for(let p=0;p<4096;p++){v.setUint16(o+8+p*4,p*2,true);v.setUint16(o+10+p*4,variant==='unique'?(p*17+l*4093)%65535:1000+l*2000+(p%2)*1000,true);}
  }
  return a;
}

export function runChaseTests(module,contract,observe=()=>{}) {
  const e=new WebAssembly.Instance(module,{}).exports;
  assert.equal(e.dt_play_chased(0,0,1),-9);
  assert.equal(e.dt_play_chased_preroll(0,0,1,16),-9);
  assert.equal(e.dt_init(48000,0),0);
  const memory=e.memory.buffer,memoryBytes=memory.byteLength,ptrs=[e.dt_upload_ptr(),e.dt_status(),e.dt_out_l(),e.dt_out_r()];
  const status=legacyStatus(e,memory);
  const left=new Float32Array(memory,ptrs[2],128),right=new Float32Array(memory,ptrs[3],128);
  const load=(a,mode=1,rev=1)=>{new Uint8Array(memory,ptrs[0],a.length).set(a);return e.dt_load_song(a.length,mode,rev);};
  assert([5,6].includes(e.dt_abi_version()));assert.equal(status[0],e.dt_abi_version()===6?7:6);
  const results=[];
  let generation=0;
  for(const variant of ['dense','sparse','slides','unique']) {
    const blob=chaseBlob(contract,variant);
    assert.equal(blob.length,991876);assert.equal(load(blob),0);
    let peakUs=0,totalMs=0,latencyMs=0,launchUs=0;const trials=[];
    // Include the first cold request, plus repeated requests. Every measured
    // call is retained in the maximum; no percentiles or discarded outliers.
    for(let trial=0;trial<10;trial++) {
      const started=performance.now();
      assert.equal(e.dt_play_chased(127,63,++generation),0);
      let cpuMs=0,overrunMs=0,trialPeakUs=0;
      for(let call=0;call<32;call++) {
        const t=performance.now();const result=e.dt_process(128);const elapsed=performance.now()-t;
        cpuMs+=elapsed;overrunMs+=Math.max(0,elapsed-128/48000*1000);peakUs=Math.max(peakUs,elapsed*1000);trialPeakUs=Math.max(trialPeakUs,elapsed*1000);
        assert.equal(result,0);assert.equal(status[40],1);assert.equal(status[3],0);
        assert(left.every(x=>Object.is(x,0))&&right.every(x=>Object.is(x,0)));
      }
      const expectedLaunch=BigInt(status[1])+(BigInt(status[2])<<32n);
      const t=performance.now();assert.equal(e.dt_process(128),0);const launch=performance.now()-t;
      launchUs=Math.max(launchUs,launch*1000);
      const trialTotalMs=performance.now()-started;totalMs=Math.max(totalMs,trialTotalMs);
      latencyMs=Math.max(latencyMs,33*128/48000*1000+overrunMs+launch);
      assert.equal(status[40],2);assert.equal(status[41],generation);
      assert.equal(status[42],127);assert.equal(status[43],63);
      assert.equal(BigInt(status[44])+(BigInt(status[45])<<32n),expectedLaunch);
      assert.equal(status[46],0);assert.equal(status[47],0);
      const persistent=Array.from(status.slice(40));e.dt_status_ack();assert.deepEqual(Array.from(status.slice(40)),persistent);
      trials.push({trial,cold:trial===0,peakUs:trialPeakUs,totalMs:trialTotalMs,cpuMs,launchUs:launch*1000,latencyMs:33*128/48000*1000+overrunMs+launch});
      assert(cpuMs<100);
    }
    results.push({variant,peakUs,totalMs,latencyMs,launchUs,trials});observe(results.at(-1));
    console.log(`M9 chase ${variant}: 8191 rows, 32 silent preparation calls + launch; peak ${peakUs.toFixed(2)} us, launch ${launchUs.toFixed(2)} us; tight-loop total ${totalMs.toFixed(2)} ms, 48 kHz callback launch bound ${latencyMs.toFixed(2)} ms; load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
  }
  // ABI races: rejected load, successful edit after ready, clamping, live
  // writes, new generation, and every cancellation path.
  const blob=chaseBlob(contract);
  assert.equal(load(blob),0);
  e.dt_play_chased(127,63,++generation);e.dt_process(128);
  const before=Array.from(status.slice(40));assert.equal(e.dt_load_song(1,0,99),-3);
  assert.deepEqual(Array.from(status.slice(40)),before);
  e.dt_play_chased(0,0,++generation);e.dt_process(128);
  assert.equal(load(blob,0,99),0);e.dt_set_live(738,4321);
  e.dt_process(128);assert.equal(status[40],1);e.dt_process(128);assert.equal(status[40],2);
  for(const cancel of [()=>e.dt_stop(),()=>e.dt_panic(),()=>load(blob),()=>e.dt_play(0,0)]) {
    e.dt_play_chased(127,63,++generation);e.dt_process(128);cancel();
    assert.equal(status[40],0);e.dt_process(128);assert.equal(status[40],0);
  }
  assert.equal(memory,e.memory.buffer);assert.equal(memoryBytes,e.memory.buffer.byteLength);
  assert.equal(e.dt_play_chased_preroll(0,1,++generation,16),0);
  assert.equal(e.dt_process(128),0);assert.equal(status[40],1);
  assert.equal(status[47],1);assert.equal(status[3],0);
  e.dt_stop();assert.equal(status[47],0);assert.equal(status[40],0);
  assert.deepEqual([e.dt_upload_ptr(),e.dt_status(),e.dt_out_l(),e.dt_out_r()],ptrs);
  for(const r of results) {
    assert(r.totalMs<100&&r.latencyMs<100,`chase 100 ms launch gate: ${JSON.stringify(r)}`);
    assert(r.peakUs<900,`chase 900 us preparation peak gate: ${JSON.stringify(r)}`);
  }
  console.log('M9 chase ABI/status, races, silence, exact 256-row bound, memory identity and peak gates passed');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const contract=JSON.parse(fs.readFileSync(process.env.DT_CONTRACT ?? new URL('../../spec/contract.json',import.meta.url)));
  const bytes=fs.readFileSync(process.env.DT_WASM ?? new URL('../target/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url));
  runChaseTests(new WebAssembly.Module(bytes),contract);
}
