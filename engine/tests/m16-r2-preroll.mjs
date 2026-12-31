import {legacyStatus} from './status-compat.mjs';
// Full callback costs, including host-side upload/calls/status reads, are timed.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
// Node's replaceable global performance getter can tier up during a callback.
// Bind the clock directly so that its compilation does not pollute wasm peaks.
import {performance, PerformanceObserver} from 'node:perf_hooks';
new PerformanceObserver(list=>{for(const e of list.getEntries())console.log(JSON.stringify({diagnostic:'gc',startMs:e.startTime,durationMs:e.duration,gcKind:e.detail?.kind}));}).observe({entryTypes:['gc']});
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const {snapshot} = createRequire(import.meta.url)('../target/m14-r4-clock.node');
const cpuBefore=new Float64Array(4),cpuAfter=new Float64Array(4);
import {chaseBlob} from './chase-wasm.mjs';

export function audioBlob(contract) {
  const b=chaseBlob(contract),v=new DataView(b.buffer);
  v.setFloat32(20,112,true);
  for(let row=0;row<4096;row++)for(let ch=0;ch<16;ch++) {
    const o=6720+(row*16+ch)*12;
    b[o+4]=255;b[o+6]=row%2?(-48&255):0;
  }
  // All 16 strips, both returns, glue, limiter and oversamplers.
  for(const [id,value] of [[8,.6],[13,.5],[46,1],[49,1],[54,1]])v.setFloat32(64+id*4,value,true);
  return b;
}
function instance(module,sr) {
  const e=new WebAssembly.Instance(module,{}).exports;
  assert.equal(e.dt_init(sr,4096),0);
  const memory=e.memory.buffer;
  const status=legacyStatus(e,memory);
  const left=new Float32Array(memory,e.dt_out_l(),128),right=new Float32Array(memory,e.dt_out_r(),128);
  const load=(b,mode=1)=>{
    new Uint8Array(memory,e.dt_upload_ptr(),b.length).set(b);
    assert.equal(e.dt_load_song(b.length,mode,99),0);
  };
  return {e,memory,status,left,right,load};
}

// Capturable against the untouched ABI-4 binary. Hash output AND status after
// every callback (only the intentionally changed status version is excluded).
export function zeroPrerollHashes(module,contract,explicit=false) {
  const results=[];
  for(const sr of [22050,48000,96000])for(const destination of [0,63,64,191]) {
    const x=instance(module,sr),b=audioBlob(contract);
    x.load(b);x.e.dt_process(37);
    const play=explicit?()=>x.e.dt_play_chased_preroll(destination>>6,destination%64,17,0):()=>x.e.dt_play_chased(destination>>6,destination%64,17);
    assert.equal(play(),0);
    const hash=createHash('sha256');
    for(let i=0;i<240;i++) {
      const n=[1,37,128,79][i%4];
      x.e.dt_process(n);
      hash.update(Buffer.from(x.left.buffer,x.left.byteOffset,n*4));
      hash.update(Buffer.from(x.right.buffer,x.right.byteOffset,n*4));
      hash.update(Buffer.from(x.status.buffer,x.status.byteOffset+4,47*4));
      x.e.dt_status_ack();
    }
    results.push({sr,destination,sha256:hash.digest('hex')});
  }
  return results;
}

