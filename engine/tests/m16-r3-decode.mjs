// Production ABI: isolate repeated synchronous loads without changing decode.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {workload,encode} from './m14-encoder.mjs';
const base=process.env.TMPDIR+'/m16',root=process.env.M16_RESULTS;
const contract=JSON.parse(fs.readFileSync(base+'/baseline/spec/contract.json'));
const paths={m15:base+'/m15.wasm',round2:base+'/round3/round2-production.wasm',round3:process.env.DT_WASM};
const modules=Object.fromEntries(Object.entries(paths).map(([k,p])=>[k,new WebAssembly.Module(fs.readFileSync(p))]));
function uptime(){try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}}
const fixtures=[...['v1','v6','v8','v11'].map(name=>[name,fs.readFileSync(new URL('./fixtures/m13/'+name+'.dubt',import.meta.url))]),['v13-128-lanes',workload(contract,{pattern:64,song:64,width:1,voice:'kick'})]];
const maximum=Buffer.from(fixtures.at(-1)[1]);maximum.writeUInt16LE(14,4);fixtures.push(['v14-128-lanes-no-duck',maximum]);
const duck=contract.globalParams.find(p=>p.key==='duckSource').index;
const duckPoints=Array.from({length:64},(_,i)=>[i,Math.floor(i*65534/63)]);
const duckBlob=encode(maximum.subarray(0,6720+64*64*16*12),Array.from({length:64},()=>[{target:duck,interp:0,points:duckPoints}]),[{target:duck,interp:0,points:Array.from({length:4096},(_,i)=>[i*2,i%65535])}]);
duckBlob.writeUInt16LE(14,4);fixtures.push(['v14-duck-both-scopes',duckBlob]);
const results=[];
for(const baseline of ['m15','round2'])for(let pair=0;pair<5;pair++)for(const [label,b] of fixtures)for(const build of pair%2?['round3',baseline]:[baseline,'round3']){
 const before=uptime(),e=new WebAssembly.Instance(modules[build],{}).exports;assert.equal(e.dt_init(48000,4096),0);
 new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,0),0);
 let meanUs=0,peakUs=0;
 for(let i=0;i<1100;i++){const start=performance.now(),code=e.dt_load_song(b.length,0,i+1),us=(performance.now()-start)*1000;assert.equal(code,0);if(i>=100){meanUs+=us/1000;peakUs=Math.max(peakUs,us);}}
 const r={baseline,pair,build,label,version:b.readUInt16LE(4),bytes:b.length,sha256:createHash('sha256').update(b).digest('hex'),meanUs,peakUs,before,after:uptime()};results.push(r);console.log(JSON.stringify(r));
 fs.writeFileSync(root+'/decode.json',JSON.stringify({paths,results},null,2)+'\n');
}
