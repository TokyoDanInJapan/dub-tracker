import {legacyStatus} from './status-compat.mjs';
import fs from 'node:fs';
import {neutral13} from './m14-neutral.mjs';
const contract=JSON.parse(fs.readFileSync(new URL('../../spec/contract.json',import.meta.url)));
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root=new URL('./fixtures/m14/',import.meta.url),capture=process.argv.includes('--capture');
if(capture)assert(process.env.DT_WASM,'capture requires baseline wasm');
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??new URL('../target/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
assert.deepEqual(WebAssembly.Module.imports(module),[]);
export function render(input,frames,events,capturePath,parts=[128]) {
 const b=Buffer.from(input),e=new WebAssembly.Instance(module,{}).exports;assert.equal(e.dt_init(48000,0),0);
 const load=(mode,revision)=>{new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,mode,revision),0);};load(1,1);e.dt_play(0,0);
 const l=new Float32Array(e.memory.buffer,e.dt_out_l(),128),r=new Float32Array(e.memory.buffer,e.dt_out_r(),128),s=legacyStatus(e,e.memory.buffer);
 const hash=createHash('sha256'),trace=createHash('sha256'),pcm=Buffer.alloc(1024),status=Buffer.alloc(84);
 const file=capturePath?fs.openSync(new URL(`${capturePath}.wasm.f32le`,root),'wx'):null,traceFile=capturePath?fs.openSync(new URL(`${capturePath}.wasm.status`,root),'wx'):null;
 let f=0,block=0;
 while(f<frames){
  if(events&&f%8192===0){const event=f/8192;
   for(let ch=0;ch<16;ch++){e.dt_set_live(266+32*ch,event%3?.7:0);e.dt_set_live(276+32*ch,event%9);}
   if(event%11===1)for(let i=0;i<96;i++){const slot=b[2368+3*256]===4&&i%2?4:1;e.dt_preview_on(i%16,33+i%72,slot,0,48);e.dt_process(1);}
   if(event%11===2)for(let ch=0;ch<16;ch++)e.dt_preview_off(ch);
   if([4,7,13,18,22].includes(event)) {b.writeFloatLE(event%2?0:1,2368+4+16*4);b.writeFloatLE(event%2?1:0,2368+3*256+4+19*4);b.writeFloatLE(event%2,64+54*4);b.writeFloatLE(event===7?0:1,64+56*4);load(0,event);}
   if(event===6)e.dt_play_chased(1,17,17);
   if(event===8)e.dt_play_chased_preroll(1,16,18,16);
   if(event===12)e.dt_play_chased_preroll(1,32,19,16);
   if(event===16)e.dt_panic();
   if(event===17)e.dt_play_chased_preroll(1,32,20,16);
   if(event===24){load(1,24);e.dt_play(0,0);}
   if(event===32)e.dt_stop();if(event===33)e.dt_play(0,0);
   if(event%5===0)for(let ch=0;ch<16;ch++)e.dt_set_live(258+32*ch,NaN);
  }
  if(!events&&f===frames-96000)e.dt_stop();
  const n=Math.min(s[40]===1?128:parts[block++%parts.length],frames-f,events?8192-f%8192:f<frames-96000?Math.min(frames-96000-f,128):128);
  assert.equal(e.dt_process(n),0);for(let i=0;i<n;i++){pcm.writeFloatLE(l[i],i*8);pcm.writeFloatLE(r[i],i*8+4);}hash.update(pcm.subarray(0,n*8));if(file!==null)fs.writeSync(file,pcm,0,n*8);f+=n;
  if(events&&f%128===0){[1,2,3,4,5,6,7,8,9,10,11,38,39,40,41,42,43,44,45,46,47].forEach((i,j)=>status.writeUInt32LE(s[i],j*4));trace.update(status);if(traceFile!==null)fs.writeSync(traceFile,status);}
 }
 if(file!==null){fs.closeSync(file);fs.closeSync(traceFile);}
 return {sha256:hash.digest('hex'),trace:trace.digest('hex')};
}
const results=[];
for(const name of ['kick-tail','sub-drive','mixed-chase-preroll','lanes-routing','low-drift-2026-11-26','halflight-2026-11-26','undertow-2026-11-26','deep-station-2026-11-26']){
 const path=`v12-${name}`,b=fs.readFileSync(new URL(`${path}.dubt`,root)),events=!name.endsWith('2026-11-26');
 const frames=events?393216:Math.ceil(48000*(b.readUInt16LE(18)*64*60/b.readFloatLE(20)/4+2));
 const r={name:path,frames,...render(b,frames,events,capture?path:null)};console.log(r);results.push(r);
 if(!capture){const expected=JSON.parse(fs.readFileSync(new URL('wasm.json',root))).find(r=>r.name===path);assert.deepEqual(r,expected);assert.deepEqual(render(neutral13(b,contract),frames,events,null),{sha256:r.sha256,trace:r.trace},`${path} neutral v13`);if(events)assert.equal(render(b,frames,true,null,[1,37,79,11]).sha256,r.sha256);}
}
if(capture)fs.writeFileSync(new URL('wasm.json',root),JSON.stringify(results,null,2)+'\n',{flag:'wx'});
