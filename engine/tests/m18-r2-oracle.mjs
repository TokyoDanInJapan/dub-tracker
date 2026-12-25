// Frozen round-1 production is the independent oracle for live DSP transitions.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fixture18,eq,lanes18,channelId,insertId} from './m18-encoder.mjs';
const paths=[process.env.HOME+'/.cache/dub-techno-sep/wasm/m18-186af57b.wasm',process.env.DT_WASM];
const modules=paths.map(p=>new WebAssembly.Module(fs.readFileSync(p)));
const results=[];
for(const sr of [22050,48000,96000])for(const kind of ['steady','hz-q','mix-db','on-shape','edits','lfo-live','chase']){
 const busy=[0,1,31,48,63],f=fixture18({n:64,p:4,o:4,busy,voice:'sub',width:2,dense:true});
 for(const ch of Array.from({length:64},(_,i)=>i))for(let slot=0;slot<4;slot++)eq(f,ch,slot,{2:slot,3:933,4:-9,5:5});
 if(['hz-q','mix-db','on-shape'].includes(kind))lanes18(f,kind);
 f.b[f.h]=5;[0,5,8,12,17].forEach((v,i)=>f.b[f.h+1+i]=v);
 const engines=modules.map(m=>{const e=new WebAssembly.Instance(m,{}).exports;assert.equal(e.dt_init(sr,0),0);return e;});
 const load=(e,b,mode)=>{new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,mode,1),0);};
 for(const e of engines){load(e,f.b,1);e.dt_play(0,0);for(const ch of busy)e.dt_preview_on(ch,59,5,256,64);}
 const hash=createHash('sha256');
 for(let block=0;block<1600;block++){
  for(const e of engines){
   if(kind==='lfo-live'&&block%73===0)for(const ch of busy)for(const [id,v] of [[10,.6],[11,4],[12,Math.floor(block/73)%6],[16,block%4]])e.dt_set_live(channelId(ch,id),v);
   if(kind==='edits'&&block%37===0)for(const ch of busy){for(let slot=0;slot<4;slot++)for(const [id,v] of [[0,block%3?1:0],[1,block%5?.7:0],[2,block%6],[3,block%2?20:20000],[5,block%2?.3:12],[6,block%2]])e.dt_set_live(insertId(ch,slot,id),v);for(const [id,v] of [[10,block%3?.6:0],[11,block%3+3],[12,block%6],[16,block%4],[17,(block%7)/7],[22,block%3?2:0],[24,block%2?1:30],[26,block%3?150:20000]])e.dt_set_live(channelId(ch,id),v);}
   if(kind==='edits'&&block%200===199){const b=Buffer.from(f.b);if(block%400===199)for(const ch of busy)b.fill(0,f.f+ch*256,f.f+ch*256+64);load(e,b,0);}
   if(kind==='edits'&&block%197===0)e.dt_set_live(54,block%2);
   if(block===500){e.dt_stop();for(const ch of busy)e.dt_preview_off(ch);}
   if(block===800){e.dt_panic();e.dt_play(0,0);for(const ch of busy)e.dt_preview_on(ch,59,5,256|128,64);}
   assert.equal(e.dt_process([1,17,128,63][block%4]),0);
  }
  const n=[1,17,128,63][block%4];for(const side of ['dt_out_l','dt_out_r']){const pcm=engines.map(e=>Buffer.from(e.memory.buffer,e[side](),n*4));assert(pcm[0].equals(pcm[1]),`${sr}/${kind}/${block}/${side}`);hash.update(pcm[1]);}
 }
 if(kind==='chase')for(const rows of [0,16,32]){
  const pcm=[];for(const e of engines){assert.equal(e.dt_play_chased_preroll(2,0,123,rows),0);const s=new Uint32Array(e.memory.buffer,e.dt_status(),98);let callbacks=0;while(s[88]===1){assert.equal(e.dt_process(128),0);assert(++callbacks<20000);}const h=createHash('sha256');for(let k=0;k<400;k++){e.dt_process(128);for(const side of ['dt_out_l','dt_out_r'])h.update(Buffer.from(e.memory.buffer,e[side](),512));}pcm.push(h.digest('hex'));}assert.equal(pcm[0],pcm[1],`${sr}/preroll/${rows}`);hash.update(pcm[1]);
 }
 const r={sr,kind,sha256:hash.digest('hex')};results.push(r);console.log(JSON.stringify(r));
}
fs.writeFileSync(process.env.TMPDIR+'/m18/round2/oracle.json',JSON.stringify(results,null,2));