export function runPrerollTests(module,contract,makeBlob=audioBlob,observe=()=>{}) {
  // The 75%-of-quantum gate is for warmed code on an idle host, as with the
  // other CPU benchmarks. Report external load; never discard measured peaks.
  console.log(`Preroll timing host: load averages ${os.loadavg().map(x=>x.toFixed(2)).join(', ')}; ${os.cpus().length} logical CPUs`);
  const results=[];
  for(const sr of [48000,96000])for(const rows of [16,32]) {
    const x=instance(module,sr),b=makeBlob(contract);
    x.load(b);
    // Warm the full preroll and launch in this same instance before timing.
    assert.equal(x.e.dt_play_chased_preroll(2,0,123,rows),0);
    let warmupCalls=0;
    while(x.status[40]===1) {
      assert.equal(x.e.dt_process(128),0);
      x.e.dt_status_ack();
      assert(++warmupCalls<4000);
    }
    x.e.dt_stop();
    x.load(b);
    let peakMs=0,peakKind='',calls=0;
    const phasePeaks={prefix:0,initialization:0,render:0,launch:0};
    const callbackPeaks={};
    const timed=(kind,fn)=>{
      const preparing=kind==='preparation/launch',remaining=x.status[47];
      snapshot(cpuBefore);
      const t=performance.now();fn();
      const elapsed=performance.now()-t;
      snapshot(cpuAfter);
      if(elapsed>(sr===48000?2:1))console.log(JSON.stringify({diagnostic:'slow-callback',startMs:t,sr,rows,kind,callback:calls+1,remaining,afterRows:x.status[47],wallUs:elapsed*1000,cpuUs:cpuAfter[0]-cpuBefore[0],voluntary:cpuAfter[1]-cpuBefore[1],involuntary:cpuAfter[2]-cpuBefore[2],minorFaults:cpuAfter[3]-cpuBefore[3]}));
      callbackPeaks[kind]=Math.max(callbackPeaks[kind]??0,elapsed);
      if(preparing) {
        const phase=x.status[40]===2?'launch':calls===0?'prefix':calls===1?'initialization':'render';
        phasePeaks[phase]=Math.max(phasePeaks[phase],elapsed);
        kind=`${phase}, callback ${calls+1}, rows ${remaining}->${x.status[47]}`;
      }
      if(elapsed>peakMs){peakMs=elapsed;peakKind=kind;}
    };
    // Include request, prefix completion, reset, edit parsing and uploads,
    // live writes, status, cancellation, and the launch callback in the peak.
    timed('request',()=>{x.e.dt_play_chased_preroll(2,0,123,rows);x.e.dt_process(128);x.e.dt_status_ack();});
    for(let i=0;i<8;i++)timed('render',()=>{x.e.dt_process(128);x.e.dt_status_ack();});
    timed('edit/restart',()=>{x.load(b,0);x.e.dt_set_live(738,4321);x.e.dt_process(128);x.e.dt_status_ack();});
    timed('sample/restart',()=>{
      x.e.dt_sample_alloc(0,1024,1,sr);
      new Uint8Array(x.memory,x.e.dt_upload_ptr(),4096).fill(0);
      x.e.dt_sample_write(0,0,1024);x.e.dt_sample_commit(0);
      x.e.dt_process(128);x.e.dt_status_ack();
    });
    for(const [kind,cancel] of [
      ['panic',()=>x.e.dt_panic()],
      ['replace',()=>x.load(b)],
      ['ordinary play',()=>x.e.dt_play(0,40)],
      ['newer request',()=>x.e.dt_play_chased_preroll(2,0,124,rows)],
    ]) {
      timed('request/render',()=>{x.e.dt_play_chased_preroll(0,rows,123,rows);x.e.dt_process(128);x.e.dt_status_ack();});
      timed(kind,()=>{cancel();x.e.dt_process(128);x.e.dt_status_ack();});
    }
    timed('cancel/restart',()=>{x.e.dt_stop();x.e.dt_play_chased_preroll(2,0,123,rows);});
    while(x.status[40]===1) {
      const before=BigInt(x.status[1])+(BigInt(x.status[2])<<32n);
      timed('preparation/launch',()=>{
        assert.equal(x.e.dt_process(128),0);
        if(x.status[40]===1) {
          assert.equal(x.status[3],0);assert.equal(x.status[10],0);assert.equal(x.status[11],0);
          assert(x.left.every(v=>Object.is(v,0))&&x.right.every(v=>Object.is(v,0)));
          assert(x.status.slice(12,30).every(v=>v===0));
        } else {
          assert.equal(BigInt(x.status[44])+(BigInt(x.status[45])<<32n),before);
          assert.equal(x.status[47],0);assert.equal(x.status[3],1);
        }
        x.e.dt_status_ack();
      });
      calls++;assert(calls<4000);
    }
    assert.equal(x.memory,x.e.memory.buffer);
    const k=sr<=48000?2:1;
    // Prefix <=256 rows takes one call; render starts next call; launch next.
    const blocks=Math.ceil(Math.ceil(sr*60/112*rows/4)/128);
    const warmupBlocks=Math.min(32,blocks);
    const expectedCalls=1+warmupBlocks+Math.ceil((blocks-warmupBlocks)/k)+1;
    assert.equal(calls,expectedCalls);
    const preparationMs=(calls-1)*128/sr*1000;
    const result={sr,rows,calls,preparationMs,peakMs,peakKind,phasePeaks,callbackPeaks,load:os.loadavg()};
    results.push(result);
    observe(result);
    console.log(`Preroll ${sr} Hz, ${rows/16} bar(s): ${calls-1} preparation callbacks, ${preparationMs.toFixed(3)} ms; warmed callback peak ${(peakMs*1000).toFixed(2)} us (${peakKind}), gate ${(.75*128/sr*1e6).toFixed(0)} us; ${Object.entries(phasePeaks).map(([phase,ms])=>`${phase} ${(ms*1000).toFixed(2)} us`).join(', ')}; ${warmupCalls} warm-up callbacks; load ${os.loadavg().map(x=>x.toFixed(2)).join(' / ')}`);
    console.log(`Preroll callback peaks ${sr} Hz / ${rows} rows (us): ${JSON.stringify(Object.fromEntries(Object.entries(callbackPeaks).map(([kind,ms])=>[kind,+(ms*1000).toFixed(2)])))}`);
  }
  console.log(`Preroll timing final load averages: ${os.loadavg().map(x=>x.toFixed(2)).join(', ')}`);
  const frozen=JSON.parse(fs.readFileSync(new URL('../tests/fixtures/preroll/slice5.json',import.meta.url)));
  assert.deepEqual(zeroPrerollHashes(module,contract),frozen);
  assert.deepEqual(zeroPrerollHashes(module,contract,true),frozen);
  console.log('Preroll: 24 PCM/status SHA-256 comparisons to pre-change ABI-4 slice 5 passed');
  for(const r of results)assert(r.peakMs<.75*128/r.sr*1000,`preroll callback deadline: ${JSON.stringify(r)}`);
}

import {workload} from '../tests/m14-encoder.mjs';
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
const contract=JSON.parse(fs.readFileSync(new URL('../../spec/contract.json',import.meta.url)));
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??new URL('../target/m14-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
for(let trial=0;trial<Number(process.env.TRIALS??3);trial++){
 console.log({trial});
 try {runPrerollTests(module,contract,()=>workload(contract,{dense:true,voice:'preroll'}),r=>console.log(JSON.stringify({diagnostic:'preroll',trial,...r})));}
 catch(e){console.error(e.message);}
}

await new Promise(setImmediate);
await new Promise(setImmediate);
}
