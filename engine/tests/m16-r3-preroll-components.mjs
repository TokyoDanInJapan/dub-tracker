// Diagnostic only: split the original edit/restart callback at ABI boundaries.
// Ordinary gates continue to use the untouched callback and timing boundaries.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
function uptime(){try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}}
const root=process.env.M16_RESULTS;
fs.mkdirSync(root,{recursive:true});
let source=fs.readFileSync(new URL('./preroll-wasm.mjs',import.meta.url),'utf8');
source=source.replace('const e=new WebAssembly.Instance(module,{}).exports;',`const raw=new WebAssembly.Instance(module,{}).exports;
  const components=[];let recording=false;const cpuA=new Float64Array(4),cpuB=new Float64Array(4);
  const e={...raw};
  for(const name of ['dt_load_song','dt_process','dt_set_live','dt_status_ack'])e[name]=(...args)=>{
    if(!recording)return raw[name](...args);
    snapshot(cpuA);const start=performance.now(),result=raw[name](...args),us=(performance.now()-start)*1000;snapshot(cpuB);
    components.push({name,us,cpuUs:cpuB[0]-cpuA[0],involuntary:cpuB[2]-cpuA[2],minorFaults:cpuB[3]-cpuA[3]});return result;
  };`);
source=source.replace('return {e,memory,status,left,right,load};','return {e,memory,status,left,right,load,components,record:value=>{recording=value;}};');
source=source.replace("const t=performance.now();fn();", "x.record(kind==='edit/restart');const t=performance.now();fn();");
source=source.replace('const elapsed=performance.now()-t;', "const elapsed=performance.now()-t;x.record(false);if(kind==='edit/restart')console.log(JSON.stringify({diagnostic:'edit-components',sr,rows,elapsedUs:elapsed*1000,calls:x.components}));");
source=source.replaceAll("from './",`from '${new URL('./',import.meta.url).href}`);
const generated=new URL('./.m16-r3-preroll-components.mjs',import.meta.url);
source="import {createRequire} from 'node:module';\nconst {snapshot}=createRequire(import.meta.url)('../target/m14-r4-clock.node');\n"+source;
fs.writeFileSync(generated,source);
try {
 const {runPrerollTests}=await import(generated.href);
 const {workload}=await import('./m14-encoder.mjs');
 const {fixture}=await import('./m16-encoder.mjs');
 const contract=JSON.parse(fs.readFileSync(process.env.DT_CONTRACT));
 const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM));
 console.log('BEFORE',uptime());
 const make=process.env.M16_EXPANDED==='1'?()=>fixture({n:64,p:64,o:128,pattern:64,song:64,points:512,busy:Array.from({length:32},(_,i)=>i),dense:true,width:2,voice:'sub'}):()=>workload(contract,{dense:true,voice:'preroll'});
 try {runPrerollTests(module,contract,make,r=>console.log(JSON.stringify(r)));}catch(e){console.error(e.stack);process.exitCode=1;}
 console.log('AFTER',uptime());
} finally {fs.unlinkSync(generated);}
