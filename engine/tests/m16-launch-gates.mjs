// Retain the original callback timing boundaries, including edits and sample restarts.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fixture} from './m16-encoder.mjs';
import {runPrerollTests} from './preroll-wasm.mjs';
const base=process.env.TMPDIR+'/m16',root=process.env.M16_RESULTS??base,contract=JSON.parse(fs.readFileSync(base+'/baseline/spec/contract.json'));
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??'target/m16-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm')),results=[],errors=[];
function uptime(){try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}}
for(const busyCount of [16,32])for(const chase of [0,1]){
 let before='',sha256='';
 const make=()=>{const b=fixture({n:64,p:64,o:128,pattern:64,song:64,points:512,busy:Array.from({length:busyCount},(_,i)=>i),dense:true,width:2,voice:'sub'});b.writeFloatLE(chase,64+56*4);for(let row=0;row<4096;row++)for(let ch=0;ch<busyCount;ch++){const off=12864+(row*64+ch)*12;b[off+6]=row%2?208:0;b[off+10]=71;b[off+11]=80;}sha256=createHash('sha256').update(b).digest('hex');const path=root+'/gates/'+sha256+'.dubt';if(!fs.existsSync(path))fs.writeFileSync(path,b,{flag:'wx'});before=uptime();console.log('BEFORE',before);return b;};
 try{runPrerollTests(module,contract,make,r=>{const after=uptime();const row={family:'launch-service',busyCount,chase,sha256,...r,before,after,pass:r.peakMs<(r.sr===48000?2:1)};results.push(row);console.log(JSON.stringify(row));fs.writeFileSync(root+'/launch-gates.json',JSON.stringify({results,errors},null,2)+'\n');});}catch(error){errors.push({busyCount,chase,error:error.message});console.log('GATE FAILURE',error.stack);}
}
fs.writeFileSync(root+'/launch-gates.json',JSON.stringify({results,errors},null,2)+'\n');if(results.some(r=>!r.pass)||errors.length)process.exitCode=1;
