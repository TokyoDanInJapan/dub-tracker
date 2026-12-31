import {neutral17} from './m18-encoder.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root=process.env.TMPDIR+'/m18',capture=process.argv.includes('--capture');
const mod=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??'target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'));
const results=[];
for(const {name,frames,blob,schedule} of JSON.parse(fs.readFileSync('tests/fixtures/m18/inputs.json'))){
 let b=fs.readFileSync(root+'/'+name+'.dubt');const text=fs.readFileSync(root+'/'+name+'.schedule','utf8');
 assert.equal(createHash('sha256').update(b).digest('hex'),blob);assert.equal(createHash('sha256').update(text).digest('hex'),schedule);
 if(process.argv.includes('--neutral17'))b=neutral17(b);
 const actions=text.trim().split('\n').map(s=>s.split(' ')),e=new WebAssembly.Instance(mod,{}).exports;assert.equal(e.dt_init(48000,0),0);
 const load=mode=>{new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,mode,1),0);};load(1);
 const l=new Float32Array(e.memory.buffer,e.dt_out_l(),128),r=new Float32Array(e.memory.buffer,e.dt_out_r(),128),h=createHash('sha256'),pcm=Buffer.alloc(1024);
 const file=capture?fs.openSync(root+'/'+name+'.wasm.f32le','wx'):null;
 let f=0,a=0;
 while(f<frames){while(a<actions.length&&Number(actions[a][0])===f){const [,op,...args]=actions[a++],v=args.map(Number);switch(op){case 'play':e.dt_play(0,0);break;case 'stop':e.dt_stop();break;case 'preview':e.dt_preview_on(...v);break;case 'live':e.dt_set_live(...v);break;case 'bias':b.writeFloatLE(v[0],2368+3*256+4+20*4);load(0);break;default:throw Error(op);}}
 const n=Math.min(128,frames-f,a<actions.length?Number(actions[a][0])-f:128);assert(n>0);assert.equal(e.dt_process(n),0);for(let i=0;i<n;i++){pcm.writeFloatLE(l[i],8*i);pcm.writeFloatLE(r[i],8*i+4);}h.update(pcm.subarray(0,8*n));if(file!==null)fs.writeSync(file,pcm,0,8*n);f+=n;}
 if(file!==null)fs.closeSync(file);const result={name,frames,sha256:h.digest('hex')};results.push(result);console.log(JSON.stringify(result));
}
if(capture)fs.writeFileSync('tests/fixtures/m18/wasm.json',JSON.stringify(results,null,2)+'\n',{flag:'wx'});else assert.deepEqual(results,JSON.parse(fs.readFileSync('tests/fixtures/m18/wasm.json')));
