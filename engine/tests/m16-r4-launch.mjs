// Diagnostic padding pairs use identical legacy lane targets and active cells.
// Gate pairs retain the original expanded fixture and callback boundaries.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fixture} from './m16-encoder.mjs';
const root=process.env.M16_RESULTS,base=process.env.TMPDIR+'/m16';
fs.mkdirSync(root+'/gates',{recursive:true});
let source=fs.readFileSync(new URL('./preroll-wasm.mjs',import.meta.url),'utf8');
// Observe every callback after its existing timer; do not change timed bodies.
source=source.replace('const callbackPeaks={};','const callbackPeaks={},callbacks=[],pcm=createHash("sha256");');
source=source.replace('if(elapsed>peakMs)', 'callbacks.push({kind,elapsedMs:elapsed,index:calls,remaining:x.status[47]});\n      if(elapsed>peakMs)');
source=source.replace('const result={sr,rows,', 'const result={pcmSha256:pcm.digest("hex"),callbacks,sr,rows,');
source=source.replace('const elapsed=performance.now()-t;', 'const elapsed=performance.now()-t;pcm.update(Buffer.from(x.left.buffer,x.left.byteOffset,512));pcm.update(Buffer.from(x.right.buffer,x.right.byteOffset,512));');
source=source.replaceAll("from './",`from '${new URL('./',import.meta.url).href}`);
const generated=new URL('./.m16-r4-launch-'+process.pid+'.mjs',import.meta.url);
fs.writeFileSync(generated,source);
const {runPrerollTests:diagnosticPrerollTests}=await import(generated.href);
const {runPrerollTests:gatePrerollTests}=await import('./preroll-wasm.mjs');
fs.unlinkSync(generated);
const contract=JSON.parse(fs.readFileSync(base+'/baseline/spec/contract.json'));
const padding=process.env.M16_PADDING==='1';
const runPrerollTests=padding?diagnosticPrerollTests:gatePrerollTests;
const builds=process.env.DT_WASM_BEFORE?{round3:process.env.DT_WASM_BEFORE,round4:process.env.DT_WASM}:{[process.env.M16_BUILD??'round3']:process.env.DT_WASM};
const modules=Object.fromEntries(Object.entries(builds).map(([k,v])=>[k,new WebAssembly.Module(fs.readFileSync(v))]));
const results=[],errors=[];
const uptime=()=>{try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}};
for(let pair=0;pair<Number(process.env.M16_PAIRS??5);pair++)for(const busyCount of (padding?[16]:[16,32]))for(const chase of [0,1]) {
 const jobs=Object.keys(builds).flatMap(build=>(padding?[16,64]:[64]).map(n=>({build,n})));
 if(pair%2)jobs.reverse();
 for(const {build,n} of jobs){
 let before,sha256;
 const make=()=>{
  const b=fixture({n,p:64,o:128,pattern:64,song:64,points:512,busy:Array.from({length:busyCount},(_,i)=>i),dense:true,width:2,voice:'sub',lanes:padding?'retained':'expanded'});
  b.writeFloatLE(chase,64+56*4);
  const cells=320+n*128+4096+256;
  for(let row=0;row<4096;row++)for(let ch=0;ch<busyCount;ch++){const off=cells+(row*n+ch)*12;b[off+6]=row%2?208:0;b[off+10]=71;b[off+11]=80;}
  sha256=createHash('sha256').update(b).digest('hex');
  const path=root+'/gates/'+sha256+'.dubt';if(!fs.existsSync(path))fs.writeFileSync(path,b);
  before=uptime();return b;
 };
 try{runPrerollTests(modules[build],contract,make,r=>{
  const record={family:padding?'launch-padding':'launch-service',pair,build,n,busyCount,chase,sha256,before,after:uptime(),...r,pass:r.peakMs<(r.sr===48000?2:1)};
  if(padding){const other=results.find(x=>x.pair===pair&&x.build===build&&x.n!==n&&x.chase===chase&&x.sr===r.sr&&x.rows===r.rows);if(other&&other.pcmSha256!==r.pcmSha256)throw Error('launch padding PCM mismatch');}
  results.push(record);console.log(JSON.stringify(record));
  fs.writeFileSync(root+'/launch.json',JSON.stringify({results,errors})+'\n');
 });}catch(e){errors.push({pair,build,n,busyCount,chase,error:e.message});console.log(e.stack);}
 }
}
fs.writeFileSync(root+'/launch.json',JSON.stringify({results,errors})+'\n');
