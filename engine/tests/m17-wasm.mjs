import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root=process.env.TMPDIR+'/m17';
const results=[];
for(const [name,entry] of [['low-drift',16],['salt-lantern',6]]) {
 const hashes=[];
 for(const build of ['m16','m17']){
  const e=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(root+'/'+build+'.wasm')),{}).exports;
  assert.equal(e.dt_init(48000,0),0);
  const b=fs.readFileSync(root+'/'+name+'.dubt');new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);
  assert.equal(e.dt_load_song(b.length,1,1),0); e.dt_set_live(56,1);
  assert.equal(e.dt_play_chased(entry,0,1),0);
  const s=new Uint32Array(e.memory.buffer,e.dt_status(),98),h=createHash('sha256');
  let calls=0;
  while(s[88]===1){assert.equal(e.dt_process(128),0);assert(++calls<100);}
  for(let n=0;n<128;n++){assert.equal(e.dt_process(128),0);for(const ptr of [e.dt_out_l(),e.dt_out_r()])h.update(new Uint8Array(e.memory.buffer,ptr,128*4));}
  hashes.push(h.digest('hex'));
 }
 assert.equal(hashes[0],hashes[1]);results.push({name,entry,sha256:hashes[0]});
}
// Version 16 chord decoding/voice allocation and both new parameter endpoints.
const b=Buffer.from(fs.readFileSync(root+'/deep-station.dubt'));b.writeUInt16LE(16,4);
for(let ch=0;ch<b[12];ch++)b.writeFloatLE(.707,320+ch*128+25*4);
const instruments=320+128*b[12];
const contract=JSON.parse(fs.readFileSync('../spec/contract.json'));
const rim=contract.instrumentTypes.find(x=>x.id===3);
b.fill(0,instruments,instruments+256); b.writeUInt32LE(3,instruments);
for(const p of [...contract.instrumentCommonParams,...rim.params])b.writeFloatLE(rim.defaults[p.key]??p.default,instruments+4+p.index*4);
b.writeFloatLE(.08,instruments+4+15*4);
const e=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(root+'/m17.wasm')),{}).exports;
assert.equal(e.dt_init(48000,0),0);
new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),b.length).set(b);assert.equal(e.dt_load_song(b.length,1,1),0);
e.dt_preview_on(0,60,1,0,64);
for(let i=0;i<100;i++){e.dt_set_live(281,i%2?8:.3);assert.equal(e.dt_process(128),0);assert(new Float32Array(e.memory.buffer,e.dt_out_l(),128).every(Number.isFinite));}
e.dt_panic();
const stabSlot=Array.from({length:16},(_,i)=>i).find(i=>b.readUInt32LE(instruments+i*256)===5);
assert.notEqual(stabSlot,undefined);
e.dt_preview_on(0,52,stabSlot+1,0x2f,64);assert.equal(e.dt_process(1),0);
assert.equal(new Uint32Array(e.memory.buffer,e.dt_status(),98)[11],6);
fs.writeFileSync('tests/fixtures/m17/chased-wasm.json',JSON.stringify(results,null,2)+'\n');
console.log(results);
