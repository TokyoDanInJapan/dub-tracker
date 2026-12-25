import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {runChaseTests} from './chase-wasm.mjs';
const base=process.env.TMPDIR+'/m16',root=process.env.M16_RESULTS??base,contract=JSON.parse(fs.readFileSync(base+'/baseline/spec/contract.json'));
const modules={M15:new WebAssembly.Module(fs.readFileSync(base+'/m15-bench.wasm')),M16:new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??'target/m16-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm'))},results=[],errors=[];
function uptime(){try{return execFileSync('uptime',{encoding:'utf8'}).trim();}catch(e){if(e.status===0&&e.stdout)return e.stdout.trim();throw e;}}
for(let pair=0;pair<5;pair++)for(const engine of pair%2?['M16','M15']:['M15','M16']){const before=uptime(),start=results.length;console.log('BEFORE',pair,engine,before);try{runChaseTests(modules[engine],contract,r=>results.push({pair,engine,...r,before}));}catch(error){errors.push({pair,engine,error:error.message});console.log('GATE FAILURE',error.stack);}const after=uptime();for(const r of results.slice(start))r.after=after;console.log('AFTER',pair,engine,after);fs.writeFileSync(root+'/cold-ab.json',JSON.stringify({results,errors},null,2)+'\n');}
